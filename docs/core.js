// ServOps core: the game-night state and every rule for changing it.
// The same file runs in the browser (the offline demo) and in each venue's Durable Object
// (real venues), so a rule enforced here is enforced everywhere. Pure functions: no DOM, no network.
//
// Every change is an action { type, ...payload } plus meta { id, at, by, sys?, ai? } that only the
// store or the server writes. reduce() validates, checks permissions and returns a new state or throws.

export const ROLES = ["crew", "lead", "warehouse", "manager"];
export const ROLE_LABEL = { crew: "Bar back", lead: "Bar lead", warehouse: "Warehouse", manager: "Manager" };
export const OFFICE = ["warehouse", "manager"]; // roles that need an emailed sign-in, never a bare invite link
export const FAMILIES = { beer: "Beer", wine: "Wine", spirits: "Spirits", mixers: "Mixers and garnish", supplies: "Supplies" };
export const STATUS_LABEL = { open: "Requested", assigned: "Assigned", picked: "Picked up", delivered: "Delivered", void: "Void" };
export const MAX = { name: 60, text: 500, note: 200, items: 200, bars: 60, tasks: 40, events: 300, people: 400, qty: 999, reqPerEvent: 3000, thread: 200, keepEvents: 6 };

export class RuleError extends Error { constructor(code, msg) { super(msg || code); this.code = code; } }
const fail = (code, msg) => { throw new RuleError(code, msg); };

export function empty(venue = {}) {
  return { v: 1, seq: 0, venue: { id: venue.id || "", name: str(venue.name || "My venue", MAX.name), demo: !!venue.demo },
    people: {}, items: {}, bars: {}, tasks: {}, events: {}, requests: {}, threads: {}, reports: {} };
}

