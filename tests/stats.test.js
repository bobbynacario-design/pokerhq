"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/data/stats.js");

const sess = (o) => Object.assign({date: "2026-01-04", venue: "Metro", total: 1000, prize: 0, pnl: -1000, hours: 0, result: "bust"}, o);

test("a recorded final table without a prize never increases the cash rate", () => {
  const summary=S.summarize("x",[sess({result:"final",finalTable:true}),sess({result:"final",prize:3000,finalTable:true})]);
  assert.equal(summary.itmPct,50);
});

test("weekday index is Monday-first and uses the written calendar date", () => {
  assert.equal(S.weekdayIndex("2026-01-01"), 3);   // Thursday
  assert.equal(S.weekdayIndex("2026-01-04"), 6);   // Sunday
  assert.equal(S.weekdayIndex("2026-01-05"), 0);   // Monday
  assert.equal(S.weekdayIndex("2026-01-04T23:30:00"), 6, "time suffix ignored");
  assert.equal(S.weekdayIndex("2026-02-30"), null, "impossible date");
  assert.equal(S.weekdayIndex("Jan 4"), null);
  assert.equal(S.weekdayIndex(""), null);
  assert.equal(S.weekdayIndex(undefined), null);
});

test("byWeekday: Mon→Sun order, only days played, sessions with bad dates skipped", () => {
  const rows = S.byWeekday([
    sess({date: "2026-01-04"}),                 // Sun
    sess({date: "2026-01-05"}),                 // Mon
    sess({date: "2026-01-11"}),                 // Sun
    sess({date: "nonsense"}),
  ]);
  assert.deepEqual(rows.map((r) => r.label), ["Mon", "Sun"]);
  assert.deepEqual(rows.map((r) => r.count), [1, 2]);
});

test("summarize: ITM %, ROI and P&L", () => {
  const r = S.summarize("x", [
    sess({total: 1000, prize: 0, result: "bust"}),
    sess({total: 1000, prize: 3000, result: "itm"}),
    sess({total: 2000, prize: 10000, result: "final"}),
    sess({total: 1000, prize: 0, result: "bust"}),
  ]);
  assert.equal(r.count, 4);
  assert.equal(r.itmPct, 50);
  assert.equal(r.invested, 5000);
  assert.equal(r.pnl, 8000);
  assert.equal(r.roi, 160);
  assert.equal(r.lowSample, false);
});

test("summarize: ₱/hr only counts sessions that logged hours", () => {
  const r = S.summarize("x", [
    sess({pnl: 1000, hours: 4}),
    sess({pnl: -500, hours: 1}),
    sess({pnl: 90000, hours: 0}),     // no hours logged: must not inflate the rate
  ]);
  assert.equal(r.perHour, 100);        // (1000 - 500) / 5h
  assert.equal(S.summarize("x", [sess({hours: 0})]).perHour, null);
});

test("summarize: low sample flag and empty list", () => {
  assert.equal(S.summarize("x", [sess({}), sess({})]).lowSample, true);
  assert.equal(S.summarize("x", [sess({}), sess({}), sess({})]).lowSample, false);
  const e = S.summarize("x", []);
  assert.equal(e.count, 0); assert.equal(e.roi, 0); assert.equal(e.itmPct, 0); assert.equal(e.perHour, null);
});

test("byVenue groups case-insensitively, labels with the most-used spelling, busiest first", () => {
  const rows = S.byVenue([
    sess({venue: "Metro Card Club"}), sess({venue: "metro card club"}), sess({venue: "Metro Card Club "}),
    sess({venue: "Okada"}),
    sess({venue: ""}), sess({venue: undefined}),
  ]);
  assert.equal(rows[0].label, "Metro Card Club");
  assert.equal(rows[0].count, 3);
  assert.deepEqual(rows.map((r) => r.count), [3, 2, 1]);
  assert.ok(rows.some((r) => r.label === "(no venue)" && r.count === 2));
});

test("byVenue: ties broken by P&L; extra venues roll into one 'All other' row that adds up", () => {
  const list = [];
  for (let i = 0; i < 6; i++) list.push(sess({venue: "Venue " + i, pnl: -100 * i, total: 1000, prize: 1000 - 100 * i}));
  const rows = S.byVenue(list, 4);
  assert.equal(rows.length, 4);
  assert.match(rows[3].label, /^All other venues \(3\)$/);
  assert.equal(rows[3].count, 3);
  assert.equal(rows.reduce((n, r) => n + r.count, 0), 6, "nothing lost in the roll-up");
  assert.equal(rows[0].label, "Venue 0", "best P&L first among equal counts");
});

