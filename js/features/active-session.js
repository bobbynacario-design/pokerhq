var _activeSessionDraft = null;
var _timerInterval = null;
var _timerStart = null;
var _timerElapsed = 0; // ms
var _readinessState = null;
var _readinessBypass = false;
var ACTIVE_SESSION_DRAFT_STORAGE_KEY = 'active_session_draft';
var LEGACY_ACTIVE_SESSION_DRAFT_STORAGE_KEY = 'pokerhq_active_session_draft';

function readScopedUiJson(baseKey, legacyKey, fallback) {
  try {
    var cfg = window.PokerHQConfig || {};
    var keys = cfg.resolveUiReadKeys ? cfg.resolveUiReadKeys(baseKey, legacyKey) : [legacyKey];
    for (var i = 0; i < keys.length; i++) {
      var raw = localStorage.getItem(keys[i]);
      if (!raw) continue;
      return JSON.parse(raw);
    }
  } catch (e) {}
  return fallback;
}

function saveScopedUiJson(baseKey, value) {
  if (window._demoMode) return;
  try {
    var cfg = window.PokerHQConfig || {};
    var key = cfg.resolveUiStorageKey ? cfg.resolveUiStorageKey(baseKey) : LEGACY_ACTIVE_SESSION_DRAFT_STORAGE_KEY;
    if (value === null || typeof value === 'undefined') { localStorage.removeItem(key); _localStore.forget(key); }
    else _localStore.put(key, value);
  } catch (e) {}
}

// Result and detail fields of the session form. The draft keeps them exactly as typed
// (in draft.resultForm), so a reload before LOG SESSION loses nothing.
var SESSION_RESULT_FIELDS = ['s-prize','s-bounty','s-position','s-field','s-final-table','s-hours','s-notes',
  's-player-share','s-markup','s-backer-count','s-backers','s-trip','s-satseat'];

function readResultField(el) { return el.type === 'checkbox' ? (el.checked ? 'yes' : '') : el.value; }
function writeResultField(el, value) { if (el.type === 'checkbox') el.checked = value === 'yes'; else el.value = value; }

function collectResultDraft() {
  var form = {};
  SESSION_RESULT_FIELDS.forEach(function(id) {
    var el = document.getElementById(id);
    if (!el || (id === 's-hours' && _activeSessionDraft.tournamentRunId)) return;   // linked days own their hours
    var value = readResultField(el);
    if (value) form[id] = value;
  });
  if (Object.keys(form).length) _activeSessionDraft.resultForm = form;
  else delete _activeSessionDraft.resultForm;
}

// Runs on every keystroke, so it stores the draft without redrawing the session card.
function saveResultDraft() {
  if (window._editingSessionId || !_activeSessionDraft) return;
  collectResultDraft();
  saveScopedUiJson(ACTIVE_SESSION_DRAFT_STORAGE_KEY, _activeSessionDraft);
}

function clearResultDraft() {
  if (!_activeSessionDraft) return;
  delete _activeSessionDraft.resultForm;
  delete _activeSessionDraft.hoursAuto;
  saveScopedUiJson(ACTIVE_SESSION_DRAFT_STORAGE_KEY, _activeSessionDraft);
}

function hydrateResultDraft(force) {
  var form = _activeSessionDraft.resultForm;
  if (!form) return;
  if (form['s-trip'] && typeof populateTripSelects === 'function') populateTripSelects();
  SESSION_RESULT_FIELDS.forEach(function(id) {
    var el = document.getElementById(id), value = form[id] || '';
    if (!el || (!force && readResultField(el))) return;
    writeResultField(el, value);
    var panel = value && el.closest('details.session-options');
    if (panel) panel.open = true;   // restored entries should be visible, not hidden in a closed panel
  });
  if (window.renderStakingInputSummary) renderStakingInputSummary();
}

function initActiveSessionFeature() {
  _activeSessionDraft = readScopedUiJson(ACTIVE_SESSION_DRAFT_STORAGE_KEY, LEGACY_ACTIVE_SESSION_DRAFT_STORAGE_KEY, null);
  // Older drafts could carry the previous bullet's chips into a re-entry.
  var d = _activeSessionDraft, log = d && d.stackLog;
  if (log && log.length && d.liveClock && d.liveClock.chips && log[log.length-1].bullet !== (d.bullets || 1)) restoreBulletStack(d, log);
}

// How close each synced list is to Firestore's 1 MiB document limit. Measuring
// means serialising every list, so it is cached for 30s (the card re-renders on
// nearly every save and sync event).
var _cloudSizeCache = { at: 0, warnings: [] };
function getCloudSizeWarnings(force) {
  var now = Date.now();
  if (!force && now - _cloudSizeCache.at < 30000) return _cloudSizeCache.warnings;
  var warnings = [];
  if (typeof cloudSizeWarnings === 'function' && !window._demoMode) {
    warnings = cloudSizeWarnings({
      sessions: window.sessions, hands: window.hands, tourneys: window.tourneys,
      strategies: window.strategies, news: window.newsItems, spotlights: window.spotlights,
      walletLedger: window.walletLedger, satellites: window.satellites, opponents: window.opponents,
      trips: window.trips, tripExpenses: window.tripExpenses
    });
  }
  _cloudSizeCache = { at: now, warnings: warnings };
  return warnings;
}

var CLOUD_LIST_LABELS = { sessions: 'Sessions', hands: 'Hands', tourneys: 'Calendar events', strategies: 'Strategy notes', news: 'News', spotlights: 'Spotlights', walletLedger: 'Treasury ledger', satellites: 'Satellites', opponents: 'Opponents', trips: 'Trips', tripExpenses: 'Trip costs' };

function cloudSizeWarningHtml() {
  var meta = window._syncMeta || {};
  // Large lists are automatically sharded by sync.js. Only show a warning if
  // Firestore actually refuses a write despite that fallback.
  if (!meta.tooLarge) return '';
  var key = meta.tooLarge;
  var label = CLOUD_LIST_LABELS[key] || key;
  var text = '⚠ ' + label + ' could not be split for cloud sync, so the newest change is safe on this device but has not reached the cloud. Download a JSON backup, then retry or trim old items.';
  return '<div class="reliability-warn critical">' + esc(text) + '</div>';
}

