// Every screen. Each view takes the context (state, who you are, how to act) and returns DOM.
import { h, icon, toast, dialog, clock, dayTime, ago, until, fmtMin, errText } from "./ui.js";
import { ROLE_LABEL, FAMILIES, STATUS_LABEL, currentEvent, barOf, partners, sortedTasks, taskDone, nextTask, eventRequests, lastStamp, reqLabel, itemName, unitWord, parseCount, report, reportCsv, sortedEvents, minutes, roleOf } from "./core.js";

const famClass = it => "fam-" + ((it && it.fam) || "supplies");
const personName = (s, pid) => (s.people[pid] ? s.people[pid].name : pid ? "Former member" : "Assistant");
const first = n => String(n || "").split(" ")[0];
const sample = s => s.venue.demo ? h("p", { class: "sample-note" }, "Sample data. Every name, bar and number here is made up.") : null;

// ---------- the label ----------
export function label(ctx, r, { actions = true, fresh = null } = {}) {
  const { s } = ctx, bar = s.bars[r.bid], items = r.items.map(l => s.items[l.iid]).filter(Boolean);
  const fams = [...new Set(items.map(i => i.fam))];
  const cls = ["label", r.kind === "facilities" ? "facil" : r.level === "out" && r.status !== "delivered" && r.status !== "void" ? "out" : "", r.status === "void" ? "isvoid" : "", fams.length === 1 ? "fam-" + fams[0] : ""];
  const collar = h("div", { class: "collar" + (fams.length > 1 ? " multi" : "") });
  if (fams.length > 1) { collar.style.setProperty("--c1", "var(--" + fams[0] + ")"); collar.style.setProperty("--c2", "var(--" + fams[1] + ")"); }
  const what = r.kind === "facilities" ? r.note : r.items.map(l => l.qty + " " + unitWord(s.items[l.iid], l.qty) + " " + itemName(s, l.iid)).join(" · ");
  return h("article", { class: cls, "aria-label": (r.kind === "facilities" ? "Facilities issue at " : "Restock for ") + (bar ? bar.name : "a removed bar") + ", " + STATUS_LABEL[r.status] },
    collar,
    h("div", { class: "lh" }, h("span", null, r.kind === "facilities" ? "Facilities" : "Restock", " · #", r.id.slice(-4).toUpperCase()),
      r.kind === "restock" ? (r.level === "out" ? h("span", { class: "tag-out" }, "Out") : h("span", { class: "tag-low" }, "Low")) : h("span", { class: "tag-out" }, "Needs a person")),
    h("div", { class: "perf" }),
    h("div", { class: "lb" },
      h("div", { class: "to" }, "To ", bar ? bar.name : "removed bar"),
      h("div", { class: "what" }, what),
      h("div", { class: "meta" }, "From ", personName(s, r.by), " · ", clock(r.at), r.via === "assistant" ? " · via assistant" : r.via === "voice" ? " · by voice" : "", r.note && r.kind === "restock" ? " · " + r.note : ""),
      h("div", { class: "stamps" }, r.log.slice(1).map((x, i, arr) => h("span", { class: ["stamp", "s-" + x.s, fresh && i === arr.length - 1 ? "fresh" : ""] },
        STATUS_LABEL[x.s], h("small", null, (x.s === "assigned" ? first(personName(s, x.runner)) + " · " : x.s !== "void" ? first(personName(s, x.by)) + " · " : "") + clock(x.at) + (x.why ? " · " + x.why : ""))))),
      actions ? labelActions(ctx, r) : null));
}
function labelActions(ctx, r) {
  const { s, me, role } = ctx, wh = role === "warehouse" || role === "manager", mine = r.runner === me;
  if (r.status === "delivered" || r.status === "void") return null;
  const out = [];
  if (wh && r.kind === "restock" && (r.status === "open" || r.status === "assigned")) {
    const runners = Object.values(s.people).filter(p => p.active !== false && (p.role === "warehouse" || !barOf(s, r.eid, p.id))).sort((a, b) => (a.role === "warehouse" ? 0 : 1) - (b.role === "warehouse" ? 0 : 1) || a.name.localeCompare(b.name));
    out.push(h("label", { class: "visually-hidden", for: "run-" + r.id }, "Runner"),
      h("select", { id: "run-" + r.id, class: "small", style: { width: "auto", "min-height": "36px", padding: "4px 8px" }, onchange: e => e.target.value && ctx.act("req.assign", { rid: r.id, runner: e.target.value }, "Assigned to " + personName(s, e.target.value)) },
        h("option", { value: "" }, r.runner ? "Runner: " + first(personName(s, r.runner)) : "Assign runner"), runners.map(p => h("option", { value: p.id }, p.name + (p.role === "warehouse" ? "" : " (" + ROLE_LABEL[p.role].toLowerCase() + ")")))));
  }
  if ((wh || mine) && r.status !== "picked") out.push(h("button", { class: "btn small", onclick: () => ctx.act("req.pick", { rid: r.id }, "Picked up") }, icon("truck"), "Picked up"));
  if (wh || mine) out.push(h("button", { class: "btn small primary", onclick: () => ctx.act("req.deliver", { rid: r.id }, "Delivered") }, icon("check"), r.kind === "facilities" ? "Fixed" : "Delivered"));
  if (wh || r.by === me) out.push(h("button", { class: "btn small ghost", onclick: async () => { const why = await ask(r.by === me ? "Cancel this request?" : "Void this request?", "Reason (optional)"); if (why !== null) ctx.act("req.void", { rid: r.id, why }, "Marked void. It stays on the record."); } }, "Void"));
  return out.length ? h("div", { class: "acts" }, out) : null;
}
function ask(title, fieldLabel) {
  return dialog(done => h("form", { method: "dialog", onsubmit: e => { e.preventDefault(); done(e.target.elements.v.value); } },
    h("h2", null, title), h("label", { class: "field" }, fieldLabel, h("input", { name: "v", maxlength: "200", autofocus: true })),
    h("div", { class: "row" }, h("button", { class: "btn primary" }, "Confirm"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Keep it"))), title);
}
export function confirmBox(title, body, yes) {
  return dialog(done => h("div", { class: "dlg" }, h("h2", null, title), h("p", null, body),
    h("div", { class: "row" }, h("button", { class: "btn primary", autofocus: true, onclick: () => done(true) }, yes), h("button", { class: "btn ghost", onclick: () => done(false) }, "Cancel"))), title);
}

// ---------- restock picker ----------
export function restockDialog(ctx, eid, bid, level) {
  const { s } = ctx, bar = s.bars[bid];
  const ids = [...Object.keys(bar.pars).filter(i => s.items[i]), ...Object.keys(s.items).filter(i => !bar.pars[i])];
  const chosen = new Map();
  return dialog(done => {
    const list = h("div", { class: "stack" });
    const send = h("button", { class: "btn tape block", disabled: true, onclick: async () => {
      send.setAttribute("aria-busy", "true");
      const ok = await ctx.act("req.create", { eid, bid, kind: "restock", level, items: [...chosen].map(([iid, qty]) => ({ iid, qty })) }, "Sent to the warehouse");
      if (ok) done(true); else send.removeAttribute("aria-busy");
    } }, icon("send"), "Send to warehouse");
    const drawList = () => {
      list.replaceChildren(...[...chosen].map(([iid, qty]) => h("div", { class: "spread" }, h("span", { class: "nm" }, itemName(s, iid)),
        stepper(qty, v => { chosen.set(iid, v); }, itemName(s, iid), 1))));
      send.disabled = !chosen.size;
    };
    const grid = h("div", { class: "pickgrid", role: "group", "aria-label": "Items" }, ids.map(iid => {
      const it = s.items[iid];
      return h("button", { type: "button", class: famClass(it), "aria-pressed": "false", onclick: e => {
        const b = e.currentTarget; if (chosen.has(iid)) { chosen.delete(iid); b.setAttribute("aria-pressed", "false"); } else { chosen.set(iid, it.restock || 1); b.setAttribute("aria-pressed", "true"); }
        drawList();
      } }, it.name, h("small", null, bar.pars[iid] ? "par " + bar.pars[iid] + " · " + it.unit : it.unit));
    }));
    return h("div", { class: "dlg" },
      h("div", { class: "dlg-head" }, h("h2", null, level === "out" ? "What are you out of?" : "What's running low?"), h("button", { class: "btn icon ghost", "aria-label": "Close", onclick: () => done(null) }, icon("x"))),
      h("p", { class: "muted" }, "For ", bar.name, ". Tap items, set how many, send."), grid, list, send);
  }, "Request a restock");
}
function stepper(value, onchange, name, min = 0) {
  const inp = h("input", { type: "number", inputmode: "numeric", min: String(min), max: "999", value: value == null ? "" : String(value), "aria-label": name, placeholder: "–" });
  const set = v => { inp.value = v == null ? "" : String(v); onchange(v); };
  inp.addEventListener("input", () => { const v = inp.value === "" ? null : Math.max(min, Math.min(999, parseInt(inp.value, 10) || 0)); onchange(v); });
  return h("div", { class: "stepper" },
    h("button", { type: "button", "aria-label": "One less " + name, onclick: () => set(Math.max(min, (parseInt(inp.value, 10) || 0) - 1)) }, icon("minus")), inp,
    h("button", { type: "button", "aria-label": "One more " + name, onclick: () => set(Math.min(999, (parseInt(inp.value, 10) || 0) + 1)) }, icon("plus")));
}

// ---------- crew: tonight ----------
export function tonight(ctx) {
  const { s, me } = ctx, ev = currentEvent(s);
  if (!ev) return h("div", null, head("Tonight"), empty("No game on the schedule yet", "When your manager adds the next game, your bar and checklist show up here."));
  const bid = barOf(s, ev.id, me), bar = s.bars[bid], ps = partners(s, ev.id, me), nt = nextTask(s, ev.id, me);
  const mineReq = eventRequests(s, ev.id).filter(r => (bid && r.bid === bid) || r.runner === me).filter(r => !["delivered", "void"].includes(r.status) || Date.now() - lastStamp(r).at < 30 * 60000);
  const ticket = h("section", { class: "ticket", "aria-label": "Your night" },
    h("div", { class: "top" },
      h("div", { class: "eyebrowless" }, h("span", null, ev.name), h("span", null, ev.status === "live" ? "Live" : ev.status === "closed" ? "Closed" : "Scheduled")),
      h("div", { class: "barname" }, bar ? bar.name : "No bar yet"),
      h("div", { class: "with" }, bar ? [bar.zone ? bar.zone + " · " : "", ps.length ? "With " + ps.map(p => p.name).join(" and ") : "Working solo"] : "Your manager hasn't put you on a bar. Ask in the assistant and they'll see it.")),
    h("div", { class: "doors" }, h("div", null, h("div", { class: "muted" }, "Doors " + clock(ev.doors)), h("div", { class: "big num" }, ev.doors > Date.now() ? until(ev.doors) : "Doors open")),
      h("span", { class: "muted" }, ev.doors > Date.now() ? "to doors" : "since " + clock(ev.doors))),
    nt ? h("div", { class: "next" }, h("div", { class: "muted" }, "Next" + (nt.phase === "prep" ? ", due " + clock(ev.doors - nt.mins * 60000) : "")), h("div", { class: "task" }, nt.text),
      nt.auto ? h("button", { class: "btn primary block", onclick: () => ctx.go("count") }, icon("count"), nt.auto === "open" ? "Start the opening count" : "Start the closing count")
        : h("button", { class: "btn primary block", onclick: () => ctx.act("task.done", { eid: ev.id, tid: nt.id }, "Done: " + nt.text) }, icon("check"), "Mark done"))
      : h("div", { class: "next" }, h("div", { class: "task" }, "Your list is done."), h("p", { class: "muted" }, "Help your partner or check your counts.")));
  return h("div", null,
    ticket,
    bar && ev.status !== "closed" ? h("div", { class: "quick" },
      h("button", { class: "btn tape", onclick: () => restockDialog(ctx, ev.id, bid, "out") }, icon("alert"), "We're out"),
      h("button", { class: "btn", onclick: () => restockDialog(ctx, ev.id, bid, "low") }, icon("box"), "Running low")) : null,
    h("section", { class: "section" }, h("h2", null, bar ? "Your bar's requests" : "Your requests", h("span", { class: "count" }, mineReq.length || "")),
      mineReq.length ? h("div", { class: "labels" }, mineReq.map(r => label(ctx, r))) : h("p", { class: "muted" }, "Nothing open. Tap \u201cWe're out\u201d and the warehouse sees it right away.")),
    h("section", { class: "section" }, h("h2", null, "Checklist"), checklist(ctx, ev)),
    sample(s));
}
function checklist(ctx, ev) {
  const { s, me } = ctx, tasks = sortedTasks(s);
  if (!tasks.length) return h("p", { class: "muted" }, "No checklist yet.");
  return h("ul", { class: "checklist" }, tasks.map(t => {
    const done = taskDone(s, ev.id, me, t);
    return h("li", null, h("label", { class: done ? "done" : "" },
      h("input", { type: "checkbox", checked: done, disabled: !!t.auto || ev.status === "closed", onchange: e => ctx.act("task.done", { eid: ev.id, tid: t.id, done: e.target.checked }) }),
      h("span", null, t.text, t.auto ? h("span", { class: "auto" }, " · ticks itself when the count is sent") : null),
      h("span", { class: "due" }, t.phase === "prep" ? clock(ev.doors - t.mins * 60000) : "after the game")));
  }));
}

// ---------- counts ----------
const drafts = new Map();
export function count(ctx) {
  const { s, me, role } = ctx, ev = currentEvent(s);
  if (!ev) return h("div", null, head("Count"), empty("No game on the schedule", "Counts belong to a game night."));
  const office = role === "warehouse" || role === "manager";
  let bid = barOf(s, ev.id, me);
  if (office) bid = ctx.ui.countBar && s.bars[ctx.ui.countBar] ? ctx.ui.countBar : bid || Object.keys(s.bars)[0];
  if (!bid || !s.bars[bid]) return h("div", null, head("Count"), empty("You're not on a bar yet", "Once your manager puts you on a bar, its stock list shows up here."));
  const bar = s.bars[bid];
  const phase = ctx.ui.phase || (Date.now() > ev.doors + 60 * 60000 ? "close" : "open");
  const key = ev.id + "|" + bid + "|" + phase, saved = ((ev.counts[bid] || {})[phase] || {});
  if (!drafts.has(key)) drafts.set(key, { ...(saved.items || {}) });
  const draft = drafts.get(key);
  const ids = [...Object.keys(bar.pars).filter(i => s.items[i])].sort((a, b) => Object.keys(FAMILIES).indexOf(s.items[a].fam) - Object.keys(FAMILIES).indexOf(s.items[b].fam) || s.items[a].name.localeCompare(s.items[b].name));
  for (const i of Object.keys(draft)) if (!ids.includes(i) && s.items[i]) ids.push(i);
  const rows = new Map();
  const counted = () => ids.filter(i => draft[i] != null).length;
  const status = h("span", { class: "num" });
  const paint = () => { status.textContent = counted() + " of " + ids.length + " counted"; for (const [iid, r] of rows) r.classList.toggle("under", draft[iid] != null && draft[iid] < (bar.pars[iid] || 0)); };
  const gauge = (iid) => { const par = bar.pars[iid] || 0, n = draft[iid]; const g = h("div", { class: "gauge", "aria-hidden": "true" }); for (let k = 0; k < Math.min(par, 24); k++) g.append(h("i", { class: n == null ? "" : k < n ? "f" : "m" })); return g; };
  const list = h("div", { class: "countlist" }, ids.map(iid => {
    const it = s.items[iid];
    const g = h("div");
    const row = h("div", { class: "countrow " + famClass(it) },
      h("div", null, h("div", { class: "nm" }, it.name), h("div", { class: "par" }, bar.pars[iid] ? "Par " + bar.pars[iid] + " " + unitWord(it, bar.pars[iid]) : "No par set", (draft[iid] != null && draft[iid] < (bar.pars[iid] || 0)) ? " · " + (bar.pars[iid] - draft[iid]) + " under" : ""), g),
      stepper(draft[iid], v => { if (v == null) delete draft[iid]; else draft[iid] = v; g.replaceChildren(gauge(iid)); paint(); }, it.name));
    g.append(gauge(iid)); rows.set(iid, row); return row;
  }));
  const heard = h("div", { class: "heard", "aria-live": "polite" }, "Say it like you'd say it out loud: \u201ctwelve cases domestic, two light kegs\u201d.");
  const applyText = text => {
    const { lines, missed } = parseCount(text, s.items);
    for (const l of lines) { draft[l.iid] = l.n; if (!ids.includes(l.iid)) ids.push(l.iid); }
    heard.replaceChildren(lines.length ? h("span", null, "Heard ", lines.map((l, i) => [i ? ", " : "", h("em", null, l.n + " " + itemName(s, l.iid))])) : "Didn't catch any items.", missed.length ? " · Couldn't place: " + missed.join("; ") : "");
    ctx.rerender();
    requestAnimationFrame(() => { for (const l of lines) { const r = document.querySelector("[data-count-row='" + l.iid + "']"); if (r) r.classList.add("heard"); } });
    return lines.length;
  };
  for (const [iid, r] of rows) r.dataset.countRow = iid;
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let rec = null;
  const micBtn = SR ? h("button", { class: "btn", "aria-pressed": "false", onclick: e => {
    const b = e.currentTarget;
    if (rec) { rec.stop(); return; }
    rec = new SR(); rec.lang = "en-US"; rec.interimResults = true; rec.continuous = true;
    let finalText = "";
    rec.onresult = ev2 => { let interim = ""; for (let i = ev2.resultIndex; i < ev2.results.length; i++) { const r = ev2.results[i]; if (r.isFinal) { finalText += r[0].transcript + ", "; applyText(r[0].transcript); } else interim += r[0].transcript; } if (interim) heard.textContent = "\u2026" + interim; };
    rec.onerror = ev2 => { toast(ev2.error === "not-allowed" ? "Allow the microphone to count by voice." : "Voice stopped. Type the rest.", true); };
    rec.onend = () => { rec = null; b.setAttribute("aria-pressed", "false"); b.lastChild.textContent = "Say the count"; ctx.ui.via = finalText ? "voice" : ctx.ui.via; };
    rec.start(); b.setAttribute("aria-pressed", "true"); b.lastChild.textContent = "Listening. Tap to stop";
  } }, icon("mic"), h("span", null, "Say the count")) : null;
  const typed = h("input", { placeholder: "Or type it: 12 domestic, 2 light kegs", "aria-label": "Type a count in words", enterkeyhint: "done" });
  typed.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); if (applyText(typed.value)) { ctx.ui.via = "voice"; typed.value = ""; } } });
  const submit = h("button", { class: "btn primary", disabled: ev.status === "closed", onclick: async () => {
    const items = {}; for (const i of ids) if (draft[i] != null) items[i] = draft[i];
    const ok = await ctx.act("count.submit", { eid: ev.id, bid, phase, items, via: ctx.ui.via || "tap" }, (phase === "open" ? "Opening" : "Closing") + " count sent");
    if (!ok) return;
    drafts.delete(key); ctx.ui.via = null;
    const under = ids.filter(i => items[i] != null && bar.pars[i] && items[i] < bar.pars[i]);
    if (phase === "open" && under.length && ev.status !== "closed") {
      const yes = await confirmBox(under.length + " item" + (under.length > 1 ? "s are" : " is") + " under par", under.map(i => itemName(s, i) + " (" + items[i] + " of " + bar.pars[i] + ")").join(", ") + ". Ask the warehouse to bring them up to par?", "Request them");
      if (yes) ctx.act("req.create", { eid: ev.id, bid, kind: "restock", level: "low", items: under.map(i => ({ iid: i, qty: bar.pars[i] - items[i] })) }, "Sent to the warehouse");
    }
  } }, icon("send"), phase === "open" ? "Send opening count" : "Send closing count");
  paint();
  return h("div", null,
    head("Count", h("div", { class: "seg", role: "group", "aria-label": "Which count" }, ["open", "close"].map(p => h("button", { "aria-pressed": String(p === phase), onclick: () => { ctx.ui.phase = p; ctx.rerender(); } }, p === "open" ? "Opening" : "Closing")))),
    h("div", { class: "spread", style: { "margin-bottom": "12px" } },
      office ? h("label", { class: "field", style: { "min-width": "220px" } }, "Bar", h("select", { onchange: e => { ctx.ui.countBar = e.target.value; ctx.rerender(); } }, Object.values(s.bars).map(b => h("option", { value: b.id, selected: b.id === bid }, b.name)))) : h("h2", null, bar.name),
      saved.at ? h("span", { class: "pill ok" }, icon("check"), "Sent " + clock(saved.at) + " by " + first(personName(s, saved.by))) : h("span", { class: "pill mute" }, "Not sent yet")),
    h("div", { class: "mic" }, micBtn || h("span", { class: "muted" }, icon("mic")), h("div", { class: "stack", style: { gap: "8px" } }, heard, typed, SR ? null : h("small", null, "Voice counting works in Chrome and Safari. Typing works everywhere."))),
    list,
    h("div", { class: "stickybar" }, status, submit),
    sample(s));
}

