// Small DOM helpers. Every piece of text goes in as a text node, never as HTML, so nothing a
// person types can run as code on someone else's phone.

export function h(tag, attrs, ...kids) {
  const el = tag === "svg" || tag === "path" || tag === "rect" || tag === "circle" || tag === "line" || tag === "polyline"
    ? document.createElementNS("http://www.w3.org/2000/svg", tag) : document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "class") el.setAttribute("class", Array.isArray(v) ? v.filter(Boolean).join(" ") : v);
    else if (k === "style" && typeof v === "object") for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k === "value") el.value = v;
    else if (k === "checked" || k === "disabled" || k === "selected") el[k] = !!v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  add(el, kids);
  return el;
}
function add(el, kids) {
  for (const k of kids) {
    if (k == null || k === false) continue;
    if (Array.isArray(k)) add(el, k);
    else el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

// One consistent icon set: 24px grid, 2px stroke, round joins.
const P = {
  home: "M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  count: "M4 6h16M4 12h16M4 18h10M18 16v4M16 18h4",
  box: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  chat: "M4 5h16v11H9l-5 4z",
  queue: "M4 5h16v4H4zM4 11h16v4H4zM4 17h10v3H4z",
  board: "M3 4h8v7H3zM13 4h8v4h-8zM13 10h8v10h-8zM3 13h8v7H3z",
  calendar: "M4 6h16v14H4zM4 10h16M9 3v5M15 3v5",
  sliders: "M5 4v16M12 4v16M19 4v16M3 15h4M10 9h4M17 13h4",
  people: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M17 3a4 4 0 0 1 0 8M22 21c0-3-1.5-5-4-5.6",
  report: "M6 3h9l4 4v14H6zM15 3v4h4M9 12h7M9 16h7M9 8h3",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 3.5-6 8-6s8 2 8 6",
  mic: "M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  plus: "M12 5v14M5 12h14", minus: "M5 12h14", x: "M6 6l12 12M18 6L6 18", check: "M4 12l5 5L20 6",
  arrow: "M5 12h14M13 6l6 6-6 6", back: "M19 12H5M11 6l-6 6 6 6",
  alert: "M12 3l10 18H2zM12 10v5M12 18v.5",
  truck: "M3 6h11v10H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2",
  send: "M4 12l16-8-6 16-3-7z",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 14h2v2M14 18h2v2M18 18h2v2",
  print: "M7 8V3h10v5M7 17H4v-7h16v7h-3M7 14h10v7H7z",
  download: "M12 3v12M7 10l5 5 5-5M4 21h16",
  wifioff: "M3 3l18 18M8.5 16.5a5 5 0 0 1 7 0M5 13a10 10 0 0 1 5-2.7M12 20h.01M19 13a10 10 0 0 0-2.5-1.8",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  play: "M7 4l13 8-13 8z", pause: "M7 4h4v16H7zM13 4h4v16h-4z",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14",
  edit: "M4 20h4L20 8l-4-4L4 16zM14 6l4 4"
};
export function icon(name, label) {
  const s = h("svg", { class: "i", viewBox: "0 0 24 24", "aria-hidden": label ? null : "true", role: label ? "img" : null, "aria-label": label || null });
  s.append(h("path", { d: P[name] || P.box }));
  return s;
}
export function brandMark() {
  // A case seen end-on with a keg collar band: the mark is the label.
  const s = h("svg", { class: "brand-mark", viewBox: "0 0 32 32", "aria-hidden": "true" });
  s.append(h("rect", { x: "3", y: "3", width: "26", height: "26", rx: "2", fill: "currentColor" }), h("rect", { x: "3", y: "9", width: "26", height: "5", fill: "#ff6a13" }), h("path", { d: "M9 20h14M9 24h9", stroke: "#fff", "stroke-width": "2.5", fill: "none" }));
  return s;
}

let toastBox;
export function toast(text, bad = false) {
  if (!toastBox) { toastBox = h("div", { class: "toasts", role: "status", "aria-live": "polite" }); document.body.append(toastBox); }
  const t = h("div", { class: "toast" + (bad ? " bad" : "") }, text);
  toastBox.append(t); while (toastBox.children.length > 2) toastBox.firstChild.remove(); setTimeout(() => t.remove(), bad ? 6000 : 3200);
}

// A <dialog> built from content; resolves with whatever the content's resolve() gets.
export function dialog(build, label) {
  return new Promise(resolve => {
    const d = h("dialog", { "aria-label": label });
    const done = v => { d.close(); d.remove(); resolve(v); };
    d.append(build(done));
    d.addEventListener("cancel", e => { e.preventDefault(); done(null); });
    d.addEventListener("click", e => { if (e.target === d) done(null); });
    document.body.append(d); d.showModal();
    const f = d.querySelector("[autofocus]"); if (f) f.focus();
  });
}

export const clock = ms => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
export const dayTime = ms => new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const ago = (ms, now = Date.now()) => { const m = Math.round((now - ms) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.round(m / 60) + " h ago"; };
export const until = (ms, now = Date.now()) => { const m = Math.round((ms - now) / 60000); if (m <= 0) return "open"; const hh = Math.floor(m / 60); return hh ? hh + " h " + (m % 60) + " min" : m + " min"; };
export const fmtMin = x => (x == null ? "–" : x < 10 ? x.toFixed(1) : String(Math.round(x)));

// Plain-language messages for every error code the rules or the API can return.
const ERR = {
  not_your_bar: "You can only do that for the bar you're on tonight.", forbidden: "Your role can't do that.", event_closed: "This night is closed.",
  no_items: "Pick at least one item.", empty_count: "Enter at least one count.", required: "Fill this in.", bad_number: "Use a whole number.",
  rate_limited: "Too many tries. Wait a minute and try again.", login_required: "Sign in again to keep going.", not_a_member: "You're not on this venue's team any more.",
  invite_invalid: "That invite has expired or been used up. Ask your manager for a new one.", email_required: "This role needs an email sign-in first.",
  wrong_code: "That code isn't right.", code_expired: "That code has expired. Send a new one.", too_many_tries: "Too many wrong codes. Send a new one.",
  wait: "Wait a minute before sending another code.", too_many_codes: "Too many codes this hour. Try again later.", bad_email: "Check the email address.",
  email_unavailable: "Email sign-in isn't set up on this server yet.", email_failed: "The email didn't send. Try again.", email_limit: "Sign-in emails are paused for today. Try again tomorrow.",
  name_short: "Enter your name (2 letters or more).", name_chars: "Use letters only in your name.", last_manager: "A venue needs at least one manager. Make someone else a manager first.",
  too_many: "That's the most this venue can have.", other_live: "Another night is live. Close it first.", bad_state: "Someone already moved that request.",
  network: "No signal. It'll send when you're back online.", demo_limit: "The shared demo is busy today. Use the demo on this device instead.", too_many_venues: "You've reached the venue limit."
};
export const errText = e => (e && e.message && e.message !== e.code ? e.message : ERR[e && (e.code || e.error)] || "Something went wrong. Try again.");