function storageFullWarningHtml() {
  if (!_localStore.isFull()) return '';
  return '<div class="reliability-warn critical">' + esc('⚠ This device\'s storage is full, so the newest changes are not stored on it. Keep PokerHQ open until it says Synced, then download a JSON backup. The space is shared with your other apps on ' + location.host + '.') + '</div>';
}

function getReliabilitySnapshot() {
  var meta = window._syncMeta || { status:'syncing', msg:'Loading...', updated:Date.now() };
  var queued = _pendingSaves.keys().length;
  var status = meta.status || 'syncing';
  if (!_isOnline) status = queued ? 'retrying' : 'offline';
  else if (status === 'ok' && queued) status = 'retrying';
  return {
    status: status,
    message: meta.msg || 'Loading...',
    queueCount: queued,
    mode: window._demoMode ? 'Demo data' : 'Real data',
    detail: _localStore.isFull() ? (queued ? queued+' change'+(queued!==1?'s':'')+' waiting for the cloud. Keep the app open.' : 'The cloud has your changes. This device could not store its own copy.') : !_isOnline ? (queued ? queued+' change'+(queued!==1?'s':'')+' waiting to sync' : 'Offline. Changes stay on this device until you reconnect.') :
      (status==='syncing' ? 'Writing changes now.' : status==='ok' ? 'Remote and local data are aligned.' : status==='retrying' ? queued+' change'+(queued!==1?'s':'')+' waiting for the cloud to confirm. Safe on this device.' : status==='error' ? (meta.tooLarge ? 'A list is too large to sync. Your data is safe on this device.' : 'Sync failed. Local data is still available.') : 'Waiting to reconnect.')
  };
}

function renderReliability() {
  var snap = getReliabilitySnapshot();
  var homeSync = document.getElementById('home-sync-chip');
  if (homeSync) homeSync.textContent = snap.message + (snap.queueCount ? ' · '+snap.queueCount+' pending sync change'+(snap.queueCount!==1?'s':'') : '');
  var demoChip = document.getElementById('home-demo-chip');
  if (demoChip) demoChip.textContent = snap.mode;
  var activeChip = document.getElementById('home-active-chip');
  if (activeChip) activeChip.textContent = getActiveSessionLabel() || (_timerInterval ? 'Timer running' : 'Not running');
  ['dashboard-reliability-wrap','play-reliability-wrap'].forEach(function(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.innerHTML =
      '<div class="reliability-card"><div class="reliability-top"><div class="reliability-main"><div class="reliability-icon">⛁</div><div><div class="reliability-title">Data safety and sync</div><div class="reliability-detail">'+snap.detail+'</div></div></div><div class="reliability-pill '+snap.status+'">'+snap.message+'</div></div><div class="reliability-meta"><div class="reliability-meta-card"><div class="reliability-meta-label">Pending sync</div><div class="reliability-meta-value">'+snap.queueCount+' change'+(snap.queueCount!==1?'s':'')+'</div></div><div class="reliability-meta-card"><div class="reliability-meta-label">Connection</div><div class="reliability-meta-value">'+(_isOnline ? 'Online' : 'Offline')+'</div></div><div class="reliability-meta-card"><div class="reliability-meta-label">Mode</div><div class="reliability-meta-value">'+snap.mode+'</div></div></div>'+storageFullWarningHtml()+cloudSizeWarningHtml()+'</div>';
  });
}

function getActiveSessionLabel() {
  if (!_activeSessionDraft) return '';
  var parts = [];
  if (_activeSessionDraft.name) parts.push(_activeSessionDraft.name);
  if (_activeSessionDraft.date) parts.push(_activeSessionDraft.date);
  return parts.join(' — ');
}

function persistActiveSessionDraft() {
  if (typeof syncMultiDayDraft === 'function') syncMultiDayDraft();
  saveScopedUiJson(ACTIVE_SESSION_DRAFT_STORAGE_KEY, _activeSessionDraft);
  renderActiveSessionSurface();
}

function replaceActiveSessionDraft(seed) {
  clearNextSessionAction();
  _activeSessionDraft = {
    key: 'draft-'+Date.now(),
    bullets: 1,
    createdAt: Date.now()
  };
  if (seed) {
    Object.keys(seed).forEach(function(k) {
      if (typeof seed[k] !== 'undefined' && seed[k] !== null && seed[k] !== '') _activeSessionDraft[k] = seed[k];
    });
  }
  persistActiveSessionDraft();
}

function ensureActiveSessionDraft(seed) {
  if (!_activeSessionDraft) {
    _activeSessionDraft = {
      key: 'draft-'+Date.now(),
      bullets: 1,
      createdAt: Date.now()
    };
  }
  if (seed) {
    Object.keys(seed).forEach(function(k) {
      if (typeof seed[k] !== 'undefined' && seed[k] !== null && seed[k] !== '') _activeSessionDraft[k] = seed[k];
    });
  }
  persistActiveSessionDraft();
}

function clearActiveSessionDraft() {
  _activeSessionDraft = null;
  persistActiveSessionDraft();
}

