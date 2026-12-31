// The rules every venue runs on: permissions, the assistant's triage, voice counts and the night report.
import test from "node:test";
import assert from "node:assert/strict";
import { reduce, triage, parseCount, parseNumber, findItems, report, reportCsv, view, visibleTo, currentEvent, RuleError } from "../docs/core.js";
import { seedDemo } from "../docs/seed.js";

const NOW = Date.UTC(2026, 11, 31, 23, 0);
const fresh = () => seedDemo({ now: NOW });
let n = 0;
const run = (s, type, p, by, extra = {}) => reduce(s, { type, ...p, meta: { id: "t" + (++n), at: NOW + n, by, ...extra } });

test("the sample venue builds through the real rules", () => {
  const s = fresh();
  assert.equal(currentEvent(s, NOW).id, "ev_now");
  assert.ok(s.reports.ev_prev, "last week's game has a report");
  const r = s.reports.ev_prev;
  assert.ok(r.m.delivered > 20 && r.m.medianMin > 0);
  for (const b of r.bars) for (const x of b.rows) { assert.equal(x.used, x.open + x.delivered - x.close); assert.ok(x.used >= 0); }
});

test("crew can only work their own bar; warehouse can work any", () => {
  let s = fresh();
  assert.throws(() => run(s, "req.create", { eid: "ev_now", bid: "wine", items: [{ iid: "limes", qty: 1 }] }, "mike"), e => e.code === "not_your_bar");
  s = run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "limes", qty: 1 }] }, "mike");
  s = run(s, "count.submit", { eid: "ev_now", bid: "wine", phase: "open", items: { red: 3 } }, "luis");
  assert.equal(s.events.ev_now.counts.wine.open.items.red, 3);
});

test("crew can't do manager or warehouse jobs, and nobody can call system actions", () => {
  const s = fresh();
  assert.throws(() => run(s, "par.set", { bid: "club", iid: "limes", n: 9 }, "mike"), e => e.code === "forbidden");
  const rid = Object.values(s.requests).find(r => r.status === "open").id;
  assert.throws(() => run(s, "req.assign", { rid, runner: "mike" }, "mike"), e => e.code === "forbidden");
  assert.throws(() => run(s, "people.sync", { people: [] }, "dana"), e => e.code === "forbidden");
  assert.throws(() => run(s, "msg.send", { text: "hi" }, "stranger"), e => e.code === "not_a_member");
  assert.throws(() => run(s, "nope", {}, "dana"), e => e.code === "unknown_action");
});

test("a request moves open -> assigned -> picked -> delivered, and void never deletes", () => {
  let s = fresh();
  s = run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "ice", qty: 4 }] }, "mike");
  const rid = "t" + n;
  s = run(s, "req.assign", { rid, runner: "dre" }, "luis");
  s = run(s, "req.pick", { rid }, "dre"); // the assigned runner may move it
  s = run(s, "req.deliver", { rid }, "dre");
  assert.deepEqual(s.requests[rid].log.map(x => x.s), ["open", "assigned", "picked", "delivered"]);
  assert.throws(() => run(s, "req.void", { rid }, "mike"), e => e.code === "bad_state");
  s = run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "ice", qty: 1 }] }, "mike");
  const r2 = "t" + n;
  assert.throws(() => run(s, "req.void", { rid: r2 }, "priya"), e => e.code === "forbidden"); // only the requester or warehouse
  s = run(s, "req.void", { rid: r2, why: "found some" }, "mike");
  assert.equal(s.requests[r2].status, "void");
});

test("reduce never mutates the state it was given", () => {
  const s = fresh(), before = JSON.stringify(s);
  run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "ice", qty: 4 }] }, "mike");
  assert.equal(JSON.stringify(s), before);
});

test("input is cleaned and bounded", () => {
  let s = fresh();
  assert.throws(() => run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "ice", qty: 100000 }] }, "mike"), RuleError);
  assert.throws(() => run(s, "item.save", { name: "   " }, "dana"), e => e.code === "required");
  s = run(s, "msg.send", { text: "<img src=x onerror=alert(1)>\u0000" + "x".repeat(900) }, "mike");
  const last = s.threads.mike.at(-1);
  assert.ok(last.text.length <= 500 && !last.text.includes("\u0000"));
});

