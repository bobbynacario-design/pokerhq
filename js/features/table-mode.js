// Table Mode: one full-screen, large-type view of a running session (level clock, stack in big blinds,
// hand markers, stack history). It shows and changes the same draft as the session card, through the
// same functions. The page elements in #modal-table never get replaced, only their text: a cloud update
// or a clock tick can't take away a box that is being typed in or a button that is being tapped.

var _tmTicker = null;
var _tmEditing = '';      // '' | 'chips' | 'bigBlind': what the number box is asking for
var _tmDrawn = '';        // what the stack history was last drawn from

function tmEl(id) { return document.getElementById('tm-' + id); }
function tmText(id, text) { var el = tmEl(id); if (el && el.textContent !== text) el.textContent = text; }
function tmShow(id, on) { var el = tmEl(id); if (el && el.hidden === !!on) el.hidden = !on; }
function tableModeIsOpen() { var el = document.getElementById('modal-table'); return !!el && el.classList.contains('open'); }

function openTableMode() {
  if (!_activeSessionDraft) ensureActiveSessionDraft({ date: todayLocal() });
  tmEl('markers').innerHTML = markerButtonsHtml();
  _tmDrawn = '';
  tmCloseEditor();
  openModal('modal-table');
  document.querySelector('#modal-table .modal').scrollTop = 0;
  refreshTableMode();
  clearInterval(_tmTicker);
  _tmTicker = setInterval(refreshTableMode, 1000);
}

function closeTableMode() { dismissModal('modal-table'); }

// Runs however Table Mode is closed (CLOSE, Esc, Back). The card behind it may have been redrawn, so
// focus goes to its current button.
function tableModeClosed() {
  clearInterval(_tmTicker);
  _tmTicker = null;
  setTimeout(function() {
    var button = document.querySelector('.page.active .tm-open');
    if (button && document.activeElement === document.body) button.focus({ preventScroll: true });
  }, 0);
}

function tmAgo(ms) {
  var min = Math.floor(Math.max(0, ms) / 60000);
  return min < 1 ? 'just now' : min < 60 ? min + ' min ago' : Math.floor(min / 60) + 'h ' + (min % 60) + 'm ago';
}

function refreshTableMode() {
  if (!tableModeIsOpen()) return;
  var d = _activeSessionDraft;
  if (!d) { closeTableMode(); return; }   // the session was ended or logged
  var c = d.liveClock || {}, snap = PokerHQLiveClock.snapshot(d.liveClock, Date.now());
  var log = d.stackLog || [], last = log[log.length - 1], level = c.level || 1, elapsed = liveElapsedMs();

  tmText('name', d.name || 'Active session');
  tmText('played', elapsed === null ? 'Session clock not started' : 'Played ' + PokerHQMarkers.formatElapsed(elapsed) + (_timerInterval ? '' : ' · paused'));
  var timer = _timerInterval ? 'PAUSE' : elapsed === null ? 'START' : 'RESUME';
  if (tmEl('timer').textContent !== timer || !tmEl('timer').hasAttribute('aria-label')) tmEl('timer').setAttribute('aria-label', timer + ' session clock');
  tmText('timer', timer);

  var seconds = Math.ceil((d.liveClock ? snap.remaining : 1800000) / 1000);
  tmText('level', 'Level ' + level);
  tmText('clock', Math.floor(seconds / 60) + ':' + pad(seconds % 60));
  tmText('level-note', c.started && snap.levelDue ? 'Level complete' : c.running ? 'left in this level' : c.started ? 'Level clock paused' : 'Level clock not started');
  tmEl('level-panel').classList.toggle('due', !!c.started && snap.levelDue);
  tmText('clock-toggle', c.running ? 'PAUSE LEVEL' : c.started ? 'RESUME LEVEL' : 'START LEVEL');
  tmText('blind', c.bigBlind > 0 ? 'Big blind ' + c.bigBlind.toLocaleString() : 'Set the big blind');
  tmText('blind-note', liveBlindIsOld(c) ? 'From level ' + c.blindLevel + '. Tap to update it.' : '');
  tmShow('break', !!c.started && snap.breakDue);

  var chips = c.chips > 0 ? c.chips : 0, newBullet = chips && last && (d.bullets || 1) > last.bullet;
  var big = !chips ? 'Add your stack' : c.bigBlind > 0 ? (snap.bb >= 100 ? Math.round(snap.bb) : snap.bb).toLocaleString() + ' BB' : chips >= 1e6 ? Math.round(chips / 1e4) / 100 + 'M' : chips.toLocaleString();
  tmText('stack', big);
  tmEl('stack').classList.toggle('empty', !chips);
  tmEl('stack').classList.toggle('long', big.length > 7);
  tmText('stack-sub', !chips ? 'Type your chip count to start the history.' :
    (c.bigBlind > 0 ? chips.toLocaleString() + ' chips' : (chips >= 1e6 ? chips.toLocaleString() + ' chips' : 'chips') + ' · set the big blind to see BB') + (last && last.chips === chips ? ' · ' + tmAgo(Date.now() - last.at) : ''));
  var trend = PokerHQStackLog.trend(log);
  tmText('trend', newBullet ? 'This is your last bullet’s stack. Update it.' :
    !trend || !chips ? '' : (trend.change > 0 ? '▲ +' : trend.change < 0 ? '▼ −' : 'No change') + (trend.change ? Math.abs(trend.change).toLocaleString() + ' ' + trend.unit : '') + ' over ' + playedSpan(trend.overMs));
  tmText('chips-btn', chips ? 'UPDATE STACK' : 'ADD STACK');

  var marked = d.key ? hands.filter(function(h) { return h.marker && h.pendingSessionKey === d.key; }) : [];
  tmText('marked', marked.length ? marked.length + (marked.length === 1 ? ' hand' : ' hands') + ' marked. Finish them later from Play or the Inbox.' : 'Saved with your stack and the time. Fill in the details later.');
  tmText('finish', typeof mdActive === 'function' && mdActive() ? 'SAVE DAY' : 'LOG RESULT');

  [['level', level], ['minutes', c.minutes || 30], ['breakMinutes', c.breakMinutes || 60]].forEach(function(f) {
    var box = tmEl('set-' + f[0]);
    if (box && box !== document.activeElement && box.value !== String(f[1])) box.value = f[1];
  });

  // The chart and list change only when an entry or marker does, not every second.
  var state = JSON.stringify([log, marked.map(function(h) { return h.id; })]);
  if (state === _tmDrawn) return;
  _tmDrawn = state;
  tmShow('history', log.length || marked.some(function(h) { return h.marker.stack; }));
  tmEl('chart').innerHTML = stackChartHtml(PokerHQJourney.build({ stackLog: log }, marked));
  tmText('list-title', 'Stack updates (' + log.length + ')');
  tmShow('list-wrap', log.length);
  tmEl('list').innerHTML = log.slice().reverse().map(function(e) {
    var bb = PokerHQStackLog.bb(e), time = playedSpan(e.elapsedMs);
    return '<li><span>' + time + ' in · ' + e.chips.toLocaleString() + (bb === null ? ' chips' : ' · ' + bb.toLocaleString() + ' BB') + ' · L' + esc(e.level) + (e.bullet > 1 ? ' · bullet ' + esc(e.bullet) : '') + '</span>' +
      '<button type="button" class="sec-action" onclick="removeStackEntry(' + Number(e.at) + ')" aria-label="Remove the update at ' + time + '">REMOVE</button></li>';
  }).join('');
}

