import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CityLifeEngine} from '../src/engine.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
import {slot,excerpt,load,readPage,blocked,reserve,pages} from '../src/phone.ts';

const sample='<main><p>一段来自公开网页的合成正文，仅用于设备测试，长度超过二十五个字符。</p></main>';
const response=()=>new Response(sample,{headers:{'Content-Type':'text/html; charset=utf-8'}});
const time=Date.parse('2026-12-21T10:00:00+08:00');
function setup(t){
  t.mock.timers.enable({apis:['Date'],now:time});
  const root=mkdtempSync(join(tmpdir(),'phone-beta-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cfg={...CITY_LIFE_DEFAULTS,enableDailyLife:true,enableAiAutonomy:true,characterName:'one'};
  const create=()=>new CityLifeEngine(root,()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  const e=create(),day='2026-12-21';
  const block={block_id:'test',start_at:day+'T09:30:00',end_at:day+'T10:30:00',status:'active',
    poi_id:e.state.cityMap.home_poi_id,block_kind:'leisure',activity:'在家自由放松'};
  e.state.plansByDate[day]={date:day,blocks:[block]};
  const act=(a,value)=>e.phoneAction(a,{...e.phoneStatus(),value});
  return {e,create,act,cfg,block};
}

import {origin,valid,parseChoice} from '../src/leisure.ts';
async function enabled(t){
 const s=setup(t);for(const a of ['on','online','auto','leisure_on'])await s.act(a);return s;
}
test('strict choice, no duplicate actions or unexpected fields',()=>{
 assert.equal(parseChoice('{"choice":"read"}',['read']),'read');
 for(const s of ['{"choice":"video"}','{"choice":"read","choice":"read"}','{"choice":"read","url":"x"}','null'])
 assert.equal(parseChoice(s,['read']),'');
});
test('slot bounds, protected blocks and invalidation',t=>{
 const {block:b,e}=setup(t),w={start:'09:55',end:'10:05'};
 b.free_time=w;b.free_origin=origin(b);
 assert.ok(valid(b,w,[b],b.poi_id));
 assert.ok(e.phoneContext(new Date()).free);
 for(const bad of [{start:'09:00',end:'10:01'},{start:'09:50',end:'09:54'},{start:'09:60',end:'10:05'}])
 assert.equal(valid(b,bad,[b],b.poi_id),false);
 assert.equal(valid(b,w,[b,{...b}],b.poi_id),false);
 for(const activity of ['睡觉','赶车','吃饭','练功','上班','约会'])assert.equal(valid({...b,activity},w,[b].slice(1),b.poi_id),false);
 b.activity='自由喝茶';assert.equal(e.phoneContext(new Date()).free,null);
});
test('daily cap persists and rejects extra ticks, offline revokes',async t=>{
 const {e,act,block,create}=await enabled(t);let n=0;
 e.setCognition(async()=>{n++;return '{"choice":"rest"}'});
 await Promise.all([e.phoneTick(),e.phoneTick()]);
 assert.equal(n,1);
 for(const minute of [31,32,33]){block.start_at='2026-12-21T09:'+minute+':00';await e.phoneTick();}
 assert.equal(n,2);assert.equal(create().phoneStatus().decisions,2);
 await act('offline');assert.equal(e.phoneStatus().leisure,false);
});
test('late result after revoke never starts reading',async t=>{
 const {e,act}=await enabled(t);let done,reads=0;
 t.mock.method(globalThis,'fetch',async()=>{reads++;return response()});
 e.setCognition(()=>new Promise(r=>done=r));
 const pending=e.phoneTick();await act('offline');done('{"choice":"read"}');await pending;
 assert.equal(reads,0);
});
test('authorized choice reads once and stores article',async t=>{
 const {e}=await enabled(t);let n=0;
 t.mock.method(globalThis,'fetch',async()=>{n++;return response()});
 e.setCognition(async()=>'{"choice":"read"}');
 await e.phoneTick();await e.phoneTick();assert.equal(n,1);assert.ok(e.phoneStatus().article);
});
test('regenerate preserves active block and annotates new leisure',async t=>{
 const {e,block}=await enabled(t);
 e.refreshWeather=async()=>({city:'城',condition:'晴',is_rain:false,temp_c:22});
 e.tryPlanDay=()=>[{...block,block_id:'new',start_at:'2026-12-21T18:30:00',end_at:'2026-12-21T20:00:00',status:'planned'}];
 e.setCognition(async()=>JSON.stringify({windows:[{i:2,start:'18:40',end:'19:30'}]}));
 const plan=await e.generatePlan('2026-12-21',{withImages:false,runAutonomy:false});
 assert.equal(plan.blocks[0].block_id,block.block_id);
 assert.equal(plan.blocks[1].block_kind,'work');assert.equal(plan.blocks[1].free_time,undefined);assert.equal(plan.blocks[2].free_time?.start,'18:40');
});


test('30 days with four isolated companions, repeated ticks and restart',async t=>{
 t.mock.timers.enable({apis:['Date'],now:time});
 const root=mkdtempSync(join(tmpdir(),'leisure-month-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 let count=0;
 for(let id=0;id<4;id++){
  const cfg={...CITY_LIFE_DEFAULTS,enableDailyLife:true,enableAiAutonomy:true,characterName:'sim'+id};
  const create=()=>new CityLifeEngine(join(root,String(id)),()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  let e=create();
  t.mock.timers.setTime(time);
  for(const a of ['on','online','auto','leisure_on'])await e.phoneAction(a,e.phoneStatus());
  for(let d=0;d<30;d++){
   const now=time+d*86400000;t.mock.timers.setTime(now);
   const day=e.todayStr();
   if(d===15)e=create();
   e.setCognition(async()=>{count++;return '{"choice":"rest"}'});
   const block={block_id:'test',status:'active',poi_id:e.state.cityMap.home_poi_id,block_kind:'leisure',activity:'在家自由放松'};
   e.state.plansByDate[day]={date:day,blocks:[block]};
   for(const hour of [10,12,14]){
    block.start_at=day+'T'+hour+':00:00';block.end_at=day+'T'+hour+':30:00';
    t.mock.timers.setTime(now+(hour-10)*3600000);
    await e.phoneTick();await e.phoneTick();
   }
   assert.equal(e.phoneStatus().decisions,2);
  }
 }
 assert.equal(count,240);
});
test('custom model only uses HTTPS, does not send chat or key in body',async t=>{
 const {e}=await enabled(t);
 const env={CITY_LEISURE_URL:'https://example.invalid/v1/chat/completions',CITY_LEISURE_KEY:'fake-only',CITY_LEISURE_MODEL:'fake'};
 for(const [k,v] of Object.entries(env)){
  const old=process.env[k];process.env[k]=v;
  t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old});
 }
 let sent;
 t.mock.method(globalThis,'fetch',async(url,opts)=>{sent={url,opts};return Response.json({choices:[{message:{content:'{"choice":"rest"}'}}]});});
 process.env.CITY_LEISURE_URL='http://example.invalid/v1/chat/completions';
 await e.phoneTick();assert.equal(sent,undefined);
 process.env.CITY_LEISURE_URL=env.CITY_LEISURE_URL;
 await e.phoneTick();assert.equal(sent.url,env.CITY_LEISURE_URL);
 assert.equal(sent.opts.redirect,'error');assert.ok(!sent.opts.body.includes('fake-only'));
 assert.equal(e.phoneStatus().choice,'休息');
});
