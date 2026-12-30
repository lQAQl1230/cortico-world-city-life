import {existsSync, readFileSync, renameSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import type {CityLifeConfigSection} from './config.ts';
import type {VideoBackends} from './video_backends.ts';
import {TOOL_SWITCHES, mountedToolNames, type ToolPolicy} from './tools.ts';
import {checkedUrl, maskedUrl, probeLink, unconfigured, type Detail} from './api_probe.ts';
import * as vision from './vision.ts';

const presets = ['zero_config','single_key','expert'] as const;
const bases = {singleBase:'singleKey',cloudTextBase:'cloudTextKey',
  cloudVisionBase:'cloudVisionKey',cloudImageApiBase:'cloudImageApiKey'} as const;
const local = ['comfyUrl','engineUrl','emotionEngineUrl'];
const maps = {amapWebKey:'https://restapi.amap.com',amapJsKey:'https://webapi.amap.com',baiduAk:'https://api.map.baidu.com'};
const secrets = new Set<string>([...Object.values(bases),...Object.keys(maps),'amapJsSecurityCode']);
const flags = ['enableComfy','cloudImageUseRef',...Object.keys(TOOL_SWITCHES)];
const models = ['singleTextModel','singleVisionModel','singleImageModel','cloudTextModel','cloudVisionModel','cloudImageModel','cloudImageSize'];
const fields = [...flags,...models,...Object.keys(bases),...local,'imageBackend','toolMountMode','preset'];
type Values = Record<string,string|boolean>;
type Config = CityLifeConfigSection & ToolPolicy & {
  preset:typeof presets[number],amapWebKey:string,singleBase:string,singleKey:string,
  singleTextModel:string,singleVisionModel:string,singleImageModel:string,
  cloudTextBase:string,cloudTextKey:string,cloudTextModel:string,
  cloudVisionBase:string,cloudVisionKey:string,cloudVisionModel:string,
};
type Request = {action?:string,preset?:string,patch?:Record<string,unknown>,target?:string,url?:string,
  group?:string,urls?:Record<string,string>,owner?:string};
const groupNames=['text','vision','image','video','map'];
const origin=(raw:string)=>{try{return new URL(raw).origin}catch{return ''}};
function record(x:unknown){return x!==null&&typeof x==='object'&&!Array.isArray(x)}

function merge(saved:Values,cfg:Config,patch:Record<string,unknown>){
  const next={...saved};
  for(const [k,v] of Object.entries(patch)){
    if(flags.includes(k)&&typeof v==='boolean'){next[k]=v;continue}
    if(typeof v!=='string'||v.length>4096||/[\p{Cc}\p{Cf}]/u.test(v))throw Error('配置值无效');
    const value=v.trim();
    if(secrets.has(k)){
      if(value==='__CLEAR__')next[k]='';
      else if(value){
        if(!/^[\x21-\x7e]+$/.test(value))throw Error('密钥格式无效');
        next[k]=value;
      }
    }else if(Object.hasOwn(bases,k)||local.includes(k)){
      if(value){
        const u=checkedUrl(value,local.includes(k)?'local':'models');
        if(u.search||value.includes('***'))throw Error('请填写无查询参数的地址');
      }
      next[k]=value;
    }else if(models.includes(k)&&value.length<=128){
      if(k==='cloudImageSize'&&!/^\d{3,4}x\d{3,4}$/.test(value))throw Error('生图尺寸无效');
      next[k]=value;
    }else if(k==='preset'&&presets.some(p=>p===value)||
      k==='toolMountMode'&&['slim','all'].includes(value)||
      k==='imageBackend'&&['cloud','comfy'].includes(value))next[k]=value;
    else throw Error('未知配置项或取值无效');
  }
  for(const [base,key] of Object.entries(bases) as [keyof typeof bases,typeof bases[keyof typeof bases]][]){
    // Keep an inherited URL and its credential together, even if the host config changes later.
    if(base in patch||key in next){
      const url=String(next[base]??cfg[base]);
      if(origin(url)!==origin(cfg[base])&&!String(patch[key]||'').trim())next[key]='';
      next[base]=url;
      next[key]??=cfg[key]||'';
    }
  }
  return next;
}

function route(c:Config,visual:boolean){
  const single=c.preset==='single_key';
  if(!single&&c.preset!=='expert')return;
  const base=single?c.singleBase:visual?c.cloudVisionBase:c.cloudTextBase;
  const key=single?c.singleKey:visual?c.cloudVisionKey:c.cloudTextKey;
  const model=single?(visual?c.singleVisionModel:c.singleTextModel):visual?c.cloudVisionModel:c.cloudTextModel;
  if(!base||!key||!model)return;
  const url=base.replace(/\/+$/,'').replace(/\/chat\/completions$/,'')+'/chat/completions';
  return {url,origin:origin(url),key,model};
}

// Overrides are private to the world. Reset restores inherited host settings without copying
// secrets into the simulation save, the shared room or WebUI state.
export class ApiCenter{
  private file:string;
  private saved:Values;
  constructor(root:string,private host:()=>CityLifeConfigSection){
    this.file=join(root,'city-life-api.json');
    this.saved=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):{};
  }
  private commit(next:Values){
    const tmp=this.file+'.'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify(next),{flag:'wx',mode:0o600});
    renameSync(tmp,this.file);
    this.saved=next;
  }
  release(patch:Partial<CityLifeConfigSection>){
    const next={...this.saved};
    for(const k of Object.keys(patch))delete next[k];
    if('cloudImageApiBase' in patch||'cloudImageApiKey' in patch){
      delete next.cloudImageApiBase;delete next.cloudImageApiKey;
    }
    if(Object.keys(next).length!==Object.keys(this.saved).length)this.commit(next);
  }
  private values(){
    return {preset:'zero_config',toolMountMode:'slim',...this.host(),...this.saved} as Config;
  }
  runtime(){
    const c=this.values();
    if(c.preset==='single_key'&&c.singleImageModel){
      c.imageBackend='cloud';c.cloudImageApiBase=c.singleBase||'';
      c.cloudImageApiKey=c.singleKey||'';c.cloudImageModel=c.singleImageModel;
    }
    return c;
  }
  toolPolicy(stickerAvailable:boolean):ToolPolicy{
    const cfg=this.values();
    const policy:ToolPolicy={toolMountMode:cfg.toolMountMode,stickerAvailable};
    for(const key of Object.keys(TOOL_SWITCHES) as (keyof typeof TOOL_SWITCHES)[])policy[key]=cfg[key]===true;
    return policy;
  }
  visionRoute(){return route(this.values(),true)??vision.endpoint()}
  textRoute(){return route(this.values(),false)}

  async action(a:Request,video:VideoBackends,owner:string,day:string,stickerAvailable:boolean,hostReady:boolean){
    const op=a.action??'state';
    if(a.owner!==undefined&&a.owner!==owner)throw Error('伙伴已切换，请重新打开设置');
    if(op==='reset_overrides')this.commit({});
    else if(op==='save'||op==='apply_preset'){
      if(a.patch!==undefined&&!record(a.patch))throw Error('配置无效');
      const {video:videoPatch,...patch}=a.patch??{};
      if(a.preset!==undefined)patch.preset=a.preset;
      if(op==='apply_preset'&&!patch.preset)throw Error('请选择预设');
      const next=merge(this.saved,this.values(),patch);
      if(videoPatch!==undefined)video.update(videoPatch);
      this.commit(next);
    }else if(!['state','test_group','test_target'].includes(op))throw Error('操作无效');

    const cfg=this.values(), effective=this.runtime();
    const {config:vc,workflows}=video.state(day);
    const providers=vc.providers;
    const config:Values={},hasKey:Record<string,boolean>={};
    for(const k of fields){
      const value=(cfg as unknown as Values)[k]??(flags.includes(k)?false:'');
      config[k]=local.includes(k)||Object.hasOwn(bases,k)?maskedUrl(String(value)):value;
    }
    for(const k of secrets)hasKey[k]=!!(cfg as unknown as Values)[k];
    const groups:Record<string,{status:string,summary:string}>={};
    const groupTargets:Record<string,string[]>={text:['singleBase','cloudTextBase','engineUrl','emotionEngineUrl'],
      vision:['cloudVisionBase'],image:['comfyUrl','cloudImageApiBase'],video:[],map:Object.keys(maps)};
    const single=cfg.preset==='single_key';
    if(single){
      groupTargets.vision.push('singleBase');
      if(cfg.singleImageModel)groupTargets.image.push('singleBase');
    }
    type Target={url:string,kind:Parameters<typeof probeLink>[1],key?:string,fixed?:boolean};
    const targets=new Map<string,Target>();
    for(const [id,key] of Object.entries(bases)){
      const values=cfg as unknown as Values;
      targets.set(id,{url:String(values[id]||''),kind:'models',key:String(values[key]||'')});
    }
    for(const id of local)targets.set(id,{url:String((cfg as unknown as Values)[id]||''),kind:id==='comfyUrl'?'comfy':'local'});
    for(const [id,url] of Object.entries(maps))targets.set(id,{url:hasKey[id]?url:'',kind:'public',fixed:true});
    for(const [id,p] of Object.entries<any>(providers)){
      const target='video:'+id;
      groupTargets.video.push(target);
      if(id==='comfy_i2v'){targets.set(target,targets.get('comfyUrl')!);continue}
      const kind=p.allow_local_webhook?'webhook':'public';
      targets.set(target,{url:p.api_base||p.submit_url||'',kind});
      hasKey[target]=p.has_api_key;
      for(const k of ['api_base','submit_url','poll_url_template'])if(p[k])p[k]=maskedUrl(p[k]);
    }
    groupTargets.video.push('video:custom_http_poll');
    targets.set('video:custom_http_poll',{url:providers.custom_http.poll_url_template,
      kind:providers.custom_http.allow_local_webhook?'webhook':'public'});
    function check(id:string,override?:string){
      const t=targets.get(id);
      if(!t||override!==undefined&&typeof override!=='string')throw Error('检测对象无效');
      if(id==='video:openai_compat')return video.probeOpenAI(override);
      if(t.fixed&&!t.url)return unconfigured('未配置地图密钥');
      const url=t.fixed||override===undefined||override===maskedUrl(t.url)?t.url:override.trim();
      // Only a saved, unchanged model endpoint may receive its own credential.
      return probeLink(url,t.kind,url===t.url?t.key:'');
    }
    if(op==='test_target')return check(a.target||'',a.url);
    const checks:Record<string,Detail>={};
    if(op==='test_group'){
      const g=a.group??'all';
      if(g!=='all'&&!groupNames.includes(g))throw Error('未知检测分组');
      const ids=new Set(g==='all'?Object.values(groupTargets).flat():groupTargets[g]);
      const pending=new Map<Target,Promise<Detail>>();
      await Promise.all([...ids].map(async id=>{
        const t=targets.get(id)!;
        const override=a.urls?.[id==='video:comfy_i2v'?'comfyUrl':id];
        if(!pending.has(t))pending.set(t,Promise.resolve(check(id,override)));
        checks[id]=await pending.get(t)!;
      }));
    }
    const lamp=(group:string,summary:string,ready:boolean,active=true)=>{
      groups[group]={summary,status:active?(ready?'green':'yellow'):'gray'};
    };
    const text=this.textRoute(), visual=this.visionRoute();
    const needsText=single||cfg.preset==='expert'&&!!(cfg.cloudTextBase||cfg.cloudTextModel);
    lamp('text',text?.model||(needsText?'待补齐配置 · 回退宿主':'Coopanion 宿主认知'),!!text||!needsText&&hostReady);
    const needsVision=single?!!cfg.singleVisionModel:cfg.preset==='expert'&&!!(cfg.cloudVisionBase||cfg.cloudVisionModel);
    lamp('vision',visual?.model||'未配置视觉服务',!!visual,!!visual||needsVision);
    const cloud=effective.imageBackend==='cloud';
    lamp('image',!cfg.enableComfy?'已关闭 · 纯文字生活':cloud?'云端 · '+(effective.cloudImageModel||'待配置'):'ComfyUI · 本机',
      cloud&&!!(effective.cloudImageApiBase&&effective.cloudImageApiKey&&effective.cloudImageModel),cfg.enableComfy);
    const name=vc.default_provider,p=providers[name],ff=name==='ffmpeg_only';
    lamp('video',ff?'FFmpeg 本地合成':name,ff||(name==='comfy_i2v'?cfg.enableComfy&&workflows.includes(p.workflow_name):
      name==='custom_http'?!!p.submit_url:!!(p.api_base&&p.has_api_key&&p.model)),ff||vc.enabled);
    const mapNames=[hasKey.amapWebKey&&'高德 Web',hasKey.amapJsKey&&'高德 JS',hasKey.baiduAk&&'百度'].filter(Boolean);
    lamp('map',mapNames.join(' / ')||'OpenStreetMap · 免 Key',true);
    for(const group of groupNames){
      const results=groupTargets[group].map(id=>checks[id]).filter(x=>x&&x.status!=='unconfigured');
      if(results.length)groups[group].status=results.every(x=>x.ok)?'green':'yellow';
    }
    return {owner,presets,preset:cfg.preset,config,hasKey,video:vc,workflows,groups,groupTargets,checks,
      toolMountMode:cfg.toolMountMode,tools:mountedToolNames(this.toolPolicy(stickerAvailable))};
  }
}
