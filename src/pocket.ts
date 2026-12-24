import {mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeSharedRoomId} from './config.ts';

const valid=(id:string)=>/^inst-[a-f0-9]{12}$/.test(id);
type Letter={audience?:string[],id:string,sender:string,to:string,text:string,at:number,read:boolean};
type Box={group?:boolean,out:Letter[],seen:string[],name:string,until:number};
// Single writer per instance. The user's notes never enter the shared directory.
export class Pocket {
  dir:string;
  constructor(root:string,room:string,readonly id:string){
    if(!valid(id)||safeSharedRoomId(room)!==room)throw Error('城市或角色无效');
    this.dir=join(root,room,'city-mail-v1');
  }
  private load(id:string):Box{
    const file=join(this.dir,id+'.json');
    if(!existsSync(file))return {out:[],seen:[],name:'',until:0};
    const x=JSON.parse(readFileSync(file,'utf8'));
    if(!Array.isArray(x.out)||!Array.isArray(x.seen)||typeof x.name!=='string')throw Error('信箱损坏');
    x.out=x.out.filter((v:Letter)=>v?.sender===id&&(valid(v.to)||v.to==='group'&&Array.isArray(v.audience)&&v.audience.every(valid))&&typeof v.id==='string'&&typeof v.text==='string'&&Number.isFinite(v.at)).slice(0,50);
    return x;
  }
  private save(x:Box){
    mkdirSync(this.dir,{recursive:true});
    const path=join(this.dir,this.id+'.json'),tmp=path+'.'+randomUUID()+'.tmp';
    writeFileSync(tmp,JSON.stringify(x));renameSync(tmp,path);
  }
  view(group=false,now=Date.now()){
    const own=this.load(this.id),messages:Letter[]=own.out.filter(m=>group||m.to!=="group"),circle:string[]=[],names:Record<string,string>={},peers:string[]=[];
    if(existsSync(this.dir))for(const file of readdirSync(this.dir)){
      const id=file.slice(0,-5);
      if(!file.endsWith('.json')||!valid(id)||id===this.id)continue;
      try{
        const box=this.load(id);
        names[id]=box.name.slice(0,32)||id;
        if(box.until>now&&box.until<=now+300000){
          peers.push(id);
          if(group&&box.group)circle.push(id);
        }
        for(const m of box.out)if(m.to===this.id||group&&m.to==="group"&&m.audience?.includes(this.id))messages.push({...m,read:own.seen.includes(m.id)});
      }catch{/* A broken peer cannot block another mailbox. */}
    }
    messages.sort((a,b)=>b.at-a.at);messages.splice(50);
    return {messages:messages.map(({audience,...m})=>m),names,circle:circle.sort(),peers:peers.sort(),unread:messages.filter(m=>m.sender!==this.id&&!m.read).length};
  }
  send(to:string,event:string,text:string,at:number){
    if(!valid(to)||to===this.id||!event||!text.trim()||text.length>240||!Number.isFinite(at))throw Error('无效私信');
    const box=this.load(this.id),id=[this.id,to,event].join(':');
    if(box.out.some(m=>m.id===id))return;
    box.out.unshift({id,sender:this.id,to,text,at,read:true});box.out.splice(50);this.save(box);
  }
  read(id:string,group=false){
    if(!this.view(group).messages.some(m=>m.id===id&&m.sender!==this.id))throw Error('消息已变化');
    const box=this.load(this.id);box.seen=[...new Set([id,...box.seen])].slice(0,100);this.save(box);
  }
  presence(name:string,available:boolean,now:number,group=false){
    const box=this.load(this.id);
    if(!available&&!box.until||available&&box.until>now+180000&&box.name===name&&box.group===group)return;
    box.group=available&&group;
    box.name=name;box.until=available?now+300000:0;this.save(box);
  }
  chat(day:string,now:number,hasFilm:boolean,group=false){
    const {messages,peers,circle}=this.view(group,now);
    if(group&&circle.length>=2){
      const box=this.load(this.id),id=this.id+':group:'+day;
      if(!box.out.some(m=>m.id===id)){
        const text=messages.some(m=>m.to==='group'&&m.id.endsWith(':'+day))
          ?'好呀，大家都忙完再一起玩吧！'
          :['今晚有空的话，要一起看看电影吗？','今天大家都去哪儿玩啦？','这几天有什么好玩的游戏吗？'][Math.floor(now/86400000)%3];
        box.out.unshift({id,sender:this.id,to:'group',audience:circle,text,at:now,read:true});
        box.out.splice(50);this.save(box);
      }
    }
    if(!peers.length||messages.some(m=>m.sender===this.id&&m.id.endsWith(':hello-'+day)))return;
    const incoming=messages.find(m=>m.to===this.id&&m.id.endsWith(':hello-'+day)&&peers.includes(m.sender));
    const to=incoming?.sender??peers[Math.floor(now/86400000)%peers.length];
    this.send(to,'hello-'+day,incoming?'我也刚好有空，一起歇会儿吧。':hasFilm?'今天想找个时间看看收藏，你呢？':'刚忙完，今天过得怎么样？',now);
  }
}
import type {Phone} from './phone.ts';
import type {LifeCtx} from './living.ts';