// ---------- input cleaning (everything an action carries passes through these) ----------
export function str(v, max, required = false) {
  const s = String(v ?? "").replace(/[\u0000-\u001f\u007f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
  if (required && !s) fail("required");
  return s;
}
const int = (v, lo, hi) => { const n = Math.round(Number(v)); if (!Number.isFinite(n) || n < lo || n > hi) fail("bad_number"); return n; };
const idOk = v => typeof v === "string" && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const need = (obj, id, code) => { if (!idOk(id) || !Object.hasOwn(obj, id)) fail(code); return obj[id]; };

// ---------- selectors ----------
export const roleOf = (s, pid) => (s.people[pid] && s.people[pid].active !== false ? s.people[pid].role : null);
export const sortedEvents = s => Object.values(s.events).sort((a, b) => a.doors - b.doors);
// The event people are working: the live one, else the next scheduled, else the most recent.
export function currentEvent(s, now = Date.now()) {
  const ev = sortedEvents(s);
  return ev.find(e => e.status === "live") || ev.find(e => e.status === "scheduled" && e.doors > now - 6 * 3600e3) || ev[ev.length - 1] || null;
}
export const barOf = (s, eid, pid) => (s.events[eid] && s.events[eid].staff[pid]) || null;
export const partners = (s, eid, pid) => { const e = s.events[eid], b = barOf(s, eid, pid); return !b ? [] : Object.keys(e.staff).filter(p => p !== pid && e.staff[p] === b && s.people[p]).map(p => s.people[p]); };
export const sortedTasks = (s, phase) => Object.values(s.tasks).filter(t => !phase || t.phase === phase).sort((a, b) => b.mins - a.mins || a.text.localeCompare(b.text));
export function taskDone(s, eid, pid, t) {
  const e = s.events[eid]; if (!e) return false;
  if (t.auto) { const b = barOf(s, eid, pid); return !!(b && e.counts[b] && e.counts[b][t.auto]); }
  return !!(e.done[pid] && e.done[pid][t.id]);
}
export function nextTask(s, eid, pid) {
  const e = s.events[eid]; if (!e) return null;
  const phase = e.status === "live" && Date.now() > e.doors + 3600e3 ? "close" : "prep";
  return sortedTasks(s, phase).find(t => !taskDone(s, eid, pid, t)) || null;
}
export const eventRequests = (s, eid) => Object.values(s.requests).filter(r => r.eid === eid).sort((a, b) => b.at - a.at);
export const lastStamp = r => r.log[r.log.length - 1];
export const reqLabel = (s, r) => r.kind === "facilities" ? (r.note || "Facilities") : r.items.map(l => l.qty + " " + unitWord(s.items[l.iid], l.qty) + " " + itemName(s, l.iid)).join(", ");
export const itemName = (s, iid) => (s.items[iid] ? s.items[iid].name : "Removed item");
export const unitWord = (it, n) => { const u = (it && it.unit) || "unit"; return n === 1 ? u : u.endsWith("s") ? u : u + (/(x|ch|sh)$/.test(u) ? "es" : "s"); };
export const minutes = ms => Math.max(0, Math.round(ms / 60000));

// What a person may see. Message threads are private to their owner and managers.
export function view(s, pid) {
  if (roleOf(s, pid) === "manager") return s;
  return { ...s, threads: s.threads[pid] ? { [pid]: s.threads[pid] } : {} };
}
// Whether a broadcast action may be sent to this person (same rule as view()).
export const visibleTo = (s, act, pid) => !act.type.startsWith("msg.") || roleOf(s, pid) === "manager" || (act.pid || act.meta.by) === pid;

// ---------- actions ----------
const ANY = ROLES, MGR = ["manager"], WH = ["warehouse", "manager"];
const H = {};
const def = (type, roles, run) => { H[type] = { roles, run }; };

def("venue.rename", MGR, (s, p) => { s.venue.name = str(p.name, MAX.name, true); });

// System only: the server keeps people in step with memberships in the accounts database.
def("people.sync", null, (s, p) => {
  const next = {};
  for (const x of (p.people || []).slice(0, MAX.people)) {
    if (!idOk(x.id) || !ROLES.includes(x.role)) continue;
    next[x.id] = { id: x.id, name: str(x.name, MAX.name) || "Crew member", role: x.role, active: true };
  }
  // People who left stay as inactive so old requests and reports still show their names.
  for (const [id, old] of Object.entries(s.people)) if (!next[id]) next[id] = old.sample ? old : { ...old, active: false };
  s.people = next;
});

def("item.save", MGR, (s, p, m) => {
  const id = p.id && s.items[p.id] ? p.id : m.id;
  if (!s.items[id] && Object.keys(s.items).length >= MAX.items) fail("too_many");
  const fam = Object.hasOwn(FAMILIES, p.fam) ? p.fam : "supplies";
  const aliases = (Array.isArray(p.aliases) ? p.aliases : String(p.aliases || "").split(",")).map(a => str(a, 40).toLowerCase()).filter(Boolean).slice(0, 8);
  s.items[id] = { id, name: str(p.name, MAX.name, true), unit: str(p.unit, 20) || "case", fam, aliases, restock: p.restock == null ? 1 : int(p.restock, 1, MAX.qty) };
});
def("item.remove", MGR, (s, p) => { need(s.items, p.id, "no_item"); delete s.items[p.id]; for (const b of Object.values(s.bars)) delete b.pars[p.id]; });

def("bar.save", MGR, (s, p, m) => {
  const id = p.id && s.bars[p.id] ? p.id : m.id;
  if (!s.bars[id] && Object.keys(s.bars).length >= MAX.bars) fail("too_many");
  s.bars[id] = { id, name: str(p.name, MAX.name, true), zone: str(p.zone, 40), pars: s.bars[id] ? s.bars[id].pars : {} };
});
def("bar.remove", MGR, (s, p) => { need(s.bars, p.id, "no_bar"); delete s.bars[p.id]; for (const e of Object.values(s.events)) for (const k in e.staff) if (e.staff[k] === p.id) delete e.staff[k]; });
def("par.set", MGR, (s, p) => {
  const b = need(s.bars, p.bid, "no_bar"); need(s.items, p.iid, "no_item");
  const n = int(p.n, 0, MAX.qty);
  if (n === 0) delete b.pars[p.iid]; else b.pars[p.iid] = n;
});

def("task.save", MGR, (s, p, m) => {
  const id = p.id && s.tasks[p.id] ? p.id : m.id;
  if (!s.tasks[id] && Object.keys(s.tasks).length >= MAX.tasks) fail("too_many");
  const auto = p.auto === "open" || p.auto === "close" ? p.auto : (s.tasks[id] && s.tasks[id].auto) || null;
  s.tasks[id] = { id, text: str(p.text, 120, true), phase: p.phase === "close" ? "close" : "prep", mins: int(p.mins ?? 0, -600, 600), auto };
});
def("task.remove", MGR, (s, p) => { need(s.tasks, p.id, "no_task"); delete s.tasks[p.id]; });
def("task.done", ANY, (s, p, m) => {
  const e = need(s.events, p.eid, "no_event"); need(s.tasks, p.tid, "no_task");
  const d = e.done[m.by] || (e.done[m.by] = {});
  if (p.done === false) delete d[p.tid]; else d[p.tid] = m.at;
});

def("event.save", MGR, (s, p, m) => {
  const id = p.id && s.events[p.id] ? p.id : m.id;
  if (!s.events[id] && Object.keys(s.events).length >= MAX.events) fail("too_many");
  const old = s.events[id];
  s.events[id] = { id, name: str(p.name, MAX.name, true), doors: int(p.doors, 0, 8.64e15), status: old ? old.status : "scheduled",
    staff: old ? old.staff : (p.copyFrom && s.events[p.copyFrom] ? { ...s.events[p.copyFrom].staff } : {}), done: old ? old.done : {}, counts: old ? old.counts : {} };
});
def("event.remove", MGR, (s, p) => {
  const e = need(s.events, p.eid, "no_event");
  if (e.status === "live") fail("event_live", "Close the night before deleting it.");
  delete s.events[p.eid]; delete s.reports[p.eid];
  for (const [id, r] of Object.entries(s.requests)) if (r.eid === p.eid) delete s.requests[id];
});
def("event.status", MGR, (s, p, m) => {
  const e = need(s.events, p.eid, "no_event");
  if (!["scheduled", "live", "closed"].includes(p.status)) fail("bad_status");
  if (p.status === "live") for (const o of Object.values(s.events)) if (o.status === "live" && o.id !== e.id) fail("other_live", "Close " + o.name + " first.");
  e.status = p.status;
  if (p.status === "closed") { s.reports[e.id] = report(s, e.id, m.at); prune(s); }
  else delete s.reports[e.id];
});
def("staff.set", MGR, (s, p) => {
  const e = need(s.events, p.eid, "no_event"); need(s.people, p.pid, "no_person");
  if (p.bid == null || p.bid === "") delete e.staff[p.pid]; else { need(s.bars, p.bid, "no_bar"); e.staff[p.pid] = p.bid; }
});

// Crew and leads work their own bar; warehouse and managers can act for any bar.
function ownBar(s, m, eid, bid) {
  const role = roleOf(s, m.by);
  if (WH.includes(role)) return;
  if (barOf(s, eid, m.by) !== bid) fail("not_your_bar", "You can only do that for the bar you're on tonight.");
}

def("count.submit", ANY, (s, p, m) => {
  const e = need(s.events, p.eid, "no_event"); const b = need(s.bars, p.bid, "no_bar");
  if (e.status === "closed") fail("event_closed", "This night is closed.");
  ownBar(s, m, e.id, b.id);
  const phase = p.phase === "close" ? "close" : "open";
  const items = {};
  for (const [iid, n] of Object.entries(p.items || {})) { if (!s.items[iid]) continue; items[iid] = int(n, 0, MAX.qty); }
  if (!Object.keys(items).length) fail("empty_count", "Enter at least one count.");
  (e.counts[b.id] || (e.counts[b.id] = {}))[phase] = { items, by: m.by, at: m.at, via: p.via === "voice" ? "voice" : "tap" };
});

def("req.create", ANY, (s, p, m) => {
  const e = need(s.events, p.eid, "no_event"); const b = need(s.bars, p.bid, "no_bar");
  if (e.status === "closed") fail("event_closed", "This night is closed.");
  ownBar(s, m, e.id, b.id);
  if (eventRequests(s, e.id).length >= MAX.reqPerEvent) fail("too_many");
  const kind = p.kind === "facilities" ? "facilities" : "restock";
  const lines = [];
  if (kind === "restock") {
    for (const l of (p.items || []).slice(0, 30)) { if (!s.items[l.iid]) continue; lines.push({ iid: l.iid, qty: int(l.qty, 1, MAX.qty) }); }
    if (!lines.length) fail("no_items", "Pick at least one item.");
  }
  const note = str(p.note, MAX.note, kind === "facilities");
  s.requests[m.id] = { id: m.id, eid: e.id, bid: b.id, kind, level: p.level === "out" ? "out" : "low", items: lines, note,
    status: "open", by: m.by, via: m.ai ? "assistant" : p.via === "voice" ? "voice" : "tap", at: m.at, runner: null, log: [{ s: "open", by: m.by, at: m.at }] };
});
function step(s, p, m, from, to) {
  const r = need(s.requests, p.rid, "no_request");
  if (!from.includes(r.status)) fail("bad_state", "That request is already " + STATUS_LABEL[r.status].toLowerCase() + ".");
  const role = roleOf(s, m.by);
  if (!WH.includes(role) && !(to !== "assigned" && r.runner === m.by)) fail("forbidden");
  r.status = to; r.log.push({ s: to, by: m.by, at: m.at });
  return r;
}
def("req.assign", ANY, (s, p, m) => {
  need(s.people, p.runner, "no_person");
  const r = step(s, p, m, ["open", "assigned"], "assigned");
  r.runner = p.runner; r.log[r.log.length - 1].runner = p.runner;
});
def("req.pick", ANY, (s, p, m) => { step(s, p, m, ["open", "assigned"], "picked"); });
def("req.deliver", ANY, (s, p, m) => { step(s, p, m, ["open", "assigned", "picked"], "delivered"); });
// Nothing disappears: a cancelled request is stamped void and stays on the record.
def("req.void", ANY, (s, p, m) => {
  const r = need(s.requests, p.rid, "no_request");
  if (r.status === "delivered" || r.status === "void") fail("bad_state", "That request is already " + STATUS_LABEL[r.status].toLowerCase() + ".");
  if (r.by !== m.by && !WH.includes(roleOf(s, m.by))) fail("forbidden");
  r.status = "void"; r.log.push({ s: "void", by: m.by, at: m.at, why: str(p.why, MAX.note) });
});

// Messages: a crew member writes to the ops assistant; the assistant (system) or a manager replies.
const thread = (s, pid) => { const t = s.threads[pid] || (s.threads[pid] = []); if (t.length >= MAX.thread) t.splice(0, t.length - MAX.thread + 1); return t; };
def("msg.send", ANY, (s, p, m) => {
  const ev = currentEvent(s, m.at);
  thread(s, m.by).push({ id: m.id, eid: ev ? ev.id : null, from: "crew", by: m.by, text: str(p.text, MAX.text, true), at: m.at, need: false, done: null });
});
def("msg.reply", ["manager"], (s, p, m) => {
  need(s.people, p.pid, "no_person");
  const t = thread(s, p.pid);
  if (p.re) { const q = t.find(x => x.id === p.re); if (!q) fail("no_message"); if (p.escalate && m.sys) q.need = true; else if (!m.sys) { q.need = false; q.done = m.at; } }
  t.push({ id: m.id, eid: (t[t.length - 1] || {}).eid || null, from: m.sys ? "ai" : "mgr", by: m.sys ? null : m.by, text: str(p.text, MAX.text, true), at: m.at, need: false, done: null, rid: idOk(p.rid) ? p.rid : null, re: p.re || null });
});
def("msg.resolve", MGR, (s, p, m) => { const q = (s.threads[p.pid] || []).find(x => x.id === p.mid); if (!q) fail("no_message"); q.need = false; q.done = m.at; });

export const ACTIONS = Object.keys(H);

// Applies one action. Never mutates the input state.
export function reduce(state, act) {
  const m = act.meta; if (!m || !m.id || !m.at) fail("no_meta");
  const h = Object.hasOwn(H, act.type) ? H[act.type] : null; if (!h) fail("unknown_action");
  if (!m.sys) {
    if (!h.roles) fail("forbidden");
    const role = roleOf(state, m.by);
    if (!role) fail("not_a_member", "You're not on this venue's team any more.");
    if (!h.roles.includes(role)) fail("forbidden", "Your role can't do that.");
  }
  const s = structuredClone(state);
  h.run(s, act, m);
  s.seq = (state.seq || 0) + 1;
  return s;
}

// Keeps the detail of the last few closed nights; older nights keep only their report.
// shortcut: whole-venue state lives in one Durable Object value (fine to ~2 MB); move requests to SQLite rows if venues need full-season detail.
function prune(s) {
  const closed = sortedEvents(s).filter(e => e.status === "closed");
  const old = new Set(closed.slice(0, Math.max(0, closed.length - MAX.keepEvents)).map(e => e.id));
  if (!old.size) return;
  for (const [id, r] of Object.entries(s.requests)) if (old.has(r.eid)) delete s.requests[id];
  for (const pid in s.threads) s.threads[pid] = s.threads[pid].filter(x => !old.has(x.eid));
  for (const id of old) { s.events[id].counts = {}; s.events[id].done = {}; }
}

// ---------- understanding what crew say ----------
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const norm = t => " " + String(t).toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9]+/g, " ").trim() + " ";