function syncActiveDraftFromForm() {
  if (window._editingSessionId) return;
  if (!_activeSessionDraft) return;
  if (!_activeSessionDraft.tournamentRunId) _activeSessionDraft.date = document.getElementById('s-date').value || _activeSessionDraft.date || todayLocal();
  _activeSessionDraft.name = document.getElementById('s-name').value || _activeSessionDraft.name || '';
  _activeSessionDraft.venue = document.getElementById('s-venue').value || _activeSessionDraft.venue || '';
  _activeSessionDraft.structure = document.getElementById('s-structure').value || _activeSessionDraft.structure || '';
  _activeSessionDraft.packageName = document.getElementById('s-package').value || _activeSessionDraft.packageName || '';
  if (!_activeSessionDraft.tournamentRunId) {
    _activeSessionDraft.buyin = parseFloat(document.getElementById('s-buyin').value) || 0;
    _activeSessionDraft.rebuy = parseFloat(document.getElementById('s-rebuy').value) || 0;
  }
  _activeSessionDraft.focus = parseFloat(document.getElementById('s-focus').value) || _activeSessionDraft.focus || 0;
  _activeSessionDraft.energy = parseFloat(document.getElementById('s-energy').value) || _activeSessionDraft.energy || 0;
  _activeSessionDraft.sleep = parseFloat(document.getElementById('s-sleep').value) || _activeSessionDraft.sleep || 0;
  _activeSessionDraft.fasting = document.getElementById('s-fasting').value || _activeSessionDraft.fasting || '';
  collectResultDraft();
  persistActiveSessionDraft();
}

function hydrateSessionFormFromDraft(force) {
  if (window._editingSessionId) return;
  if (!_activeSessionDraft) return;
  var map = [
    ['s-date', _activeSessionDraft.date || todayLocal()],
    ['s-name', _activeSessionDraft.name || ''],
    ['s-venue', _activeSessionDraft.venue || ''],
    ['s-structure', _activeSessionDraft.structure || ''],
    ['s-package', _activeSessionDraft.packageName || ''],
    ['s-buyin', _activeSessionDraft.buyin || ''],
    ['s-rebuy', _activeSessionDraft.rebuy || ''],
    ['s-focus', _activeSessionDraft.focus || ''],
    ['s-energy', _activeSessionDraft.energy || ''],
    ['s-sleep', _activeSessionDraft.sleep || ''],
    ['s-fasting', _activeSessionDraft.fasting || '']
  ];
  map.forEach(function(item) {
    var el = document.getElementById(item[0]);
    if (!el) return;
    if (force || !el.value) el.value = item[1];
  });
  hydrateResultDraft(force);
  if (typeof hydrateMultiDayForm === 'function') hydrateMultiDayForm();
}

function getReadinessBankrollFitChoice(buyin) {
  if (!bankrollLimits(bankroll).amount || !buyin) return '';
  return gradeBankrollBuyin(buyin, bankroll);
}

function getVenueOpponentCount(venue) {
  return getVenueScoutingEntries(venue).length;
}

function normalizeVenueName(value) {
  return PokerHQStats.venueIdentity(value);
}

function getVenueScoutingEntries(venue) {
  if (!venue || !window.opponents || !window.opponents.length) return [];
  return window.opponents.filter(function(opp) {
    return PokerHQStats.sameVenue(opp.venue, venue);
  });
}

function summarizeVillainNotes(notes) {
  var text = String(notes || '').trim();
  if (!text) return 'No tendency note saved yet.';
  if (text.length <= 120) return text;
  return text.substring(0, 117).trim() + '...';
}

function renderVenueScoutingBlock(venue) {
  if (!venue) return '';
  var entries = getVenueScoutingEntries(venue);
  if (!entries.length) {
    return '<div class="scouting-block"><div class="scouting-head"><div><div class="quick-panel-title">Venue scouting</div><div class="scouting-sub">No saved opponent notes for ' + esc(venue) + ' yet.</div></div></div></div>';
  }
  var cards = entries.slice(0, 4).map(function(opp) {
    var tagHTML = (opp.tags || []).map(function(tag) {
      return '<span class="opp-tag ' + esc(tag) + '">' + esc(tag) + '</span>';
    }).join('');
    return '<div class="scouting-entry"><div class="scouting-entry-top"><div class="scouting-name">' + esc(opp.name || 'Unknown opponent') + '</div><div class="scouting-added">' + esc(opp.added || '') + '</div></div>' + (tagHTML ? '<div class="opp-tags scouting-tags">' + tagHTML + '</div>' : '') + '<div class="scouting-note">' + esc(summarizeVillainNotes(opp.notes)) + '</div></div>';
  }).join('');
  var extra = entries.length > 4 ? '<div class="scouting-overflow">+' + (entries.length - 4) + ' more saved for this venue in Opponents.</div>' : '';
  return '<div class="scouting-block"><div class="scouting-head"><div><div class="quick-panel-title">Venue scouting</div><div class="scouting-sub">' + entries.length + ' known opponent' + (entries.length !== 1 ? 's' : '') + ' tagged for ' + esc(venue) + '.</div></div><button class="sec-action" onclick="switchGroup(\'improve\',\'opponents\')">OPEN OPPONENTS</button></div><div class="scouting-grid">' + cards + '</div>' + extra + '</div>';
}

function truncatePrepText(text, max) {
  var t = String(text || '').trim();
  return t.length <= max ? t : t.substring(0, max - 1).trim() + '…';
}

function renderPreSessionPrepBlock() {
  var lessonHands = (window.hands || []).filter(function(h) { return (h.lesson || '').trim(); }).slice(0, 3);
  var note = (window.strategies || []).length ? window.strategies[0] : null;
  if (!lessonHands.length && !note) return '';
  var cards = lessonHands.map(function(h) {
    return '<div class="scouting-entry"><div class="scouting-entry-top"><div class="scouting-name">💡 ' + esc(truncatePrepText(h.lesson, 110)) + '</div></div><div class="scouting-note">' + esc(h.title || 'Hand') + (h.session ? ' · ' + esc(h.session) : '') + '</div></div>';
  }).join('');
  if (note) {
    cards += '<div class="scouting-entry"><div class="scouting-entry-top"><div class="scouting-name">♥ ' + esc(note.topic || 'Study note') + '</div><div class="scouting-added">' + esc(note.week || '') + '</div></div><div class="scouting-note">' + esc(truncatePrepText(note.note, 140)) + '</div></div>';
  }
  return '<div class="scouting-block"><div class="scouting-head"><div><div class="quick-panel-title">Before you sit</div><div class="scouting-sub">Your latest lessons — lock one in before the first hand.</div></div><button class="sec-action" onclick="switchGroup(\'play\',\'hands\')">OPEN HANDS</button></div><div class="scouting-grid">' + cards + '</div></div>';
}

