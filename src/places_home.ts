import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { TransportMode } from './presets.ts';

export interface Place {
  name: string; temporary: boolean; lat: number; lon: number; scenePrompt: string; photos: string[];
}
export const corners = ['客厅沙发', '厨房餐桌', '阳台窗台', '私人卧室'];
export const doors = ['open', 'ajar', 'dnd', 'sleeping'];
export const HOME_THEMES = ['warm_wood','cream_morning','starry_retro'] as const;
export const zoneActivities = {
  living_room:'在客厅沙发小憩', kitchen:'在中岛喝热茶', balcony:'在阳台看夜景',
  study:'在书桌前阅读', bathroom:'在浴室洗漱',
};
export function cornerToZone(corner:string, cid:string) {
  return ({客厅沙发:'living_room',厨房餐桌:'kitchen',阳台窗台:'balcony',私人卧室:'bedroom:'+cid,
    书房:'study',浴室:'bathroom'} as Record<string,string>)[corner] ?? 'living_room';
}
export function zoneToCorner(zone:string) {
  return ({living_room:corners[0],kitchen:corners[1],balcony:corners[2],study:'书房',bathroom:'浴室'} as Record<string,string>)[zone]
    ?? (zone.startsWith('bedroom:') ? corners[3] : corners[0]);
}
const specs = {
  study:['study','study_desk','study','陪主人在二层书房书桌安静自习',35,3],
  watch:['living_room','tv','sit','和主人在客厅沙发一起看剧',45,3],
  supper:['kitchen','kitchen_island','sit','和主人在中岛一起吃宵夜',25,2],
  game:['bedroom:owner','owner_pc','computer','在主人电脑旁围观打游戏加油',40,2],
} as const;
type SessionType = keyof typeof specs;
type Timed = {created_at:number; expires_at:number};
export type HomeSession = {
  id:string; session_type:SessionType; zone_id:string; object_id:typeof specs[SessionType][1];
  owner_pose:string; pet_activity:string; participants:string[]; started_at:number; expires_at:number; revision:number;
};
export type HomeTrace = Timed & {kind:string; zone_id:string; label:string; character_id:string};
export type HomeGuestNote = {
  id:string; author:string; target:string; text:string; created_at:number;
  reply:{character_id:string; name:string; text:string; created_at:number}|null;
};
export type HomeTheater = Timed & {
  id:string; title:string; trigger:string; zone_id:string; actors:string[];
  lines:{cid:string; name:string; text:string; pose:string}[];
};
export type HomeMember = {
  name:string; is_home:boolean; door_state:string; busy:boolean; activity:string; zone_id:string;
  ongoing_task:string; ongoing_progress:number;
  readonly ongoing_task_paused?:boolean; readonly active_task?:string;
  readonly paused_task?:string; readonly paused_progress?:number;
  readonly stage_status_label?:string; readonly ootd_name?:string; readonly is_owner_outing?:boolean;
  away_detail?:AwayDetail; pose_hint?:string; state_source?:string; state_updated_at?:string;
};
export function stageMember(member:HomeMember, outfit='', outing=false):HomeMember {
  const sleeping=member.door_state==='sleeping';
  const paused=sleeping || !member.is_home;
  return {...member, ongoing_task_paused:paused, active_task:paused?'':member.ongoing_task,
    paused_task:paused?member.ongoing_task:'', paused_progress:paused?member.ongoing_progress:0,
    stage_status_label:outing?'和主人外出':!member.is_home?member.away_detail?.status_label||'在外':
      sleeping?'睡觉中':member.door_state==='dnd'?'勿扰':'在家',
    ootd_name:outfit, is_owner_outing:outing};
}
export type AwayDetail = {
  place:string; activity:string; status_label:string; eta_min:number|null; eta_clock:string;
};

