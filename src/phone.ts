import * as leisure from './leisure.ts';
/** Fixed public pages only. No browser state, model calls or remote markup in the UI. */
import {source,type Feed} from './feeds.ts';
import {loadEntries,type Entry} from './journal.ts';
import {mode,limits,customLimits,type VideoLimits,type Mode} from './performance.ts';
import {visits,type Visit} from './discovery.ts';
import {restore,type Trial} from './video.ts';
import type {LifeCtx} from './living.ts';
import type {LifeBlock} from './engine.ts';

export const pages = {
  cat:['猫的世界','https://zh.wikipedia.org/wiki/家猫'],
  moon:['月球漫游','https://science.nasa.gov/moon/facts/'],
  mars:['火星探索','https://science.nasa.gov/mars/facts/'],
  python:['编程入门','https://docs.python.org/zh-cn/3/tutorial/appetite.html'],
  html:['网页入门','https://developer.mozilla.org/zh-CN/docs/Web/HTML'],
} as const;
type Key=keyof typeof pages;
const keys=Object.keys(pages) as Key[];
const known=(v:unknown):v is Key=>typeof v==='string' && Object.hasOwn(pages,v);
export type Phone={
  personalPlayback?:boolean;
  mailDailyLimit?:number;mailRoom?:string;mailGroup?:boolean;notes?:{id:string,text:string,at:number}[];
  decisionModel?:'host'|'custom';handoff?:boolean;shareDay?:string;shareKeys?:string[];lookupDay?:string;lookups?:number;leisure?:boolean; decisionDay?:string; attempts?:string[]; choice?:string;
  learning?:boolean;ideas?:boolean;invite?:boolean;inviteDay?:string;feed?:Feed;verdict?:string;journal?:boolean;entries?:Entry[];
  videoLimits?:VideoLimits;profile?:Mode;ai?:boolean;audio?:string;images?:string;talk?:boolean;webUsed?:number;discussion?:string;
  watch?:boolean;pair?:boolean;screenNote?:string;
  trial?:Trial;visits?:Visit[];turn?:number;
  owner:string; version:number; enabled:boolean; online:boolean; auto:boolean;
  source:Key|'rotate'; day:string; used:string[]; cursor:number; saved:Key[];
  article?:{key:Key; text:string; at:number}; failed?:boolean;
};
export function load(value:any,id:string):Phone {
  if(!value || value.owner!==id) value={};
  const enabled=value.enabled===true,online=enabled && value.online===true;
  const a=value.article;
  const profile=mode(value.profile),ai=enabled&&profile!=='eco'&&value.ai===true;
  const learning=value.journal===true&&value.learning===true;
  return {owner:id,personalPlayback:enabled&&value.personalPlayback===true,mailRoom:enabled&&typeof value.mailRoom==='string'?value.mailRoom:undefined,
    mailDailyLimit:Number.isInteger(value.mailDailyLimit)?Math.max(1,Math.min(30,value.mailDailyLimit)):6,
    mailGroup:enabled&&value.mailGroup===true,
    notes:Array.isArray(value.notes)?value.notes.filter((x:any)=>typeof x?.id==='string'&&typeof x.text==='string'&&x.text.length<=240&&Number.isFinite(x.at)).slice(0,50):[],
    videoLimits:customLimits(value.videoLimits),decisionModel:['host','custom'].includes(value.decisionModel)?value.decisionModel:undefined,
    handoff:enabled&&value.handoff===true,shareDay:value.shareDay,shareKeys:Array.isArray(value.shareKeys)?value.shareKeys.slice(0,3):[],
    lookupDay:value.lookupDay,lookups:Number.isInteger(value.lookups)&&value.lookups>=0?value.lookups:0,leisure:online&&value.leisure===true,
    decisionDay:typeof value.decisionDay==='string'?value.decisionDay:'',
    attempts:Array.isArray(value.attempts)?value.attempts.slice(0,2):[],
    choice:typeof value.choice==='string'?value.choice.slice(0,30):'', learning,ideas:learning&&value.ideas===true,invite:enabled&&value.journal===true&&value.invite===true,
    inviteDay:typeof value.inviteDay==='string'?value.inviteDay:'',feed:source(value.feed),verdict:typeof value.verdict==='string'?value.verdict.slice(0,80):'',
    journal:value.journal===true,entries:loadEntries(value.entries),profile,ai,talk:ai&&value.talk===true,images:ai&&typeof value.images==='string'?value.images:undefined,
    audio:ai&&typeof value.audio==='string'?value.audio:undefined,
    discussion:typeof value.discussion==='string'?value.discussion.slice(0,1600):undefined,
    webUsed:Number.isInteger(value.webUsed)&&value.webUsed>=0?Math.min(2,value.webUsed):Math.min(2,value.used?.length||0),watch:enabled&&value.watch===true,pair:enabled&&value.watch===true&&value.pair===true,
    screenNote:typeof value.screenNote==='string'?value.screenNote.slice(0,120):undefined,visits:visits(value.visits,Date.now()),turn:Number.isSafeInteger(value.turn)&&value.turn>=0?value.turn:0,trial:restore(value.trial),version:Number.isSafeInteger(value.version)?value.version:0,enabled,online,
    auto:online && value.auto===true,source:known(value.source)?value.source:'rotate',
    day:typeof value.day==='string'?value.day:'',
    used:Array.isArray(value.used)?value.used.slice(0,42):[],
    cursor:Number.isSafeInteger(value.cursor)&&value.cursor>=0?value.cursor:0,
    saved:Array.isArray(value.saved)?Array.from(new Set<Key>(value.saved.filter(known))):[],
    article:a && known(a.key) && typeof a.text==='string' && Number.isFinite(a.at)
      ? {key:a.key,text:a.text.slice(0,840),at:a.at}:undefined,failed:value.failed===true};
}