test("byVenue / byWeekday tolerate empty and junk input", () => {
  assert.deepEqual(S.byVenue([]), []);
  assert.deepEqual(S.byVenue(null), []);
  assert.deepEqual(S.byWeekday(undefined), []);
  assert.doesNotThrow(() => S.byVenue([null, undefined, {}]));
  assert.doesNotThrow(() => S.byWeekday([null, {}]));
});

test("bounties count as returns in venue/weekday ROI and P&L", () => {
  const r = S.summarize("x", [
    sess({total: 3000, prize: 0, bounties: 1500, result: "bust"}),
    sess({total: 3000, prize: 6000, bounties: 1000, result: "itm"}),
  ]);
  assert.equal(r.invested, 6000);
  assert.equal(r.pnl, 2500);               // (0+1500) + (6000+1000) - 6000
  assert.equal(r.roi, 41.7);
  assert.equal(r.itmPct, 50, "bounty-only session is not ITM");
});

// ── by month ──
test("monthKey reads the month as written and rejects nonsense", () => {
  assert.equal(S.monthKey("2026-09-27"), "2026-09");
  assert.equal(S.monthKey("2026-01-01T23:59:00"), "2026-01");
  assert.equal(S.monthKey("2026-13-01"), null);
  assert.equal(S.monthKey("2026-00-10"), null);
  assert.equal(S.monthKey("Sep 2026"), null);
  assert.equal(S.monthKey(undefined), null);
});

test("byMonth: newest first, grouped by month, bad dates skipped, limit applied", () => {
  const list = [
    sess({date: "2026-01-04", pnl: 100}), sess({date: "2026-01-20", pnl: 200}),
    sess({date: "2026-03-02"}), sess({date: "2025-12-31"}), sess({date: "garbage"}),
  ];
  const rows = S.byMonth(list);
  assert.deepEqual(rows.map((r) => r.key), ["2026-03", "2026-01", "2025-12"]);
  assert.deepEqual(rows.map((r) => r.label), ["Mar 2026", "Jan 2026", "Dec 2025"]);
  assert.deepEqual(rows.map((r) => r.count), [1, 2, 1]);
  assert.deepEqual(S.byMonth(list, 2).map((r) => r.key), ["2026-03", "2026-01"]);
  assert.deepEqual(S.byMonth([]), []);
  assert.deepEqual(S.byMonth(null), []);
});

test("byMonth rows carry returned + hours, and bounties count as returns", () => {
  const rows = S.byMonth([
    sess({date: "2026-02-01", total: 3000, prize: 0, bounties: 1200, hours: 5, pnl: -1800}),
    sess({date: "2026-02-08", total: 3000, prize: 9000, hours: 3, pnl: 6000, result: "itm"}),
  ]);
  assert.equal(rows[0].returned, 10200);
  assert.equal(rows[0].hours, 8);
  assert.equal(rows[0].pnl, 4200);
});

test("monthlyCsv: oldest first, exact totals, escaping", () => {
  const rows = S.byMonth([
    sess({date: "2026-01-04", total: 1000, prize: 3000, pnl: 2000, hours: 4, result: "itm"}),
    sess({date: "2026-02-01", total: 2000, prize: 0, pnl: -2000, hours: 6}),
    sess({date: "2026-02-08", total: 1000, prize: 0, pnl: -1000, hours: 0}),
  ]);
  const lines = S.monthlyCsv(rows).trimEnd().split("\n");
  assert.equal(lines[0], "Month,Sessions,ITM %,Invested,Returned,P&L,ROI %,Hours,P&L per hour");
  assert.equal(lines[1], "2026-01,1,100,1000,3000,2000,200,4,500");
  assert.equal(lines[2], "2026-02,2,0,3000,0,-3000,-100,6,-333");
  // ₱/hr uses only sessions with hours: (+2000 in 4h) + (-2000 in 6h) over 10h = 0
  assert.equal(lines[3], "Total,3,33,4000,3000,-1000,-25,10,0");
  assert.equal(S.monthlyCsv([]).trimEnd(), "Month,Sessions,ITM %,Invested,Returned,P&L,ROI %,Hours,P&L per hour");
});

