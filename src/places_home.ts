import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import type { TransportMode } from './presets.ts';

export interface Place {
  name: string; temporary: boolean; lat: number; lon: number; scenePrompt: string; photos: string[];
}
export const corners = ['客厅沙发', '厨房餐桌', '阳台窗台', '私人卧室'];
export const doors = ['open', 'ajar', 'dnd', 'sleeping'];
export function newHome() {
  return {
    owner: '', ownerAt: 0, lights: '', residents: [] as string[], door: 'open', manualUntil: 0,
    corner: '外出', task: '', progress: 0, slot: '', history: [] as string[],
    items: [] as string[], custom: [] as {name:string; price:number}[],
    timeline: [] as string[], events: [] as string[], lastPlace: '',
  };
}
export type Home = ReturnType<typeof newHome>;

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
    h.slot = slot;
    h.door = 'sleeping';
    h.corner = corners[3];
    return events;
  }
  if (!present) { h.corner = '外出'; return events; }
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