// ---------- requests (crew) ----------
export function requests(ctx) {
  const { s, me } = ctx, ev = currentEvent(s);
  if (!ev) return h("div", null, head("Requests"), empty("No game on the schedule", "Requests belong to a game night."));
  const bid = barOf(s, ev.id, me);
  const list = eventRequests(s, ev.id).filter(r => r.bid === bid || r.by === me || r.runner === me);
  const active = list.filter(r => !["delivered", "void"].includes(r.status)), done = list.filter(r => ["delivered", "void"].includes(r.status));
  return h("div", null, head("Requests", bid && ev.status !== "closed" ? h("button", { class: "btn tape", onclick: () => restockDialog(ctx, ev.id, bid, "out") }, icon("plus"), "New request") : null),
    list.length ? null : empty("No requests tonight", "When you're out or low, send it from Tonight or just tell the assistant."),
    active.length ? h("section", null, h("h2", { class: "visually-hidden" }, "Open"), h("div", { class: "labels" }, active.map(r => label(ctx, r)))) : null,
    done.length ? h("section", { class: "section" }, h("h2", null, "Done tonight", h("span", { class: "count" }, done.length)), h("div", { class: "labels" }, done.map(r => label(ctx, r)))) : null,
    sample(s));
}

// ---------- the assistant ----------
const CHIPS = ["What do I do first?", "Which bar am I on?", "When are doors?", "Where's my restock?", "We're out of limes"];
export function askView(ctx) {
  const { s, me } = ctx, ev = currentEvent(s), t = (s.threads[me] || []).filter(m => !ev || m.eid === ev.id).slice(-60);
  const waiting = t.length && t[t.length - 1].from === "crew";
  const chat = h("div", { class: "chat", role: "log", "aria-live": "polite", "aria-label": "Conversation with the ops assistant" },
    t.length ? t.map(m => h("div", { class: ["bubble", m.from === "crew" ? "me" : "", m.need ? "need" : ""] },
      h("span", { class: "who" }, m.from === "crew" ? "You" : m.from === "mgr" ? personName(s, m.by) + ", manager" : "Assistant"),
      m.text, m.rid && s.requests[m.rid] ? h("div", { style: { "margin-top": "8px" } }, label(ctx, s.requests[m.rid], { actions: false })) : null,
      h("div", { class: "when" }, clock(m.at), m.need ? " · waiting on your manager" : m.done && m.from === "crew" ? " · answered" : "")))
      : h("div", { class: "empty-state" }, h("h3", null, "Ask before you hunt someone down"), h("p", null, "Tell it what you're out of and it goes straight to the warehouse. Ask what's next, which bar you're on or when doors are. Anything it can't answer goes to your manager, and their answer shows up here.")),
    waiting ? h("div", { class: "bubble" }, h("span", { class: "who" }, "Assistant"), "Looking\u2026") : null);
  const input = h("input", { placeholder: "Ask or report\u2026", "aria-label": "Message", maxlength: "500", enterkeyhint: "send" });
  const send = async text => { text = (text || "").trim(); if (!text) return; input.value = ""; await ctx.act("msg.send", { text }); };
  input.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); send(input.value); } });
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const mic = SR ? h("button", { class: "btn icon", "aria-label": "Speak your message", onclick: () => { const r = new SR(); r.lang = "en-US"; r.onresult = e => { input.value = e.results[0][0].transcript; send(input.value); }; r.onerror = () => toast("Voice didn't work. Type it instead.", true); r.start(); toast("Listening\u2026"); } }, icon("mic")) : h("span");
  setTimeout(() => scrollTo(0, document.body.scrollHeight), 30);
  return h("div", null, head("Ask"),
    h("p", { class: "muted", style: { "margin-bottom": "12px" } }, ctx.aiOn ? "Answers come from tonight's schedule and stock list. Anything unclear goes to your manager." : "Answers come from tonight's schedule and stock list. Anything it can't place goes to your manager."),
    chat,
    h("div", { class: "chips", role: "group", "aria-label": "Quick questions" }, CHIPS.map(c => h("button", { type: "button", onclick: () => send(c) }, c))),
    h("div", { class: "composer" }, input, mic, h("button", { class: "btn primary icon", "aria-label": "Send", onclick: () => send(input.value) }, icon("send"))));
}