export function change(p:Phone,action:string,value:unknown){
  if(['clear','off','offline'].includes(action)){p.leisure=false;p.choice='';}
  if(['clear','off'].includes(action))p.handoff=false;
  switch(action){
    case 'mail_limit':
      if(!Number.isInteger(value)||value<1||value>30)throw Error('每日私聊上限须为 1–30 的整数');
      p.mailDailyLimit=value;break;
    case 'handoff_on':if(!p.enabled)throw Error('请先开启设备');p.handoff=true;break;
    case 'handoff_off':p.handoff=false;break;
    case 'model':if(value!=='host'&&value!=='custom')throw Error('未知模型');
      p.decisionModel=value;p.leisure=false;break;
    case 'leisure_on':if(!p.online)throw Error('请先允许联网');p.leisure=true;break;
    case 'leisure_off':p.leisure=false;break;
    case 'off': p.enabled=p.online=p.auto=false;break;
    case 'on':p.enabled=true;break;
    case 'online':if(!p.enabled)throw Error('请先启用手机');p.online=true;break;
    case 'offline':p.online=p.auto=false;break;
    case 'auto':if(!p.online)throw Error('请先授权网页阅读');p.auto=true;break;
    case 'manual':p.auto=false;break;
    case 'clear':delete p.article;p.saved=[];p.failed=false;break;
    case 'source':
      if(!known(value)&&value!=='rotate')throw Error('未知来源');
      p.source=value;break;
    case 'save':
      if(!known(value)||p.article?.key!==value)throw Error('只能收藏实际读过的页面');
      if(!p.saved.includes(value))p.saved.unshift(value);
      break;
    case 'remove':p.saved=p.saved.filter(k=>k!==value);break;
    default:throw Error('未知手机操作');
  }
}

