"use strict";
const assert = require("node:assert/strict");
const { boot, freezeMotion, suite } = require("./lib.js");

suite("session switching", async ({ ok, out }) => {
  const { page, dialogs, realErrors, close } = await boot({ viewport: { width: 390, height: 844 } });
  try {
    page.setDefaultTimeout(6000);
    await freezeMotion(page);
    const click = sel => page.click(sel);
    const startNext = async () => { await click("#mob-plan"); await click(".planned-start"); };
    const skip = () => page.locator("#modal-readiness").getByRole("button", { name: "SKIP", exact: true }).click();
    const state = () => page.evaluate(() => ({
      draft: _activeSessionDraft, timer: _timerStart, balance: bankroll.amount,
      results: sessions.map(s => [s.id, s.name, s.pnl]), hands: hands.map(h => [h.id, h.sessionId, h.pendingSessionKey])
    }));
    await page.evaluate(() => {
      bankroll.amount = 50000;
      save("bankroll", bankroll);
      sessions.push({ id: 111, date: "2026-10-09", name: "Former event", buyin: 1000, total: 1000, rebuy: 0,
        prize: 11000, bounties: 0, result: "final", pnl: 10000, bankrollApplied: 10000, position: 1, field: 20, hours: 6 });
      save("sessions", sessions);
      tourneys.push({ id: 1212, name: "Flight B", venue: "Okada Manila", date: todayLocal(), buyin: 2000, planning: true });
      save("tourneys", tourneys);
      renderPlannedEvents();
      editSession(111);
    });
    await page.fill("#s-notes", "Keep my unsaved edit");
    await startNext();
    assert.match(dialogs.at(-1).message, /save or cancel/i);
    assert.equal(await page.inputValue("#s-notes"), "Keep my unsaved edit");
    assert.equal((await state()).draft, null);
    assert.equal(await page.evaluate(() => _editingSessionId), 111);
    await click("#session-edit-banner button");
    await startNext();
    await skip();
    assert.equal(await page.evaluate(() => _editingSessionId), null);
    await click("#session-submit-btn");
    await page.waitForSelector("#modal-session-detail.open");
    const logged = await state();
    assert.equal(logged.balance, 48000);
    assert.equal(logged.results.length, 2);
    assert.deepEqual(logged.results[1], [111, "Former event", 10000]);
    assert.deepEqual(logged.results[0].slice(1), ["Flight B", -2000]);
    assert.deepEqual(await page.evaluate(() => JSON.parse([...__cloud.docs].find(([key]) => key.endsWith("/sessions"))[1].value)
      .map(s => [s.id, s.name, s.pnl])), logged.results);
    ok("Start Next protects an edit, then logs a separate loss without reversing the earlier profit");

    await page.keyboard.press("Escape");
    await page.evaluate(() => {
      tourneys[0].planning = false;
      tourneys.push({ id: 1213, name: "Evening turbo", date: todayLocal(), buyin: 900, planning: true });
      save("tourneys", tourneys);
      renderPlannedEvents();
      replaceActiveSessionDraft({ name: "Ongoing A", date: todayLocal(), buyin: 500, readiness: { status: "ready" } });
      hydrateSessionFormFromDraft(true);
      switchGroup("play", "sessions");
      startTimer();
      setLiveClockField("bigBlind", 1000);
      setLiveClockField("chips", 50000);
      nextLiveLevel();
      setLiveClockField("bigBlind", 2000);
      setLiveClockField("chips", 40000);
      addLiveMarker("bigpot");
    });
    await page.fill("#s-prize", "7500");
    await click("#session-details summary");
    await page.fill("#s-notes", "Keep these notes");
    const before = await state();
    assert.deepEqual(before.draft.stackLog.map(e => [e.level, e.chips]), [[1, 50000], [2, 40000]]);
    await startNext();
    await page.waitForSelector("#modal-session-switch.open");
    await page.screenshot({ path: out("session-switch.png") });
    await page.keyboard.press("Escape");
    assert.deepEqual(await state(), before);
    await click(".planned-start");
    await click("#session-switch-resume");
    assert.deepEqual(await state(), before);
    assert.equal(await page.inputValue("#s-notes"), "Keep these notes");
    await startNext();
    await click("#session-switch-review");
    await page.fill("#s-prize", "-5");
    await click("#session-save-next");
    assert.equal((await state()).draft.key, before.draft.key);
    assert.equal((await state()).balance, 48000);
    await page.fill("#s-prize", "7500");
    await click("#session-save-next");
    await skip();
    const after = await state();
    assert.equal(after.draft.name, "Evening turbo");
    assert.equal(after.balance, 55000);
    assert.equal(after.results.length, 3);
    assert.equal(after.hands[0][1], after.results[0][0]);
    assert.deepEqual(await page.evaluate(() => [sessions[0].notes, sessions[0].stackLog.length]), ["Keep these notes", 2]);
    assert.equal(await page.isVisible("#session-save-next"), false);
    ok("dismiss and resume preserve the draft, and only a valid result starts the next event");

    await startNext();
    assert.deepEqual(await state(), after, "opening the same tournament keeps its timer and draft");
    await page.evaluate(() => {
      addLiveMarker("tilt");
      tourneys.find(t => t.id === 1213).planning = false;
      tourneys.push({ id: 1214, name: "Night event", date: todayLocal(), buyin: 800, planning: true });
      renderPlannedEvents();
    });
    await startNext();
    await click("#session-switch-discard");
    assert.equal(dialogs.at(-1).type, "confirm");
    await skip();
    const discarded = await state();
    assert.equal(discarded.draft.name, "Night event");
    assert.equal(discarded.balance, after.balance);
    assert.deepEqual(discarded.results, after.results);
    assert.equal(discarded.hands.length, 2);
    assert.ok(!discarded.hands[0][2], "the discarded draft no longer owns the hand");
    assert.deepEqual(discarded.hands[1], after.hands[0]);
    assert.deepEqual(realErrors(), []);
    ok("explicit discard keeps unlinked hands and changes neither prior results nor bankroll");
  } finally {
    await close();
  }
});
