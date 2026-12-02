'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.join(__dirname,'..');
const base = 'https://example.github.io/pokerhq/';
const read = file => fs.readFileSync(path.join(root,file),'utf8');

test('HTML and module imports request one version of the local app assets', () => {
  const html = [...read('index.html').matchAll(/(?:src|href)="(\.\/[^"?]+\.(?:js|css))\?v=([^"]+)"/g)];
  assert.ok(html.length>40, 'covers the complete script and style bundle');
  const versions = new Set(html.map(match=>match[2]));
  assert.equal(versions.size,1,'new HTML must not mix old and new asset versions');
  const version = html[0][2];
  for (const file of ['js/app.js','js/data/sync.js']) {
    const imports = [...read(file).matchAll(/from "(\.\/[^"?]+)\?v=([^"]+)"/g)];
    assert.ok(imports.length>0);
    for (const match of imports) assert.equal(match[2],version,file+' uses the HTML release version');
  }
});

test('service-worker installation reloads the release assets rather than a stale HTTP cache', async () => {
  const listeners = {}, stored = [];
  const scope = {
    self:{registration:{scope:base},addEventListener:(type,fn)=>{listeners[type]=fn;}},
    caches:{open:async()=>({addAll:async requests=>{stored.push(...requests);}})},
    URL, Request:class {constructor(url,options){this.url=url;this.cache=options.cache;}}
  };
  vm.runInNewContext(read('sw.js'),scope);
  let installed;
  listeners.install({waitUntil:promise=>{installed=promise;}});
  await installed;
  assert.ok(stored.length>40);
  for (const request of stored) assert.equal(request.cache,'reload');
  for (const match of read('index.html').matchAll(/(?:src|href)="(\.\/[^"?]+\.(?:js|css))\?v=([^"]+)"/g)) {
    const expected = new URL(match[1]+'?v='+match[2],base).href;
    assert.ok(stored.some(request=>request.url===expected),'offline cache includes '+expected);
  }
});