// ---------- warehouse queue ----------
export function queue(ctx) {
  const { s } = ctx, ev = currentEvent(s);
  if (!ev) return h("div", null, head("Queue"), empty("No game on the schedule", "Restock requests show up here during a game night."));
  const f = ctx.ui.qf || "open";
  const all = eventRequests(s, ev.id).filter(r => r.kind === "restock");
  const pri = r => (r.level === "out" ? 0 : 1) * 1e13 + r.at;
  const groups = { open: all.filter(r => r.status === "open").sort((a, b) => pri(a) - pri(b)), moving: all.filter(r => ["assigned", "picked"].includes(r.status)).sort((a, b) => a.at - b.at), done: all.filter(r => ["delivered", "void"].includes(r.status)) };
  const shown = f === "all" ? all : groups[f];
  return h("div", null,
    head("Queue", h("div", { class: "seg", role: "group", "aria-label": "Filter" }, [["open", "New " + groups.open.length], ["moving", "On the way " + groups.moving.length], ["done", "Done " + groups.done.length]].map(([k, t]) => h("button", { "aria-pressed": String(k === f), onclick: () => { ctx.ui.qf = k; ctx.rerender(); } }, t)))),
    h("p", { class: "muted", style: { "margin-bottom": "12px" } }, ev.name, " · Outs first, then oldest. Assign a runner, they mark it picked up and delivered."),
    shown.length ? h("div", { class: "labels" }, shown.map(r => label(ctx, r))) : empty(f === "open" ? "Nothing waiting" : "Nothing here yet", f === "open" ? "New requests land here the moment a bar sends them." : "Requests move here as runners pick them up and deliver."),
    sample(s));
}

