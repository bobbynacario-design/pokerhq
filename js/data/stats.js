"use strict";

// Session breakdowns for the dashboard ("Performance by Venue / Weekday").
// Pure functions, loaded as a classic script (window.PokerHQStats) and
// importable from Node for tests/stats.test.js.
(function (root) {
  var WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  var LOW_SAMPLE = 3;   // fewer sessions than this is noise, not a trend

  function num(v) { return Number(v) || 0; }

  function summarize(label, list) {
    var invested = 0, returned = 0, itm = 0, timedPnl = 0, hours = 0;
    list.forEach(function (s) {
      invested += num(s.total);
      returned += num(s.prize) + num(s.bounties);
      if (num(s.prize) > 0) itm++;
      if (num(s.hours) > 0) { hours += num(s.hours); timedPnl += num(s.pnl); }
    });
    var pnl = returned - invested;
    return {
      label: label,
      count: list.length,
      itmPct: list.length ? Math.round((itm / list.length) * 100) : 0,
      invested: invested,
      returned: returned,
      hours: hours,
      pnl: pnl,
      roi: invested > 0 ? Math.round((pnl / invested) * 1000) / 10 : 0,
      // ₱/hr only from sessions that logged hours — dividing everyone's P&L by
      // only some sessions' hours would overstate it.
      perHour: hours > 0 ? timedPnl / hours : null,
      lowSample: list.length < LOW_SAMPLE
    };
  }

  // Only real records: a stray null in the list must not take the dashboard down.
  function records(list) {
    return (Array.isArray(list) ? list : []).filter(function (s) { return s && typeof s === "object"; });
  }

  function cleanVenue(v) { return String(v == null ? "" : v).trim().replace(/\s+/g, " "); }

  var NO_VENUE = "__none__";

  // Places that turn up under many spellings. The Manila rooms are matched by
  // name ("Okada Manila", "Okada Manila, Parañaque", "PokerStars LIVE Manila at
  // Okada", "Metrocard Club", "Metro Card Club at Metrowalk Pasig" ...). Outside
  // Manila the festivals are mostly hotel / casino ballrooms, so those are grouped
  // by destination ("Sheraton Hanoi", "Hanoi, Vietnam" -> Hanoi). First match wins,
  // so Macau sits above City of Dreams (there is one in Manila and one in Macau).
  var KNOWN_PLACES = [
    { key: "macau", label: "Macau", re: /\bmaca[uo]\b/ },
    { key: "okada", label: "Okada Manila", re: /okada/ },
    { key: "metrocardclub", label: "Metro Card Club", re: /metro\s*card|metrowalk/ },
    { key: "solaire", label: "Solaire", re: /solaire/ },
    { key: "cityofdreams", label: "City of Dreams", re: /city\s+of\s+dreams/ },
    { key: "newport", label: "Newport World Resorts", re: /newport/ },
    { key: "paradisecity", label: "Paradise City", re: /paradise\s*city|paradise\s+incheon/ },
    { key: "hanoi", label: "Hanoi", re: /\bha\s*noi\b/ },
    { key: "hochiminh", label: "Ho Chi Minh City", re: /ho\s+chi\s+minh|\bsaigon\b|\bhcmc\b/ },
    { key: "danang", label: "Da Nang", re: /\bda\s*nang\b/ },
    { key: "cebu", label: "Cebu", re: /\bcebu\b/ },
    { key: "singapore", label: "Singapore", re: /\bsingapore\b|\bsentosa\b|marina\s+bay/ },
    { key: "seoul", label: "Seoul", re: /\bseoul\b/ },
    { key: "jeju", label: "Jeju", re: /\bjeju\b/ },
    { key: "busan", label: "Busan", re: /\bbusan\b/ },
    { key: "tokyo", label: "Tokyo", re: /\btokyo\b/ },
    { key: "osaka", label: "Osaka", re: /\bosaka\b/ },
    { key: "taipei", label: "Taipei", re: /\btaipei\b/ },
    { key: "bangkok", label: "Bangkok", re: /\bbangkok\b/ },
    { key: "pattaya", label: "Pattaya", re: /\bpattaya\b/ },
    { key: "phuket", label: "Phuket", re: /\bphuket\b/ },
    { key: "kualalumpur", label: "Kuala Lumpur", re: /kuala\s+lumpur|\bgenting\b/ },
    { key: "phnompenh", label: "Phnom Penh", re: /phnom\s+penh|\bnagaworld\b/ },
    { key: "siemreap", label: "Siem Reap", re: /siem\s+reap/ },
    { key: "jakarta", label: "Jakarta", re: /\bjakarta\b/ },
    { key: "bali", label: "Bali", re: /\bbali\b/ },
    { key: "kathmandu", label: "Kathmandu", re: /\bkathmandu\b/ },
    { key: "sydney", label: "Sydney", re: /\bsydney\b/ },
    { key: "melbourne", label: "Melbourne", re: /\bmelbourne\b/ },
    { key: "goldcoast", label: "Gold Coast", re: /gold\s+coast/ },
    { key: "brisbane", label: "Brisbane", re: /\bbrisbane\b/ },
    { key: "perth", label: "Perth", re: /\bperth\b/ }
  ];
  // Words that only say where / what kind of building it is. Dropped from the END
  // of an unfamiliar name so "Prime Poker Club" and "Prime Poker Club, Makati" match.
  var TRAILING_FILLER = /^(manila|makati|pasig|paranaque|pasay|taguig|mandaluyong|quezon|city|philippines|ph|casino|resort|resorts|hotel|room)$/;

  // Which place a venue name belongs to: {key, label, known}. Case, spacing,
  // punctuation, accents, and address / city / building suffixes don't matter.
  function placeOf(v) {
    var name = cleanVenue(v);
    if (!name) return { key: NO_VENUE, label: "(no venue)", known: false };
    var plain = name.toLowerCase();
    if (plain.normalize) plain = plain.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    for (var i = 0; i < KNOWN_PLACES.length; i++) {
      if (KNOWN_PLACES[i].re.test(plain)) {
        return { key: KNOWN_PLACES[i].key, label: KNOWN_PLACES[i].label, known: true };
      }
    }
    // Unfamiliar venue: keep the part before an address ("X, Pasig", "X - Hall 2", "X at Y", "X (Y)").
    var head = name.split(/\s+[-\u2013\u2014]\s+|\s+at\s+|\s*[,(|:@]/)[0].trim() || name;
    var words = head.toLowerCase();
    if (words.normalize) words = words.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    words = words.match(/[a-z0-9]+/g) || [];
    while (words.length > 1 && TRAILING_FILLER.test(words[words.length - 1])) words.pop();
    var key = words.join("");
    if (!key) key = plain.replace(/\s+/g, "");
    return { key: key, label: head, known: false };
  }

  // Stable identity for a venue: every spelling of the same place shares it.
  function venueKey(v) { return placeOf(v).key; }

  // Room identity is narrower than a calendar destination: two different rooms
  // in Taipei (or different Solaire branches) must not share opponent notes.
  function venueIdentity(v) {
    var name = cleanVenue(v);
    if (!name) return NO_VENUE;
    var plain = name.toLowerCase();
    if (plain.normalize) plain = plain.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (/\bokada\b/.test(plain)) return 'okada';
    if (/metro\s*card\s*(club)?|\bmetrowalk\b/.test(plain)) return 'metrocardclub';
    if (/\bsolaire\b/.test(plain)) return /\bnorth\b|quezon/.test(plain) ? 'solairenorth' : 'solaire';
    if (/city\s+of\s+dreams/.test(plain)) return /macau|macao|cotai/.test(plain) ? 'cityofdreamsmacau' : 'cityofdreams';
    if (/\bnewport\b|resorts\s+world\s+manila/.test(plain)) return 'newport';
    var head = plain.split(/\s+[-\u2013\u2014]\s+|\s+at\s+|\s*[,(|:@]/)[0].trim() || plain;
    var words = head.match(/[a-z0-9]+/g) || [];
    while (words.length > 1 && TRAILING_FILLER.test(words[words.length - 1])) words.pop();
    var identity = words.join('') || head.replace(/\s+/g, '');
    var destination = placeOf(name);
    return destination.known ? destination.key + ':' + identity : identity;
  }
  function sameVenue(a, b) {
    var key = venueIdentity(a);
    return key !== NO_VENUE && key === venueIdentity(b);
  }

  // The places that appear in a list of events, for a filter dropdown. Known
  // rooms use their standard name; others use their most-used spelling (ties:
  // the shorter one). Busiest first, then A–Z. Events with no venue collect
  // under "(no venue)" (always last).
  function venueChoices(events) {
    var groups = {}, order = [];
    records(events).forEach(function (e) {
      var place = placeOf(e.venue);
      var g = groups[place.key];
      if (!g) { g = groups[place.key] = { known: place.known, label: place.label, spellings: {}, count: 0 }; order.push(place.key); }
      g.count++;
      if (!place.known && place.key !== NO_VENUE) g.spellings[place.label] = (g.spellings[place.label] || 0) + 1;
    });
    var out = order.map(function (key) {
      var g = groups[key], label = g.label, best = 0;
      if (!g.known && key !== NO_VENUE) {
        Object.keys(g.spellings).forEach(function (sp) {
          var n = g.spellings[sp];
          if (n > best || (n === best && sp.length < label.length)) { best = n; label = sp; }
        });
      }
      return { key: key, label: label, count: g.count };
    });
    out.sort(function (a, b) {
      if ((a.key === NO_VENUE) !== (b.key === NO_VENUE)) return a.key === NO_VENUE ? 1 : -1;
      return b.count - a.count || a.label.toLowerCase().localeCompare(b.label.toLowerCase());
    });
    return out;
  }

  // key falsy = everything. Otherwise only events at that place.
  function filterByVenue(events, key) {
    var list = records(events);
    if (!key) return list;
    return list.filter(function (e) { return venueKey(e.venue) === key; });
  }

  // Group by venue, ignoring case/extra spaces, labelled with the spelling used
  // most often. Busiest venues first; anything beyond `limit` rolls into one row.
  function byVenue(sessions, limit) {
    var max = Math.max(2, limit || 12);
    var groups = {}, order = [];
    records(sessions).forEach(function (s) {
      var name = cleanVenue(s.venue);
      var key = venueIdentity(name);
      if (!groups[key]) { groups[key] = { spellings: {}, list: [] }; order.push(key); }
      groups[key].list.push(s);
      if (name) groups[key].spellings[name] = (groups[key].spellings[name] || 0) + 1;
    });
    var entries = order.map(function (key) {
      var g = groups[key];
      var label = "(no venue)", best = 0;
      Object.keys(g.spellings).forEach(function (sp) {
        if (g.spellings[sp] > best) { best = g.spellings[sp]; label = sp; }
      });
      return { list: g.list, row: summarize(label, g.list) };
    });
    entries.sort(function (a, b) { return b.row.count - a.row.count || b.row.pnl - a.row.pnl; });
    if (entries.length <= max) return entries.map(function (e) { return e.row; });
    var keep = entries.slice(0, max - 1);
    var rest = entries.slice(max - 1);
    var restSessions = [];
    rest.forEach(function (e) { restSessions = restSessions.concat(e.list); });
    return keep.map(function (e) { return e.row; })
      .concat([summarize("All other venues (" + rest.length + ")", restSessions)]);
  }

  // "YYYY-MM-DD" → 0 (Mon) … 6 (Sun) using the calendar date as written, never
  // via UTC (which shifts the day in Manila). null for anything unparseable.
  function weekdayIndex(dateStr) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr || ""));
    if (!m) return null;
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    if (isNaN(d.getTime()) || d.getMonth() !== Number(m[2]) - 1) return null;
    return (d.getDay() + 6) % 7;
  }

  // Mon → Sun, only days with at least one session.
  function byWeekday(sessions) {
    var buckets = WEEKDAYS.map(function () { return []; });
    records(sessions).forEach(function (s) {
      var i = weekdayIndex(s.date);
      if (i !== null) buckets[i].push(s);
    });
    var rows = [];
    buckets.forEach(function (list, i) {
      if (list.length) rows.push(summarize(WEEKDAYS[i], list));
    });
    return rows;
  }

  // Group by game format. "Not recorded" (sessions logged before formats existed,
  // or with none chosen) always goes last so real formats lead the table.
  function byStructure(sessions) {
    var groups = {}, order = [];
    records(sessions).forEach(function (s) {
      var name = String(s.structure == null ? "" : s.structure).trim() || "Not recorded";
      if (!groups[name]) { groups[name] = []; order.push(name); }
      groups[name].push(s);
    });
    var rows = order.map(function (name) { return summarize(name, groups[name]); });
    rows.sort(function (a, b) {
      if ((a.label === "Not recorded") !== (b.label === "Not recorded")) return a.label === "Not recorded" ? 1 : -1;
      return b.count - a.count || b.pnl - a.pnl;
    });
    return rows;
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  // "2026-09-27" → "2026-09" (from the date as written; never via UTC), or null.
  function monthKey(dateStr) {
    var m = /^(\d{4})-(\d{2})-\d{2}/.exec(String(dateStr || ""));
    if (!m) return null;
    var mo = Number(m[2]);
    return mo >= 1 && mo <= 12 ? m[1] + "-" + m[2] : null;
  }

  function monthLabel(key) {
    var y = key.slice(0, 4), mo = Number(key.slice(5, 7));
    return MONTHS[mo - 1] + " " + y;
  }

  // Newest month first. `limit` caps the rows (0 / omitted = all months).
  function byMonth(sessions, limit) {
    var groups = {};
    records(sessions).forEach(function (s) {
      var key = monthKey(s.date);
      if (!key) return;
      (groups[key] = groups[key] || []).push(s);
    });
    var rows = Object.keys(groups).sort().reverse().map(function (key) {
      var row = summarize(monthLabel(key), groups[key]);
      row.key = key;
      return row;
    });
    return limit ? rows.slice(0, limit) : rows;
  }

  // ── risk of ruin ──
  // SWING is how far one entry moves a bankroll: the standard deviation of its result, in
  // buy-ins. Most entries lose one buy-in and a rare one wins 30 or more, so it is large: about
  // 3 in a 50-player field, 4 with 100-300 players, 5.5 with 500 or more, for ordinary payouts
  // (13% paid) and a 20% ROI. tests/stats.test.js works the same risks out from the payouts.
  var SWING = { low: 3, standard: 4, high: 5.5 };
  // Below this many entries the big wins that make up most of the swing are usually still
  // missing, so a player's own figure comes out too small to trust.
  var SWING_TRUSTED_SESSIONS = 100;

  function measuredSwing(sessions) {
    var ratios = records(sessions).filter(function (s) { return num(s.total) > 0; })
      .map(function (s) { return num(s.pnl) / num(s.total); });
    var n = ratios.length;
    var mean = ratios.reduce(function (a, b) { return a + b; }, 0) / (n || 1);
    var own = Math.sqrt(ratios.reduce(function (a, r) { return a + (r - mean) * (r - mean); }, 0) / (n || 1));
    var least = n < SWING_TRUSTED_SESSIONS ? SWING.standard : SWING.low;
    return { count: n, own: own, sigma: Math.max(own, least), raised: own < least };
  }

  // Chance of ever losing `buyins` buy-ins at this ROI (0.2 = 20%). Without an edge it is certain.
  function ruinRisk(roi, buyins, sigma) {
    return roi > 0 ? Math.exp(-2 * roi * buyins / (sigma * sigma)) : 1;
  }
  // Buy-ins needed to keep that chance at `risk`; null without an edge, as no number is enough.
  function buyinsForRisk(risk, roi, sigma) {
    return roi > 0 ? Math.max(1, Math.ceil(Math.log(1 / risk) * sigma * sigma / (2 * roi))) : null;
  }

  function csvCell(v) {
    var str = String(v == null ? "" : v);
    return /[",\n\r]/.test(str) ? '"' + str.replace(/"/g, '""') + '"' : str;
  }

  // One line per month, oldest first (spreadsheet-friendly), with a totals row.
  function monthlyCsv(rows) {
    var header = ["Month", "Sessions", "ITM %", "Invested", "Returned", "P&L", "ROI %", "Hours", "P&L per hour"];
    var ordered = (rows || []).slice().sort(function (a, b) { return String(a.key).localeCompare(String(b.key)); });
    var lines = [header.join(",")];
    function line(r, label) {
      return [
        label, r.count, r.itmPct, Math.round(r.invested), Math.round(r.returned), Math.round(r.pnl), r.roi,
        Math.round(r.hours * 10) / 10, r.perHour === null || r.perHour === undefined ? "" : Math.round(r.perHour)
      ].map(csvCell).join(",");
    }
    ordered.forEach(function (r) { lines.push(line(r, r.key || r.label)); });
    if (ordered.length) {
      var all = [];
      // totals recomputed from the rows so the file adds up exactly
      var t = { count: 0, invested: 0, returned: 0, pnl: 0, hours: 0, itmSessions: 0, timedPnl: 0 };
      ordered.forEach(function (r) {
        t.count += r.count; t.invested += r.invested; t.returned += r.returned; t.pnl += r.pnl; t.hours += r.hours;
        t.itmSessions += Math.round(r.itmPct * r.count / 100);
        if (r.perHour !== null && r.perHour !== undefined) t.timedPnl += r.perHour * r.hours;
      });
      lines.push(line({
        count: t.count, itmPct: t.count ? Math.round(t.itmSessions / t.count * 100) : 0,
        invested: t.invested, returned: t.returned, pnl: t.pnl,
        roi: t.invested > 0 ? Math.round(t.pnl / t.invested * 1000) / 10 : 0,
        hours: t.hours, perHour: t.hours > 0 ? t.timedPnl / t.hours : null
      }, "Total"));
    }
    return lines.join("\n") + "\n";
  }

  var api = {
    WEEKDAYS: WEEKDAYS,
    LOW_SAMPLE: LOW_SAMPLE,
    summarize: summarize,
    byVenue: byVenue,
    NO_VENUE: NO_VENUE,
    placeOf: placeOf,
    venueKey: venueKey,
    venueIdentity: venueIdentity,
    sameVenue: sameVenue,
    venueChoices: venueChoices,
    filterByVenue: filterByVenue,
    byWeekday: byWeekday,
    SWING: SWING,
    measuredSwing: measuredSwing,
    ruinRisk: ruinRisk,
    buyinsForRisk: buyinsForRisk,
    byMonth: byMonth,
    byStructure: byStructure,
    monthKey: monthKey,
    monthlyCsv: monthlyCsv,
    weekdayIndex: weekdayIndex
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root && typeof root === "object") root.PokerHQStats = api;
})(typeof window !== "undefined" ? window : undefined);
