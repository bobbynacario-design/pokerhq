"use strict";
// What comes first on Home, Calendar and Strategy, and the browser's Back and Forward:
// sections, scroll position, dialogs, Help headings, a reload, and leaving the demo.
const assert = require("node:assert/strict");
const { boot, freezeMotion, out, OWNER } = require("./lib.js");

const ok = (m) => console.log("ok  " + m);
const tops = (page, selectors) => page.evaluate((list) => list.map((s) => {
  const el = document.querySelector(".page.active " + s);
  return el ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null;
}), selectors);
async function inOrder(page, selectors, what) {
  const at = await tops(page, selectors);
  assert.ok(at.every((y, i) => y !== null && (i === 0 || y > at[i - 1])), what + ": " + selectors.map((s, i) => s + "=" + at[i]).join(" "));
  return at;
}

async function layout(width) {
  const app = await boot({ viewport: { width, height: 844 } });
  const { page } = app;
  try {
    await freezeMotion(page);
    await page.evaluate(() => { loadDemoMode(true); });
    // Home
    if (width < 720) {
      const at = await inOrder(page, [".tg-verdict", ".tg-stats", ".tg-next", ".tg-actions", "#tg-drill", "#inbox-home-wrap", "#dash-bankroll", "#dash-session-tbody", "#home-settings"], "Home");
      assert.ok(at[1] < 300 && at[3] < 600, "bankroll, next event and the start button are on the first screen: " + at.slice(0, 4));
    }
    assert.deepEqual(await page.$$eval(".tg-stat-label", (l) => l.map((x) => x.textContent)), ["Bankroll", "This month", "Recommended", "Stretch", "Shots"]);
    const month = await page.evaluate(() => {
      const key = todayLocal().slice(0, 7);
      window.sessions = [{ id: 1, name: "A", date: key + "-01", pnl: -1500, total: 1500, prize: 0 }, { id: 2, name: "B", date: key + "-01", pnl: 500, total: 500, prize: 1000 }, { id: 3, name: "Last year", date: "2020-01-01", pnl: 99999, total: 1, prize: 100000 }];
      syncGlobalAliases(); renderTodayGlance();
      const el = document.querySelectorAll(".tg-stat-val")[1];
      return { text: el.textContent, down: el.classList.contains("tg-down") };
    });
    assert.deepEqual(month, { text: "−₱1,000", down: true }, "this month adds up only this month's sessions");
    // Calendar
    await page.evaluate(() => switchGroup("plan", "calendar"));
    const cal = await inOrder(page, ["#planned-events-wrap", "#slate-optimizer-card", ".view-toggle", "#cal-month-view", ".cleanup-card", "#reminder-settings-card", "#push-settings-card"], "Calendar");
    assert.ok(cal[3] < 640, "the month starts on the first screen: " + cal[3]);
    assert.equal(await page.locator("#slate-optimizer-card").getAttribute("open"), null);
    // Strategy
    await page.evaluate(() => switchGroup("improve", "strategy"));
    await inOrder(page, ["#practice-drills-wrap", "#strat-topic", "#ai-research-card", "#ai-settings-card", "#strategy-list"], "Strategy");
    assert.equal(await page.locator("#ai-key-input").isVisible(), false, "the key boxes are folded away");
    assert.match(await page.textContent("#ai-settings-card > summary"), /ready$/, "signed in: nothing to set up");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "no sideways scroll");
    assert.deepEqual(app.realErrors(), []);
    ok(width + "px: Home, Calendar and Strategy put the useful parts first");
  } finally { await app.close(); }
}

async function noKeys() {
  const app = await boot({ signedIn: false, viewport: { width: 390, height: 844 } });
  const { page } = app;
  try {
    await page.evaluate(() => { __authCallback(null); loadDemoMode(true); switchGroup("improve", "strategy"); });
    assert.match(await page.textContent("#ai-settings-card > summary"), /no keys set$/);
    await page.click("#ai-research-btn");
    assert.equal(await page.locator("#ai-key-input").isVisible(), true, "research without a key opens the settings it needs");
    assert.match(await page.textContent("#ai-research-status"), /panel below/);
    ok("without a key, the closed panel says so and opens when a key is needed");
  } finally { await app.close(); }
}