export function derivePoseHint(m:HomeMember, vitals:{fullness?:number;energy?:number|null}={}, session?:SessionType) {
  if (m.door_state==='sleeping') return 'sleep';
  if (!m.is_home || m.door_state==='dnd') return 'idle';
  if (session && !m.busy) return {study:'study',watch:'sit',supper:'sit',game:'happy'}[session];
  const {zone_id:zone,activity:text}=m;
  if (zone==='bathroom') return /泡澡|泡泡澡|泡个澡|洗澡|沐浴|浴缸/.test(text)?'bath':'wash';
  if (zone==='kitchen'||zone==='dining') {
    if ((vitals.fullness??100)<=25) return 'sit';
    return /做饭|烹饪|做菜|煮|热汤|温牛奶|烘焙|下厨|炒/.test(text)?'cook':'sit';
  }
  if (zone.startsWith('bedroom') && (vitals.energy??100)<=20) return 'sit';
  if (zone==='study'||/阅读|看书|读书|夜读|翻书|学习|自习|工作|写稿|代码|笔记/.test(text)) return 'study';
  if (/游戏|开黑|欢呼|开心|迎接/.test(text)) return 'happy';
  return /坐|沙发|休息|看剧|追剧|电视|电影|观影|听歌|聊天/.test(text)?'sit':'idle';
}

// Only completed dialogue pairs enter the local reply path. Never persist them.
export function chatHistory(input:unknown) {
  if (!Array.isArray(input)) return [];
  const turns:{owner:string;pet:string}[]=[];
  const clip=(value:unknown)=>typeof value==='string'?[...value.trim()].slice(0,80).join(''):'';
  for (let i=input.length-1;i>0 && turns.length<2;i--) {
    if (input[i]?.role!=='pet'||input[i-1]?.role!=='owner') continue;
    const owner=clip(input[i-1].text), pet=clip(input[i].text);
    if (owner && pet) turns.unshift({owner,pet});
    i--;
  }
  return turns;
}
type Members = Record<string,HomeMember>;
export function available(m?:HomeMember) {
  return !!m?.is_home && !m.busy && !['sleeping','dnd'].includes(m.door_state);
}
const minute = 60000;
export function newHome() {
  return {
    theme:'warm_wood' as typeof HOME_THEMES[number], zone:'living_room', inviteUntil:0,
    activeSession:null as HomeSession|null, sessionRevision:0, traces:[] as HomeTrace[],
    guestbook:[] as HomeGuestNote[], theater:null as HomeTheater|null,
    lastOwnerHome:null as boolean|null, lastWelcomeAt:0, lastTheaterAt:0,
    owner: '', ownerAt: 0, lights: '', residents: [] as string[], door: 'open', manualUntil: 0,
    corner: '外出', task: '', progress: 0, slot: '', history: [] as string[],
    items: [] as string[], custom: [] as {name:string; price:number}[],
    timeline: [] as string[], events: [] as string[], lastPlace: '',
  };
}
export type Home = ReturnType<typeof newHome>;

function finish(h:Home, at:number, now:number) {
  const s=h.activeSession;
  if (!s) return;
  h.activeSession=null;
  h.sessionRevision=(h.sessionRevision??0)+1;
  const expires_at=at+25*minute;
  if (expires_at<=now) return;
  const add=(kind:string,label:string) => (h.traces??=[]).push({
    kind,label,zone_id:s.zone_id,character_id:s.participants[0],created_at:at,expires_at,
  });
  if (s.session_type==='study') add('open_book','书桌上摊开的两本书');
  if (s.session_type==='supper') add('supper_bowls','中岛上留下的宵夜碗筷');
  else add('warm_mug','还温着的饮料杯');
  h.traces=h.traces.slice(-40);
}
export function pruneExpiredSession(h:Home,now:number) {
  h.traces=(h.traces??[]).filter(t=>t.expires_at>now);
  if (h.activeSession && h.activeSession.expires_at<=now) finish(h,h.activeSession.expires_at,now);
}
export function endHomeSession(h:Home,sessionId:string,now:number) {
  if (typeof sessionId!=='string'||!sessionId.trim()) throw Error('Missing session_id');
  if (h.activeSession?.id!==sessionId) return false;
  finish(h,Math.min(now,h.activeSession.expires_at),now);
  return true;
}
export function startHomeSession(h:Home,{sessionType,participants,members,now}:{
  sessionType:string; participants?:string[]; members:Members; now:number;
}) {
  if (!Object.hasOwn(specs,sessionType)) throw Error('未知共处类型');
  const session_type=sessionType as SessionType;
  const [zone_id,object_id,owner_pose,pet_activity,duration,limit]=specs[session_type];
  const ids=participants===undefined ? Object.keys(members) : participants;
  const selected=Array.isArray(ids) ? [...new Set(ids)].filter(id=>typeof id==='string' &&
    Object.hasOwn(members,id) && available(members[id])).slice(0,limit) : [];
  if (!selected.length) throw Error('当前没有可参与共处的在家伙伴');
  pruneExpiredSession(h,now);
  finish(h,now,now);
  h.sessionRevision=(h.sessionRevision??0)+1;
  return h.activeSession={id:randomUUID(),session_type,zone_id,object_id,owner_pose,pet_activity,
    participants:selected,started_at:now,expires_at:now+duration*minute,revision:h.sessionRevision};
}

