"use strict";
// The stack through a session, from two sources: the stack history (js/data/stack-log.js) and the stacks
// stamped on hand markers. Points are in big blinds; a history without any blinds is shown in chips.
(function(root) {
  function num(v) { v = parseFloat(v); return isFinite(v) ? v : null; }
  function build(session, hands) {
    var points = [], offsets = {}, stints = {}, played = 0;
    // A stint is one unbroken stack. A re-entry or a new flight starts another; a resumed day carries on.
    function addLog(log, offset, stint) {
      (Array.isArray(log) ? log : []).forEach(function(e) {
        var chips = e ? num(e.chips) : null, blind = e ? num(e.bigBlind) : null;
        if (!(chips > 0)) return;
        points.push({ source: "stack", stack: blind > 0 ? Math.round(chips / blind * 10) / 10 : null, chips: chips, elapsedMs: offset + Math.max(0, num(e.elapsedMs) || 0),
          level: num(e.level) > 0 ? "L" + num(e.level) : "", kind: "stack", title: "Stack update", stint: stint(e) });
      });
    }
    var days = session && session.tournament && session.tournament.segments;
    if (session) addLog(session.stackLog, 0, function(e) { return "entry" + (num(e.bullet) || 1); });
    (Array.isArray(days) ? days : []).forEach(function(day) {
      offsets[day.id] = played;
      stints[day.id] = day.kind === "day" && stints[day.fromSegmentId] || day.id;
      addLog(day.stackLog, played, function(e) {
        var stint = day.kind === "day" ? stints[day.id] : day.id + "/" + (num(e.bullet) || 1);
        stints[day.id] = stint;   // the next day resumes the last bullet's stack
        return stint;
      });
      played += Math.max(0, num(day.hours) || 0) * 3600000;
    });
    (Array.isArray(hands) ? hands : []).forEach(function(hand) {
      var m = hand && hand.marker, stack = m ? num(m.stack) : null, elapsed = m ? num(m.elapsedMs) : null;
      if (!m || stack === null) return;
      if (Object.prototype.hasOwnProperty.call(offsets, hand.tournamentSegmentId)) elapsed = (elapsed === null ? 0 : elapsed) + offsets[hand.tournamentSegmentId];
      points.push({ source: "marker", id: hand.id, stack: stack, elapsedMs: elapsed === null ? 0 : Math.max(0, elapsed), level: String(m.level || ""), kind: String(m.kind || "spot"), title: String(hand.title || "Live marker") });
    });
    var inBb = points.some(function(p) { return p.stack !== null; });
    points = points.filter(function(p) { if (!inBb) p.stack = p.chips; return p.stack !== null; });
    points.sort(function(a, b) { return a.elapsedMs - b.elapsedMs; });
    // A marker belongs to the stack that was being played when it was tapped.
    var first = points.filter(function(p) { return p.stint; })[0], stint = first ? first.stint : "";
    points.forEach(function(p) { if (p.stint) stint = p.stint; else p.stint = stint; });
    var peak = points.reduce(function(v, p) { return Math.max(v, p.stack); }, 0);
    var low = points.length ? points.reduce(function(v, p) { return Math.min(v, p.stack); }, points[0].stack) : 0;
    var biggestDrop = null;
    for (var i = 1; i < points.length; i++) { var delta = points[i].stack - points[i - 1].stack; if (points[i].stint === points[i - 1].stint && (!biggestDrop || delta < biggestDrop.delta)) biggestDrop = { from: points[i - 1], to: points[i], delta: delta }; }
    return { points: points, unit: inBb ? "BB" : "chips", peak: peak, low: low, biggestDrop: biggestDrop && biggestDrop.delta < 0 ? biggestDrop : null };
  }
  var api = { build: build };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.PokerHQJourney = api;
})(typeof window !== "undefined" ? window : undefined);
