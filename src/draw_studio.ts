import {randomUUID} from 'node:crypto';
import {join,isAbsolute} from 'node:path';
import {readdir} from 'node:fs/promises';
import {readFileSync,writeFileSync,unlinkSync,mkdirSync} from 'node:fs';
import {DeviceStore,limit,type Echo} from './device_store.ts';
import {generateCloudImage,detectImageExt} from './image_studio.ts';
import type {CityLifeConfigSection as Config} from './config.ts';

const presets:Record<string,string>={anime:'anime illustration',watercolor:'hand painted watercolor',cyber:'cyberpunk, neon lights',chibi:'chibi sticker',cinematic:'cinematic lighting'};
const styles={anime:'日系插画',watercolor:'水彩手绘',cyber:'赛博霓虹',chibi:'Q版贴纸',cinematic:'电影氛围'};
const base=(cfg:Config)=>(cfg.comfyUrl||'http://127.0.0.1:8188').replace(/\/+$/,'');
const valid=(name:unknown):name is string=>typeof name==='string'&&name.length<300&&!/[:\p{Cc}]/u.test(name)
  &&!name.split(/[\\/]/).some(part=>!part||part==='..'||part==='.')&&/\.(safetensors|ckpt|pt)$/i.test(name);
export async function discoverLoras(cfg:Config,get=fetch){
  let names:string[]=[],source='内置';
  if(cfg.enableComfy)try{
    const res=await get(base(cfg)+'/object_info/LoraLoader',{signal:AbortSignal.timeout(3500),redirect:'error'});
    if(res.ok){
      const rows=(await res.json())?.LoraLoader?.input?.required?.lora_name?.[0];
      if(Array.isArray(rows))names=rows.filter(valid);
      if(names.length)source='ComfyUI';
    }
  }catch{/* Local ComfyUI may be offline. */}
  const root=cfg.comfyRoot;
  if(!names.length&&root&&isAbsolute(root)){
    const scan=async (dir:string,sub='')=>{
      for(const e of await readdir(dir,{withFileTypes:true})){
        if(e.isSymbolicLink())continue;
        const path=join(sub,e.name);
        if(e.isFile()&&valid(path))names.push(path);
        if(e.isDirectory()&&path.split(/[\\/]/).length<6)await scan(join(dir,e.name),path);
      }
    };
    try{await scan(join(root,'models','loras'))}catch{/* Optional directory. */}
    if(names.length)source='models/loras';
  }
  const style:string[]=[],character:string[]=[];
  for(const name of new Set(names.sort())){
    (/(?:^|[\\/_. -])(?:角色|人物|characters?|char)(?:[\\/_. -]|$)/i.test(name)?character:style).push(name);
  }
  return {style,character,styles,source};
}
type Catalog=Awaited<ReturnType<typeof discoverLoras>>;
function number(v:unknown,min:number,max:number,int=false){
  if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max||(int&&!Number.isInteger(v)))throw Error('高级参数超出范围');
  return v;
}
export function options(a:any,lib:Catalog){
  const style=a.style??'anime',character=a.character??'';
  if(typeof style!=='string'||(!Object.hasOwn(styles,style)&&!lib.style.includes(style))||
     (character!==''&&!lib.character.includes(character)))throw Error('请刷新画风与人物列表');
  const negative=a.negative_extra??'';
  if(typeof negative!=='string'||negative.length>500)throw Error('负面词最多 500 字');
  return {style,character,steps:number(a.steps??20,1,60,true),cfg:number(a.cfg??6.5,1,15),
    seed:number(a.seed??-1,-1,2147483647,true),negative_extra:negative,
    style_strength_model:number(a.style_strength_model??0.45,0,1.5),
    style_strength_clip:number(a.style_strength_clip??0.45,0,1.5),
    character_strength_model:number(a.character_strength_model??0.85,0,1.5),
    character_strength_clip:number(a.character_strength_clip??0.85,0,1.5)};
}
type Options=ReturnType<typeof options>;
export function workflow(ckpt:string,prompt:string,prefix:string,opt?:Options,daily=false){
  const graph:Record<string,any>={
    '1': {class_type:'CheckpointLoaderSimple',inputs:{ckpt_name:ckpt}},
    '2': {class_type:'CLIPTextEncode',inputs:{text:[prompt,opt&&presets[opt.style]].filter(Boolean).join(', '),clip:['1',1]}},
    '3': {class_type:'CLIPTextEncode',inputs:{text:['lowres, bad anatomy, watermark, blurry, text',opt?.negative_extra].filter(Boolean).join(', '),clip:['1',1]}},
    '4': {class_type:'EmptyLatentImage',inputs:{width:daily?832:1024,height:1024,batch_size:1}},
    '5': {class_type:'KSampler',inputs:{seed:opt&&opt.seed>=0?opt.seed:Math.floor(Math.random()*2e9),
      steps:opt?.steps??20,cfg:opt?.cfg??6.5,sampler_name:'euler',scheduler:'normal',denoise:1,
      model:['1',0],positive:['2',0],negative:['3',0],latent_image:['4',0]}},
    '6': {class_type:'VAEDecode',inputs:{samples:['5',0],vae:['1',2]}},
    '7': {class_type:'SaveImage',inputs:{filename_prefix:prefix,images:['6',0]}},
  };
  let previous='1';
  if(opt)for(const key of ['style','character'] as const){
    const name=opt[key];
    if(!name||Object.hasOwn(styles,name))continue;
    if(!valid(name))throw Error('模型文件名无效');
    graph[key]={class_type:'LoraLoader',inputs:{model:[previous,0],clip:[previous,1],lora_name:name,
      strength_model:opt[key+'_strength_model' as keyof Options],strength_clip:opt[key+'_strength_clip' as keyof Options]}};
    previous=key;
  }
  graph['2'].inputs.clip=graph['3'].inputs.clip=[previous,1];
  graph['5'].inputs.model=[previous,0];
  return graph;
}