// The first quantity in a phrase: digits, or words up to ninety-nine ("twenty two", "a dozen", "a case").
// Numbers that name a place ("stand 115", "section 310") are skipped.
const PLACE = new Set(["stand", "section", "sec", "bar", "level", "suite", "gate", "door", "portal", "box", "room", "table", "upper", "lower", "club", "plaza", "loge", "row"]);
export function parseNumber(text) {
  const w = norm(text).trim().split(" ");
  for (let i = 0; i < w.length; i++) {
    const x = w[i];
    if (PLACE.has(w[i - 1])) continue;
    if (/^\d{1,3}$/.test(x)) return +x;
    if (TENS[x] != null) { const o = ONES.indexOf(w[i + 1]); return TENS[x] + (o > 0 && o < 10 ? o : 0); }
    const o = ONES.indexOf(x); if (o >= 0) return o;
    if (x === "dozen") return 12;
    if (x === "half" && w[i + 1] === "a" && w[i + 2] === "dozen") return 6;
    if (x === "couple") return 2;
    if ((x === "a" || x === "an") && w[i + 1] && !["dozen", "few", "couple", "lot", "little", "bit", "half"].includes(w[i + 1])) return 1;
  }
  return null;
}

// Items mentioned in a phrase, longest names first, no overlaps. "two light kegs" -> Light keg.
export function findItems(text, items) {
  const t = norm(text);
  const cands = [];
  for (const it of Object.values(items)) for (const name of [it.name, ...(it.aliases || [])]) {
    const n = norm(name).trim(); if (n.length < 2) continue;
    const forms = new Set([n, n + "s", n + "es", n.replace(/s$/, ""), n.replace(/y$/, "ies")]);
    // "cases of domestic" and "domestic cases" both name the unit around the item
    for (const f of forms) { let i = t.indexOf(" " + f + " "); while (i >= 0) { cands.push({ iid: it.id, i, len: f.length }); i = t.indexOf(" " + f + " ", i + 1); } }
  }
  cands.sort((a, b) => b.len - a.len || a.i - b.i);
  const taken = [], out = [];
  for (const c of cands) {
    if (taken.some(([a, b]) => c.i < b && c.i + c.len + 1 > a)) continue;
    taken.push([c.i, c.i + c.len + 1]); if (!out.some(o => o.iid === c.iid)) out.push({ iid: c.iid, i: c.i });
  }
  return out.sort((a, b) => a.i - b.i);
}

