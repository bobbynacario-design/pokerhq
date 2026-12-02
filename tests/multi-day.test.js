'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const M=require('../js/data/multi-day.js');
const U=require('../js/data/util.js');
const B=require('../js/data/backup-format.js');
const server=require('../functions/backup.js');
const P=require('../js/data/player-planning.js');
const J=require('../js/data/journey.js');
const seed=()=>M.create({id:1,name:'Festival Main',venue:'Metro Card Club',date:'2026-12-02',label:'Day 1A',key:'a',costs:[3000,3000],calendarTourneyId:11});
const bag=(run,id=1,extra={})=>M.saveSegment(run,id,{status:'bagged',hours:5,chips:120000,bigBlind:2000,nextDate:'2026-12-04',nextTime:'13:00',nextLabel:'Day 2',table:'12',seat:'7',...extra});

test('two flights, re-entries and Day 2 become one final result with all costs and hours',()=>{
  const first=seed(), original=JSON.stringify(first);
  let run=M.saveSegment(first,1,{status:'busted',hours:5});
  run=M.addSegment(run,{id:'b',key:'b-key',kind:'flight',date:'2026-12-03',label:'Day 1B',costs:[4000,5000],calendarTourneyId:12});
  run=bag(run,'b',{hours:6});
  assert.equal(M.summary(run).total,15000);
  assert.equal(M.summary(run).hours,11);
  run=M.addSegment(run,{id:'c',key:'c-key',kind:'day',fromSegmentId:'b',date:'2026-12-04',label:'Day 2',costs:[9999]});
  assert.equal(run.segments[2].startingStack,120000);
  assert.deepEqual(run.segments[2].entries,[]);
  run=M.saveSegment(run,'c',{status:'finished',hours:6});
  const result=M.finalize(run,{date:'2026-12-04',prize:40000,bounties:500});
  assert.deepEqual([result.buyin,result.rebuy,result.total,result.hours,result.bullets,result.pnl],[3000,12000,15000,17,4,25500]);
  assert.deepEqual([M.summary(run).flights,M.summary(run).days],[2,3]);
  assert.equal(result.tournamentRunId,1);
  assert.equal(result.tournament.segments[1].bag.table,'12');
  assert.equal(result.tournament.segments[1].resumedBy,'c');
  assert.equal(JSON.stringify(first),original,'progress transitions never mutate their input');
  assert.throws(()=>M.finalize(result.tournament,{date:'2026-12-04'}),/already finished/);
});