// ---------- manager: the board ----------
export function board(ctx) {
  const { s } = ctx, ev = currentEvent(s);
  if (!ev) return h("div", null, head("Board"), empty("No game on the schedule", "Add a game in Schedule, put people on bars, then go live."), h("button", { class: "btn primary", onclick: () => ctx.go("schedule") }, "Open the schedule"));
  const r = report(s, ev.id), reqs = eventRequests(s, ev.id);
  const needMsgs = Object.entries(s.threads).flatMap(([pid, t]) => t.filter(m => m.need && m.eid === ev.id).map(m => ({ pid, m }))).sort((a, b) => a.m.at - b.m.at);
  const facil = reqs.filter(x => x.kind === "facilities" && !["delivered", "void"].includes(x.status));
  const late = reqs.filter(x => x.kind === "restock" && !["delivered", "void"].includes(x.status) && Date.now() - x.at > 10 * 60000);
  const nNeed = needMsgs.length + facil.length + late.length;
  const staffed = Object.values(s.bars).map(b => ({ b, people: Object.keys(ev.staff).filter(p => ev.staff[p] === b.id && s.people[p]).map(p => s.people[p]), c: ev.counts[b.id] || {}, open: reqs.filter(x => x.bid === b.id && !["delivered", "void"].includes(x.status)).length }));
  const unplaced = Object.values(s.people).filter(p => p.active !== false && (p.role === "crew" || p.role === "lead") && !ev.staff[p.id]);
  const needs = h("section", { class: "needs", "aria-label": "Needs a person" },
    h("header", null, h("span", null, "Needs a person · " + nNeed)),
    nNeed ? [
      ...needMsgs.map(({ pid, m }) => {
        const bid = barOf(s, ev.id, pid), inp = h("input", { placeholder: "Reply to " + first(personName(s, pid)), "aria-label": "Reply to " + personName(s, pid), maxlength: "500" });
        const reply = () => inp.value.trim() && ctx.act("msg.reply", { pid, text: inp.value.trim(), re: m.id }, "Sent to " + first(personName(s, pid)));
        inp.addEventListener("keydown", e => { if (e.key === "Enter") reply(); });
        return h("div", { class: "item" }, h("div", { class: "muted" }, personName(s, pid), bid ? " · " + s.bars[bid].name : " · no bar", " · ", ago(m.at)), h("div", { class: "quote" }, "\u201c", m.text, "\u201d"),
          h("div", { class: "composer", style: { position: "static", "grid-template-columns": "1fr auto auto" } }, inp, h("button", { class: "btn primary small", onclick: reply }, "Reply"), h("button", { class: "btn ghost small", onclick: () => ctx.act("msg.resolve", { pid, mid: m.id }, "Marked handled") }, "Handled")));
      }),
      ...facil.map(x => h("div", { class: "item" }, label(ctx, x))),
      late.length ? h("div", { class: "item" }, h("b", null, late.length + " restock" + (late.length > 1 ? "s" : "") + " waiting over 10 min"), h("div", { class: "muted" }, late.map(x => s.bars[x.bid].name + ": " + reqLabel(s, x) + " (" + minutes(Date.now() - x.at) + " min)").join(" · ")), h("button", { class: "btn small", onclick: () => ctx.go("queue") }, "Open the queue", icon("arrow"))) : null
    ] : h("p", { class: "empty" }, "Nothing needs you right now. Requests are going straight to the warehouse and the assistant is answering the rest."));
  const strip = h("div", { class: "strip", role: "list" },
    [[r.m.openNow, "open requests"], [fmtMin(r.m.medianMin), "median minutes to deliver"], [r.m.handledWithoutManager, "handled without you"], [r.m.barsStaffed + "/" + Object.keys(s.bars).length, "bars staffed"], [r.m.openCounts + "/" + r.bars.length, "opening counts in"]]
      .map(([v, l]) => h("div", { role: "listitem" }, h("b", { class: "num" }, v), h("span", null, l))));
  const statusBtn = ev.status === "scheduled" ? h("button", { class: "btn primary", onclick: () => ctx.act("event.status", { eid: ev.id, status: "live" }, ev.name + " is live") }, icon("play"), "Go live")
    : ev.status === "live" ? h("button", { class: "btn", onclick: async () => { if (await confirmBox("Close " + ev.name + "?", "Counts and requests lock, and the night report is saved. Make sure closing counts are in.", "Close the night")) ctx.act("event.status", { eid: ev.id, status: "closed" }, "Night closed. The report is ready."); } }, "Close the night") : null;
  return h("div", null,
    head(ev.name, h("div", { class: "row" }, h("span", { class: "pill " + (ev.status === "live" ? "ok" : "mute") }, ev.status === "live" ? "Live" : ev.status === "closed" ? "Closed" : "Scheduled"), h("span", { class: "muted" }, "Doors " + clock(ev.doors) + (ev.doors > Date.now() ? ", in " + until(ev.doors) : "")), statusBtn)),
    strip,
    h("div", { class: "grid2 section" },
      h("div", { class: "stack" }, needs,
        h("section", null, h("h2", { style: { margin: "14px 0 10px" } }, "Latest requests"), reqs.length ? h("div", { class: "labels" }, reqs.slice(0, 6).map(x => label(ctx, x))) : h("p", { class: "muted" }, "No requests yet tonight."))),
      h("section", null, h("h2", { style: { "margin-bottom": "10px" } }, "Bars"),
        h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Bar"), h("th", null, "Crew"), h("th", null, "Opening count"), h("th", { class: "n" }, "Open"))),
          h("tbody", null, staffed.map(({ b, people, c, open }) => h("tr", null, h("td", null, h("b", null, b.name), h("div", { class: "muted" }, b.zone)), h("td", null, people.length ? people.map(p => p.name).join(", ") : h("span", { class: "pill warn" }, "Nobody")),
            h("td", null, c.open ? h("span", { class: "pill ok" }, clock(c.open.at)) : h("span", { class: "pill mute" }, "Not in")), h("td", { class: "n num" }, open || "–")))))),
        unplaced.length ? h("p", { class: "muted", style: { "margin-top": "10px" } }, "Not on a bar: ", unplaced.map(p => p.name).join(", "), ". ", h("a", { href: "#/schedule" }, "Assign them")) : null)),
    sample(s));
}