// "Twelve cases domestic, two light kegs" -> [{iid, n}] plus the parts it couldn't place.
export function parseCount(text, items) {
  const lines = [], missed = [];
  for (const seg of String(text).split(/,|;|\n|\.(?!\d)| and | then | plus /i).map(x => x.trim()).filter(Boolean)) {
    const found = findItems(seg, items), n = parseNumber(seg);
    if (found.length === 1 && n != null) { const l = lines.find(x => x.iid === found[0].iid); if (l) l.n = n; else lines.push({ iid: found[0].iid, n }); }
    else missed.push(seg);
  }
  return { lines, missed };
}

const RX = {
  fac: /\b(ice (machine|bin|well)s?|leak(ing|s)?|spill(ed)?|broken|not working|wont work|no power|outlet|lights? (are )?out|trash|garbage|clogg?ed|drain|(cooler|fridge)s? (is |are )?(warm|not cold)|warm (cooler|fridge)|register|card reader|pos|tap (is )?(broken|foaming)|co2|gas line|security|medical|fight|injur)/,
  out: /\b(out of|were out|we are out|ran out|run out|no more|kicked|empty|86d?|none left|all out|gone)\b/,
  low: /\b(low|running low|almost out|getting low|need|needs|bring|send|short on|more|restock|refill)\b/,
  status: /\b(wheres|where is|status|eta|coming|on (the|its) way|still waiting|how long)\b/,
  bar: /\b(which|what|where)\b.{0,20}\b(bar|stand|station|spot|section|post)\b|\bmy (bar|stand|spot|station)\b|\bwho (am i|is) (with|working)|\bpartner\b/,
  next: /\b(what (do|should|can) i|whats next|what now|next task|what first|first thing|to do|checklist|what else)\b/,
  doors: /\bwhen (are|is|do|does)? ?(the )?(doors|we open|puck drop|tip ?off|first pitch|kick ?off)|\bwhat time (are|is|do)\b|\bhow long (until|till|til) (doors|we open)/
};
const fmtClock = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

