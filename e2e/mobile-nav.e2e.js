"use strict";
const assert = require("node:assert/strict");
const { boot, freezeMotion, suite } = require("./lib.js");

suite("mobile navigation", async ({ ok, out }) => {
  const { page, close, realErrors } = await boot({ viewport: { width: 320, height: 640 } });
  page.setDefaultTimeout(6000);
  const click = selector => page.click(selector);
  const size = width => page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
  const checkControls = async selector => {
    const problems = await page.$$eval(selector, els => els.filter(el => {
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return r.width < 44 || r.height < 44 || r.left < 0 || r.right > innerWidth + 0.5 ||
        r.bottom > innerHeight + 0.5 || r.top < 0 || !el.contains(hit);
    }).map(el => el.id || el.textContent.trim()));
    assert.deepEqual(problems, [], selector + " must fit and be reachable");
  };
  try {
    await freezeMotion(page);
    await checkControls("#signout-btn,#privacy-toggle,#theme-toggle,.mobile-tab");
    await page.evaluate(() => loadDemoMode(true));
    for (const width of [320, 360, 375, 390, 430, 768]) {
      await size(width);
      await click("#mob-home");
      assert.deepEqual(await page.locator(".mobile-tab").evaluateAll(els => els.map(el => el.id)),
        ["mob-home", "mob-plan", "mob-play", "mob-review", "mob-more"]);
      await checkControls("#demo-tour-btn,#demo-clear-btn,#privacy-toggle,#theme-toggle,.mobile-tab");
      assert.ok(await page.evaluate(() => {
        const bar = document.querySelector(".nav-row");
        const badge = document.getElementById("demo-badge").getBoundingClientRect();
        return bar.scrollWidth <= innerWidth && badge.width > 0 && badge.right < document.getElementById("demo-tour-btn").getBoundingClientRect().left;
      }), "demo header at " + width);
      assert.ok(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector(".tg-stat-label")).fontSize) >= 12));
      for (const group of ["plan", "play", "review"]) {
        await click("#mob-" + group);
        await checkControls(".mobile-tab,.mob-subtab-group.active .mob-subtab");
        assert.ok(await page.evaluate(() => {
          const strip = document.getElementById("mobile-subtab-strip");
          return strip.scrollWidth <= innerWidth && strip.getBoundingClientRect().bottom <= document.querySelector(".mobile-nav").getBoundingClientRect().top;
        }));
      }
    }
    ok("signed-in and demo controls, five primary tabs and section buttons are reachable at 320–768px");
    await size(390);
    await click("#mob-more");
    await checkControls(".more-destination,#weekly-report-btn");
    assert.equal(await page.getAttribute("#mob-more", "aria-expanded"), "true");
    await page.goBack();
    await page.waitForSelector("#modal-more", { state: "hidden" });
    assert.equal(await page.getAttribute("#mob-more", "aria-expanded"), "false");
    assert.equal(await page.locator("#page-inbox").isVisible(), true);
    await page.focus("#mob-more");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    assert.equal(await page.evaluate(() => document.activeElement.id), "mob-more");
    await click("#mob-more");
    await click("#mob-improve");
    assert.equal(await page.getAttribute("#mob-more", "aria-current"), "true");
    await page.evaluate(() => window.scrollTo(0, 500));
    await click("#mob-subtabs-improve [data-page=opponents]");
    assert.equal(await page.evaluate(() => scrollY), 0);
    assert.equal(await page.locator("#page-opponents").isVisible(), true);
    await click("#theme-toggle");
    await click("#mob-more");
    await page.screenshot({ path: out("mobile-more-light.png") });
    await size(1024);
    await page.waitForSelector(".nav-right #weekly-report-btn");
    assert.equal(await page.locator("#modal-more").isVisible(), false);
    assert.equal(await page.locator("#gtab-improve.active").isVisible(), true);
    await size(320);
    await click("#mob-more");
    await click("#mob-wallet");
    assert.equal(await page.locator("#mobile-subtab-strip").isVisible(), false);
    await click("#demo-tour-btn");
    assert.equal(await page.locator("#demo-tour").isVisible(), true);
    await click("#demo-clear-btn");
    await checkControls("#signout-btn,#privacy-toggle,#theme-toggle");
    assert.equal(await page.locator("#demo-badge").isVisible(), false);
    assert.deepEqual(realErrors(), []);
    ok("More supports Back, keyboard, resize, page selection and leaving demo");
  } finally {
    await close();
  }
});
