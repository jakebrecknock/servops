// ServOps API (Cloudflare Worker).
// - Accounts: emailed codes for the office, invite links for crew, throwaway demo accounts.
// - Venues: membership and roles live in D1; each venue's game-night state lives in its own
//   Durable Object (VenueRoom), which applies every change through docs/core.js.
// - Nothing a crew member types is logged.
import { ROLES, OFFICE, str } from "../../docs/core.js";
import { seedDemo, starter } from "../../docs/seed.js";
import { currentUser, logout, emailOn, emailStart, emailVerify, joinInvite, createInvite, makeUser, newSession, newId, cleanName, bump, counted, DAY } from "./auth.js";
import { aiOn } from "./assistant.js";
export { VenueRoom } from "./venue.js";

const MAX_BODY = 64_000;
const LIMITED = ["/auth/email/start", "/auth/email/verify", "/auth/join", "/auth/demo", "/api/venues"];

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname, method = request.method;
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
    const cors = {
      "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] || "null",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400", "Vary": "Origin"
    };
    const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (path === "/api/health") return json(200, { ok: true, email: emailOn(env), ai: aiOn(env), devCodes: env.DEV_SHOW_CODES === "true" && !env.RESEND_API_KEY });
    // Only the ServOps page may call the API (browsers always send Origin on these requests).
    if (!allowed.includes(origin)) return json(403, { error: "forbidden_origin" });

    const user = await currentUser(env, request);
    const ip = request.headers.get("CF-Connecting-IP") || "local";
    const limiter = LIMITED.includes(path) ? env.LIMITER : /\/act$/.test(path) ? env.ACT_LIMITER : null;
    if (limiter && !(await limiter.limit({ key: (user && !path.startsWith("/auth/") ? "u:" + user.id : "ip:" + ip) + ":" + path })).success) return json(429, { error: "rate_limited" });

    let body = {};
    if (["POST", "PATCH"].includes(method)) {
      const raw = await request.text();
      if (raw.length > MAX_BODY) return json(413, { error: "too_large" });
      if (raw) { try { body = JSON.parse(raw); } catch { return json(400, { error: "bad_request" }); } }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "bad_request" });
    }
    const room = vid => env.VENUES.get(env.VENUES.idFromName(vid));
    const toRoom = (vid, p, init = {}) => room(vid).fetch("https://room" + p, init);

    // ----- sign-in -----
    if (path === "/auth/email/start" && method === "POST") { const [st, b] = await emailStart(env, body); return json(st, b); }
    if (path === "/auth/email/verify" && method === "POST") { const [st, b] = await emailVerify(env, body, user); return json(st, b); }
    if (path === "/auth/join" && method === "POST") {
      const [st, b, info] = await joinInvite(env, body, user);
      if (info) await syncPeople(env, info.venueId, toRoom);
      return json(st, b);
    }
    if (path === "/auth/demo" && method === "POST") {
      if ((await counted(env, "demo")) >= parseInt(env.DEMO_DAILY_LIMIT || "200", 10)) return json(503, { error: "demo_limit" });
      await bump(env, "demo");
      let u = user, token = null;
      if (!u) { u = await makeUser(env, "demo", { name: "Demo manager" }); token = await newSession(env, u); }
      const vid = newId(), name = "Riverfront Arena (sample)", now = Date.now(), me = { id: u.id, name: u.name || "You" };
      const state = seedDemo({ id: vid, now, me, seed: now % 9973 });
      await env.DB.batch([
        env.DB.prepare("INSERT INTO venues (id, name, owner_id, demo, created_at, expires_at) VALUES (?, ?, ?, 1, ?, ?)").bind(vid, name, u.id, now, now + 2 * DAY),
        env.DB.prepare("INSERT INTO members (venue_id, user_id, role, name, created_at) VALUES (?, ?, 'manager', ?, ?)").bind(vid, u.id, me.name, now)
      ]);
      await toRoom(vid, "/init", { method: "POST", body: JSON.stringify({ state }) });
      return json(200, { venueId: vid, ...(token ? { token } : {}) });
    }
    if (!user) return json(401, { error: "login_required" });
    if (path === "/auth/logout" && method === "POST") { await logout(env, user); return json(200, { ok: true }); }

    // ----- the signed-in person -----
    if (path === "/api/me" && method === "GET") return json(200, await describe(env, user));
    if (path === "/api/me" && method === "PATCH") {
      const nm = cleanName(body.name); if (!nm.ok) return json(400, { error: nm.error });
      await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(nm.name, user.id).run();
      const vs = await env.DB.prepare("SELECT venue_id FROM members WHERE user_id = ?").bind(user.id).all();
      await env.DB.prepare("UPDATE members SET name = ? WHERE user_id = ?").bind(nm.name, user.id).run();
      for (const v of vs.results) await syncPeople(env, v.venue_id, toRoom);
      return json(200, await describe(env, { ...user, name: nm.name }));
    }
    if (path === "/api/me/export" && method === "GET") {
      const out = { exported: new Date().toISOString(), account: { id: user.id, kind: user.kind, email: user.email, name: user.name, created: new Date(user.created_at).toISOString() }, venues: [] };
      const vs = await env.DB.prepare("SELECT m.venue_id, m.role, v.name FROM members m JOIN venues v ON v.id = m.venue_id WHERE m.user_id = ?").bind(user.id).all();
      for (const v of vs.results) {
        const { state } = await (await toRoom(v.venue_id, "/state", { headers: { "X-Pid": user.id } })).json();
        out.venues.push({ venue: v.name, role: v.role, requests: Object.values(state.requests || {}).filter(r => r.by === user.id), messages: (state.threads || {})[user.id] || [],
          counts: Object.values(state.events || {}).flatMap(e => Object.entries(e.counts).flatMap(([bid, c]) => ["open", "close"].filter(k => c[k] && c[k].by === user.id).map(k => ({ event: e.name, bar: (state.bars[bid] || {}).name, phase: k, ...c[k] })))) });
      }
      return json(200, out);
    }
    if (path === "/api/me" && method === "DELETE") {
      // A venue can't be left without a manager: hand it over (or delete it) first.
      const mine = await env.DB.prepare("SELECT m.venue_id, v.name, v.demo, (SELECT COUNT(*) FROM members x WHERE x.venue_id = m.venue_id AND x.role = 'manager') AS mgrs, (SELECT COUNT(*) FROM members y WHERE y.venue_id = m.venue_id) AS people FROM members m JOIN venues v ON v.id = m.venue_id WHERE m.user_id = ? AND m.role = 'manager'").bind(user.id).all();
      const stuck = mine.results.filter(v => v.mgrs === 1 && v.people > 1 && !v.demo);
      if (stuck.length) return json(409, { error: "last_manager", venues: stuck.map(v => v.name) });
      for (const v of mine.results.filter(v => v.mgrs === 1)) await deleteVenue(env, v.venue_id, toRoom);
      const others = await env.DB.prepare("SELECT venue_id FROM members WHERE user_id = ?").bind(user.id).all();
      await env.DB.batch([env.DB.prepare("DELETE FROM members WHERE user_id = ?").bind(user.id), env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
        env.DB.prepare("DELETE FROM email_codes WHERE email = ?").bind(user.email || "-"), env.DB.prepare("DELETE FROM users WHERE id = ?").bind(user.id)]);
      for (const v of others.results) await syncPeople(env, v.venue_id, toRoom);
      return json(200, { ok: true });
    }

    // ----- venues -----
    if (path === "/api/venues" && method === "POST") {
      if (user.kind !== "email") return json(403, { error: "email_required" });
      const name = str(body.name, 60); if (!name) return json(400, { error: "name_required" });
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM venues WHERE owner_id = ? AND demo = 0").bind(user.id).first();
      if (n.n >= 5) return json(429, { error: "too_many_venues" });
      const vid = newId(), now = Date.now(), me = { id: user.id, name: user.name || user.email.split("@")[0] };
      await env.DB.batch([
        env.DB.prepare("INSERT INTO venues (id, name, owner_id, demo, created_at) VALUES (?, ?, ?, 0, ?)").bind(vid, name, user.id, now),
        env.DB.prepare("INSERT INTO members (venue_id, user_id, role, name, created_at) VALUES (?, ?, 'manager', ?, ?)").bind(vid, user.id, me.name, now)
      ]);
      await toRoom(vid, "/init", { method: "POST", body: JSON.stringify({ state: starter({ id: vid, name, me }) }) });
      return json(200, { venueId: vid });
    }

    const vm = path.match(/^\/api\/v\/([A-Za-z0-9]{6,20})(\/.*)?$/);
    if (!vm) return json(404, { error: "not_found" });
    const vid = vm[1], sub = vm[2] || "";
    const mem = await env.DB.prepare("SELECT m.role, v.demo, v.owner_id FROM members m JOIN venues v ON v.id = m.venue_id WHERE m.venue_id = ? AND m.user_id = ?").bind(vid, user.id).first();
    if (!mem) return json(404, { error: "not_found" }); // the same answer whether the venue exists or not
    const isMgr = mem.role === "manager", hdr = { "X-Pid": user.id };

    if (sub === "/state" && method === "GET") return withCors(await toRoom(vid, "/state", { headers: hdr }), cors);
    if (sub === "/act" && method === "POST") return withCors(await toRoom(vid, "/act", { method: "POST", headers: hdr, body: JSON.stringify({ action: body.action, as: body.as }) }), cors);
    if (sub === "/live" && method === "GET") {
      const r = await room(vid).fetch(new Request("https://room/ws", { headers: { Upgrade: "websocket", "X-Pid": user.id } }));
      return r;
    }
    if (sub === "" && method === "DELETE") {
      if (!isMgr) return json(403, { error: "forbidden" });
      await deleteVenue(env, vid, toRoom); return json(200, { ok: true });
    }
    if (sub === "/members" && method === "GET") {
      if (!isMgr) return json(403, { error: "forbidden" });
      const r = await env.DB.prepare("SELECT m.user_id AS id, m.name, m.role, m.created_at, u.kind, u.email, u.last_seen FROM members m JOIN users u ON u.id = m.user_id WHERE m.venue_id = ? ORDER BY m.name").bind(vid).all();
      return json(200, { members: r.results });
    }
    const mm = sub.match(/^\/members\/([A-Za-z0-9]{6,20})$/);
    if (mm && method === "PATCH") {
      if (!isMgr) return json(403, { error: "forbidden" });
      if (!ROLES.includes(body.role)) return json(400, { error: "bad_role" });
      const target = await env.DB.prepare("SELECT m.role, u.kind FROM members m JOIN users u ON u.id = m.user_id WHERE m.venue_id = ? AND m.user_id = ?").bind(vid, mm[1]).first();
      if (!target) return json(404, { error: "not_found" });
      if (OFFICE.includes(body.role) && target.kind !== "email") return json(400, { error: "email_required" });
      if (target.role === "manager" && body.role !== "manager" && await lastManager(env, vid)) return json(409, { error: "last_manager" });
      await env.DB.prepare("UPDATE members SET role = ? WHERE venue_id = ? AND user_id = ?").bind(body.role, vid, mm[1]).run();
      await syncPeople(env, vid, toRoom); return json(200, { ok: true });
    }
    if (mm && method === "DELETE") {
      if (!isMgr && mm[1] !== user.id) return json(403, { error: "forbidden" });
      const target = await env.DB.prepare("SELECT m.role, u.kind FROM members m JOIN users u ON u.id = m.user_id WHERE m.venue_id = ? AND m.user_id = ?").bind(vid, mm[1]).first();
      if (!target) return json(404, { error: "not_found" });
      if (target.role === "manager" && await lastManager(env, vid)) return json(409, { error: "last_manager" });
      await env.DB.prepare("DELETE FROM members WHERE venue_id = ? AND user_id = ?").bind(vid, mm[1]).run();
      // A crew account with no venue left is closed, so a lost phone stops working at once.
      if (target.kind !== "email") {
        const left = await env.DB.prepare("SELECT 1 FROM members WHERE user_id = ? LIMIT 1").bind(mm[1]).first();
        if (!left) await env.DB.batch([env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(mm[1]), env.DB.prepare("DELETE FROM users WHERE id = ?").bind(mm[1])]);
      }
      await syncPeople(env, vid, toRoom); return json(200, { ok: true });
    }
    if (sub === "/invites" && method === "POST") {
      if (!isMgr) return json(403, { error: "forbidden" });
      const [st, b] = await createInvite(env, vid, user, body); return json(st, b);
    }
    if (sub === "/invites" && method === "GET") {
      if (!isMgr) return json(403, { error: "forbidden" });
      const r = await env.DB.prepare("SELECT substr(code_hash, 1, 12) AS id, role, label, uses_left, expires_at, created_at FROM invites WHERE venue_id = ? AND expires_at > ? AND uses_left > 0 ORDER BY created_at DESC").bind(vid, Date.now()).all();
      return json(200, { invites: r.results });
    }
    const im = sub.match(/^\/invites\/([A-Za-z0-9_-]{12})$/);
    if (im && method === "DELETE") {
      if (!isMgr) return json(403, { error: "forbidden" });
      await env.DB.prepare("DELETE FROM invites WHERE venue_id = ? AND substr(code_hash, 1, 12) = ?").bind(vid, im[1]).run();
      return json(200, { ok: true });
    }
    return json(404, { error: "not_found" });
  },

  // Daily: delete expired demo venues, sessions and codes.
  async scheduled(_event, env) {
    const now = Date.now(), toRoom = (vid, p, init = {}) => env.VENUES.get(env.VENUES.idFromName(vid)).fetch("https://room" + p, init);
    const old = await env.DB.prepare("SELECT id FROM venues WHERE demo = 1 AND expires_at < ?").bind(now).all();
    for (const v of old.results) await deleteVenue(env, v.id, toRoom);
    await env.DB.batch([
      env.DB.prepare("DELETE FROM users WHERE kind != 'email' AND NOT EXISTS (SELECT 1 FROM members m WHERE m.user_id = users.id)"),
      env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now),
      env.DB.prepare("DELETE FROM email_codes WHERE created_at < ?").bind(now - DAY),
      env.DB.prepare("DELETE FROM invites WHERE expires_at < ? OR uses_left < 1").bind(now),
      env.DB.prepare("DELETE FROM counters WHERE day < ?").bind(new Date(now - 30 * DAY).toISOString().slice(0, 10))
    ]);
  }
};