function scoreReadinessState(state) {
  var fields = ['sleep','energy','food','bankrollFit','strategyReviewed','villainNotes'];
  var remaining = fields.filter(function(field) { return !state[field]; }).length;
  if (remaining) return { score: null, level: 'incomplete', title: 'Complete check-in', detail: 'Choose the remaining '+remaining+' answers to see your readiness. You can also skip and start.' };
  var score = 0;
  if (state.sleep === 'good') score += 1;
  else if (state.sleep === 'poor') score -= 2;

  if (state.energy === 'high') score += 1;
  else if (state.energy === 'low') score -= 2;

  if (state.food === 'fed') score += 1;
  else if (state.food === 'fasted') score -= 1;

  if (state.bankrollFit === 'target') score += 1;
  else if (state.bankrollFit === 'stretch') score -= 1;
  else if (state.bankrollFit === 'skip') score -= 3;
  else score -= 1;

  if (state.strategyReviewed === 'yes') score += 1;
  else if (state.strategyReviewed === 'no') score -= 1;

  if (state.villainNotes === 'yes') score += 1;

  var level = score >= 2 ? 'ready' : score >= -1 ? 'caution' : 'high-risk';
  var title = level === 'ready' ? 'Ready' : level === 'caution' ? 'Caution' : 'High risk';
  var detail = level === 'ready'
    ? 'Good enough to play. Keep the plan simple and start the session with intention.'
    : level === 'caution'
      ? 'Playable, but one weak input could matter later. Tighten the next decision or prep step before you sit.'
      : 'Too many pressure flags are stacked. This looks like a shot-taking or readiness leak, not just normal variance.';
  return { score: score, level: level, title: title, detail: detail };
}

function buildInitialReadinessState() {
  var existing = _activeSessionDraft && _activeSessionDraft.readiness ? _activeSessionDraft.readiness : null;
  if (existing && existing.status) {
    return {
      sleep: existing.sleep || '',
      energy: existing.energy || '',
      food: existing.food || '',
      bankrollFit: existing.bankrollFit || '',
      strategyReviewed: existing.strategyReviewed || '',
      villainNotes: existing.villainNotes || ''
    };
  }
  var venue = _activeSessionDraft && _activeSessionDraft.venue ? _activeSessionDraft.venue : '';
  var buyin = _activeSessionDraft && _activeSessionDraft.buyin ? _activeSessionDraft.buyin : 0;
  return {
    sleep: '',
    energy: '',
    food: '',
    bankrollFit: getReadinessBankrollFitChoice(buyin),
    strategyReviewed: '',
    villainNotes: venue ? (getVenueOpponentCount(venue) > 0 ? 'yes' : 'no') : ''
  };
}

function renderReadinessCheck() {
  if (!_readinessState) _readinessState = buildInitialReadinessState();
  var score = scoreReadinessState(_readinessState);
  var startBtn = document.getElementById('readiness-start-btn');
  if (startBtn) startBtn.disabled = score.level === 'incomplete';
  var titleEl = document.getElementById('readiness-title');
  var detailEl = document.getElementById('readiness-detail');
  var pillEl = document.getElementById('readiness-pill');
  if (titleEl) titleEl.textContent = score.title;
  if (detailEl) detailEl.textContent = score.detail;
  if (pillEl) {
    pillEl.textContent = score.title;
    pillEl.className = 'readiness-pill ' + score.level;
  }
  document.querySelectorAll('[data-readiness-field]').forEach(function(btn) {
    var field = btn.getAttribute('data-readiness-field');
    var value = btn.getAttribute('data-readiness-value');
    btn.classList.toggle('selected', _readinessState[field] === value);
  });
}

function setReadinessField(field, value) {
  if (!_readinessState) _readinessState = buildInitialReadinessState();
  _readinessState[field] = value;
  renderReadinessCheck();
}

function applyRatingValue(inputId, btnGroupId, val) {
  var btns = document.querySelectorAll('#' + btnGroupId + ' .rating-btn');
  if (btns[val - 1]) setRating(inputId, btnGroupId, val, btns[val - 1]);
}

function applyFoodValue(value) {
  var map = { fasted: 'yes', fed: 'no', light: 'partial' };
  var idMap = { yes: 'fast-yes', no: 'fast-no', partial: 'fast-partial' };
  var fastVal = map[value] || '';
  var btn = fastVal ? document.getElementById(idMap[fastVal]) : null;
  if (btn) setFasting(fastVal, btn);
}

function applyReadinessToForm(state) {
  var sleepMap = { poor: 3, ok: 6, good: 8 };
  var energyMap = { low: 3, ok: 6, high: 8 };
  if (sleepMap[state.sleep]) applyRatingValue('s-sleep', 'sleep-btns', sleepMap[state.sleep]);
  if (energyMap[state.energy]) applyRatingValue('s-energy', 'energy-btns', energyMap[state.energy]);
  if (state.food) applyFoodValue(state.food);
}

function openReadinessCheck() {
  ensureActiveSessionDraft({ date: document.getElementById('s-date').value || todayLocal() });
  syncActiveDraftFromForm();
  _readinessState = buildInitialReadinessState();
  renderReadinessCheck();
  openModal('modal-readiness');
}

function skipReadinessCheck() {
  _readinessState = null;
  closeModal('modal-readiness');
  _readinessBypass = true;
  startTimer();
  _readinessBypass = false;
}