type Backend='comfy'|'cloud';
type Work={id:string,title:string,backend:Backend,day:string};
function defaults(){
  return {daily_style_mode:'default',style:'anime',style_strength_model:0.45,style_strength_clip:0.45,
    pool:[] as string[],daily_limit:0,cloud_daily_limit:4,works:[] as Work[]};
}
export class DrawStudio {
  private db:DeviceStore<ReturnType<typeof defaults>>;
  private pending=new Map<Backend,string>();
  private catalog?:Catalog;
  constructor(root:string,owner:string,private echo:Echo){
    this.db=new DeviceStore(root,owner,'studio',defaults);
  }
  private read(day:string){
    const s=this.db.read();
    const today=s.works.filter(w=>w.day===day);
    return {...s,used:today.length,cloud:today.filter(w=>w.backend==='cloud').length};
  }
  state(day:string,cfg:Config){
    return {...this.read(day),enabled:cfg.enableComfy,backend:cfg.imageBackend,
      cloudReady:!!(cfg.cloudImageApiBase&&cfg.cloudImageApiKey),pending:[...this.pending.keys()]};
  }
  async discover(cfg:Config,get=fetch){
    return this.catalog=await discoverLoras(cfg,get);
  }
  settings(day:string,a:any){
    if(!this.catalog||!['default','fixed','rotate'].includes(a.daily_style_mode))throw Error('请先刷新画风');
    const opt=options(a,this.catalog);
    const s=this.db.read();
    s.daily_limit=limit(a.daily_limit);s.cloud_daily_limit=limit(a.cloud_daily_limit);
    s.daily_style_mode=a.daily_style_mode;s.style=opt.style;
    s.style_strength_model=opt.style_strength_model;s.style_strength_clip=opt.style_strength_clip;
    s.pool=this.catalog.style.length?[...this.catalog.style]:Object.keys(styles);
    this.db.save(s);
  }
  daily(day:string,cloud:boolean){
    const s=this.db.read();
    if(s.daily_style_mode==='default')return;
    const pool=cloud?Object.keys(styles):s.pool;
    const style=s.daily_style_mode==='fixed'?s.style:pool[Math.floor(Date.parse(day)/86400000)%pool.length];
    if(!style||(cloud&&!Object.hasOwn(styles,style)))return;
    return options({...s,style},{style:s.pool,character:[],styles,source:''});
  }
  cloudStyle(day:string){
    const opt=this.daily(day,true);
    return opt?presets[opt.style]:'';
  }
  image(id:string){
    if(!/^[a-f0-9-]{36}$/.test(id)||!this.db.read().works.some(x=>x.id===id))throw Error('找不到作品');
    const bytes=readFileSync(join(this.db.dir,id));
    const ext=detectImageExt(bytes);
    if(!ext)throw Error('图片无效');
    return 'data:image/'+(ext==='.jpg'?'jpeg':ext.slice(1))+';base64,'+bytes.toString('base64');
  }
  async draw(day:string,a:any,cfg:Config,get:typeof fetch,checkpoint:()=>Promise<string>,active:()=>boolean){
    const backend:Backend=a.backend;
    if(!cfg.enableComfy||!['cloud','comfy'].includes(backend))throw Error('请先开启生图总开关并选择后端');
    if(typeof a.prompt!=='string'||!a.prompt.trim()||a.prompt.length>2000)throw Error('请填写 1–2000 字画面描述');
    const cloud=backend==='cloud';
    const opt=options(a,this.catalog??{style:[],character:[],styles,source:''});
    if(cloud&&(!Object.hasOwn(styles,opt.style)||opt.character))throw Error('云端仅支持内置画风');
    const s=this.read(day);
    if(this.pending.has(backend))throw Error('此后端正在绘制');
    const reserved=[...this.pending.values()].filter(date=>date===day).length;
    if((s.daily_limit&&s.used+reserved>=s.daily_limit)||(cloud&&s.cloud_daily_limit&&s.cloud>=s.cloud_daily_limit))throw Error('今日画室额度已用完');
    const id=randomUUID(),title=String(a.title||'画室作品').trim().slice(0,80);
    this.pending.set(backend,day);
    try{
      let bytes:Uint8Array;
      if(cloud){
        const result=await generateCloudImage({apiBase:cfg.cloudImageApiBase,apiKey:cfg.cloudImageApiKey,
          model:cfg.cloudImageModel,size:cfg.cloudImageSize,prompt:a.prompt+', '+presets[opt.style],
          useRef:false,refBytes:null,fetchFn:get});
        if(!result.ok||!result.bytes)throw Error('云端出图失败，请检查配置或余额');
        bytes=result.bytes;
      }else{
        try{
          const graph=workflow(await checkpoint(),a.prompt,'studio_'+id,opt);
          if(!active())throw Error();
          bytes=await renderLocal(base(cfg),graph,get);
        }catch{throw Error('本地出图失败，请检查 ComfyUI 和模型')}
      }
      if(!active())throw Error('角色或生图权限已变更');
      if(!detectImageExt(bytes)||bytes.length>15*1024*1024)throw Error('图片格式或大小无效');
      const current=this.db.read();
      current.works.unshift({id,title,day,backend});
      mkdirSync(this.db.dir,{recursive:true});
      const file=join(this.db.dir,id);
      writeFileSync(file,bytes,{flag:'wx'});
      try{this.db.save(current)}catch(e){unlinkSync(file);throw e}
      this.echo('drawing');
      return id;
    }finally{this.pending.delete(backend)}
  }
}

