import {lookup} from 'node:dns/promises';
import {isIP} from 'node:net';
import {request as https} from 'node:https';
import {request as http} from 'node:http';
import {setTimeout as pause} from 'node:timers/promises';
import {randomUUID,randomInt} from 'node:crypto';
import {DeviceStore,limit} from './device_store.ts';
import {probeLink,maskedUrl} from './api_probe.ts';
import {publicIP} from './open_reader.ts';

const MB=1024*1024;
export const MAX_CLIP=40*MB;
export function clipExt(bytes:Buffer){
  if(!Buffer.isBuffer(bytes)||bytes.length<12||bytes.length>MAX_CLIP)throw Error('视频须在 40 MiB 以内');
  if(bytes.toString('latin1',4,8)==='ftyp'&&bytes.readUInt32BE()>=12&&bytes.readUInt32BE()<=bytes.length&&
    /^(isom|iso[2456]|avc1|mp4[12]|M4V |dash)$/.test(bytes.toString('latin1',8,12)))return '.mp4';
  if(bytes.readUInt32BE()===0x1a45dfa3&&bytes.subarray(0,4096).includes('webm'))return '.webm';
  throw Error('无效的 MP4 / WebM 文件');
}

const defaults=()=>({
  enabled:false,default_provider:'ffmpeg_only',allow_autonomous_video:false,
  daily_limit:5,max_shot_duration_sec:6,send_keyframe_image:true,
  providers:{
    openai_compat:{api_base:'',api_key:'',model:'sora-2'},
    jimeng:{api_base:'https://ark.cn-beijing.volces.com/api/v3',api_key:'',model:'doubao-seedance-1-0-pro-250528'},
    veo:{api_base:'https://generativelanguage.googleapis.com/v1beta',api_key:'',model:'veo-2.0-generate-001'},
    custom_http:{submit_url:'',poll_url_template:'',api_key:'',auth_header:'Authorization',model:'',allow_local_webhook:false},
    comfy_i2v:{workflow_name:'',positive_node_id:'',image_node_id:'',seed_node_id:'',min_free_mb:8000}
  }
});
type Config=ReturnType<typeof defaults>;
type Provider=keyof Config['providers'];
const urlFields=['api_base','submit_url','poll_url_template'];
const hostname=(u:URL)=>u.hostname.replace(/^\[|\]$/g,'');
const loopback=(u:URL)=>['localhost','127.0.0.1'].includes(hostname(u));
export function videoTarget(raw:string,local=false){
  let u:URL;
  try{u=new URL(raw)}catch{throw Error('视频地址无效')}
  const host=hostname(u);
  if(raw.length>16384||/[\s\\#\p{Cc}]/u.test(raw)||!/^https?:\/\/[^/?#@]+(?:[/?]|$)/i.test(raw)||
    u.username||u.password||u.port==='0')throw Error('视频地址无效');
  if(local&&loopback(u))return u;
  if(u.protocol!=='https:'||/(?:^|\.)(localhost|local|internal)\.?$/i.test(host)||
     (isIP(host)?!publicIP(host):!host.includes('.')))throw Error('视频接口仅允许公网 HTTPS 地址');
  return u;
}
function mask(value:string){
  const i=value.indexOf('?');
  return i<0?value:value.slice(0,i+1)+value.slice(i+1).split('&').map(k=>k.includes('=')?k.split('=')[0]+'=***':'***').join('&');
}
function publicConfig(config:Config){
  const view:any=structuredClone(config);
  for(const p of Object.values<any>(view.providers)){
    for(const k of urlFields)if(p[k])p[k]=mask(p[k]);
    if('api_key' in p){p.has_api_key=!!p.api_key;delete p.api_key}
  }
  return view;
}
function merge(dst:any,patch:any){
  if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('视频配置无效');
  let changed=false;
  for(const [key,value] of Object.entries(patch)){
    if(['clear_api_key','has_api_key'].includes(key)&&'api_key' in dst&&typeof value==='boolean')continue;
    if(!Object.hasOwn(dst,key)||typeof value!==typeof dst[key])throw Error('视频配置字段无效');
    if(typeof value==='object'){merge(dst[key],value);continue}
    if(typeof value==='string'){
      if(value.length>4096||/[\p{Cc}\p{Cf}]/u.test(value))throw Error('配置文本无效');
      const v=value.trim();
      if(urlFields.includes(key)){
        if(v.includes('***')){
          if(v!==mask(dst[key]))throw Error('地址有变，请重新填写查询参数');
          continue;
        }
        const origin=(s:string)=>s&&videoTarget(s,true).origin;
        if(origin(dst[key])!==origin(v))changed=true;
      }
      if(key!=='api_key'||v)dst[key]=v;
    }else dst[key]=value;
  }
  if(patch.clear_api_key||(changed&&!patch.api_key?.trim()))dst.api_key='';
}
function validate(cfg:Config){
  const {custom_http:custom,comfy_i2v:local}=cfg.providers;
  if((cfg.default_provider!=='ffmpeg_only'&&!Object.hasOwn(cfg.providers,cfg.default_provider))||
    limit(cfg.daily_limit)>100||limit(cfg.max_shot_duration_sec)<3||cfg.max_shot_duration_sec>15||
    limit(local.min_free_mb)>1048576)throw Error('视频引擎、额度或时长无效');
  for(const p of Object.values<any>(cfg.providers)){
    for(const k of urlFields)if(p[k])videoTarget(p[k],p.allow_local_webhook);
    if(p.api_key&&!/^[\x21-\x7e]+$/.test(p.api_key))throw Error('密钥格式无效');
  }
  if(!/^[a-z][a-z0-9-]{0,79}$/i.test(custom.auth_header)||
    /^(host|content-length|transfer-encoding|connection|cookie|proxy-authorization|content-type|upgrade|expect|te|trailer)$/i.test(custom.auth_header))throw Error('认证头无效');
  if(local.workflow_name)checkName(local.workflow_name);
}
function checkName(name:string){
  if(typeof name!=='string'||!/^[\p{L}\p{N}_-]{1,90}\.json$/iu.test(name))throw Error('工作流文件名无效');
}
function parseWorkflow(raw:string){
  if(typeof raw!=='string'||Buffer.byteLength(raw)>MB)throw Error('工作流限 1 MiB');
  try{
    const graph=JSON.parse(raw,(_,v)=>{
      if(typeof v==='number'&&!Number.isFinite(v))throw Error();
      return v;
    });
    if(graph&&typeof graph==='object'&&!Array.isArray(graph)&&Object.keys(graph).length&&
       Object.entries<any>(graph).every(([k,n])=>k&&typeof n?.class_type==='string'&&n.class_type&&
         n.inputs&&typeof n.inputs==='object'&&!Array.isArray(n.inputs)))return graph;
  }catch{}
  throw Error('请使用 ComfyUI API 格式的 JSON 工作流');
}

type Request={url:URL,address:string,headers:Record<string,string>,body?:Buffer,max:number,signal:AbortSignal};
type Reply={raw:Buffer,location?:string};
async function resolveHost(host:string){return (await lookup(host,{all:true,verbatim:true})).map(x=>x.address)}
// Pin the checked IP. TLS still authenticates the original name. No ambient cookies or automatic redirects.
function send({url,address,headers,body,max,signal}:Request):Promise<Reply>{
  return new Promise((resolve,reject)=>{
    const host=hostname(url);
    const req=(url.protocol==='https:'?https:http)({
      hostname:address,port:url.port||undefined,servername:isIP(host)?'':host,
      path:url.pathname+url.search,method:body?'POST':'GET',agent:false,signal,
      headers:{...headers,Host:url.host,...(body?{'Content-Length':String(body.length)}:{})}
    },async res=>{
      try{
        const code=res.statusCode||0;
        if(!body&&[301,302,303,307,308].includes(code)&&res.headers.location){
          resolve({raw:Buffer.alloc(0),location:res.headers.location});res.destroy();return;
        }
        const len=res.headers['content-length'];
        if(code<200||code>=300||(len&&Number(len)>max))throw Error();
        const chunks:Buffer[]=[];
        let size=0;
        for await(const chunk of res){
          if((size+=chunk.length)>max)throw Error();
          chunks.push(chunk);
        }
        if(!res.complete||(len&&Number(len)!==size))throw Error();
        resolve({raw:Buffer.concat(chunks)});
      }catch(e){res.destroy();reject(e)}
    });
    req.on('error',reject);req.end(body);
  });
}
const append=(base:string,path:string)=>{
  const u=new URL(base);
  u.pathname=u.pathname.replace(/\/+$/,'')+'/'+path;
  return u.href;
};
function result(obj:any){
  if(Buffer.isBuffer(obj))return obj;
  if(!obj||obj.error||/^(failed|error|cancelled|canceled|expired)$/i.test(obj.status))throw Error();
  for(let item of [obj,obj.output,obj.content,obj.data]){
    if(Array.isArray(item))item=item[0];
    if(item?.video_url||item?.url)return item.video_url||item.url;
  }
  const r=obj.response;
  const v=(r?.generateVideoResponse?.generatedSamples||r?.generatedVideos||r?.videos)?.[0];
  return v?.video?.uri||v?.uri;
}
function multipart(fields:Record<string,string>,field:string,frame?:Buffer){
  const boundary=randomUUID(),parts:Buffer[]=[];
  for(const [k,v] of Object.entries(fields))parts.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="'+k+'"\r\n\r\n'+v+'\r\n'));
  if(frame)parts.push(Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="'+field+'"; filename="'+randomUUID()+'.png"\r\nContent-Type: image/png\r\n\r\n'),frame,Buffer.from('\r\n'));
  parts.push(Buffer.from('--'+boundary+'--\r\n'));
  return {body:Buffer.concat(parts),type:'multipart/form-data; boundary='+boundary};
}

type ClipRequest={provider?:string,prompt:string,ratio:string,duration_sec:number,frame?:Buffer,comfyUrl?:string,autonomous?:boolean};
const initial=()=>({config:defaults(),usage:{} as Record<string,number>,workflows:{} as Record<string,string>});
export class VideoBackends{
  private db:DeviceStore<ReturnType<typeof initial>>;
  private pending?:AbortController;
  constructor(root:string,owner:string,private transport=send,private resolve=resolveHost){
    this.db=new DeviceStore(root,owner,'creator-video',initial);
  }
  state(day:string){
    const {config,usage,workflows}=this.db.read();
    return {config:publicConfig(config),used:usage[day]||0,workflows:Object.keys(workflows)};
  }
  probeOpenAI(override?:string){
    const {api_base,api_key}=this.db.read().config.providers.openai_compat;
    const url=override===undefined||override===maskedUrl(api_base)?api_base:override.trim();
    return probeLink(url,'models',url===api_base?api_key:'');
  }
  update(patch:unknown){
    if(this.pending)throw Error('正在生成视频');
    const s=this.db.read();
    merge(s.config,patch);validate(s.config);
    this.db.save(s);
    return publicConfig(s.config);
  }
  upload(name:string,raw:string){
    if(this.pending)throw Error('正在生成视频');
    checkName(name);parseWorkflow(raw);
    const s=this.db.read();
    if(!Object.hasOwn(s.workflows,name)&&Object.keys(s.workflows).length>=12)throw Error('最多保存 12 个本地工作流');
    s.workflows[name]=raw;this.db.save(s);
  }
  cancel(){this.pending?.abort()}
  async generate(day:string,a:ClipRequest,active:()=>boolean){
    if(this.pending)throw Error('正在生成视频，请勿重复提交');
    const s=this.db.read(),cfg=s.config;
    const provider=(a.provider??cfg.default_provider) as Provider;
    if(!cfg.enabled||a.autonomous&&!cfg.allow_autonomous_video)throw Error('AI 视频未授权');
    if(!Object.hasOwn(cfg.providers,provider)||!['9:16','16:9'].includes(a.ratio)||!a.prompt||limit(a.duration_sec)<1)throw Error('请检查视频引擎和分镜');
    const p:any=cfg.providers[provider],comfy=provider==='comfy_i2v',custom=provider==='custom_http';
    const base=comfy?a.comfyUrl:custom?p.submit_url:p.api_base;
    if(!base||(!custom&&!comfy&&(!p.api_key||!p.model)))throw Error('请先配置视频服务');
    const origin=videoTarget(base,comfy||p.allow_local_webhook);
    if(comfy&&!loopback(origin))throw Error('图生视频仅允许本机 ComfyUI');
    const frame=(cfg.send_keyframe_image||comfy)?a.frame:undefined;
    if(frame&&(frame.length>16*MB||frame.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'))throw Error('首帧须为 PNG');
    const header=provider==='veo'?'x-goog-api-key':p.auth_header||'Authorization';
    const check=()=>{
      if(!active()||this.pending?.signal.aborted)throw Error('视频任务已停止');
    };
    const count=s.usage[day]||0;
    if(cfg.daily_limit&&count>=cfg.daily_limit)throw Error('今日视频额度已用完');
    const cancel=this.pending=new AbortController();
    const deadline=AbortSignal.any([cancel.signal,AbortSignal.timeout(480000)]);
    let submitted=false;
    const call=async (rawUrl:string,payload?:any,mode:'json'|'sync'|'download'|'upload'='json'):Promise<any>=>{
      const signal=AbortSignal.any([deadline,AbortSignal.timeout(60000)]);
      const timeout=new Promise<never>((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
      for(let hop=0;hop<=5;hop++){
        check();signal.throwIfAborted();
        const url=videoTarget(rawUrl,loopback(origin)),host=hostname(url),same=url.origin===origin.origin;
        if((!same&&(loopback(url)||payload||comfy))||(comfy&&!loopback(url)))throw Error();
        const ips=loopback(url)?['127.0.0.1']:isIP(host)?[host]:await Promise.race([this.resolve(host),timeout]);
        if(!ips.length||!loopback(url)&&!ips.every(publicIP))throw Error();
        const headers:Record<string,string>={};
        if(same&&p.api_key)headers[header]=(/^authorization$/i.test(header)?'Bearer ':'')+p.api_key;
        let body:Buffer|undefined;
        check();signal.throwIfAborted();
        if(payload){
          body=payload.body||Buffer.from(JSON.stringify(payload));
          headers['Content-Type']=payload.type||'application/json';
          if(mode!=='upload'){
            if(submitted)throw Error();
            submitted=true;
            s.usage[day]=count+1;this.db.save(s);
          }
        }
        const max=mode==='download'||mode==='sync'?MAX_CLIP:4*MB;
        const reply=await Promise.race([this.transport({url,address:ips[0],headers,body,max,signal}),timeout]);
        if(reply.location){
          if(body)throw Error();
          rawUrl=new URL(reply.location,url).href;continue;
        }
        if(reply.raw.length>max)throw Error();
        if(mode==='download'||mode==='sync'&&!reply.raw.subarray(0,256).toString().trimStart().startsWith('{'))return reply.raw;
        return JSON.parse(reply.raw.toString());
      }
      throw Error();
    };
    const poll=async function*(url:string){
      for(let i=0;i<60;i++){
        if(i)await pause(8000,undefined,{signal:deadline});
        yield await call(url);
      }
      throw new DOMException('timeout','TimeoutError');
    };
    try{
      let bytes:Buffer;
      if(comfy){
        if(!frame)throw Error();
        const graph=parseWorkflow(s.workflows[p.workflow_name]);
        const positive=graph[p.positive_node_id].inputs,image=graph[p.image_node_id].inputs,seed=graph[p.seed_node_id].inputs;
        const key='noise_seed' in seed?'noise_seed':'seed';
        if(!('text' in positive&&'image' in image&&key in seed))throw Error();
        if(p.min_free_mb){
          const stats=await call(append(base,'system_stats'));
          if(!stats.devices?.some((d:any)=>d.vram_free>=p.min_free_mb*MB))throw Error();
        }
        const file=await call(append(base,'upload/image'),multipart({},'image',frame),'upload');
        if(!/^[\w .()-]+\.png$/i.test(file.name))throw Error();
        image.image=file.name;positive.text=a.prompt;seed[key]=randomInt(2**47);
        const task=(await call(append(base,'prompt'),{prompt:graph})).prompt_id;
        if(!/^[\w-]{1,128}$/.test(task))throw Error();
        let url='';
        for await(const history of poll(append(base,'history/'+task))){
          const entry=history[task];
          if(!entry)continue;
          if(entry.status?.status_str==='error')throw Error();
          for(const node of Object.values<any>(entry.outputs||{})){
            for(const item of [...node.videos||[],...node.gifs||[],...node.images||[]]){
              const folder=item.subfolder||'';
              if(/^[\p{L}\w .-]+\.(mp4|webm)$/iu.test(item.filename)&&/^[\p{L}\w /-]*$/u.test(folder)&&!folder.startsWith('/')){
                const target=new URL(append(base,'view'));
                target.search=new URLSearchParams({filename:item.filename,subfolder:folder,type:'output'}).toString();
                url=target.href;break;
              }
            }
            if(url)break;
          }
          if(url)break;
          if(entry.status?.completed)throw Error();
        }
        bytes=await call(url,undefined,'download');
      }else{
        const {ratio,prompt}=a,{model}=p;
        let seconds=Math.min(a.duration_sec,cfg.max_shot_duration_sec);
        const encoded=frame?.toString('base64'),dataUrl=encoded?'data:image/png;base64,'+encoded:undefined;
        let url=base,payload:any;
        if(provider==='openai_compat'){
          url=append(base,origin.pathname==='/'?'v1/videos':'videos');
          if(model.startsWith('sora-')){
            seconds=Math.floor(seconds/4)*4;
            if(!seconds)throw Error();
          }
          payload=multipart({model,prompt,seconds:String(seconds),size:ratio==='9:16'?'720x1280':'1280x720'},'input_reference',frame);
        }else if(provider==='jimeng'){
          url=append(base,'contents/generations/tasks');
          payload={model,content:[{type:'text',text:prompt}],duration:seconds,ratio};
          if(frame)payload.content.push({type:'image_url',image_url:{url:dataUrl},role:'first_frame'});
        }else if(provider==='veo'){
          url=append(base,'models/'+encodeURIComponent(model)+':predictLongRunning');
          payload={instances:[{prompt,image:frame?{bytesBase64Encoded:encoded,mimeType:'image/png'}:undefined}],parameters:{aspectRatio:ratio,durationSeconds:seconds}};
        }else payload={model,prompt,ratio,duration_sec:seconds,image:dataUrl};
        const obj=await call(url,payload,custom?'sync':'json');
        let out=result(obj);
        if(!out){
          const task=obj.id||obj.task_id||obj.name;
          if(typeof task!=='string'||task.length>1024||task.split('/').some(x=>!x||x==='.'||x==='..')||obj.done)throw Error();
          const pollUrl=provider==='veo'?append(base,task.split('/').map(encodeURIComponent).join('/')):
            custom?p.poll_url_template.replace(/\{(?:task_)?id\}/g,encodeURIComponent(task)):append(url,encodeURIComponent(task));
          for await(const state of poll(pollUrl)){
            out=result(state);
            if(out)break;
            if(provider==='openai_compat'&&['completed','succeeded'].includes(state.status)){out=append(pollUrl,'content');break}
            if(state.done)throw Error();
          }
        }
        bytes=Buffer.isBuffer(out)?out:await call(out,undefined,'download');
      }
      check();deadline.throwIfAborted();
      return {bytes,ext:clipExt(bytes),provider};
    }catch(e:any){
      if(e?.name==='TimeoutError'||deadline.aborted&&!cancel.signal.aborted)throw Error('视频超时，未自动重投，请先核对任务状态');
      throw Error('生成失败，请检查视频配置、显存、额度及任务状态，未自动重投');
    }finally{this.pending=undefined}
  }
}
