// ServOps app shell: who you are, which venue, which screen.
import { h, icon, brandMark, toast, dialog, errText, ago } from "./ui.js";
import { ROLE_LABEL, currentEvent, barOf, eventRequests, roleOf } from "./core.js";
import { LocalStore, RemoteStore, api, health, token, ls } from "./store.js";
import * as V from "./views.js";

const root = document.getElementById("root");
const app = { store: null, user: null, venues: [], health: null, ui: {}, route: "", sim: null };

const NAV = {
  crew: [["tonight", "Tonight", "home"], ["count", "Count", "count"], ["requests", "Requests", "box"], ["ask", "Ask", "chat"]],
  warehouse: [["queue", "Queue", "queue"], ["count", "Count", "count"], ["report", "Report", "report"]],
  manager: [["board", "Board", "board"], ["queue", "Queue", "queue"], ["schedule", "Schedule", "calendar"], ["setup", "Setup", "sliders"], ["team", "Team", "people"], ["report", "Report", "report"]]
};
NAV.lead = NAV.crew;
const VIEWS = { tonight: V.tonight, count: V.count, requests: V.requests, ask: V.askView, queue: V.queue, board: V.board, schedule: V.schedule, setup: V.setup, team: V.team, report: V.reportView };

// ---------- boot ----------
async function boot() {
  const join = location.hash.match(/^#join=([A-Za-z0-9_-]{10,64})$/);
  app.health = await health();
  if (join) return joinScreen(join[1]);
  if (location.hash === "#demo") { history.replaceState(null, "", location.pathname + "#/"); return startLocal(); }
  if (token.get()) {
    try { await loadMe(); if (app.venues.length) return openVenue(pickVenue()); return noVenueScreen(); }
    catch (e) { if (e.code !== "network") token.clear(); else if (ls.get("servops-mode") !== "local") return offlineScreen(); }
  }
  if (ls.get("servops-mode") === "local") return startLocal();
  welcome();
}
async function loadMe() { const me = await api("/api/me"); app.user = me.user; app.venues = me.venues; }
const pickVenue = () => app.venues.find(v => v.id === ls.get("servops-venue")) || app.venues.find(v => !v.demo) || app.venues[0];

function startLocal() {
  ls.set("servops-mode", "local");
  app.store = new LocalStore(); app.user = null;
  mountShell();
}
async function openVenue(v) {
  ls.set("servops-venue", v.id); ls.del("servops-mode");
  if (app.store && app.store.close) app.store.close();
  app.store = new RemoteStore(v, app.user);
  root.replaceChildren(h("div", { class: "welcome" }, h("div", { class: "skeleton", "aria-label": "Loading " + v.name })));
  try { await app.store.load(); } catch (e) { if (e.code === "login_required") { token.clear(); return welcome(); } return offlineScreen(); }
  mountShell();
}

// ---------- screens before the app ----------
function frame(...kids) {
  root.replaceChildren(h("div", { class: "shell" },
    h("header", { class: "topbar" }, h("div", { class: "in" }, h("a", { class: "brand", href: "index.html" }, brandMark(), "ServOps"))),
    h("main", { class: "welcome", id: "view" }, kids), footer()));
}
function footer() {
  return h("footer", { class: "foot" }, h("div", { class: "in" }, h("span", null, "\u00a9 2026 ServOps"), h("nav", { "aria-label": "Legal" }, h("a", { href: "terms.html" }, "Terms"), h("a", { href: "privacy.html" }, "Privacy"), h("a", { href: "security.html" }, "Security"), h("a", { href: "mailto:helpdesk@servops.com" }, "helpdesk@servops.com"))));
}
function welcome() {
  const online = !!app.health;
  frame(
    h("div", null, h("h1", null, "Game night, minus the chaos."), h("p", { class: "muted", style: { "margin-top": "8px", "max-width": "60ch" } }, "Counts, restocks and an ops assistant on every crew phone, so the manager stops being the switchboard.")),
    h("div", { class: "doors" },
      h("section", { class: "door lead" }, h("h2", null, "See a game night"),
        h("p", null, "A sample arena an hour before doors: seven bars, fourteen people, requests already moving. Switch between bar back, warehouse and manager to see each side."),
        h("button", { class: "btn primary block", onclick: startLocal }, icon("play"), "Open the demo on this device"),
        online ? h("button", { class: "btn block", onclick: startShared }, icon("qr"), "Start a shared demo for phones") : null,
        h("p", { class: "sample-note" }, online ? "The shared demo lives on the server for 48 hours, so others can join from their phones with a QR code." : "Runs entirely in this browser. Nothing is sent anywhere.")),
      h("section", { class: "door" }, h("h2", null, "Sign in"),
        h("p", null, "Managers and warehouse sign in with a code sent to their email."),
        online && app.health.email ? signInForm() : h("p", { class: "muted" }, online ? "Email sign-in isn't set up on this server yet." : "Can't reach the ServOps server right now. The demo still works."),
        h("hr", { style: { border: 0, "border-top": "2px dashed var(--rule)", width: "100%" } }),
        h("h3", null, "Crew"), h("p", null, "Scan the QR code your manager shows you, or open the invite link they sent. You'll just type your name."))));
}
function signInForm(after) {
  const box = h("div", { class: "stack" });
  const step1 = () => {
    const email = h("input", { type: "email", name: "email", autocomplete: "email", required: true, placeholder: "you@venue.com", "aria-label": "Email" });
    const err = h("p", { class: "error", role: "alert" });
    const btn = h("button", { class: "btn primary block" }, "Email me a code");
    box.replaceChildren(h("form", { class: "stack", onsubmit: async e => {
      e.preventDefault(); err.textContent = ""; btn.setAttribute("aria-busy", "true");
      try { const r = await api("/auth/email/start", { method: "POST", body: { email: email.value } }); step2(email.value, r.devCode); }
      catch (x) { err.textContent = errText(x); } finally { btn.removeAttribute("aria-busy"); }
    } }, h("label", { class: "field" }, "Email", email), btn, err));
  };
  const step2 = (email, dev) => {
    const code = h("input", { name: "code", inputmode: "numeric", autocomplete: "one-time-code", maxlength: "6", required: true, class: "codebox", "aria-label": "6-digit code", value: dev || "" });
    const err = h("p", { class: "error", role: "alert" });
    box.replaceChildren(h("form", { class: "stack", onsubmit: async e => {
      e.preventDefault(); err.textContent = "";
      try { const r = await api("/auth/email/verify", { method: "POST", body: { email, code: code.value } }); token.set(r.token); await loadMe(); if (after) return after(); app.venues.length ? openVenue(pickVenue()) : noVenueScreen(); }
      catch (x) { err.textContent = errText(x) + (x.data && x.data.left ? " " + x.data.left + " tries left." : ""); }
    } }, h("p", null, "We sent a 6-digit code to ", h("b", null, email), ". It works for 10 minutes."), dev ? h("p", { class: "sample-note" }, "Development server: the code is filled in for you.") : null,
      h("label", { class: "field" }, "Code", code), h("button", { class: "btn primary block" }, "Sign in"), err, h("button", { type: "button", class: "btn ghost", onclick: step1 }, "Use a different email")));
    code.focus();
  };
  step1();
  return box;
}
function noVenueScreen() {
  const name = h("input", { required: true, maxlength: "60", placeholder: "Riverfront Arena, Club Level", "aria-label": "Venue name" });
  frame(h("h1", null, "Set up your venue"),
    h("section", { class: "door" }, h("p", null, "You'll start with a common item list and prep checklist to edit. Then add your bars, set pars, add a game and invite your crew."),
      h("form", { class: "stack", onsubmit: async e => { e.preventDefault(); try { const r = await api("/api/venues", { method: "POST", body: { name: name.value } }); await loadMe(); openVenue(app.venues.find(v => v.id === r.venueId)); } catch (x) { toast(errText(x), true); } } },
        h("label", { class: "field" }, "Venue name", name), h("button", { class: "btn primary" }, "Create venue")),
      h("p", { class: "muted" }, "Or try the ", h("a", { href: "#", onclick: e => { e.preventDefault(); startLocal(); } }, "demo"), " first. ", h("a", { href: "#", onclick: e => { e.preventDefault(); signOut(); } }, "Sign out"))));
}
function offlineScreen() {
  frame(h("h1", null, "No connection"), h("section", { class: "door" }, h("p", null, "ServOps can't reach the server. Check your signal and try again."),
    h("div", { class: "row" }, h("button", { class: "btn primary", onclick: () => location.reload() }, "Try again"), h("button", { class: "btn", onclick: startLocal }, "Open the demo instead"))));
}
async function joinScreen(code) {
  history.replaceState(null, "", location.pathname + "#/");
  const name = h("input", { required: true, maxlength: "60", autocomplete: "name", placeholder: "First and last name", "aria-label": "Your name", value: (app.user && app.user.name) || "" });
  const err = h("p", { class: "error", role: "alert" });
  const go = async () => {
    try {
      const r = await api("/auth/join", { method: "POST", body: { code, name: name.value } });
      if (r.token) token.set(r.token);
      await loadMe(); toast("You're on the team at " + r.venue); openVenue(app.venues.find(v => v.id === r.venueId));
    } catch (x) {
      if (x.code === "email_required") {
        frame(h("h1", null, "Sign in to join ", x.data.venue), h("section", { class: "door" }, h("p", null, "This invite is for ", h("b", null, ROLE_LABEL[x.data.role].toLowerCase()), ", which needs an email sign-in."), signInForm(go)));
      } else err.textContent = errText(x);
    }
  };
  if (!app.health) return frame(h("h1", null, "Can't reach ServOps"), h("p", null, "You need a signal to join. Try again in a minute."), h("button", { class: "btn primary", onclick: () => { location.hash = "join=" + code; location.reload(); } }, "Try again"));
  if (token.get()) { try { await loadMe(); } catch {} }
  frame(h("h1", null, "Join your crew"),
    h("section", { class: "door lead" }, h("p", null, "Type your name the way your manager knows you. That's it: no email, no password, no app to download."),
      h("form", { class: "stack", onsubmit: e => { e.preventDefault(); go(); } }, h("label", { class: "field" }, "Your name", name), h("button", { class: "btn primary block" }, "Join"), err),
      h("p", { class: "muted" }, "By joining you agree to the ", h("a", { href: "terms.html" }, "Terms"), " and ", h("a", { href: "privacy.html" }, "Privacy notice"), ".")));
  name.focus();
}
async function startShared() {
  try {
    const r = await api("/auth/demo", { method: "POST" });
    if (r.token) token.set(r.token);
    stopSim(); await loadMe(); await openVenue(app.venues.find(v => v.id === r.venueId));
    toast("Shared demo ready. Invite phones from Team.");
  } catch (x) { toast(errText(x), true); }
}

// ---------- the shell ----------
let mounted = null;
function ctx() {
  const st = app.store, s = st.state, me = st.me, role = roleOf(s, me) || "crew";
  return {
    s, me, role, store: st, ui: app.ui, remote: st.mode === "remote", vid: st.vid, realMe: st.realMe, aiOn: app.health && app.health.ai,
    api, startShared,
    go: r => { location.hash = "#/" + r; },
    rerender: () => render(true),
    act: async (type, payload, okText) => {
      try {
        const r = await st.dispatch({ type, ...payload });
        if (r && r.queued) toast("No signal. Saved, and it'll send when you're back online.");
        else if (okText) toast(okText);
        return true;
      } catch (e) { toast(errText(e), true); return false; }
    }
  };
}
function mountShell() {
  mounted = {
    top: h("header", { class: "topbar" }), as: h("div", { class: "asbar" }), nav: h("nav", { class: "nav", "aria-label": "Main" }), view: h("main", { id: "view", tabindex: "-1" })
  };
  root.replaceChildren(h("div", { class: "shell" }, mounted.top, mounted.as, h("div", { class: "layout" }, mounted.nav, mounted.view)));
  app.store.subscribe(change => {
    if (change.removed) { toast("You've been removed from this venue.", true); token.clear(); setTimeout(() => location.reload(), 1500); return; }
    if (change.dropped) toast(errText(change.dropped), true);
    render(false);
  });
  render(true);
}
// Store changes don't redraw while someone is typing in the view; it catches up when they leave the field.
let pending = false;
document.addEventListener("focusout", () => { if (pending) setTimeout(() => { if (!typing()) render(true); }, 0); });
// An empty field (like the message box right after sending) doesn't hold updates back.
const typing = () => { const a = document.activeElement; return !!a && !!mounted && mounted.view.contains(a) && (a.tagName === "SELECT" || (/^(INPUT|TEXTAREA)$/.test(a.tagName) && a.value !== "")); };

function render(force) {
  if (!mounted || !app.store.state) return;
  if (!force && typing()) { pending = true; drawChrome(); return; }
  pending = false;
  const c = ctx();
  const allowed = NAV[c.role] || NAV.crew;
  let r = (location.hash.match(/^#\/(\w+)/) || [])[1];
  if (!r || !allowed.some(n => n[0] === r)) { r = allowed[0][0]; history.replaceState(null, "", "#/" + r); }
  const changed = r !== app.route; app.route = r;
  drawChrome();
  const y = changed ? 0 : scrollY, a = document.activeElement, focusLabel = !changed && a && mounted.view.contains(a) ? a.getAttribute("aria-label") : null;
  mounted.view.replaceChildren(VIEWS[r](c));
  if (focusLabel) { const el = mounted.view.querySelector("[aria-label=\"" + CSS.escape(focusLabel) + "\"]"); if (el) el.focus({ preventScroll: true }); }
  if (!changed) scrollTo(0, y); else { scrollTo(0, 0); }
  document.title = (allowed.find(n => n[0] === r) || [])[1] + " · ServOps";
}
function drawChrome() {
  const c = ctx(), st = app.store, s = c.s, ev = currentEvent(s);
  const status = st.mode === "local" ? h("span", { class: "status-dot", title: "Runs in this browser only" }, "Demo")
    : st.status === "live" ? h("span", { class: "status-dot" }, "Live") : h("span", { class: "status-dot off" }, st.status === "connecting" ? "Connecting" : "Offline");
  const queued = st.queue && st.queue.length ? h("span", { class: "status-dot off" }, st.queue.length + " waiting to send") : null;
  mounted.top.replaceChildren(h("div", { class: "in" },
    h("a", { class: "brand", href: "index.html", "aria-label": "ServOps home" }, brandMark()),
    h("div", { class: "venue" }, h("b", null, s.venue.name), h("span", null, ev ? ev.name : "No game scheduled")),
    h("span", { class: "grow" }), queued, status,
    h("button", { class: "btn icon", "aria-label": "Account and settings", onclick: accountDialog }, icon("user"))));
  // Demo bar: act as anyone in the sample venue, play the night, start over.
  if (st.demo && (st.mode === "local" || roleOf(s, st.realMe) === "manager")) {
    const people = Object.values(s.people).filter(p => p.active !== false && (p.sample || p.id === st.realMe));
    const byRole = ["manager", "warehouse", "lead", "crew"].map(r => [r, people.filter(p => p.role === r)]);
    const sel = h("select", { "aria-label": "Viewing as", onchange: e => { st.setAs(e.target.value); app.route = ""; history.replaceState(null, "", "#/"); render(true); } },
      byRole.map(([r, ps]) => h("optgroup", { label: ROLE_LABEL[r] }, ps.map(p => h("option", { value: p.id, selected: p.id === st.me }, p.name + (p.id === st.realMe ? " (you)" : "") + (ev && barOf(s, ev.id, p.id) ? " · " + s.bars[barOf(s, ev.id, p.id)].name : ""))))));
    mounted.as.hidden = false;
    mounted.as.replaceChildren(h("div", { class: "in" }, h("span", null, "Viewing as"), sel,
      h("button", { class: "btn", "aria-pressed": String(!!app.sim), onclick: () => (app.sim ? stopSim() : startSim()) }, icon(app.sim ? "pause" : "play"), app.sim ? "Pause the night" : "Play the night"),
      st.mode === "local" ? h("button", { class: "btn", onclick: () => { stopSim(); st.reset(); toast("Demo reset"); } }, "Start over") : null,
      st.mode === "remote" ? h("button", { class: "btn", onclick: () => V.inviteDialog(c, { role: "crew", uses: 50, days: 2, label: "Demo" }) }, icon("qr"), "Phones join") : null,
      h("span", { class: "muted", style: { color: "inherit", opacity: ".75" } }, "Sample data")));
  } else mounted.as.hidden = true;
  const allowed = NAV[c.role] || NAV.crew;
  const badge = k => {
    if (!ev) return null;
    let n = 0;
    if (k === "queue") n = eventRequests(s, ev.id).filter(r => r.kind === "restock" && r.status === "open").length;
    if (k === "board") n = Object.values(s.threads).flat().filter(m => m.need && m.eid === ev.id).length + eventRequests(s, ev.id).filter(r => r.kind === "facilities" && !["delivered", "void"].includes(r.status)).length;
    if (k === "ask") { const t = s.threads[c.me] || []; n = t.length && t[t.length - 1].from === "mgr" && Date.now() - t[t.length - 1].at < 15 * 60000 ? 1 : 0; }
    return n ? h("span", { class: "badge", "aria-label": n + " waiting" }, n) : null;
  };
  mounted.nav.replaceChildren(...allowed.map(([k, t, i]) => h("a", { href: "#/" + k, "aria-current": app.route === k ? "page" : null }, icon(i), t, badge(k))));
}
addEventListener("hashchange", () => { if (/^#join=/.test(location.hash)) return location.reload(); render(true); });
setInterval(() => render(false), 30000); // countdowns and "minutes ago"

// ---------- account ----------
function accountDialog() {
  const st = app.store, s = st.state;
  dialog(done => {
    const theme = (() => { try { return localStorage.getItem("servops-theme") || "device"; } catch { return "device"; } })();
    const setTheme = v => { try { if (v === "device") { localStorage.removeItem("servops-theme"); delete document.documentElement.dataset.theme; } else { localStorage.setItem("servops-theme", v); document.documentElement.dataset.theme = v; } } catch {} };
    const parts = [h("div", { class: "dlg-head" }, h("h2", null, st.mode === "local" ? "Demo on this device" : app.user.name || app.user.email || "Account"), h("button", { class: "btn icon ghost", "aria-label": "Close", onclick: () => done(null) }, icon("x")))];
    if (st.mode === "remote") {
      parts.push(h("p", { class: "muted" }, ROLE_LABEL[roleOf(s, st.realMe)] || "", " at ", s.venue.name, app.user.email ? " · " + app.user.email : ""));
      if (app.venues.length > 1) parts.push(h("label", { class: "field" }, "Venue", h("select", { onchange: e => { done(null); openVenue(app.venues.find(v => v.id === e.target.value)); } }, app.venues.map(v => h("option", { value: v.id, selected: v.id === st.vid }, v.name + (v.demo ? " (demo)" : ""))))));
      const nm = h("input", { value: app.user.name || "", maxlength: "60", "aria-label": "Your name" });
      parts.push(h("form", { class: "row", onsubmit: async e => { e.preventDefault(); try { await api("/api/me", { method: "PATCH", body: { name: nm.value } }); await loadMe(); toast("Name saved"); } catch (x) { toast(errText(x), true); } } },
        h("label", { class: "field", style: { flex: "1" } }, "Your name", nm), h("button", { class: "btn", style: { "align-self": "end" } }, "Save")));
      if (app.user.kind === "email") parts.push(h("button", { class: "btn", onclick: () => { done(null); noVenueScreen(); } }, icon("plus"), "Set up another venue"));
      else parts.push(h("p", { class: "muted" }, app.user.kind === "demo" ? "This is a demo account. It and its sample venue are deleted after 48 hours." : "You joined with an invite link. Your manager can remove you at any time, which signs this phone out."));
    } else {
      parts.push(h("p", null, "Everything here is sample data stored only in this browser."),
        app.health ? h("button", { class: "btn", onclick: () => { done(null); startShared(); } }, icon("qr"), "Start a shared demo for phones") : null,
        h("button", { class: "btn", onclick: () => { done(null); stopSim(); ls.del("servops-mode"); app.store = null; welcome(); } }, "Leave the demo"));
    }
    parts.push(h("fieldset", { class: "row", style: { border: 0, padding: 0, margin: 0 } }, h("legend", { class: "field", style: { "margin-bottom": "6px" } }, "Theme"),
      h("div", { class: "seg" }, [["device", "Device"], ["light", "Light"], ["dark", "Dark"]].map(([k, t]) => h("button", { type: "button", "aria-pressed": String(theme === k), onclick: e => { setTheme(k); for (const b of e.currentTarget.parentNode.children) b.setAttribute("aria-pressed", String(b === e.currentTarget)); } }, t)))));
    if (st.mode === "remote") parts.push(h("div", { class: "row" },
      h("button", { class: "btn", onclick: async () => { try { const d = await api("/api/me/export"); const a = h("a", { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 2)], { type: "application/json" })), download: "servops-my-data.json" }); document.body.append(a); a.click(); a.remove(); } catch (x) { toast(errText(x), true); } } }, icon("download"), "Download my data"),
      h("button", { class: "btn", onclick: () => { done(null); signOut(); } }, icon("logout"), "Sign out"),
      h("button", { class: "btn ghost", onclick: async () => {
        if (!(await V.confirmBox("Delete your account?", "Your account, sign-ins and venue memberships are deleted. Venues where you're the only person go too. Requests and counts you made stay in your venues' records without your account.", "Delete my account"))) return;
        try { await api("/api/me", { method: "DELETE" }); token.clear(); toast("Account deleted"); setTimeout(() => location.reload(), 800); } catch (x) { toast(x.code === "last_manager" ? "Make someone else a manager of " + x.data.venues.join(", ") + " first." : errText(x), true); }
      } }, icon("trash"), "Delete account")));
    parts.push(h("p", { class: "muted" }, h("a", { href: "terms.html" }, "Terms"), " · ", h("a", { href: "privacy.html" }, "Privacy"), " · ", h("a", { href: "security.html" }, "Security"), " · ", h("a", { href: "mailto:helpdesk@servops.com" }, "Help")));
    return h("div", { class: "dlg" }, parts);
  }, "Account");
}
async function signOut() { try { await api("/auth/logout", { method: "POST" }); } catch {} token.clear(); ls.del("servops-venue"); location.reload(); }

// ---------- "Play the night": sample crew, runners and questions keep the demo moving ----------
const SIM_QS = ["What do I do first?", "When are doors?", "Where's my restock?", "Which bar am I on?", "Can someone cover my break?", "The card reader at register 2 is down", "Low on cups", "Out of seltzer", "Need two bags of ice"];
function startSim() {
  const st = app.store, pick = a => a[Math.floor(Math.random() * a.length)];
  const tick = async () => {
    const s = st.state, ev = currentEvent(s); if (!ev || ev.status !== "live") return;
    const crew = Object.keys(ev.staff).filter(p => s.people[p] && s.people[p].sample);
    const open = eventRequests(s, ev.id).filter(r => r.kind === "restock" && !["delivered", "void"].includes(r.status)).sort((a, b) => a.at - b.at);
    const runners = Object.values(s.people).filter(p => p.sample && p.role === "warehouse").map(p => p.id);
    const roll = Math.random();
    try {
      if (roll < 0.4 && crew.length) {
        const who = pick(crew), bar = s.bars[ev.staff[who]], iid = pick(Object.keys(bar.pars));
        await st.dispatch({ type: "req.create", eid: ev.id, bid: bar.id, kind: "restock", level: Math.random() < 0.3 ? "out" : "low", items: [{ iid, qty: s.items[iid].restock || 1 }] }, { as: who });
      } else if (roll < 0.78 && open.length && runners.length) {
        const r = open[0], runner = r.runner || pick(runners);
        if (r.status === "open") await st.dispatch({ type: "req.assign", rid: r.id, runner }, { as: runners[0] });
        else if (r.status === "assigned") await st.dispatch({ type: "req.pick", rid: r.id }, { as: runner });
        else await st.dispatch({ type: "req.deliver", rid: r.id }, { as: runner });
      } else if (crew.length) await st.dispatch({ type: "msg.send", text: pick(SIM_QS) }, { as: pick(crew) });
    } catch {}
  };
  app.sim = setInterval(tick, 3500); tick(); render(true); toast("Playing the night: crew, runners and questions every few seconds.");
}
function stopSim() { if (app.sim) { clearInterval(app.sim); app.sim = null; if (mounted) render(true); } }

boot();