// ── the number box, for the stack and the big blind ──
function tmEdit(what) {
  var c = ensureLiveClock(), value = c[what];
  _tmEditing = what;
  tmText('edit-label', what === 'chips' ? 'Your stack in chips' : 'Big blind for level ' + c.level);
  tmText('edit-hint', what === 'chips' ? 'Whole chips. For 52,500 you can type 52.5 and tap ×1,000.' : value > 0 ? 'It was ' + value.toLocaleString() + '.' : 'The larger of the two blinds, in chips.');
  tmText('edit-error', '');
  tmEl('edit-value').value = '';
  tmEl('edit-value').placeholder = value > 0 ? value.toLocaleString() : '';
  tmShow('editor', true);
  document.querySelector('#modal-table .modal').scrollTop = 0;   // above the phone's keyboard
  tmEl('edit-value').focus({ preventScroll: true });
}

function tmCloseEditor() { _tmEditing = ''; tmShow('editor', false); }

function tmTimesThousand() {
  var box = tmEl('edit-value'), chips = PokerHQStackLog.parseChips(box.value.trim() + 'k');
  if (chips === null) tmText('edit-error', 'Type a number first, for example 52.5.');
  else { box.value = chips.toLocaleString('en-US'); tmText('edit-error', ''); }
  box.focus({ preventScroll: true });
}

function tmSaveEdit() {
  var what = _tmEditing, value = PokerHQStackLog.parseChips(tmEl('edit-value').value);
  if (!what) return;
  if (value === null) { tmText('edit-error', 'Type whole chips, for example 52,500.'); tmEl('edit-value').focus({ preventScroll: true }); return; }
  var before = liveClockState();
  tmCloseEditor();
  setLiveClockField(what, value);
  persistActiveSessionDraft();
  var c = _activeSessionDraft.liveClock, bb = PokerHQLiveClock.snapshot(c, Date.now()).bb;
  showUndoToast((what === 'chips' ? 'Stack: ' : 'Big blind: ') + value.toLocaleString() + (what === 'chips' && bb !== null ? ' · ' + bb.toLocaleString() + ' BB' : ''), function() { restoreLiveClockState(before); }, 6000);
  if (what === 'chips' && !(c.bigBlind > 0)) tmEdit('bigBlind');   // both are needed for big blinds
  else tmEl(what === 'chips' ? 'chips-btn' : 'blind').focus({ preventScroll: true });
}

function tmNextLevel() {
  var before = liveClockState();
  nextLiveLevel();
  showUndoToast('Level ' + _activeSessionDraft.liveClock.level + ' started', function() { tmCloseEditor(); restoreLiveClockState(before); }, 6000);
  tmEdit('bigBlind');   // the app can't know the room's next blind
}

function tmSetField(key, box) {
  setLiveClockField(key, box.value);
  if (key === 'left') box.value = '';
  persistActiveSessionDraft();
}

function tmToggleTimer() { if (_timerInterval) stopTimer(); else startTimer(); refreshTableMode(); }

// A tournament played over several days saves this day first; anything else goes to the result form.
function tmFinish() {
  var multiDay = typeof mdActive === 'function' && mdActive();
  closeTableMode();
  if (multiDay) endActiveSession(); else jumpToSessionResult();
}

function removeStackEntry(at) {
  var before = liveClockState(), d = _activeSessionDraft, log = PokerHQStackLog.remove(d.stackLog, at), last = log[log.length - 1];
  if (d.liveClock && d.stackLog[d.stackLog.length - 1].at === at) {   // it was the current stack: go back to the one before
    d.liveClock.chips = last ? last.chips : 0;
    setLiveMarkerContext('stack', last && d.liveClock.bigBlind > 0 ? String(PokerHQLiveClock.snapshot(d.liveClock, Date.now()).bb) : '');
  }
  setStackLog(log);
  persistActiveSessionDraft();
  showUndoToast('Stack update removed', function() { restoreLiveClockState(before); }, 6000);
}