const scripts:Record<string,string[]> = {
  living_room:['沙发这边还有位置！','我带了毯子。','那我去拿点心。','今晚听谁讲故事？'],
  kitchen:['宵夜出锅啦！','碗筷摆好啦。','我来分汤。','小心烫，慢慢吃。'],
  balcony:['快看远处的灯！','像一条星河。','风也很舒服。','再待一会儿吧。'],
  study:['一起安静看会儿书吧。','我把灯调亮一点。','热茶放在这里。','翻页也要轻轻的。'],
  'bedroom:owner':['我来给你加油！','这关一定能过。'],
};
export function buildLocalTheater(h:Home,{members,states=members,force,ownerHomecoming,now}:{
  members:Record<string,{name:string}>; states?:Members; force?:boolean; ownerHomecoming?:boolean; now:number;
} & ({members:Members}|{states:Members})) {
  const last=ownerHomecoming?h.lastWelcomeAt:h.lastTheaterAt;
  if (last && now-last<30*minute && (!force||ownerHomecoming)) return null;
  const ids=Object.keys(members).filter(id=>available(states[id]));
  if (!ids.length) return null;
  const groups=new Map<string,string[]>();
  for (const id of ids) {
    const zone=states[id].zone_id??'living_room';
    if (!groups.has(zone)) groups.set(zone,[]);
    groups.get(zone)!.push(id);
  }
  const [zone,group]=[...groups].sort((a,b)=>b[1].length-a[1].length)[0];
  const actors=(ownerHomecoming?ids:group).slice(0,4);
  const words=ownerHomecoming?['欢迎回家！','拖鞋放好啦。','喝杯热茶吧。','今天辛苦啦！']:scripts[zone]??scripts.living_room;
  if (ownerHomecoming) h.lastWelcomeAt=now;
  else h.lastTheaterAt=now;
  return h.theater={id:randomUUID(),title:ownerHomecoming?'欢迎回家':'小窝日常',
    trigger:ownerHomecoming?'owner_homecoming':(actors.length>=3?'group:':'local:')+zone,
    zone_id:ownerHomecoming?'living_room':zone,actors,created_at:now,expires_at:now+3*minute,
    lines:actors.map((cid,i)=>({cid,name:members[cid].name,text:words[i%words.length],pose:'idle'}))};
}

export function observeOwnerFromText(text: string) {
  if (/准备睡|晚安|困了/.test(text)) return '准备睡觉';
  if (/好累|累坏|疲惫/.test(text)) return '有点累';
  if (/刚回家|到家了|回宿舍了/.test(text)) return '刚回家';
  if (/去上课|出门了/.test(text)) return '出门上课';
  if (/剪视频|剪片/.test(text)) return '剪视频';
  if (/写代码|调试程序/.test(text)) return '写代码';
  return '';
}

