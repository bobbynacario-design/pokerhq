"use strict";
// Risk of ruin on Home and in the Bankroll Risk calculator: the same figure in both, realistic for
// tournament payouts, and no "safe" bankroll offered without a winning ROI.
const assert = require("assert").strict;
const { boot, out } = require("./lib.js");

(async () => {
  const { page, realErrors, close } = await boot({ viewport: { width: 390, height: 844 } });
  const ok = (m) => console.log("ok  " + m);
  const text = (id) => page.textContent("#" + id);

  // 20 results, +20% ROI, no big score yet; 50 buy-ins in the bankroll
  await page.evaluate(() => {
    window.sessions = Array.from({ length: 20 }, (_, i) => { const prize = i % 5 ? 0 : 6000; return { id: i + 1, date: "2026-11-" + String(28 - i).padStart(2, "0"), name: "Event " + i, venue: "Okada", buyin: 1000, rebuy: 0, total: 1000, prize, bounties: 0, pnl: prize - 1000, result: prize ? "itm" : "bust" }; });
    window.bankroll = { amount: 50000, rule: 15 };
    syncGlobalAliases(); switchGroup("home"); refreshDashboard();
  });
  const tile = await page.evaluate(() => [...document.querySelectorAll(".variance-tile")].find((t) => /Risk of ruin/.test(t.textContent)).querySelector(".variance-tile-value").textContent);
  assert.equal(tile, "29%", "it used to say <1%");
  ok("Home shows a realistic risk of ruin: " + tile);

  await page.evaluate(() => { switchGroup("play", "calculator"); calcSwitchMode("risk"); });
  assert.ok(await page.evaluate(() => document.getElementById("calc-risk-variance").getBoundingClientRect().right <= innerWidth), "the field-size menu fits a phone screen");
  await page.click("text=AUTO-FILL FROM MY SESSIONS");
  assert.equal(Math.round(parseFloat(await text("risk-bust-val"))) + "%", tile, "the calculator agrees with Home");
  assert.match(await text("calc-risk-autofill-note"), /too low to rely on, so σ=4\.00 is used/);
  assert.match(await text("risk-band-val"), /^120–185 buy-ins$/);
  await page.screenshot({ path: out("risk-calculator.png"), fullPage: true });
  ok("the calculator gives the same figure from your sessions and says which swing it used");

  await page.selectOption("#calc-risk-variance", "low");
  const small = parseFloat(await text("risk-bust-val"));
  await page.selectOption("#calc-risk-variance", "high");
  assert.ok(small < 15 && parseFloat(await text("risk-bust-val")) > 45, "bigger fields swing more");
  ok("small, typical and large fields give clearly different risks");

  await page.fill("#calc-risk-roi", "0");
  assert.equal(await text("risk-bust-val"), "99.9%");
  assert.deepEqual([await text("risk-band-val"), await text("risk-conservative-buyins"), await text("risk-conservative-bankroll")], ["—", "—", "—"]);
  assert.match(await text("risk-shot-banner"), /no safe bankroll/i);
  ok("no winning ROI: no bankroll is called safe");

  assert.deepEqual(realErrors(), []);
  await close();
  console.log("PASS risk");
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
