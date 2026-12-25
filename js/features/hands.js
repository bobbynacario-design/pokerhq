function populateSessionDropdowns() {
  if (typeof populateTripSelects === 'function') populateTripSelects();
  var opts = '<option value="">Select session (optional)...</option>';
  sessions.forEach(function(s) {
    opts += '<option value="' + s.id + '">' + esc(s.date) + ' — ' + esc(s.name) + '</option>';
  });
  ['h-session-link', 'voice-session-link', 'hand-session-filter'].forEach(function(id) {
    var el = document.getElementById(id);
    if (!el) return;
    var isFilter = id === 'hand-session-filter';
    el.innerHTML = isFilter ? '<option value="">All sessions</option>' + sessions.map(function(s) { return '<option value="' + s.id + '">' + esc(s.date) + ' — ' + esc(s.name) + '</option>'; }).join('') : opts;
  });
}

var _editingHandId = null;

function setHandModalTitle(text) {
  var el = document.querySelector('#modal-hand .modal-title');
  if (el) el.textContent = text;
}

function editHand(id) {
  var h = hands.find(function(x) { return x.id === id; });
  if (!h) return;
  populateSessionDropdowns();
  var sessionLinkEl = document.getElementById('h-session-link');
  var sessionLabelEl = document.getElementById('h-session');
  var pendingKeyEl = document.getElementById('h-pending-session-key');
  if (sessionLinkEl) sessionLinkEl.value = h.sessionId ? String(h.sessionId) : '';
  if (sessionLabelEl) sessionLabelEl.value = h.session || '';
  if (pendingKeyEl) pendingKeyEl.value = h.pendingSessionKey || '';
  var fields = { 'h-title': h.title || '', 'h-desc': h.desc || '', 'h-lesson': h.lesson || '' };
  Object.keys(fields).forEach(function(fid) {
    var el = document.getElementById(fid);
    if (el) el.value = fields[fid];
  });
  var resultEl = document.getElementById('h-result');
  if (resultEl) resultEl.value = h.result === '' ? '' : (h.result || 'lost');
  setHandFormTags(h.tags);
  setHandMarkerNote(h);
  resetHandReplayFields('h-');
  var replay = h.replay || {};
  var replayIds = {
    heroPosition: 'h-hero-pos', villainPosition: 'h-villain-pos', stacks: 'h-stacks',
    board: 'h-board', preflop: 'h-preflop', flop: 'h-flop', turn: 'h-turn', river: 'h-river'
  };
  Object.keys(replayIds).forEach(function(key) {
    var el = document.getElementById(replayIds[key]);
    if (el && replay[key]) el.value = replay[key];
  });
  _editingHandId = id;
  setHandModalTitle('Edit Hand');
  openModal('modal-hand');
}

function toMultilineHtml(text) {
  return esc(text || '').replace(/\n/g, '<br>');
}

function getHandResultMeta(result) {
  return {
    className: { won: 'hand-won', lost: 'hand-lost', fold: 'hand-fold' }[result] || 'hand-fold',
    label: result === '' ? 'NOT SURE YET' : ({ won: 'WON', lost: 'LOST', fold: 'FOLD' }[result] || 'FOLD'),
    color: { won: 'var(--mint)', lost: 'var(--rose)', fold: 'var(--wa-40)' }[result] || 'var(--wa-40)'
  };
}

function collectReplayFields(prefix) {
  var ids = {
    heroPosition: prefix + 'hero-pos',
    villainPosition: prefix + 'villain-pos',
    stacks: prefix + 'stacks',
    board: prefix + 'board',
    preflop: prefix + 'preflop',
    flop: prefix + 'flop',
    turn: prefix + 'turn',
    river: prefix + 'river'
  };
  var replay = {};
  Object.keys(ids).forEach(function(key) {
    var el = document.getElementById(ids[key]);
    var value = el ? el.value.trim() : '';
    if (value) replay[key] = value;
  });
  return Object.keys(replay).length ? replay : null;
}

function buildReplayMetaRows(hand) {
  var replay = hand.replay || {};
  var rows = [];
  if (replay.heroPosition || replay.villainPosition) {
    rows.push({
      label: 'Positions',
      value: [replay.heroPosition ? 'Hero: ' + replay.heroPosition : '', replay.villainPosition ? 'Key opponent: ' + replay.villainPosition : ''].filter(Boolean).join(' · ')
    });
  }
  if (replay.stacks) rows.push({ label: 'Stacks / Blinds', value: replay.stacks });
  if (replay.board) rows.push({ label: 'Board Runout', value: replay.board });
  return rows;
}

function buildReplayStreetRows(hand) {
  var replay = hand.replay || {};
  return [
    { label: 'Preflop', value: replay.preflop || '' },
    { label: 'Flop', value: replay.flop || '' },
    { label: 'Turn', value: replay.turn || '' },
    { label: 'River', value: replay.river || '' }
  ].filter(function(item) { return item.value; });
}

