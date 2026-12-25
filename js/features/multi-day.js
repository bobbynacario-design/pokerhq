'use strict';
var _mdContext=null, _mdFinalPayload=null, _mdClosing=false, _mdRenderKey='';
function mdRuns(){return Array.isArray(window.tournamentRuns)?window.tournamentRuns.filter(PokerHQMultiDay.isValid):[];}
function mdRun(id){return mdRuns().find(function(r){return r.id===id;});}
function mdActive(){var d=window._activeSessionDraft;return d&&d.tournamentRunId?mdRun(d.tournamentRunId):null;}
function mdSegment(run){return run&&_activeSessionDraft?run.segments.find(function(s){return s.id===_activeSessionDraft.runSegmentId;}):null;}
function mdId(){var id=Date.now();while(mdRuns().some(function(r){return r.id===id;})||(window.sessions||[]).some(function(s){return s.id===id;}))id++;return id;}
function mdMoney(n){return fmtCur(Number(n)||0);}
function mdStore(run){window.tournamentRuns=mdRuns().filter(function(r){return r.id!==run.id;}).concat([run]);save('tournamentRuns',window.tournamentRuns);_mdRenderKey='';}
function mdHours(){return Math.max(0,(_timerInterval?Date.now()-_timerStart:_timerElapsed)||0)/3600000;}
function mdError(error){var el=document.getElementById('md-error');if(el&&document.getElementById('modal-multiday').classList.contains('open')){el.textContent=error.message||String(error);el.hidden=false;}else alert(error.message||String(error));}
function mdField(id,label,value,type,attrs){return '<div class="form-group"><label class="form-label" for="'+id+'">'+label+'</label><input class="form-input" id="'+id+'" type="'+(type||'text')+'" value="'+esc(value==null?'':value)+'" '+(attrs||'')+'></div>';}
function mdCostField(values){return '<div class="form-group"><label class="form-label" for="md-costs">Entry costs (₱), one amount per line</label><textarea class="form-input" id="md-costs" data-money rows="3" inputmode="decimal">'+esc(values.join('\n'))+'</textarea><p class="tip">Include every entry in this flight. Use 0 for a freeroll; omit thousands separators.</p></div>';}
function mdModal(title,body,button){
  document.getElementById('md-title').textContent=title;
  document.getElementById('md-body').innerHTML=body+'<p id="md-error" class="md-error" role="alert" hidden></p>';
  document.getElementById('md-submit').textContent=button;openModal('modal-multiday');
}
function mdCanStart(){if(window._editingSessionId){alert('Save or cancel editing the current result before opening tournament play.');return false;}return true;}
function openMultiDayTournament(){
  if(!mdCanStart())return;
  if(mdActive()){alert('Save the current day before tracking another tournament.');return;}
  var d=_activeSessionDraft||{}, name=d.name||document.getElementById('s-name').value||'';
  var extra=Number(d.rebuy)||Number(document.getElementById('s-rebuy').value)||0, additional=PokerHQPlayerPlanning.entryCosts(d);
  if(additional.reduce(function(n,c){return n+c;},0)!==extra)additional=extra?[extra]:[];
  _mdContext={mode:'create'};
  mdModal('Track a multi-day tournament','<p>Link all flights and playing days. Only the final result becomes a session and changes the bankroll.</p><div class="md-fields">'+
    mdField('md-name','Tournament name',name.replace(/\s*[—-]\s*(?:Flight|Day)\s+.*$/i,''))+
    mdField('md-venue','Venue',d.venue||document.getElementById('s-venue').value||'')+
    mdField('md-label','First flight',name||'Day 1A')+mdField('md-date','Playing date',d.date||todayLocal(),'date')+'</div>'+
    mdCostField([Number(d.buyin)||Number(document.getElementById('s-buyin').value)||0].concat(additional)), 'TRACK TOURNAMENT');
}
function openMultiDayNext(id,kind){
  if(!mdCanStart())return;
  var run=mdRun(id);if(!run)return;
  if(_activeSessionDraft&&(_timerInterval||_activeSessionDraft.name)){alert('Save or finish the active session before starting another day.');return;}
  var sources=PokerHQMultiDay.bags(run), last=run.segments[run.segments.length-1], source=sources[sources.length-1];
  _mdContext={mode:'next',runId:id,kind:kind};
  var body='<p>'+esc(run.name)+' · '+esc(run.venue)+'</p>';
  if(kind==='day')body+='<div class="form-group"><label class="form-label" for="md-source">Resume from</label><select class="form-input" id="md-source" onchange="mdUseBag()">'+sources.map(function(s){return '<option value="'+s.id+'"'+(s===source?' selected':'')+'>'+esc(s.label)+' · '+Number(s.bag&&s.bag.chips||0).toLocaleString()+' chips · '+esc(s.date)+'</option>';}).join('')+'</select></div><p class="tip">The selected stack carries forward. Resuming never adds a buy-in.</p>';
  var calendar=(window.tourneys||[]).filter(function(t){return PokerHQStats.sameVenue(t.venue,run.venue);});
  body+='<div class="form-group"><label class="form-label" for="md-calendar">Link calendar event (optional)</label><select class="form-input" id="md-calendar" onchange="mdUseCalendarEvent()"><option value="">Manual day / flight</option>'+calendar.map(function(t){return '<option value="'+t.id+'">'+esc(t.name)+' · '+esc(t.date)+'</option>';}).join('')+'</select></div><div class="md-fields">'+
    mdField('md-label','Flight / day',kind==='day'?(source&&source.bag&&source.bag.nextLabel||'Day 2'):'Day 1B')+
    mdField('md-date','Playing date',kind==='day'&&source&&source.bag&&source.bag.nextDate?source.bag.nextDate:todayLocal(),'date')+'</div>';
  if(kind==='flight')body+=mdCostField([last&&last.entries.length?last.entries[0].cost:0]);
  mdModal(kind==='day'?'Resume a playing day':'Add another flight',body,kind==='day'?'RESUME DAY':'START FLIGHT');
}
function mdUseCalendarEvent(){var t=(window.tourneys||[]).find(function(t){return String(t.id)===document.getElementById('md-calendar').value;});if(!t)return;
  document.getElementById('md-label').value=t.name;var r=parseTourneyDateRange(t);if(r)document.getElementById('md-date').value=tourneyStartDateInputValue(t);
  var cost=document.getElementById('md-costs');if(cost)cost.value=Number(t.buyin)||0;
}
function mdUseBag(){var r=mdRun(_mdContext.runId),s=r&&r.segments.find(function(s){return String(s.id)===document.getElementById('md-source').value;});if(s&&s.bag){document.getElementById('md-label').value=s.bag.nextLabel||'Day 2';document.getElementById('md-date').value=s.bag.nextDate||todayLocal();}}
function openMultiDaySave(id,segmentId,sessionId){
  var session=sessionId?(window.sessions||[]).find(function(s){return s.id===sessionId;}):null,run=session?session.tournament:mdRun(id);
  if(!run)return;var s=run.segments.find(function(s){return s.id===segmentId;});if(!s)return;
  if(session)closeModal('modal-session-detail');
  var active=mdActive()&&mdActive().id===run.id&&_activeSessionDraft.runSegmentId===s.id;
  _mdContext={mode:'save',runId:id,segmentId:segmentId,sessionId:sessionId||null};
  var bag=s.bag||{}, live=active&&_activeSessionDraft.liveClock||{};
  var statuses=[['bagged','Bagged for another day'],['busted','Busted this flight'],['paused','Pause / continue later']];
  statuses.push(['finished','Finished tournament — log result next']);
  var body='<p>'+esc(run.name)+' · '+esc(s.label)+' · '+esc(s.date)+'</p><div class="md-fields"><div class="form-group"><label class="form-label" for="md-outcome">Day outcome</label><select class="form-input" id="md-outcome" onchange="updateMultiDayOutcome()">'+statuses.map(function(pair){return '<option value="'+pair[0]+'"'+(pair[0]===(s.status==='playing'?'bagged':s.status)?' selected':'')+'>'+pair[1]+'</option>';}).join('')+'</select></div>'+mdField('md-hours','Hours played this flight / day',active?mdHours().toFixed(2):s.hours,'number','min="0" max="48" step="0.01" inputmode="decimal"')+'</div>';
  if(s.kind==='flight')body+=mdCostField(s.entries.map(function(e){return e.cost;}));
  body+='<div id="md-bag-fields"><p class="tip">Record the bagged stack. Resumption details are optional.</p><div class="md-fields">'+
    mdField('md-chips','Bagged stack (chips)',bag.chips||live.chips||'','number','min="0" step="1" inputmode="numeric"')+
    mdField('md-bb','Big blind',bag.bigBlind||live.bigBlind||'','number','min="0" inputmode="numeric"')+'</div><details class="md-resumption"><summary>Resumption details (optional)</summary><div class="md-fields">'+
    mdField('md-level','Blind level',bag.level||'')+mdField('md-next-label','Next playing day',bag.nextLabel||(s.kind==='flight'?'Day 2':'Day '+(run.segments.filter(function(x){return x.kind==='day';}).length+2)))+
    mdField('md-next-date','Resumption date',bag.nextDate||'','date')+mdField('md-next-time','Resumption time',bag.nextTime||'','time')+
    mdField('md-table','Table',bag.table||'')+mdField('md-seat','Seat',bag.seat||'')+'</div></details></div>'+mdField('md-notes','Day notes (optional)',s.notes||bag.notes||'');
  mdModal(active?'Save this playing day':'Edit flight / day',body,'SAVE DAY');
  updateMultiDayOutcome();
}
function updateMultiDayOutcome(){var value=document.getElementById('md-outcome').value;document.getElementById('md-bag-fields').hidden=value!=='bagged'&&value!=='paused';}
function mdDraft(run,segment,previous){
  var seed=Object.assign({},previous||{},{key:segment.key,tournamentRunId:run.id,runSegmentId:segment.id,date:segment.date,name:run.name,venue:run.venue,structure:run.structure,
    tourneyId:segment.calendarTourneyId,buyin:segment.entries[0]?segment.entries[0].cost:0,rebuy:segment.entries.slice(1).reduce(function(n,e){return n+e.cost;},0),bullets:segment.entries.length,
    reentryGuard:Object.assign({},previous&&previous.reentryGuard||{},{costs:segment.entries.slice(1).map(function(e){return e.cost;})})});
  if(segment.startingStack){var from=run.segments.find(function(s){return s.id===segment.fromSegmentId;});seed.liveClock=Object.assign({level:1,minutes:30,breakMinutes:60,remaining:1800000,played:0,running:false,startedAt:Date.now(),nextBreak:3600000,configured:true},seed.liveClock||{},{chips:segment.startingStack,bigBlind:from&&from.bag&&from.bag.bigBlind||0});}
  mdSeedStack(seed,segment);
  replaceActiveSessionDraft(seed);hydrateSessionFormFromDraft(true);switchGroup('play','sessions');if(segment.timer)restoreTimerState(segment.timer);startTimer();
  if(_timerInterval||_timerElapsed)save('timer',{running:!!_timerInterval,startedAt:_timerInterval?_timerStart:null,elapsed:_timerInterval?0:_timerElapsed});
}
// A resumed day starts its stack history with the bagged stack. A day opened again (on another device,
// say) carries on from its last update.
function mdSeedStack(seed,segment){
  var clock=seed.liveClock,known=clock&&!segment.startingStack;   // a session being converted keeps its own, newer clock
  if(segment.stackLog&&segment.stackLog.length){
    var last=segment.stackLog[segment.stackLog.length-1];seed.stackLog=segment.stackLog;
    if(!clock)clock=seed.liveClock={level:last.level,minutes:30,breakMinutes:60,remaining:1800000,played:0,running:false,startedAt:Date.now(),nextBreak:3600000,configured:true};
    if(!known)Object.assign(clock,{chips:last.chips,bigBlind:last.bigBlind});
  }else if(segment.startingStack&&clock){
    seed.stackLog=PokerHQStackLog.record([],{now:Date.now(),elapsedMs:0,chips:segment.startingStack,bigBlind:clock.bigBlind,level:clock.level});
    segment=Object.assign({},segment,{stackLog:seed.stackLog});
    var run=mdRun(seed.tournamentRunId);if(run){run=JSON.parse(JSON.stringify(run));run.segments=run.segments.map(function(s){return s.id===segment.id?segment:s;});mdStore(run);}
  }
  var bb=clock&&clock.chips>0?PokerHQStackLog.bb(clock):null;
  if(bb!==null&&!seed.liveStack)seed.liveStack=String(bb);   // so the first hand marker has it too
}
// Written only when the history changes on this device: a second device with an older copy of the day
// must not overwrite it by saving something else.
function saveMultiDayStack(log){
  var run=mdActive(),segment=mdSegment(run);if(!run||!segment||segment.status!=='playing')return;
  run=JSON.parse(JSON.stringify(run));run.segments.find(function(s){return s.id===segment.id;}).stackLog=log;mdStore(run);
}
function submitMultiDayModal(){try{
  var c=_mdContext, val=function(id){var e=document.getElementById(id);return e?e.value:'';}, run, segment;
  if(c.mode==='create'){
    var old=_activeSessionDraft, id=mdId(), sid='day-'+id;
    run=PokerHQMultiDay.create({id:id,name:val('md-name'),venue:val('md-venue'),structure:old&&old.structure||document.getElementById('s-structure').value,
      date:val('md-date'),label:val('md-label'),costs:val('md-costs'),key:old&&old.key||'draft-'+id,calendarTourneyId:old&&old.tourneyId});
    // Segment and tournament ids have separate namespaces; draft keys stay stable
    // when converting an active session so its already-captured hands follow it.
    run.segments[0].id=sid;run.segments[0].entries.forEach(function(e,i){e.id=sid+'-entry-'+i;});
    if(old&&old.stackLog)run.segments[0].stackLog=old.stackLog;
    mdStore(run);closeModal('modal-multiday');mdDraft(run,run.segments[0],old);return;
  }
  if(c.mode==='next'){
    run=mdRun(c.runId);var nextId='day-'+Date.now(), source=run.segments.find(function(s){return String(s.id)===val('md-source');}), cal=val('md-calendar');
    run=PokerHQMultiDay.addSegment(run,{id:nextId,key:'draft-'+nextId,kind:c.kind,label:val('md-label'),date:val('md-date'),costs:val('md-costs'),
      fromSegmentId:source?source.id:null,calendarTourneyId:cal?Number(cal):null});
    resetTimerState();clearSessionForm();mdStore(run);closeModal('modal-multiday');mdDraft(run,run.segments[run.segments.length-1]);return;
  }
  var resultSession=c.sessionId?(window.sessions||[]).find(function(s){return s.id===c.sessionId;}):null;
  run=JSON.parse(JSON.stringify(resultSession?resultSession.tournament:mdRun(c.runId)));
  if(resultSession)delete run.status;
  run=PokerHQMultiDay.saveSegment(run,c.segmentId,{status:val('md-outcome'),hours:val('md-hours'),costs:document.getElementById('md-costs')?val('md-costs'):null,
    chips:val('md-chips'),bigBlind:val('md-bb'),level:val('md-level'),nextLabel:val('md-next-label'),nextDate:val('md-next-date'),nextTime:val('md-next-time'),table:val('md-table'),seat:val('md-seat'),notes:val('md-notes')});
  if(resultSession){
    var financial=PokerHQMultiDay.finalize(run,{date:resultSession.date,prize:resultSession.prize,bounties:resultSession.bounties});
    var applied=applySessionToBankroll(bankroll.amount,sessionBankrollDelta(resultSession),financial.pnl);
    Object.assign(resultSession,financial,{bankrollApplied:applied.applied});bankroll.amount=applied.amount;
    save('sessions',sessions);save('bankroll',bankroll);closeModal('modal-multiday');refreshDashboard();viewSessionDetail(resultSession.id);return;
  }
  mdStore(run);mdLinkHands(run,null);closeModal('modal-multiday');
  if(_activeSessionDraft&&_activeSessionDraft.tournamentRunId===run.id&&_activeSessionDraft.runSegmentId===c.segmentId){_mdClosing=true;try{endActiveSession();}finally{_mdClosing=false;}}
  renderMultiDayTournaments();refreshDashboard();
}catch(error){mdError(error);}}
function syncMultiDayDraft(){
  if(_mdClosing||_mdFinalPayload||window._editingSessionId)return;
  var run=mdActive(), segment=mdSegment(run);if(!run||!segment||segment.status!=='playing')return;
  var next=PokerHQMultiDay.updateEntries(run,segment.id,[Number(_activeSessionDraft.buyin)||0].concat(PokerHQPlayerPlanning.entryCosts(_activeSessionDraft)));
  next.name=_activeSessionDraft.name||next.name;next.venue=_activeSessionDraft.venue||next.venue;next.structure=_activeSessionDraft.structure||next.structure;
  if(JSON.stringify(next)!==JSON.stringify(run))mdStore(next);
}
function syncMultiDayTimer(state){var run=mdActive(),segment=mdSegment(run);if(!run||!segment||segment.status!=='playing'||_mdClosing)return;
  if(JSON.stringify(segment.timer)!==JSON.stringify(state)){var next=JSON.parse(JSON.stringify(run));next.segments.find(function(s){return s.id===segment.id;}).timer=state;mdStore(next);}}
