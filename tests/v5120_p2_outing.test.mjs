import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {CityLifeEngine} from '../src/engine.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
import {bindCityLifeTools} from '../src/tools.ts';

const day='2027-01-03';
function setup(t,time='14:00'){
  t.mock.timers.enable({apis:['Date'],now:Date.parse(day+'T'+time+':00Z')});
  const root=mkdtempSync(join(process.cwd(),'.p2-test-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const create=(name='哈基米')=>{
    const cfg={...CITY_LIFE_DEFAULTS,characterName:name,enableSharedCity:true,enableSocial:true,
      enableDailyLife:true,enableAiAutonomy:true,sharedRoomId:'p2'};
    return new CityLifeEngine(join(root,name),()=>cfg,'UTC',{sharedHubDir:join(root,'hub')});
  };
  const e=create();
  Object.assign(e.state.home,{task:'绘制明信片',progress:50,door:'open'});
  e.state.living={wearing:'蓝色风衣'};
  return {e,create};
}
const self=e=>e.homeAction('homeHub').members[e.sharedHub.instanceId];
const phone=(e,action,value)=>e.phoneAction(action,{...e.phoneStatus(),value});
const memories=e=>e.state.memories.filter(m=>m.category==='meetup');
function checkPaused(m){
  assert.equal(m.ongoing_task_paused,true);
  assert.equal(m.active_task,'');
  assert.equal(m.ongoing_task,'绘制明信片');
  assert.equal(m.paused_task,m.ongoing_task);
  assert.equal(m.paused_progress,50);
  assert.equal(m.ongoing_progress,50);
  assert.equal(m.ootd_name,'蓝色风衣');
  assert.ok(m.stage_status_label);
}

test('5.12 arbitrary destinations work with no plan and publish an immediate Loft departure',t=>{
  const {e,create}=setup(t);
  const name='万象城吃火锅',activity='和主人吃火锅';
  assert.deepEqual(e.adjustTodayFromChat('  ',activity),{ok:false,message:'请告诉我准备去哪儿呀。'});
  assert.equal(e.state.plansByDate[day],undefined);
  assert.equal(e.adjustTodayFromChat(name,activity).ok,true);
  const block=e.getStateSnapshot().active_block;
  assert.equal(block.poi_id,'outing:'+createHash('sha1').update(name).digest('hex').slice(0,10));
  assert.equal(block.is_indoor,false);
  assert.equal(block.status,'modified');
  assert.ok(!e.state.cityMap.pois.some(p=>p.poi_id===block.poi_id));
  assert.equal(e.state.home.lastPlace,name);
  const member=self(e);
  assert.equal(member.is_home,false);
  assert.equal(member.door_state,'out');
  assert.equal(member.is_owner_outing,true);
  assert.equal(member.away_detail.place,name);
  assert.equal(member.away_detail.activity,activity);
  checkPaused(member);
  const peer=create('芒');
  peer.syncSharedCity();
  assert.equal(peer.sharedPeers[0].currentPoi.name,name);
  const shared=peer.homeAction('homeHub').members[e.sharedHub.instanceId];
  assert.equal(shared.is_owner_outing,true);
  checkPaused(shared);
});

test('5.12 a 23:15 owner outing survives settlement and midnight until the exclusive end',t=>{
  const {e,create}=setup(t,'23:15');
  e.state.home.door='sleeping';
  const now=new Date();
  assert.ok(e.adjustTodayFromChat('星光夜市','睡觉前一起吃夜宵',{now}).ok);
  assert.equal(e.state.home.door,'open');
  const [block]=e.state.plansByDate[day].blocks;
  assert.equal(block.start_at,day+'T23:15:00');
  assert.equal(block.end_at,'2027-01-04T00:45:00');
  assert.equal(e.getSleepState(now,block).is_sleeping,false);
  assert.equal(self(e).door_state,'out');
  t.mock.timers.tick(60*60000);
  const reloaded=create();
  assert.equal(reloaded.getStateSnapshot().active_block.poi_name,'星光夜市');
  assert.equal(reloaded.getSleepState().is_sleeping,false);
  assert.equal(self(reloaded).door_state,'out');
  assert.equal(self(reloaded).is_home,false);
  t.mock.timers.tick(30*60000);
  assert.equal(reloaded.getStateSnapshot().active_block,null);
  assert.equal(reloaded.state.plansByDate[day].blocks[0].status,'completed');
  assert.equal(self(reloaded).door_state,'sleeping');
  assert.equal(self(reloaded).is_owner_outing,false);
});

test('5.12 active leisure wins over future plans and tool companions normalize names, aliases and online IDs',async t=>{
  const {e,create}=setup(t);
  const peer=create('小青');
  peer.syncSharedCity();
  e.syncSharedCity();
  const home=e.state.cityMap.home_poi_id;
  const active={block_id:'a',status:'active',start_at:day+'T13:00:00',end_at:day+'T15:00:00',poi_id:home,activity:'看书'};
  const next={...active,block_id:'b',status:'planned',start_at:day+'T16:00:00',end_at:day+'T17:00:00'};
  e.state.plansByDate[day]={date:day,blocks:[active,next]};
  const tool=bindCityLifeTools(e).find(x=>x.name==='citylife_adjust');
  assert.ok(tool.parameters.properties.companions);
  const result=await tool.handler({poi_name:'云海步道',activity:'一起散步',companions:'澜, 芒'});
  for(const value of ['云海步道','一起散步','澜、芒'])assert.ok(result.includes(value));
  assert.deepEqual(active.companions,['澜','芒']);
  assert.equal(next.poi_id,home);
  assert.equal(next.status,'planned');
  assert.ok(e.state.memories.some(m=>m.category==='owner_interaction'&&m.summary.includes('澜、芒')));
  await tool.handler({poi_name:'云海步道',activity:'一起散步',
    companions:['大肥鱼、肥鱼','阿芒 龙娘','GPT','哈基米',peer.sharedHub.instanceId]});
  assert.deepEqual(active.companions,['澜','芒','龙娘GPT','哈基米','小青']);
  peer.syncSharedCity();
  assert.deepEqual(peer.sharedPeers[0].activeBlock.companions,active.companions);
});

test('5.12 sleeping pauses the display without losing task or outfit and waking resumes it',t=>{
  const {e}=setup(t);
  e.state.home.door='sleeping';
  checkPaused(self(e));
  e.state.home.door='open';
  const awake=self(e);
  assert.equal(awake.is_home,true);
  assert.equal(awake.ongoing_task_paused,false);
  assert.equal(awake.active_task,'绘制明信片');
  assert.equal(awake.ongoing_progress,50);
});

test('5.12 accepted private plans settle once per participant, only on ticks or explicit settlement',async t=>{
  const {e:a,create}=setup(t),b=create('芒');
  for(const e of [a,b]){
    await phone(e,'on');
    await phone(e,'pocket_on',true);
  }
  const box=e=>e.phoneStatus().pocket;
  await phone(a,'pocket_invite',{to:box(b).self,kind:'约饭'});
  const [card]=box(b).plans;
  assert.equal(card.status,'pending');
  assert.equal(a.settleAcceptedPairPlans(new Date(card.start)),0);
  await phone(b,'pocket_accept',card.id);
  assert.equal(box(a).plans[0].status,'accepted');
  assert.equal(b.settleAcceptedPairPlans(),0);
  t.mock.timers.tick(card.start-Date.now());
  a.getStateSnapshot();
  b.getStateSnapshot();
  assert.equal(box(a).moments.length,0);
  assert.equal(memories(b).length,0);
  await a.phoneTick();
  assert.equal(a.settleAcceptedPairPlans(),0);
  assert.deepEqual(box(b).moments,box(a).moments);
  assert.equal(memories(b).length,0);
  t.mock.timers.tick(card.end-Date.now()+1);
  assert.equal(b.settleAcceptedPairPlans(),1);
  assert.deepEqual(box(b).moments,box(a).moments);
  for(const e of [a,b,create(),create('芒')]){
    assert.equal(e.settleAcceptedPairPlans(),0);
    assert.equal(box(e).plans[0].status,'fulfilled');
    assert.deepEqual(box(e).moments.map(m=>m.id),[card.id]);
    assert.equal(memories(e).length,1);
    assert.match(memories(e)[0].summary,/如约见面.*吃了饭/);
  }
});