function buildHandReplayHtml(hand) {
  var linkedSession = hand.sessionId ? sessions.find(function(s) { return s.id === hand.sessionId; }) : null;
  var sessionLabel = linkedSession ? linkedSession.name + ' — ' + linkedSession.date : (hand.session || 'Unlinked hand');
  var resultMeta = getHandResultMeta(hand.result);
  var metaRows = buildReplayMetaRows(hand);
  var streetRows = buildReplayStreetRows(hand);
  var html = '';

  html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;margin-bottom:1rem">';
  html += '<div><div style="font-family:var(--mono);font-size:10px;letter-spacing:.1em;color:var(--wa-35);text-transform:uppercase;margin-bottom:.25rem">Linked Session</div><div style="font-size:14px;color:var(--ink);line-height:1.5">' + esc(sessionLabel) + '</div></div>';
  html += '<div style="font-family:var(--mono);font-size:10px;padding:4px 10px;border-radius:999px;background:var(--chip-bg);color:' + resultMeta.color + ';border:1px solid var(--rim2)">' + resultMeta.label + '</div>';
  html += '</div>';

  if (metaRows.length) {
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:.65rem;margin-bottom:1rem">';
    metaRows.forEach(function(row) {
      html += '<div style="background:var(--bg3);border-radius:10px;padding:.8rem .9rem"><div style="font-family:var(--mono);font-size:9px;letter-spacing:.11em;color:var(--wa-35);text-transform:uppercase;margin-bottom:.35rem">' + row.label + '</div><div style="font-size:13px;color:var(--ink);line-height:1.6">' + esc(row.value) + '</div></div>';
    });
    html += '</div>';
  }

  if (!streetRows.length) {
    html += '<div style="background:rgba(255,255,255,.03);border:1px solid var(--rim);border-radius:12px;padding:.9rem 1rem;margin-bottom:1rem;font-family:var(--mono);font-size:11px;color:var(--wa-45)">Replay details were not captured for this hand. Summary and lesson are still available below.</div>';
  } else {
    html += '<div style="display:grid;gap:.75rem;margin-bottom:1rem">';
    streetRows.forEach(function(row) {
      html += '<div style="background:var(--bg3);border-radius:12px;padding:.9rem 1rem"><div style="font-family:var(--mono);font-size:9px;letter-spacing:.12em;color:var(--wa-35);text-transform:uppercase;margin-bottom:.4rem">' + row.label + '</div><div style="font-size:13px;color:var(--wa-72);line-height:1.7">' + toMultilineHtml(row.value) + '</div></div>';
    });
    html += '</div>';
  }

  if (hand.desc) {
    html += '<div style="background:var(--bg3);border-radius:12px;padding:.9rem 1rem;margin-bottom:1rem"><div style="font-family:var(--mono);font-size:9px;letter-spacing:.12em;color:var(--wa-35);text-transform:uppercase;margin-bottom:.4rem">Summary</div><div style="font-size:13px;color:var(--wa-72);line-height:1.7">' + toMultilineHtml(hand.desc) + '</div></div>';
  }
  if (hand.lesson) {
    html += '<div style="background:rgba(212,175,55,.08);border:1px solid rgba(212,175,55,.18);border-radius:12px;padding:.9rem 1rem"><div style="font-family:var(--mono);font-size:9px;letter-spacing:.12em;color:var(--gold);text-transform:uppercase;margin-bottom:.35rem">Lesson / Note</div><div style="font-size:13px;color:var(--ink);line-height:1.7">' + toMultilineHtml(hand.lesson) + '</div></div>';
  }
  html += '<div class="surface-actions" style="margin-top:1rem"><button class="sec-action primary" onclick="openPracticeFromHand('+hand.id+')">CREATE PRACTICE DRILL</button></div>';
  if (!hand.desc && !hand.lesson) {
    html += '<div style="background:rgba(255,255,255,.03);border:1px solid var(--rim);border-radius:12px;padding:.9rem 1rem;font-family:var(--mono);font-size:11px;color:var(--wa-45)">No extra note was saved for this hand.</div>';
  }
  return html;
}

function openHandReplay(id) {
  var hand = hands.find(function(item) { return item.id === id; });
  if (!hand) return;
  var titleEl = document.getElementById('hr-title');
  var bodyEl = document.getElementById('hr-body');
  if (!titleEl || !bodyEl) return;
  titleEl.textContent = hand.title || 'Hand Replay';
  bodyEl.innerHTML = buildHandReplayHtml(hand);
  openModal('modal-hand-replay');
}

function resetHandReplayFields(prefix) {
  [
    prefix + 'hero-pos',
    prefix + 'villain-pos',
    prefix + 'stacks',
    prefix + 'board',
    prefix + 'preflop',
    prefix + 'flop',
    prefix + 'turn',
    prefix + 'river'
  ].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.value = '';
  });
}