async function backAndForward() {
  const app = await boot({ viewport: { width: 390, height: 844 } });
  const { page } = app;
  const where = () => page.evaluate(() => document.querySelector(".page.active").id.replace("page-", "") + "/" + document.querySelector(".mobile-tab.active").id.replace("mob-", ""));
  const go = async (way, expected) => {
    await page.evaluate((w) => history[w](), way);
    await page.waitForFunction((e) => document.querySelector(".page.active").id === "page-" + e.split("/")[0] && document.querySelector(".mobile-tab.active").id === "mob-" + e.split("/")[1], expected, { timeout: 4000 })
      .catch(async () => { throw new Error(way + " should show " + expected + ", not " + await where()); });
    await page.waitForTimeout(60);
  };
  const steps = () => page.evaluate(() => history.length);
  const dialogs = () => page.$$eval(".modal-overlay.open", (m) => m.map((x) => x.id));
  const waitDialogs = (ids) => page.waitForFunction((want) => JSON.stringify([...document.querySelectorAll(".modal-overlay.open")].map((x) => x.id).sort()) === want, JSON.stringify(ids.slice().sort()), { timeout: 4000 });
  try {
    await freezeMotion(page);
    await page.evaluate(() => loadDemoMode(true));

    // 1. sections, with the scroll position each one was left at
    await page.evaluate(() => window.scrollTo(0, 700));
    await page.click("#mob-plan");
    assert.equal(await page.evaluate(() => window.scrollY), 0, "a section you open starts at the top");
    await page.click("#mob-subtabs-plan [data-page=satellite]");
    await page.click("#mob-more");
    await page.click("#mob-wallet");
    assert.equal(await where(), "wallet/more");
    assert.equal(await page.getAttribute("#mob-wallet", "aria-current"), "true");
    await go("back", "satellite/plan");
    await go("back", "calendar/plan");
    assert.equal(await page.evaluate(() => document.querySelector("#mob-subtabs-plan [data-page=calendar]").classList.contains("active")), true);
    await go("back", "dashboard/home");
    assert.equal(await page.evaluate(() => window.scrollY), 700, "Home is where it was left");
    assert.equal(await page.evaluate(() => document.getElementById("mobile-subtab-strip").classList.contains("open")), false);
    await go("forward", "calendar/plan");
    ok("Back and Forward follow sections and sub-tabs and return to the scroll position");

    // 2. tapping the section you are on is not a step
    const before = await steps();
    await page.click("#mob-plan"); await page.click("#mob-plan");
    assert.equal(await steps(), before);
    ok("tapping the current section adds no step");

    // 3. a dialog: Back closes it and stays
    await page.click("#mob-review");
    await page.evaluate(() => window.scrollTo(0, 400));
    await page.evaluate(() => viewSessionDetail(sessions[0].id));
    await go("back", "inbox/review");
    await waitDialogs([]);
    assert.equal(await page.evaluate(() => window.scrollY), 400, "closing a dialog doesn't move the page");
    await go("back", "calendar/plan");
    ok("Back closes an open dialog first, then leaves the section");

    // 4. a dialog closed by its own button leaves no dead Back press
    await page.click("#mob-review");
    for (let i = 0; i < 3; i++) { await page.evaluate(() => viewSessionDetail(sessions[0].id)); await page.evaluate(() => closeModal("modal-session-detail")); }
    await go("back", "calendar/plan");
    ok("after closing dialogs normally, one Back press leaves the section");

    // 5. two dialogs, one over the other
    await page.click("#mob-review");
    await page.evaluate(() => { viewSessionDetail(sessions[0].id); openModal("modal-hand"); });
    assert.equal((await dialogs()).length, 2);
    await page.evaluate(() => history.back()); await waitDialogs(["modal-session-detail"]);
    await page.evaluate(() => history.back()); await waitDialogs([]);
    assert.equal(await where(), "inbox/review");
    ok("Back closes stacked dialogs one at a time");

    // 6. a dialog whose button opens another section
    await page.evaluate(() => { viewSessionDetail(sessions[0].id); switchGroup("play", "hands"); closeModal("modal-session-detail"); });
    assert.equal(await where(), "hands/play");
    await page.evaluate(() => openModal("modal-hand"));
    await page.evaluate(() => history.back()); await waitDialogs([]);
    assert.equal(await where(), "hands/play");
    await go("back", "inbox/review");
    await go("back", "calendar/plan");
    ok("a dialog that opens another section leaves Back working on both sides");

    // 7. headings inside Help
    await page.click("#mob-more");
    await page.click("#mob-help");
    await page.locator('#page-help a[href="#faq"]').first().click();
    assert.ok(await page.evaluate(() => window.scrollY) > 1000, "the link jumps to its heading");
    await page.evaluate(() => history.back());
    await page.waitForFunction(() => window.scrollY < 1000, null, { timeout: 4000 });
    assert.equal(await where(), "help/more", "Back returns to the contents list first");
    assert.equal(await page.getAttribute("#mob-help", "aria-current"), "true");
    await go("back", "calendar/plan");
    ok("Help headings are steps too");

    // 8. leaving the demo keeps the history usable
    await page.click("#mob-more");
    await page.click("#mob-wallet");
    await page.evaluate(() => { clearDemoMode(); });
    assert.equal(await page.evaluate(() => !!(history.state && history.state.pokerhq)), true);
    ok("leaving the demo keeps the current step");

    // 9. reload: the app starts on Home, and Back still reaches the sections before it
    await page.evaluate(() => { switchGroup("home"); switchGroup("plan", "calendar"); switchGroup("wallet"); });
    await page.reload();
    await page.waitForFunction(() => typeof window.__authCallback === "function");
    await page.evaluate((u) => window.__authCallback(u), OWNER);
    await page.waitForTimeout(500);
    await page.evaluate(() => { const o = document.getElementById("onboarding-overlay"); if (o) o.style.display = "none"; });
    assert.equal(await where(), "dashboard/home");
    await go("back", "calendar/plan");
    ok("Back still works after a reload");

    await page.screenshot({ path: out("navigation-phone.png") });
    assert.deepEqual(app.realErrors(), []);
  } finally { await app.close(); }
}

Promise.all([layout(390), layout(1280), noKeys(), backAndForward()]).catch((e) => { console.error("FAIL:", e); process.exit(1); });