// Code answers what it clearly understands (free, instant, works offline). Anything else returns
// need: true and goes to the Claude assistant when it's switched on, or straight to a manager.
// Returns { reply, acts: [actions to run as this person], need }.
export function triage(s, pid, text, now = Date.now()) {
  const ev = currentEvent(s, now), t = norm(text);
  if (!ev) return { reply: "There's no game on the schedule yet. I sent your message to your manager.", acts: [], need: true };
  const bid = barOf(s, ev.id, pid), bar = bid && s.bars[bid];
  const where = bar ? bar.name : null;

  if (RX.fac.test(t)) {
    if (!bar) return { reply: "I sent this to your manager. You're not on a bar tonight, so tell them where it is.", acts: [], need: true };
    return { reply: "Sent to your manager as a facilities issue at " + where + ". You'll see it here when someone picks it up.", acts: [{ type: "req.create", eid: ev.id, bid, kind: "facilities", note: str(text, MAX.note) }], need: false };
  }
  const found = findItems(text, s.items);
  const out = RX.out.test(t), low = RX.low.test(t);
  if (found.length && (out || low) && !RX.status.test(t)) {
    if (!bar) return { reply: "You're not on a bar tonight, so I can't send a restock for you. I sent this to your manager.", acts: [], need: true };
    const n0 = found.length === 1 ? parseNumber(text) : null, n = n0 && n0 <= 50 ? n0 : null;
    const lines = found.map(f => ({ iid: f.iid, qty: n || s.items[f.iid].restock || 1 }));
    const label = lines.map(l => l.qty + " " + unitWord(s.items[l.iid], l.qty) + " " + itemName(s, l.iid)).join(", ");
    return { reply: "Sent to the warehouse: " + label + " for " + where + (out ? ", marked out." : ".") + " I'll post here when a runner picks it up.", acts: [{ type: "req.create", eid: ev.id, bid, kind: "restock", level: out ? "out" : "low", items: lines }], need: false };
  }
  if (RX.status.test(t)) {
    const mine = eventRequests(s, ev.id).filter(r => r.bid === bid && !["delivered", "void"].includes(r.status));
    if (!mine.length) return { reply: bar ? "Nothing open for " + where + " right now. Tell me what you're out of and I'll send it." : "You have nothing open right now.", acts: [], need: false };
    return { reply: mine.slice(0, 3).map(r => reqLabel(s, r) + ": " + STATUS_LABEL[r.status].toLowerCase() + (r.runner && s.people[r.runner] ? " (" + s.people[r.runner].name + ")" : "") + ", " + minutes(now - r.at) + " min ago").join(". ") + ".", acts: [], need: false };
  }
  if (RX.bar.test(t)) {
    if (!bar) return { reply: "You're not on a bar for " + ev.name + " yet. I let your manager know.", acts: [], need: true };
    const ps = partners(s, ev.id, pid).map(p => p.name);
    return { reply: "You're on " + where + (bar.zone ? " (" + bar.zone + ")" : "") + (ps.length ? " with " + ps.join(" and ") : "") + " for " + ev.name + ".", acts: [], need: false };
  }
  if (RX.next.test(t)) {
    const nt = nextTask(s, ev.id, pid);
    const lead = bar ? "You're on " + where + (partners(s, ev.id, pid).length ? " with " + partners(s, ev.id, pid).map(p => p.name).join(" and ") : "") + ". " : "";
    if (!nt) return { reply: lead + "Your list is done. Check your counts, then help your partner.", acts: [], need: false };
    const due = ev.doors - nt.mins * 60000;
    return { reply: lead + "Next: " + nt.text + (nt.phase === "prep" ? ", due by " + fmtClock(due) : "") + ".", acts: [], need: false };
  }
  if (RX.doors.test(t)) {
    const m = minutes(ev.doors - now);
    return { reply: ev.doors > now ? "Doors at " + fmtClock(ev.doors) + ", in " + m + " min." : "Doors opened at " + fmtClock(ev.doors) + ".", acts: [], need: false };
  }
  if (found.length) return { reply: "Do you need more " + found.map(f => itemName(s, f.iid)).join(" and ") + "? Say \u201cout of\u201d or \u201clow on\u201d and I'll send it to the warehouse.", acts: [], need: false };
  return { reply: "I'm not sure about that one, so I sent it to your manager. They'll answer here.", acts: [], need: true };
}

