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
test('default offline; toggles, refresh and unknown sources never fetch',async t=>{
  const {e,act}=setup(t);
  const f=t.mock.method(globalThis,'fetch',async()=>response());
  assert.equal(e.phoneStatus().enabled,false);
  await assert.rejects(act('online'));
  await act('on');
  await assert.rejects(act('read'));
  await assert.rejects(act('source','https://example.com'));
  await assert.rejects(act('save','cat'));
  await act('online');
  await e.phoneTick();
  assert.equal(f.mock.callCount(),0);
  assert.equal(e.phoneStatus().remaining,2);
});
test('successful read, same-slot suppression, saved items and budget survive restart',async t=>{
  const {e,create,act,block}=setup(t);
  const f=t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,pages.mars[1]);assert.equal(options.credentials,'omit');assert.equal(options.redirect,'error');
    return response();
  });
  const balance=e.state.wallet.balance;
  await act('on');await act('online');await act('source','mars');await act('auto');
  await e.phoneTick();
  assert.equal(e.phoneStatus().article.text,excerpt(sample));
  await act('save','mars');
  await e.phoneTick();await assert.rejects(act('read'));
  const restored=create().phoneStatus();
  assert.equal(restored.remaining,1);assert.equal(restored.saved[0].key,'mars');
  t.mock.timers.setTime(time+3600000);
  block.start_at='2026-12-21T11:00:00';block.end_at='2026-12-21T11:30:00';
  await act('read');await act('clear');await act('off');await act('on');await act('online');
  assert.equal(e.phoneStatus().remaining,0);assert.equal(e.phoneStatus().article,null);
  assert.equal(e.state.wallet.balance,balance);
  assert.equal(f.mock.callCount(),2);
});
test('auto disabled by job, meeting, plan overlap, game, illness, no autonomy and non-leisure',async t=>{
  const {e,act,cfg,block}=setup(t);
  const f=t.mock.method(globalThis,'fetch',async()=>response());
  await act('on');await act('online');await act('auto');
  for(const patch of [{job_id:'x'},{meetup_id:'m'},{activity:'睡觉休息'},{activity:'自由练习'},{travel_minutes:10},
    {block_kind:'travel'},{poi_id:'out'},{activity_cost:12},{status:'cancelled'},{status:'completed'}]){
    const copy={...block};Object.assign(block,patch);await e.phoneTick();
    for(const key of Object.keys(patch))delete block[key];Object.assign(block,copy);
  }
  const blocks=e.state.plansByDate['2026-12-21'].blocks;
  blocks.push({...block});await e.phoneTick();blocks.pop();
  e.state.living.computer={session:{}};await e.phoneTick();delete e.state.living.computer;
  e.state.living.health={sick:true};await e.phoneTick();delete e.state.living.health;
  cfg.enableAiAutonomy=false;await e.phoneTick();
  assert.equal(f.mock.callCount(),0);
});
test('revoke in flight, reject parallel read, ignore late result and retain charge',async t=>{
  const {e,act}=setup(t);
  let finish,signal;
  t.mock.method(globalThis,'fetch',async(_,options)=>{signal=options.signal;return new Promise(r=>finish=r);});
  await act('on');await act('online');await act('auto');
  const work=e.phoneTick();await assert.rejects(act('read'));
  await act('offline');assert.ok(signal.aborted);finish(response());await work;
  assert.equal(e.phoneStatus().article,null);assert.equal(e.phoneStatus().auto,false);
  assert.equal(e.phoneStatus().remaining,1);
});
test('identity and stale UI isolation',async t=>{
  const {e,act,cfg}=setup(t);
  const stale=await act('on');await act('online');
  await assert.rejects(e.phoneAction('auto',stale));
  cfg.characterName='two';
  assert.equal(e.phoneStatus().online,false);
  await assert.rejects(e.phoneAction('online',stale));
  await act('on');cfg.characterName='one';assert.equal(e.phoneStatus().online,true);
});
test('failed read counted; save failure never dispatches',async t=>{
  const {e,act}=setup(t);
  const f=t.mock.method(globalThis,'fetch',async()=>new Response('unavailable',{status:503}));
  await act('on');await act('online');
  const save=e.save;e.save=()=>{throw Error('disk full');};
  await assert.rejects(act('read'));assert.equal(f.mock.callCount(),0);
  e.save=save;await act('read');assert.equal(e.phoneStatus().remaining,1);
  assert.ok(e.phoneStatus().failed);assert.equal(e.phoneStatus().article,null);
});
test('bounded extraction discards scripts, navigation and non-html',async t=>{
  const source='<nav><p>do not read this navigation text please</p></nav>'+sample+'<script>hidden</script>';
  assert.equal(excerpt(source),excerpt(sample));
  assert.equal(excerpt('<p>'+'文'.repeat(900)+'</p>').length,420);
  const f=t.mock.method(globalThis,'fetch',async()=>new Response(sample));
  await assert.rejects(readPage('unknown',new AbortController().signal));
  assert.equal(f.mock.callCount(),0);
  await assert.rejects(readPage('cat',new AbortController().signal));
  f.mock.mockImplementation(async()=>new Response('x'.repeat(1800001),{headers:{'content-type':'text/html'}}));
  await assert.rejects(readPage('cat',new AbortController().signal));
});
test('four identities, thirty days, two attempts a day, no rollover on clock rollback',()=>{
  for(const id of ['a','b','c','d']){
    const p=load({owner:id,enabled:true,online:true},id);
    for(let i=1;i<=30;i++){
      const day='2026-11-'+String(i).padStart(2,'0');
      reserve(p,day,'am');assert.ok(blocked(p,day,'am',false));
      reserve(p,day,'pm');assert.throws(()=>reserve(p,day,'late'));
      assert.throws(()=>reserve(p,'2026-10-31','other'));
    }
  }
});
test('existing background tick reads only with extra consent and stays in its slot',async t=>{
  const {e,act}=setup(t);
  for(const k of ['ensureTodayPlan','syncAllowance','settleTodayBlocks','settleWeek','livingTick','syncSharedCity'])t.mock.method(e,k,()=>{});
  const f=t.mock.method(globalThis,'fetch',async()=>response());
  await act('on');await act('online');await e.backgroundTick();
  assert.equal(f.mock.callCount(),0);
  await act('auto');await e.backgroundTick();await e.backgroundTick();
  assert.equal(f.mock.callCount(),1);
  assert.equal(e.phoneStatus().article.key,'cat');
  assert.equal(e.phoneStatus().remaining,1);
});
test('stale cancel and world shutdown discard pending result',async t=>{
  const {e,act}=setup(t);
  let finish;
  t.mock.method(globalThis,'fetch',()=>new Promise(r=>finish=r));
  await act('on');await act('online');const prev=await act('auto');
  const pending=e.phoneTick();
  await e.phoneAction('offline',prev);
  finish(response());await pending;
  assert.equal(e.phoneStatus().online,false);
  assert.equal(e.phoneStatus().article,null);
  e.setPhoneRunning(false);
  await assert.rejects(act('online'));
});
test('excerpt ends on sentence boundary instead of cutting a word',()=>{
  const line='一个完整句子。'.repeat(100);
  assert.ok(excerpt('<p>'+line+'</p>').endsWith('。'));
});
import {canonical,Counter,verified,permitted,measure} from '../src/video.ts';
const vid='BV0000000000';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('exact video or canonical HTTPS link, strip tracking, reject unrelated targets',()=>{
  assert.equal(canonical(vid),vid+'?p=1');
  assert.equal(canonical('https://www.bilibili.com/video/'+vid+'/?p=3&ref=discarded'),vid+'?p=3');
  for(const v of ['https://example.com/'+vid,vid+'?p=0',vid+'?p=2&p=3',vid+'?p=x','',vid+'/more',null])assert.throws(()=>canonical(v));
  const url='https://www.bilibili.com/video/'+vid+'/?p=1';
  assert.ok(permitted(url,'document',url));
  assert.ok(!permitted(url+'2','document',url));
  assert.ok(!permitted('https://foo.bilivideo.com.example.org/file','media',url));
  assert.ok(!permitted('http://a.bilivideo.com/file','media',url));
});
test('seeks, frozen frames, repeats and discontinuities do not count',()=>{
  const clock=new Counter();
  const feed=(pos,t,frames,epoch=0)=>clock.feed({valid:true,pos,frames,epoch},t);
  feed(0,0,1);feed(1,1,2);feed(2,2,2);feed(20,3,3);feed(0,4,4,1);feed(1,5,5,1);
  assert.equal(clock.seconds(),1);
  feed(2,6,6,1);assert.equal(clock.seconds(),2);
  for(const args of [[0,3,.5],[0,0,.5],[0,1,3],[1,0,1],[0,NaN,1]])assert.equal(verified(...args),0);
});
test('different video or episode never accepted',async()=>{
  const page={evaluate:async()=>({bv:vid,part:3})};
  await assert.rejects(measure(page,vid+'?p=1',performance.now()+1000,new AbortController().signal,()=>{}),/分集/);
});
test('video without web: once only; no duplicate after reload, record expires',async t=>{
  const {e,act,create}=setup(t);
  let starts=0;
  e.playTrial=async(k,s,cb)=>{starts++;cb(8);return 8};
  await assert.rejects(act('video_once',vid));
  await act('on');await act('video_once',vid);await flush();
  assert.equal(e.phoneStatus().online,false);
  assert.equal(e.phoneStatus().trial.seconds,8);
  assert.equal(e.phoneStatus().remaining,1);
  assert.equal(create().phoneStatus().trial.status,'done');
  await e.phoneTick();assert.equal(starts,1);
  t.mock.timers.setTime(time+86400001);
  await e.phoneTick();assert.equal(e.phoneStatus().trial,null);
});
test('one shared daily counter and same-window exclusion across media',async t=>{
  const {e,act,block}=setup(t);
  t.mock.method(globalThis,'fetch',async()=>response());
  e.playTrial=async()=>4;
  await act('on');await act('online');await act('read');
  const p=await act('video_once',vid);
  assert.equal(p.trial.status,'queued');assert.equal(p.remaining,1);
  await assert.rejects(act('video_once',vid));
  t.mock.timers.setTime(time+3600000);
  block.start_at='2026-12-21T11:00:00';block.end_at='2026-12-21T11:30:00';
  await e.phoneTick();
  assert.equal(e.phoneStatus().trial.status,'done');
  assert.equal(e.phoneStatus().remaining,0);
  await act('clear');await assert.rejects(act('read'));await assert.rejects(act('video_once',vid));
});
test('queued cancellation and expiry spend nothing, never run while working',async t=>{
  const {e,act,block}=setup(t);
  let count=0;e.playTrial=async()=>{count++;return 1};
  block.job_id='work';await act('on');
  const p=await act('video_once',vid);
  assert.equal(p.trial.status,'queued');await act('video_cancel',p.trial.at);
  assert.equal(e.phoneStatus().trial.status,'cancelled');
  await act('video_once',vid);
  t.mock.timers.setTime(time+86400001);await e.phoneTick();
  assert.equal(count,0);assert.equal(e.phoneStatus().remaining,2);assert.equal(e.phoneStatus().trial,null);
});
test('running cancellation retains verified seconds and charge, discards late result',async t=>{
  const {e,act,create}=setup(t);
  let finish,signal;
  e.playTrial=async(k,s,cb)=>{signal=s;cb(5.1);return new Promise(r=>finish=r)};
  await act('on');const p=await act('video_once',vid);
  assert.equal(create().phoneStatus().trial.status,'interrupted');
  await assert.rejects(act('video_cancel',p.trial.at-1));
  await act('video_cancel',p.trial.at);
  assert.ok(signal.aborted);
  finish(88);await flush();
  assert.equal(e.phoneStatus().trial.status,'cancelled');
  assert.equal(e.phoneStatus().trial.seconds,5.1);
  assert.equal(e.phoneStatus().remaining,1);
});
test('stalled playback is not a natural ending; role switch hides the record',async t=>{
  const {e,act,cfg}=setup(t);
  e.playTrial=async(k,s,cb)=>{cb(60.6);throw Error('播放停滞，已停止')};
  await act('on');await act('video_once',vid);await flush();
  assert.equal(e.phoneStatus().trial.status,'interrupted');
  assert.equal(e.phoneStatus().trial.seconds,60.6);
  cfg.characterName='different';assert.equal(e.phoneStatus().trial,null);
  assert.equal(e.phoneStatus().remaining,2);
});
test('player failures never fabricate seconds and do not trigger retries',async t=>{
  const {e,act}=setup(t);
  let count=0;e.playTrial=async()=>{count++;throw Error('no player')};
  await act('on');await act('video_once',vid);await flush();await e.phoneTick();
  assert.equal(e.phoneStatus().trial.status,'failed');
  assert.equal(e.phoneStatus().trial.seconds,0);assert.equal(count,1);
});
import {shortlist,matches,choose,pick,collect,reviewPrompt,checkedReview} from '../src/discovery.ts';
const line1='鲸鱼会通过水中的声音彼此联系。',line2='不同鲸群发出的声音有不同的节奏。';
const lines=[{at:1,text:line1},{at:4,text:line2}];
test('local terms, saved interests, cooldown and discovery',()=>{
  assert.equal(pick({saved:[]},'海洋 private',0),'ocean');
  assert.equal(pick({saved:['moon']},'',0),'moon');
  assert.equal(choose(['art','music'],['art','music'],1)==='art',false);
  assert.notEqual(choose(['art'],[],4),'art');
  assert.throws(()=>pick({},'a'.repeat(61),0));
});
test('reject promoted, repeated, unrelated and inconsistent video cards',()=>{
 const card={title:'鲸鱼科普',duration:'04:03',bvid:vid};
 assert.equal(shortlist([card],'ocean',[vid]).length,0);
 assert.equal(shortlist([{...card,title:'鲸鱼电影解说'},card,card],'ocean',[]).length,1);
 assert.equal(shortlist([card],'music',[]).length,0);
 const row=shortlist([card],'ocean',[])[0],d={...card,zone:'科学',desc:'认识鲸鱼',seconds:243};
 assert.ok(matches(row,d,'ocean'));
 for(const patch of [{zone:'影视'},{seconds:2420},{zone:'',desc:''},{title:'其他'},{bvid:'BV1111111111'}])
   assert.equal(matches(row,{...d,...patch},'ocean'),false);
});
test('bound subtitle timestamps, deduplicate, cap, require quoted evidence',()=>{
 const out=[];
 collect(out,1,[{start:2,end:4,text:'future'},{start:0,end:2,text:line1}]);
 collect(out,1,[{start:0,end:2,text:line1}]);
 assert.equal(out.length,1);assert.equal(reviewPrompt(out),'');
 collect(out,4,[{start:3,end:6,text:line2}]);
 assert.deepEqual(out,lines);
 assert.equal(checkedReview({quote:'not in the clip',thought:'x'},out),undefined);
 for(let i=0;i<20;i++)collect(out,5,[{start:4,end:7,text:String(i)+'x'.repeat(99)}]);
 assert.ok(out.reduce((n,e)=>n+e.text.length,0)<=360);
});
test('interest + playback + review is a single attempt, only verified text leaves the plugin',async t=>{
 const {e,act,create}=setup(t);let calls=0;
 e.searchTrial=async(topic)=>{assert.equal(topic,'ocean');return {bvid:vid,title:'PRIVATE TITLE'}};
 e.playTrial=async(key,signal,cb,rows)=>{rows.push(...lines);return 8};
 e.setCognition(async brief=>{
   calls++;assert.ok(brief.includes(line1));assert.doesNotMatch(brief,/PRIVATE|BV000/);
   return JSON.stringify({quote:line1,thought:'声音也有自己的节奏呢。'});
 });
 await act('on');await act('video_interest_note','鲸 PRIVATE');await flush();
 const p=create().phoneStatus();
 assert.equal(p.remaining,1);assert.equal(p.trial.thought,'声音也有自己的节奏呢。');
 assert.equal(p.trial.evidence.length,2);assert.equal(calls,1);
 assert.ok(!JSON.stringify(e.state.living.phones).includes('鲸 PRIVATE'));
 assert.ok(!JSON.stringify(e.getStateSnapshot()).includes(line1));
 await act('video_forget',p.trial.at);assert.ok(!e.phoneStatus().trial.thought);
 assert.equal(e.phoneStatus().trial.seconds,8);
});
test('interest search failure consumes one attempt without playback or retry',async t=>{
 const {e,act}=setup(t);let count=0,plays=0;
 e.searchTrial=async()=>{count++;throw Error('未找到通过核对的新视频')};
 e.playTrial=async()=>{plays++;return 5};
 await act('on');await act('video_interest','海洋');await flush();await e.phoneTick();
 assert.equal(count,1);assert.equal(plays,0);assert.equal(e.phoneStatus().remaining,1);
 assert.equal(e.phoneStatus().trial.status,'failed');
});
test('no model, no consent or insufficient text does not create a reaction',async t=>{
 const {e,act}=setup(t);let calls=0;
 await act('on');await assert.rejects(act('video_note',vid));
 e.setCognition(async()=>{calls++;return null});
 e.playTrial=async()=>9;
 await act('video_note',vid);await flush();
 assert.equal(calls,0);assert.match(e.phoneStatus().trial.note,/字幕不足/);
});
test('cancel during discovery prevents later selection and playback',async t=>{
 const {e,act}=setup(t);let resolve,plays=0;
 e.searchTrial=()=>new Promise(r=>resolve=r);
 e.playTrial=async()=>{plays++;return 10};
 await act('on');const p=await act('video_interest','钢琴');
 await act('video_cancel',p.trial.at);resolve({bvid:vid,title:'钢琴'});await flush();
 assert.equal(plays,0);assert.equal(e.phoneStatus().trial.status,'cancelled');
});
test('late response after clearing the phone cannot resurrect review',async t=>{
 const {e,act}=setup(t);let resolve;
 e.playTrial=async(k,s,c,rows)=>{rows.push(...lines);return 10};
 e.setCognition(()=>new Promise(r=>resolve=r));
 await act('on');await act('video_note',vid);await flush();await act('clear');
 resolve(JSON.stringify({thought:'late',quote:line1}));await flush();
 assert.equal(e.phoneStatus().trial,null);
});
import {describe,cleanScene} from '../src/vision.ts';
import {EmotionMemoryEngine} from '../../cortico-world-emotion-memory/src/engine.ts';
import {EMOTION_MEMORY_DEFAULTS} from '../../cortico-world-emotion-memory/src/config.ts';
const origin='https://vision.invalid';
function mockVision(t){
 const env={CITY_VIDEO_VISION_MODEL:'demo',CITY_VIDEO_VISION_URL:origin+'/v1/chat/completions',CITY_VIDEO_VISION_KEY:''};
 for(const [k,v] of Object.entries(env)){
  const old=process.env[k];process.env[k]=v;
  t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old});
 }
}
test('scene rejects links, malformed output and extra lines',()=>{
 for(const s of ['https://x.com','hello\nthere','a'.repeat(121),''])assert.equal(cleanScene(JSON.stringify({scene:s})),'');
 assert.equal(cleanScene('{"scene":"蓝色天空"}'),'蓝色天空');
});
test('vision refuses destination changes, aborts and invalid frames before sending',async t=>{
 mockVision(t);let n=0;const send=async()=>{n++};
 const c=new AbortController(),frame={at:3,image:'data:image/jpeg;base64,/9j/abc'};
 await describe(frame,'https://changed.invalid',c.signal,send);
 await describe({...frame,image:'blob:bad'},origin,c.signal,send);
 c.abort();await describe(frame,origin,c.signal,send);assert.equal(n,0);
});
test('vision needs explicit consent and host, no quota for mismatch',async t=>{
 mockVision(t);const {e,act}=setup(t);await act('on');e.setCognition(async()=>null);
 for(const [a,url] of [['video_once',origin],['video_note','https://changed.invalid']])
  await assert.rejects(e.phoneAction(a,{...e.phoneStatus(),value:vid,vision:url}));
 assert.equal(e.phoneStatus().remaining,2);
});
for(const mode of ['off','enough','empty','short','fallback','bad quote','failed'])test('frame fallback '+mode,async t=>{
 mockVision(t);const {e,act,create}=setup(t);await act('on');let n=0,asks=0;
 e.playTrial=async(k,s,cb,rows,frames)=>{
   if(mode==='enough')rows.push(...lines);
   if(mode!=='empty')frames?.push({at:3,image:'PRIVATE_PIXEL'});
   return mode==='short'?5:9;
 };
 e.describeFrame=async()=>{n++;return mode==='failed'?'':'画面里有一只猫'};
 e.setCognition(async brief=>{asks++;assert.ok(!brief.includes('PRIVATE_PIXEL'));return JSON.stringify({quote:mode==='enough'?line1:mode==='bad quote'?'虚构':'画面里有一只猫',thought:'好可爱',mood:'开心'})});
 await e.phoneAction('video_note',{...e.phoneStatus(),value:vid,vision:mode==='off'?undefined:origin});await flush();
 assert.equal(n,Number(['fallback','bad quote','failed'].includes(mode)));
 assert.equal(asks,Number(['enough','fallback','bad quote'].includes(mode)));
 const p=create().phoneStatus();assert.equal(!!p.trial.thought,['enough','fallback'].includes(mode));
 assert.equal(p.remaining,1);assert.ok(!JSON.stringify(e.state).includes('PRIVATE_PIXEL'));
});
test('real emotion engine: disabled, concurrent clicks, restart and local delete',async t=>{
 const {e,act,create}=setup(t),root=mkdtempSync(join(tmpdir(),'memory-'));
 const k=Symbol.for('cortico.worlds.emotionMemory.v1'),old=globalThis[k];
 t.after(()=>{globalThis[k]=old;rmSync(root,{recursive:true,force:true})});
 const cfg={...EMOTION_MEMORY_DEFAULTS,enabled:false};
 const m=globalThis[k]=new EmotionMemoryEngine(root,()=>cfg);
 e.playTrial=async(k,s,cb,rows)=>{rows.push(...lines);return 9};
 e.setCognition(async()=>JSON.stringify({quote:line1,thought:'真喜欢小鲸鱼',mood:'开心'}));
 await act('on');await act('video_note',vid);await flush();
 const at=e.phoneStatus().trial.at;
 await assert.rejects(act('video_remember',at));cfg.enabled=true;
 const val=()=>m.getStateSnapshot().axes_meta.find(x=>x.key==='valence').value;
 const before=val();assert.equal(m.getStateSnapshot().memories.length,0);
 const res=await Promise.allSettled([act('video_remember',at),act('video_remember',at)]);
 assert.equal(res.filter(r=>r.status==='fulfilled').length,1);
 assert.ok(val()>before);assert.equal(m.getStateSnapshot().memories.length,1);
 assert.ok(create().phoneStatus().trial.linked);await assert.rejects(act('video_remember',at));
 await act('video_forget',at);assert.equal(m.getStateSnapshot().memories.length,1);
});
test('missing memory acknowledgement is visible and never retried',async t=>{
 const {e,act,create}=setup(t);
 const k=Symbol.for('cortico.worlds.emotionMemory.v1'),old=globalThis[k];let writes=0;
 t.after(()=>{globalThis[k]=old});
 globalThis[k]={getMoodPromptHint:()=>({summary:'平常'}),applyLifeEvent:()=>{writes++;throw Error('no ack')}};
 e.playTrial=async(k,s,cb,rows)=>{rows.push(...lines);return 9};
 e.setCognition(async()=>JSON.stringify({quote:line1,thought:'好喜欢'}));
 await act('on');await act('video_note',vid);await flush();
 const at=e.phoneStatus().trial.at;
 await assert.rejects(act('video_remember',at));
 assert.match(create().phoneStatus().trial.note,/待核对/);
 await assert.rejects(act('video_remember',at));assert.equal(writes,1);
});
test('autonomy opt-in, two distinct videos, no model, no third after restart',async t=>{
 const {e,act,create}=setup(t);let calls=0;
 e.searchTrial=async(topic,seen)=>{calls++;return {bvid:'BV000000000'+seen.length,title:topic}};
 e.playTrial=async()=>8;
 await act('on');await e.phoneTick();assert.equal(calls,0);
 await act('watch_on');await act('pair_on');await Promise.all([e.phoneTick(),e.phoneTick()]);
 assert.deepEqual(e.phoneStatus().recent,[vid,'BV0000000001']);assert.equal(calls,2);
 const restored=create();restored.searchTrial=e.searchTrial;restored.playTrial=e.playTrial;
 await restored.phoneTick();assert.equal(calls,2);assert.equal(restored.phoneStatus().remaining,0);
 await act('off');await act('on');assert.equal(e.phoneStatus().watch,false);
});
for(const mode of ['short','failure','work','single','cancel','review'])test('no extra auto playback: '+mode,async t=>{
 const {e,act,block}=setup(t);let n=0;
 e.searchTrial=async()=>({bvid:vid,title:'demo'});
 e.playTrial=async()=>{n++;if(mode==='work')block.job_id='work';if(mode==='failure')throw Error();if(mode==='cancel')await act('watch_off');return mode==='short'?4:9};
 await act('on');await act('watch_on');if(mode!=='single')await act('pair_on');
 if(mode==='review'){await act('video_once',vid);await flush()}
 await e.phoneTick();await e.phoneTick();
 assert.equal(n,1);assert.equal(e.phoneStatus().remaining,1);
});
function group(t){
 const {e,act,block,cfg}=setup(t);cfg.enableSharedCity=true;
 const peers=Array.from({length:4},(_,i)=>{
  const root=mkdtempSync(join(tmpdir(),'seat-'));t.after(()=>{engine.setPhoneRunning(false);rmSync(root,{recursive:true,force:true})});
  const engine=new CityLifeEngine(root,()=>({...cfg,characterName:'pet'+i}),'Asia/Shanghai',{sharedHubDir:e.sharedHubRoot});
  engine.state.plansByDate['2026-12-21']={date:'2026-12-21',blocks:[{...block,poi_id:engine.state.cityMap.home_poi_id}]};
  return engine;
 });
 t.after(()=>[e,...peers].forEach(x=>x.setPhoneRunning(false)));
 const call=(x,a,value,device='客厅电视')=>x.phoneAction(a,{...x.phoneStatus(),value,device});
 return {e,act,block,cfg,peers,call};
}
for(const count of [2,3,4])test('single player shared by '+count+' peers, admission and accounting',async t=>{
 const {e,peers,call}=group(t);const all=[e,...peers];
 for(const x of all)await call(x,'on');
 await assert.rejects(call(e,'cinema_open',vid,'手机'));
 const room=(await call(e,'cinema_open',vid,count===3?'卧室电脑':'客厅电视')).cinema;
 await assert.rejects(call(e,'cinema_start',room.code));
 for(const x of peers.slice(0,count-1))await call(x,'cinema_join',room.code);
 if(count===4)await assert.rejects(call(peers[3],'cinema_join',room.code));
 let players=0;
 e.playTrial=async(k,s,cb)=>{players++;for(const x of peers)x.syncCinema();cb(8);return 8};
 await call(e,'cinema_start',room.code);await flush();assert.equal(players,1);
 assert.equal(e.phoneStatus().remaining,1);assert.match(e.phoneStatus().screenNote,/8.0 秒/);
 for(const x of peers.slice(0,count-1)){x.syncCinema();assert.match(x.phoneStatus().screenNote,/8.0 秒/);assert.equal(x.phoneStatus().remaining,2)}
});
for(const mode of ['leave','work','disabled','stale'])test('stop shared playback on '+mode,async t=>{
 const {e,peers,call,cfg}=group(t),g=peers[0];await call(e,'on');await call(g,'on');
 const {code}=(await call(e,'cinema_open',vid)).cinema;
 await call(g,'cinema_join',code);
 let finish,signal;e.playTrial=async(k,s,cb)=>{signal=s;cb(4);return new Promise(r=>finish=r)};
 await call(e,'cinema_start',code);g.syncCinema();
 if(mode==='leave')await call(g,'cinema_leave',code);
 if(mode==='work')g.state.plansByDate['2026-12-21'].blocks[0].job_id='work';
 if(mode==='disabled')cfg.enableSharedCity=false;
 if(mode==='stale')t.mock.timers.tick(6000);
 if(mode==='work')g.syncCinema();
 e.syncCinema();assert.equal(signal.aborted,true);finish(4);await flush();
 assert.equal(e.phoneStatus().trial.status,'interrupted');
});
import {limits,mode,transcribe} from '../src/performance.ts';
import {take,snapshot} from '../src/phone.ts';
for(const [profile,daily,frames] of [['eco',2,1],['standard',10,4],['immersive',40,8]]){
 test('per profile budgets, web cap, downgrade and restore '+profile,t=>{
  let p=load({owner:'a',enabled:true,profile,online:true},'a');
  const day='2026-12-21';assert.equal(limits[profile].frames,frames);
  reserve(p,day,'web1');reserve(p,day,'web2');assert.throws(()=>reserve(p,day,'web3'));
  for(let i=2;i<daily;i++)take(p,day,'slot'+i,true);
  assert.throws(()=>take(p,day,'extra',true));p=load({...p,profile:'eco'},'a');
  assert.equal(snapshot(p,day,null,false,time).remaining,0);
  p=load({...p,profile},'a');assert.equal(p.used.length,daily);
  assert.equal(snapshot(p,'2026-12-22',null,false,time).remaining,daily);
 });
}
test('legacy data defaults, invalid profiles, explicit permission reset',async t=>{
 const {act,e,create}=setup(t);await act('on');await act('watch_on');
 assert.equal(mode('__proto__'),'eco');assert.equal(e.phoneStatus().profile,'eco');
 await assert.rejects(act('video_profile',{profile:'constructor'}));
 await assert.rejects(act('video_profile',{profile:'eco',ai:true}));
 await act('video_profile',{profile:'standard'});assert.equal(e.phoneStatus().watch,false);
 e.setCognition(async()=>null);
 await act('video_profile',{profile:'standard',ai:true,talk:true});assert.equal(create().phoneStatus().talk,true);
 await act('off');await act('on');assert.equal(e.phoneStatus().ai,false);
});
for(const profile of ['standard','immersive'])test('autonomous AI choice and '+profile+' audio policy',async t=>{
 mockVision(t);
 const {act,e}=setup(t);const prior=[process.env.CITY_VIDEO_ASR_URL,process.env.CITY_VIDEO_ASR_MODEL];
 process.env.CITY_VIDEO_ASR_URL=origin+'/v1/audio/transcriptions';process.env.CITY_VIDEO_ASR_MODEL='demo';
 t.after(()=>['CITY_VIDEO_ASR_URL','CITY_VIDEO_ASR_MODEL'].forEach((k,i)=>{if(prior[i])process.env[k]=prior[i];else delete process.env[k]}));
 let calls=0,asr=0,visual=0,topic;
 e.setCognition(async b=>{calls++;return JSON.stringify(b.includes('候选')?{topic:'book'}:{quote:profile==='standard'?line1:'语音转写 · 这是样本',thought:'真好'})});
 e.searchTrial=async t=>{topic=t;return {bvid:vid,title:'古典小说'}};
 e.playTrial=async(k,s,cb,rows,pics,n,audio)=>{rows.push(...lines);audio.data='demo';for(let i=0;i<n;i++)pics.push({at:i,image:'pixels'});return 8};
 e.transcribeClip=async()=>{asr++;return '这是样本'};
 e.describeFrame=async(f,o,s,send,rest)=>{visual+=1+rest.length;return '画面'};
 await act('on');await act('video_profile',{profile,ai:true,audio:origin,images:origin});await act('watch_on');await e.phoneTick();
 assert.equal(topic,'book');assert.equal(calls,2);assert.equal(asr,Number(profile==='immersive'));
 assert.equal(visual,profile==='immersive'?8:0);assert.equal(e.phoneStatus().trial.thought,'真好');
 assert.ok(!JSON.stringify(e.state).includes('pixels'));
});
for(const profile of ['standard','immersive'])test('host and guest discussion with opt-out '+profile,async t=>{
 const {e,peers,call}=group(t);const [g,silent]=peers;let replies=0;
 e.setCognition(async()=>JSON.stringify({quote:line1,thought:'我喜欢鲸鱼',line:'下次一起看吧'}));
 g.setCognition(async b=>{replies++;assert.ok(b.includes('鲸鱼'));return JSON.stringify({line:'鲸鱼好可爱'})});
 for(const x of [e,g,silent])await call(x,'on');
 for(const x of [e,g])await call(x,'video_profile',{profile,ai:true,talk:true});
 const {code}=(await call(e,'cinema_open',vid)).cinema;
 for(const x of [g,silent])await call(x,'cinema_join',code);
 e.playTrial=async(k,s,cb,rows)=>{rows.push(...lines);g.syncCinema();silent.syncCinema();cb(9);return 9};
 await call(e,'cinema_start',code);
 for(let i=0;i<65&&e.phoneStatus().busy;i++){g.syncCinema();silent.syncCinema();await new Promise(r=>setTimeout(r,40))}
 g.syncCinema();silent.syncCinema();
 assert.equal(replies,limits[profile].rounds);assert.match(g.phoneStatus().discussion,/鲸鱼好可爱/);
 assert.ok(!silent.phoneStatus().discussion);assert.equal(e.phoneStatus().discussion,g.phoneStatus().discussion);
});
import * as journal from '../src/journal.ts';
const film=(key=vid+'?p=1',extra={})=>({key,status:'done',seconds:8,at:time,message:'ok',...extra});
test('legacy opt-in, manual and partner ratings, separate private notes, no model on edits',async t=>{
 const {e,act,create}=setup(t);let calls=0;
 e.playTrial=async(k,s,cb,rows)=>{rows?.push(...lines);return 8};
 e.setCognition(async b=>{calls++;return JSON.stringify({quote:line1,thought:'蓝鲸！',score:9})});
 await act('on');assert.equal(e.phoneStatus().journal,false);
 await act('journal_on');await act('video_note',vid);await flush();
 const {entries:[entry],trial}=e.phoneStatus();assert.equal(entry.score,9);assert.equal(entry.thought,'蓝鲸！');
 const key=entry.key;await act('journal_star',{key});await act('journal_edit',{key,rating:7,memo:'私人批注'});
 const p=create().phoneStatus();assert.equal(p.entries[0].rating,7);assert.ok(p.entries[0].favorite);
 assert.ok(!JSON.stringify(p.entries).includes(line1));assert.ok(!JSON.stringify(e.getStateSnapshot()).includes('私人批注'));
 await act('video_forget',trial.at);
 const row=e.phoneStatus().entries[0];assert.equal(row.thought,undefined);assert.equal(row.score,undefined);
 assert.equal(row.memo,'私人批注');assert.equal(row.rating,7);assert.equal(calls,1);
 await act('journal_off');assert.equal(e.phoneStatus().entries.length,1);
 await act('journal_clear');assert.equal(create().phoneStatus().entries.length,0);assert.equal(e.phoneStatus().remaining,1);
});
test('reject bad ratings, stale updates and cross-owner access',async t=>{
 const {e,act,cfg}=setup(t);e.playTrial=async()=>7;
 await act('on');await act('journal_on');await act('video_once',vid);await flush();
 const a=e.phoneStatus(),key=a.entries[0].key;
 for(const rating of [0,11,'10',true,1.1,NaN])await assert.rejects(act('journal_edit',{key,rating,memo:''}));
 await assert.rejects(act('journal_edit',{key,rating:null,memo:'a'.repeat(161)}));
 await act('journal_star',{key});await assert.rejects(e.phoneAction('journal_clear',a));
 cfg.characterName='two';assert.equal(e.phoneStatus().entries.length,0);assert.equal(e.phoneStatus().journal,false);
 await assert.rejects(e.phoneAction('journal_clear',a));cfg.characterName='one';assert.equal(e.phoneStatus().entries.length,1);
 await act('journal_delete',{key});assert.equal(e.phoneStatus().entries.length,0);assert.equal(e.phoneStatus().trial.seconds,7);
});
test('journal excludes short, aborted, unverified or opt-out playback',()=>{
 const book={};journal.record(book,film());assert.ok(!book.entries);
 book.journal=true;
 for(const opt of [{status:'failed'},{status:'cancelled'},{status:'interrupted'},{seconds:5.9},{seconds:Infinity},{key:'auto'}])
  journal.record(book,film(undefined,opt));
 assert.ok(!book.entries);journal.record(book,film(undefined,{thought:'guess',score:10}));
 assert.ok(!book.entries[0].thought);assert.ok(!book.entries[0].score);
});
test('replay merges same part, keeps manual feedback and independent parts',()=>{
 const book={journal:true},key=vid+'?p=1';
 journal.record(book,film());journal.change(book,'journal_star',{key});journal.change(book,'journal_edit',{key,rating:1,memo:'ok'});
 journal.record(book,film(vid+'?p=2'));journal.record(book,film());
 assert.equal(book.entries.length,2);assert.equal(book.entries[0].count,2);
 assert.equal(book.entries[0].memo,'ok');assert.ok(book.entries[0].favorite);
 journal.change(book,'journal_edit',{key,rating:null,memo:''});assert.ok(!book.entries[0].rating);
});
test('100 item rolling history retains 50 favorites, malformed entries dropped',()=>{
 const book={journal:true};
 for(let i=1;i<=160;i++){
  const key=vid+'?p='+i;journal.record(book,film(key));
  if(i<=50)journal.change(book,'journal_star',{key});
 }
 assert.equal(book.entries.length,100);assert.equal(book.entries[0].key,vid+'?p=160');
 assert.equal(book.entries[99].key,vid+'?p=1');assert.equal(book.entries[49].key,vid+'?p=111');
 assert.throws(()=>journal.change(book,'journal_star',{key:book.entries[0].key}));
 assert.equal(journal.loadEntries([null,{},...book.entries.slice(0,2),book.entries[0]]).length,2);
});
test('four viewers keep only personal records; guest does not inherit host review',async t=>{
 const {e,peers,call}=group(t);peers.splice(3);
 for(const x of [e,...peers]){await call(x,'on');if(x!==peers[2])await call(x,'journal_on');}
 e.setCognition(async()=>JSON.stringify({thought:'仅房主',quote:line1,score:8}));
 await call(e,'video_profile',{profile:'standard',ai:true});
 const {code}=(await call(e,'cinema_open',vid)).cinema;
 for(const g of peers)await call(g,'cinema_join',code);
 e.playTrial=async(k,s,cb,rows)=>{rows.push(...lines);for(const g of peers)g.syncCinema();cb(9);return 9};
 await call(e,'cinema_start',code);await flush();for(const g of peers)g.syncCinema();
 assert.equal(e.phoneStatus().entries.length,1);assert.equal(e.phoneStatus().entries[0].score,8);
 for(const g of peers.slice(0,2)){const r=g.phoneStatus().entries[0];assert.equal(r.group,true);assert.ok(!r.thought&&!r.score);}
 assert.equal(peers[2].phoneStatus().entries.length,0);
});
import * as growth from '../src/growth.ts';
import * as feeds from '../src/feeds.ts';
const options={learning:true,ideas:true,invite:false,feed:'search'};
test('topic growth uses explicit local opt-in, fades, ignores owner notes and explores',()=>{
 const p={enabled:true,entries:[{key:vid,at:time,topic:'ocean',score:9,count:2,favorite:true,rating:1,memo:'private'}],journal:true,ideas:true};
 assert.deepEqual(growth.interests(p,time),[]);p.learning=true;
 const score=growth.interests(p,time)[0].value;
 assert.equal(score,2);assert.ok(Math.abs(growth.interests(p,time+604800000)[0].value-score/2)<.01);
 assert.deepEqual(growth.interests(p,time+61*86400000),[]);
 assert.equal(growth.suggest(p,time,'cat'),'ocean');p.turn=3;assert.equal(growth.suggest(p,time,'cat'),'cat');
 assert.equal(growth.suggest({...p,turn:0,visits:[{topic:'ocean'}]},time,'cat'),'cat');
});
test('anonymous candidate filtering rejects malformed, sponsored, duplicate and irrelevant rows',()=>{
 assert.equal(feeds.endpoint('related','../x'),'');assert.equal(feeds.source('__proto__'),'search');
 const x={bvid:vid,title:'鲸鱼科普',duration:220};
 const rows=feeds.parse({code:0,data:{item:[x,{...x,is_ad:true},{...x,duration:4},{...x,bvid:'https://bad'},x]}});
 assert.equal(rows.length,2);assert.equal(shortlist(rows,'ocean',[]).length,1);
 assert.equal(shortlist(rows,'cat',[]).length,0);assert.deepEqual(feeds.parse({code:-412}),[]);
});
test('invite, independent replies and group records with a single autonomous player',async t=>{
 const {e,peers,call}=group(t),all=[e,...peers.slice(0,3)];
 for(const x of all){await call(x,'on');await call(x,'journal_on');await call(x,'video_options',{...options,invite:true})}
 const p=e.phoneContext(new Date()).p;journal.record(p,film(undefined,{topic:'ocean'}));p.entries[0].favorite=true;e.commitPhone(p);
 let plays=0;for(const x of all)x.playTrial=async()=>{throw Error('guest player')};
 e.playTrial=async(k,s,cb)=>{plays++;for(const x of all.slice(1))x.syncCinema();cb(8);return 8};
 for(let i=0;i<3;i++)for(const x of all)await x.phoneTick();
 e.syncCinema();assert.equal(e.phoneStatus().cinema.names.length,4);
 for(let i=0;i<14&&!plays;i++){t.mock.timers.tick(1000);for(const x of all)x.syncCinema()}
 await flush();for(const x of all.slice(1))x.syncCinema();
 assert.equal(plays,1);assert.equal(e.phoneStatus().remaining,1);
 for(const x of all){assert.equal(x.phoneStatus().entries[0].group,true);await x.phoneTick();assert.equal(x.phoneStatus().cinema,undefined)}
});
test('four independent engines x 30 days, fail/return/restart/role/health/work/quota boundaries',async t=>{
 const {e,peers,call}=group(t),all=[e,...peers.slice(0,3)];
 const totals={active:0,failed:0,ideas:0,protected:0};
 const seen=new Set();
 for(const [i,x] of all.entries()){
  await call(x,'on');await call(x,'journal_on');await call(x,'video_options',options);
  await call(x,'video_profile',{profile:['eco','standard','immersive','standard'][i]});
  await call(x,'watch_on');await call(x,'pair_on');
  const p=x.phoneContext(new Date()).p;seen.add(p.owner);
  journal.record(p,film(undefined,{topic:['ocean','music','moon','cat'][i]}));p.entries[0].favorite=true;x.commitPhone(p);
 }
 assert.equal(seen.size,4);
 const balances=all.map(x=>x.state.wallet.balance);
 for(let day=0;day<30;day++){
  if(day)t.mock.timers.tick(86400000);
  for(const [i,x] of all.entries()){
   const y=x.todayStr(),poi_id=x.state.cityMap.home_poi_id;
   const block={block_id:'rest',start_at:y+'T09:00:00',end_at:y+'T11:00:00',status:'active',poi_id,block_kind:'leisure',activity:'在家自由休息'};
   if(day%6===0)block.job_id='work';
   x.state.plansByDate[y]={date:y,blocks:[block]};
   x.state.living.health={sick:day%6===1};
   const before=JSON.stringify(block);let n=0;
   x.searchTrial=async()=>{n++;if(day%6===2){totals.failed++;throw Error('offline')}return {bvid:'BV'+String(day*100+i*10+n).padStart(10,'0'),title:'demo'}};
   x.playTrial=async()=>{totals.active++;return 8};
   await x.phoneTick();await x.phoneTick();
   if(day%6<2){assert.equal(n,0);totals.protected++}else assert.equal(n,day%6===2?1:2);
   assert.equal(JSON.stringify(block),before);assert.equal(x.state.wallet.balance,balances[i]);
   const status=x.phoneStatus();assert.equal(status.remaining,status.budget.daily-n);
   const copy={...block,status:'planned'},idea=status.idea;
   growth.inspire([copy],poi_id,idea);
   if(idea&&!copy.job_id){assert.match(copy.activity,/灵感/);totals.ideas++}
   if(copy.job_id)assert.equal(copy.activity,block.activity);
  }
 }
 assert.equal(totals.active,120);assert.equal(totals.protected,40);assert.equal(totals.failed,20);assert.ok(totals.ideas);
 console.log('MONTH',JSON.stringify(totals));
});

