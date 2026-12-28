"use strict";
// Venue wifi that connects and never answers: a device that was signed in opens on its own saved data
// within seconds, keeps working, and syncs once the network answers. Nobody else gets past the gate.
const assert = require("assert").strict;
const { boot, OWNER } = require("./lib.js");

const ok = (m) => console.log("ok  " + m);
const gateUp = (page) => page.evaluate(() => !document.getElementById("login-overlay").classList.contains("hidden"));
const answer = (page, user) => page.evaluate((u) => window.__authCallback(u), user);
const ready = (page) => page.waitForFunction(() => typeof window.__authCallback === "function");
// The stand-in cloud lives in the page, so its contents are carried over a reload by hand.
const cloudDocs = (page) => page.evaluate(() => [...globalThis.__cloud.docs.entries()]);
const restoreCloud = (page, docs) => page.evaluate((d) => { for (const [p, v] of d) globalThis.__cloud.docs.set(p, v); }, docs);
const cloudValue = (page, key) => page.evaluate((k) => { for (const [p, v] of globalThis.__cloud.docs) if (p.endsWith("/" + k)) return JSON.parse(v.value); return null; }, key);
const logResult = async (page, name) => {
  const before = await page.evaluate(() => { switchGroup("play", "sessions"); return sessions.length; });
  await page.fill("#s-name", name);
  await page.fill("#s-buyin", "1000");
  await page.click("#session-submit-btn");
  await page.waitForFunction((n) => sessions.length === n + 1, before);
  await page.waitForTimeout(300);
};

// The sign-in check gets no answer.
async function signInCheck() {
  const { page, realErrors, close } = await boot({ viewport: { width: 390, height: 844 }, signedIn: false });
  await page.waitForTimeout(3200);
  assert.equal(await gateUp(page), true, "a device that never signed in stays at the gate");
  ok("never signed in here: no answer means no entry");

  await answer(page, OWNER);
  await page.waitForTimeout(400);
  await logResult(page, "Before the venue");
  const cloud = await cloudDocs(page);
  await page.reload();
  await ready(page);
  await restoreCloud(page, cloud);
  assert.equal(await gateUp(page), true, "the check gets its chance first");
  await page.waitForFunction(() => document.getElementById("login-overlay").classList.contains("hidden"), null, { timeout: 6000 });
  assert.deepEqual(await page.evaluate(() => sessions.map((s) => s.name)), ["Before the venue"]);
  assert.match(await page.evaluate(() => document.getElementById("home-sync-chip").textContent), /Weak connection/);
  ok("signed in last time: the app opens on its saved data without an answer");

  await logResult(page, "At the venue");
  assert.equal((await cloudValue(page, "sessions")).length, 1, "nothing is sent before the sign-in is confirmed");
  assert.ok(await page.evaluate(() => _pendingSaves.keys().includes("sessions") && _pendingSaves.keys().includes("bankroll")));
  await answer(page, OWNER);
  await page.waitForTimeout(600);
  assert.equal((await cloudValue(page, "sessions")).length, 2, "both reach the cloud once it answers");
  assert.deepEqual(await page.evaluate(() => _pendingSaves.keys()), []);
  assert.equal(await gateUp(page), false);
  ok("a result logged meanwhile is kept and synced when the answer comes");

  await page.reload();
  await ready(page);
  await page.waitForFunction(() => document.getElementById("login-overlay").classList.contains("hidden"), null, { timeout: 6000 });
  await answer(page, null);
  assert.equal(await gateUp(page), true, "the answer was: signed out");
  assert.equal(await page.isVisible("#login-google-btn"), true);
  await page.reload();
  await ready(page);
  await page.waitForTimeout(3200);
  assert.equal(await gateUp(page), true, "and it stays that way next time");
  ok("signed out: the gate comes back and stays");
  assert.deepEqual(realErrors(), []);
  await close();
}

// Everything stalls: the site itself, the Firebase files, fonts and jsPDF. Uses the real service worker.
async function wholeNetwork() {
  const { page, net, realErrors, close } = await boot({ viewport: { width: 390, height: 844 }, signedIn: false, serviceWorkers: "allow" });
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  await page.reload();
  await ready(page);
  await answer(page, OWNER);
  await page.waitForTimeout(400);
  await logResult(page, "Saved earlier");
  await page.waitForTimeout(700);
  const cloud = await cloudDocs(page);

  net.stalled = true;
  const started = Date.now();
  await page.reload({ waitUntil: "commit", timeout: 15000 });
  await page.waitForFunction(() => typeof refreshDashboard === "function" && document.getElementById("login-overlay").classList.contains("hidden"), null, { timeout: 15000 });
  const secs = (Date.now() - started) / 1000;
  assert.ok(secs < 12, "usable in " + secs + "s");
  assert.deepEqual(await page.evaluate(() => sessions.map((s) => s.name)), ["Saved earlier"]);
  await ready(page);
  assert.notEqual(await page.evaluate(() => document.readyState), "loading", "no outside file holds the page up");
  await logResult(page, "On stalled wifi");
  ok("nothing answers at all: open, with saved data, and logging, in " + secs.toFixed(1) + "s");

  net.stalled = false;
  await page.reload();
  await ready(page);
  await restoreCloud(page, cloud);
  await answer(page, OWNER);
  await page.waitForTimeout(600);
  assert.equal((await cloudValue(page, "sessions")).length, 2);
  ok("wifi back: the next open syncs what was logged");
  assert.deepEqual(realErrors(), []);
  await close();
}

Promise.all([signInCheck(), wholeNetwork()]).then(() => { console.log("PASS weak-wifi"); })
  .catch((e) => { console.error("FAIL:", e && e.stack || e); process.exit(1); });
