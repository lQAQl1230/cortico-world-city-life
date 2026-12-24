import {mkdirSync,readdirSync,readFileSync,renameSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {canonical} from './video.ts';
import {isTopic} from './discovery.ts';
import type {Topic} from './discovery.ts';
type Offer={id:string;stamp:number;key?:string;code?:string;topic?:Topic};
export class Lobby{
 readonly dir:string;
 readonly file:string;
 constructor(root:string,room:string,readonly id:string){
   if(!/^inst-[a-f0-9]{12}$/.test(id))throw Error('无效实例');
   this.dir=join(root,room,'film-lobby');this.file=join(this.dir,id+'.json');
 }
 clear(){try{rmSync(this.file,{force:true});}catch{}}
 publish(key?:string,topic?:Topic,code?:string){
   mkdirSync(this.dir,{recursive:true});
   const tmp=this.file+'.tmp';
   writeFileSync(tmp,JSON.stringify({id:this.id,stamp:Date.now(),key,topic,code}));renameSync(tmp,this.file);
 }
 list(){
   const all:Offer[]=[];
   try{for(const file of readdirSync(this.dir).filter(s=>/^inst-[a-f0-9]{12}\.json$/.test(s)).slice(0,32)){
     try{
       const x=JSON.parse(readFileSync(join(this.dir,file),'utf8'));
       if(x.id+'.json'!==file||!Number.isFinite(x.stamp)||Date.now()<x.stamp||Date.now()-x.stamp>210000||
          (x.key!==undefined&&canonical(x.key)!==x.key)||(x.code!==undefined&&(!x.key||typeof x.code!=='string'||!/^[a-f0-9]{10}$/.test(x.code))))continue;
       all.push({id:x.id,key:x.key,stamp:x.stamp,code:x.code,topic:isTopic(x.topic)?x.topic:undefined});
     }catch{}
   }}catch{}
   return all.sort((a,b)=>a.id.localeCompare(b.id));
 }
}