function mdLinkHands(run,session){
  var changed=false;window.hands=hands=(window.hands||[]).map(function(h){if(!PokerHQMultiDay.handBelongs(h,run))return h;
    var segment=run.segments.find(function(s){return s.key===h.pendingSessionKey||s.id===h.tournamentSegmentId;});
    h.tournamentRunId=run.id;if(segment){h.tournamentSegmentId=segment.id;h.tournamentDay=segment.label;}
    if(session){h.sessionId=session.id;h.session=session.name+' — '+session.date;delete h.pendingSessionKey;}changed=true;return h;});
  if(changed)save('hands',hands);
}
function continueMultiDayTournament(id){var run=mdRun(id);if(!run)return;var segment=run.segments.find(function(s){return s.status==='playing';});if(!segment)return;
  if(!mdCanStart())return;
  if(_activeSessionDraft&&_activeSessionDraft.tournamentRunId!==id&&(_activeSessionDraft.name||_timerInterval)){alert('Save or finish the active session first.');return;}
  if(_activeSessionDraft&&_activeSessionDraft.tournamentRunId===id&&_activeSessionDraft.runSegmentId===segment.id){switchGroup('play','sessions');return;}
  resetTimerState();clearSessionForm();mdDraft(run,segment);
}
function logMultiDayResult(id){var run=mdRun(id);if(!run)return;
  if(!mdCanStart())return;
  if(_activeSessionDraft&&_activeSessionDraft.tournamentRunId!==id&&(_activeSessionDraft.name||_timerInterval)){alert('Save or finish the active session first.');return;}
  if(run.segments.some(function(s){return s.status==='playing';})){continueMultiDayTournament(id);jumpToSessionResult();return;}
  var lastDate=PokerHQMultiDay.summary(run).lastDate;
  clearSessionForm();resetTimerState();replaceActiveSessionDraft({key:'final-'+id,tournamentRunId:id,name:run.name,venue:run.venue,structure:run.structure,date:todayLocal()>lastDate?todayLocal():lastDate});
  hydrateSessionFormFromDraft(true);switchGroup('play','sessions');jumpToSessionResult();
}
function prepareMultiDayFinal(){
  _mdFinalPayload=null;if(window._editingSessionId){var existing=(window.sessions||[]).find(function(s){return s.id===window._editingSessionId;});if(existing&&existing.tournament&&document.getElementById('s-date').value<PokerHQMultiDay.summary(existing.tournament).lastDate){alert('The final result cannot precede a playing day.');return false;}return true;}
  var d=_activeSessionDraft;if(!d||!d.tournamentRunId)return true;
  try{
    var run=mdActive();if(!run)throw new Error('This tournament has already been finalized or removed.');
    if((window.sessions||[]).some(function(s){return s.tournamentRunId===run.id;}))throw new Error('This tournament already has a final result.');
    var segment=mdSegment(run);
    if(segment&&segment.status==='playing')run=PokerHQMultiDay.saveSegment(run,segment.id,{status:'finished',hours:mdHours()});
    run.name=document.getElementById('s-name').value||run.name;run.venue=document.getElementById('s-venue').value||run.venue;run.structure=document.getElementById('s-structure').value||run.structure;
    _mdFinalPayload=PokerHQMultiDay.finalize(run,{date:document.getElementById('s-date').value,prize:document.getElementById('s-prize').value,bounties:document.getElementById('s-bounty').value});
    document.getElementById('s-buyin').value=_mdFinalPayload.buyin;document.getElementById('s-rebuy').value=_mdFinalPayload.rebuy;document.getElementById('s-hours').value=_mdFinalPayload.hours;
    return true;
  }catch(error){mdError(error);return false;}
}
function decorateMultiDaySession(session){if(_mdFinalPayload){Object.assign(session,_mdFinalPayload);mdLinkHands(_mdFinalPayload.tournament,null);}}
function completeMultiDaySession(session){if(!_mdFinalPayload)return;var run=_mdFinalPayload.tournament;mdLinkHands(run,session);
  window.tournamentRuns=mdRuns().filter(function(r){return r.id!==run.id;});save('tournamentRuns',window.tournamentRuns);_mdFinalPayload=null;_mdRenderKey='';}