function prepareNewHandForm(context) {
  _editingHandId = null;
  setHandModalTitle('Log Notable Hand');
  var opts = context || {};
  var sessionLinkEl = document.getElementById('h-session-link');
  var sessionLabelEl = document.getElementById('h-session');
  var pendingKeyEl = document.getElementById('h-pending-session-key');
  var resultEl = document.getElementById('h-result');
  var titleEl = document.getElementById('h-title');
  var descEl = document.getElementById('h-desc');
  var lessonEl = document.getElementById('h-lesson');

  if (titleEl) titleEl.value = '';
  if (descEl) descEl.value = '';
  if (lessonEl) lessonEl.value = '';
  if (resultEl) resultEl.value = opts.result || 'lost';
  setHandFormTags(opts.tags);
  setHandMarkerNote(null);
  resetHandReplayFields('h-');

  if (sessionLinkEl) sessionLinkEl.value = opts.sessionId ? String(opts.sessionId) : '';
  if (sessionLabelEl) sessionLabelEl.value = opts.sessionLabel || '';
  if (pendingKeyEl) pendingKeyEl.value = opts.pendingSessionKey || '';
}

function openNewHandModal() {
  prepareNewHandForm({
    sessionId: 0,
    sessionLabel: '',
    pendingSessionKey: '',
    result: 'lost'
  });
  openModal('modal-hand');
}

function addHand() {
  var sessionLink = document.getElementById('h-session-link');
  var sessionId = sessionLink ? parseInt(sessionLink.value, 10) || 0 : 0;
  var pendingKeyEl = document.getElementById('h-pending-session-key');
  var pendingKey = pendingKeyEl ? pendingKeyEl.value || '' : '';
  var sessionLabel = '';
  if (sessionId) {
    var linked = sessions.find(function(s) { return s.id === sessionId; });
    if (linked) sessionLabel = linked.name + ' — ' + linked.date;
  }
  if (_editingHandId) {
    var existing = hands.find(function(x) { return x.id === _editingHandId; });
    if (!existing) { _editingHandId = null; return; }
    existing.sessionId = sessionId;
    existing.session = sessionLabel || document.getElementById('h-session').value || existing.session;
    existing.pendingSessionKey = sessionId ? '' : (pendingKeyEl ? pendingKeyEl.value || '' : '');
    existing.title = document.getElementById('h-title').value || 'Hand';
    existing.desc = document.getElementById('h-desc').value || '';
    existing.lesson = document.getElementById('h-lesson').value || '';
    existing.result = document.getElementById('h-result').value;
    if (window.PokerHQMarkers) window.PokerHQMarkers.finishHand(existing, _handFormTags);   // tags kept, "needs details" cleared
    var editedReplay = collectReplayFields('h-');
    if (editedReplay) existing.replay = editedReplay;
    else delete existing.replay;
    save('hands', hands);
    _editingHandId = null;
    setHandModalTitle('Log Notable Hand');
    closeModal('modal-hand');
    populateSessionDropdowns();
    renderHands();
    renderActiveSessionSurface();
    return;
  }
  var h = {
    id: Date.now(),
    sessionId: sessionId,
    session: sessionLabel || document.getElementById('h-session').value || new Date().toLocaleDateString(),
    title: document.getElementById('h-title').value || 'Hand',
    desc: document.getElementById('h-desc').value || '',
    lesson: document.getElementById('h-lesson').value || '',
    result: document.getElementById('h-result').value,
    pendingSessionKey: sessionId ? '' : pendingKey
  };
  if (_handFormTags.length) h.tags = _handFormTags.slice();
  var replay = collectReplayFields('h-');
  if (replay) h.replay = replay;
  window.hands.unshift(h);
  hands = window.hands;
  save('hands', hands);
  closeModal('modal-hand');
  if (pendingKeyEl) pendingKeyEl.value = '';
  populateSessionDropdowns();
  renderHands();
  renderActiveSessionSurface();
}

function deleteHand(id) {
  var idx = hands.findIndex(function(x) { return x.id === id; });
  if (idx === -1) return;
  var removed = hands[idx];
  hands = hands.filter(function(x) { return x.id !== id; });
  window.hands = hands;
  save('hands', hands);
  renderHands();
  if (typeof renderActiveSessionSurface === 'function') renderActiveSessionSurface();
  if (typeof showUndoToast === 'function') showUndoToast('Hand deleted: ' + (removed.title || ''), function() {
    hands.splice(Math.min(idx, hands.length), 0, removed);
    window.hands = hands;
    save('hands', hands);
    renderHands();
  });
}

