"use strict";

// Review Inbox: one list of the things that are waiting for a second look, built from what the app
// already knows. Pure logic, loaded as a classic script (window.PokerHQInbox) and importable from
// Node for tests/inbox.test.js. The page, the Home card and the buttons are js/features/review-inbox.js.
//
// Six sources, each with its own "done" flag or synced dismissal:
//   hand      needs details, or tagged "review later"          hand.resolvedAt
//   session   no debrief yet; labelled overdue after 14 days     session.debriefedAt
//   lesson    a hand's lesson, due for a re-read (3, 10, 30d)    hand.lessonStep, hand.lessonSeenAt
//   opponent  villain notes not touched for 60+ days, at a venue you still play   opponent.reviewedAt
//   leak      a hand tag recurring 3+ times in 90 days            reviewState.dismissedLeaks
//   drill     a saved Daily Drill (synced in drillState)
(function (root) {
  var DAY = 86400000;
  var DEBRIEF_WINDOW_DAYS = 14; // after this, a debrief stays visible and is labelled overdue
  var OPPONENT_STALE_DAYS = 60;
  var LESSON_STEPS = [3, 10, 30];       // days before a lesson is due again: after it is written, then after each "got it"
  var REVIEW_LATER_TAG = "later";       // the id of the "Review later" marker (js/data/markers.js)
  var MAX_TITLE = 90;

  // Order in the list and on the page: most time-sensitive first.
  var KINDS = {
    session: { label: "Sessions to debrief", icon: "📝", priority: 6 },
    hand: { label: "Hands to review", icon: "🃏", priority: 5 },
    leak: { label: "Recurring leaks", icon: "🔁", priority: 4 },
    lesson: { label: "Lessons due", icon: "💡", priority: 3 },
    opponent: { label: "Villain notes to refresh", icon: "👤", priority: 2 },
    drill: { label: "Saved drills", icon: "🎯", priority: 1 }
  };
  var KIND_ORDER = ["session", "hand", "leak", "lesson", "opponent", "drill"];

  function arr(v) { return Array.isArray(v) ? v : []; }
  function isNum(n) { return typeof n === "number" && isFinite(n); }
  // Whole calendar days from `then` to `now` (device time): a session played the day before yesterday is
  // 2 days ago all day, not "yesterday" until the clock passes the hour it was logged.
  function daysBetween(now, then) {
    var a = new Date(now); a.setHours(0, 0, 0, 0);
    var b = new Date(then); b.setHours(0, 0, 0, 0);
    return Math.round((a.getTime() - b.getTime()) / DAY);
  }

  function ageText(days) {
    if (days === null || typeof days === "undefined" || !isFinite(days)) return "";
    if (days <= 0) return "today";
    if (days === 1) return "yesterday";
    return days + " days ago";
  }

  function truncate(text, max) {
    var t = String(text || "").replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max - 1).trimEnd() + "…" : t;
  }

  // "2026-09-29" → noon that day (device time), or null.
  function dateToTime(text) {
    var m = String(text || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
    return isNaN(d.getTime()) ? null : d.getTime();
  }

  // Record ids are Date.now() when the record was made (demo data uses small ids: not a time).
  function idTime(id) { return isNum(id) && id > 1e12 ? id : null; }

  function sessionTime(session) {
    return dateToTime(session && session.date);
  }

  // When a hand happened: its marker, its id, or the day of the session it belongs to.
  function handTime(hand, sessions) {
    if (hand && hand.marker && isNum(hand.marker.at)) return hand.marker.at;
    var byId = idTime(hand && hand.id);
    if (byId !== null) return byId;
    var s = hand && hand.sessionId ? arr(sessions).filter(function (x) { return x && x.id === hand.sessionId; })[0] : null;
    return s ? sessionTime(s) : null;
  }

  function normalizeVenue(name) {
    return String(name || "").toLowerCase().replace(/[^a-z0-9À-ɏ ]+/g, " ").replace(/\s+/g, " ").trim();
  }

  // "Okada Manila" matches "Okada Manila, Parañaque". Short or empty names never match.
  function venueMatches(a, b) {
    var places = root ? root.PokerHQStats : require('./stats.js');
    return places.sameVenue(a, b);
  }

  function makeItem(kind, ref, fields) {
    return {
      key: kind + ":" + ref,
      kind: kind,
      ref: ref,
      title: fields.title,
      detail: fields.detail || "",
      ageDays: isNum(fields.ageDays) ? fields.ageDays : 0,
      at: isNum(fields.at) ? fields.at : null,   // when it was played; only used for sorting
      action: fields.action || "open",
      priority: KINDS[kind].priority
    };
  }

  function isPlay(item) { return item.kind === "session" || item.kind === "hand"; }
  function isRecentPlay(item) { return isPlay(item) && item.at !== null && item.ageDays <= DEBRIEF_WINDOW_DAYS; }
  // Sessions only know their day, so two from the same day go by when they were logged.
  function newestFirst(a, b) {
    if (a.at !== b.at) return a.at === null ? 1 : b.at === null ? -1 : b.at - a.at;
    return (idTime(b.ref) || 0) - (idTime(a.ref) || 0);
  }

  // input: {now, sessions, hands, opponents, savedDrills:[{id,title,detail}], recentVenues:[names]}
  function build(input) {
    var o = input || {};
    var now = isNum(o.now) ? o.now : Date.now();
    var sessions = arr(o.sessions), hands = arr(o.hands), opponents = arr(o.opponents);
    var items = [];

    // 1. sessions with no debrief
    sessions.forEach(function (s) {
      if (!s || s.debriefedAt) return;
      var t = sessionTime(s);
      if (t === null) return;
      var age = daysBetween(now, t);
      if (age < 0) return;
      items.push(makeItem("session", s.id, {
        title: truncate(s.name || "Session", MAX_TITLE),
        detail: (age > DEBRIEF_WINDOW_DAYS ? "Overdue debrief · played " : "No debrief yet · played ") + ageText(age),
        ageDays: age,
        at: t
      }));
    });

    // 2. hands: needs details, or review later
    hands.forEach(function (h) {
      if (!h || h.resolvedAt) return;
      var reasons = [];
      if (h.needsDetails === true) reasons.push("Needs details");
      if (arr(h.tags).indexOf(REVIEW_LATER_TAG) !== -1) reasons.push("Marked review later");
      if (!reasons.length) return;
      var t = handTime(h, sessions);
      var age = t === null ? null : Math.max(0, daysBetween(now, t));
      items.push(makeItem("hand", h.id, {
        title: truncate(h.title || "Hand", MAX_TITLE),
        detail: reasons.join(" · ") + (age !== null ? " · " + ageText(age) : ""),
        ageDays: age,
        at: t,
        action: h.needsDetails === true ? "finish" : "replay"
      }));
    });

    // 3. lessons due for a re-read
    hands.forEach(function (h) {
      if (!h || h.needsDetails === true || (!h.resolvedAt && arr(h.tags).indexOf(REVIEW_LATER_TAG) !== -1)) return;
      var lesson = String(h.lesson || "").trim();
      if (!lesson) return;
      var step = Math.max(0, Math.floor(Number(h.lessonStep) || 0));
      if (step >= LESSON_STEPS.length) return;
      var base = isNum(h.lessonSeenAt) ? h.lessonSeenAt : handTime(h, sessions);
      if (base === null) return;
      var age = daysBetween(now, base);
      if (age < LESSON_STEPS[step]) return;
      items.push(makeItem("lesson", h.id, {
        title: truncate(lesson, MAX_TITLE),
        detail: "From \"" + truncate(h.title || "a hand", 40) + "\" · re-read " + (step + 1) + " of " + LESSON_STEPS.length,
        ageDays: age,
        action: "replay"
      }));
    });

    // 4. recurring hand-tag leaks. Three occurrences in the last 90 days is
    // enough to be useful without turning a single rough session into a trend.
    var ignoredLeaks = o.dismissedLeaks && typeof o.dismissedLeaks === "object" ? o.dismissedLeaks : {};
    var tagCounts = {}, tagAfterDismiss = {};
    hands.forEach(function (h) {
      if (!h || h.needsDetails === true) return;
      var t = handTime(h, sessions);
      if (t === null || daysBetween(now, t) < 0 || daysBetween(now, t) > 90) return;
      arr(h.tags).forEach(function (tag) {
        if (!tag || tag === REVIEW_LATER_TAG) return;
        var k = String(tag).toLowerCase();
        tagCounts[k] = (tagCounts[k] || 0) + 1;
        if (ignoredLeaks["tag:" + k] && t > Number(ignoredLeaks["tag:" + k])) tagAfterDismiss[k] = (tagAfterDismiss[k] || 0) + 1;
      });
    });
    Object.keys(tagCounts).sort().forEach(function (tag) {
      var count = tagCounts[tag];
      var ref = "tag:" + tag;
      if (count < 3 || (ignoredLeaks[ref] && (tagAfterDismiss[tag] || 0) < 3)) return;
      items.push(makeItem("leak", ref, {
        title: truncate(tag.replace(/[-_]+/g, " ") + " keeps recurring", MAX_TITLE),
        detail: count + " tagged hands in the last 90 days · review the pattern, not just the latest hand",
        ageDays: count,
        action: "filter"
      }));
    });

    // 5. stale villain notes, only where you still play
    var venues = arr(o.recentVenues);
    opponents.forEach(function (op) {
      if (!op || !String(op.notes || "").trim() || !op.venue) return;
      if (!venues.some(function (v) { return venueMatches(op.venue, v); })) return;
      var times = [isNum(op.reviewedAt) ? op.reviewedAt : null, isNum(op.updatedAt) ? op.updatedAt : null, dateToTime(op.added), idTime(op.id)].filter(function (t) { return t !== null; });
      if (!times.length) return;
      var age = daysBetween(now, Math.max.apply(null, times));
      if (age < OPPONENT_STALE_DAYS) return;
      items.push(makeItem("opponent", op.id, {
        title: truncate(op.name || "Villain", MAX_TITLE),
        detail: "Notes last touched " + ageText(age) + " · " + truncate(op.venue, 40),
        ageDays: age
      }));
    });

    // 6. saved drills
    arr(o.savedDrills).forEach(function (d) {
      if (!d || !d.id) return;
      items.push(makeItem("drill", d.id, { title: truncate(d.title || "Drill", MAX_TITLE), detail: d.detail || "You saved this to do later", ageDays: 0 }));
    });

    // What you just played comes first, while you still remember it: sessions and hands from the last
    // two weeks lead the list, ahead of the older backlog. Then by kind. Within a kind, sessions and
    // hands are newest first (undated ones last); the rest are longest waiting first. Ties keep the
    // order they were found in (saved drills stay in the order saved).
    items.forEach(function (it, i) { it.seq = i; });
    items.sort(function (a, b) {
      return (isRecentPlay(b) ? 1 : 0) - (isRecentPlay(a) ? 1 : 0) || b.priority - a.priority ||
        (isPlay(a) ? newestFirst(a, b) : b.ageDays - a.ageDays) || a.seq - b.seq;
    });
    items.forEach(function (it) { delete it.seq; delete it.at; });
    var byKind = {};
    KIND_ORDER.forEach(function (k) { byKind[k] = 0; });
    items.forEach(function (it) { byKind[it.kind]++; });
    return { items: items, total: items.length, byKind: byKind };
  }

  // What "mark resolved" writes on the record, per kind.
  function resolveFields(kind, record, now) {
    if (kind === "hand") return { resolvedAt: now };
    if (kind === "session") return { debriefedAt: now };
    if (kind === "opponent") return { reviewedAt: now };
    if (kind === "lesson") return { lessonStep: Math.max(0, Math.floor(Number(record && record.lessonStep) || 0)) + 1, lessonSeenAt: now };
    return null;
  }

  // Applies the fields and returns what they replaced, so the resolve can be undone.
  function resolve(kind, record, now) {
    var fields = resolveFields(kind, record, now);
    if (!fields || !record) return null;
    var prev = {};
    Object.keys(fields).forEach(function (k) {
      prev[k] = Object.prototype.hasOwnProperty.call(record, k) ? record[k] : undefined;
      record[k] = fields[k];
    });
    return prev;
  }

  function undo(record, prev) {
    if (!record || !prev) return;
    Object.keys(prev).forEach(function (k) {
      if (typeof prev[k] === "undefined") delete record[k]; else record[k] = prev[k];
    });
  }

  var api = {
    KINDS: KINDS,
    KIND_ORDER: KIND_ORDER,
    DEBRIEF_WINDOW_DAYS: DEBRIEF_WINDOW_DAYS,
    OPPONENT_STALE_DAYS: OPPONENT_STALE_DAYS,
    LESSON_STEPS: LESSON_STEPS,
    REVIEW_LATER_TAG: REVIEW_LATER_TAG,
    ageText: ageText,
    normalizeVenue: normalizeVenue,
    venueMatches: venueMatches,
    handTime: handTime,
    build: build,
    resolveFields: resolveFields,
    resolve: resolve,
    undo: undo
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.PokerHQInbox = api;
})(typeof window !== "undefined" ? window : undefined);