// ---------- night report: Used = opening count + delivered − closing count ----------
const median = a => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };
const pct = (a, q) => { if (!a.length) return null; const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.ceil(q * b.length) - 1)]; };

export function report(s, eid, now = Date.now()) {
  const e = s.events[eid]; if (!e) return null;
  const reqs = eventRequests(s, eid);
  const bars = [];
  for (const b of Object.values(s.bars).sort((a, c) => a.name.localeCompare(c.name))) {
    const c = e.counts[b.id] || {}, del = {};
    for (const r of reqs) if (r.bid === b.id && r.kind === "restock" && r.status === "delivered") for (const l of r.items) del[l.iid] = (del[l.iid] || 0) + l.qty;
    const ids = new Set([...Object.keys(b.pars), ...Object.keys((c.open || {}).items || {}), ...Object.keys((c.close || {}).items || {}), ...Object.keys(del)]);
    if (!ids.size) continue;
    const rows = [...ids].filter(i => s.items[i]).map(iid => {
      const open = c.open ? c.open.items[iid] ?? null : null, close = c.close ? c.close.items[iid] ?? null : null, delivered = del[iid] || 0;
      const used = open != null && close != null ? open + delivered - close : null;
      return { iid, name: s.items[iid].name, unit: s.items[iid].unit, fam: s.items[iid].fam, par: b.pars[iid] || 0, open, delivered, close, used,
        flag: open == null ? "No opening count" : close == null ? "No closing count" : used < 0 ? "Closing count is higher than opening + delivered" : "" };
    }).sort((a, c2) => Object.keys(FAMILIES).indexOf(a.fam) - Object.keys(FAMILIES).indexOf(c2.fam) || a.name.localeCompare(c2.name));
    bars.push({ bid: b.id, name: b.name, zone: b.zone, opened: c.open ? c.open.at : null, closed: c.close ? c.close.at : null, rows });
  }
  const live = reqs.filter(r => r.status !== "void");
  const done = live.filter(r => r.status === "delivered").map(r => (lastStamp(r).at - r.at) / 60000);
  const msgs = Object.values(s.threads).flat().filter(x => x.eid === eid && x.from === "crew");
  const escalated = msgs.filter(x => x.need || x.done).length;
  const staffedBars = new Set(Object.values(e.staff));
  return {
    eid, name: e.name, doors: e.doors, status: e.status, made: now, bars,
    m: {
      requests: live.length, restocks: live.filter(r => r.kind === "restock").length, facilities: live.filter(r => r.kind === "facilities").length,
      outs: live.filter(r => r.level === "out" && r.kind === "restock").length, delivered: done.length, voided: reqs.length - live.length,
      openNow: live.filter(r => r.status !== "delivered").length,
      medianMin: median(done), p90Min: pct(done, 0.9), within10: done.length ? done.filter(x => x <= 10).length / done.length : null,
      questions: msgs.length, answered: msgs.length - escalated, escalated,
      handledWithoutManager: live.filter(r => r.kind === "restock").length + (msgs.length - escalated),
      barsStaffed: staffedBars.size, openCounts: bars.filter(b => b.opened && b.opened <= e.doors).length, closeCounts: bars.filter(b => b.closed).length,
      byVoice: Object.values(e.counts).flatMap(c => [c.open, c.close]).filter(c => c && c.via === "voice").length
    }
  };
}

// A leading = + - @ would run as a formula in Excel or Sheets, so it gets a quote mark first.
const csvCell = v => { let x = v == null ? "" : String(v); if (/^[=+\-@\t\r]/.test(x) && typeof v !== "number") x = "'" + x; return /[",\n\r]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x; };
export function reportCsv(r) {
  const out = [["Event", "Bar", "Item", "Unit", "Par", "Opening", "Delivered", "Closing", "Used", "Check"]];
  for (const b of r.bars) for (const x of b.rows) out.push([r.name, b.name, x.name, x.unit, x.par, x.open, x.delivered, x.close, x.used, x.flag]);
  return out.map(row => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}