function confirmReadinessCheck() {
  if (!_readinessState) _readinessState = buildInitialReadinessState();
  var score = scoreReadinessState(_readinessState);
  if (score.level === 'incomplete') { renderReadinessCheck(); return; }
  ensureActiveSessionDraft();
  _activeSessionDraft.readiness = {
    sleep: _readinessState.sleep || '',
    energy: _readinessState.energy || '',
    food: _readinessState.food || '',
    bankrollFit: _readinessState.bankrollFit || '',
    strategyReviewed: _readinessState.strategyReviewed || '',
    villainNotes: _readinessState.villainNotes || '',
    status: score.level,
    checkedAt: Date.now()
  };
  applyReadinessToForm(_activeSessionDraft.readiness);
  persistActiveSessionDraft();
  closeModal('modal-readiness');
  _readinessBypass = true;
  startTimer();
  _readinessBypass = false;
}

// A cloud update can arrive while you type your stack, level or blind clock into the card. Redrawing
// then would replace the box and lose the rest of what you type, so that redraw waits until you leave it.
var SESSION_CARDS = '#dashboard-active-session-wrap, #play-active-session-wrap';
var _sessionCardWaiting = false;
function typingInSessionCard() {
  var el = document.activeElement;
  return !!(el && el.matches && el.matches('input, select, textarea') && el.closest(SESSION_CARDS));
}
document.addEventListener('focusout', function(e) {
  if (!_sessionCardWaiting || !e.target.closest || !e.target.closest(SESSION_CARDS)) return;
  // Leaving the box is often the start of a tap on a button in this card: let that tap finish first.
  setTimeout(function() {
    if (_sessionCardWaiting && !typingInSessionCard()) renderActiveSessionSurface();
  }, 500);
});

function renderActiveSessionSurface() {
  if (typeof refreshTableMode === 'function') refreshTableMode();   // text only, so never held back
  if (window._backgroundRedraw && typingInSessionCard()) { _sessionCardWaiting = true; return; }
  _sessionCardWaiting = false;
  var targetIds = ['dashboard-active-session-wrap','play-active-session-wrap'];
  var timerState = _timerInterval ? 'Running' : (_timerElapsed > 0 ? 'Paused' : 'Ready');
  var label = getActiveSessionLabel();
  var hasDraft = !!_activeSessionDraft || _timerInterval || _timerElapsed > 0;
  if (window.PokerHQPrivacy) window.PokerHQPrivacy.setSessionActive(hasDraft);   // Privacy Mode can hide amounts while a session runs
  var homeTitle = document.getElementById('home-command-title');
  var homeSub = document.getElementById('home-command-sub');
  if (homeTitle && homeSub) {
    if (hasDraft) {
      homeTitle.textContent = label || 'Session in progress';
      homeSub.textContent = 'PokerHQ is holding your active play context, timer state, and quick capture actions in PLAY.';
    } else {
      homeTitle.textContent = sessions.length ? 'Ready for your next tournament.' : 'Start with demo mode or your first event.';
      homeSub.textContent = sessions.length ? 'Choose the next event, start a session, then review what to repeat or fix.' : 'Load sample data or log your first tournament to see the full workflow.';
    }
  }
  targetIds.forEach(function(id) {
    var el = document.getElementById(id);
    if (!el) return;
    var finalSurface = typeof multiDayFinalSurfaceHtml==='function' ? multiDayFinalSurfaceHtml() : '';
    if (finalSurface) { el.innerHTML=finalSurface; return; }
    if (!hasDraft) {
      if (id==='play-active-session-wrap') {
        el.innerHTML = '';
      } else {
        el.innerHTML = '';
      }
      return;
    }
    var bullets = (_activeSessionDraft && _activeSessionDraft.bullets) ? _activeSessionDraft.bullets : 1;
    var focus = _activeSessionDraft && _activeSessionDraft.focus ? _activeSessionDraft.focus+'/10' : 'Not set';
    var energy = _activeSessionDraft && _activeSessionDraft.energy ? _activeSessionDraft.energy+'/10' : 'Not set';
    var venue = _activeSessionDraft && _activeSessionDraft.venue ? _activeSessionDraft.venue : 'Venue not set';
    var scouting = _activeSessionDraft && _activeSessionDraft.venue ? renderVenueScoutingBlock(_activeSessionDraft.venue) : '';
    var prep = renderPreSessionPrepBlock();
    var buyin = _activeSessionDraft && _activeSessionDraft.buyin ? '₱'+fmt(_activeSessionDraft.buyin) : 'Buy-in not set';
    if (typeof mdActive==='function' && mdActive()) {
      var tracked=mdActive(), stage=mdSegment(tracked), totals=PokerHQMultiDay.summary(tracked);
      bullets=totals.entries;
      buyin=(stage?esc(stage.label)+' · ':'')+fmtCur(totals.total)+' committed';
    }
    el.innerHTML =
      '<div class="active-session-card"><div class="active-session-top"><div><div class="surface-kicker">Play</div><div class="active-session-title">'+esc(label || 'Active session')+'</div><div class="active-session-sub">'+esc(venue)+' · '+buyin+' · Timer '+timerState.toLowerCase()+'. Quick actions stay linked to this run.</div></div><div class="surface-actions"><button class="sec-action" onclick="switchGroup(\'play\',\'sessions\')">OPEN PLAY</button><button class="sec-action" onclick="endActiveSession()">END SESSION</button></div></div><button class="sec-action primary tm-open" onclick="openTableMode()">TABLE MODE<span>Clock, stack and markers, full screen</span></button><div class="active-session-grid"><div class="active-session-metric"><div class="active-session-metric-label">Timer</div><div class="active-session-metric-value" id="active-session-timer-copy">'+(document.getElementById('timer-display') ? document.getElementById('timer-display').textContent : '00:00:00')+'</div></div><div class="active-session-metric"><div class="active-session-metric-label">Bullets</div><div class="active-session-metric-value">'+bullets+'</div></div><div class="active-session-metric"><div class="active-session-metric-label">Focus</div><div class="active-session-metric-value">'+focus+'</div></div><div class="active-session-metric"><div class="active-session-metric-label">Energy</div><div class="active-session-metric-value">'+energy+'</div></div></div>'+liveMarkersHtml()+'<div class="active-session-actions"><button class="sec-action primary" onclick="openHandModalForActiveSession()">CAPTURE HAND</button><button class="sec-action" onclick="openActiveOpponentCapture()">CAPTURE VILLAIN NOTE</button><button class="sec-action" onclick="jumpToMentalCheckin()">MENTAL CHECK-IN</button><button class="sec-action" onclick="logTimerToSession()">LOG TIMER TO SESSION</button></div>'+(id==='play-active-session-wrap'?liveClockHtml():'')+prep+scouting+reentryGuardHtml(id==='play-active-session-wrap')+'<div class="active-session-quick"><div class="quick-panel"><div class="quick-panel-title">Quick check-in</div><div class="quick-checkins"><button class="quick-checkin" onclick="applyQuickCheckin(\'rough\')">ROUGH</button><button class="quick-checkin" onclick="applyQuickCheckin(\'steady\')">STEADY</button><button class="quick-checkin" onclick="applyQuickCheckin(\'sharp\')">SHARP</button></div></div><div class="quick-panel"><div class="quick-panel-title">Re-entry / bullet count</div><div class="quick-counter"><div><div class="status-sub" style="margin-top:0">Track bullets before you log the final result.</div></div><div class="counter-controls"><button class="counter-btn" onclick="updateBulletCount(-1)">−</button><div class="counter-value">'+bullets+'</div><button class="counter-btn" onclick="updateBulletCount(1)">+</button></div></div></div></div></div>';
  });
  var resultAction = document.querySelector('#play-active-session-wrap .active-session-top .surface-actions .sec-action');
  if (resultAction) { resultAction.textContent = 'LOG RESULT'; resultAction.onclick = jumpToSessionResult; }
  var empty = document.getElementById('play-empty-wrap');
  if (empty) {
    empty.innerHTML = hasDraft ? '' : '<div class="play-empty"><div class="play-empty-title">No active session yet</div><div class="play-empty-sub">Choose an event from Calendar, start a manual session, or log a completed result below.</div><button class="sec-action" onclick="startSessionFromHome()">MANUAL SESSION</button></div>';
  }
  refreshLiveClock();
  renderReliability();
  if (typeof refreshInbox === 'function') refreshInbox();   // the Review Inbox follows data changes
  if (typeof renderMultiDayTournaments === 'function') renderMultiDayTournaments();
}