export function syncHome(h: Home, name: string, present: boolean, others: string[], clock: string,
  now: number, task: string, random = Math.random, sleeping = false) {
  const events: [string,string][] = [];
  const log = (text:string) => { h.history = [clock + ' ' + text,...h.history].slice(0,30); };
  const residents = present ? [...others,name] : others;
  if (!residents.length && h.lights) { log('最后一位出门，关灯'); h.lights = ''; }
  if (residents.length && !h.lights) {
    h.lights = residents[0];
    log(h.lights + ' 最先到家，打开了灯');
    if (!others.length) events.push(['home_light','回家开灯，小窝亮了起来']);
  }
  h.residents = residents;
  if (now - h.ownerAt >= 6*3600000) h.owner = '';
  const slot = clock.slice(0,15) + (Number(clock.slice(-2)) < 30 ? '0' : '3');
  if (sleeping) {
    h.inviteUntil=0;
    h.slot = slot;
    h.door = 'sleeping';
    h.corner = corners[3];
    return events;
  }
  if (!present) { h.inviteUntil=0; h.corner = '外出'; return events; }
  if ((h.inviteUntil??0)>now && !['sleeping','dnd'].includes(h.door)) return events;
  if (h.slot === slot && h.corner !== '外出') return events;
  const advance = h.slot !== slot;
  h.slot = slot;
  const hour = Number(clock.slice(11,13));
  if (now >= h.manualUntil) h.door = hour >= 23 || hour < 7 ? 'sleeping' : 'open';
  h.corner = h.door !== 'open' ? corners[3] : [7,12,18].includes(hour) ? corners[1]
    : corners[Math.floor(random()*4)];
  if (!advance || h.door === 'sleeping') return events;
  if (h.owner && random() < .4) {
    const action = /睡|累/.test(h.owner) ? '调暗台灯，安静陪着主人' : /出门/.test(h.owner)
      ? '给主人留了一盏灯' : /回家/.test(h.owner) ? '递上一杯热饮' : '放轻脚步，把热茶放到主人桌边';
    log(name + ' · 主人' + h.owner + '，' + action);
    events.push(['owner_care',action]);
  } else if (h.corner === corners[3]) {
    if (!h.task || h.progress === 100) { h.task = task; h.progress = 0; }
    h.progress += 25;
    log(name + ' · ' + h.task + ' ' + h.progress + '%');
    if (h.progress === 100) events.push(['home_task','终于完成了' + h.task]);
  }
  return events;
}

export function vehicles(names: string[]): TransportMode[] {
  const modes = [
    { id:'owned-electric', name:'自有小电驴', speed_kmh:23, max_walk_km:16, cost:.2 },
    { id:'owned-bike', name:'自有自行车', speed_kmh:15, max_walk_km:9, cost:0 },
    { id:'owned-scooter', name:'折叠滑板车', speed_kmh:11, max_walk_km:4, cost:0 },
  ];
  return modes.filter(m => names.includes(m.name.replace(/^自有/,'')))
    .map(m => ({...m, enabled:true, rain_available:false}));
}

export function setPlace(places: Place[], input: Partial<Place>) {
  const {lat,lon} = input;
  const name = String(input.name ?? '').trim().slice(0,48);
  if (!name || typeof lat !== 'number' || typeof lon !== 'number' ||
      !(Math.abs(lat)<=90 && Math.abs(lon)<=180)) throw Error('请填写地点及有效经纬度');
  const old = places.find(p=>p.name===name);
  const temporary = input.temporary === true;
  if (places.filter(p=>p!==old && p.temporary===temporary).length >= (temporary ? 20 : 12))
    throw Error('地点已满（常居 12，临时 20）');
  const place = {name,lat,lon,temporary,scenePrompt:String(input.scenePrompt??'').slice(0,500),photos:old?.photos??[]};
  if (old) Object.assign(old,place);
  else places.push(place);
}

// The panel re-encodes to JPEG. Validate canonical base64 and JPEG boundaries again at the RPC boundary.
export function addPhoto(dir:string, p:Place, data:string) {
  const prefix = 'data:image/jpeg;base64,';
  if (p.photos.length>=3 || typeof data!=='string' || data.length>700000 || !data.startsWith(prefix))
    throw Error('仅支持每处 3 张、单张 500KB 左右的 JPEG');
  const body = data.slice(prefix.length);
  const bytes = Buffer.from(body,'base64');
  if (bytes.length<24 || bytes.toString('base64')!==body || bytes.readUIntBE(0,3)!==0xffd8ff ||
      bytes.readUInt16BE(bytes.length-2)!==0xffd9) throw Error('图片数据无效');
  const file = randomUUID()+'.jpg';
  writeFileSync(join(dir,file),bytes,{flag:'wx',mode:0o600});
  p.photos.unshift(file);
}
export function photo(dir:string,file:string,remove=false) {
  if (!/^[a-f0-9-]{36}\.jpg$/.test(file)) return;
  try {
    if (remove) { unlinkSync(join(dir,file)); return; }
    return readFileSync(join(dir,file));
  } catch { return; }
}