function renderHands() {
  var el = document.getElementById('hand-list');
  if (!el) return;
  var M = window.PokerHQMarkers;
  var filterEl = document.getElementById('hand-session-filter');
  var filterVal = filterEl ? parseInt(filterEl.value, 10) || 0 : 0;
  var inSession = filterVal ? hands.filter(function(h) { return h.sessionId === filterVal; }) : hands;
  if (typeof renderHandTagBar === 'function') renderHandTagBar(inSession);
  var filtered = M ? M.filterHands(inSession, { tag: _handTagFilter }) : inSession;
  var countEl = document.getElementById('hand-count');
  if (countEl) countEl.textContent = filtered.length + ' hand' + (filtered.length !== 1 ? 's' : '');
  if (!filtered.length) {
    el.innerHTML = '<div style="padding:3rem;text-align:center;color:var(--wa-20);font-family:var(--mono);font-size:13px">' +
      (_handTagFilter && inSession.length ? 'No hands match this tag. <button class="sec-action" style="margin-left:.5rem" onclick="setHandTagFilter(_handTagFilter)">SHOW ALL</button>' : (filterVal ? 'No hands linked to this session yet.' : 'No hands logged yet. Capture a hand manually or turn a voice memo into a structured review.')) + '</div>';
    return;
  }
  el.innerHTML = filtered.map(function(h) {
    var resultMeta = getHandResultMeta(h.result);
    var unfinished = M && !M.isFinished(h);
    var linkedSession = h.sessionId ? sessions.find(function(s) { return s.id === h.sessionId; }) : null;
    var sessionBadge = linkedSession ? '<span style="font-family:var(--mono);font-size:9px;background:var(--gold-dim);color:var(--gold);border:1px solid rgba(201,168,76,.25);border-radius:20px;padding:2px 7px;margin-left:.4rem">' + esc(linkedSession.name) + '</span>' : '';
    var finishBtn = unfinished ? '<button class="sec-action primary" style="padding:.32rem .7rem;font-size:10px" onclick="event.stopPropagation();editHand(' + h.id + ')">FINISH ↗</button>' : '';
    return '<div class="hand-card' + (unfinished ? ' unfinished' : '') + '"><div class="hand-top"><div style="flex:1"><div class="hand-meta">' + esc(h.session) + sessionBadge + '</div><div class="hand-title">' + esc(h.title) + '</div>' + handTagChipsHtml(h) + handMarkerMetaHtml(h) + '</div><div style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;justify-content:flex-end">' + finishBtn + '<button class="sec-action" style="padding:.32rem .7rem;font-size:10px" onclick="event.stopPropagation();editHand(' + h.id + ')">EDIT</button><button class="sec-action" style="padding:.32rem .7rem;font-size:10px" onclick="event.stopPropagation();openHandReplay(' + h.id + ')">REPLAY</button><span class="hand-result ' + resultMeta.className + '">' + resultMeta.label + '</span><button class="del-btn" onclick="event.stopPropagation();deleteHand(' + h.id + ')">✕</button></div></div>' + (h.desc ? '<div class="hand-body">' + esc(h.desc) + '</div>' : '') + (h.lesson ? '<div style="margin-top:.6rem;font-size:11px;color:var(--gold);font-family:var(--mono)">💡 ' + esc(h.lesson) + '</div>' : '') + '</div>';
  }).join('');
}

var ANTHROPIC_KEY_LOCAL_STORAGE = 'pokerhq_anthropic_key';

function getStoredAnthropicKey() {
  var fromStore = typeof loadLocalOnly === 'function' ? loadLocalOnly(ANTHROPIC_KEY_LOCAL_STORAGE, '') : '';
  if (fromStore) return fromStore;
  var cfg = window.PokerHQAI || window.pokerhqAI || {};
  return cfg.apiKey || cfg.anthropicApiKey || '';
}

function setStoredAnthropicKey(key) {
  if (typeof saveLocalOnly === 'function') saveLocalOnly(ANTHROPIC_KEY_LOCAL_STORAGE, key || null);
}

var OPENAI_KEY_LOCAL_STORAGE = 'pokerhq_openai_key';

function getStoredOpenAIKey() {
  return (typeof loadLocalOnly === 'function' ? loadLocalOnly(OPENAI_KEY_LOCAL_STORAGE, '') : '') || '';
}

function setStoredOpenAIKey(key) {
  if (typeof saveLocalOnly === 'function') saveLocalOnly(OPENAI_KEY_LOCAL_STORAGE, key || null);
}

var TRANSCRIBE_MODEL_LOCAL_STORAGE = 'pokerhq_transcribe_model';
var DEFAULT_TRANSCRIBE_MODEL = 'gpt-4o-mini-transcribe';
var TRANSCRIBE_MODEL_OPTIONS = ['gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1'];

// Biases the transcriber toward poker vocabulary so jargon and card names
// come through correctly. Supported on whisper-1 and the gpt-4o-transcribe models.
var TRANSCRIBE_PROMPT = "Texas Hold'em tournament poker hand recap. Likely terms: preflop, flop, turn, river, big blind, small blind, button, cutoff, hijack, under the gun, UTG, open, limp, three-bet, four-bet, check-raise, continuation bet, c-bet, all-in, shove, fold, call, pocket aces, pocket kings, pocket queens, ace-king, king-queen suited, offsuit, top pair, top kicker, overpair, set, two pair, flush draw, gutshot, nut flush, full house, bubble, ITM, ICM, final table, stack, big blinds, pot odds, runner-runner. Venues: Solaire, Okada, PokerStars Manila, APPT. Currency: pesos.";

