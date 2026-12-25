"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/data/stack-log.js");
const Journey = require("../js/data/journey.js");

const MIN = 60000, T0 = 1700000000000;
const add = (log, min, chips, o = {}) => S.record(log, { now: T0 + min * MIN, elapsedMs: min * MIN, chips, bigBlind: 400, level: 5, bullet: 1, ...o });

test("chip counts: commas, k and m are understood, anything unclear is refused", () => {
  for (const [text, chips] of [["52000", 52000], ["52,000", 52000], [" 1,250,000 ", 1250000], ["52k", 52000], ["52.5K", 52500], ["1.25m", 1250000], ["1.1k", 1100], [400, 400]]) assert.equal(S.parseChips(text), chips, String(text));
  for (const text of ["", null, undefined, "0", "-5", "abc", "52,5", "5,2000", "52.5", "1e5", "52 000", "12bb", "9999999999999"]) assert.equal(S.parseChips(text), null, String(text));
});

test("an entry keeps the time played, blind, level and bullet, and the list it came from is untouched", () => {
  const first = add([], 10, 40000), second = add(first, 40, 52000, { bigBlind: 500, level: 6 });
  assert.equal(first.length, 1);
  assert.deepEqual(second[1], { at: T0 + 40 * MIN, elapsedMs: 40 * MIN, chips: 52000, bigBlind: 500, level: 6, bullet: 1 });
  assert.deepEqual(second.map(S.bb), [100, 104]);
  assert.equal(S.bb({ chips: 1000 }), null, "no blind, no BB");
  assert.deepEqual(add(first, 50, 0), first, "an empty stack adds nothing");
  assert.deepEqual(S.record(null, { now: T0, elapsedMs: null, chips: 500 }), [{ at: T0, elapsedMs: 0, chips: 500, bigBlind: 0, level: 1, bullet: 1 }]);
});

test("a corrected number within a minute replaces the entry, but not across a re-entry", () => {
  let log = add([], 10, 5200);
  log = add(log, 10.5, 52000);
  assert.deepEqual(log.map((e) => e.chips), [52000]);
  log = add(log, 11, 40000, { bullet: 2 });
  log = add(log, 12, 41000, { bullet: 2 });
  assert.deepEqual(log.map((e) => e.chips), [52000, 40000, 41000], "exactly a minute later is a new entry");
});

test("quick corrections respect both level and bullet boundaries", () => {
  let log = add([], 0, 50000, { bigBlind: 1000 });
  log = add(log, 0.25, 40000, { bigBlind: 2000, level: 6 });
  assert.deepEqual(log.map(S.bb), [50, 20]);
  log = add(log, 0.5, 42000, { bigBlind: 2000, level: 6 });
  assert.deepEqual(log.map(S.bb), [50, 21], "a typo at the same level still replaces one entry");
  assert.deepEqual(S.setBlind(log, 3000, 6, T0 + 35000, 2), log);
  assert.deepEqual(S.setLevel(log, 7, T0 + 35000, 2), log);
});

test("entries stay in time order when the session clock is not running or was reset", () => {
  let log = S.record([], { now: T0, elapsedMs: null, chips: 1000 });
  log = S.record(log, { now: T0 + 30 * MIN, elapsedMs: null, chips: 2000 });
  log = S.record(log, { now: T0 + 40 * MIN, elapsedMs: 5000, chips: 3000 });
  assert.deepEqual(log.map((e) => e.elapsedMs / MIN), [0, 30, 40]);
  assert.equal(S.record(log, { now: T0 + 50 * MIN, elapsedMs: 90 * MIN, chips: 1 })[3].elapsedMs, 90 * MIN, "a clock that is ahead is trusted");
});

