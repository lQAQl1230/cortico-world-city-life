import {createInterface} from 'node:readline';
import {python,think,type Think} from './local_sidecar.ts';
import {endpoint} from './vision.ts';

export type VisionRoute=()=> (NonNullable<ReturnType<typeof endpoint>>&{key?:string})|undefined;
export class Kingdom {
  state:any={running:false,chat:[]};
  private child?:ReturnType<typeof python>;
  private seq=0;
  private pending=new Map<number,(data:any)=>void>();
  constructor(private cognition:Think,private route:VisionRoute,private event:(data:any)=>void){}
  private async model(a:any){
    if(!a.image)return await think(this.cognition,a.system+'\n'+a.prompt,8500)||'';
    const cfg=this.route();
    if(!cfg||!/^\/9j\/[A-Za-z0-9+/=]+$/.test(a.image)||a.image.length>1500000)return '';
    const key='key' in cfg?cfg.key:process.env.CITY_VIDEO_VISION_KEY;
    const r=await fetch(cfg.url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8500),
      headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})},
      body:JSON.stringify({model:cfg.model,max_tokens:a.tokens,...(/qwen/i.test(cfg.model)?{enable_thinking:false}:{}),
        messages:[{role:'system',content:a.system},{role:'user',content:[{type:'text',text:a.prompt},
          {type:'image_url',image_url:{url:'data:image/jpeg;base64,'+a.image}}]}]})});
    return r.ok?(await r.json()).choices[0].message.content:'';
  }
  private open(){
    const env:Record<string,string>={};
    for(const k of ['CITY_KINGDOM_EXE','CITYLIFE_KINGDOM_EXE'])if(process.env[k])env[k]=process.env[k]!;
    const child=this.child=python(['-u','-m','kit.kingdom_sidecar'],env);
    child.stderr.resume();
    child.stdin.on('error',()=>{});
    child.on('error',()=>this.close());
    child.once('close',()=>{if(this.child===child)this.close()});
    createInterface({input:child.stdout}).on('line',line=>{
      if(this.child!==child)return;
      let msg;
      try{msg=JSON.parse(line)}catch{return}
      if(msg.model){
        void this.model(msg).catch(()=>'').then(reply=>{
          if(this.child===child)child.stdin.write(JSON.stringify({model:msg.model,reply})+'\n');
        });
      }else if(msg.id)this.pending.get(msg.id)?.(msg);
      else this.event(msg);
    });
    return child;
  }
  async call(action:string,config:any,text='',source='text'){
    if(!this.child&&action==='state')return;
    const child=this.child??this.open(),id=++this.seq;
    await new Promise<void>((resolve,reject)=>{
      const timer=setTimeout(()=>this.close(),12000);
      this.pending.set(id,msg=>{
        this.pending.delete(id);clearTimeout(timer);
        if(msg.error)return reject(Error(msg.error));
        this.state={...this.state,...msg.state};
        resolve();
      });
      child.stdin.write(JSON.stringify({id,action,config,text,source})+'\n');
    });
  }
  close(){
    const child=this.child;
    this.child=undefined;
    this.state.running=false;
    for(const finish of this.pending.values())finish({error:'王国助手未响应，请检查 Python 环境'});
    if(child){
      child.stdin.end();
      const timer=setTimeout(()=>child.kill(),4000);
      timer.unref();child.once('close',()=>clearTimeout(timer));
    }
  }
}