// ---------- manager: schedule ----------
const toLocalInput = ms => { const d = new Date(ms); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
export function schedule(ctx) {
  const { s } = ctx, evs = sortedEvents(s);
  const sel = s.events[ctx.ui.eid] ? s.events[ctx.ui.eid] : currentEvent(s);
  const crew = Object.values(s.people).filter(p => p.active !== false && (p.role === "crew" || p.role === "lead")).sort((a, b) => a.name.localeCompare(b.name));
  const newEvent = () => dialog(done => h("form", { onsubmit: async e => { e.preventDefault(); const f = e.target.elements; const ok = await ctx.act("event.save", { name: f.name.value, doors: new Date(f.doors.value).getTime(), copyFrom: f.copy.checked && sel ? sel.id : null }, "Game added"); if (ok) done(true); } },
    h("h2", null, "Add a game"), h("label", { class: "field" }, "Name", h("input", { name: "name", required: true, maxlength: "60", placeholder: "vs. Denver", autofocus: true })),
    h("label", { class: "field" }, "Doors open", h("input", { name: "doors", type: "datetime-local", required: true, value: toLocalInput(Date.now() + 2 * 864e5) })),
    sel ? h("label", { class: "row" }, h("input", { name: "copy", type: "checkbox", checked: true, style: { width: "22px", "min-height": "22px" } }), "Copy who works where from ", sel.name) : h("input", { name: "copy", type: "hidden" }),
    h("div", { class: "row" }, h("button", { class: "btn primary" }, "Add game"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Cancel"))), "Add a game");
  return h("div", null,
    head("Schedule", h("button", { class: "btn primary", onclick: newEvent }, icon("plus"), "Add a game")),
    evs.length ? h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Game"), h("th", null, "Doors"), h("th", null, "Status"), h("th", { class: "n" }, "Staffed"))),
      h("tbody", null, evs.map(e => h("tr", { class: sel && e.id === sel.id ? "flag" : "" }, h("td", null, h("button", { class: "btn ghost small", "aria-pressed": String(!!sel && e.id === sel.id), onclick: () => { ctx.ui.eid = e.id; ctx.rerender(); } }, e.name)),
        h("td", null, dayTime(e.doors)), h("td", null, h("span", { class: "pill " + (e.status === "live" ? "ok" : "mute") }, e.status === "live" ? "Live" : e.status === "closed" ? "Closed" : "Scheduled")), h("td", { class: "n num" }, Object.keys(e.staff).length)))))) : empty("No games yet", "Add your first game, then put people on bars."),
    sel ? h("section", { class: "section" },
      h("div", { class: "spread" }, h("h2", null, "Who works where · ", sel.name),
        h("div", { class: "row" },
          sel.status === "scheduled" ? h("button", { class: "btn", onclick: () => ctx.act("event.status", { eid: sel.id, status: "live" }, sel.name + " is live") }, icon("play"), "Go live") : null,
          sel.status !== "live" ? h("button", { class: "btn ghost", onclick: async () => { if (await confirmBox("Delete " + sel.name + "?", "Its requests, counts and report go too.", "Delete")) ctx.act("event.remove", { eid: sel.id }, "Deleted"); } }, icon("trash"), "Delete") : null)),
      h("label", { class: "field", style: { "max-width": "320px", margin: "10px 0" } }, "Doors open", h("input", { type: "datetime-local", value: toLocalInput(sel.doors), disabled: sel.status === "closed", onchange: e => ctx.act("event.save", { id: sel.id, name: sel.name, doors: new Date(e.target.value).getTime() }, "Doors time saved") })),
      crew.length ? h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Person"), h("th", null, "Role"), h("th", null, "Bar"))),
        h("tbody", null, crew.map(p => h("tr", null, h("td", null, p.name), h("td", null, ROLE_LABEL[p.role]),
          h("td", null, h("select", { "aria-label": "Bar for " + p.name, disabled: sel.status === "closed", style: { "min-height": "38px", padding: "4px 8px" }, onchange: e => ctx.act("staff.set", { eid: sel.id, pid: p.id, bid: e.target.value || null }, p.name + " → " + (e.target.value ? s.bars[e.target.value].name : "no bar")) },
            h("option", { value: "" }, "Not working"), Object.values(s.bars).map(b => h("option", { value: b.id, selected: sel.staff[p.id] === b.id }, b.name))))))))) : empty("No crew yet", "Invite your crew from Team, then put them on bars here.")) : null,
    sample(s));
}

// ---------- manager: setup (pars, items, bars, checklist) ----------
export function setup(ctx) {
  const { s } = ctx, tab = ctx.ui.setup || "pars";
  const tabs = h("div", { class: "seg", role: "group", "aria-label": "Setup" }, [["pars", "Pars"], ["items", "Items"], ["bars", "Bars"], ["tasks", "Checklist"]].map(([k, t]) => h("button", { "aria-pressed": String(k === tab), onclick: () => { ctx.ui.setup = k; ctx.rerender(); } }, t)));
  let body;
  const items = Object.values(s.items).sort((a, b) => Object.keys(FAMILIES).indexOf(a.fam) - Object.keys(FAMILIES).indexOf(b.fam) || a.name.localeCompare(b.name));
  const bars = Object.values(s.bars).sort((a, b) => a.name.localeCompare(b.name));
  if (tab === "pars") {
    body = bars.length && items.length ? h("div", null, h("p", { class: "muted", style: { "margin-bottom": "10px" } }, "How much of each item a bar should start the night with. Leave blank for items a bar doesn't carry. Counts and restocks are measured against these."),
      h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Item"), bars.map(b => h("th", { class: "n" }, b.name)))),
        h("tbody", null, items.map(it => h("tr", null, h("td", null, h("span", { class: "swatch " + famClass(it) }), it.name, h("span", { class: "muted" }, " · " + it.unit)),
          bars.map(b => h("td", { class: "n" }, h("input", { class: "par-input num", type: "number", inputmode: "numeric", min: "0", max: "999", value: b.pars[it.id] || "", "aria-label": it.name + " par at " + b.name,
            onchange: e => ctx.act("par.set", { bid: b.id, iid: it.id, n: e.target.value || 0 }) })))))))))
      : empty("Add bars and items first", "Pars need at least one bar and one item.");
  } else if (tab === "items") {
    const edit = it => dialog(done => h("form", { onsubmit: async e => { e.preventDefault(); const f = e.target.elements; if (await ctx.act("item.save", { id: it && it.id, name: f.name.value, unit: f.unit.value, fam: f.fam.value, restock: f.restock.value, aliases: f.aliases.value }, "Saved")) done(true); } },
      h("h2", null, it ? "Edit " + it.name : "Add an item"),
      h("label", { class: "field" }, "Name", h("input", { name: "name", required: true, maxlength: "60", value: it ? it.name : "", autofocus: true })),
      h("div", { class: "row" }, h("label", { class: "field", style: { flex: "1" } }, "Counted in", h("input", { name: "unit", maxlength: "20", value: it ? it.unit : "case", placeholder: "case, keg, bottle" })),
        h("label", { class: "field", style: { flex: "1" } }, "Usual restock", h("input", { name: "restock", type: "number", min: "1", max: "999", value: it ? it.restock : 1 }))),
      h("label", { class: "field" }, "Family", h("select", { name: "fam" }, Object.entries(FAMILIES).map(([k, v]) => h("option", { value: k, selected: it ? it.fam === k : k === "beer" }, v)))),
      h("label", { class: "field" }, "Other names crews use", h("span", { class: "hint" }, "Comma separated. Helps voice counts and the assistant: bud light, lite"), h("input", { name: "aliases", maxlength: "300", value: it ? it.aliases.join(", ") : "" })),
      h("div", { class: "row" }, h("button", { class: "btn primary" }, "Save"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Cancel"),
        it ? h("button", { type: "button", class: "btn ghost", onclick: async () => { if (await confirmBox("Remove " + it.name + "?", "It comes off every par sheet. Past reports keep it.", "Remove") && await ctx.act("item.remove", { id: it.id }, "Removed")) done(true); } }, icon("trash"), "Remove") : null)), "Item");
    body = h("div", null, h("button", { class: "btn primary", onclick: () => edit(null), style: { "margin-bottom": "12px" } }, icon("plus"), "Add an item"),
      h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Item"), h("th", null, "Family"), h("th", null, "Unit"), h("th", { class: "n" }, "Restock"), h("th", null, "Also called"), h("th", null, ""))),
        h("tbody", null, items.map(it => h("tr", null, h("td", null, h("b", null, it.name)), h("td", null, h("span", { class: "swatch " + famClass(it) }), FAMILIES[it.fam]), h("td", null, it.unit), h("td", { class: "n" }, it.restock), h("td", { class: "muted" }, it.aliases.join(", ")),
          h("td", null, h("button", { class: "btn small ghost", "aria-label": "Edit " + it.name, onclick: () => edit(it) }, icon("edit")))))))));
  } else if (tab === "bars") {
    const edit = b => dialog(done => h("form", { onsubmit: async e => { e.preventDefault(); const f = e.target.elements; if (await ctx.act("bar.save", { id: b && b.id, name: f.name.value, zone: f.zone.value }, "Saved")) done(true); } },
      h("h2", null, b ? "Edit " + b.name : "Add a bar or stand"), h("label", { class: "field" }, "Name", h("input", { name: "name", required: true, maxlength: "60", value: b ? b.name : "", placeholder: "Stand 115", autofocus: true })),
      h("label", { class: "field" }, "Area", h("input", { name: "zone", maxlength: "40", value: b ? b.zone : "", placeholder: "Plaza Concourse" })),
      h("div", { class: "row" }, h("button", { class: "btn primary" }, "Save"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Cancel"),
        b ? h("button", { type: "button", class: "btn ghost", onclick: async () => { if (await confirmBox("Remove " + b.name + "?", "People on it tonight lose their spot.", "Remove") && await ctx.act("bar.remove", { id: b.id }, "Removed")) done(true); } }, icon("trash"), "Remove") : null)), "Bar");
    body = h("div", null, h("button", { class: "btn primary", onclick: () => edit(null), style: { "margin-bottom": "12px" } }, icon("plus"), "Add a bar"),
      bars.length ? h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Bar"), h("th", null, "Area"), h("th", { class: "n" }, "Items on par sheet"), h("th", null, ""))),
        h("tbody", null, bars.map(b => h("tr", null, h("td", null, h("b", null, b.name)), h("td", null, b.zone), h("td", { class: "n" }, Object.keys(b.pars).length), h("td", null, h("button", { class: "btn small ghost", "aria-label": "Edit " + b.name, onclick: () => edit(b) }, icon("edit")))))))) : empty("No bars yet", "Add every bar, stand and pantry your crews stock."));
  } else {
    const tasks = sortedTasks(s);
    const edit = t => dialog(done => h("form", { onsubmit: async e => { e.preventDefault(); const f = e.target.elements; const ph = f.phase.value; if (await ctx.act("task.save", { id: t && t.id, text: f.text.value, phase: ph, mins: ph === "prep" ? +f.mins.value : -150 - (+f.mins.value || 0) }, "Saved")) done(true); } },
      h("h2", null, t ? "Edit task" : "Add a task"), h("label", { class: "field" }, "Task", h("input", { name: "text", required: true, maxlength: "120", value: t ? t.text : "", autofocus: true })),
      h("label", { class: "field" }, "When", h("select", { name: "phase" }, h("option", { value: "prep", selected: !t || t.phase === "prep" }, "Before doors"), h("option", { value: "close", selected: t && t.phase === "close" }, "At close"))),
      h("label", { class: "field" }, "Minutes before doors", h("span", { class: "hint" }, "For close tasks, the order after the closing count."), h("input", { name: "mins", type: "number", min: "0", max: "600", value: t ? (t.phase === "prep" ? t.mins : Math.max(0, -150 - t.mins)) : 60 })),
      h("div", { class: "row" }, h("button", { class: "btn primary" }, "Save"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Cancel"),
        t && !t.auto ? h("button", { type: "button", class: "btn ghost", onclick: async () => { if (await ctx.act("task.remove", { id: t.id }, "Removed")) done(true); } }, icon("trash"), "Remove") : null)), "Task");
    body = h("div", null, h("button", { class: "btn primary", onclick: () => edit(null), style: { "margin-bottom": "12px" } }, icon("plus"), "Add a task"),
      h("ul", { class: "checklist" }, tasks.map(t => h("li", null, h("div", { class: "lrow" }, h("span", { class: "muted" }, t.phase === "prep" ? "Prep" : "Close"), h("span", null, t.text, t.auto ? h("span", { class: "auto" }, " · ticks itself when the count is sent") : null),
        h("span", { class: "row" }, h("span", { class: "due" }, t.phase === "prep" ? t.mins + " min before doors" : "at close"), h("button", { class: "btn small ghost", "aria-label": "Edit " + t.text, onclick: () => edit(t) }, icon("edit"))))))));
  }
  return h("div", null, head("Setup", tabs), body, sample(s));
}

