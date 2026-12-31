// The Worker and the venue room, run against a real SQLite database with the real migrations.
// node:sqlite stands in for D1, and a small stub stands in for Durable Object storage.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { VenueRoom } from "../worker/src/index.js";

function d1() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys = ON");
  const dir = new URL("../worker/migrations/", import.meta.url);
  for (const f of fs.readdirSync(dir).sort()) db.exec(fs.readFileSync(new URL(f, dir), "utf8"));
  const tick = () => new Promise(r => setTimeout(r, 0));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    _run: () => { const r = db.prepare(sql).run(...args); return { meta: { changes: Number(r.changes) } }; },
    async first() { await tick(); return db.prepare(sql).get(...args) ?? null; },
    async all() { await tick(); return { results: db.prepare(sql).all(...args) }; },
    async run() { await tick(); return this._run(); }
  });
  return { raw: db, prepare: sql => stmt(sql), async batch(list) { await tick(); db.exec("BEGIN"); try { const o = list.map(s => s._run()); db.exec("COMMIT"); return o; } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}
function rooms(env) {
  const live = new Map();
  return {
    idFromName: n => n,
    get(id) {
      if (!live.has(id)) {
        const data = new Map(), pending = [];
        const ctx = { storage: { get: async k => structuredClone(data.get(k)), put: async (k, v) => { data.set(k, structuredClone(v)); }, deleteAll: async () => data.clear() },
          blockConcurrencyWhile: fn => fn(), getWebSockets: () => [], waitUntil: p => pending.push(p), pending };
        live.set(id, new VenueRoom(ctx, env));
      }
      const r = live.get(id);
      return { fetch: (url, init) => r.fetch(new Request(url, init)), settle: () => Promise.all(r.ctx.pending.splice(0)) };
    }
  };
}
const ORIGIN = "https://jakebrecknock.com";
function setup(extra = {}) {
  const env = { DB: d1(), ALLOWED_ORIGINS: ORIGIN, DEV_SHOW_CODES: "true", ...extra };
  env.VENUES = rooms(env);
  return env;
}
const call = async (env, path, { method = "GET", token, body, origin = ORIGIN } = {}) => {
  const r = await worker.fetch(new Request("https://api.test" + path, { method, headers: { Origin: origin, "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined }), env);
  return { status: r.status, body: await r.json() };
};
async function emailSignIn(env, email) {
  const s = await call(env, "/auth/email/start", { method: "POST", body: { email } });
  assert.equal(s.status, 200);
  const v = await call(env, "/auth/email/verify", { method: "POST", body: { email, code: s.body.devCode } });
  assert.equal(v.status, 200);
  return v.body.token;
}

test("other sites can't call the API", async () => {
  const env = setup();
  assert.equal((await call(env, "/api/me", { origin: "https://evil.example" })).status, 403);
  assert.equal((await call(env, "/api/me")).status, 401);
});

test("a demo venue is seeded, and the presenter can act as sample crew", async () => {
  const env = setup();
  const d = await call(env, "/auth/demo", { method: "POST" });
  assert.equal(d.status, 200);
  const { token, venueId } = d.body;
  const st = await call(env, "/api/v/" + venueId + "/state", { token });
  assert.equal(st.body.state.venue.demo, true);
  assert.ok(st.body.state.reports.ev_prev);
  const a = await call(env, "/api/v/" + venueId + "/act", { method: "POST", token, body: { as: "mike", action: { type: "msg.send", text: "out of ice" } } });
  assert.equal(a.status, 200);
  await env.VENUES.get(venueId).settle();
  const after = (await call(env, "/api/v/" + venueId + "/state", { token })).body.state;
  const thread = after.threads.mike;
  assert.match(thread.at(-1).text, /Sent to the warehouse: 4 bags Ice/);
  const newest = Object.values(after.requests).sort((a, b) => b.at - a.at)[0];
  assert.equal(newest.via, "assistant"); assert.equal(newest.items[0].iid, "ice"); assert.equal(newest.by, "mike");
  // Only sample people can be impersonated, and only in a demo.
  const bad = await call(env, "/api/v/" + venueId + "/act", { method: "POST", token, body: { as: "nobody", action: { type: "msg.send", text: "hi" } } });
  assert.equal(bad.status, 403);
});

test("the client can't stamp its own actions as the system", async () => {
  const env = setup();
  const { token, venueId } = (await call(env, "/auth/demo", { method: "POST" })).body;
  const r = await call(env, "/api/v/" + venueId + "/act", { method: "POST", token, body: { action: { type: "people.sync", people: [], meta: { sys: true, by: null } } } });
  assert.equal(r.status, 400); assert.equal(r.body.error, "forbidden");
});

test("office signs in by email, makes a venue, invites crew by link; crew join with a name", async () => {
  const env = setup();
  const mgr = await emailSignIn(env, "boss@example.com");
  const v = await call(env, "/api/venues", { method: "POST", token: mgr, body: { name: "Test Arena" } });
  assert.equal(v.status, 200);
  const vid = v.body.venueId;
  const inv = await call(env, "/api/v/" + vid + "/invites", { method: "POST", token: mgr, body: { role: "crew", uses: 2 } });
  assert.equal(inv.status, 200);
  const j = await call(env, "/auth/join", { method: "POST", body: { code: inv.body.code, name: "Rae Kim" } });
  assert.equal(j.status, 200); assert.equal(j.body.role, "crew");
  const crew = j.body.token;
  const me = await call(env, "/api/me", { token: crew });
  assert.equal(me.body.venues[0].name, "Test Arena");
  // Crew can't manage the team or reach other venues.
  assert.equal((await call(env, "/api/v/" + vid + "/members", { token: crew })).status, 403);
  assert.equal((await call(env, "/api/v/" + vid + "/invites", { method: "POST", token: crew, body: { role: "manager" } })).status, 403);
  assert.equal((await call(env, "/api/v/zzzzzzzzzz/state", { token: crew })).status, 404);
  // The state the crew phone sees has them in it.
  const st = (await call(env, "/api/v/" + vid + "/state", { token: crew })).body.state;
  assert.equal(Object.values(st.people).find(p => p.name === "Rae Kim").role, "crew");
  // Uses run out.
  await call(env, "/auth/join", { method: "POST", body: { code: inv.body.code, name: "Second Person" } });
  assert.equal((await call(env, "/auth/join", { method: "POST", body: { code: inv.body.code, name: "Third Person" } })).body.error, "invite_invalid");
});

test("office invites need an emailed sign-in, never just a name", async () => {
  const env = setup();
  const mgr = await emailSignIn(env, "boss@example.com");
  const vid = (await call(env, "/api/venues", { method: "POST", token: mgr, body: { name: "Test Arena" } })).body.venueId;
  const inv = await call(env, "/api/v/" + vid + "/invites", { method: "POST", token: mgr, body: { role: "warehouse" } });
  const j = await call(env, "/auth/join", { method: "POST", body: { code: inv.body.code, name: "Lou" } });
  assert.equal(j.status, 401); assert.equal(j.body.error, "email_required");
  const lou = await emailSignIn(env, "lou@example.com");
  const ok = await call(env, "/auth/join", { method: "POST", token: lou, body: { code: inv.body.code, name: "Lou Park" } });
  assert.equal(ok.body.role, "warehouse");
});

test("removing a crew member signs their phone out at once", async () => {
  const env = setup();
  const mgr = await emailSignIn(env, "boss@example.com");
  const vid = (await call(env, "/api/venues", { method: "POST", token: mgr, body: { name: "Test Arena" } })).body.venueId;
  const code = (await call(env, "/api/v/" + vid + "/invites", { method: "POST", token: mgr, body: { role: "crew" } })).body.code;
  const crew = (await call(env, "/auth/join", { method: "POST", body: { code, name: "Rae Kim" } })).body.token;
  const members = (await call(env, "/api/v/" + vid + "/members", { token: mgr })).body.members;
  const rae = members.find(m => m.name === "Rae Kim");
  assert.equal((await call(env, "/api/v/" + vid + "/members/" + rae.id, { method: "DELETE", token: mgr })).status, 200);
  assert.equal((await call(env, "/api/me", { token: crew })).status, 401);
  const st = (await call(env, "/api/v/" + vid + "/state", { token: mgr })).body.state;
  assert.equal(st.people[rae.id].active, false, "kept on old records, but inactive");
  // And the last manager can't leave a venue with people in it.
  assert.equal((await call(env, "/api/me", { method: "DELETE", token: mgr })).status, 200, "nobody else is left, so the venue goes with them");
});

test("email codes: wrong guesses run out, and a code works once", async () => {
  const env = setup();
  const s = await call(env, "/auth/email/start", { method: "POST", body: { email: "a@example.com" } });
  const wrong = s.body.devCode === "000000" ? "111111" : "000000";
  for (let i = 0; i < 4; i++) assert.equal((await call(env, "/auth/email/verify", { method: "POST", body: { email: "a@example.com", code: wrong } })).body.error, "wrong_code");
  assert.equal((await call(env, "/auth/email/verify", { method: "POST", body: { email: "a@example.com", code: wrong } })).body.error, "too_many_tries");
  assert.equal((await call(env, "/auth/email/verify", { method: "POST", body: { email: "a@example.com", code: s.body.devCode } })).body.error, "too_many_tries");
});

test("a manager can't leave crew without a manager", async () => {
  const env = setup();
  const mgr = await emailSignIn(env, "boss@example.com");
  const vid = (await call(env, "/api/venues", { method: "POST", token: mgr, body: { name: "Test Arena" } })).body.venueId;
  const code = (await call(env, "/api/v/" + vid + "/invites", { method: "POST", token: mgr, body: { role: "crew" } })).body.code;
  await call(env, "/auth/join", { method: "POST", body: { code, name: "Rae Kim" } });
  const r = await call(env, "/api/me", { method: "DELETE", token: mgr });
  assert.equal(r.status, 409); assert.deepEqual(r.body.venues, ["Test Arena"]);
});

test("export gives a person their own records", async () => {
  const env = setup();
  const { token, venueId } = (await call(env, "/auth/demo", { method: "POST" })).body;
  await call(env, "/api/v/" + venueId + "/act", { method: "POST", token, body: { action: { type: "msg.send", text: "when are doors?" } } });
  const x = await call(env, "/api/me/export", { token });
  assert.equal(x.status, 200);
  assert.equal(x.body.venues[0].messages[0].text, "when are doors?");
});