test('replay removes stale review but retains personal annotations',()=>{
 const book={journal:true};
 journal.record(book,film(undefined,{thought:'第一次',score:9,evidence:['x']}));
 const key=book.entries[0].key;
 assert.equal(book.entries[0].score,9);
 journal.change(book,'journal_edit',{key,rating:6,memo:'留下'});
 journal.record(book,film(undefined,{mode:'group',thought:undefined,score:undefined,evidence:[]}));
 assert.equal(book.entries[0].score,undefined);assert.equal(book.entries[0].thought,undefined);
 assert.equal(book.entries[0].memo,'留下');assert.equal(book.entries[0].rating,6);
});


test('4.5 personal video limits persist, reject invalid values, preserve permissions',async t=>{
 const {e,act,create}=setup(t);
 await act('on');
 for(const value of [{seconds:0,daily:1},{seconds:300,daily:41},{seconds:10,daily:0},{seconds:120.5,daily:5},{seconds:301,daily:2}]){
   await assert.rejects(act('video_limits',value));
 }
 await act('video_limits',{seconds:180,daily:5});
 const p=create().phoneStatus();
 assert.equal(p.budget.seconds,180);assert.equal(p.budget.daily,5);assert.ok(p.budget.custom);
 assert.ok(!p.watch&&!p.online);
 await act('video_limits','preset');
 assert.equal(e.phoneStatus().budget.seconds,90);
 assert.equal(e.phoneStatus().budget.custom,false);
});
test('4.5 personal notes survive reload without enabling chat',async t=>{
 const {act,create,e}=setup(t);await act('on');
 await act('note_add','只在本机留存');
 const p=create().phoneStatus().pocket;
 assert.ok(!p.enabled);assert.equal(p.notes[0].text,'只在本机留存');
 await act('note_delete',p.notes[0].id);assert.equal(e.phoneStatus().pocket.notes.length,0);
});