function mdTrackingForForm(){var s=window._editingSessionId&&(window.sessions||[]).find(function(s){return s.id===window._editingSessionId;});return s?s.tournament:mdActive();}
function closeMultiDayResultForm(){_mdClosing=true;try{endActiveSession();}finally{_mdClosing=false;}}
function multiDayFinalSurfaceHtml(){var run=mdActive();if(!run||_activeSessionDraft.runSegmentId)return '';var total=PokerHQMultiDay.summary(run);
  return '<div class="active-session-card"><div class="active-session-top"><div><div class="surface-kicker">Final tournament result</div><div class="active-session-title">'+esc(run.name)+'</div><p class="md-empty">'+total.entries+' entries · '+mdMoney(total.total)+' total · '+total.hours.toFixed(2)+'h played. Finish the result below.</p></div><button class="sec-action" onclick="closeMultiDayResultForm()">CLOSE RESULT FORM</button></div></div>';}
function hydrateMultiDayForm(){
  var run=mdTrackingForForm(), editing=!!window._editingSessionId;
  ['s-buyin','s-rebuy','s-hours'].forEach(function(id){var el=document.getElementById(id);if(el)el.readOnly=!!run;});
  var hint=document.getElementById('multi-day-result-summary');if(!hint)return;
  hint.hidden=!run;if(!run)return;var total=PokerHQMultiDay.summary(run);
  hint.textContent=run.name+' · '+total.flights+' flight(s) · '+total.days+' playing day(s) · '+total.entries+' entries · '+mdMoney(total.total)+' total. '+(editing?'Edit individual days in the tournament timeline to correct entry costs or hours.':'Save a bagged or busted day above, or enter the single final prize and finish here. Entry costs and hours come from the linked days.');
  if(!editing){var playing=mdSegment(run);document.getElementById('s-buyin').value=total.buyin;document.getElementById('s-rebuy').value=total.rebuy;document.getElementById('s-hours').value=(total.hours+(playing&&playing.status==='playing'?mdHours():0)).toFixed(2);}
}
function multiDayReservedSpend(){var total=mdRuns().filter(function(r){return !(window.sessions||[]).some(function(s){return s.tournamentRunId===r.id;});}).reduce(function(n,r){return n+PokerHQMultiDay.summary(r).total;},0), segment=mdSegment(mdActive());
  return Math.max(0,total-(segment?(segment.entries||[]).reduce(function(n,e){return n+e.cost;},0):0));}
