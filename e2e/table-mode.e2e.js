"use strict";
// Table Mode: the full-screen view of a running session, and the stack history it records, from the
// first chip count to the chart on the finished session (single-day and multi-day).
const assert = require("assert").strict;
const { boot, freezeMotion, suite, OWNER } = require("./lib.js");

suite("table mode", async ({ ok, out }) => {
  const { page, realErrors, close } = await boot({ viewport: { width: 390, height: 844 } });
  await freezeMotion(page);
  const text = (id) => page.locator("#tm-" + id).innerText();
  const tap = (name) => page.locator("#modal-table").getByRole("button", { name, exact: true }).click();
  const draft = () => page.evaluate(() => JSON.parse(JSON.stringify(_activeSessionDraft)));
  // Makes everything recorded so far older, as if the player had kept playing.
  const minutesPass = (min) => page.evaluate((ms) => {
    const d = _activeSessionDraft;
    d.stackLog.forEach((e) => { e.at -= ms; });
    if (_timerInterval) { _timerStart -= ms; save("timer", { running: true, startedAt: _timerStart, elapsed: 0 }); }
    saveMultiDayStack(d.stackLog);
    persistActiveSessionDraft();
  }, min * 60000);
  const typeNumber = async (value) => { await page.fill("#tm-edit-value", value); await page.keyboard.press("Enter"); };
  // The element a finger would really hit in the middle of a control.
  const reachable = (sel) => page.evaluate((s) => { const el = document.querySelector(s), r = el.getBoundingClientRect(), hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !!hit && (el === hit || el.contains(hit)); }, sel);

  await page.evaluate(() => { sessions.length = 0; hands.length = 0; window.bankroll.amount = 50000; });
  assert.equal(await page.locator(".tm-open").count(), 0);
  await page.evaluate(() => { replaceActiveSessionDraft({ name: "Metro Sunday Main Event", venue: "Metro Card Club", date: "2026-12-20", buyin: 3000 }); switchGroup("play", "sessions"); hydrateSessionFormFromDraft(true); });
  const boxes = () => page.evaluate(() => ({ w: document.querySelector("#modal-table .modal").scrollWidth, page: innerWidth, h: innerHeight, mark: document.querySelector("#tm-markers").getBoundingClientRect().bottom }));

  // 1. open it from the session card and start the session clock from there
  await page.locator("#play-active-session-wrap .tm-open").click();
  assert.equal((await draft()).date, "2026-12-20", "opening it does not change the session");
  assert.match(await text("played"), /not started/);
  assert.equal(await text("stack"), "Add your stack");
  await page.click("#tm-timer");
  assert.ok(await reachable("#modal-readiness .modal"), "the check-in opens on top");
  await page.getByRole("button", { name: "SKIP", exact: true }).click();
  assert.match(await text("played"), /^Played 0:0\d$/);
  await page.screenshot({ path: out("table-empty.png") });
  ok("opens from the session card; the session clock and its check-in work from inside it");

  // 2. the first stack: shorthand, a clear refusal, then the blind it needs
  await tap("ADD STACK");
  assert.equal(await page.evaluate(() => document.activeElement.id), "tm-edit-value");
  await typeNumber("52.5");
  assert.match(await text("edit-error"), /whole chips/);
  await tap("×1,000");
  assert.equal(await page.inputValue("#tm-edit-value"), "52,500");
  await page.screenshot({ path: out("table-edit.png") });
  await tap("SAVE");
  assert.match(await text("edit-label"), /Big blind for level 1/);
  await typeNumber("1500");
  assert.equal(await text("stack"), "35 BB");
  assert.match(await text("stack-sub"), /^52,500 chips · just now$/);
  let d = await draft();
  assert.deepEqual(d.stackLog.map((e) => [e.chips, e.bigBlind, e.level, e.bullet]), [[52500, 1500, 1, 1]], "the blind typed after the stack belongs to it");
  assert.deepEqual([d.liveStack, d.liveLevel], ["35", "L1 BB 1,500"]);
  ok("a stack typed as 52.5 ×1,000 with its blind reads 35 BB and starts the history");

  // 3. an update from another device while typing: same box, same text, still typing
  await tap("UPDATE STACK");
  await page.keyboard.type("61");
  await page.evaluate(() => { window.__box = document.getElementById("tm-edit-value"); window._backgroundRedraw = true; renderActiveSessionSurface(); refreshDashboard(); window._backgroundRedraw = false; });
  await page.waitForTimeout(1100);   // and a clock tick
  await page.keyboard.type("000");
  assert.equal(await page.inputValue("#tm-edit-value"), "61000");
  assert.ok(await page.evaluate(() => window.__box === document.activeElement));
  await tap("CANCEL");
  assert.equal((await draft()).stackLog.length, 1);
  ok("a cloud update and the clock leave the number being typed alone; CANCEL records nothing");

  // 4. time passes: a new entry, how it changed, and undo from the message above Table Mode
  await minutesPass(45);
  await tap("UPDATE STACK");
  await typeNumber("81,000");
  assert.equal(await text("stack"), "54 BB");
  assert.equal(await text("trend"), "▲ +19 BB over 45 min");
  await tap("START LEVEL");
  assert.ok(await reachable("#undo-toast .toast-btn"), "the undo message is above Table Mode");
  await page.locator("#undo-toast .toast-btn").click();
  assert.equal(await text("stack"), "35 BB");
  assert.deepEqual([(await draft()).liveStack, (await draft()).liveClock.running], ["35", true], "UNDO leaves the level clock running");
  await tap("PAUSE LEVEL");
  await tap("UPDATE STACK");
  await typeNumber("81k");
  assert.equal((await draft()).stackLog.length, 2);
  ok("the change since the last update is shown, and UNDO takes an entry back");

  // 5. the level clock: match the room, next level asks for the blind, and an old blind is flagged
  await page.locator("#modal-table summary", { hasText: "Match the room" }).click();
  await page.fill("#tm-set-level", "7"); await page.press("#tm-set-level", "Tab");
  await page.fill("#tm-set-left", "12"); await page.press("#tm-set-left", "Tab");
  assert.deepEqual([await text("level"), await text("clock")], ["Level 7", "12:00"]);
  assert.equal((await draft()).liveClock.minutes, 30, "minutes left does not change the level length");
  await page.locator("#modal-table summary", { hasText: "Match the room" }).click();
  await tap("RESUME LEVEL");
  await page.evaluate(() => { _activeSessionDraft.liveClock.startedAt -= 13 * 60000; });
  await page.waitForFunction(() => document.getElementById("tm-level-note").textContent === "Level complete");
  await tap("NEXT LEVEL");
  assert.deepEqual([await text("level"), await text("edit-label")], ["Level 8", "Big blind for level 8"]);
  await page.locator("#undo-toast .toast-btn").click();
  assert.deepEqual([await text("level"), await text("level-note"), await page.locator("#tm-editor").isVisible()], ["Level 7", "Level complete", false], "UNDO for a mistaken NEXT LEVEL");
  await tap("NEXT LEVEL");
  await tap("CANCEL");
  assert.equal(await text("blind-note"), "From level 7. Tap to update it.");
  await minutesPass(20);
  await tap("UPDATE STACK");
  await typeNumber("60000");
  assert.equal(await text("stack"), "40 BB");
  await page.locator("#tm-blind").click();
  await typeNumber("2,000");
  assert.equal(await text("stack"), "30 BB");
  assert.equal(await page.locator("#tm-blind-note").isVisible(), false);
  d = await draft();
  assert.deepEqual(d.stackLog.map((e) => [e.chips, e.bigBlind, e.level]), [[52500, 1500, 1], [81000, 1500, 7], [60000, 2000, 8]], "only the current level's entry takes the new blind");
  assert.equal(d.liveLevel, "L8 BB 2,000");
  ok("the clock matches the room; a new level asks for its blind and never rewrites earlier levels");

  // 6. one tap marks a hand with the current stack; big targets, all on the first screen
  await page.locator("#undo-toast .toast-close").click();
  await page.evaluate(() => { document.querySelector("#modal-table .modal").scrollTop = 0; });
  let b = await boxes();
  assert.ok(b.mark <= b.h, "the markers fit on the first screen: " + b.mark + " of " + b.h);
  const small = await page.$$eval("#modal-table button", (els) => els.filter((e) => e.offsetParent).map((e) => [e.textContent.trim(), e.getBoundingClientRect()]).filter(([, r]) => r.height < 44 || r.width < 44).map(([t]) => t));
  assert.deepEqual(small, []);
  await page.screenshot({ path: out("table-live.png") });
  await page.locator('#tm-markers [data-kind="bigpot"]').click();
  const marked = await page.evaluate(() => hands.map((h) => [h.title, h.marker.stack, h.marker.level, h.pendingSessionKey === _activeSessionDraft.key]));
  assert.deepEqual(marked, [["Big pot", "30bb", "L8 BB 2,000", true]]);
  assert.match(await text("marked"), /^1 hand marked/);
  ok("hands are marked with the stack and level; every button is at least 44px");

  // 7. the history: chart, list, and removing a wrong entry
  await minutesPass(5);
  await tap("UPDATE STACK");
  await typeNumber("600000");
  await minutesPass(2);
  await page.locator("#tm-list-title").click();
  assert.equal(await page.locator("#tm-list li").count(), 4);
  await page.locator("#tm-list li").first().getByRole("button").click();
  assert.deepEqual((await draft()).stackLog.map((e) => e.chips), [52500, 81000, 60000]);
  assert.equal(await page.locator("#tm-chart .sc-stack").count(), 3);
  assert.equal(await page.locator("#tm-chart .sc-hand").count(), 1);
  assert.equal(await text("stack"), "30 BB", "the current stack follows the history");
  await page.locator("#tm-history").scrollIntoViewIfNeeded();
  await page.screenshot({ path: out("table-history.png") });
  ok("the chart shows updates and marked hands, and a wrong entry can be removed");

  // 8. Back closes what is on top first; Table Mode is one step
  await tap("CAPTURE HAND");
  assert.ok(await reachable("#modal-hand .modal"));
  await page.goBack();
  await page.waitForFunction(() => !document.getElementById("modal-hand").classList.contains("open"));
  assert.equal(await page.evaluate(() => tableModeIsOpen()), true);
  await page.goBack();
  await page.waitForFunction(() => !tableModeIsOpen());
  assert.equal(await page.evaluate(() => _tmTicker), null);
  assert.equal(await page.locator("#page-sessions.active").count(), 1);
  ok("Back closes the hand form, then Table Mode, and stays on Play");

  // 9. A refresh keeps the history. The fake cloud lives in the page, so
  // carry its records across reload to avoid simulating a remote deletion.
  const cloud = await page.evaluate(() => [...__cloud.docs]);
  await page.reload();
  await page.waitForFunction(() => typeof window.__authCallback === "function");
  await page.evaluate(({ cloud, user }) => {
    for (const [key, value] of cloud) __cloud.docs.set(key, value);
    __authCallback(user);
  }, { cloud, user: OWNER });
  await page.waitForTimeout(400);
  await page.evaluate(() => { const o = document.getElementById("onboarding-overlay"); if (o) o.style.display = "none"; switchGroup("play", "sessions"); });
  await page.locator("#play-active-session-wrap .tm-open").click();
  assert.equal(await text("stack"), "30 BB");
  assert.equal((await draft()).stackLog.length, 3);
  ok("the history and clock survive a refresh");

  // 10. a re-entry: retain the blind and history but never stamp old chips onto a new hand.
  await page.evaluate(() => { updateBulletCount(1); if (_activeSessionDraft.bullets === 1) updateBulletCount(1, true); });   // confirms the budget review if it asks
  assert.match(await text("trend"), /New bullet/);
  assert.equal(await text("stack"), "Add your stack");
  assert.equal((await draft()).liveStack, "");
  await page.locator('#tm-markers [data-kind="icm"]').click();
  assert.deepEqual(await page.evaluate(() => [hands[0].marker.stack || "", hands[0].marker.level]), ["", "L8 BB 2,000"]);
  await page.evaluate(() => { setLiveClockField("bigBlind", 2000); });
  assert.equal((await draft()).liveStack, "", "blind updates cannot bring back a previous bullet's stack");
  await minutesPass(10);
  await tap("ADD STACK");
  await typeNumber("40000");
  assert.equal((await draft()).liveStack, "20");
  await page.locator('#tm-markers [data-kind="tilt"]').click();
  assert.equal(await page.evaluate(() => hands[0].marker.stack), "20bb");
  await page.locator("#undo-toast .toast-btn").click();
  assert.equal(await text("trend"), "");
  assert.equal(await page.locator("#tm-chart polyline").count(), 2);
  assert.match(await page.locator("#tm-chart .sc-notes").innerText(), /gap in the line/);
  ok("a re-entry starts a new line instead of a jump");

  // 11. log the result: the history is saved with the session and drawn in the review
  await tap("LOG RESULT");
  assert.equal(await page.evaluate(() => tableModeIsOpen()), false);
  await page.fill("#s-hours", "2.5");
  await page.getByRole("button", { name: "LOG SESSION", exact: true }).click();
  await page.waitForSelector("#modal-session-detail.open .stack-chart");
  assert.deepEqual(await page.evaluate(() => sessions[0].stackLog.map((e) => e.chips)), [52500, 81000, 60000, 40000]);
  assert.equal(await page.evaluate(() => _activeSessionDraft), null);
  const card = page.locator("#sd-body .review-card", { hasText: "Session Journey" });
  assert.match(await card.innerText(), /5 stack checkpoints · peak 54 BB · low 20 BB · biggest drop 24 BB/);
  const svg = await card.locator("svg").boundingBox();
  await page.mouse.move(svg.x + svg.width * 0.12, svg.y + svg.height / 2);
  assert.match(await card.locator(".sc-read").innerText(), /52,500 chips · 35 BB · L1$/);
  await card.locator("summary").click();
  assert.equal(await card.locator("li").count(), 5);
  await card.scrollIntoViewIfNeeded();
  await page.screenshot({ path: out("table-review.png") });
  await page.evaluate(() => closeModal("modal-session-detail"));
  ok("the finished session keeps the history; pointing at the chart reads a checkpoint");

  // 12. several days: each day keeps its history, a resumed day starts from the bag, the result has all
  await page.evaluate(() => { replaceActiveSessionDraft({ name: "Festival Main", venue: "Okada Manila", date: todayLocal(), buyin: 5000, readiness: { status: "ready" } }); hydrateSessionFormFromDraft(true); switchGroup("play", "sessions"); openTableMode(); });
  await page.click("#tm-timer");
  await tap("ADD STACK"); await typeNumber("30000"); await typeNumber("300");
  await tap("NEXT LEVEL"); await typeNumber("400");
  await page.evaluate(() => { closeTableMode(); openMultiDayTournament(); });
  await page.locator("#md-submit").click();
  assert.deepEqual(await page.evaluate(() => tournamentRuns[0].segments[0].stackLog.map((e) => e.chips)), [30000], "tracking a running session keeps its history");
  assert.equal((await draft()).liveClock.bigBlind, 400, "and its current blind");
  await page.evaluate(() => openTableMode());
  await minutesPass(60);
  await tap("UPDATE STACK"); await typeNumber("96000");
  assert.deepEqual(await page.evaluate(() => tournamentRuns[0].segments[0].stackLog.map((e) => e.chips)), [30000, 96000], "and saves it with the day");
  await tap("SAVE DAY");
  assert.equal(await page.inputValue("#md-chips"), "96000");
  await page.selectOption("#md-outcome", "bagged");
  await page.locator("#md-submit").click();
  await page.evaluate(() => openMultiDayNext(tournamentRuns[0].id, "day"));
  await page.locator("#md-submit").click();
  if (await page.locator("#modal-readiness.open").count()) await page.getByRole("button", { name: "SKIP", exact: true }).click();
  assert.deepEqual((await draft()).stackLog.map((e) => [e.chips, e.bigBlind, e.elapsedMs]), [[96000, 400, 0]]);
  assert.equal((await draft()).liveStack, "240", "a hand marked before the first update has the bagged stack");
  await page.evaluate(() => openTableMode());
  assert.equal(await text("stack"), "240 BB");
  await minutesPass(30);
  await tap("UPDATE STACK"); await typeNumber("60000");
  // the same day opened on another device carries on from the last update
  await page.evaluate(() => { closeTableMode(); _activeSessionDraft = null; continueMultiDayTournament(tournamentRuns[0].id); });
  d = await draft();
  assert.deepEqual([d.stackLog.map((e) => e.chips), d.liveClock.chips, d.liveClock.bigBlind], [[96000, 60000], 60000, 400]);
  if (await page.locator("#modal-readiness.open").count()) await page.getByRole("button", { name: "SKIP", exact: true }).click();
  await page.evaluate(() => jumpToSessionResult());
  await page.getByRole("button", { name: "LOG SESSION", exact: true }).click();
  await page.waitForSelector("#modal-session-detail.open .stack-chart");
  const last = await page.evaluate(() => ({ own: sessions[0].stackLog, days: sessions[0].tournament.segments.map((s) => s.stackLog.map((e) => e.chips)) }));
  assert.deepEqual(last, { own: undefined, days: [[30000, 96000], [96000, 60000]] });
  assert.equal(await page.locator("#sd-body .stack-chart polyline").count(), 1, "Day 2 carries on Day 1's line");
  await page.evaluate(() => closeModal("modal-session-detail"));
  ok("a multi-day tournament keeps every day's history and draws it as one journey");

  // 13. it fits: small phone, phone on its side, desktop
  await page.evaluate(() => { replaceActiveSessionDraft({ name: "A tournament with quite a long name for a small screen", date: todayLocal(), readiness: { status: "ready" } }); switchGroup("play", "sessions"); openTableMode(); setLiveClockField("bigBlind", 100000); setLiveClockField("chips", 12350000); persistActiveSessionDraft(); });
  for (const [width, height] of [[320, 568], [844, 390], [1280, 900]]) {
    await page.setViewportSize({ width, height });
    b = await boxes();
    assert.ok(b.w <= b.page, width + "px wide: " + b.w);
    const cut = await page.$$eval("#modal-table .tm-big, #modal-table .tm-btn", (els) => els.filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    assert.deepEqual(cut, [], "nothing is cut off at " + width);
    for (const [chips, blind, shown] of [[1234567, 1000, "1,235 BB"], [999999, 0, "999,999"], [12350000, 0, "12.35M"], [12350000, 100000, "124 BB"]]) {
      await page.evaluate(([c, b]) => { Object.assign(_activeSessionDraft.liveClock, { chips: c, bigBlind: b }); refreshTableMode(); }, [chips, blind]);
      assert.equal(await text("stack"), shown);
      assert.ok(await page.evaluate(() => { const e = document.getElementById("tm-stack"); return e.scrollWidth <= e.clientWidth; }), shown + " fits at " + width);
    }
    await page.screenshot({ path: out("table-" + width + ".png") });
  }
  ok("fits a 320px phone, a phone on its side and a desktop");
  assert.deepEqual(realErrors(), []);
  await close();
});
