import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CityLifeEngine} from '../src/engine.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
import {presetFor,loadCalendar,validateCalendar,occasion,includeOccasion} from '../src/festivals.ts';

const custom={enabled:true,builtins:true,events:[
  {kind:'festival',date:'02-29',name:'闰日',hint:'赏花'},
  {kind:'birthday',date:'12-25',name:'小禾',hint:'准备生日音乐盒'},
]};

test('fixed dates, lunar dates and annual custom dates use city dates',()=>{
  assert.match(presetFor('2026-02-16'),/除夕/);
  assert.match(presetFor('2026-02-17'),/春节/);
  assert.match(presetFor('2026-09-25'),/中秋/);
  assert.match(presetFor('2027-02-06'),/春节/);
  assert.match(presetFor('2027-12-25'),/圣诞/);
  assert.match(occasion('2028-02-29',custom),/闰日/);
  assert.equal(occasion('2027-02-28',custom),'');
  assert.match(occasion('2028-12-25',custom),/小禾/);
  assert.equal(occasion('2028-12-25',{...custom,enabled:false}),'');
  assert.equal(occasion('2026-02-16',{...custom,builtins:false}),'');
});

test('calendar validation, migration and corrupt-data fallback',()=>{
  assert.deepEqual(loadCalendar(),{enabled:true,builtins:true,events:[]});
  assert.equal(loadCalendar({events:123}).enabled,false);
  assert.deepEqual(validateCalendar(custom),custom);
  for(const patch of [{date:'02-30'},{date:'2026-01-01'},{hint:'a'.repeat(81)},{name:''},{kind:'other'}])
    assert.throws(()=>validateCalendar({...custom,events:[{...custom.events[0],...patch}]}));
  assert.throws(()=>validateCalendar({...custom,events:custom.events.concat(custom.events)}));
});

test('never replace ongoing, paid, travel or meetup slots',()=>{
  const row={start_at:'2027-01-01T17:00:00',activity:'测试',status:'planned'};
  const blocked=[{block_kind:'work'},{job_id:'job'},{trip_id:'trip'},{meetup_id:'1'},{status:'active'},
    {start_at:'2027-01-01T08:00:00'},{activity:'准备入睡'}].map(extra=>({...row,...extra}));
  const before=structuredClone(blocked);
  const free={...row};
  includeOccasion([...blocked,free],'新年','2027-01-01T10:00');
  assert.deepEqual(blocked,before);
  assert.match(free.activity,/新年/);
});

test('calendar survives a restart, applies once to plans and manual review, respects disabling',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-12-24T10:00:00+08:00')});
  const root=mkdtempSync(join(tmpdir(),'city-festival-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cfg={...CITY_LIFE_DEFAULTS,enableSharedCity:false,enableAiAutonomy:false,enableComfy:false};
  const create=()=>new CityLifeEngine(root,()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  create().saveFestivals(custom);
  const e=create();
  e.moodHint=async()=>'';
  e.refreshWeather=async()=>({city:'测试城',condition:'晴',temp_c:20,temp_min_c:16,temp_max_c:23,is_rain:false});
  assert.deepEqual(e.getStateSnapshot().festivals.events,custom.events);
  const count=plan=>plan.blocks.filter(b=>b.activity.includes('准备生日音乐盒')).length;
  assert.equal(count(await e.generatePlan('2026-12-25')),1);
  const revised=await e.rejectPlan('想在家休息','2026-12-25');
  assert.equal(revised.ok,true);
  assert.equal(count(revised.plan),1);
  e.saveFestivals({...custom,enabled:false});
  assert.equal(count(await e.generatePlan('2026-12-25')),0);
});