test('resuming a bag needs an explicit source and cannot reuse a consumed stack',()=>{
  const run=bag(seed());
  assert.throws(()=>M.addSegment(run,{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2'}),/Choose an available/);
  let resumed=M.addSegment(run,{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  resumed=M.saveSegment(resumed,2,{status:'busted',hours:2});
  assert.throws(()=>M.addSegment(resumed,{id:3,key:'c',kind:'day',date:'2026-12-05',label:'Day 2 again',fromSegmentId:1}),/Choose an available/);
});

test('a pause can resume without a known stack or another entry charge',()=>{
  const paused=M.saveSegment(seed(),1,{status:'paused',hours:2,chips:'',notes:'Break in play'});
  assert.equal(paused.segments[0].bag.chips,0);assert.equal(paused.segments[0].notes,'Break in play');
  const resumed=M.addSegment(paused,{id:2,key:'b',kind:'day',date:'2026-12-02',label:'Day 1 continued',fromSegmentId:1});
  assert.equal(M.summary(resumed).total,6000);assert.equal(resumed.segments[1].entries.length,0);
});

test('multiple bags stay recorded and the selected stack is carried forward',()=>{
  let run=bag(seed(),1,{chips:50000});
  run=M.addSegment(run,{id:2,key:'b',date:'2026-12-03',label:'Day 1B',costs:[3000]});
  run=bag(run,2,{chips:95000});
  assert.equal(M.bags(run).length,2);
  const resumed=M.addSegment(run,{id:3,key:'c',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  assert.equal(resumed.segments[2].startingStack,50000);
  assert.equal(M.bags(resumed)[0].id,2,'the other flight bag remains visible');
});

test('overlapping active days and backwards playing dates are rejected',()=>{
  assert.throws(()=>M.addSegment(seed(),{id:2,key:'b',date:'2026-12-02',label:'Day 1B',costs:[3000]}),/Save the active day/);
  assert.throws(()=>M.addSegment(bag(seed()),{id:2,key:'b',date:'2026-12-01',label:'Day 1B',costs:[3000]}),/cannot precede/);
  assert.throws(()=>M.finalize(seed(),{date:'2026-12-02'}),/Save the playing day/);
  assert.throws(()=>M.finalize(bag(seed()),{date:'2026-12-01'}),/cannot precede/);
});

test('amount, bag, resumption and hour validation keeps damaged entries out of totals',()=>{
  for(const costs of ['',[-1],[Infinity],['1,000'],['bad']])assert.throws(()=>M.costs(costs));
  assert.deepEqual(M.costs('0\n1200.50'),[0,1200.5]);
  assert.throws(()=>bag(seed(),1,{chips:0}),/whole chips/);
  assert.throws(()=>bag(seed(),1,{hours:49}),/48 hours/);
  assert.throws(()=>bag(seed(),1,{nextDate:'2026-12-01'}),/cannot precede/);
  assert.throws(()=>bag(seed(),1,{nextTime:'25:00'}),/valid resumption time/);
  assert.throws(()=>M.create({id:1,name:'Main',venue:'Room',date:'2026-02-30',label:'A',key:'a',costs:[0]}));
});

test('entry updates count each bullet, while resumed days stay free',()=>{
  const run=M.updateEntries(seed(),1,[3000,4500,2000]);
  assert.equal(M.summary(run).total,9500);
  const resumed=M.addSegment(bag(run),{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  assert.equal(M.summary(M.updateEntries(resumed,2,[9000])).total,9500);
  assert.throws(()=>M.updateEntries(bag(run),1,[1]),/no longer active/);
});

test('bag corrections carry into the linked later day without creating another entry',()=>{
  let run=M.addSegment(bag(seed()),{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  run=bag(run,1,{chips:130000,hours:4.5});
  assert.equal(run.segments[1].startingStack,130000);
  assert.equal(M.summary(run).total,6000);
  assert.throws(()=>M.saveSegment(run,1,{status:'busted',hours:1}),/already been resumed/);
});

test('one final bankroll application, cost correction and undo use normal session bookkeeping',()=>{
  let run=M.saveSegment(seed(),1,{status:'finished',hours:5});
  const final=M.finalize(run,{date:'2026-12-02',prize:10000});
  const applied=U.applySessionToBankroll(20000,0,final.pnl);
  assert.equal(applied.amount,24000);
  run=M.saveSegment(run,1,{status:'finished',hours:5,costs:[3000,4500]});
  const edited=M.finalize(run,{date:'2026-12-02',prize:10000});
  const updated=U.applySessionToBankroll(applied.amount,applied.applied,edited.pnl);
  assert.equal(updated.amount,22500);
  assert.equal(U.removeSessionFromBankroll(updated.amount,updated.applied),20000);
});

test('hands from every playing-day draft still belong after JSON round trip',()=>{
  let run=M.addSegment(bag(seed()),{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  run=JSON.parse(JSON.stringify(run));
  assert.equal(M.handBelongs({pendingSessionKey:'a'},run),true);
  assert.equal(M.handBelongs({pendingSessionKey:'b'},run),true);
  assert.equal(M.handBelongs({tournamentRunId:1},run),true);
  assert.equal(M.handBelongs({pendingSessionKey:'unrelated'},run),false);
});

test('backup v2 preserves progress and upgrades older backups with no open tournaments',()=>{
  const data=server.buildBackupData({tournamentRuns:{value:JSON.stringify([bag(seed())])}});
  const payload=server.buildBackupPayload(data);
  const parsed=B.parse(payload);
  assert.equal(payload.version,2);assert.equal(parsed.ok,true);
  assert.equal(parsed.data.tournamentRuns[0].segments[0].bag.chips,120000);
  const old={...payload,version:1,data:{...data}};delete old.data.tournamentRuns;
  const migrated=B.parse(old);assert.equal(migrated.ok,true);assert.equal(migrated.migrated,true);assert.deepEqual(migrated.data.tournamentRuns,[]);
  assert.equal(server.isEmptyBackupData(data),false,'unfinished tournaments still need a weekly backup');
});

test('damaged tournament progress is rejected during backup restore',()=>{
  const valid=bag(seed()), invalid=JSON.parse(JSON.stringify(valid));
  invalid.segments[0].entries=[{cost:-100}];
  assert.equal(M.isValid(valid),true);assert.equal(M.isValid(invalid),false);
  assert.equal(M.isValid({...valid,segments:[null]}),false);
  assert.equal(M.isValid({...valid,id:'1);alert(1)'}),false);
  const payload=server.buildBackupPayload(server.buildBackupData({}));
  payload.data.tournamentRuns=[valid,invalid,{id:5}];
  const result=B.parse(payload);
  assert.equal(result.ok,true);assert.equal(result.data.tournamentRuns.length,1);
  assert.match(result.notes.join(' '),/Skipped 2 damaged records.*tournamentRuns/);
});

test('calendar flights already paid in the tournament are not reserved a second time',()=>{
  const result=P.reentry([{id:11,date:'2026-12-02',name:'Day 1A',venue:'Room',buyin:3000,planning:true},{id:12,date:'2026-12-03',name:'Day 1B',venue:'Room',buyin:4000,planning:true}],[],
    {tourneyId:12,buyin:4000,bullets:1},{today:'2026-12-02',bankroll:20000,tournamentCommitted:6000,committedTourneyIds:[11,12]});
  assert.equal(result.reserved,0);assert.equal(result.current,4000);assert.equal(result.remaining,6000);
});

test('combined hand journeys use playing hours across day breaks',()=>{
  const run=M.addSegment(bag(seed()),{id:2,key:'b',kind:'day',date:'2026-12-04',label:'Day 2',fromSegmentId:1});
  const markers=[{id:1,tournamentSegmentId:1,marker:{stack:'40',elapsedMs:3600000}},{id:2,tournamentSegmentId:2,marker:{stack:'60',elapsedMs:300000}}];
  const result=J.build({tournament:run},markers);
  assert.deepEqual(result.points.map(p=>p.id),[1,2]);
  assert.equal(result.points[1].elapsedMs,5*3600000+300000,'overnight time is excluded and the Day 2 clock follows Day 1');
});
