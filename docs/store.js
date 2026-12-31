// Where the venue's state lives. Both stores give the views the same things:
//   state, me (who you're acting as), subscribe(fn), dispatch(action, {as}), status.
// LocalStore: the demo on this device, no server, survives refresh, syncs across tabs.
// RemoteStore: a real (or shared demo) venue on the server, live over a WebSocket, with a send
// queue so a count typed in a dead spot goes out when the signal comes back.
import { reduce, triage, RuleError } from "./core.js";
import { seedDemo } from "./seed.js";
import { API_BASE } from "./config.js";

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join("");
const ls = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }, del(k) { try { localStorage.removeItem(k); } catch {} } };
export { ls };

// ---------- the API ----------
export const token = { get: () => ls.get("servops-token"), set: t => ls.set("servops-token", t), clear: () => ls.del("servops-token") };
export async function api(path, { method = "GET", body } = {}) {
  let r;
  try {
    r = await fetch(API_BASE + path, { method, headers: { "Content-Type": "application/json", ...(token.get() ? { Authorization: "Bearer " + token.get() } : {}) }, body: body ? JSON.stringify(body) : undefined });
  } catch { const e = new Error("network"); e.code = "network"; throw e; }
  let data = {}; try { data = await r.json(); } catch {}
  if (!r.ok) { const e = new Error(data.message || data.error || "error"); e.code = data.error || "error"; e.status = r.status; e.data = data; if (r.status === 401 && e.code === "login_required") token.clear(); throw e; }
  return data;
}
export async function health() {
  try { const c = new AbortController(); const t = setTimeout(() => c.abort(), 4000); const r = await fetch(API_BASE + "/api/health", { signal: c.signal }); clearTimeout(t); return r.ok ? await r.json() : null; } catch { return null; }
}

class Base {
  constructor() { this.subs = new Set(); this.status = "local"; }
  subscribe(fn) { this.subs.add(fn); return () => this.subs.delete(fn); }
  emit(change) { for (const f of this.subs) f(change); }
}

// ---------- offline demo ----------
const DEMO_KEY = "servops-demo-v1";
export class LocalStore extends Base {
  constructor() {
    super();
    this.mode = "local"; this.demo = true;
    const saved = ls.get(DEMO_KEY);
    // The sample night is built around "now"; after 12 hours it's rebuilt so doors are always ahead.
    if (saved && saved.state && Date.now() - saved.made < 12 * 3600e3) { this.state = saved.state; this.me = saved.me; this.made = saved.made; }
    else this.fresh();
    try { this.ch = new BroadcastChannel("servops-demo"); this.ch.onmessage = e => { this.state = e.data.state; this.emit({ remote: true }); }; } catch {}
  }
  fresh() { this.made = Date.now(); this.state = seedDemo({ now: this.made, seed: this.made % 9973 }); this.me = this.me || "dana"; this.save(); }
  save() { ls.set(DEMO_KEY, { state: this.state, me: this.me, made: this.made }); }
  reset() { this.me = "dana"; this.fresh(); this.emit({ reset: true }); if (this.ch) this.ch.postMessage({ state: this.state }); }
  setAs(pid) { this.me = pid; this.save(); this.emit({ as: true }); }
  apply(act, by, extra = {}) {
    const a = { ...act, meta: { id: newId(), at: Date.now(), by, ...extra } };
    this.state = reduce(this.state, a);
    this.save(); this.emit({ act: a }); if (this.ch) this.ch.postMessage({ state: this.state });
    return a;
  }
  async dispatch(act, { as } = {}) {
    const by = as || this.me, a = this.apply(act, by);
    if (act.type === "msg.send") setTimeout(() => this.answer(by, a), 650);
    return { ok: true, id: a.meta.id };
  }
  // The same turn the server takes: code first. Claude isn't reachable from the offline demo, so
  // anything code can't place goes to the manager, exactly as on a server with no API key.
  answer(pid, sent) {
    let t = triage(this.state, pid, sent.text), rid = null;
    for (const act of t.acts) { try { rid = this.apply(act, pid, { ai: true }).meta.id; } catch (e) { if (!(e instanceof RuleError)) throw e; t = { reply: "I sent this to your manager.", need: true }; break; } }
    this.apply({ type: "msg.reply", pid, text: t.reply, re: sent.meta.id, escalate: !!t.need, rid }, null, { sys: true });
  }
}