// ── by format ──
test("byStructure groups by format, real formats first, 'Not recorded' last", () => {
  const rows = S.byStructure([
    sess({structure: "Turbo", pnl: 500}), sess({structure: "Turbo", pnl: -100}), sess({structure: "Turbo"}),
    sess({structure: "Freezeout"}),
    sess({}), sess({structure: ""}), sess({structure: "  "}), sess({structure: undefined}), sess({structure: null}),
  ]);
  assert.deepEqual(rows.map((r) => r.label), ["Turbo", "Freezeout", "Not recorded"]);
  assert.deepEqual(rows.map((r) => r.count), [3, 1, 5]);
  assert.deepEqual(S.byStructure([]), []);
  assert.deepEqual(S.byStructure(null), []);
  assert.doesNotThrow(() => S.byStructure([null, undefined, {}]));
});

test("byStructure: 'Not recorded' stays last even when it has the most sessions", () => {
  const rows = S.byStructure([sess({}), sess({}), sess({}), sess({structure: "PKO"})]);
  assert.equal(rows[rows.length - 1].label, "Not recorded");
  assert.equal(rows[0].label, "PKO");
});

// ── venue filter (calendar) ──
const evt = (venue, extra) => Object.assign({id: Math.random(), name: "E", venue}, extra || {});

test("venueKey ignores case and spacing; empty is its own bucket", () => {
  assert.equal(S.venueKey("Metro Card Club"), S.venueKey("  metro   card club "));
  assert.notEqual(S.venueKey("Metro Card Club"), S.venueKey("Okada"));
  assert.equal(S.venueKey(""), S.NO_VENUE);
  assert.equal(S.venueKey(undefined), S.NO_VENUE);
  assert.equal(S.venueKey("   "), S.NO_VENUE);
});

test("venueKey: every spelling of a known Manila room is one place", () => {
  const okada = ["Okada Manila", "Okada", "OKADA MANILA Casino & Resort", "Okada Manila, Parañaque", "Okada Manila - Grand Ballroom", "PokerStars LIVE Manila at Okada"];
  for (const v of okada) assert.equal(S.venueKey(v), S.venueKey("Okada"), v);
  const metro = ["Metro Card Club", "Metrocard Club", "metro  card club, Pasig", "Metro Card Club at Metrowalk Pasig", "Metrowalk Pasig"];
  for (const v of metro) assert.equal(S.venueKey(v), S.venueKey("Metro Card Club"), v);
  for (const v of ["Solaire", "Solaire Resort", "Solaire Resort North", "Solaire Poker Room", "SOLAIRE RESORT & CASINO"]) assert.equal(S.venueKey(v), S.venueKey("Solaire"), v);
  for (const v of ["City of Dreams", "City of Dreams Manila", "Soul Poker Club at City of Dreams"]) assert.equal(S.venueKey(v), S.venueKey("City of Dreams"), v);
  for (const v of ["Newport World Resorts", "Newport Poker Room"]) assert.equal(S.venueKey(v), S.venueKey("Newport"), v);
  // …and they stay apart from each other
  const keys = new Set(["Okada", "Metro Card Club", "Solaire", "City of Dreams", "Newport"].map(S.venueKey));
  assert.equal(keys.size, 5);
});

test("venueKey: unfamiliar venues drop address / city / building suffixes but stay distinct", () => {
  const prime = S.venueKey("Prime Poker Club");
  for (const v of ["PRIME POKER CLUB", "Prime Poker Club, Makati", "Prime Poker Club - Hall 2", "Prime Poker Club (BGC)", "Prime Poker Club Manila", "prime poker club at Some Mall"]) {
    assert.equal(S.venueKey(v), prime, v);
  }
  assert.notEqual(S.venueKey("Masters Poker Club"), prime);
  assert.notEqual(S.venueKey("Resorts World Manila"), S.venueKey("Resorts World Sentosa"), "different cities are different places");
  assert.equal(S.venueKey("Resorts World Manila"), S.venueKey("Resorts World"));
  assert.equal(S.venueKey("2Ace Poker Club (Metro Manila)"), S.venueKey("2Ace Poker Club"));
  assert.notEqual(S.venueKey("Manila"), S.NO_VENUE, "a name made only of filler words is kept, not lost");
});