function jumpToSessionResult() {
  if (sessionEditInProgress()) return;
  switchGroup('play','sessions');
  var elapsed = _timerInterval ? Date.now() - _timerStart : _timerElapsed;
  var hours = document.getElementById('s-hours');
  // Fill the hours from the clock, and keep them current until the player types their own.
  if (elapsed > 0 && (!hours.value || (_activeSessionDraft && hours.value === _activeSessionDraft.hoursAuto))) {
    hours.value = (elapsed / 3600000).toFixed(1);
    if (_activeSessionDraft) { _activeSessionDraft.hoursAuto = hours.value; saveResultDraft(); }
  }
  document.getElementById('session-log-form').scrollIntoView({behavior:'smooth',block:'start'});
  document.getElementById('s-prize').focus({preventScroll:true});
  if (typeof hydrateMultiDayForm === 'function') hydrateMultiDayForm();
}

function jumpToMentalCheckin() {
  switchGroup('play','sessions');
  document.getElementById('session-mental-details').open = true;
  setTimeout(function() {
    var card = document.querySelector('.mental-card');
    if (card) card.scrollIntoView({ behavior:'smooth', block:'center' });
  }, 160);
}

function applyQuickCheckin(mode) {
  ensureActiveSessionDraft();
  var presets = {
    rough: { focus:4, energy:4, sleep:4, fasting:'no' },
    steady:{ focus:7, energy:7, sleep:6, fasting:'partial' },
    sharp: { focus:9, energy:8, sleep:8, fasting:'yes' }
  };
  var p = presets[mode];
  if (!p) return;
  _activeSessionDraft.focus = p.focus;
  _activeSessionDraft.energy = p.energy;
  _activeSessionDraft.sleep = p.sleep;
  _activeSessionDraft.fasting = p.fasting;
  hydrateSessionFormFromDraft(true);
  persistActiveSessionDraft();
}

function updateBulletCount(delta,reviewed) {
  if (typeof mdActive==='function' && mdActive() && mdSegment(mdActive()) && mdSegment(mdActive()).kind==='day') return;
  ensureActiveSessionDraft();
  var previous = _activeSessionDraft.bullets || 1;
  if (!changeReentryBullet(delta,reviewed)) return;
  if (previous !== _activeSessionDraft.bullets) restoreBulletStack(_activeSessionDraft, delta < 0 ? _activeSessionDraft.stackLog : []);
  persistActiveSessionDraft();
}

function openActiveOpponentCapture() {
  ensureActiveSessionDraft();
  if (typeof _editingOppId !== 'undefined') _editingOppId = null;
  if (typeof setOpponentModalTitle === 'function') setOpponentModalTitle('Add Villain');
  openModal('modal-opponent');
  var venue = document.getElementById('opp-venue');
  var notes = document.getElementById('opp-notes');
  if (venue && _activeSessionDraft.venue && !venue.value) venue.value = _activeSessionDraft.venue;
  if (notes && !notes.value) notes.value = 'Seen during '+(getActiveSessionLabel() || 'active session')+'. ';
}

function openHandModalForActiveSession() {
  ensureActiveSessionDraft({ date:todayLocal() });
  if (window.prepareNewHandForm) {
    prepareNewHandForm({
      sessionId: 0,
      sessionLabel: getActiveSessionLabel() || 'Active session',
      pendingSessionKey: _activeSessionDraft.key || '',
      result: 'lost'
    });
  }
  openModal('modal-hand');
  var keyEl = document.getElementById('h-pending-session-key');
  if (keyEl) keyEl.value = _activeSessionDraft.key || '';
  var linkEl = document.getElementById('h-session-link');
  if (linkEl) linkEl.value = '';
  var labelEl = document.getElementById('h-session');
  if (labelEl) labelEl.value = getActiveSessionLabel() || 'Active session';
}