const withCors = (r, cors) => { const h = new Headers(r.headers); for (const [k, v] of Object.entries(cors)) h.set(k, v); h.set("Cache-Control", "no-store"); return new Response(r.body, { status: r.status, headers: h }); };
const lastManager = async (env, vid) => (await env.DB.prepare("SELECT COUNT(*) AS n FROM members WHERE venue_id = ? AND role = 'manager'").bind(vid).first()).n <= 1;

async function describe(env, u) {
  const v = await env.DB.prepare("SELECT v.id, v.name, v.demo, v.expires_at, m.role FROM members m JOIN venues v ON v.id = m.venue_id WHERE m.user_id = ? ORDER BY v.demo, v.name").bind(u.id).all();
  return { user: { id: u.id, name: u.name, email: u.email, kind: u.kind }, venues: v.results.map(x => ({ ...x, demo: !!x.demo })) };
}

async function syncPeople(env, vid, toRoom) {
  const r = await env.DB.prepare("SELECT user_id AS id, name, role FROM members WHERE venue_id = ?").bind(vid).all();
  await toRoom(vid, "/sync", { method: "POST", body: JSON.stringify({ people: r.results }) });
}

async function deleteVenue(env, vid, toRoom) {
  await toRoom(vid, "/destroy", { method: "POST" });
  const crew = await env.DB.prepare("SELECT m.user_id FROM members m JOIN users u ON u.id = m.user_id WHERE m.venue_id = ? AND u.kind != 'email'").bind(vid).all();
  await env.DB.prepare("DELETE FROM venues WHERE id = ?").bind(vid).run(); // members and invites go with it
  // Crew and demo accounts that belonged only here are closed too.
  for (const c of crew.results) {
    const left = await env.DB.prepare("SELECT 1 FROM members WHERE user_id = ? LIMIT 1").bind(c.user_id).first();
    if (!left) await env.DB.batch([env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(c.user_id), env.DB.prepare("DELETE FROM users WHERE id = ?").bind(c.user_id)]);
  }
}