test("a level's blind fills and corrects that level only", () => {
  let log = add([], 0, 30000, { bigBlind: 300, level: 1 });
  log = add(log, 30, 36000, { bigBlind: 0, level: 2 });
  log = add(log, 60, 40000, { bigBlind: 300, level: 2, oldBlind: true });
  assert.equal(log[2].oldBlind, true);
  const fixed = S.setBlind(log, 400, 2, T0 + 70 * MIN);
  assert.deepEqual(fixed.map((e) => e.bigBlind), [300, 400, 400]);
  assert.ok(!("oldBlind" in fixed[2]));
  assert.deepEqual(S.setBlind(fixed, 500, 2, T0 + 70 * MIN).map((e) => e.bigBlind), [300, 400, 400], "someone who never advances the level does not rewrite the past");
  assert.deepEqual(S.setBlind(fixed, 500, 2, T0 + 60.5 * MIN).map((e) => e.bigBlind), [300, 400, 500], "the blind typed straight after the stack belongs to it");
  assert.deepEqual(S.setBlind(fixed, 500, 3, T0 + 60.5 * MIN), fixed, "the next level's blind leaves the last level alone");
  assert.deepEqual(S.setLevel(fixed, 9, T0 + 60.5 * MIN).map((e) => e.level), [1, 2, 9]);
  assert.deepEqual(S.setLevel(fixed, 9, T0 + 90 * MIN), fixed);
});

test("remove, the change since the last entry, and the size limit", () => {
  let log = add(add([], 0, 40000), 45, 46000);
  assert.deepEqual(S.trend(log), { change: 15, unit: "BB", overMs: 45 * MIN });
  assert.deepEqual(S.trend(add(log, 60, 40000, { bigBlind: 0 })), { change: -6000, unit: "chips", overMs: 15 * MIN });
  assert.equal(S.trend(add(log, 60, 40000, { bullet: 2 })), null, "a new bullet is not a change");
  assert.equal(S.trend([]), null);
  assert.deepEqual(S.remove(log, T0).map((e) => e.chips), [46000]);
  for (let i = 1; i < 260; i++) log = add(log, 60 + i * 2, 1000 + i);
  assert.equal(log.length, S.MAX_ENTRIES);
  assert.equal(log[S.MAX_ENTRIES - 1].chips, 1259, "the newest are kept");
  assert.deepEqual(S.record([null, "x", { chips: "no" }], { now: T0, chips: 5 }).map((e) => e.chips), [5], "damaged entries are dropped");
});

test("the journey joins stack updates and hand markers, and a re-entry is not a drop", () => {
  const stackLog = add(add(add([], 10, 40000), 60, 8000), 70, 40000, { bullet: 2 });
  const marker = { id: 7, title: "Big pot", marker: { kind: "bigpot", elapsedMs: 65 * MIN, stack: "20bb", level: "L5" } };
  const j = Journey.build({ stackLog }, [marker]);
  assert.equal(j.unit, "BB");
  assert.deepEqual(j.points.map((p) => [p.source, p.stack]), [["stack", 100], ["stack", 20], ["marker", 20], ["stack", 100]]);
  assert.deepEqual(j.points.map((p) => p.stint), ["entry1", "entry1", "entry1", "entry2"]);
  assert.equal(j.biggestDrop.delta, -80);
  const reentry = Journey.build({ stackLog: add(add([], 0, 40000), 30, 20000, { bullet: 2 }) }, []);
  assert.equal(reentry.biggestDrop, null, "a smaller stack on a new bullet is not a drop");
});

test("a history without blinds is drawn in chips, and never mixed with BB", () => {
  const chips = add(add([], 0, 40000, { bigBlind: 0 }), 30, 30000, { bigBlind: 0 });
  const j = Journey.build({ stackLog: chips }, []);
  assert.deepEqual([j.unit, j.peak, j.low, j.biggestDrop.delta], ["chips", 40000, 30000, -10000]);
  const mixed = Journey.build({ stackLog: add(chips, 60, 20000) }, []);
  assert.deepEqual([mixed.unit, mixed.points.map((p) => p.stack)], ["BB", [50]]);
  assert.deepEqual(Journey.build({ stackLog: "bad" }, null).points, []);
});

test("a multi-day journey adds up the days: a new flight starts over, a resumed day carries on", () => {
  const tournament = { segments: [
    { id: "a", kind: "flight", hours: 2, stackLog: add([], 30, 40000) },
    { id: "b", kind: "flight", hours: 3, stackLog: add(add([], 30, 40000), 60, 80000, { bullet: 2 }) },
    { id: "c", kind: "day", fromSegmentId: "b", hours: 1, stackLog: add([], 0, 60000) }
  ] };
  const j = Journey.build({ tournament }, []);
  assert.deepEqual(j.points.map((p) => p.elapsedMs / MIN), [30, 150, 180, 300]);
  assert.deepEqual(j.points.map((p) => p.stint), ["a/1", "b/1", "b/2", "b/2"]);
  assert.equal(j.biggestDrop.delta, -50);
});