function resetTimerState() {
  applyIdleTimerUi();
  save('timer', {running:false, startedAt:null, elapsed:0});
}

function applyIdleTimerUi() {
  if (_timerInterval) {
    clearInterval(_timerInterval);
    _timerInterval = null;
  }
  _timerElapsed = 0;
  _timerStart = null;
  var disp = document.getElementById('timer-display');
  if (disp) disp.textContent = '00:00:00';
  var startBtn = document.getElementById('timer-start-btn');
  var stopBtn = document.getElementById('timer-stop-btn');
  var logBtn = document.getElementById('timer-log-btn');
  if (startBtn) {
    startBtn.style.display = 'inline-block';
    startBtn.textContent = 'START';
  }
  if (stopBtn) stopBtn.style.display = 'none';
  if (logBtn) logBtn.style.display = 'none';
}

function endActiveSession() {
  if (typeof mdActive === 'function' && mdActive() && !_mdClosing) {
    var segment = mdSegment(mdActive());
    if (segment) { openMultiDaySave(mdActive().id, segment.id); return; }
  }
  clearSessionForm();
  clearActiveSessionDraft();
  resetTimerState();
}

function cancelSessionStart() {
  endActiveSession();
}

function startSessionFromHome() {
  if (sessionEditInProgress()) return;
  switchGroup('play','sessions');
  if (!_activeSessionDraft) {
    replaceActiveSessionDraft({ date:todayLocal() });
  }
  hydrateSessionFormFromDraft(false);
  startTimer();
}

function startTimer() {
  if (_timerInterval) return;
  if (sessionEditInProgress()) return;
  ensureActiveSessionDraft({ date:document.getElementById('s-date').value || todayLocal() });
  if (!_readinessBypass && !_timerElapsed && !(_activeSessionDraft && _activeSessionDraft.readiness)) {
    openReadinessCheck();
    return;
  }
  syncActiveDraftFromForm();
  _timerStart = Date.now() - _timerElapsed;
  _timerInterval = setInterval(updateTimerDisplay, 1000);
  document.getElementById('timer-start-btn').style.display = 'none';
  document.getElementById('timer-stop-btn').style.display = 'inline-block';
  document.getElementById('timer-log-btn').style.display = 'none';
  save('timer', {running:true, startedAt:_timerStart, elapsed:0});
  renderActiveSessionSurface();
}

function stopTimer() {
  if (!_timerInterval) return;
  clearInterval(_timerInterval);
  _timerInterval = null;
  _timerElapsed = Date.now() - _timerStart;
  document.getElementById('timer-start-btn').style.display = 'inline-block';
  document.getElementById('timer-stop-btn').style.display = 'none';
  document.getElementById('timer-log-btn').style.display = 'inline-block';
  document.getElementById('timer-start-btn').textContent = 'RESUME';
  save('timer', {running:false, startedAt:null, elapsed:_timerElapsed});
  renderActiveSessionSurface();
}

function updateTimerDisplay() {
  var elapsed = Date.now() - _timerStart;
  var h = Math.floor(elapsed/3600000);
  var m = Math.floor((elapsed%3600000)/60000);
  var s = Math.floor((elapsed%60000)/1000);
  var el = document.getElementById('timer-display');
  if (el) el.textContent = pad(h)+':'+pad(m)+':'+pad(s);
  var copy = document.getElementById('active-session-timer-copy');
  if (copy) copy.textContent = el ? el.textContent : pad(h)+':'+pad(m)+':'+pad(s);
}

function pad(n) { return n < 10 ? '0'+n : ''+n; }

function logTimerToSession() {
  if (typeof mdActive==='function' && mdActive()) { stopTimer(); jumpToSessionResult(); return; }
  var hours = _timerElapsed / 3600000;
  var hoursField = document.getElementById('s-hours');
  if (hoursField) hoursField.value = hours.toFixed(1);
  // The clock is zeroed below, so the hours have to be stored first.
  ensureActiveSessionDraft();
  delete _activeSessionDraft.hoursAuto;
  syncActiveDraftFromForm();
  switchGroup('play','sessions');
  alert('Timer logged: '+hours.toFixed(1)+'h. Finish the session result below and PokerHQ will open the debrief automatically.');
  _timerElapsed = 0;
  _timerStart = null;
  var el = document.getElementById('timer-display');
  if (el) el.textContent = '00:00:00';
  document.getElementById('timer-start-btn').style.display = 'inline-block';
  document.getElementById('timer-start-btn').textContent = 'START';
  document.getElementById('timer-stop-btn').style.display = 'none';
  document.getElementById('timer-log-btn').style.display = 'none';
  save('timer', {running:false, startedAt:null, elapsed:0});
  renderActiveSessionSurface();
}

function restoreTimerState(state) {
  if (!state) return;
  if (_timerInterval) {
    clearInterval(_timerInterval);
    _timerInterval = null;
  }
  if (state.running && state.startedAt) {
    _timerStart = state.startedAt;
    _timerElapsed = 0;
    _timerInterval = setInterval(updateTimerDisplay, 1000);
    document.getElementById('timer-start-btn').style.display = 'none';
    document.getElementById('timer-stop-btn').style.display = 'inline-block';
    document.getElementById('timer-log-btn').style.display = 'none';
    updateTimerDisplay();
    renderActiveSessionSurface();
  } else if (state.elapsed > 0) {
    _timerElapsed = state.elapsed;
    _timerStart = null;
    var e = state.elapsed;
    var h = Math.floor(e/3600000), m = Math.floor((e%3600000)/60000), s = Math.floor((e%60000)/1000);
    var dispEl = document.getElementById('timer-display');
    if (dispEl) dispEl.textContent = pad(h)+':'+pad(m)+':'+pad(s);
    document.getElementById('timer-start-btn').style.display = 'inline-block';
    document.getElementById('timer-start-btn').textContent = 'RESUME';
    document.getElementById('timer-stop-btn').style.display = 'none';
    document.getElementById('timer-log-btn').style.display = 'inline-block';
    renderActiveSessionSurface();
  } else {
    applyIdleTimerUi();
    renderActiveSessionSurface();
  }
}
window.restoreTimerState = restoreTimerState;