test("numbers and items are understood the way crews say them", () => {
  assert.equal(parseNumber("twenty-two cases"), 22);
  assert.equal(parseNumber("a dozen limes"), 12);
  assert.equal(parseNumber("out of limes at stand 115"), null);
  assert.equal(parseNumber("need a case of lemons"), 1);
  const s = fresh();
  const c = parseCount("Twelve cases domestic, two light kegs and 18 red wine. something odd", s.items);
  assert.deepEqual(c.lines, [{ iid: "dom_case", n: 12 }, { iid: "lite_keg", n: 2 }, { iid: "red", n: 18 }]);
  assert.deepEqual(c.missed, ["something odd"]);
  assert.deepEqual(findItems("bud light keg", s.items).map(x => x.iid), ["lite_keg"]);
});

test("the assistant handles the four texts from the pitch deck", () => {
  const s = fresh();
  let t = triage(s, "mike", "We're out of limes. Is anyone bringing a case??", NOW);
  assert.equal(t.need, false); assert.equal(t.acts[0].type, "req.create"); assert.equal(t.acts[0].level, "out"); assert.deepEqual(t.acts[0].items, [{ iid: "limes", qty: 1 }]);
  t = triage(s, "tony", "Keg kicked. Need a light keg ASAP", NOW);
  assert.deepEqual(t.acts[0].items, [{ iid: "lite_keg", qty: 1 }]);
  t = triage(s, "dre", "Which bar am I on tonight? Nobody told me", NOW);
  assert.equal(t.need, true, "Dre isn't on a bar, so a manager has to answer");
  t = triage(s, "mike", "Which bar am I on tonight?", NOW);
  assert.match(t.reply, /Club Level Bar.*with Priya Shah/);
  t = triage(s, "jess", "Doors in 10 and our coolers still aren't stocked", NOW);
  assert.equal(t.need, true);
  t = triage(s, "mike", "Ice bin at club is low", NOW);
  assert.equal(t.acts[0].kind, "facilities");
  t = triage(s, "mike", "What do I do first?", NOW);
  assert.match(t.reply, /Next: /);
  t = triage(s, "mike", "where's my limes", NOW);
  assert.equal(t.acts.length, 0);
});

test("triage actions pass the same rules as a tap", () => {
  let s = fresh();
  const t = triage(s, "mike", "out of limes", NOW);
  for (const a of t.acts) s = run(s, a.type, a, "mike", { ai: true });
  assert.equal(Object.values(s.requests).at(-1).via, "assistant");
});

test("threads are private to their owner and managers", () => {
  const s = fresh();
  assert.deepEqual(Object.keys(view(s, "mike").threads), ["mike"]);
  assert.ok(Object.keys(view(s, "dana").threads).length > 3);
  assert.equal(visibleTo(s, { type: "msg.send", meta: { by: "mike" } }, "jess"), false);
  assert.equal(visibleTo(s, { type: "msg.reply", pid: "mike", meta: {} }, "mike"), true);
  assert.equal(visibleTo(s, { type: "req.create", meta: { by: "mike" } }, "jess"), true);
});

test("the report's CSV can't smuggle spreadsheet formulas", () => {
  let s = fresh();
  s = run(s, "item.save", { name: "=HYPERLINK(\"x\")", unit: "case" }, "dana");
  const iid = "t" + n;
  s = run(s, "par.set", { bid: "club", iid, n: 2 }, "dana");
  const csv = reportCsv(report(s, "ev_now"));
  assert.ok(csv.includes("\"'=HYPERLINK(\"\"x\"\")\""));
});

test("closing a night stores its report and only one night can be live", () => {
  let s = fresh();
  assert.throws(() => run(s, "event.status", { eid: "ev_next", status: "live" }, "dana"), e => e.code === "other_live");
  s = run(s, "event.status", { eid: "ev_now", status: "closed" }, "dana");
  assert.ok(s.reports.ev_now);
  assert.throws(() => run(s, "req.create", { eid: "ev_now", bid: "club", items: [{ iid: "ice", qty: 1 }] }, "mike"), e => e.code === "event_closed");
});