/** Local per-character messages, never forwarded to QQ, StarPost, or model prompts. */
export class PocketService {
  private active?:Pocket;
  private mailbox(p:Phone,c:LifeCtx){
    // A different character using the same installation must not inherit the previous mailbox.
    return new Pocket(c.hubRoot,c.room,'inst-'+p.owner.slice(0,12));
  }

  close(){
    const old=this.active;
    this.active=undefined;
    try{old?.presence('',false,Date.now());}catch{/* previous lease expires in five minutes */}
  }

  sync(p:Phone,c:LifeCtx,send=false){
    if(!p.enabled||!c.socialEnabled||p.mailRoom!==c.room){this.close();return;}
    const box=this.mailbox(p,c);
    if(this.active&&(box.id!==this.active.id||box.dir!==this.active.dir))this.close();
    try{
      box.presence(c.name,true,c.now.getTime(),p.mailGroup);
      this.active=box;
      if(send)box.chat(c.day,c.now.getTime(),!!p.visits?.length,p.mailGroup);
    }catch{/* an unavailable shared folder must not stop an unrelated activity */}
  }

  view(p:Phone,c:LifeCtx,stopped:boolean){
    const box=this.mailbox(p,c),available=!!(p.enabled&&c.socialEnabled&&!stopped);
    const enabled=available&&p.mailRoom===c.room,group=enabled&&!!p.mailGroup;
    const meta={enabled,group,available,self:box.id,notes:p.enabled?p.notes??[]:[]};
    if(enabled){
      try{
        const {messages,names,peers,unread}=box.view(group,c.now.getTime());
        return {...meta,messages,names,peers,unread};
      }catch{meta.available=false;}
    }
    return {...meta,messages:[],names:{} as Record<string,string>,peers:[] as string[],unread:0};
  }

  change(p:Phone,c:LifeCtx,action:string,value:unknown){
    if(!p.enabled)throw Error('请先启用虚拟手机');
    if(action==='note_add'){
      if(typeof value!=='string'||!value.trim()||value.length>240)throw Error('笔记限 1 至 240 字');
      if((p.notes??[]).length>=50)throw Error('最多保留 50 条笔记');
      (p.notes??=[]).unshift({id:randomUUID(),text:value.trim(),at:c.now.getTime()});
    }else if(action==='note_delete'){
      if(!p.notes?.some(n=>n.id===value))throw Error('笔记已变化');
      p.notes=p.notes.filter(n=>n.id!==value);
    }else if(action==='pocket_read'){
      if(!c.socialEnabled||p.mailRoom!==c.room||typeof value!=='string')throw Error('同城私信未启用');
      this.mailbox(p,c).read(value,p.mailGroup);
    }else{
      if(typeof value!=='boolean'||(value&&!c.socialEnabled))throw Error('请先开启同城共享、社交和自主生活');
      if(action==='pocket_on'){
        p.mailRoom=value?c.room:undefined;p.mailGroup=false;
      }else if(action==='pocket_group'){
        if(value&&p.mailRoom!==c.room)throw Error('请先启用同城私信');
        p.mailGroup=value;
      }else throw Error('未知操作');
    }
  }
}