function setRating(inputId, btnGroupId, val, btn) {
  document.getElementById(inputId).value = val;
  document.querySelectorAll('#' + btnGroupId + ' .rating-btn').forEach(function(b) { b.classList.remove('selected'); });
  btn.classList.add('selected');
  document.querySelectorAll('#' + btnGroupId + ' .rating-btn').forEach(function(b, i) {
    if (i < val) {
      var hue = Math.round(i * (120 / 9));
      b.style.background = 'hsla(' + hue + ',60%,40%,0.4)';
      b.style.borderColor = 'hsla(' + hue + ',60%,40%,0.6)';
      b.style.color = 'hsla(' + hue + ',80%,75%,1)';
    } else {
      b.style.background = '';
      b.style.borderColor = '';
      b.style.color = '';
      b.classList.remove('selected');
    }
  });
  btn.style.background = '';
  btn.classList.add('selected');
  syncActiveDraftFromForm();
}

function setFasting(val, btn) {
  document.getElementById('s-fasting').value = val;
  document.querySelectorAll('.fast-btn').forEach(function(b) { b.classList.remove('selected'); });
  btn.classList.add('selected');
  syncActiveDraftFromForm();
}

function clearRatings() {
  ['focus-btns', 'energy-btns', 'sleep-btns'].forEach(function(gid) {
    document.querySelectorAll('#' + gid + ' .rating-btn').forEach(function(b) {
      b.classList.remove('selected');
      b.style.background = '';
      b.style.borderColor = '';
      b.style.color = '';
    });
  });
  document.querySelectorAll('.fast-btn').forEach(function(b) { b.classList.remove('selected'); });
  ['s-focus', 's-energy', 's-sleep', 's-fasting'].forEach(function(id) {
    var e = document.getElementById(id);
    if (e) e.value = '';
  });
}

// History and active play share the result form. Never seed a new session
// into an edit, or silently throw away an unfinished edit.
function sessionEditInProgress() {
  if (!_editingSessionId) return false;
  switchGroup('play','sessions');
  document.getElementById('session-edit-banner').scrollIntoView({block:'center'});
  alert('Save or cancel the History edit before continuing with live play.');
  return true;
}

function clearNextSessionAction() {
  var button = document.getElementById('session-save-next');
  button.hidden = true;
  button.onclick = null;
  button.textContent = '';
}

function offerSessionSwitch(t) {
  var draft = _activeSessionDraft;
  var title = getActiveSessionLabel() || 'Your current session';
  document.getElementById('session-switch-message').textContent = title + ' is still open. Start ' + t.name + ' instead?';
  function current() {
    return draft === _activeSessionDraft && !_editingSessionId && !mdActive();
  }
  document.getElementById('session-switch-resume').onclick = function() {
    closeModal('modal-session-switch');
    clearNextSessionAction();
    switchGroup('play','sessions');
  };
  document.getElementById('session-switch-review').onclick = function() {
    closeModal('modal-session-switch');
    if (!current()) return;
    jumpToSessionResult();
    // Only this explicit submit starts another event. Normal logging, a failed
    // validation or a later edit must never trigger a deferred switch.
    var button = document.getElementById('session-save-next');
    button.textContent = 'LOG RESULT & START ' + t.name;
    button.hidden = false;
    button.onclick = function() {
      if (current()) addSession(t.id);
      else clearNextSessionAction();
    };
  };
  document.getElementById('session-switch-discard').onclick = function() {
    if (!current() || !tourneys.some(function(x){ return x.id === t.id; })) {
      closeModal('modal-session-switch');
      return;
    }
    if (!confirm('Discard the current draft and start ' + t.name + '? This cannot be undone.')) return;
    closeModal('modal-session-switch');
    // Keep captured hands available for manual linking in Hand History.
    var detached = false;
    hands.forEach(function(h) {
      if (draft && draft.key && h.pendingSessionKey === draft.key && !h.sessionId) {
        delete h.pendingSessionKey;
        detached = true;
      }
    });
    if (detached) save('hands', hands);
    endActiveSession();
    startSessionFromTourney(t.id);
  };
  openModal('modal-session-switch');
}

function startSessionFromTourney(tid) {
  if (sessionEditInProgress()) return;
  if (typeof mdActive === 'function' && mdActive()) { alert('Save the active tournament day before starting another event.'); return; }
  var t = tourneys.find(function(x){ return x.id===tid; });
  if (!t) return;
  if (_activeSessionDraft && _activeSessionDraft.tourneyId === tid) {
    clearNextSessionAction();
    switchGroup('play','sessions');
    return;
  }
  if (_activeSessionDraft || _timerInterval || _timerElapsed > 0) {
    offerSessionSwitch(t);
    return;
  }
  var rawDate = t.date || '';
  var parsedDate = '';
  var MONTHS = {january:'01',february:'02',march:'03',april:'04',may:'05',june:'06',july:'07',august:'08',september:'09',october:'10',november:'11',december:'12'};
  var dm = rawDate.match(/(\w+)\s+(\d{1,2}),?\s*(\d{4})/);
  if (dm) {
    var mon = MONTHS[dm[1].toLowerCase()] || '01';
    var day = dm[2].length===1 ? '0'+dm[2] : dm[2];
    parsedDate = dm[3]+'-'+mon+'-'+day;
  }
  clearSessionForm();
  replaceActiveSessionDraft({
    date: parsedDate || todayLocal(),
    tourneyId: t.id,
    name: t.name || '',
    venue: t.venue || '',
    structure: normalizeFormat(t.structure),
    buyin: t.buyin || 0
  });
  hydrateSessionFormFromDraft(true);
  switchGroup('play','sessions');
  startTimer();
}
