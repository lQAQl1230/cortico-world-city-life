import {DeviceStore} from './device_store.ts';
import {python,think,type Think} from './local_sidecar.ts';
import type {RealGame} from './real_game.ts';

const voices={gpt:'zh-CN-XiaoxiaoNeural',dafeiyu:'zh-CN-YunxiNeural',hajimi:'zh-CN-XiaoyiNeural',mang:'zh-CN-YunjianNeural'};
const defaults=()=>({
  backend:'local_8097',master:'off',
  roles:Object.fromEntries(Object.entries(voices).map(([id,voice])=>[id,{voice,enabled:true,speed:1}])),
  stt:{backend:'browser_speech',ptt_enabled:false,ptt_key:'F8',ptt_target:'auto',
    send_mode_phone:'confirm',send_mode_game:'direct',beep_enabled:true},
  log:[] as {time:number,role:string,text:string,scene:string,status:string}[],
  talk:[] as {role:string,text:string}[]
});
function choice(value:unknown,options:string[]){
  if(typeof value!=='string'||!options.includes(value))throw Error('无效选项');
  return value;
}
function flag(v:unknown){
  if(typeof v!=='boolean')throw Error('需要开关值');
  return v;
}
function line(v:unknown,max=400){
  if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('请检查文字内容或长度');
  return v.trim();
}
const muted=()=>process.env.CITYLIFE_DISABLE_LOCAL_AUDIO==='1';

