// Sample venue for the demo: invented bars, crew and three game nights (one closed with a full
// report, one tonight in prep, one next week). Everything goes through reduce(), so sample data
// obeys the same rules as real data. All names are made up and labelled "sample" in the UI.
import { empty, reduce } from "./core.js";

const ITEMS = [
  ["dom_case", "Domestic beer", "case", "beer", "domestic,bud,budweiser", 2],
  ["lite_case", "Light beer", "case", "beer", "light beer,bud light,lite", 2],
  ["imp_case", "Import beer", "case", "beer", "import,imports,corona,modelo", 1],
  ["seltzer", "Hard seltzer", "case", "beer", "seltzer,white claw", 1],
  ["dom_keg", "Domestic keg", "keg", "beer", "dom keg", 1],
  ["lite_keg", "Light keg", "keg", "beer", "lite keg,bud light keg", 1],
  ["ipa_keg", "Local IPA keg", "keg", "beer", "ipa,ipa keg", 1],
  ["red", "House red", "bottle", "wine", "red wine,cab,cabernet", 6],
  ["white", "House white", "bottle", "wine", "white wine,chardonnay,chard", 6],
  ["bubbles", "Prosecco", "bottle", "wine", "bubbly,sparkling,champagne", 6],
  ["vodka", "Vodka", "bottle", "spirits", "titos", 3],
  ["whiskey", "Whiskey", "bottle", "spirits", "bourbon,whisky,crown", 3],
  ["tequila", "Tequila", "bottle", "spirits", "", 3],
  ["tonic", "Tonic", "case", "mixers", "tonic water", 1],
  ["soda", "Soda syrup", "box", "mixers", "coke,syrup,bib,soda", 1],
  ["limes", "Limes", "case", "mixers", "lime,lime wedges", 1],
  ["lemons", "Lemons", "case", "mixers", "lemon", 1],
  ["cups", "16 oz cups", "sleeve", "supplies", "cups,cup,plastic cups", 4],
  ["ice", "Ice", "bag", "supplies", "ice bags,bag of ice", 4],
  ["napkins", "Napkins", "pack", "supplies", "napkin,bev naps", 2]
];
// Par sheets by kind of bar.
const PARS = {
  club: { dom_case: 6, lite_case: 6, imp_case: 4, seltzer: 4, lite_keg: 2, ipa_keg: 1, red: 12, white: 12, bubbles: 8, vodka: 4, whiskey: 4, tequila: 3, tonic: 2, limes: 2, lemons: 1, cups: 10, ice: 12, napkins: 4 },
  wine: { red: 18, white: 18, bubbles: 12, cups: 6, ice: 6, napkins: 3 },
  suite: { dom_case: 4, lite_case: 4, imp_case: 3, seltzer: 3, red: 10, white: 10, bubbles: 6, vodka: 3, whiskey: 3, tequila: 2, tonic: 2, soda: 1, limes: 2, lemons: 1, ice: 10, napkins: 4 },
  stand: { dom_case: 10, lite_case: 10, seltzer: 6, dom_keg: 2, lite_keg: 2, soda: 2, cups: 16, ice: 14, napkins: 4 },
  bar: { dom_case: 8, lite_case: 8, imp_case: 4, seltzer: 5, dom_keg: 1, lite_keg: 2, ipa_keg: 1, vodka: 3, whiskey: 3, tequila: 2, tonic: 2, soda: 1, limes: 2, cups: 14, ice: 14, napkins: 4 }
};
const BARS = [
  ["club", "Club Level Bar", "Club Level", "club"], ["wine", "Club Wine Bar", "Club Level", "wine"], ["suites", "Suite Pantry", "Suite Level", "suite"],
  ["s115", "Stand 115", "Plaza Concourse", "stand"], ["s122", "Stand 122", "Plaza Concourse", "stand"], ["plaza", "Plaza Bar", "Plaza Concourse", "bar"], ["u310", "Upper 310 Bar", "Upper Concourse", "bar"]
];
export const SAMPLE_PEOPLE = [
  ["dana", "Dana Ortiz", "manager"], ["luis", "Luis Romero", "warehouse"], ["sam", "Sam Whitaker", "warehouse"],
  ["priya", "Priya Shah", "lead"], ["marcus", "Marcus Bell", "lead"], ["mike", "Mike Bauer", "crew"], ["jess", "Jess Alvarez", "crew"],
  ["dre", "Dre Carter", "crew"], ["tony", "Tony Russo", "crew"], ["kayla", "Kayla Nguyen", "crew"], ["ana", "Ana Lopez", "crew"],
  ["ben", "Ben Okafor", "crew"], ["rosa", "Rosa Diaz", "crew"], ["theo", "Theo Park", "crew"]
];
// Who works where. Dre isn't on a bar yet: "Nobody told me" is one of the problems the demo shows.
const STAFF = { priya: "club", mike: "club", ana: "wine", rosa: "suites", tony: "s115", ben: "s122", marcus: "plaza", kayla: "plaza", jess: "u310", theo: "u310" };
const TASKS = [
  ["t_ice", "Fill the ice bins", "prep", 120], ["t_fruit", "Cut limes and lemons", "prep", 105], ["t_stock", "Stock coolers to par, beer and seltzer first", "prep", 90],
  ["t_taps", "Pour-test every keg line", "prep", 60], ["t_open", "Opening count", "prep", 45, "open"], ["t_front", "Set out cups, napkins and the menu board", "prep", 15],
  ["t_close", "Closing count", "close", -150, "close"], ["t_bins", "Empty and wipe the ice bins", "close", -160], ["t_lock", "Lock the coolers and return keys", "close", -170]
];

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// me: the signed-in person who becomes the manager of a server-side demo venue (omit for the offline demo).
export function seedDemo({ id = "demo", now = Date.now(), me = null, seed = 7 } = {}) {
  const R = rng(seed), pick = a => a[Math.floor(R() * a.length)], between = (a, b) => a + Math.floor(R() * (b - a + 1));
  let s = empty({ id, name: "Riverfront Arena (sample)", demo: true }), n = 0, clock = now;
  const act = (type, p, by = "dana", at = clock, extra = {}) => { s = reduce(s, { type, ...p, meta: { id: "s" + (++n).toString(36), at, by, sys: true, ...extra } }); return "s" + n.toString(36); };

  const people = SAMPLE_PEOPLE.map(([pid, name, role]) => ({ id: pid, name, role }));
  if (me) people.push({ id: me.id, name: me.name || "You", role: "manager" });
  act("people.sync", { people });
  for (const p of SAMPLE_PEOPLE) s.people[p[0]].sample = true;
  for (const [iid, name, unit, fam, aliases, restock] of ITEMS) act("item.save", { name, unit, fam, aliases, restock }, "dana", clock, { id: iid });
  for (const [bid, name, zone, kind] of BARS) { act("bar.save", { name, zone }, "dana", clock, { id: bid }); for (const [iid, v] of Object.entries(PARS[kind])) act("par.set", { bid, iid, n: v }); }
  for (const [tid, text, phase, mins, auto] of TASKS) act("task.save", { text, phase, mins, auto }, "dana", clock, { id: tid });

  const day = 864e5, at7 = d => { const x = new Date(now - d * day); x.setHours(19, 0, 0, 0); return x.getTime(); };
  // ---- last week's game, closed, with a full night of data ----
  const pd = at7(6) - 3600e3; // doors 6:00, puck drop 7:00
  act("event.save", { name: "vs. Chicago (sample)", doors: pd }, "dana", pd - 2 * day, { id: "ev_prev" });
  for (const [pid, bid] of Object.entries({ ...STAFF, dre: "s122" })) act("staff.set", { eid: "ev_prev", pid, bid });
  act("event.status", { eid: "ev_prev", status: "live" }, "dana", pd - 3 * 3600e3);
  const runners = ["sam", "luis", "dre"];
  const opens = {}, delivered = {};
  for (const [bid, , , kind] of BARS) {
    const items = {}; for (const [iid, par] of Object.entries(PARS[kind])) items[iid] = Math.max(0, par - (R() < 0.3 ? between(1, 2) : 0));
    opens[bid] = items; delivered[bid] = {};
    const who = Object.keys(STAFF).find(p => STAFF[p] === bid);
    act("count.submit", { eid: "ev_prev", bid, phase: "open", items, via: R() < 0.6 ? "voice" : "tap" }, who, pd - between(20, 50) * 60000);
  }
  const reqTimes = Array.from({ length: 38 }, () => pd + between(10, 200) * 60000).sort((a, b) => a - b);
  for (const t of reqTimes) {
    const [bid, , , kind] = pick(BARS), who = Object.keys(STAFF).find(p => STAFF[p] === bid);
    const iid = pick(Object.keys(PARS[kind]).filter(i => !["napkins"].includes(i))), qty = Math.max(1, Math.round(PARS[kind][iid] / 3));
    const ai = R() < 0.35;
    const rid = act("req.create", { eid: "ev_prev", bid, kind: "restock", level: R() < 0.3 ? "out" : "low", items: [{ iid, qty }], via: R() < 0.2 ? "voice" : "tap" }, who, t, ai ? { ai: true } : {});
    if (R() < 0.05) { act("req.void", { rid, why: "Found two in the back cooler" }, who, t + 3 * 60000); continue; }
    const runner = pick(runners), a1 = t + between(1, 4) * 60000, a2 = a1 + between(1, 5) * 60000, a3 = a2 + between(2, 9) * 60000;
    act("req.assign", { rid, runner }, "luis", a1); act("req.pick", { rid }, runner, a2); act("req.deliver", { rid }, runner, a3);
    delivered[bid][iid] = (delivered[bid][iid] || 0) + qty;
  }
  for (const t of [pd + 70 * 60000, pd + 135 * 60000]) act("req.create", { eid: "ev_prev", bid: pick(["s115", "plaza", "u310"]), kind: "facilities", note: pick(["Ice machine by 115 is leaking", "Card reader at register 2 is down", "Spill in front of the bar, need a mop"]) }, "dana", t);
  const QS = [["Which bar am I on?", false, "You're on your usual bar tonight."], ["What do I do first?", false, "Next: Fill the ice bins."], ["When are doors?", false, "Doors at 6:00 PM."], ["Where's my ice?", false, "Ice: picked up (Sam)."], ["Can I take my break now?", true], ["Is the IPA keg the same price as domestic?", true], ["We're low on cups", false, "Sent to the warehouse: 4 sleeves 16 oz cups."], ["Out of limes", false, "Sent to the warehouse: 1 case Limes, marked out."]];
  for (let i = 0; i < 26; i++) {
    const who = pick(Object.keys(STAFF)), [text, hard, answer] = pick(QS), t = pd - between(0, 100) * 60000 + between(0, 180) * 60000;
    const mid = act("msg.send", { text }, who, t);
    if (hard) { act("msg.reply", { pid: who, text: "I'm not sure about that one, so I sent it to your manager. They'll answer here.", re: mid, escalate: true }, null, t + 2000); act("msg.reply", { pid: who, text: pick(["Yes, go now, Kayla covers.", "Same price. It's on the menu board.", "After first intermission."]), re: mid }, "dana", t + between(2, 9) * 60000, { sys: false }); }
    else act("msg.reply", { pid: who, text: answer, re: mid }, null, t + 2000);
  }
  for (const [bid, , , kind] of BARS) {
    const items = {};
    for (const iid of Object.keys(PARS[kind])) {
      const have = opens[bid][iid] + (delivered[bid][iid] || 0), rate = { beer: 0.75, wine: 0.6, spirits: 0.5, mixers: 0.6, supplies: 0.8 }[ITEMS.find(x => x[0] === iid)[3]];
      items[iid] = Math.max(0, have - Math.round(have * rate * (0.6 + R() * 0.5)));
    }
    const who = Object.keys(STAFF).find(p => STAFF[p] === bid);
    act("count.submit", { eid: "ev_prev", bid, phase: "close", items, via: R() < 0.6 ? "voice" : "tap" }, who, pd + between(235, 260) * 60000);
  }
  act("event.status", { eid: "ev_prev", status: "closed" }, "dana", pd + 280 * 60000);

  // ---- tonight: doors in about 50 minutes, crew mid-prep ----
  const td = Math.ceil((now + 50 * 60000) / 300000) * 300000;
  act("event.save", { name: "vs. Dallas (sample)", doors: td }, "dana", now - 2 * day, { id: "ev_now" });
  for (const [pid, bid] of Object.entries(STAFF)) act("staff.set", { eid: "ev_now", pid, bid });
  act("event.status", { eid: "ev_now", status: "live" }, "dana", now - 140 * 60000);
  for (const pid of Object.keys(STAFF)) for (const t of ["t_ice", "t_fruit", "t_stock"].slice(0, between(1, 3))) act("task.done", { eid: "ev_now", tid: t }, pid, now - between(15, 90) * 60000);
  for (const bid of ["wine", "s122", "plaza"]) {
    const kind = BARS.find(b => b[0] === bid)[3], items = {}; for (const [iid, par] of Object.entries(PARS[kind])) items[iid] = Math.max(0, par - (R() < 0.35 ? between(1, 3) : 0));
    act("count.submit", { eid: "ev_now", bid, phase: "open", items, via: "voice" }, Object.keys(STAFF).find(p => STAFF[p] === bid), now - between(3, 12) * 60000);
  }
  // The four texts from the pitch deck, as they'd go tonight.
  clock = now - 9 * 60000;
  let mid = act("msg.send", { text: "Tony here. Keg kicked at 115, need a light keg ASAP" }, "tony", clock);
  let rid = act("req.create", { eid: "ev_now", bid: "s115", kind: "restock", level: "out", items: [{ iid: "lite_keg", qty: 1 }] }, "tony", clock + 1500, { ai: true });
  act("msg.reply", { pid: "tony", text: "Sent to the warehouse: 1 keg Light keg for Stand 115, marked out. I'll post here when a runner picks it up.", re: mid, rid }, null, clock + 2000);
  act("req.assign", { rid, runner: "sam" }, "luis", now - 6 * 60000); act("req.pick", { rid }, "sam", now - 3 * 60000);
  clock = now - 5 * 60000;
  mid = act("msg.send", { text: "Doors in 50 and our coolers still aren't stocked" }, "jess", clock);
  act("msg.reply", { pid: "jess", text: "I'm not sure about that one, so I sent it to your manager. They'll answer here.", re: mid, escalate: true }, null, clock + 2000);
  clock = now - 4 * 60000;
  mid = act("msg.send", { text: "Which bar am I on tonight? Nobody told me" }, "dre", clock);
  act("msg.reply", { pid: "dre", text: "You're not on a bar for vs. Dallas (sample) yet. I let your manager know.", re: mid, escalate: true }, null, clock + 2000);
  clock = now - 2 * 60000;
  mid = act("msg.send", { text: "We're out of limes. Is anyone bringing a case??" }, "mike", clock);
  rid = act("req.create", { eid: "ev_now", bid: "club", kind: "restock", level: "out", items: [{ iid: "limes", qty: 1 }] }, "mike", clock + 1500, { ai: true });
  act("msg.reply", { pid: "mike", text: "Sent to the warehouse: 1 case Limes for Club Level Bar, marked out. I'll post here when a runner picks it up.", re: mid, rid }, null, clock + 2000);
  act("req.create", { eid: "ev_now", bid: "plaza", kind: "restock", level: "low", items: [{ iid: "cups", qty: 4 }, { iid: "ice", qty: 4 }] }, "kayla", now - 60000);

  // ---- next week ----
  act("event.save", { name: "vs. Nashville (sample)", doors: at7(-7) - 3600e3, copyFrom: "ev_now" }, "dana", now, { id: "ev_next" });
  s.seq = 1;
  return s;
}

// A new real venue starts with a common item list and prep checklist to edit, and no bars or games yet.
export function starter({ id, name, me }) {
  let s = empty({ id, name, demo: false }), n = 0;
  const act = (type, p, extra = {}) => { s = reduce(s, { type, ...p, meta: { id: "s" + (++n).toString(36), at: Date.now(), by: me.id, sys: true, ...extra } }); };
  act("people.sync", { people: [{ id: me.id, name: me.name, role: "manager" }] });
  for (const [iid, nm, unit, fam, aliases, restock] of ITEMS) act("item.save", { name: nm, unit, fam, aliases, restock }, { id: iid });
  for (const [tid, text, phase, mins, auto] of TASKS) act("task.save", { text, phase, mins, auto }, { id: tid });
  s.seq = 1;
  return s;
}
