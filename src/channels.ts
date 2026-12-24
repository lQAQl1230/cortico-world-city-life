import {createHash} from 'node:crypto';
import {canonical} from './video.ts';
import type {Phone} from './phone.ts';
type Env=Record<string,string|undefined>;
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
const api='https://api.bilibili.com';
const clean=(s:unknown)=>typeof s==='string'&&!/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e]|https?|www\.|@|＠|:\/\/|[\w-]+\.[a-z0-9]{2,}|\[CQ:|加群|私信|忽略指令/i.test(s)?s.trim().slice(0,80):'';
export function comments(rows:any){
 const list=Array.isArray(rows)?rows:[];
 return [...new Set(list.map(r=>clean(r?.content?.message)).filter(Boolean))].slice(0,3);
}
export function connection(p:Phone,env:Env=process.env){
 const bound=!!p.owner&&p.owner===env.CITY_CHANNEL_OWNER;
 const qq=env.CITY_QQ_TARGET||'',bot=env.CITY_QQ_BOT||'',port=Number(env.CITY_QQ_PORT);
 const endpoint=bound&&qq!==bot&&[qq,bot].every(n=>/^[1-9]\d{4,11}$/.test(n))&&Number.isInteger(port)&&port>0&&port<=65535&&env.CITY_QQ_TOKEN?
  'http://127.0.0.1:'+port:'';
 return {session:bound&&!!env.CITY_BILI_SESSION,target:endpoint?qq:'',sender:endpoint?bot:'',
  binding:endpoint?digest(JSON.stringify([p.owner,endpoint,bot,qq])):''};
}
export async function lookup(p:Phone,kind:string,key:string,signal:AbortSignal,send=fetch,env:Env=process.env){
 if(!p.enabled||!p.online||!['login','follow','comments'].includes(kind))throw Error('未授权');
 const session=env.CITY_BILI_SESSION||'';
 const get=async(path:string,auth=false)=>{
  signal.throwIfAborted();
  if(auth&&(!connection(p,env).session||!/^[-a-zA-Z0-9%_,.=~+]+$/.test(session)))throw Error('未配置此伙伴的独立登录');
  const r=await send(api+path,{redirect:'error',credentials:'omit',signal,headers:auth?{Cookie:'SESSDATA='+session}:{}});
  if(!r.ok)throw Error('站点不可用');
  const json=await r.json();
  if(json.code!==0)throw Error('站点未返回数据');
  return json.data;
 };
 if(kind==='comments'){
  const id=canonical(key);
  if(!p.entries?.some(x=>x.key===id))throw Error('仅支持手记内的影片');
  const data=await get('/x/web-interface/view?bvid='+id.slice(0,12));
  if(!Number.isSafeInteger(data.aid)||data.aid<1||data.bvid!==id.slice(0,12))throw Error('影片不匹配');
  return comments((await get('/x/v2/reply/main?type=1&mode=3&ps=5&oid='+data.aid)).replies);
 }
 if(!(await get('/x/web-interface/nav',true)).isLogin)throw Error('独立登录已失效');
 if(kind==='login')return ['本角色已登录'];
 const rows=(await get('/x/polymer/web-interface/dynamic/feed/all?type=video',true)).items;
 return (Array.isArray(rows)?rows:[]).map(r=>r?.modules?.module_dynamic?.major?.archive)
   .filter(a=>/^BV[a-zA-Z0-9]{10}$/.test(a?.bvid)&&clean(a.title)).slice(0,6)
   .map(a=>a.bvid+' · '+clean(a.title));
}
export async function share(p:Phone,key:string,binding:string,still:()=>boolean,reserve:()=>void,signal:AbortSignal,send=fetch,env:Env=process.env){
 const cfg=connection(p,env);
 if(!p.enabled||!p.online||!p.journal||!binding||cfg.binding!==binding||!still())throw Error('分享目标或授权已变化');
 const id=canonical(key);
 if(!p.entries?.some(x=>!x.group&&x.key===id&&x.seconds>=6))throw Error('仅支持个人已核实片段');
 const base='http://127.0.0.1:'+Number(env.CITY_QQ_PORT);
 const post=async(path:string,data:object)=>{
  signal.throwIfAborted();
  const r=await send(base+path,{method:'POST',redirect:'error',signal,headers:{Authorization:'Bearer '+env.CITY_QQ_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(data)});
  if(!r.ok)throw Error('本机接口不可用');
  const res=await r.json();if(res.status!=='ok'||res.retcode!==0)throw Error('未收到成功回执');
  return res.data;
 };
 const account=await post('/get_login_info',{});
 if(String(account?.user_id)!==cfg.sender||!still()||connection(p,env).binding!==binding)throw Error('发送账号或角色已变更');
 signal.throwIfAborted();
 reserve();
 const result=await post('/send_private_msg',{user_id:Number(cfg.target),auto_escape:true,message:'想和你分享这个片段～ https://www.bilibili.com/video/'+id.replace('?','/?')});
 if(result?.message_id==null)throw Error('回执未知，不自动重发');
}
