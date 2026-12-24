import {rmdirSync,mkdirSync,readFileSync,renameSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {canonical} from './video.ts';
import {validDuration} from './performance.ts';
type Host={limit?:number;round?:number;lines?:string;code:string;device:string;key:string;id:string;name:string;until:number;stamp:number;state:'wait'|'play'|'done'|'stop';seconds:number;members:string[]};
type Seat={limit?:number;rounds?:number;reply?:string;round?:number;id:string;name:string;stamp:number;code:string};
const device=(v:unknown)=>v==='客厅电视'||v==='卧室电脑';
const label=(s:unknown)=>typeof s==='string'?s.slice(0,24).replace(/[\x00-\x1f]/g,''):'';
const fresh=(n:number)=>Number.isFinite(n)&&Date.now()>=n&&Date.now()-n<5000;
export function next(done:boolean,seconds:number,sameSlot:boolean,used:number,enabled:boolean){
 return enabled&&done&&Number.isFinite(seconds)&&seconds>=6&&sameSlot&&used===1;
}
export class Screening {
 readonly dir:string;
 private host:Host;
 private seat=0;
 private round=0;
 private reply='';
 personal='';
 private rounds=0;
 get transcript(){return typeof this.host.lines==='string'?this.host.lines.slice(0,1600):'';}
 enableDiscussion(n:number){this.rounds=n;}
 async listen(ask:(text:string)=>Promise<string>){
   const n=this.host.round;
   if(this.isHost||!this.active||this.closed||!this.seen||this.seconds<6||!this.transcript||
     (n!==1&&n!==2)||n!==this.round+1||n>this.rounds)return;
   this.round=n;this.reply='';
   const text=await ask(this.transcript);
   if(!this.closed&&this.host.round===n){this.reply=text.slice(0,90)||'…';if(text)this.personal=this.reply;}
 }
 async discuss(text:string,signal:AbortSignal,ask:(text:string)=>Promise<string>){
   if(!this.isHost||!this.rounds||this.closed||!this.peers.some(x=>x.rounds))return;
   this.host.lines=this.host.name+' · '+text.slice(0,160);
   for(let n=1;n<=this.rounds;n++){
     const eligible=this.peers.filter(x=>Number(x.rounds)>=n);
     if(!eligible.length||this.closed||signal.aborted)return;
     if(n===2){
       const reply=await ask(this.transcript);
       if(!reply||signal.aborted||this.closed)return;
       this.host.lines+='\n'+this.host.name+' · '+reply;
     }
     this.host.round=n;
     const deadline=performance.now()+15500;
     while(!signal.aborted&&!this.closed&&performance.now()<deadline){
       if(!this.tick(this.seconds))return;
       if(eligible.every(x=>this.peers.some(y=>y.id===x.id&&y.round===n&&y.reply)))break;
       await new Promise(resolve=>setTimeout(resolve,350));
     }
     if(signal.aborted||this.closed)return;
     for(const p of this.peers)if(p.round===n&&typeof p.reply==='string'&&p.reply&&p.reply!=='…')
        this.host.lines+='\n'+label(p.name)+' · '+p.reply.slice(0,90);
   }
 }
 private seconds=0;
 private started=false;
 private seen=false;
 private closed=false;
 private peers:Seat[]=[];
 constructor(root:string,readonly room:string,readonly owner:string,readonly slot:string,readonly id:string,readonly name:string,
    input:{code?:string;device?:string;key?:string},private readonly personalLimit=90){
   if(!validDuration(personalLimit))throw Error('无效观影时长');
   const code=input.code??randomBytes(5).toString('hex');
   if(typeof code!=='string'||!/^[a-f0-9]{10}$/.test(code))throw Error('请核对放映码');
   this.dir=join(root,room,'cinema',code);
   if(input.code){
     const h=this.read(0);
     if(!this.valid(h)||h.state!=='wait'||h.id===id)throw Error('房间已关闭、已开播或不可用');
     if(h.limit===undefined&&personalLimit<90)throw Error('旧放映室无法执行你的观看上限');
     this.host=h;
     if(this.list().some(v=>v.id===id))throw Error('已在房间内');
     for(let i=1;i<=3;i++){
       try{writeFileSync(this.path(i),JSON.stringify(this.ticket()),{flag:'wx'});this.seat=i;break;}catch{}
     }
     if(!this.seat)throw Error('放映室已满');
   }else{
     if(!device(input.device))throw Error('仅支持客厅电视或卧室电脑');
     this.host={code,limit:personalLimit,device:input.device,key:canonical(input.key),id,name:label(name),until:Date.now()+300000,stamp:Date.now(),state:'wait',seconds:0,members:[]};
     mkdirSync(join(root,room,'cinema'),{recursive:true});mkdirSync(this.dir);this.write(0,this.host);
   }
 }
 private path(i:number){return join(this.dir,i+'.json');}
 private read(i:number){try{return JSON.parse(readFileSync(this.path(i),'utf8'));}catch{return null;}}
 private write(i:number,v:Host|Seat){
   const dest=this.path(i);writeFileSync(dest+'.tmp',JSON.stringify(v));renameSync(dest+'.tmp',dest);
 }
 private valid(h:any):h is Host{
   try{return !!h&&h.code===this.dir.slice(-10)&&device(h.device)&&h.key===canonical(h.key)&&
     fresh(h.stamp)&&h.until>Date.now()&&h.until<=Date.now()+(h.state==='wait'?300000:470000)&&Array.isArray(h.members)&&
     ['wait','play','done','stop'].includes(h.state)&&Number.isFinite(h.seconds)&&h.seconds>=0&&
     (h.limit===undefined||validDuration(h.limit))&&h.seconds<=(h.limit??90);}
   catch{return false;}
 }
 private ticket(){return {limit:this.personalLimit,rounds:this.rounds,round:this.round,reply:this.reply,id:this.id,name:label(this.name),stamp:Date.now(),code:this.host.code};}
 private list():Seat[]{
   const ids=new Set([this.host.id]);
   return [1,2,3].map(i=>this.read(i)).filter(v=>{
     if(!v||typeof v.id!=='string'||ids.has(v.id)||!fresh(v.stamp)||v.code!==this.host.code)return false;
     if(v.limit!==undefined&&!validDuration(v.limit))return false;
     ids.add(v.id);return true;
   });
 }
 get limitSeconds(){
   return this.started ? Math.min(this.personalLimit,this.host.limit??90) :
     Math.min(this.personalLimit,this.host.limit??90,...this.peers.map(p=>p.limit??90));
 }
 get isHost(){return !this.seat;}
 get active(){return this.started;}
 view(){
   return {secondsLimit:this.limitSeconds,lines:this.transcript,host:this.isHost,code:this.host.code,device:this.host.device,key:this.host.key,
     names:[label(this.host.name),...this.peers.map(v=>label(v.name))],playing:this.started,seconds:this.seconds};
 }
 start(){
   if(!this.isHost||this.started||!this.tick()||!this.peers.length)throw Error('请等待伙伴入座');
   this.host.limit=this.limitSeconds;
   this.started=true;this.host.members=this.peers.map(v=>v.id);this.host.state='play';
   this.host.until=Date.now()+170000+this.limitSeconds*1000;
   this.tick();return this.host.key;
 }
 tick(progress=0){
   if(this.closed||Date.now()>=this.host.until)return false;
   if(this.isHost){
     this.peers=this.list();
     if(this.started&&(this.peers.length!==this.host.members.length||this.peers.some(v=>!this.host.members.includes(v.id))))return false;
     this.host.stamp=Date.now();
     this.host.seconds=this.seconds=Math.min(this.limitSeconds,Math.max(this.seconds,progress));
     this.write(0,this.host);
   }else{
     const h=this.read(0);
     if(!this.valid(h)||h.id!==this.host.id||h.device!==this.host.device||h.key!==this.host.key||
        h.state==='stop'||this.read(this.seat)?.id!==this.id)return false;
     if(h.state!=='wait'){
       if(!h.members.includes(this.id)||(h.limit??90)>this.personalLimit)return false;
       this.started=true;
       if(this.seen)this.seconds=h.seconds;
       this.seen=true;
     }
     this.host=h;
     if(h.state==='done')return false;
     this.write(this.seat,this.ticket());this.peers=this.list();
   }
   return true;
 }
 close(done=false,seconds=0){
   this.closed=true;
   if(this.isHost){
     this.seconds=this.host.seconds=Math.min(this.limitSeconds,Math.max(this.seconds,seconds));
     this.host.state=done?'done':'stop';this.host.stamp=Date.now();
     try{this.write(0,this.host);}catch{}
     const cleanup=setTimeout(()=>{for(const i of [0,1,2,3])try{rmSync(this.path(i),{force:true});}catch{}
       try{rmdirSync(this.dir);}catch{}},6500);
     cleanup.unref();
   }else if(this.read(this.seat)?.id===this.id)try{rmSync(this.path(this.seat),{force:true});}catch{}
   return {key:this.host.key,seconds:this.seconds,device:this.host.device,done:this.host.state==='done'};
 }
}

