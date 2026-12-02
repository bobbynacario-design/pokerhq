'use strict';
// Tournament progress is separate from completed sessions. Finishing produces
// one ordinary session plus this timeline; no flight is a separate result.
(function(root) {
  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  function text(value, max) { return String(value == null ? '' : value).trim().slice(0,max||120); }
  function money(value) {
    var n = Number(value);
    if (value === '' || value == null || !isFinite(n) || n < 0) throw new Error('Enter a non-negative amount.');
    return Math.round(n*100)/100;
  }
  function date(value) {
    var s = text(value), m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m || new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s) throw new Error('Choose a valid playing date.');
    return s;
  }
  function costs(value) {
    var values = Array.isArray(value) ? value : text(value,10000).split(/\r?\n/).map(function(v){return v.trim();}).filter(Boolean);
    if (!values.length) throw new Error('Record the initial entry, including 0 for a freeroll.');
    return values.map(function(v) {
      if (typeof v === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(v)) throw new Error('Use one entry amount per line, without thousands separators.');
      return money(v);
    });
  }
  function assertOpen(run) {
    if (!run || !Array.isArray(run.segments) || run.status==='completed') throw new Error('This tournament has already finished or is unavailable.');
  }
  function bags(run) { return (run.segments||[]).filter(function(s){return (s.status==='bagged'||s.status==='paused')&&!s.resumedBy;}); }
  function summary(run) {
    var segments = run && Array.isArray(run.segments) ? run.segments : [], entries=[], hours=0, days={}, flights=0;
    segments.forEach(function(s) { if(s.kind==='flight') flights++; days[s.date]=true; hours+=Number(s.hours)||0; (s.entries||[]).forEach(function(e){entries.push(Number(e.cost)||0);}); });
    var total = Math.round(entries.reduce(function(a,b){return a+b;},0)*100)/100;
    return {total:total,buyin:entries[0]||0,rebuy:Math.round((total-(entries[0]||0))*100)/100,entries:entries.length,
      flights:flights,days:Object.keys(days).length,hours:Math.round(hours*1000)/1000,
      firstDate:segments.length?segments[0].date:'',lastDate:segments.reduce(function(d,s){return s.date>d?s.date:d;},'')};
  }
  function addSegment(run, options) {
    assertOpen(run);
    var r=clone(run), o=options||{}, day=date(o.date), label=text(o.label,80), kind=o.kind==='day'?'day':'flight';
    if (!label) throw new Error('Name the flight or playing day.');
    if (!o.id || !o.key || r.segments.some(function(s){return s.id===o.id||s.key===o.key;})) throw new Error('This playing day already exists.');
    if (r.segments.some(function(s){return s.status==='playing';})) throw new Error('Save the active day before starting another flight or day.');
    if (r.segments.length && day<summary(r).lastDate) throw new Error('A new flight or day cannot precede your last playing date.');
    var source = null;
    if (kind==='day') {
      source=bags(r).find(function(s){return s.id===o.fromSegmentId;});
      if (!source) throw new Error('Choose an available bagged or paused day to resume.');
      source.resumedBy=o.id;
    }
    var entryCosts=kind==='flight'?costs(o.costs):[];
    r.segments.push({id:o.id,key:o.key,kind:kind,label:label,date:day,status:'playing',hours:0,
      calendarTourneyId:o.calendarTourneyId==null?null:o.calendarTourneyId,
      fromSegmentId:source?source.id:null,startingStack:source&&source.bag?source.bag.chips:0,
      entries:entryCosts.map(function(cost,i){return {id:String(o.id)+'-entry-'+i,cost:cost};})});
    r.updatedAt=o.now||Date.now();
    return r;
  }
  function create(options) {
    var o=options||{}, name=text(o.name), venue=text(o.venue);
    if (!o.id || !name || !venue) throw new Error('Enter a tournament name and venue.');
    return addSegment({id:o.id,name:name,venue:venue,structure:text(o.structure),createdAt:o.now||Date.now(),segments:[],version:1},o);
  }
  function updateEntries(run, segmentId, values) {
    assertOpen(run);
    var r=clone(run), s=r.segments.find(function(item){return item.id===segmentId;});
    if (!s || s.status!=='playing') throw new Error('This playing day is no longer active.');
    if (s.kind==='day') return r; // A resumed stack is never another buy-in.
    s.entries=costs(values).map(function(cost,i){return {id:String(s.id)+'-entry-'+i,cost:cost};});
    return r;
  }
  function saveSegment(run, segmentId, options) {
    assertOpen(run);
    var r=clone(run), o=options||{}, s=r.segments.find(function(item){return item.id===segmentId;});
    if (!s) throw new Error('That flight or day is unavailable.');
    if (s.resumedBy && o.status!==s.status) throw new Error('This bag has already been resumed; its outcome cannot be changed.');
    var status=o.status||'paused';
    if (['bagged','busted','paused','finished'].indexOf(status)<0) throw new Error('Choose how this day ended.');
    var hours=money(o.hours);
    if(hours>48) throw new Error('Playing time for one day cannot exceed 48 hours.');
    s.hours=hours;s.status=status;s.notes=text(o.notes,1000);delete s.timer;
    if (o.costs!=null && s.kind==='flight') s.entries=costs(o.costs).map(function(cost,i){return {id:String(s.id)+'-entry-'+i,cost:cost};});
    if (status==='bagged'||status==='paused') {
      var chips=money(o.chips||0);
      if (status==='bagged'&&(!chips||Math.floor(chips)!==chips)) throw new Error('Enter the bagged stack in whole chips.');
      var nextDate=o.nextDate?date(o.nextDate):'';
      if(nextDate&&nextDate<s.date) throw new Error('The resumption date cannot precede this playing day.');
      var nextTime=text(o.nextTime,5);
      if(nextTime&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(nextTime))throw new Error('Use a valid resumption time.');
      s.bag={chips:chips,bigBlind:money(o.bigBlind||0),level:text(o.level,60),nextDate:nextDate,nextTime:nextTime,
        nextLabel:text(o.nextLabel||'Day 2',80),table:text(o.table,60),seat:text(o.seat,30),notes:text(o.notes,1000)};
      r.segments.filter(function(day){return day.fromSegmentId===s.id;}).forEach(function(day){day.startingStack=chips;});
    } else if (!s.resumedBy) delete s.bag;
    r.updatedAt=o.now||Date.now();return r;
  }
  function finalize(run, fields) {
    assertOpen(run);
    if (!run.segments.length || run.segments.some(function(s){return s.status==='playing';})) throw new Error('Save the playing day before logging the final result.');
    var r=clone(run), f=fields||{}, total=summary(r), finalDate=date(f.date);
    if(finalDate<total.lastDate) throw new Error('The final result cannot precede a playing day.');
    var prize=money(f.prize||0), bounties=money(f.bounties||0);
    r.status='completed';r.completedAt=f.now||Date.now();
    return {tournamentRunId:r.id,tournament:r,date:finalDate,buyin:total.buyin,rebuy:total.rebuy,total:total.total,
      hours:total.hours,bullets:total.entries,prize:prize,bounties:bounties,pnl:Math.round((prize+bounties-total.total)*100)/100};
  }
  function handBelongs(hand, run) {
    return hand && (hand.tournamentRunId===run.id || run.segments.some(function(s){return s.key===hand.pendingSessionKey;}));
  }
  // Synced progress and imported backups must be safe to render and resume.
  function isValid(run) {
    try {
      if(!run||!Number.isSafeInteger(run.id)||run.id<=0||!text(run.name)||!text(run.venue)||!Array.isArray(run.segments)||!run.segments.length)return false;
      var ids={},keys={},playing=0,last='';
      run.segments.forEach(function(s){
        if(!s||!(/^[\w-]+$/.test(String(s.id)))||!s.key||ids[s.id]||keys[s.key]||!text(s.label))throw new Error();
        ids[s.id]=true;keys[s.key]=true;
        if(date(s.date)<last)throw new Error();last=s.date;
        if(['flight','day'].indexOf(s.kind)<0||['playing','bagged','paused','busted','finished'].indexOf(s.status)<0)throw new Error();
        if(s.status==='playing')playing++;
        if(money(s.hours)>48||!Array.isArray(s.entries)||(s.kind==='day'&&s.entries.length))throw new Error();
        if(s.kind==='flight')costs(s.entries.map(function(e){return e.cost;}));
        if(s.bag){money(s.bag.chips);money(s.bag.bigBlind);if(s.bag.nextDate&&date(s.bag.nextDate)<s.date)throw new Error();}
        if(s.status==='bagged'&&(!s.bag||!s.bag.chips||s.bag.chips%1))throw new Error();
      });
      run.segments.forEach(function(s){if(s.fromSegmentId&&!ids[s.fromSegmentId]||s.resumedBy&&!ids[s.resumedBy])throw new Error();});
      return playing<=1;
    }catch(e){return false;}
  }
  var api={create:create,addSegment:addSegment,updateEntries:updateEntries,saveSegment:saveSegment,finalize:finalize,
    summary:summary,bags:bags,costs:costs,handBelongs:handBelongs,isValid:isValid};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(root)root.PokerHQMultiDay=api;
})(typeof window!=='undefined'?window:null);