test("venueKey: Paradise City and Hanoi are one place each, however they were typed", () => {
  const paradise = ["Paradise City", "Paradise City Incheon", "Paradise City, Incheon, South Korea", "Paradise City Casino Resort", "PARADISE CITY Resort Incheon Korea", "Paradise Incheon"];
  for (const v of paradise) assert.equal(S.venueKey(v), S.venueKey("Paradise City"), v);
  const hanoi = ["Hanoi", "Hanoi, Vietnam", "Sheraton Hanoi Hotel & Towers", "Crowne Plaza West Hanoi", "JW Marriott Hotel Hanoi", "Ha Noi Grand Ballroom", "Hà Nội"];
  for (const v of hanoi) assert.equal(S.venueKey(v), S.venueKey("Hanoi"), v);
  assert.notEqual(S.venueKey("Paradise City"), S.venueKey("Hanoi"));
  // a different "Paradise" is not Paradise City
  assert.notEqual(S.venueKey("Paradise Walkerhill Casino"), S.venueKey("Paradise City"));
});

test("venueKey: Asia-Pacific festival cities group by destination, and the two City of Dreams stay apart", () => {
  assert.equal(S.venueKey("City of Dreams Macau"), S.venueKey("Venetian Macao"));
  assert.notEqual(S.venueKey("City of Dreams Macau"), S.venueKey("City of Dreams Manila"));
  assert.equal(S.venueKey("City of Dreams Manila"), S.venueKey("City of Dreams"));
  assert.equal(S.venueKey("Resorts World Sentosa, Singapore"), S.venueKey("Marina Bay Sands"));
  assert.equal(S.venueKey("Waterfront Cebu City Hotel & Casino"), S.venueKey("Hyatt Regency Cebu"));
  assert.equal(S.venueKey("Crown Melbourne"), S.venueKey("Melbourne"));
  assert.notEqual(S.venueKey("Crown Melbourne"), S.venueKey("Crown Perth"));
  // Manila rooms are still their own places, not one big "Manila"
  assert.notEqual(S.venueKey("Okada Manila"), S.venueKey("Solaire"));
  assert.notEqual(S.venueKey("Prime Poker Club, Makati"), S.venueKey("Masters Poker Club Manila"));
  const labels = S.venueChoices(["Sheraton Hanoi", "Hanoi, Vietnam", "Paradise City Incheon", "Paradise City"].map((v) => evt(v)));
  assert.deepEqual(labels.map((c) => [c.label, c.count]), [["Hanoi", 2], ["Paradise City", 2]]);
});

test("venueChoices: known rooms merge under one standard name, counts add up", () => {
  const choices = S.venueChoices([
    evt("Okada Manila"), evt("Okada Manila, Parañaque"), evt("Okada"), evt("PokerStars LIVE Manila at Okada"),
    evt("Metro Card Club"), evt("Metrocard Club"), evt("Metro Card Club, Pasig"),
    evt("Solaire Resort"), evt("Solaire Resort North"),
  ]);
  assert.deepEqual(choices.map((c) => [c.label, c.count]), [["Okada Manila", 4], ["Metro Card Club", 3], ["Solaire", 2]]);
});

test("venueChoices: unfamiliar rooms use their most-used spelling (ties: the shorter), busiest first then A–Z, '(no venue)' last", () => {
  const choices = S.venueChoices([
    evt("Prime Poker Club, Makati"), evt("Prime Poker Club"), evt("Prime Poker Club"),
    evt("Masters Poker Club"), evt("Masters Poker Club, Manila"),
    evt("Wild Aces Poker Club"),
    evt(""), evt(undefined), evt("  "),
  ]);
  assert.deepEqual(choices.map((c) => c.label), ["Prime Poker Club", "Masters Poker Club", "Wild Aces Poker Club", "(no venue)"]);
  assert.deepEqual(choices.map((c) => c.count), [3, 2, 1, 3]);
  assert.equal(choices[choices.length - 1].key, S.NO_VENUE, "no-venue last even though it has 3 events");
  assert.deepEqual(S.venueChoices([]), []);
  assert.deepEqual(S.venueChoices(null), []);
  assert.doesNotThrow(() => S.venueChoices([null, undefined, {}]));
});

