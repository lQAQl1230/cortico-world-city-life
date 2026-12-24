import type { LifeBlock } from './engine.ts';

export type Window = {start:string;end:string};
export function origin(b:LifeBlock){
  return JSON.stringify([b.start_at,b.end_at,b.poi_id,b.activity]);
}
export const fixed=/睡|不舒服|午休|打盹|吃饭|早餐|午餐|晚餐|早饭|午饭|晚饭|用餐|做饭|洗澡|洗漱|上班|下班|工作|加班|通勤|赶车|出发|旅途|旅行|旅游|出差|赶路|乘车|约会|见面|邀约|赴约|聚会|会面|约好|会议|开会|就医|看病|吃药|生病|养病|照顾|康复|健康休息|训练|练功|练习|复习|考试|上课|演出|游戏|观影|陪伴|用药|治疗/;
export function candidate(b:LifeBlock,home:string){
  return b.poi_id===home && b.block_kind==='leisure' && !b.is_highlight && !b.meetup_id && !b.job_id && !b.trip_id &&
    !b.activity_cost && !b.travel_minutes && !b.travel_cost && !fixed.test(b.activity) &&
    !['completed','cancelled'].includes(b.status) && b.start_at.slice(0,10)===b.end_at.slice(0,10);
}
export function valid(b:LifeBlock,w:any,all:LifeBlock[],home:string):w is Window {
  if(!candidate(b,home)||!w||Object.keys(w).length!==2||
    ![w.start,w.end].every(t=>typeof t==='string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(t)))return false;
  const minutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));
  const day=b.start_at.slice(0,11),start=day+w.start+':00',end=day+w.end+':00';
  return w.start>='07:00' && w.end<='23:00' && minutes(w.end)-minutes(w.start)>=5 &&
    start>=b.start_at.slice(0,19) && end<=b.end_at.slice(0,19) &&
    !all.some(x=>x!==b&&x.status!=='cancelled'&&x.start_at.slice(0,19)<end&&x.end_at.slice(0,19)>start);
}
export function route(selection?:string){
  if(selection==='host')return undefined;
  const url=process.env.CITY_LEISURE_URL?.trim(),model=process.env.CITY_LEISURE_MODEL?.trim();
  if(!url&&!model)return selection==='custom'?null:undefined;
  try{
    const u=new URL(url!);
    if(model&&u.protocol==='https:'&&!u.username&&!u.password&&!u.search&&!u.hash&&u.pathname.endsWith('/chat/completions'))
      return {url:u.href,origin:u.origin,model};
  }catch{}
  return null;
}
export async function ask(prompt:string,host?: (s:string)=>Promise<string|null>,selection?:string){
  const r=route(selection);
  if(r===null)return '';
  const timer=new AbortController();
  const timeout=setTimeout(()=>timer.abort(),15000);
  try{
    if(!r)return await Promise.race([host?.(prompt),new Promise<string>(resolve=>timer.signal.addEventListener('abort',()=>resolve('')))])||'';
    const key=process.env.CITY_LEISURE_KEY;
    const response=await fetch(r.url,{method:'POST',redirect:'error',signal:timer.signal,
      headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
      body:JSON.stringify({model:r.model,max_tokens:256,messages:[{role:'user',content:prompt}]})});
    if(!response.ok)return '';
    const value=(await response.json())?.choices?.[0]?.message?.content;
    return typeof value==='string'&&value.length<=4096?value:'';
  }catch{return '';}finally{clearTimeout(timeout);}
}

export function parseChoice(raw: string, allowed: string[]): string {
  try {
    if (
      typeof raw !== "string" ||
      !Array.isArray(allowed) ||
      allowed.some((item) => typeof item !== "string")
    ) {
      return "";
    }

    const singleStringField =
      /^[ \t\r\n]*\{[ \t\r\n]*"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"[ \t\r\n]*:[ \t\r\n]*"(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"[ \t\r\n]*\}[ \t\r\n]*$/;

    if (!singleStringField.test(raw)) {
      return "";
    }

    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== "object") {
      return "";
    }

    const keys = Object.keys(parsed);
    if (keys.length !== 1 || keys[0] !== "choice") {
      return "";
    }

    const choice: unknown = (parsed as Record<string, unknown>).choice;
    const whitelist = ["read", "video", "game", "invite", "rest"];

    return typeof choice === "string" &&
      whitelist.includes(choice) &&
      allowed.includes(choice)
      ? choice
      : "";
  } catch {
    return "";
  }
}