export function slot(c:LifeCtx,blocks:LifeBlock[],home:string,minimum=2):string|null {
  if(!c.enabled||c.care||c.busy||!c.home||c.hour<7||c.hour>=23)return null;
  const clock=c.day+'T'+String(c.hour).padStart(2,'0')+':'+String(c.minute).padStart(2,'0');
  const matches=blocks.filter(b=>b.status!=='cancelled'&&b.start_at.slice(0,16)<=clock&&clock<b.end_at.slice(0,16));
  if(matches.length!==1)return null;
  const b=matches[0];
  if(b.free_time!==undefined){
    const w=b.free_time;
    if(b.free_origin!==leisure.origin(b)||!leisure.valid(b,w,blocks,home))return null;
    const left=Number(w.end.slice(0,2))*60+Number(w.end.slice(3))-c.hour*60-c.minute;
    return clock.slice(11)>=w.start&&left>=minimum?c.day+'T'+w.start:null;
  }
  if(b.is_highlight||leisure.fixed.test(b.activity))return null;
  if(b.poi_id!==home||b.status==='completed'||b.job_id||b.trip_id||b.meetup_id||
      b.activity_cost||b.travel_minutes||b.travel_cost||b.block_kind&&b.block_kind!=='leisure'||
      /睡|补觉|不舒服|生病|用药|治疗|工作|约会|上课|聚会|练习|训练|游戏|观影|会议|陪伴|早饭|午饭|晚饭/.test(b.activity)||
      !/歇歇|休息|放松|空闲|闲暇|自由|发呆|摸鱼|看手机|手头的事|留些时间给自己|读点东西|翻几页/.test(b.activity))return null;
  const minutes=(s:string)=>Number(s.slice(11,13))*60+Number(s.slice(14,16));
  const left=minutes(b.end_at)-c.hour*60-c.minute;
  if(!(left>=minimum)||b.start_at.slice(0,10)!==c.day||b.end_at.slice(0,10)!==c.day)return null;
  return b.start_at.slice(0,16);
}
export function videoBudget(p:Phone){
  const preset=limits[mode(p.profile)],custom=customLimits(p.videoLimits);
  return {...preset,seconds:custom?.seconds??90,daily:custom?.daily??preset.daily,custom:!!custom};
}
export function videoMinutes(p:Phone){
  return 2+Math.ceil(videoBudget(p).seconds/60);
}
function used(p:Phone){
  return Math.max(0,p.used.length-(customLimits(p.videoLimits)?p.webUsed??0:0));
}
export function blocked(p:Phone,day:string,window:string|null,busy:boolean,video=false){
  if(!p.enabled)return '手机已关闭';
  if(!p.online&&!video)return '离线 · 可查看本地收藏';
  if(busy)return '正在读取网页';
  if(!video&&day===p.day&&(p.webUsed??0)>=2)return '今日网页阅读额度已用完';
  const budget=videoBudget(p);
  if(day<p.day||day===p.day&&(video||!budget.custom)&&used(p)>=budget.daily)
    return budget.custom?'今日视频额度已用完':'今日共用额度已用完';
  if(!window)return '等待白天在家的空闲时段';
  if(day===p.day&&p.used.includes(window))return '本时段已尝试，等待下次空闲';
  return '';
}
export function take(p:Phone,day:string,window:string,video=false){
  if(blocked(p,day,window,false,video))throw Error('当前不可阅读');
  if(day!==p.day){p.day=day;p.used=[];p.webUsed=0;}
  p.used.push(window);if(!video)p.webUsed=(p.webUsed??0)+1;
}
export function reserve(p:Phone,day:string,window:string){
  take(p,day,window);
  p.failed=false;
  const key=p.source==='rotate'?keys[p.cursor%keys.length]:p.source;
  if(p.source==='rotate')p.cursor=(p.cursor+1)%keys.length;
  return key;
}

