import {existsSync} from 'node:fs';
import {dedicated,signedIn} from './identity.ts';
import {recordAudio,type Clip} from './performance.ts';
import * as discovery from './discovery.ts';
import {validDuration} from './performance.ts';
import type {Page} from '../vendor/playwright-core/index.js';

import type {Candidate} from './stickers.ts';
export function appendReplies(out:Candidate[],replies:any[]){
  for(const r of replies??[]){
    if(out.length>=12)break;
    const c=r?.content;
    for(const pic of c?.pictures??[]){
      if(out.length<12&&typeof pic.img_src==='string')out.push({source:'bili_comment',url:pic.img_src,caption:String(c.message??'')});
    }
    for(const [name,e] of Object.entries<any>(c?.emote??{})){
      if(out.length<12&&typeof e?.url==='string')out.push({source:'bili_emote',url:e.url,caption:name+' '+(c.message??'')});
    }
  }
}
export function canonical(value:unknown):string{
  const match=typeof value==='string'&&value.length<=1024&&/^(?:https:\/\/www\.bilibili\.com\/video\/)?(BV[0-9A-Za-z]{10})\/?(?:\?([^#\s]*))?(?:#[^\s]*)?$/.exec(value.trim());
  if(!match)throw Error('请填写 BV 号或标准视频链接');
  const ps=new URLSearchParams(match[2]||'').getAll('p');
  if(ps.length>1||ps.length===1&&!/^[1-9][0-9]{0,3}$/.test(ps[0]))throw Error('分集编号无效');
  return match[1]+'?p='+(ps[0]||'1');
}

import type {Frame} from './vision.ts';
export type Trial={score?:number;reviewId?:string;audio?:string;spoken?:boolean;frameCount?:number;mode?:"auto"|"second"|"group";mood?:string;vision?:string;visual?:boolean;linked?:boolean;key:string;topic?:discovery.Topic;title?:string;review?:boolean;
  thought?:string;evidence?:discovery.Evidence[];note?:string;at:number;status:'queued'|'running'|'done'|'failed'|'cancelled'|'interrupted';seconds:number;message:string};
export function restore(value:any):Trial|undefined{
  if(!value||!Number.isFinite(value.at)||!['queued','running','done','failed','cancelled','interrupted'].includes(value.status))return;
  try{
    const topic=discovery.isTopic(value.topic)?value.topic:undefined;
    if(!(topic&&value.key==='auto')&&canonical(value.key)!==value.key)return;
    return {key:value.key,topic,score:Number.isInteger(value.score)&&value.score>=1&&value.score<=10?value.score:undefined,
      reviewId:typeof value.reviewId==='string'?value.reviewId.slice(0,48):undefined,audio:typeof value.audio==='string'?value.audio:undefined,spoken:value.spoken===true,
      frameCount:[1,4,8].includes(value.frameCount)?value.frameCount:1,mode:['auto','second','group'].includes(value.mode)?value.mode:undefined,vision:typeof value.vision==='string'?value.vision:undefined,visual:value.visual===true,linked:value.linked===true,mood:['开心','难过','放松'].includes(value.mood)?value.mood:'平常',review:value.review===true,
      title:typeof value.title==='string'?value.title.slice(0,120):undefined,
      thought:typeof value.thought==='string'?value.thought.slice(0,160):undefined,
      note:typeof value.note==='string'?value.note.slice(0,80):undefined,
      evidence:Array.isArray(value.evidence)?value.evidence.filter((r:any)=>Number.isFinite(r?.at)&&typeof r.text==='string').slice(0,2).map((r:any)=>({at:r.at,text:r.text.slice(0,120)})):undefined,
      at:value.at,status:value.status,seconds:Number.isFinite(value.seconds)?Math.max(0,Math.min(300,value.seconds)):0,
      message:typeof value.message==='string'?value.message.slice(0,80):''};
  }catch{return;}
}
export function permitted(url:string,kind:string,target:string){
  if(kind==='document')return url===target;
  if(!['script','stylesheet','xhr','fetch','media','font','image'].includes(kind))return false;
  try{
    const u=new URL(url);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
      (['www.bilibili.com','api.bilibili.com'].includes(u.hostname)||
       ['.hdslb.com','.bilivideo.com','.bilivideo.cn'].some(s=>u.hostname.endsWith(s)));
  }catch{return false;}
}

export function verified(prev:number,next:number,dt:number){
  if(![prev,next,dt].every(Number.isFinite)||prev<0||next<=prev||dt<.25||dt>2)return 0;
  const elapsed=next-prev;
  return Math.abs(elapsed-dt)<=Math.min(.15,dt*.2)?Math.min(elapsed,dt):0;
}
type Sample={duration?:number;cues?:any[];pos:number;epoch:number;frames:number;valid:boolean;bv:string;part:number;changed:boolean;ended:boolean};
export class Counter {
  constructor(private readonly limit=90){
    if(!validDuration(limit))throw Error('无效播放时长');
  }
  private previous?:{sample:Sample;t:number};
  private spans:number[][]=[];
  feed(s:Sample|null,t:number){
    const prev=this.previous;
    this.previous=s?.valid&&!s.changed&&!s.ended?{sample:s,t}:undefined;
    if(!s||!prev||!this.previous||s.frames<=prev.sample.frames||s.epoch!==prev.sample.epoch)return;
    const a=prev.sample.pos,delta=verified(a,s.pos,t-prev.t);
    if(!delta)return;
    const merged:number[][]=[];
    for(const span of [...this.spans,[a,a+delta]].sort((x,y)=>x[0]-y[0])){
      const last=merged.at(-1);
      if(last&&last[1]>=span[0])last[1]=Math.max(last[1],span[1]);
      else merged.push(span);
    }
    this.spans=merged;
  }
  seconds(){return Math.min(this.limit,Math.floor(this.spans.reduce((n,[a,b])=>n+b-a,0)*10)/10);}
}

const sampleScript="() => {\n  const vs = [...document.querySelectorAll('video')].filter(v=>v.clientWidth>0 && v.clientHeight>0);\n  if (vs.length!==1) return null;\n  const v=vs[0];\n  if (!window.__cityTrial) {\n    if (!v.currentSrc || !v.videoWidth || v.readyState < 2) return null;\n    const state=window.__cityTrial={v,epoch:0,src:v.currentSrc};\n    for (const ev of ['seeking','waiting','pause','emptied','ratechange','stalled','ended'])\n      v.addEventListener(ev,()=>state.epoch++);\n    v.muted=true;\n    if(v.paused) v.play().catch(()=>{});\n  }\n  const s=window.__cityTrial;\n  if(!s.src) s.src=v.currentSrc;\n  const info=window.__INITIAL_STATE__?.videoData;\n  return {pos:v.currentTime,valid:!v.paused && !v.seeking && !v.ended && !v.error &&\n    v.readyState>=3 && v.playbackRate===1 && v.muted && v.videoWidth>0,\n    ended:v.ended,epoch:s.epoch,changed:s.v!==v||s.src!==v.currentSrc,\n    bv:info?.bvid, part:Number(window.__INITIAL_STATE__?.p || 1),\n    frames:v.getVideoPlaybackQuality().totalVideoFrames};\n}";
export async function measure(page:Page,key:string,until:number,signal:AbortSignal,progress:(s:number)=>void,evidence?:discovery.Evidence[],frames?:Frame[],maxFrames=1,audio?:Clip,secondsLimit=90){
  const [bv,part]=key.split('?p='),counter=new Counter(secondsLimit);
  const script=evidence?sampleScript.replace('return {pos:v.currentTime,',
    'for(const track of Array.from(v.textTracks))if(["subtitles","captions"].includes(track.kind)&&track.mode==="disabled")track.mode="hidden";return {duration:v.duration,cues:Array.from(v.textTracks).filter(t=>["subtitles","captions"].includes(t.kind)).flatMap(t=>Array.from(t.activeCues||[]).map(c=>({start:c.startTime,end:c.endTime,text:c.text}))).slice(0,3),pos:v.currentTime,'):sampleScript;
  let lastAdvance=performance.now(),captured=0,recording=false;
  while(performance.now()<until&&!signal.aborted){
    const s:Sample|null=await page.evaluate('('+script+')()');
    if(s&&(s.changed||s.bv&&s.bv!==bv||s.part!==Number(part)))throw Error('视频或分集已变化');
    if(s?.ended)break;
    const before=counter.seconds();
    counter.feed(s?.bv===bv?s:null,performance.now()/1000);
    if(counter.seconds()>before){
      lastAdvance=performance.now();
      if(audio&&!recording){
        recording=true;await page.evaluate(recordAudio).catch(()=>{});
      }
      if(audio&&recording&&!audio.data&&counter.seconds()>=5.5){
        const clip=await page.evaluate('window.__cityTrial.audio').catch(()=>null) as Clip|null;
        if(clip&&typeof clip.data==='string'&&clip.data.length<400000&&Number.isFinite(clip.at)&&clip.at!>=0&&clip.at!+3<=s.pos){
          audio.data=clip.data;audio.at=clip.at;
        }
      }
      const span=Number.isFinite(s.duration)&&s.duration!>0?Math.min(secondsLimit,s.duration!):secondsLimit;
      const target=maxFrames===1?3:Math.min(3,span/(maxFrames+1))+captured*span*.78/maxFrames;
      if(frames&&captured<Math.min(8,maxFrames)&&counter.seconds()>=target){
        captured++;
        // Never screenshot the tab, player controls, desktop or other elements.
        const f=await page.evaluate(`(pos)=>{
          const state=window.__cityTrial,v=state?.v;
          if(!v||v.currentSrc!==state.src||v.paused||v.seeking||v.ended||v.readyState<3||Math.abs(v.currentTime-pos)>.25)return null;
          const canvas=document.createElement('canvas'),scale=Math.min(1,512/v.videoWidth,320/v.videoHeight);
          canvas.width=Math.round(v.videoWidth*scale);canvas.height=Math.round(v.videoHeight*scale);
          canvas.getContext('2d').drawImage(v,0,0,canvas.width,canvas.height);
          return {at:Math.floor(v.currentTime*10)/10,image:canvas.toDataURL('image/jpeg',.72)};
        }`.replace(/^/,'(')+')('+JSON.stringify(s.pos)+')').catch(()=>null) as Frame|null;
        if(f&&typeof f.image==='string'&&f.image.length<=200000&&Math.abs(f.at-s.pos)<.4)frames.push(f);
      }
      if(evidence&&s?.cues)discovery.collect(evidence,s.pos,s.cues);
    }
    if(before>0&&performance.now()-lastAdvance>=12000)throw Error('播放停滞，已停止');
    progress(counter.seconds());
    await page.waitForTimeout(Math.max(0,Math.min(500,until-performance.now())));
  }
  return counter.seconds();
}

export async function play(key:string,signal:AbortSignal,progress:(s:number)=>void,evidence?:discovery.Evidence[],frames?:Frame[],maxFrames=1,audio?:Clip,secondsLimit=90,profileDir?:string,candidates?:Candidate[]){
  if(!validDuration(secondsLimit))throw Error('无效播放时长');
  if(key!==canonical(key))throw Error('无效视频');
  const target='https://www.bilibili.com/video/'+key.replace('?','/?');
  let elapsed=0;
  const ms=secondsLimit*1000,until=performance.now()+ms;
  await session(target,signal,ms,async page=>{
    if(candidates)page.on('response',async res=>{
      if(!/^https:\/\/api\.bilibili\.com\/x\/v2\/reply(?:\/|\?)/.test(res.url()))return;
      try{appendReplies(candidates,(await res.json()).data?.replies);}catch{}
    });
    await measure(page,key,until,signal,n=>{elapsed=n;progress(n);},evidence,frames,maxFrames,audio,secondsLimit);
  },profileDir);
  if(elapsed<1)throw Error('未核实连续播放');
  return elapsed;
}
export async function search(topic:discovery.Topic,seen:string[],signal:AbortSignal,source:import('./feeds.ts').Feed='search'){
  if(!discovery.isTopic(topic))throw Error('无效主题');
  const target='https://search.bilibili.com/video?keyword='+encodeURIComponent(discovery.topics[topic][0]);
  return session(target,signal,20000,page=>discovery.find(page,topic,seen,signal,source));
}
async function session<T>(target:string,signal:AbortSignal,ms:number,visit:(page:Page)=>Promise<T>,profileDir?:string):Promise<T>{
  signal.throwIfAborted();
  const until=performance.now()+ms;
  const {chromium}=await import('../vendor/playwright-core/index.mjs');
  signal.throwIfAborted();
  if(profileDir&&!existsSync(profileDir))throw Error('请重新打开独立 Edge 登录');
  const persistent=profileDir?await dedicated(profileDir,false):undefined;
  const browser=persistent??await chromium.launch({channel:'msedge',headless:true,chromiumSandbox:true,timeout:8000,
    args:['--mute-audio','--disable-background-networking','--disable-sync']});
  const close=()=>{void browser.close().catch(()=>{});};
  signal.addEventListener('abort',close,{once:true});
  let refused=false,deadline=false,output:T|undefined;
  const timer=setTimeout(()=>{deadline=true;close();},Math.max(1,until-performance.now()));
  try{
    signal.throwIfAborted();
    const ctx='newContext' in browser?await browser.newContext({serviceWorkers:'block',acceptDownloads:false}):browser;
    if(persistent){
      const check=ctx.pages()[0]??await ctx.newPage();
      const left=Math.min(10000,Math.floor(until-performance.now()));
      if(left<=0||!await signedIn(check,left).catch(()=>false))
        throw Error('个人模式未确认登录，请重新登录或切换游客');
    }
    const page=await ctx.newPage();
    if(persistent)for(const other of ctx.pages())if(other!==page)await other.close();
    const cdp=await ctx.newCDPSession(page);
    const main=(await cdp.send('Page.getFrameTree')).frameTree.frame.id;
    cdp.on('Fetch.requestPaused',e=>{
      const ok=!signal.aborted&&!refused&&!deadline&&e.frameId===main&&!e.redirectedRequestId&&
        e.request.method==='GET'&&permitted(e.request.url,e.resourceType.toLowerCase(),target);
      const reply=ok?cdp.send('Fetch.continueRequest',{requestId:e.requestId}):
        cdp.send('Fetch.failRequest',{requestId:e.requestId,errorReason:'BlockedByClient'});
      void reply.catch(()=>{});
    });
    await cdp.send('Fetch.enable',{patterns:[{urlPattern:'*',requestStage:'Request'}]});
    await ctx.route('**/*',route=>{
      try{if(route.request().frame()===page.mainFrame())return route.continue();}
      catch{}
      return route.abort();
    });
    await ctx.routeWebSocket('**/*',ws=>ws.close());
    ctx.on('page',other=>{void other.close().catch(()=>{});});
    page.on('response',r=>{
      if([401,403,412,429].includes(r.status())&&['document','media','xhr','fetch'].includes(r.request().resourceType())){
        refused=true;close();
      }
    });
    signal.throwIfAborted();
    if(performance.now()>=until){deadline=true;throw Error('时长已用尽');}
    await page.goto(target,{waitUntil:'commit',timeout:Math.max(1,Math.min(12000,until-performance.now()))});
    output=await visit(page);
  }catch(error){
    if(error instanceof Error&&['个人模式未确认登录，请重新登录或切换游客','未找到通过核对的新视频','播放停滞，已停止','视频或分集已变化'].includes(error.message))throw error;
    if(!deadline&&!refused&&!signal.aborted)throw Error('浏览器或播放器不可用');
  }finally{
    clearTimeout(timer);
    signal.removeEventListener('abort',close);
    await browser.close().catch(()=>{});
  }
  signal.throwIfAborted();
  if(refused)throw Error('站点限制访问，停止试播');
  if(deadline)throw Error(target.startsWith('https://search.bilibili.com/')?'选片超时':'已到试播时限');
  return output as T;
}