export async function renderLocal(comfyBase:string,workflow:object,doFetch:typeof fetch){
  const submit = await doFetch(`${comfyBase}/prompt`, {
    method: 'POST', redirect:'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prompt: workflow }),
    signal: AbortSignal.timeout(10000),
  });
  if (!submit.ok) throw new Error(`提交 ComfyUI 任务失败 (${submit.status})`);
  const { prompt_id: promptId } = (await submit.json()) as { prompt_id?: string };
  if (!promptId) throw new Error('ComfyUI 未返回任务 ID');

  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 1200));
    const histResp = await doFetch(`${comfyBase}/history/${encodeURIComponent(promptId)}`, { redirect:'error', signal: AbortSignal.timeout(5000) });
    if (!histResp.ok) continue;
    const hist = (await histResp.json()) as Record<string, {
      status?: { status_str?: string; messages?: unknown[] };
      outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }>;
    }>;
    const entry = hist[promptId];
    if (!entry) continue;
    if (entry.status?.status_str === 'error') {
      throw new Error('ComfyUI 工作流执行失败，请检查模型或显存状态');
    }
    for (const nodeOut of Object.values(entry.outputs ?? {})) {
      const img = nodeOut.images?.[0];
      if (!img?.filename) continue;
      const viewUrl = `${comfyBase}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder ?? '')}&type=${encodeURIComponent(img.type ?? 'output')}`;
      const viewResp = await doFetch(viewUrl, { redirect:'error', signal: AbortSignal.timeout(15000) });
      if (!viewResp.ok) throw new Error('下载 ComfyUI 生成图片失败');
      const bytes = Buffer.from(await viewResp.arrayBuffer());
      return bytes;
    }
  }
  throw new Error('等待 ComfyUI 出图超时');
}