// ---------- manager: team and invites ----------
export function team(ctx) {
  const { s } = ctx;
  const people = Object.values(s.people).filter(p => p.active !== false).sort((a, b) => ["manager", "warehouse", "lead", "crew"].indexOf(a.role) - ["manager", "warehouse", "lead", "crew"].indexOf(b.role) || a.name.localeCompare(b.name));
  const wrap = h("div", null, head("Team", ctx.remote ? h("button", { class: "btn primary", onclick: () => inviteDialog(ctx) }, icon("qr"), "Invite people") : null));
  if (!ctx.remote) {
    wrap.append(h("div", { class: "empty-state", style: { "margin-bottom": "16px" } }, h("h3", null, "This demo runs on this device only"), h("p", null, "Invites need a venue on the server. Start a shared demo from the menu to hand out a QR code, so people can join from their own phones."),
      h("button", { class: "btn", onclick: () => ctx.startShared() }, icon("qr"), "Start a shared demo")));
  }
  const body = h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Name"), h("th", null, "Role"), h("th", null, "Sign-in"), h("th", null, ""))), h("tbody", null,
    people.map(p => h("tr", null, h("td", null, h("b", null, p.name), p.sample ? h("span", { class: "muted" }, " · sample") : null), h("td", null, ROLE_LABEL[p.role]), h("td", { class: "muted" }, p.sample ? "Sample person" : "…"), h("td", null))))));
  wrap.append(body);
  if (ctx.remote) {
    ctx.api("/api/v/" + ctx.vid + "/members").then(({ members }) => {
      const sampleRows = people.filter(p => p.sample);
      body.replaceChildren(h("table", null, h("thead", null, h("tr", null, h("th", null, "Name"), h("th", null, "Role"), h("th", null, "Sign-in"), h("th", null, ""))), h("tbody", null,
        members.map(m => h("tr", null, h("td", null, h("b", null, m.name), m.id === ctx.realMe ? h("span", { class: "muted" }, " · you") : null),
          h("td", null, h("select", { "aria-label": "Role for " + m.name, style: { "min-height": "38px", padding: "4px 8px", width: "auto" }, onchange: async e => { try { await ctx.api("/api/v/" + ctx.vid + "/members/" + m.id, { method: "PATCH", body: { role: e.target.value } }); toast(m.name + " is now " + ROLE_LABEL[e.target.value].toLowerCase()); } catch (err) { toast(errText(err), true); ctx.rerender(); } } },
            Object.entries(ROLE_LABEL).map(([k, v]) => h("option", { value: k, selected: m.role === k, disabled: (k === "manager" || k === "warehouse") && m.kind !== "email" }, v)))),
          h("td", { class: "muted" }, m.kind === "email" ? m.email : m.kind === "invite" ? "Invite link · last seen " + ago(m.last_seen) : "Demo account"),
          h("td", null, m.id !== ctx.realMe ? h("button", { class: "btn small ghost", onclick: async () => { if (!(await confirmBox("Remove " + m.name + "?", "Their phone is signed out right away. Their past requests and counts stay on the record.", "Remove"))) return; try { await ctx.api("/api/v/" + ctx.vid + "/members/" + m.id, { method: "DELETE" }); toast(m.name + " removed"); ctx.rerender(); } catch (err) { toast(errText(err), true); } } }, "Remove") : null))),
        sampleRows.map(p => h("tr", null, h("td", null, h("b", null, p.name), h("span", { class: "muted" }, " · sample")), h("td", null, ROLE_LABEL[p.role]), h("td", { class: "muted" }, "Sample person"), h("td", null))))));
    }).catch(err => body.replaceChildren(h("p", { class: "error", style: { padding: "12px" } }, errText(err))));
    const inv = h("div", { class: "muted" }, "Loading invites…");
    wrap.append(h("section", { class: "section" }, h("h2", null, "Open invites"), inv));
    ctx.api("/api/v/" + ctx.vid + "/invites").then(({ invites }) => inv.replaceChildren(invites.length ? h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Label"), h("th", null, "Role"), h("th", { class: "n" }, "Uses left"), h("th", null, "Expires"), h("th", null, ""))),
      h("tbody", null, invites.map(i => h("tr", null, h("td", null, i.label || "–"), h("td", null, ROLE_LABEL[i.role]), h("td", { class: "n" }, i.uses_left), h("td", null, dayTime(i.expires_at)),
        h("td", null, h("button", { class: "btn small ghost", onclick: async () => { await ctx.api("/api/v/" + ctx.vid + "/invites/" + i.id, { method: "DELETE" }); toast("Invite turned off"); ctx.rerender(); } }, "Turn off"))))))) : h("p", { class: "muted" }, "No open invites. Links are shown once when you make them, so make a new one any time."))).catch(() => inv.replaceChildren(""));
  }
  wrap.append(sample(s) || "");
  return wrap;
}
export function qrSvg(text) {
  const q = window.qrcode(0, "M"); q.addData(text); q.make();
  const n = q.getModuleCount(), svg = h("svg", { viewBox: "0 0 " + (n + 8) + " " + (n + 8), role: "img", "aria-label": "QR code for the invite link" });
  svg.append(h("rect", { x: "0", y: "0", width: String(n + 8), height: String(n + 8), fill: "#fff" }));
  let d = ""; for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += "M" + (c + 4) + " " + (r + 4) + "h1v1h-1z";
  svg.append(h("path", { d, fill: "#000" }));
  return svg;
}
export function inviteDialog(ctx, preset = {}) {
  return dialog(done => {
    const out = h("div", { class: "stack" });
    const form = h("form", { class: "stack", onsubmit: async e => {
      e.preventDefault(); const f = e.target.elements;
      try {
        const r = await ctx.api("/api/v/" + ctx.vid + "/invites", { method: "POST", body: { role: f.role.value, uses: f.uses.value, days: f.days.value, label: f.label.value } });
        const link = location.origin + location.pathname + "#join=" + r.code;
        form.hidden = true;
        out.replaceChildren(
          h("p", null, h("b", null, ROLE_LABEL[r.role]), " invite · ", r.uses, " uses · until ", dayTime(r.expiresAt), "."),
          h("div", { class: "qr" }, qrSvg(link)),
          h("label", { class: "field" }, "Link", h("input", { value: link, readonly: true, onfocus: e2 => e2.target.select() })),
          h("p", { class: "muted" }, (r.role === "crew" || r.role === "lead") ? "Crew scan this and type their name. No email or app download." : "They'll be asked to sign in with their email first.", " This link is shown only once."),
          h("div", { class: "row" }, h("button", { type: "button", class: "btn primary", onclick: async () => { try { await navigator.clipboard.writeText(link); toast("Link copied"); } catch { toast("Select the link and copy it", true); } } }, "Copy link"),
            h("button", { type: "button", class: "btn", onclick: () => window.print() }, icon("print"), "Print"), h("button", { type: "button", class: "btn ghost", onclick: () => { done(true); ctx.rerender(); } }, "Done")));
      } catch (err) { toast(errText(err), true); }
    } },
      h("label", { class: "field" }, "Role", h("select", { name: "role" }, Object.entries(ROLE_LABEL).map(([k, v]) => h("option", { value: k, selected: k === (preset.role || "crew") }, v + (k === "manager" || k === "warehouse" ? " (email sign-in)" : ""))))),
      h("div", { class: "row" }, h("label", { class: "field", style: { flex: "1" } }, "How many people", h("input", { name: "uses", type: "number", min: "1", max: "200", value: preset.uses || 25 })),
        h("label", { class: "field", style: { flex: "1" } }, "Good for (days)", h("input", { name: "days", type: "number", min: "1", max: "30", value: preset.days || 7 }))),
      h("label", { class: "field" }, "Label", h("span", { class: "hint" }, "Only you see this, e.g. \u201cPlaza crew, Friday huddle\u201d"), h("input", { name: "label", maxlength: "60", value: preset.label || "" })),
      h("div", { class: "row" }, h("button", { class: "btn primary" }, icon("qr"), "Make invite"), h("button", { type: "button", class: "btn ghost", onclick: () => done(null) }, "Cancel")));
    return h("div", { class: "dlg" }, h("h2", null, "Invite people"), form, out);
  }, "Invite people");
}