import {directory,signedIn} from '../src/identity.ts';
import {mkdirSync} from 'node:fs';
test('播放身份：关机提示、角色隔离与过期请求',async t=>{
 const {e,act,cfg}=setup(t);
 assert.match(e.phoneStatus().playback.lock,/手机/);
 await assert.rejects(act('edge_login'),/手机/);
 await act('on');
 const old=e.phoneStatus();
 assert.equal(old.playback.personal,false);
 await assert.rejects(act('edge_personal'),/独立/);
 assert.notEqual(directory('a','one'),directory('a','two'));
 assert.notEqual(directory('a','one'),directory('b','one'));
 cfg.characterName='two';
 await assert.rejects(e.phoneAction('edge_login',old),/变化/);
});
test('独立登录窗口占用、关闭、个人模式持久化、退回游客',async t=>{
 const {e,act,create}=setup(t);
 const root=mkdtempSync(join(tmpdir(),'mock-edge-'));
 const original=process.env.LOCALAPPDATA, home=process.env.HOME;
 process.env.LOCALAPPDATA=process.env.HOME=root;
 t.after(()=>{for(const [k,v] of Object.entries({LOCALAPPDATA:original,HOME:home}))if(v===undefined)delete process.env[k];else process.env[k]=v;rmSync(root,{recursive:true,force:true})});
 let release;
 e.identity.open=async (path,visible)=>{
   assert.ok(path.startsWith(root));assert.equal(visible,true);
   mkdirSync(path,{recursive:true});
   return {once:(_,fn)=>release=fn,pages:()=>[{goto:async()=>{}}],close:async()=>release?.()};
 };
 await act('on');await act('edge_login');await new Promise(setImmediate);
 assert.ok(e.phoneStatus().playback.busy);
 await assert.rejects(act('edge_personal'),/独立/);
 release();await new Promise(setImmediate);
 assert.equal(e.phoneStatus().playback.busy,false);
 await act('edge_personal');
 assert.equal(create().phoneStatus().playback.personal,true);
 await act('edge_guest');assert.equal(e.phoneStatus().playback.personal,false);
});
test('站点登录只接受官方成功响应和明确登录标记',async()=>{
 const fake=flag=>({goto:async()=>{},waitForResponse:async match=>{
 const res=url=>({status:()=>200,url:()=>url,json:async()=>({data:{isLogin:flag}})});
 const r=res('https://api.bilibili.com/x/web-interface/nav');
 assert.equal(match(res('https://example.org/x/web-interface/nav')),false);assert.ok(match(r));return r;}});
 assert.equal(await signedIn(fake(true),500),true);
 for(const x of [false,undefined,'true'])assert.equal(await signedIn(fake(x),500),false);
});