function multiDayTimelineHtml(run,sessionId){
  if(!PokerHQMultiDay.isValid(run))return '<p class="md-empty">Tournament timeline unavailable. The saved final result is retained.</p>';
  return '<div class="md-timeline">'+run.segments.map(function(s){var cost=(s.entries||[]).reduce(function(n,e){return n+e.cost;},0), bag=s.bag;
    return '<article class="md-day"><div class="md-day-top"><strong>'+esc(s.label)+'</strong><span>'+esc(s.date)+' · '+esc(s.status)+'</span></div><p>'+s.entries.length+' entries · '+mdMoney(cost)+' · '+Number(s.hours||0).toFixed(2)+'h'+(s.startingStack?' · resumed '+Number(s.startingStack).toLocaleString()+' chips':'')+'</p>'+
      (bag?'<p>Bag: '+Number(bag.chips).toLocaleString()+' chips'+(bag.bigBlind?' · '+(bag.chips/bag.bigBlind).toFixed(1)+' BB':'')+(bag.level?' · '+esc(bag.level):'')+'</p><p>'+esc([bag.nextLabel,bag.nextDate,bag.nextTime,bag.table?'Table '+bag.table:'',bag.seat?'Seat '+bag.seat:''].filter(Boolean).join(' · '))+'</p>':'')+
      (s.notes||bag&&bag.notes?'<p>'+esc(s.notes||bag.notes)+'</p>':'')+
      (s.status!=='playing'?'<button class="sec-action" onclick="openMultiDaySave('+run.id+','+esc(JSON.stringify(s.id))+','+(sessionId||'null')+')">EDIT DAY</button>':'')+'</article>';
  }).join('')+'</div>';
}
function removeMultiDayTournament(id){var run=mdRun(id);if(!run)return;if(mdActive()&&mdActive().id===id){alert('Save the active day before removing its tracking.');return;}
  window.tournamentRuns=mdRuns().filter(function(r){return r.id!==id;});save('tournamentRuns',window.tournamentRuns);_mdRenderKey='';renderMultiDayTournaments();
  showUndoToast('Tournament tracking removed. Bankroll unchanged.',function(){mdStore(run);renderMultiDayTournaments();});}