// ---------- night report ----------
export function reportView(ctx) {
  const { s } = ctx, evs = sortedEvents(s).filter(e => e.status !== "scheduled").reverse();
  if (!evs.length) return h("div", null, head("Night report"), empty("No nights yet", "A report fills in as soon as a night goes live, and is saved when you close it."));
  // Opens on the last closed night (a complete report) until the manager picks another.
  const ev = s.events[ctx.ui.reid] || evs.find(e => e.status === "closed") || evs[0];
  const r = s.reports[ev.id] || report(s, ev.id);
  const download = () => { const a = h("a", { href: URL.createObjectURL(new Blob([reportCsv(r)], { type: "text/csv" })), download: "ServOps report - " + r.name.replace(/[^\w .-]+/g, "") + ".csv" }); document.body.append(a); a.click(); a.remove(); };
  const pctTxt = r.m.within10 == null ? "–" : Math.round(r.m.within10 * 100) + "%";
  return h("div", null,
    head("Night report", h("div", { class: "row noprint" },
      h("label", { class: "visually-hidden", for: "rep-ev" }, "Night"), h("select", { id: "rep-ev", style: { width: "auto" }, onchange: e => { ctx.ui.reid = e.target.value; ctx.rerender(); } }, evs.map(e => h("option", { value: e.id, selected: e.id === ev.id }, e.name + " · " + dayTime(e.doors)))),
      h("button", { class: "btn", onclick: download }, icon("download"), "CSV"), h("button", { class: "btn", onclick: () => window.print() }, icon("print"), "Print"))),
    h("p", { class: "muted", style: { "margin-bottom": "12px" } }, r.name, " · doors ", dayTime(r.doors), r.status === "closed" ? " · closed" : " · live, updating as counts come in"),
    h("div", { class: "strip", role: "list" }, [[r.m.requests, "requests"], [fmtMin(r.m.medianMin), "median minutes to deliver"], [pctTxt, "delivered within 10 min"], [r.m.outs, "ran out (\u201cout\u201d requests)"], [r.m.handledWithoutManager, "handled without the manager"]]
      .map(([v, l]) => h("div", { role: "listitem" }, h("b", { class: "num" }, v), h("span", null, l)))),
    h("p", { class: "muted", style: { margin: "10px 0 0" } }, r.m.questions, " crew questions: ", r.m.answered, " answered by the assistant, ", r.m.escalated, " went to a manager. ", r.m.byVoice, " counts by voice. Slowest 10% of deliveries took ", fmtMin(r.m.p90Min), " min or more."),
    h("div", { class: "section" }, h("div", { class: "formula" }, "Used = opening count + delivered \u2212 closing count")),
    r.bars.map(b => h("section", null,
      h("div", { class: "barhead" }, h("h2", null, b.name), h("span", { class: "muted" }, b.opened ? "Opened " + clock(b.opened) : "No opening count", " · ", b.closed ? "Closed " + clock(b.closed) : "No closing count")),
      h("div", { class: "table-wrap" }, h("table", null, h("thead", null, h("tr", null, h("th", null, "Item"), h("th", { class: "n" }, "Par"), h("th", { class: "n" }, "Opening"), h("th", { class: "n" }, "Delivered"), h("th", { class: "n" }, "Closing"), h("th", { class: "n" }, "Used"), h("th", null, "Check"))),
        h("tbody", null, b.rows.map(x => h("tr", { class: x.flag && x.flag.startsWith("Closing") ? "flag" : "" }, h("td", null, h("span", { class: "swatch fam-" + x.fam }), x.name, h("span", { class: "muted" }, " · " + x.unit)),
          h("td", { class: "n num" }, x.par || "–"), h("td", { class: "n num" }, x.open ?? "–"), h("td", { class: "n num" }, x.delivered || "–"), h("td", { class: "n num" }, x.close ?? "–"), h("td", { class: "n num" }, h("b", null, x.used ?? "–")), h("td", { class: "muted" }, x.flag)))))))),
    h("p", { class: "muted section" }, "Reports are per bar, never per person."),
    sample(s));
}

// ---------- shared bits ----------
export function head(title, right) { return h("div", { class: "page-head" }, h("h1", null, title), right || null); }
export function empty(title, text) { return h("div", { class: "empty-state" }, h("h3", null, title), h("p", null, text)); }
export { roleOf };
