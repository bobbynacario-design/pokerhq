"use strict";
// What a bad connection, a refresh or a typo must never do: put the bankroll back, lose what was typed
// for the running session, or save an impossible result.
const assert = require("assert").strict;
const { boot, OWNER } = require("./lib.js");

(async () => {
  const { page, dialogs, realErrors, close } = await boot({ viewport: { width: 390, height: 844 } });
  const ok = (m) => console.log("ok  " + m);
  page.setDefaultTimeout(8000);
  const settle = (ms = 400) => page.waitForTimeout(ms);
  const closeModals = () => page.evaluate(() => document.querySelectorAll(".modal-overlay.open").forEach((m) => m.classList.remove("open")));
  const val = (id) => page.inputValue("#" + id);
  const pending = () => page.evaluate(() => _pendingSaves.keys().sort());
  // The next page load starts from this cloud copy, with the server answering again.
  let nextCloud = [];
  await page.exposeFunction("__nextCloud", () => nextCloud);
  const cloudNow = () => page.evaluate(() => [...globalThis.__cloud.docs.entries()]);
  const cloudValue = (key) => page.evaluate((k) => { for (const [p, v] of globalThis.__cloud.docs) if (p.endsWith("/" + k)) return JSON.parse(v.value); return null; }, key);
  const reopen = async (docs) => {
    nextCloud = docs || await cloudNow();
    await page.reload();
    await page.waitForFunction(() => typeof window.__authCallback === "function");
    await page.evaluate(async (u) => { for (const [p, v] of await window.__nextCloud()) globalThis.__cloud.docs.set(p, v); window.__authCallback(u); }, OWNER);
    await settle(600);
    await page.evaluate(() => { const o = document.getElementById("onboarding-overlay"); if (o) o.style.display = "none"; });
  };
  const clockAt = (hours) => page.evaluate((h) => { const t = { running: false, startedAt: null, elapsed: h * 3600000 }; restoreTimerState(t); save("timer", t); }, hours);
  const start = async (amount) => {
    await page.evaluate((a) => { sessions.length = 0; save("sessions", sessions); bankroll.amount = a; save("bankroll", bankroll); switchGroup("play", "sessions"); }, amount);
    await settle();
    assert.deepEqual(await pending(), [], "everything confirmed to begin with");
  };
  const logLoss = async () => {
    await page.fill("#s-name", "Venue event");
    await page.fill("#s-buyin", "5000");
    await page.click("#session-submit-btn");
    await page.waitForFunction(() => sessions.length === 1);
    await settle();
    await closeModals();
  };
  const both = () => page.evaluate(() => ({ sessions: sessions.length, bankroll: bankroll.amount }));

  // 1. weak venue wifi: the browser says "online", but nothing answers. Then the app is closed.
  await start(100000);
  let before = await cloudNow();
  await page.evaluate(() => { globalThis.__cloud.noServer = true; });
  await logLoss();
  assert.deepEqual(await both(), { sessions: 1, bankroll: 95000 });
  assert.ok((await pending()).includes("bankroll") && (await pending()).includes("sessions"), "both wait for the cloud's answer");
  assert.match(await page.evaluate(() => { renderReliability(); return document.getElementById("home-sync-chip").textContent; }), /pending sync change/);
  await reopen(before);
  assert.deepEqual(await both(), { sessions: 1, bankroll: 95000 }, "the bankroll did not go back to 100,000");
  assert.equal((await cloudValue("bankroll")).amount, 95000, "and the cloud has it now");
  assert.equal((await cloudValue("sessions")).length, 1);
  assert.deepEqual(await pending(), []);
  ok("weak wifi, then closed: session and bankroll both survive and reach the cloud on the next open");

  // 2. offline, back online, and closed before the cloud answered
  await start(100000);
  before = await cloudNow();
  await page.evaluate(() => { window.dispatchEvent(new Event("offline")); });
  await logLoss();
  await page.evaluate(() => { globalThis.__cloud.noServer = true; window.dispatchEvent(new Event("online")); });
  await settle();
  assert.ok((await pending()).includes("bankroll"), "sending is not the same as saved");
  await reopen(before);
  assert.deepEqual(await both(), { sessions: 1, bankroll: 95000 });
  assert.equal((await cloudValue("bankroll")).amount, 95000);
  ok("reconnected, then closed mid-send: the bankroll is sent again");

  // 3. the connection comes back while the app stays open: failed saves are retried without a reload
  await start(100000);
  await page.evaluate(() => { SAVE_RETRY_MS = 200; clearTimeout(_saveRetryTimer); _saveRetryTimer = null; globalThis.__cloud.failNext = Object.assign(new Error("unavailable"), { code: "unavailable" }); });
  await logLoss();
  await settle();
  assert.deepEqual(await pending(), []);
  assert.equal((await cloudValue("sessions")).length, 1);
  ok("a refused save is retried on its own");

  // 4. another device's change still arrives when nothing is waiting here
  before = (await cloudNow()).map(([p, v]) => [p, p.endsWith("/bankroll") ? { value: JSON.stringify({ amount: 70000, rule: 15 }), updated: 1 } : v]);
  await reopen(before);
  assert.equal((await both()).bankroll, 70000);
  ok("a bankroll changed on another device is picked up as before");

  // 5. values left in the queue of the previous version are taken over
  await page.evaluate(() => { localStorage.setItem("pokerhq_offline_queue", JSON.stringify({ bankroll: { amount: 61000, rule: 15 } })); });
  await reopen(before);
  assert.equal((await both()).bankroll, 61000);
  assert.equal((await cloudValue("bankroll")).amount, 61000);
  assert.equal(await page.evaluate(() => localStorage.getItem("pokerhq_offline_queue")), "{}");
  ok("a change queued by the previous version is not lost in the update");

  // 6. everything typed for a running session is still there after a refresh
  await start(100000);
  const typed = { "s-venue": "Okada Manila", "s-buyin": "5000", "s-rebuy": "5000", "s-prize": "20000", "s-bounty": "3000", "s-position": "7", "s-field": "120", "s-hours": "6", "s-notes": "KK vs AA on the bubble", "s-player-share": "60", "s-markup": "1.1", "s-backers": "Alice 20\nBob 20" };
  await page.evaluate(() => { trips = window.trips = [{ id: 77, name: "Cebu", start: "2026-01-01", end: "2026-01-05" }]; save("trips", trips); replaceActiveSessionDraft({ date: "2026-01-02", name: "Overnight Main" }); hydrateSessionFormFromDraft(true); setSessionOptionsOpen(true); populateTripSelects(); });
  for (const [id, v] of Object.entries(typed)) await page.fill("#" + id, v);
  await page.selectOption("#s-final-table", "yes");
  await page.selectOption("#s-trip", "77");
  await page.check("#s-satseat");
  await settle();
  await reopen();
  for (const [id, v] of Object.entries(typed)) assert.equal(await val(id), v, id + " came back");
  assert.equal(await val("s-final-table"), "yes");
  assert.equal(await val("s-trip"), "77");
  assert.equal(await page.isChecked("#s-satseat"), true);
  assert.equal(await val("s-date"), "2026-01-02", "a session that ran past midnight keeps its own date");
  assert.equal(await page.evaluate(() => document.getElementById("session-details").open), true, "restored details are visible");
  await page.evaluate(() => switchGroup("play", "sessions"));
  await page.fill("#s-notes", "");
  await reopen();
  assert.equal(await val("s-notes"), "", "a cleared note stays cleared");
  assert.equal(await val("s-prize"), "20000");
  ok("prize, bounties, position, field, hours, notes, staking, trip and date survive a refresh");

  // 7. looking at an older result doesn't wipe the running session's form
  await page.evaluate(() => { sessions.unshift({ id: 5, date: "2025-12-01", name: "Old one", venue: "Metro", buyin: 1000, rebuy: 0, total: 1000, prize: 0, bounties: 0, pnl: -1000, field: 50, position: 20, hours: 3, notes: "", result: "bust", bankrollApplied: -1000 }); save("sessions", sessions); editSession(5); });
  assert.equal(await val("s-prize"), "");
  await page.evaluate(() => cancelSessionEdit());
  assert.equal(await val("s-name"), "Overnight Main");
  assert.equal(await val("s-prize"), "20000");
  assert.equal(await val("s-date"), "2026-01-02");
  await page.evaluate(() => switchGroup("play", "sessions"));
  await page.locator(".session-form-actions").getByRole("button", { name: "CLEAR", exact: true }).click();
  await reopen();
  assert.equal(await val("s-prize"), "", "CLEAR really clears");
  ok("cancelling an edit brings the running session back; CLEAR clears it for good");

  // 8. LOG TIMER, then a refresh before the result is saved
  await page.evaluate(() => { endActiveSession(); replaceActiveSessionDraft({ date: todayLocal(), name: "Timed event", buyin: 3000 }); hydrateSessionFormFromDraft(true); switchGroup("home"); });
  await clockAt(5);
  await page.click("#timer-log-btn");
  assert.equal(await val("s-hours"), "5.0");
  await settle();
  await reopen();
  assert.equal(await val("s-hours"), "5.0", "the played hours are still there");
  assert.equal(await page.evaluate(() => _timerElapsed), 0);
  ok("LOG TIMER, then a refresh: the hours are kept");

  // 9. opening the result early doesn't freeze the hours; hours typed by hand are left alone
  await page.evaluate(() => { clearResultDraft(); document.getElementById("s-hours").value = ""; });
  await clockAt(2);
  await page.evaluate(() => jumpToSessionResult());
  assert.equal(await val("s-hours"), "2.0");
  await reopen();
  await clockAt(8);
  await page.evaluate(() => jumpToSessionResult());
  assert.equal(await val("s-hours"), "8.0", "kept up with the clock");
  await page.fill("#s-hours", "7.5");
  await page.evaluate(() => jumpToSessionResult());
  assert.equal(await val("s-hours"), "7.5");
  await page.evaluate(() => { endActiveSession(); });
  ok("hours follow the clock until you type your own");

  // 10. impossible numbers are refused before anything is saved
  await start(100000);
  const attempt = async (values) => {
    await page.evaluate((v) => { clearSessionForm(); Object.keys(v).forEach((id) => { document.getElementById(id).value = v[id]; }); }, values);
    await page.click("#session-submit-btn");
    return page.evaluate(() => { const el = [...document.querySelectorAll("#session-log-form input")].find((e) => e.validationMessage && e.validity.customError); return { n: sessions.length, bankroll: bankroll.amount, field: el && el.id, message: el && el.validationMessage, visible: !!(el && el.offsetParent) }; });
  };
  const refused = async (values, field, message) => {
    const r = await attempt(values);
    assert.deepEqual({ n: r.n, bankroll: r.bankroll, field: r.field, visible: r.visible }, { n: 0, bankroll: 100000, field, visible: true });
    assert.match(r.message, message);
  };
  await refused({ "s-buyin": "-5000" }, "s-buyin", /can't be negative/);
  await refused({ "s-buyin": "1000", "s-field": "10", "s-position": "90" }, "s-position", /higher than the field size of 10/);
  await refused({ "s-buyin": "1000", "s-hours": "-4" }, "s-hours", /can't be negative/);
  await refused({ "s-buyin": "1000", "s-bounty": "-1" }, "s-bounty", /can't be negative/);
  await page.fill("#s-bounty", "500");
  await page.click("#session-submit-btn");
  await page.waitForFunction(() => sessions.length === 1);
  assert.equal(await page.evaluate(() => bankroll.amount), 99500, "fixed and logged");
  await settle(); await closeModals();
  await page.evaluate(() => editSession(sessions[0].id));
  await page.fill("#s-buyin", "-1000");
  await page.click("#session-submit-btn");
  assert.deepEqual(await page.evaluate(() => [sessions[0].buyin, bankroll.amount]), [1000, 99500], "an edit is checked the same way");
  await page.evaluate(() => cancelSessionEdit());
  assert.deepEqual(await page.evaluate(() => { document.getElementById("sat-buyin").value = "-100"; addSatellite(); document.getElementById("t-name").value = "Bad"; document.getElementById("t-buyin").value = "-100"; addTourney(); return [satellites.length, tourneys.filter((t) => t.name === "Bad").length]; }), [0, 0], "satellites and calendar events too");
  ok("negative money, 90th of 10 and negative hours are refused on the field itself, for new and edited results");

  // 11. this device's storage is full (every app on the same address shares it)
  await start(100000);
  await page.evaluate(() => {
    let part = "x".repeat(1 << 20), n = 0;
    while (part) { try { localStorage.setItem("other_app_" + n, part); n++; } catch (e) { part = part.slice(0, part.length >> 1); } }
  });
  const fullWarnings = () => dialogs.filter((d) => /storage is full/.test(d.message)).length;
  const warned = () => page.evaluate(() => { renderReliability(); return /storage is full/.test(document.getElementById("play-reliability-wrap").textContent); });
  await logLoss();
  assert.deepEqual(await both(), { sessions: 1, bankroll: 95000 }, "logged once, and the bankroll moved with it");
  assert.equal(await val("s-buyin"), "", "the form is done, so a second tap can't log it twice");
  assert.deepEqual([(await cloudValue("sessions")).length, (await cloudValue("bankroll")).amount], [1, 95000], "the cloud has both");
  assert.deepEqual([fullWarnings(), await warned()], [1, true], "and the player is told");
  ok("storage full: a result is still logged once, reaches the cloud, and a warning shows");

  await page.evaluate(() => { window.dispatchEvent(new Event("offline")); });
  await page.evaluate(() => switchGroup("play", "sessions"));
  await page.fill("#s-name", "Offline and full");
  await page.fill("#s-buyin", "5000");
  await page.click("#session-submit-btn");
  await page.waitForFunction(() => sessions.length === 2);
  await page.evaluate(() => { window.dispatchEvent(new Event("online")); });
  await settle(); await closeModals();
  assert.deepEqual([(await cloudValue("sessions")).length, (await cloudValue("bankroll")).amount], [2, 90000], "the newest values were sent, not the older ones on the device");
  assert.equal(fullWarnings(), 1, "one pop-up is enough");
  ok("storage full and offline: the newest values are sent on reconnect");

  await reopen();
  assert.deepEqual(await both(), { sessions: 2, bankroll: 90000 });
  assert.equal((await cloudValue("sessions")).length, 2, "reopening removes nothing from the cloud");
  await page.evaluate(() => { Object.keys(localStorage).filter((k) => k.startsWith("other_app_")).forEach((k) => localStorage.removeItem(k)); save("sessions", sessions); });
  await settle();
  assert.equal(await warned(), false);
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("pokerhq_sessions")).length), 2);
  ok("reopened, then space freed: both sessions are there and the warning goes");

  assert.deepEqual(realErrors().filter((e) => !/unavailable/.test(e)), []);
  await close();
  console.log("PASS reliability");
})().catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