// ---------- a venue on the server ----------
const QUEUE_KEY = "servops-queue";
const QUEUEABLE = ["count.submit", "req.create", "task.done", "msg.send", "req.pick", "req.deliver"];
export class RemoteStore extends Base {
  constructor(venue, user) {
    super();
    this.mode = "remote"; this.vid = venue.id; this.demo = !!venue.demo; this.venue = venue;
    this.realMe = user.id; this.me = user.id; this.state = null; this.status = "connecting"; this.retry = 1000;
    this.queue = (ls.get(QUEUE_KEY) || []).filter(q => q.vid === this.vid);
    addEventListener("online", () => { this.connect(); this.flush(); });
  }
  async load() {
    const { state } = await api("/api/v/" + this.vid + "/state");
    this.state = state; this.emit({ loaded: true });
    if (!this.ws || this.ws.readyState > 1) this.connect();
    this.flush();
  }
  setAs(pid) { this.me = pid; this.emit({ as: true }); }
  setStatus(s) { if (this.status !== s) { this.status = s; this.emit({ status: s }); } }
  connect() {
    if (this.closed || !token.get()) return;
    try { if (this.ws) this.ws.close(); } catch {}
    const url = API_BASE.replace(/^http/, "ws") + "/api/v/" + this.vid + "/live";
    let ws;
    try { ws = new WebSocket(url, ["servops", token.get()]); } catch { this.setStatus("offline"); return; }
    this.ws = ws;
    ws.onopen = () => { this.retry = 1000; this.setStatus("live"); clearInterval(this.ping); this.ping = setInterval(() => { try { ws.send("ping"); } catch {} }, 25000); };
    ws.onmessage = e => {
      if (e.data === "pong") return;
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === "hello") { if (!this.state || m.seq !== this.state.seq) this.load().catch(() => {}); return; }
      if (m.t === "tick" && this.state) { if (m.seq === this.state.seq + 1) this.state.seq = m.seq; else this.load().catch(() => {}); return; }
      if (m.t === "act" && this.state) {
        // Apply the server's stamped action locally; if anything is out of step, fetch the whole state.
        if (m.seq !== this.state.seq + 1) { this.load().catch(() => {}); return; }
        try { this.state = reduce(this.state, m.a); this.state.seq = m.seq; this.emit({ act: m.a }); } catch { this.load().catch(() => {}); }
      }
    };
    ws.onclose = e => {
      clearInterval(this.ping); if (this.ws !== ws) return;
      this.setStatus("offline");
      if (e.code === 4001 || e.code === 4002) { this.emit({ removed: true }); return; }
      setTimeout(() => this.connect(), this.retry); this.retry = Math.min(this.retry * 2, 15000);
    };
  }
  close() { this.closed = true; try { this.ws && this.ws.close(); } catch {} }
  async dispatch(act, { as } = {}) {
    const who = as || (this.me !== this.realMe ? this.me : undefined);
    try {
      const r = await api("/api/v/" + this.vid + "/act", { method: "POST", body: { action: act, as: who } });
      if (this.status !== "live") this.load().catch(() => {});
      return r;
    } catch (e) {
      if (e.code === "network" && QUEUEABLE.includes(act.type)) {
        this.queue.push({ vid: this.vid, act, as: who, at: Date.now() }); this.saveQueue(); this.emit({ queued: true });
        return { queued: true };
      }
      throw e;
    }
  }
  saveQueue() { const others = (ls.get(QUEUE_KEY) || []).filter(q => q.vid !== this.vid); ls.set(QUEUE_KEY, [...others, ...this.queue]); }
  // shortcut: a send that reached the server but lost its reply is retried once more; add an idempotency key if that shows up in pilots.
  async flush() {
    if (this.flushing || !this.queue.length) return;
    this.flushing = true;
    try {
      while (this.queue.length) {
        const q = this.queue[0];
        try { await api("/api/v/" + this.vid + "/act", { method: "POST", body: { action: q.act, as: q.as } }); }
        catch (e) { if (e.code === "network") break; this.emit({ dropped: e }); }
        this.queue.shift(); this.saveQueue(); this.emit({ queued: true });
      }
    } finally { this.flushing = false; }
  }
}
