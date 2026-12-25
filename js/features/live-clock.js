var _blindTicker=null;
function liveClockHtml(){
  if(!_activeSessionDraft)return '';var c=_activeSessionDraft.liveClock||{level:1,minutes:30,bigBlind:0,chips:0,breakMinutes:60};
  function input(key,label,min){return '<div class="form-group"><label class="form-label" for="lc-'+key+'">'+label+'</label><input class="form-input" id="lc-'+key+'" type="number" min="'+min+'" value="'+c[key]+'" onchange="setLiveClockField(\''+key+'\',this.value)"></div>';}
  return '<details class="live-clock-panel" '+(c.configured?'open':'')+'><summary>Blind level, stack &amp; breaks</summary><p class="slate-intro">Use the room’s actual blinds. Advance the level manually; reminders appear here while the app is open.</p><div class="live-clock-fields">'+input('level','Level',1)+input('minutes','Level minutes',1)+input('bigBlind','Big blind (chips)',1)+input('chips','Your stack (chips)',0)+input('breakMinutes','Break reminder (min)',1)+'</div><div class="live-clock-status" role="status"><strong id="live-level-time"></strong><span id="live-stack-bb"></span><span id="live-break-note"></span></div><div class="surface-actions"><button class="sec-action primary" onclick="toggleLiveClock()">'+(c.running?'PAUSE LEVEL':c.started?'RESUME LEVEL':'START LEVEL CLOCK')+'</button><button class="sec-action" onclick="nextLiveLevel()">NEXT LEVEL</button><button class="sec-action" onclick="acknowledgeLiveBreak()">BREAK TAKEN</button></div></details>';
}
function ensureLiveClock(){
  if(!_activeSessionDraft)return null;
  if(!_activeSessionDraft.liveClock)_activeSessionDraft.liveClock={level:1,minutes:30,bigBlind:0,chips:0,breakMinutes:60,remaining:1800000,played:0,running:false,startedAt:Date.now(),nextBreak:3600000};
  return _activeSessionDraft.liveClock;
}
function setLiveClockField(key,value){
  var c=ensureLiveClock();if(!c)return;var n=Number(value),min=key==='chips'?0:1;
  if(!isFinite(n)||n<min){renderActiveSessionSurface();return;}
  c=PokerHQLiveClock.settle(c,Date.now());c.configured=true;
  if(key==='left')c.remaining=n*60000;else c[key]=n;   // 'left' matches the room's clock without changing the level length
  if(key==='minutes')c.remaining=n*60000;
  if(key==='breakMinutes')c.nextBreak=c.played+n*60000;
  if(key==='bigBlind'||key==='level')c.blindLevel=c.level;
  _activeSessionDraft.liveClock=c;
  noteStackChange(key);
  // Keep the form in place so Tab and taps can move naturally to the next field.
  saveScopedUiJson(ACTIVE_SESSION_DRAFT_STORAGE_KEY,_activeSessionDraft);updateLiveClockDisplay();
}
function toggleLiveClock(){var c=ensureLiveClock();if(!c)return;c=PokerHQLiveClock.settle(c,Date.now());c.running=!c.running;c.configured=true;c.started=true;_activeSessionDraft.liveClock=c;persistActiveSessionDraft();}
function nextLiveLevel(){var c=ensureLiveClock();if(!c)return;c=PokerHQLiveClock.settle(c,Date.now());if(c.bigBlind>0&&!c.blindLevel)c.blindLevel=c.level;c.level++;c.remaining=c.minutes*60000;c.configured=true;_activeSessionDraft.liveClock=c;setMarkerLevel();persistActiveSessionDraft();}
function acknowledgeLiveBreak(){var c=ensureLiveClock();if(!c)return;c=PokerHQLiveClock.settle(c,Date.now());c.nextBreak=c.played+c.breakMinutes*60000;_activeSessionDraft.liveClock=c;persistActiveSessionDraft();}
// After "next level" the big blind is still the last level's until the player enters the new one.
function liveBlindIsOld(c){return !!c&&c.bigBlind>0&&!!c.blindLevel&&c.blindLevel!==c.level;}
// The clock's stack, blind and level feed the stack history and the two boxes stamped on hand markers.
function noteStackChange(key){
  var d=_activeSessionDraft,c=d.liveClock,now=Date.now(),S=PokerHQStackLog;
  if(key==='chips')setStackLog(S.record(d.stackLog,{now:now,elapsedMs:liveElapsedMs(),chips:c.chips,bigBlind:c.bigBlind,oldBlind:liveBlindIsOld(c),level:c.level,bullet:d.bullets||1}));
  else if(key==='bigBlind')setStackLog(S.setBlind(d.stackLog,c.bigBlind,c.level,now,d.bullets||1));
  else if(key==='level')setStackLog(S.setLevel(d.stackLog,c.level,now,d.bullets||1));
  else return;
  if(key!=='chips')setMarkerLevel();
  if(key==='chips'||(c.chips>0&&c.bigBlind>0))setLiveMarkerContext('stack',c.chips>0&&c.bigBlind>0?String(PokerHQLiveClock.snapshot(c,now).bb):'');
}
// A new bullet keeps the room clock, never the previous entry's chips. Undoing
// a re-entry or removing an update may expose a stack from a different bullet.
function restoreBulletStack(d,log){
  var last=log&&log[log.length-1], c=d.liveClock;
  var chips=last&&last.bullet===(d.bullets||1)?last.chips:0;
  if(c)c.chips=chips;
  d.liveStack=chips&&c&&c.bigBlind>0?String(PokerHQLiveClock.snapshot(c,Date.now()).bb):'';
}
function setMarkerLevel(){var c=_activeSessionDraft.liveClock;setLiveMarkerContext('level','L'+c.level+(c.bigBlind>0&&!liveBlindIsOld(c)?' BB '+c.bigBlind.toLocaleString():''));}
// The tournament day keeps its own copy, so the history follows it to another device and into the result.
function setStackLog(log){
  if(!log.length&&!_activeSessionDraft.stackLog)return;
  _activeSessionDraft.stackLog=log;
  if(typeof saveMultiDayStack==='function')saveMultiDayStack(log);
}
// For undo: everything a stack, blind or level change touches.
function liveClockState(){var d=_activeSessionDraft;return JSON.parse(JSON.stringify({key:d.key,bullet:d.bullets||1,liveClock:d.liveClock||null,stackLog:d.stackLog||[],liveStack:d.liveStack||'',liveLevel:d.liveLevel||''}));}
function restoreLiveClockState(state){
  var d=_activeSessionDraft;if(!d||d.key!==state.key||(d.bullets||1)!==state.bullet)return;
  var c=d.liveClock,was=state.liveClock||{level:1,chips:0,bigBlind:0};
  // Undoing a new level brings its clock back. Undoing a number leaves a clock paused or started since alone.
  if(c&&c.level!==was.level&&state.liveClock)d.liveClock=was;
  else if(c){c.chips=was.chips;c.bigBlind=was.bigBlind;c.blindLevel=was.blindLevel;}
  d.liveStack=state.liveStack;d.liveLevel=state.liveLevel;setStackLog(state.stackLog);
  persistActiveSessionDraft();
}
function updateLiveClockDisplay(){
  var c=_activeSessionDraft&&_activeSessionDraft.liveClock,s=PokerHQLiveClock.snapshot(c,Date.now());
  document.querySelectorAll('#live-level-time').forEach(function(el){var sec=Math.ceil(s.remaining/1000);el.textContent=c?'Level '+c.level+' · '+Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+(s.levelDue?' · Level complete':''):'Clock ready';});
  document.querySelectorAll('#live-stack-bb').forEach(function(el){el.textContent=s.bb===null?'Enter the big blind to convert your stack.':s.bb+' BB';});
  document.querySelectorAll('#live-break-note').forEach(function(el){el.textContent=c?(s.breakDue?'Break reminder — take a reset when the room allows.':'Next break reminder in '+Math.ceil(Math.max(0,c.nextBreak-s.played)/60000)+' min'):'';});
}
function refreshLiveClock(){
  clearInterval(_blindTicker);_blindTicker=null;updateLiveClockDisplay();
  if(_activeSessionDraft&&_activeSessionDraft.liveClock&&_activeSessionDraft.liveClock.running)_blindTicker=setInterval(updateLiveClockDisplay,1000);
}
