"use strict";
// The service worker's fetch handler on a network that connects and never answers: saved copies
// step in after a short wait, and pages and scripts from different releases are never mixed.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const BASE = "https://example.github.io/pokerhq/";
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const never = () => new Promise(() => {});

function response(name, opts) {
  const o = Object.assign({ status: 200, body: async () => new ArrayBuffer(0) }, opts);
  return { name, status: o.status, arrayBuffer: o.body, clone() { return response(name, o); } };
}

// saved: {url: name}. net(url) → promise of a response.
function loadSw(saved, net) {
  const entries = Object.entries(saved).map(([u, name]) => [new URL(u, BASE).href, response(name)]);
  const bare = (u) => u.split("?")[0];
  const match = async (req, opts) => {
    const url = typeof req === "string" ? new URL(req, BASE).href : req.url;
    const hit = entries.find(([u]) => u === url || (opts && opts.ignoreSearch && bare(u) === bare(url)));
    return hit && hit[1];
  };
  const listeners = {}, timers = [], asked = [], stored = [];
  let now = 1e6;
  const sandbox = {
    self: { addEventListener: (t, fn) => { listeners[t] = fn; }, location: { origin: "https://example.github.io" }, registration: { scope: BASE } },
    caches: { match, open: async (name) => ({ match, put: async (req) => { stored.push([name, req.url]); } }) },
    fetch: (r) => { const url = typeof r === "string" ? r : r.url; asked.push(url); return net(url); },
    Response: { error: () => ({ name: "error" }) },
    Date: { now: () => now }, URL, Promise,
    setTimeout: (fn, ms) => { const t = { fn, at: now + ms, on: true }; timers.push(t); return t; },
    clearTimeout: (t) => { if (t) t.on = false; },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8"), sandbox);
  const get = (url, mode) => {
    const out = { name: null };
    listeners.fetch({ request: { method: "GET", url: new URL(url, BASE).href, mode: mode || "no-cors" }, respondWith: (p) => Promise.resolve(p).then((r) => { out.name = r && r.name; }) });
    return out;
  };
  const wait = async (ms) => { now += ms; timers.filter((t) => t.on && t.at <= now).forEach((t) => { t.on = false; t.fn(); }); await tick(); };
  return { get, wait, asked, stored };
}
const SAVED = { "./?v=1": "page 1", "./js/a.js?v=1": "a 1", "./js/b.js?v=1": "b 1" };

test("a good connection still wins: the page and its scripts come from the network", async () => {
  const sw = loadSw(SAVED, async () => response("fresh"));
  const page = sw.get("./", "navigate"), script = sw.get("./js/a.js?v=1");
  await tick();
  assert.deepEqual([page.name, script.name], ["fresh", "fresh"]);
});

test("the release saved at install is never written over; only files it lacks are added", async () => {
  const sdk = "https://www.gstatic.com/firebasejs/10.12.0/firebase-app.js";
  const sw = loadSw(Object.assign({ [sdk]: "sdk" }, SAVED), async () => response("fresh"));
  sw.get("./", "navigate"); sw.get("./?demo=1", "navigate"); sw.get("./js/a.js?v=1"); sw.get("./js/new.js?v=1");
  const saved = sw.get(sdk);
  await tick(); await tick();
  assert.equal(saved.name, "sdk");
  assert.deepEqual(sw.stored.map(([, url]) => url), [BASE + "js/new.js?v=1"], "rewriting every file on every open could lose one");
  assert.ok(!sw.asked.includes(sdk), "nor is the saved Firebase SDK fetched again");
  const missing = sw.get(sdk.replace("app", "auth"));
  await tick(); await tick();
  assert.equal(missing.name, "fresh");
  assert.equal(sw.stored[1][0], "pokerhq-cdn", "kept apart from the release, so an update doesn't delete it");
});

test("stalled wifi: the saved page opens after 3 seconds, and its scripts follow at once", async () => {
  const sw = loadSw(SAVED, never);
  const page = sw.get("./", "navigate");
  await sw.wait(2900);
  assert.equal(page.name, null, "the network gets its chance first");
  await sw.wait(200);
  assert.equal(page.name, "page 1");
  const a = sw.get("./js/a.js?v=1"), b = sw.get("./js/b.js?v=1");
  await tick();
  assert.deepEqual([a.name, b.name], ["a 1", "b 1"], "no 3-second wait for each script");
  assert.deepEqual(sw.asked, [BASE], "and none of them can come back from a newer release");
});

test("an answer that starts and never finishes counts as no answer", async () => {
  const sw = loadSw(SAVED, async () => response("half a page", { body: never }));
  const page = sw.get("./", "navigate");
  await sw.wait(3100);
  assert.equal(page.name, "page 1");
});

test("a new release on slow wifi waits for its own scripts instead of running old ones", async () => {
  let deliver;
  const sw = loadSw(SAVED, (url) => /a\.js/.test(url) ? new Promise((r) => { deliver = r; }) : Promise.resolve(response("page 2")));
  const page = sw.get("./", "navigate");
  await tick();
  assert.equal(page.name, "page 2");
  const script = sw.get("./js/a.js?v=2");
  await sw.wait(10000);
  assert.equal(script.name, null, "the saved ?v=1 copy is not used for a ?v=2 page");
  deliver(response("a 2"));
  await tick();
  assert.equal(script.name, "a 2");
});

test("a late page answer does not send the saved page's scripts to the network", async () => {
  let deliver;
  const sw = loadSw(SAVED, (url) => url === BASE ? new Promise((r) => { deliver = r; }) : Promise.resolve(response("new release")));
  const page = sw.get("./", "navigate");
  await sw.wait(3100);
  assert.equal(page.name, "page 1");
  deliver(response("page 2"));
  await tick();
  const script = sw.get("./js/a.js?v=1");
  await tick();
  assert.equal(script.name, "a 1");
});

test("once the network is back, the next page and its scripts are fresh again", async () => {
  let up = false;
  const sw = loadSw(SAVED, () => up ? Promise.resolve(response("fresh")) : never());
  sw.get("./", "navigate");
  await sw.wait(3100);
  up = true;
  const page = sw.get("./", "navigate");
  await tick();
  const script = sw.get("./js/a.js?v=1");
  await tick();
  assert.deepEqual([page.name, script.name], ["fresh", "fresh"]);
});

test("offline: saved copies at once, whatever the query, and an honest error for the rest", async () => {
  const sw = loadSw(SAVED, () => Promise.reject(new TypeError("offline")));
  const page = sw.get("./?demo=1", "navigate"), old = sw.get("./js/a.js"), none = sw.get("./js/none.js?v=1");
  await tick(); await tick();
  assert.deepEqual([page.name, old.name, none.name], ["page 1", "a 1", "error"]);
});