function renderMultiDayTournaments(){
  var wrap=document.getElementById('multi-day-runs-wrap');if(!wrap)return;
  var active=mdActive(), key=JSON.stringify(mdRuns())+'|'+(active?active.id:'')+'|'+(window.sessions||[]).length;
  if(key!==_mdRenderKey){_mdRenderKey=key;
    wrap.innerHTML='<div class="md-heading"><h2>Multi-day tournaments</h2><button class="sec-action" onclick="openMultiDayTournament()">TRACK MULTI-DAY TOURNAMENT</button></div>'+(!mdRuns().length?'<p class="md-empty">Link flights, bagged stacks and later days into one final result.</p>':'<p class="md-empty">Entry spend stays committed until the final result is logged. Saving a playing day does not create a session.</p>')+
      mdRuns().filter(function(r){return !(window.sessions||[]).some(function(s){return s.tournamentRunId===r.id;});}).map(function(run){var total=PokerHQMultiDay.summary(run), playing=run.segments.find(function(s){return s.status==='playing';}), bagged=PokerHQMultiDay.bags(run);
        return '<article class="md-run"><h3>'+esc(run.name)+'</h3><p>'+esc(run.venue)+' · '+total.flights+' flight(s) · '+total.entries+' entries · '+mdMoney(total.total)+' committed · '+total.hours.toFixed(2)+'h saved</p><div class="surface-actions">'+
          (playing?'<button class="sec-action" onclick="continueMultiDayTournament('+run.id+')">CONTINUE '+esc(playing.label)+'</button>':'<button class="sec-action" onclick="openMultiDayNext('+run.id+',\'flight\')">ADD FLIGHT</button>'+(bagged.length?'<button class="sec-action primary" onclick="openMultiDayNext('+run.id+',\'day\')">RESUME DAY</button>':''))+
          '<button class="sec-action" onclick="logMultiDayResult('+run.id+')">LOG FINAL RESULT</button>'+(!playing?'<button class="sec-action" onclick="removeMultiDayTournament('+run.id+')">REMOVE TRACKING</button>':'')+'</div><details><summary>Flights, stacks &amp; playing days</summary>'+multiDayTimelineHtml(run,null)+'</details></article>';
      }).join('');
  }
  if(active){var segment=mdSegment(active), actions=document.querySelectorAll('#play-active-session-wrap .active-session-top .surface-actions .sec-action');
    if(actions[1]){actions[1].textContent=segment?'SAVE DAY':'CLOSE RESULT FORM';actions[1].onclick=function(){if(segment)openMultiDaySave(active.id,segment.id);else{_mdClosing=true;try{endActiveSession();}finally{_mdClosing=false;}}};}
    var counter=document.querySelector('#play-active-session-wrap .counter-controls');if(counter)counter.closest('.quick-panel').hidden=!!segment&&segment.kind==='day';
  }
  hydrateMultiDayForm();
}