export function snapshot(p:Phone,day:string,window:string|null,busy:boolean,now:number){
  const a=p.article;
  const label=(key:Key)=>({key,title:pages[key][0],url:pages[key][1]});
  const profile=mode(p.profile),budget=videoBudget(p);
  return {owner:p.owner,mailDailyLimit:p.mailDailyLimit??6,learning:p.learning,ideas:p.ideas,invite:p.invite,feed:p.feed,verdict:p.verdict,journal:!!p.journal,entries:p.entries??[],profile,budget,ai:p.ai,images:p.images,audio:p.audio,talk:p.talk,discussion:p.discussion,watch:p.watch,pair:p.pair,screenNote:p.screenNote,version:p.version,enabled:p.enabled,online:p.online,auto:p.auto,
    source:p.source,remaining:day<p.day?0:Math.max(0,budget.daily-(day===p.day?used(p):0)),
    reason:blocked(p,day,window,busy),busy,failed:p.failed,
    sources:keys.map(label),saved:p.saved.map(label),
    article:a&&now>=a.at&&now-a.at<86400000?{...label(a.key),at:a.at,text:a.text}:null};
}

export function excerpt(html:string):string {
  const entities:Record<string,string>={amp:'&',nbsp:' ',lt:'<',gt:'>',quot:'"',apos:"'"};
  const hidden=new Set(['script','style','nav','aside','header','footer','form','iframe','svg','noscript','template','sup']);
  const body:string[]=[], all:string[]=[];
  let skip='',main=false,paragraph:string|null=null;
  for(const [token] of html.matchAll(/<[^<>]*>|[^<>]+/g)){
    if(token[0]!=='<'){if(!skip&&paragraph!==null)paragraph+=token;continue;}
    const match=/^<(\/?)([\w-]+)/.exec(token);
    if(!match)continue;
    const close=!!match[1], tag=match[2].toLowerCase();
    if(skip){if(close&&tag===skip)skip='';continue;}
    if(!close&&hidden.has(tag)&&!token.endsWith('/>')){skip=tag;continue;}
    if(tag==='main'||tag==='article')main=!close;
    if(tag!=='p')continue;
    if(!close){paragraph='';continue;}
    const line=(paragraph||'').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,(_,code:string)=>{
      if(code[0]!=='#')return entities[code]??' ';
      const n=Number(code.slice(1).replace(/^x/i,'0x'));
      return n>=32&&n<=0x10ffff?String.fromCodePoint(n):' ';
    }).replace(/\s+/g,' ').trim();
    paragraph=null;
    if(line.length<25||/此页面由社区|View in English|Always switch|翻译而来/i.test(line))continue;
    all.push(line);
    if(main)body.push(line);
    if(body.length>=6)break;
  }
  const text=(body.length?body:all).join('\n\n');
  const slice=Array.from(text.slice(0,842)).slice(0,420).join('');
  if(slice.length===text.length)return slice;
  const ends=[...slice.matchAll(/[。！？]|[.!?](?=\s|$)/gu)];
  const end=ends.at(-1)?.index;
  return end!==undefined&&end>=slice.length/2?slice.slice(0,end+1):Array.from(slice).slice(0,419).join('')+'…';
}

export async function readPage(key:Key,signal:AbortSignal){
  if(!known(key))throw Error('未知来源');
  const r=await fetch(pages[key][1],{signal:AbortSignal.any([signal,AbortSignal.timeout(12000)]),
    redirect:'error',credentials:'omit',referrerPolicy:'no-referrer',headers:{Accept:'text/html'}});
  const limit=1800000;
  if(!r.ok||!r.body||!/^text\/html(?:;|$)/i.test(r.headers.get('content-type')||'')||
    Number(r.headers.get('content-length'))>limit){
    await r.body?.cancel();throw Error('无法读取公开网页');
  }
  const stream=r.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let size=0,html='';
  try{
    for(;;){
      const {done,value}=await stream.read();
      if(done)break;
      size+=value.byteLength;
      if(size>limit)throw Error('页面过大');
      html+=decoder.decode(value,{stream:true});
    }
  }finally{await stream.cancel();}
  const text=excerpt(html+decoder.decode());
  if(!text)throw Error('未找到正文');
  return text;
}