function getTranscribeModel() {
  var stored = typeof loadLocalOnly === 'function' ? loadLocalOnly(TRANSCRIBE_MODEL_LOCAL_STORAGE, '') : '';
  return TRANSCRIBE_MODEL_OPTIONS.indexOf(stored) !== -1 ? stored : DEFAULT_TRANSCRIBE_MODEL;
}

function setTranscribeModel(model) {
  if (typeof saveLocalOnly === 'function') saveLocalOnly(TRANSCRIBE_MODEL_LOCAL_STORAGE, model || null);
}

function onTranscribeModelChange() {
  var sel = document.getElementById('ai-transcribe-model');
  if (sel) setTranscribeModel(sel.value);
}

function refreshVoiceKeyRow() {
  var input = document.getElementById('voice-api-key');
  var tip = document.getElementById('voice-key-tip');
  if (!input) return;
  var hasKey = !!getStoredAnthropicKey();
  input.placeholder = hasKey ? 'Key saved on this device — paste a new key to replace' : 'sk-ant-...';
  if (tip) tip.textContent = hasKey
    ? "A key is saved in this device's local storage only — never synced. Paste a new one to replace it."
    : "Stored only in this device's local storage — never synced. Create a key at console.anthropic.com.";
}

// ── AI SETTINGS PANEL ──
function maskAnthropicKey(key) {
  var k = String(key || '');
  if (k.length < 12) return '••••••';
  return k.slice(0, 7) + '…' + k.slice(-4);
}

function renderAiSettings() {
  var statusEl = document.getElementById('ai-key-status');
  var clearBtn = document.getElementById('ai-key-clear-btn');
  if (!statusEl) return;
  var key = getStoredAnthropicKey();
  if (key) {
    statusEl.innerHTML = '<span style="color:var(--green)">✓ Key saved on this device</span> · <span class="ai-mask">' + esc(maskAnthropicKey(key)) + '</span>';
    if (clearBtn) clearBtn.style.display = '';
  } else {
    statusEl.innerHTML = window.__pokerhqAuthUid && typeof window.pokerhqAiCall === 'function'
      ? '<span class="ai-muted">○ No key on this device — using keyless access through your signed-in account</span>'
      : '<span class="ai-muted">○ No key set — structuring &amp; debriefs disabled</span>';
    if (clearBtn) clearBtn.style.display = 'none';
  }
  var oaStatus = document.getElementById('ai-openai-status');
  var oaClear = document.getElementById('ai-openai-clear-btn');
  if (oaStatus) {
    var oaKey = getStoredOpenAIKey();
    if (oaKey) {
      oaStatus.innerHTML = '<span style="color:var(--green)">✓ Key saved on this device</span> · <span class="ai-mask">' + esc(maskAnthropicKey(oaKey)) + '</span>';
      if (oaClear) oaClear.style.display = '';
    } else {
      oaStatus.innerHTML = hasOpenAIProxyAccess()
        ? '<span class="ai-muted">○ No key on this device — using keyless access through your signed-in account</span>'
        : '<span class="ai-muted">○ No key set — voice recording &amp; calendar research disabled</span>';
      if (oaClear) oaClear.style.display = 'none';
    }
  }
  // On the closed panel: is there anything to set up?
  var state = document.getElementById('ai-settings-state');
  if (state) {
    var claude = hasAnthropicAccess(), openai = !!getStoredOpenAIKey() || hasOpenAIProxyAccess();
    state.textContent = claude && openai ? ' · ready' : claude ? ' · OpenAI key needed for voice & calendar research'
      : openai ? ' · Anthropic key needed for hands, debriefs & research' : ' · no keys set';
  }
  var modelSel = document.getElementById('ai-transcribe-model');
  if (modelSel) modelSel.value = getTranscribeModel();
}

function setAiTestResult(message, kind, elId) {
  var el = document.getElementById(elId || 'ai-key-test-result');
  if (!el) return;
  if (!message) { el.style.display = 'none'; el.textContent = ''; return; }
  var color = kind === 'ok' ? 'var(--green)' : kind === 'error' ? 'var(--red)' : 'rgba(255,255,255,.5)';
  el.style.display = 'block';
  el.style.color = color;
  el.textContent = message;
}

function saveAiKeyFromSettings() {
  var input = document.getElementById('ai-key-input');
  if (!input) return;
  var typed = input.value.trim();
  if (!typed) {
    setAiTestResult('Paste a key first.', 'error');
    return;
  }
  setStoredAnthropicKey(typed);
  input.value = '';
  setAiTestResult('', null);
  renderAiSettings();
  refreshVoiceKeyRow();
  if (typeof showUndoToast === 'function') {
    // Reuse the toast surface as a lightweight confirmation (no undo action needed).
  }
  setAiTestResult('Key saved on this device. Tip: run Test Connection to confirm it works.', 'muted');
}

