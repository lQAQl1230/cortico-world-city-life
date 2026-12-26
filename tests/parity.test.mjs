import {test} from 'node:test';
import assert from 'node:assert/strict';
import {allocate,arrange,project,purchase} from '../src/goals.ts';
import {route,check,visit} from '../src/streets.ts';
import {GOODS} from '../src/living.ts';
import {connection,share,lookup,comments} from '../src/channels.ts';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CityLifeEngine} from '../src/engine.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
const day='2026-12-21',time=Date.parse(day+'T10:00:00+08:00');
const mock=()=>({day,id:'sim',balance:5000,hour:10,minute:0,enabled:true,rain:false,emit(){},pay(n){this.balance-=n;return true}});
function setup(t){
 t.mock.timers.enable({apis:['Date'],now:time});
 const root=mkdtempSync(join(tmpdir(),'goal-'));
 t.after(()=>rmSync(root,{recursive:true,force:true}));
 const cfg={...CITY_LIFE_DEFAULTS,enableDailyLife:true,enableAiAutonomy:true,characterName:'sim'};
 const create=()=>new CityLifeEngine(root,()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
 const e=create();e.state.wallet.balance=5000;
 return {e,create,cfg,act:(a,value)=>e.phoneAction(a,{...e.phoneStatus(),value})};
}
test('cent allocation preserves and shrinks shared savings over 5000 balances',()=>{
 let gs=[5,3,2].map(weight=>({price:100*weight,saved:0,weight}));
 assert.deepEqual(allocate(250,gs),[50,30,20]);
 assert.deepEqual(allocate(150.01,gs),[.01,0,0]);
 for(let i=0;i<5000;i++){
   const balance=(i*7937%150000-20000)/100;
   const parts=allocate(balance,gs);
   assert.equal(Math.round(parts.reduce((a,b)=>a+b,0)*100),Math.max(0,Math.min(100000,Math.round(balance*100)-15000)));
   parts.forEach((v,k)=>{assert.ok(v>=0&&v<=gs[k].price);gs[k].saved=v});
 }
});
test('legacy wish survives; selected clothing charged once, no extra coins',()=>{
 const c=mock(),s={wish:{...GOODS[0]}};
 const [trip,item,outfit]=arrange(s,c,GOODS);
 assert.equal(item.name,GOODS[0].name);
 assert.equal(purchase(s,{...c,debt:1},GOODS,'outfit',outfit.name),'');
 assert.equal(purchase(s,{...c,busy:true},GOODS,'outfit',outfit.name),'');
 assert.ok(purchase(s,c,GOODS,'outfit',outfit.name));
 assert.equal(s.wearing,outfit.name);assert.equal(c.balance,5000-outfit.price);
 assert.equal(purchase(s,c,GOODS,'goods',item.name),'');
 assert.equal(project(s,c,GOODS)[0].saved,trip.saved);
});
test('daily decision selects its own wardrobe, persists and survives repeat',async t=>{
 const {e,create}=setup(t);
 e.setCognition(async()=>JSON.stringify({action:'buy_goal',buy:'outfit',goals:{outfit:'宽松连帽卫衣'}}));
 const result=await e.runAutonomousLifeTick();
 assert.equal(result.action,'buy_goal');
 await e.livingTick();await e.livingTick();
 const saved=create().state;
 assert.equal(saved.living.wearing,'宽松连帽卫衣');
 assert.equal(saved.wallet.transactions.filter(row=>row.note.includes('宽松连帽卫衣')).length,1);
});
test('travel target uses quoted train fare and preserves other savings',async t=>{
 const {e}=setup(t);
 const {TRAVEL_DESTINATIONS}=await import('../src/career_travel.ts');
 const s=e.state.living,c=e.dailyLifeContext();
 const rows=arrange(s,c,GOODS,{travel:'景德镇'});
 e.resolveDestination=async()=>TRAVEL_DESTINATIONS.jingdezhen;
 const before=e.state.wallet.balance;
 e.syncAllowance=()=>{};
 await e.startTravel({query:'景德镇',mode:'train',domesticOnly:true,minimumBalance:150,visitDays:1});
 assert.equal(before-e.state.wallet.balance,rows[0].price);
 assert.equal(s.funds.goods.saved,rows[1].saved);
 assert.equal(s.lastCity,'景德镇');
});
test('movement and visits have separate windows, repeated ticks do not double count',()=>{
 const s={},c=mock(),map={city_name:'测试城',home_poi_id:'home',pois:[{poi_id:'home',name:'家',norm_x:0,norm_y:0},{poi_id:'mall',category:'mall',name:'街',norm_x:100,norm_y:20}]};
 const b={block_id:'a',start_at:day+'T10:00:00',end_at:day+'T11:00:00',travel_minutes:10,poi_id:'mall'};
 c.minute=5;assert.equal(route([b],map,c).x,50);
 visit(s,c,map,[b]);visit(s,c,map,[b]);assert.equal(s.streets.shops.length,0);
 c.minute=10;assert.equal(route([b],map,c),undefined);
 for(let i=0;i<7;i++){c.day='2026-12-'+(21+i);b.start_at=c.day+'T10:00:00';b.end_at=c.day+'T11:00:00';
 b.poi_id=map.pois[1].poi_id='map'+i;
 visit(s,c,map,[b]);b.block_id='k'+i;visit(s,c,map,[b]);}
 assert.equal(s.streets.shops[0].count,7);assert.equal(s.streets.shops[0].rank,'常驻');
 assert.equal(check('x','细心',3).skill,9);assert.equal(check('x','谨慎',3).affinity,10);
});
test('handoff opt-in scoped to owner, model switch revokes autoplay selection',async t=>{
 const {e,act,cfg}=setup(t);await act('on');await act('online');await act('leisure_on');
 assert.equal(e.phoneStatus().continuity,'');await act('handoff_on');
 assert.match(e.phoneStatus().continuity,/生活交接/);
 await act('model','host');assert.equal(e.phoneStatus().leisure,false);
 cfg.characterName='other';assert.equal(e.phoneStatus().continuity,'');
});
const key='BV0000000000?p=2',p={owner:'owner',enabled:true,online:true,journal:true,entries:[{key,seconds:20}]};
const mockTarget='1'.repeat(6),mockBot='2'.repeat(6);
const env={CITY_CHANNEL_OWNER:'owner',CITY_QQ_TARGET:mockTarget,CITY_QQ_BOT:mockBot,CITY_QQ_PORT:'3000',CITY_QQ_TOKEN:'fake',CITY_BILI_SESSION:'fake'};
test('private share requires same account, confirmation binding and live owner',async()=>{
 const cfg=connection(p,env);let sent=0,claim=0;
 const send=async(url,o)=>{
  if(url.endsWith('get_login_info'))return Response.json({status:'ok',retcode:0,data:{user_id:Number(mockBot)}});
  assert.equal(claim,1);assert.equal(JSON.parse(o.body).user_id,Number(mockTarget));sent++;
  return Response.json({status:'ok',retcode:0,data:{message_id:3}});
 };
 const run=(ok,opts)=>share(p,key,cfg.binding,()=>ok,()=>claim++,new AbortController().signal,send,opts);
 await assert.rejects(run(false,env));await assert.rejects(run(true,{...env,CITY_QQ_TARGET:'9'.repeat(6)}));
 await assert.rejects(run(true,{...env,CITY_CHANNEL_OWNER:'other'}));
 await run(true,env);assert.equal(sent,1);
});
test('no shared login fallback; public comments omit session, sanitize and fold',async()=>{
 let count=0;const signal=new AbortController().signal;
 const send=async(url,o)=>{assert.deepEqual(o.headers,{});count++;return Response.json({code:0,data:{aid:2,bvid:key.slice(0,12),replies:[{content:{message:'看到了'}}]}})};
 await assert.rejects(lookup({...p,owner:'other'},'follow','',signal,send,env));assert.equal(count,0);
 assert.deepEqual(await lookup(p,'comments',key,signal,send,env),['看到了']);
 assert.deepEqual(comments(['@某人','a.com','https://x','内容','内容','[CQ:xx]'].map(message=>({content:{message}}))),['内容']);
});

import {dress,clothes} from '../src/goals.ts';
test('wardrobe rotates on day boundaries and preserves manual choice',()=>{
 assert.equal(clothes.length,21);
 const s={wardrobe:['宽松连帽卫衣','雨衣雨靴套装']};
 dress(s,{day,rain:true});assert.equal(s.wearing,'雨衣雨靴套装');
 s.wearing='宽松连帽卫衣';dress(s,{day,rain:true});assert.equal(s.wearing,'宽松连帽卫衣');
 dress(s,{day:'2026-12-22',rain:true});assert.equal(s.wearing,'雨衣雨靴套装');
});

import {learn,mastery} from '../src/streets.ts';
test('five successful checks unlock only the relevant mastery',()=>{
 const s={};learn(s,'rain',false);
 for(let n=0;n<4;n++)learn(s,'rain',true);
 assert.deepEqual(mastery(s),[]);
 assert.match(learn(s,'rain',true),/雨天老司机/);
 assert.deepEqual(mastery(JSON.parse(JSON.stringify(s))),['雨天老司机']);
 assert.equal(check('seed','',0,true,'rain',s.wins.rain).masteryBonus,8);
 assert.equal(check('seed','',0,false,'food',s.wins.food).masteryBonus,0);
});

import {schedule} from '../src/streets.ts';
test('schedule distinguishes gaps from missing plans at exact boundaries',()=>{
 const at=(time)=>day+'T'+time+':00';
 const b=(start,end,status)=>({start_at:at(start),end_at:at(end),status,activity:'散步'});
 const plan={blocks:[b('14:00','15:00','modified'),b('10:00','11:00','active'),b('12:00','13:00','cancelled')]};
 for(const [h,p] of [['09:00','upcoming'],['10:00','active'],['11:00','between'],['12:00','between'],['14:00','active'],['15:00','finished']]){
  const v=schedule(plan,at(h));assert.equal(v.plan_phase,p);assert.equal(v.has_plan,true);
  if(p==='between'){assert.equal(v.active,null);assert.equal(v.next_start,'14:00');assert.match(v.label,/行程间歇/)}
 }
 assert.equal(schedule(null,at('09:00')).has_plan,false);
 assert.equal(schedule({blocks:[]},at('09:00')).plan_phase,'empty');
 assert.equal(schedule({blocks:[plan.blocks[2]]},at('09:00')).plan_phase,'cancelled');
});