export class VoiceHub{
  private store:DeviceStore<ReturnType<typeof defaults>>;
  private stopped=false;
  private recording?:{target:string,backend:string};
  private jobs=new Set<ReturnType<typeof python>>();
  private queue=Promise.resolve();
  constructor(root:string,readonly owner:string,private cognition:Think,private game:()=>RealGame,private active=()=>true){
    this.store=new DeviceStore(root,owner,'voice',defaults);
  }
  private check(){
    if(this.stopped||!this.active())throw Error('伙伴已变化');
  }
  state(){return {...this.store.read(),owner:this.owner,recording:!!this.recording,audio_disabled:muted()}}
  private async audio(payload:any):Promise<string>{
    this.check();
    if(muted())throw Error('本机音频已禁用');
    const env:Record<string,string>={};
    for(const key of ['CITY_VOICE_URL','CITY_VOICE_KEY','CITY_STT_URL','CITY_STT_KEY','CITY_PARAFORMER_DIR'])
      if(process.env[key])env[key]=process.env[key]!;
    const child=python(['-m','kit.voice_io'],env);
    this.jobs.add(child);
    try{
      return await new Promise<string>((resolve,reject)=>{
        const timer=setTimeout(()=>child.kill(),90000);
        let out='';
        child.stdout.setEncoding('utf8').on('data',part=>out+=part);
        child.stderr.resume();
        child.stdin.on('error',()=>{}).end(JSON.stringify(payload));
        child.once('error',reject);
        child.once('close',code=>{
          clearTimeout(timer);
          if(code!==0)reject(Error('语音服务不可用，请检查后端、模型与 Python 环境'));
          else resolve(out.trim());
        });
      });
    }finally{this.jobs.delete(child)}
  }
  async probe(){
    const s=this.state();
    let available=false;
    if(!muted()&&s.backend!=='off'){
      try{available=await this.audio({op:'probe',backend:s.backend})==='ok'}catch{}
    }
    return {...this.state(),available};
  }
  speakForScene(role:string,text:string,scene='real_game'){
    const job=this.queue.then(async()=>{
      this.check();
      const s=this.store.read(),cfg=s.roles[choice(role,Object.keys(voices))];
      const backend=s.backend;
      let status='静音';
      if(s.master==='all_on'&&backend!=='off'&&cfg.enabled&&!muted()){
        try{await this.audio({op:'play',role,text:line(text,1000),backend,...cfg});status='已播放'}
        catch{status='播放失败'}
      }
      this.check();
      const current=this.store.read();
      current.log=[{time:Date.now(),role,text:text.slice(0,400),scene,status},...current.log].slice(0,40);
      this.store.save(current);
    });
    this.queue=job.catch(()=>{});
    return job;
  }
  private target(value:string){
    choice(value,['auto','phone','game']);
    if(value!=='auto')return value;
    const game=this.game().state();
    return game.in_match||game.kingdom?.running?'game':'phone';
  }
  async voiceStt(a:any){
    this.check();
    const s=this.store.read(),cfg=s.stt,p=a.config??a;
    switch(a.action){
      case 'state':break;
      case 'configure':case 'config':{
        for(const [k,options] of Object.entries({backend:['local_paraformer','openai_stt','browser_speech'],
          ptt_target:['auto','phone','game'],send_mode_game:['direct','confirm'],send_mode_phone:['direct','confirm']})){
          if(k in p)Object.assign(cfg,{[k]:choice(p[k],options)});
        }
        if('ptt_enabled' in p)cfg.ptt_enabled=flag(p.ptt_enabled);
        if('beep_enabled' in p)cfg.beep_enabled=flag(p.beep_enabled);
        if('ptt_key' in p)cfg.ptt_key=line(p.ptt_key,24);
        this.store.save(s);break;
      }
      case 'record_start':
        if(this.recording)throw Error('正在录音');
        this.recording={target:this.target(a.target??cfg.ptt_target),backend:cfg.backend};break;
      case 'record_stop':case 'submit_transcript':{
        const session=a.action==='record_stop'?this.recording:undefined;
        if(a.action==='record_stop'){
          this.recording=undefined;
          if(!session||a.cancel||!a.audio&&!a.text&&!a.transcript)return this.state();
        }
        const target=session?.target??this.target(a.target??cfg.ptt_target);
        const text=line(a.audio?await this.audio({op:'stt',backend:session?.backend??cfg.backend,wav:line(a.audio,1500000)}):a.text??a.transcript);
        this.check();
        const mode=target==='game'?cfg.send_mode_game:cfg.send_mode_phone;
        if(mode==='confirm'&&a.confirmed!==true)return {...this.state(),draft:text,target,sent:false};
        if(target==='game')await this.game().action({action:'owner_chat',text,source:'voice'});
        else{
          const reply=await think(this.cognition,'手机对讲，请简短回复主人：'+text);
          this.check();
          const fresh=this.store.read();
          fresh.talk.push({role:'owner',text});
          if(reply)fresh.talk.push({role:'gpt',text:reply});
          fresh.talk=fresh.talk.slice(-30);
          this.store.save(fresh);
          if(reply)void this.speakForScene('gpt',reply,'phone').catch(()=>{});
        }
        return {...this.state(),target,sent:true};
      }
      default:throw Error('未知对讲操作');
    }
    return this.state();
  }
  async action(a:any){
    this.check();
    if(a.owner&&a.owner!==this.owner)throw Error('伙伴已变化');
    const s=this.store.read(),p=a.config??a;
    switch(a.action){
      case 'state':break;
      case 'probe':return this.probe();
      case 'configure':case 'config':case 'set_master':case 'set_role':{
        if('backend' in p)s.backend=choice(p.backend,['local_8097','remote','edge','off']);
        if('master' in p||a.action==='set_master')s.master=choice(p.master??p.value,['all_on','off']);
        const roles=p.roles??(p.role?{[p.role]:p}:{});
        for(const id of Object.keys(roles)){
          const cfg=s.roles[choice(id,Object.keys(voices))],v=roles[id];
          if('enabled' in v)cfg.enabled=flag(v.enabled);
          if('voice' in v)cfg.voice=line(v.voice,80);
          if('speed' in v){
            if(!Number.isFinite(v.speed)||v.speed<0.5||v.speed>2)throw Error('语速范围为 0.5–2');
            cfg.speed=v.speed;
          }
        }
        this.store.save(s);
        if(s.master==='off'||s.backend==='off')for(const job of this.jobs)job.kill();
        break;
      }
      case 'preview':await this.speakForScene(a.role??'gpt',a.text??'你好，听得清吗？','preview');break;
      case 'clear_log':s.log=[];this.store.save(s);break;
      case 'configure_stt':return this.voiceStt({...a,action:'configure'});
      default:return this.voiceStt(a);
    }
    return this.state();
  }
  stop(){
    this.stopped=true;this.recording=undefined;
    for(const job of this.jobs)job.kill();
  }
}