function clearAiKey() {
  setStoredAnthropicKey(null);
  var input = document.getElementById('ai-key-input');
  if (input) input.value = '';
  setAiTestResult('Key cleared from this device.', 'muted');
  renderAiSettings();
  refreshVoiceKeyRow();
}

async function testAiKey() {
  // Use a key just typed (unsaved) if present, otherwise the stored one.
  var input = document.getElementById('ai-key-input');
  var typed = input ? input.value.trim() : '';
  var key = typed || getStoredAnthropicKey();
  if (!key) {
    setAiTestResult('No key to test — paste one above first.', 'error');
    return;
  }
  setAiTestResult('Testing connection…', 'muted');
  try {
    // GET /v1/models validates the key without spending any tokens.
    var res = await fetch('https://api.anthropic.com/v1/models?limit=1', {
      method: 'GET',
      headers: {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true'
      }
    });
    if (res.ok) {
      if (typed) { setStoredAnthropicKey(typed); if (input) input.value = ''; renderAiSettings(); refreshVoiceKeyRow(); }
      setAiTestResult('✓ Connection works — AI features are ready.', 'ok');
    } else if (res.status === 401) {
      setAiTestResult('✗ Key rejected (401). Check the key and try again.', 'error');
    } else {
      setAiTestResult('✗ Anthropic API error (' + res.status + ').', 'error');
    }
  } catch (e) {
    setAiTestResult('✗ Could not reach Anthropic: ' + e.message, 'error');
  }
}

function saveOpenAIKeyFromSettings() {
  var input = document.getElementById('ai-openai-input');
  if (!input) return;
  var typed = input.value.trim();
  if (!typed) { setAiTestResult('Paste a key first.', 'error', 'ai-openai-test-result'); return; }
  setStoredOpenAIKey(typed);
  input.value = '';
  renderAiSettings();
  setAiTestResult('Key saved on this device. Tip: run Test Connection to confirm it works.', 'muted', 'ai-openai-test-result');
}

function clearOpenAIKey() {
  setStoredOpenAIKey(null);
  var input = document.getElementById('ai-openai-input');
  if (input) input.value = '';
  renderAiSettings();
  setAiTestResult('Key cleared from this device.', 'muted', 'ai-openai-test-result');
}

async function testOpenAIKey() {
  var input = document.getElementById('ai-openai-input');
  var typed = input ? input.value.trim() : '';
  var key = typed || getStoredOpenAIKey();
  if (!key && hasOpenAIProxyAccess()) {
    setAiTestResult('Testing keyless connection…', 'muted', 'ai-openai-test-result');
    var proxied = await callOpenAIProxy({ kind: 'ping' }, 30000, 'The server did not answer in time.');
    if (proxied.ok) setAiTestResult('✓ Keyless access works — voice recording and calendar research are ready.', 'ok', 'ai-openai-test-result');
    else setAiTestResult('✗ ' + (await getOpenAIErrorMessage(proxied, 'Keyless access failed')), 'error', 'ai-openai-test-result');
    return;
  }
  if (!key) { setAiTestResult('No key to test — paste one above first.', 'error', 'ai-openai-test-result'); return; }
  setAiTestResult('Testing connection…', 'muted', 'ai-openai-test-result');
  try {
    // GET /v1/models validates the key without spending anything.
    var res = await fetch('https://api.openai.com/v1/models', {
      method: 'GET',
      headers: { 'Authorization': 'Bearer ' + key }
    });
    if (res.ok) {
      if (typed) { setStoredOpenAIKey(typed); if (input) input.value = ''; renderAiSettings(); }
      setAiTestResult('✓ Connection works — voice recording and calendar research are ready.', 'ok', 'ai-openai-test-result');
    } else if (res.status === 401) {
      setAiTestResult('✗ Key rejected (401). Check the key and try again.', 'error', 'ai-openai-test-result');
    } else {
      setAiTestResult('✗ OpenAI API error (' + res.status + ').', 'error', 'ai-openai-test-result');
    }
  } catch (e) {
    setAiTestResult('✗ Could not reach OpenAI: ' + e.message, 'error', 'ai-openai-test-result');
  }
}

// ── IN-APP VOICE RECORDING (mic → OpenAI Whisper) ──
var _voiceMediaRecorder = null;
var _voiceChunks = [];
var _voiceStream = null;

function pickVoiceAudioMime() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  var candidates = ['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg'];
  for (var i = 0; i < candidates.length; i++) {
    if (MediaRecorder.isTypeSupported(candidates[i])) return candidates[i];
  }
  return '';
}

function voiceRecordingSupported() {
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && typeof MediaRecorder !== 'undefined');
}

