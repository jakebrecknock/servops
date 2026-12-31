// One Durable Object per venue: holds the venue's game-night state, applies every action through
// core.reduce() one at a time, and pushes each change to every open phone over WebSockets.
// Only the Worker talks to it (index.js checks sign-in and membership first and passes the person's id).
import { reduce, view, visibleTo, triage, RuleError, empty, roleOf } from "../../docs/core.js";
import { newId } from "./auth.js";
import { ask } from "./assistant.js";

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export class VenueRoom {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env; this.s = null;
    ctx.blockConcurrencyWhile(async () => { this.s = (await ctx.storage.get("state")) || null; });
    if (ctx.setWebSocketAutoResponse && globalThis.WebSocketRequestResponsePair) ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  save() { return this.ctx.storage.put("state", this.s); }

  // Applies one action as person `by`; returns the stamped action. Throws RuleError when refused.
  apply(act, by, extra = {}) {
    const a = { ...act, meta: { id: newId(), at: Date.now(), by, ...extra } };
    this.s = reduce(this.s, a);
    this.save();
    this.broadcast(a);
    return a;
  }

  broadcast(a) {
    // People who can't see a change (someone else's messages) get just the new sequence number,
    // which is all they need: those actions only touch threads they don't hold.
    const msg = JSON.stringify({ t: "act", a, seq: this.s.seq }), tick = JSON.stringify({ t: "tick", seq: this.s.seq });
    for (const ws of this.ctx.getWebSockets()) {
      const at = ws.deserializeAttachment() || {};
      try { ws.send(visibleTo(this.s, a, at.pid) ? msg : tick); } catch {}
    }
  }

  async fetch(request) {
    const url = new URL(request.url), pid = request.headers.get("X-Pid") || "";
    if (url.pathname === "/init" && request.method === "POST") {
      if (this.s) return json(409, { error: "exists" });
      this.s = (await request.json()).state || empty(); await this.save(); return json(200, { ok: true });
    }
    if (!this.s) return json(404, { error: "no_venue" });

    if (url.pathname === "/state") return json(200, { state: view(this.s, pid) });

    if (url.pathname === "/sync" && request.method === "POST") {
      const { people } = await request.json();
      this.apply({ type: "people.sync", people }, null, { sys: true });
      // Close the sockets of anyone who is no longer an active member.
      for (const ws of this.ctx.getWebSockets()) { const at = ws.deserializeAttachment() || {}; if (!roleOf(this.s, at.pid)) try { ws.close(4001, "removed"); } catch {} }
      return json(200, { ok: true });
    }

    if (url.pathname === "/act" && request.method === "POST") {
      const body = await request.json();
      const act = body.action || {};
      if (typeof act.type !== "string") return json(400, { error: "bad_request" });
      delete act.meta; // the server stamps who and when; a client never can
      // Demo venues let the presenter act as a sample person to show every role from one screen.
      let by = pid;
      if (body.as && body.as !== pid) {
        const p = this.s.people[body.as];
        if (!this.s.venue.demo || !p || !p.sample || roleOf(this.s, pid) !== "manager") return json(403, { error: "forbidden" });
        by = body.as;
      }
      try {
        const a = this.apply(act, by);
        if (act.type === "msg.send") { const p = this.answer(by, a).catch(e => console.log("answer_failed", e && e.name)); if (this.ctx.waitUntil) this.ctx.waitUntil(p); }
        return json(200, { ok: true, seq: this.s.seq, id: a.meta.id });
      } catch (e) {
        if (e instanceof RuleError) return json(400, { error: e.code, message: e.message !== e.code ? e.message : undefined });
        throw e;
      }
    }

    if (url.pathname === "/ws") {
      if (request.headers.get("Upgrade") !== "websocket") return json(426, { error: "websocket_only" });
      const [client, server] = Object.values(new WebSocketPair());
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ pid });
      server.send(JSON.stringify({ t: "hello", seq: this.s.seq }));
      return new Response(null, { status: 101, webSocket: client, headers: { "Sec-WebSocket-Protocol": "servops" } });
    }

    if (url.pathname === "/destroy" && request.method === "POST") {
      for (const ws of this.ctx.getWebSockets()) try { ws.close(4002, "deleted"); } catch {}
      await this.ctx.storage.deleteAll(); this.s = null; return json(200, { ok: true });
    }
    return json(404, { error: "not_found" });
  }

  // The assistant's turn after a crew message: code first, Claude if it's on, a manager otherwise.
  async answer(pid, sent) {
    const text = sent.text, now = Date.now();
    let t = triage(this.s, pid, text, now);
    if (t.need) {
      const today = new Date().toISOString().slice(0, 10), key = "ai:" + today;
      const used = (await this.ctx.storage.get(key)) || 0;
      if (used < parseInt(this.env.AI_DAILY_LIMIT || "300", 10)) {
        const c = await ask(this.env, this.s, pid, text, now);
        if (c) { t = c; await this.ctx.storage.put(key, used + 1); }
      }
    }
    let rid = null;
    for (const act of t.acts) {
      try { rid = this.apply(act, pid, { ai: true }).meta.id; }
      catch (e) { if (!(e instanceof RuleError)) throw e; t = { reply: (e.message !== e.code ? e.message + " " : "") + "I sent this to your manager.", need: true }; break; }
    }
    this.apply({ type: "msg.reply", pid, text: t.reply, re: sent.meta.id, escalate: !!t.need, rid }, null, { sys: true });
  }

  webSocketMessage() {} // clients only listen; "ping" is answered automatically
  webSocketClose(ws, code) { try { ws.close(code === 1005 ? 1000 : code, "bye"); } catch {} }
}
