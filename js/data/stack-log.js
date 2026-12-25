"use strict";

// Stack history: the chip counts typed during a session, each with the time played, blind, level and
// bullet it belongs to. It lives on the session draft (or, for a multi-day tournament, on its playing
// day) and ends up on the finished session, where the Session Journey chart draws it.
// Pure logic, loaded as a classic script (window.PokerHQStackLog) and importable from Node for
// tests/stack-log.test.js. Every function returns a new list and never changes the one it is given.
(function (root) {
  // A quick correction is one update only within the same bullet and blind level.
  var SAME_UPDATE_MS = 60000;
  var MAX_ENTRIES = 200;

  function num(v) { v = Number(v); return isFinite(v) && v > 0 ? v : 0; }
  function copy(log) { return (Array.isArray(log) ? log : []).filter(function (e) { return e && num(e.chips); }).map(function (e) { return Object.assign({}, e); }); }

  // "52,000", "52000", "52k", "1.25m" -> whole chips. Anything unclear (or not whole) -> null.
  function parseChips(text) {
    var m = /^(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*([km])?$/i.exec(String(text == null ? "" : text).trim());
    if (!m) return null;
    var n = Number(m[1].replace(/,/g, "") + (m[2] || "")) * (m[3] ? (m[3].toLowerCase() === "k" ? 1e3 : 1e6) : 1);
    n = Math.round(n * 1000) / 1000;   // 1.1k is 1100, not 1100.0000000000002
    return n > 0 && n === Math.floor(n) && n <= 1e12 ? n : null;
  }

  function bb(entry) {
    var blind = num(entry && entry.bigBlind);
    return blind ? Math.round(num(entry.chips) / blind * 10) / 10 : null;
  }

  // o: {now, elapsedMs, chips, bigBlind, level, bullet, oldBlind}. oldBlind marks a big blind that was set
  // on an earlier level, so entering this level's blind corrects it. elapsedMs is the session clock; when
  // it isn't running (or was reset) the time since the previous entry is used, so entries stay in order.
  function record(log, o) {
    var list = copy(log), chips = Math.round(num(o && o.chips));
    if (!chips) return list;
    var last = list[list.length - 1], bullet = num(o.bullet) || 1;
    var elapsed = typeof o.elapsedMs === "number" && isFinite(o.elapsedMs) && o.elapsedMs >= 0 ? Math.round(o.elapsedMs) : null;
    if (last && (elapsed === null || elapsed < last.elapsedMs)) elapsed = last.elapsedMs + Math.max(0, o.now - last.at);
    var entry = { at: o.now, elapsedMs: elapsed || 0, chips: chips, bigBlind: num(o.bigBlind), level: num(o.level) || 1, bullet: bullet };
    if (entry.bigBlind && o.oldBlind) entry.oldBlind = true;
    if (last && last.bullet === bullet && last.level === entry.level && isRecent(last, o.now)) list.pop();
    list.push(entry);
    return list.slice(-MAX_ENTRIES);
  }

  function isRecent(entry, now) { return now >= entry.at && now - entry.at < SAME_UPDATE_MS; }

  // The big blind for a level was entered: use it for that level's entries that had none (or an older
  // level's), and for one typed within the last minute. Entries from other levels keep theirs.
  function setBlind(log, bigBlind, level, now, bullet) {
    var list = copy(log), blind = num(bigBlind);
    if (blind) list.forEach(function (e, i) {
      if (bullet && e.bullet !== bullet) return;
      if (e.level !== level || (e.bigBlind && !e.oldBlind && !(i === list.length - 1 && isRecent(e, now)))) return;
      e.bigBlind = blind;
      delete e.oldBlind;
    });
    return list;
  }

  // The level number was corrected (not advanced): an entry typed in the last minute belongs to it.
  function setLevel(log, level, now, bullet) {
    var list = copy(log), last = list[list.length - 1];
    if (last && (!bullet || last.bullet === bullet) && num(level) && isRecent(last, now)) last.level = num(level);
    return list;
  }

  function remove(log, at) { return copy(log).filter(function (e) { return e.at !== at; }); }

  // The last entry and how it compares with the one before it on the same bullet (null when there is none).
  function trend(log) {
    var list = copy(log), last = list[list.length - 1], before = list[list.length - 2];
    if (!last || !before || before.bullet !== last.bullet) return null;
    var a = bb(before), b = bb(last), inBb = a !== null && b !== null;
    return { change: Math.round((inBb ? b - a : last.chips - before.chips) * 10) / 10, unit: inBb ? "BB" : "chips", overMs: last.elapsedMs - before.elapsedMs };
  }

  var api = { SAME_UPDATE_MS: SAME_UPDATE_MS, MAX_ENTRIES: MAX_ENTRIES, parseChips: parseChips, bb: bb, record: record, setBlind: setBlind, setLevel: setLevel, remove: remove, trend: trend };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.PokerHQStackLog = api;
})(typeof window !== "undefined" ? window : undefined);