function setVoiceRecordUi(state, message) {
  var btn = document.getElementById('voice-record-btn');
  var status = document.getElementById('voice-record-status');
  if (btn) {
    if (state === 'recording') {
      btn.classList.add('recording');
      btn.innerHTML = '⏹ STOP &amp; TRANSCRIBE';
    } else {
      btn.classList.remove('recording');
      btn.innerHTML = '🎤 RECORD';
    }
    btn.disabled = state === 'transcribing';
  }
  if (status) {
    status.textContent = message || '';
    status.style.display = message ? 'inline' : 'none';
  }
}

function stopVoiceTracks() {
  if (_voiceStream) {
    _voiceStream.getTracks().forEach(function(t) { try { t.stop(); } catch (e) {} });
    _voiceStream = null;
  }
}

function cancelVoiceRecording() {
  if (_voiceMediaRecorder && _voiceMediaRecorder.state === 'recording') {
    _voiceMediaRecorder.onstop = function() { stopVoiceTracks(); };
    try { _voiceMediaRecorder.stop(); } catch (e) {}
  }
  _voiceMediaRecorder = null;
  _voiceChunks = [];
  stopVoiceTracks();
  setVoiceRecordUi('idle', '');
}

async function toggleVoiceRecording() {
  var errEl = document.getElementById('voice-error');
  if (_voiceMediaRecorder && _voiceMediaRecorder.state === 'recording') {
    setVoiceRecordUi('transcribing', 'Finishing…');
    try { _voiceMediaRecorder.stop(); } catch (e) {}
    return;
  }
  if (!voiceRecordingSupported()) {
    errEl.textContent = 'Recording is not supported in this browser. Paste a transcript instead.';
    errEl.style.display = 'block';
    return;
  }
  if (!hasOpenAIResponsesAccess()) {
    errEl.textContent = 'Sign in with the owner account, or add your OpenAI key — IMPROVE → Strategy → AI Assistant → OpenAI (Whisper).';
    errEl.style.display = 'block';
    return;
  }
  errEl.style.display = 'none';
  try {
    _voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch (e) {
    errEl.textContent = 'Microphone access was blocked. Allow the mic for this site and try again.';
    errEl.style.display = 'block';
    return;
  }
  _voiceChunks = [];
  var mime = pickVoiceAudioMime();
  try {
    _voiceMediaRecorder = mime ? new MediaRecorder(_voiceStream, { mimeType: mime }) : new MediaRecorder(_voiceStream);
  } catch (e) {
    _voiceMediaRecorder = new MediaRecorder(_voiceStream);
  }
  _voiceMediaRecorder.ondataavailable = function(e) { if (e.data && e.data.size) _voiceChunks.push(e.data); };
  _voiceMediaRecorder.onstop = function() { stopVoiceTracks(); transcribeVoiceRecording(); };
  _voiceMediaRecorder.start();
  setVoiceRecordUi('recording', '● Listening — tap stop when done');
}

async function transcribeVoiceRecording() {
  var errEl = document.getElementById('voice-error');
  var recorder = _voiceMediaRecorder;
  _voiceMediaRecorder = null;
  if (!hasOpenAIResponsesAccess()) { setVoiceRecordUi('idle', ''); return; }
  var type = (recorder && recorder.mimeType) || pickVoiceAudioMime() || 'audio/webm';
  var blob = new Blob(_voiceChunks, { type: type });
  _voiceChunks = [];
  if (!blob.size) {
    setVoiceRecordUi('idle', '');
    errEl.textContent = 'No audio was captured — try recording again.';
    errEl.style.display = 'block';
    return;
  }
  setVoiceRecordUi('transcribing', 'Transcribing with Whisper…');
  try {
    var ext = type.indexOf('mp4') !== -1 ? 'mp4' : type.indexOf('ogg') !== -1 ? 'ogg' : type.indexOf('mpeg') !== -1 ? 'mp3' : 'webm';
    var model = getTranscribeModel();
    var res = await callOpenAITranscription(blob, 'recording.' + ext, model, TRANSCRIBE_PROMPT);
    if (!res.ok) {
      if (res.status === 401) throw new Error('OpenAI key was rejected (401) — re-check it in AI Assistant settings, or sign in for keyless access');
      throw new Error(await getOpenAIErrorMessage(res, 'Whisper error'));
    }
    var data = await res.json();
    var text = (data.text || '').trim();
    var ta = document.getElementById('voice-transcript');
    if (text) ta.value = ta.value.trim() ? (ta.value.trim() + ' ' + text) : text;
    var modelLabel = model.replace('-transcribe', '');
    setVoiceRecordUi('idle', text ? ('Transcribed ✓ (' + modelLabel + ') — review, then Structure with AI') : 'No speech detected');
  } catch (e) {
    setVoiceRecordUi('idle', '');
    errEl.textContent = 'Could not transcribe: ' + e.message + '. Try again or paste a transcript.';
    errEl.style.display = 'block';
  }
}

function resolveVoiceApiKey() {
  var input = document.getElementById('voice-api-key');
  var typed = input ? input.value.trim() : '';
  if (typed) {
    setStoredAnthropicKey(typed);
    if (input) input.value = '';
    refreshVoiceKeyRow();
    return typed;
  }
  return getStoredAnthropicKey();
}

function clearVoiceModal() {
  cancelVoiceRecording();
  document.getElementById('voice-transcript').value = '';
  document.getElementById('voice-result').style.display = 'none';
  document.getElementById('voice-save-btn').style.display = 'none';
  document.getElementById('voice-structure-btn').style.display = 'inline-flex';
  document.getElementById('voice-error').style.display = 'none';
  document.getElementById('voice-loading').style.display = 'none';
  refreshVoiceKeyRow();
}

var HAND_STRUCTURE_SCHEMA = {
  type: 'object',
  properties: {
    result: { type: 'string', enum: ['won', 'lost', 'fold'], description: 'Outcome of the hand for Bob.' },
    title: { type: 'string', description: 'Concise 8-10 word summary of the hand situation.' },
    desc: { type: 'string', description: 'Full hand description with positions, actions, board, and reasoning.' },
    lesson: { type: 'string', description: 'One specific lesson learned from this hand.' }
  },
  required: ['result', 'title', 'desc', 'lesson'],
  additionalProperties: false
};

async function structureHand() {
  var transcript = document.getElementById('voice-transcript').value.trim();
  if (!transcript) {
    alert('Paste a voice transcript first.');
    return;
  }

  var errEl = document.getElementById('voice-error');
  var apiKey = resolveVoiceApiKey();
  if (!apiKey && !hasAnthropicAccess()) {
    errEl.textContent = 'Add your Anthropic API key above first — it stays on this device only.';
    errEl.style.display = 'block';
    var keyInput = document.getElementById('voice-api-key');
    if (keyInput) keyInput.focus();
    return;
  }

  document.getElementById('voice-loading').style.display = 'block';
  document.getElementById('voice-structure-btn').style.display = 'none';
  errEl.style.display = 'none';
  document.getElementById('voice-result').style.display = 'none';

  try {
    var response = await callAnthropicMessages({
      model: 'claude-sonnet-4-6',
      max_tokens: 1000,
      output_config: { format: { type: 'json_schema', schema: HAND_STRUCTURE_SCHEMA } },
      messages: [{
        role: 'user',
        content: 'You are a poker hand log structurer. Convert this voice transcript into a structured poker hand log, capturing positions, actions, board, and reasoning, and identifying one specific lesson from the hand. Transcript: ' + transcript
      }]
    });
    if (!response.ok) {
      if (response.status === 401) {
        setStoredAnthropicKey(null);
        refreshVoiceKeyRow();
        throw new Error('API key was rejected (401) — paste a valid key and try again');
      }
      throw new Error(await getAnthropicErrorMessage(response, 'Claude API error'));
    }
    var data = await response.json();
    var text = (data.content || []).map(function(c) { return c.text || ''; }).join('');
    var parsed = JSON.parse(text);

    document.getElementById('vr-result').value = parsed.result || 'lost';
    document.getElementById('vr-title').value = parsed.title || '';
    document.getElementById('vr-desc').value = parsed.desc || '';
    document.getElementById('vr-lesson').value = parsed.lesson || '';
    document.getElementById('voice-result').style.display = 'block';
    document.getElementById('voice-save-btn').style.display = 'inline-flex';
  } catch (e) {
    errEl.textContent = 'Could not structure hand: ' + e.message + '. Try again or log manually.';
    errEl.style.display = 'block';
    document.getElementById('voice-structure-btn').style.display = 'inline-flex';
  }
  document.getElementById('voice-loading').style.display = 'none';
}

function saveVoiceHand() {
  var sessionLink = document.getElementById('voice-session-link');
  var sessionId = sessionLink ? parseInt(sessionLink.value, 10) || 0 : 0;
  var sessionLabel = '';
  var pendingKey = '';
  if (sessionId) {
    var linked = sessions.find(function(s) { return s.id === sessionId; });
    if (linked) sessionLabel = linked.name + ' — ' + linked.date;
  } else if (_activeSessionDraft && _activeSessionDraft.key) {
    pendingKey = _activeSessionDraft.key;
    sessionLabel = getActiveSessionLabel() || new Date().toLocaleDateString('en-PH');
  }
  var h = {
    id: Date.now(),
    sessionId: sessionId,
    session: sessionLabel || new Date().toLocaleDateString('en-PH'),
    title: document.getElementById('vr-title').value || 'Hand',
    desc: document.getElementById('vr-desc').value || '',
    lesson: document.getElementById('vr-lesson').value || '',
    result: document.getElementById('vr-result').value,
    source: 'voice',
    pendingSessionKey: sessionId ? '' : pendingKey
  };
  window.hands.unshift(h);
  hands = window.hands;
  save('hands', hands);
  closeModal('modal-voice');
  clearVoiceModal();
  populateSessionDropdowns();
  renderHands();
  renderActiveSessionSurface();
}
