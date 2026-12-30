import {spawn, type ChildProcessWithoutNullStreams} from 'node:child_process';
import {existsSync,readFileSync,writeFileSync,mkdirSync,readdirSync,unlinkSync} from 'node:fs';
import {join,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {homedir} from 'node:os';
import {createInterface} from 'node:readline';

export function safeLabel(value:unknown,limit=80){
  if(typeof value!=='string')return '';
  return Array.from(value.replace(/[\p{Cc}\p{Cf}]/gu,'')).slice(0,limit).join('');
}
const script=fileURLToPath(new URL('../media/worker.py',import.meta.url));
export function resolveMediaPython(){
  const exe=process.env.CITY_MEDIA_PYTHON;
  if(exe&&isAbsolute(exe)&&existsSync(exe))return exe;
  if(process.platform!=='win32')return '/usr/bin/python3';
  const base=process.env.LOCALAPPDATA||join(homedir(),'AppData','Local');
  return [join(base,'CityLife','media-venv','Scripts','python.exe'),
    ...['313','312','311','310'].map(v=>join(base,'Programs','Python','Python'+v,'python.exe')),
    join(homedir(),'.astrbot_launcher','components','python','py312','python.exe')]
    .find(f=>existsSync(f))||'';
}
const unavailable='请先在插件 media 目录运行 setup.cmd，或设置 CITY_MEDIA_PYTHON 后重启 Coopanion。';
type Call=(kind:string,data:any)=>Promise<unknown>;
export class MediaPipe{
  child?:ChildProcessWithoutNullStreams;
  private pending?:{resolve:(x:any)=>void,reject:(e:Error)=>void,call:Call};
  private idle?:NodeJS.Timeout;
  private queue=Promise.resolve<any>(undefined);
  private generation=0;
  private marker='';
  private joined=false;
  private expiry?:NodeJS.Timeout;
  
  private owner='';
  constructor(private root:string){}
  scheduled(id:string){return /^[a-f0-9]{64}$/.test(id)&&existsSync(join(this.root,id+'.active'))}
  close(){
    this.generation++;this.owner='';
    clearTimeout(this.idle);
    this.leave();
    const child=this.child;this.child=undefined;
    child?.kill();
    this.pending?.reject(Error('媒体助手已关闭'));this.pending=undefined;
  }
  private leave(){
    clearTimeout(this.expiry);
    if(this.marker)try{unlinkSync(this.marker)}catch{}
    this.marker='';this.joined=false;
  }
  private circle(ctx:any,out:any){
    if(!ctx.room||!this.joined||out.error){this.leave();return}
    if(!out.song||!out.members?.length)return;
    const dir=join(ctx.hub,ctx.room,'music-560');
    mkdirSync(dir,{recursive:true});
    const now=Date.now();
    const file=join(dir,ctx.id+'.json');
    if(this.marker&&this.marker!==file){this.leave();return}
    this.marker=file;clearTimeout(this.expiry);this.expiry=setTimeout(()=>this.leave(),8000);this.expiry.unref();
    writeFileSync(file,JSON.stringify({at:now,song:out.song,name:safeLabel(ctx.name,32),seconds:out.members[0].seconds,estimated:out.members[0].estimated,opinion:out.members[0].opinion}));
    for(const f of readdirSync(dir)){
      if(!/^[a-f0-9]{64}\.json$/.test(f)||f===ctx.id+'.json'||out.members.length>=4)continue;
      try{
        const x=JSON.parse(readFileSync(join(dir,f),'utf8'));
        if(x.song===out.song&&Math.abs(now-x.at)<7000)out.members.push({name:safeLabel(x.name,32),seconds:Number(x.seconds)||0,estimated:Number(x.estimated)||0,opinion:safeLabel(x.opinion)});
      }catch{}
    }
  }
  request(ctx:any,args:any,call:Call){
    const epoch=this.generation;
    const run=async()=>{
      if(epoch!==this.generation)throw Error('会话已关闭');
      if(!/^[a-f0-9]{64}$/.test(ctx.id))throw Error('无效伙伴');
      if(this.owner&&this.owner!==ctx.id){this.close();throw Error('伙伴已切换，请刷新');}
      this.owner=ctx.id;
      if(args.op==='tick'&&!this.scheduled(ctx.id))return {};
      mkdirSync(this.root,{recursive:true});
      if(!this.child){
        const exe=resolveMediaPython();if(!exe)throw Error(unavailable);
        const child=this.child=spawn(exe,['-I','-B','-X','utf8',script,join(this.root,ctx.id)],{windowsHide:true,stdio:'pipe'});
        const end=()=>{if(this.child===child){this.owner='';this.close()}};
        child.on('error',end);child.on('exit',end);child.stdin.on('error',end);child.stderr.resume();
        createInterface({input:child.stdout}).on('line',async line=>{
          const p=this.pending;
          if(!p||child!==this.child)return;
          try{
            const msg=JSON.parse(line);
            if(msg.callback){
              const value=await p.call(msg.callback,msg.data).catch(()=>null);
              if(this.pending===p&&this.child===child)child.stdin.write(JSON.stringify({value:value??null})+'\n');
              return;
            }
            if(msg.failed)p.reject(Error('操作未完成，请检查授权、格式或网络（'+safeLabel(msg.failed)+'）'));
            else p.resolve(msg.result);
          }catch{end()}
        });
      }
      clearTimeout(this.idle);
      const timer=setTimeout(()=>this.close(),50000);
      try{
        const out=await new Promise<any>((resolve,reject)=>{
          this.pending={resolve,reject,call};
          const {hub,room,...safe}=ctx;
          this.child!.stdin.write(JSON.stringify({ctx:safe,args})+'\n');
        });
        const flag=join(this.root,ctx.id+'.active');
        if((args.op==='options'&&args.value===true)||args.op==='track')writeFileSync(flag,'1');
        if(args.op==='forget'){this.leave();if(existsSync(flag))unlinkSync(flag)}
        if(args.op==='music'){
          if(args.mode==='start'&&out.token){this.leave();this.joined=!!args.group}
          if(args.mode==='pulse')this.circle(ctx,out);
          if(args.mode==='stop')this.leave();
        }
        return out;
      }finally{
        clearTimeout(timer);this.pending=undefined;
        this.idle=setTimeout(()=>this.close(),60000);this.idle.unref();
      }
    };
    const res=this.queue.then(run,run);this.queue=res.then(()=>undefined,()=>undefined);return res;
  }
}