test("filterByVenue: all, one venue (any spelling), no venue, unknown venue", () => {
  const list = [evt("Metro Card Club", {id: 1}), evt("METRO CARD CLUB ", {id: 2}), evt("Okada", {id: 3}), evt("", {id: 4}), evt("Metrocard Club, Pasig", {id: 5}), evt("Okada Manila, Parañaque", {id: 6})];
  assert.deepEqual(S.filterByVenue(list, "").map((e) => e.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(S.filterByVenue(list, null).map((e) => e.id), [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(S.filterByVenue(list, S.venueKey("metro card club")).map((e) => e.id), [1, 2, 5]);
  assert.deepEqual(S.filterByVenue(list, S.venueKey("Okada")).map((e) => e.id), [3, 6]);
  assert.deepEqual(S.filterByVenue(list, S.NO_VENUE).map((e) => e.id), [4]);
  assert.deepEqual(S.filterByVenue(list, "atlantis"), []);
  assert.deepEqual(S.filterByVenue(null, "x"), []);
});

// ── risk of ruin ──
// The exact chance of going broke, from the payouts themselves: 13% of the field is paid, min-cash 1.8
// buy-ins, 1st takes `share` of the pool, and the player cashes often enough for the ROI.
function exactRuin(field, share, roi, buyins) {
  const paid = Math.max(3, Math.round(field * 0.13)), min = 1.8;
  let lo = 0.1, hi = 3, pay;
  for (let i = 0; i < 60; i++) {
    const a = (lo + hi) / 2, w = Array.from({ length: paid }, (_, k) => Math.pow(k + 1, -a)), sum = w.reduce((x, y) => x + y);
    pay = w.map((x) => min + (field - min * paid) * x / sum);
    if (pay[0] / field < share) lo = a; else hi = a;
  }
  const p = (1 + roi) / pay.reduce((a, b) => a + b);   // chance of each paid place
  const drift = (r) => pay.reduce((a, b) => a + p * Math.exp(-r * (b - 1)), 0) + (1 - p * paid) * Math.exp(r) - 1;
  let a = 1e-6, b = 1;
  for (let i = 0; i < 80; i++) { const m = (a + b) / 2; if (drift(m) < 0) a = m; else b = m; }
  return Math.exp(-a * buyins);
}

test("risk of ruin is close to the exact risk for real tournament payouts", () => {
  [["low", 50, 0.30], ["standard", 100, 0.25], ["standard", 200, 0.22], ["standard", 300, 0.20], ["high", 500, 0.18], ["high", 1000, 0.16]].forEach(([preset, field, share]) => {
    [30, 50, 100].forEach((buyins) => {
      const shown = S.ruinRisk(0.2, buyins, S.SWING[preset]), exact = exactRuin(field, share, 0.2, buyins);
      assert.ok(Math.abs(shown - exact) < 0.15, field + " players, " + buyins + " buy-ins: shows " + shown.toFixed(2) + ", exact " + exact.toFixed(2));
    });
  });
  assert.ok(S.ruinRisk(0.2, 50, S.SWING.standard) > 0.2, "50 buy-ins at 20% ROI is a real risk, not under 1%");
});

test("risk of ruin: no edge is certain ruin, and the buy-ins needed match the risk", () => {
  assert.equal(S.ruinRisk(0, 500, 4), 1);
  assert.equal(S.buyinsForRisk(0.05, -0.1, 4), null);
  const n = S.buyinsForRisk(0.05, 0.2, 4);
  assert.ok(S.ruinRisk(0.2, n, 4) <= 0.05 && S.ruinRisk(0.2, n - 1, 4) > 0.05);
});

test("measuredSwing: a short record without a big score can't shrink the risk", () => {
  const run = (n, pnl) => Array.from({ length: n }, (_, i) => ({ total: 1000, pnl: pnl(i) }));
  const quiet = (i) => i % 5 ? -1000 : 1500;
  assert.deepEqual([S.measuredSwing(run(20, quiet)).sigma, S.measuredSwing(run(20, quiet)).raised], [S.SWING.standard, true]);
  assert.equal(S.measuredSwing(run(120, quiet)).sigma, S.SWING.low, "a long record may go lower, but not below a small field");
  const big = S.measuredSwing(run(20, (i) => i ? -1000 : 40000));
  assert.ok(big.sigma > 8 && !big.raised, "a big score counts in full");
  assert.deepEqual([S.measuredSwing([]).count, S.measuredSwing([{ total: 0, pnl: 500 }]).count], [0, 0], "freerolls have no buy-in to measure against");
});
