import {mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {safeSharedRoomId} from './config.ts';

const valid=(id:string)=>/^inst-[a-f0-9]{12}$/.test(id);
const kinds=['约饭','约逛街','约玩'] as const;
const experiences={约饭:'一起吃了饭',约逛街:'一起逛了街',约玩:'一起玩了一会儿'};
type PairMoment={id:string; at:number; from:string; to:string; text:string};
export type PairPlan={
  id:string; from:string; to:string; kind:typeof kinds[number]; start:number; end:number;
  status:'pending'|'accepted'|'fulfilled'; fulfilledAt?:number; moment?:PairMoment;
};
function validPlan(p:PairPlan,id:string) {
  return p && typeof p.id==='string' && /^[a-f0-9-]{36}$/.test(p.id)
    && valid(p.from) && valid(p.to) && p.from!==p.to && (p.from===id || p.to===id)
    && kinds.includes(p.kind) && Number.isSafeInteger(p.start) && Number.isSafeInteger(p.end) && p.start>=0 && p.end<=8640000000000000
    && p.start<p.end && (p.status==='pending' && p.from===id || p.status==='accepted'
      || p.status==='fulfilled' && Number.isFinite(p.fulfilledAt) && p.moment?.id===p.id
        && p.moment.at===p.start && p.moment.from===p.from && p.moment.to===p.to && p.moment.text===experiences[p.kind]);
}
type Letter={attachment?:string,audience?:string[],id:string,sender:string,to:string,text:string,at:number,read:boolean};
type Box={plans?:PairPlan[],daily?:{day:string,last:number,privateCount:number,groupCount:number},group?:boolean,out:Letter[],seen:string[],name:string,until:number};
// Single writer per instance. The user's notes never enter the shared directory.
export class Pocket {
  dir:string;
  constructor(root:string,room:string,readonly id:string,readonly attach?:(text:string,id?:string)=>string|undefined){
    if(!valid(id)||safeSharedRoomId(room)!==room)throw Error('城市或角色无效');
    this.dir=join(root,room,'city-mail-v1');
  }
  private load(id:string):Box{
    const file=join(this.dir,id+'.json');
    if(!existsSync(file))return {out:[],seen:[],name:'',until:0};
    const x=JSON.parse(readFileSync(file,'utf8'));
    if(!Array.isArray(x.out)||!Array.isArray(x.seen)||typeof x.name!=='string')throw Error('信箱损坏');
    x.plans=Array.isArray(x.plans)?x.plans.filter((p:PairPlan)=>validPlan(p,id)):[];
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
    const cards=new Map(own.plans?.map(p=>[p.id,{...p}]));
    const moments=new Map<string,PairMoment>();
    for(const card of cards.values())if(card.status==='fulfilled'&&card.moment)moments.set(card.id,card.moment);
    if(existsSync(this.dir))for(const file of readdirSync(this.dir)){
      const id=file.slice(0,-5);
      if(!file.endsWith('.json')||!valid(id)||id===this.id)continue;
      try{
        const box=this.load(id);
        names[id]=box.name.slice(0,32)||id;
        // Only the recipient's matching reply can accept one of our offers.
        for(const p of box.plans??[]){
          const card=cards.get(p.id);
          if(!card && p.to===this.id && p.status==='pending' && p.end>now)cards.set(p.id,p);
          else if(card && card.from===p.from && card.to===p.to && p.start===card.start
            && p.end===card.end && p.kind===card.kind && p.status!=='pending'){
            if(card.from===this.id && card.to===id && card.status==='pending')card.status='accepted';
            if(p.status==='fulfilled'&&p.moment)moments.set(p.id,p.moment);
          }
        }
        if(box.until>now&&box.until<=now+300000){
          peers.push(id);
          if(group&&box.group)circle.push(id);
        }
        for(const m of box.out)if(m.to===this.id||group&&m.to==="group"&&m.audience?.includes(this.id))messages.push({...m,read:own.seen.includes(m.id)});
      }catch{/* A broken peer cannot block another mailbox. */}
    }
    messages.sort((a,b)=>b.at-a.at);messages.splice(50);
    const plans=[...cards.values()].filter(p=>p.status!=='pending'||p.end>now);
    return {plans,moments:[...moments.values()],messages:messages.map(({audience,...m})=>m),names,circle:circle.sort(),peers:peers.sort(),unread:messages.filter(m=>m.sender!==this.id&&!m.read).length};
  }
  private saveCard(box:Box,card:PairPlan,now:number){
    // Cards have their own retention, independent of the 50-message scrollback.
    const older=this.view(false,now).plans.filter(p=>p.id!==card.id && (p.from===this.id || p.status!=='pending'));
    box.plans=[card,...older.filter(p=>p.status!=='fulfilled'),...older.filter(p=>p.status==='fulfilled').slice(0,49)];
    this.save(box);
  }
  invite(to:string,kind:PairPlan['kind'],now:number){
    if(!kinds.includes(kind)||!this.view(false,now).peers.includes(to))throw Error('请选择在线伙伴和邀约类型');
    const box=this.load(this.id);
    if(box.plans?.some(p=>p.from===this.id && p.to===to && p.end>now && p.status!=='fulfilled'))throw Error('已有邀约在等待');
    const start=now+15*60000;
    this.saveCard(box,{id:randomUUID(),from:this.id,to,kind,start,end:start+90*60000,status:'pending'},now);
  }
  accept(id:string,now:number){
    const card=this.view(false,now).plans.find(p=>p.id===id && p.to===this.id && p.status==='pending');
    if(!card)throw Error('邀约已变化或过期');
    this.saveCard(this.load(this.id),{...card,status:'accepted'},now);
  }
  settle(now:number,record:(moment:PairMoment,name:string)=>void){
    const {plans,names}=this.view(false,now);
    let count=0;
    for(const card of plans){
      if(card.status!=='accepted'||now<card.start)continue;
      const peer=card.from===this.id?card.to:card.from;
      // Both mailboxes hold the same event, even if one participant catches up later.
      const moment={id:card.id,at:card.start,from:card.from,to:card.to,text:experiences[card.kind]};
      record(moment,names[peer]||'同城伙伴');
      this.saveCard(this.load(this.id),{...card,status:'fulfilled',fulfilledAt:now,moment},now);
      count++;
    }
    return count;
  }
  send(to:string,event:string,text:string,at:number,sticker?:string){
    if(!valid(to)||to===this.id||!event||!text.trim()||text.length>240||!Number.isFinite(at))throw Error('无效私信');
    const box=this.load(this.id),id=[this.id,to,event].join(':');
    if(box.out.some(m=>m.id===id))return;
    box.out.unshift({id,attachment:this.attach?.(text,sticker),sender:this.id,to,text,at,read:true});box.out.splice(50);this.save(box);
  }
  manual(to:string,text:string,sticker:string,group:boolean){
    const {circle,peers}=this.view(group);
    if(to==='group'&&circle.length){
      const box=this.load(this.id);
      box.out.unshift({id:randomUUID(),attachment:this.attach?.(text,sticker),sender:this.id,to,audience:circle,text,at:Date.now(),read:true});
      box.out.splice(50);this.save(box);
    }else if(peers.includes(to))this.send(to,randomUUID(),text,Date.now(),sticker);
    else throw Error('伙伴或小群未在线');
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
  chat(day:string,now:number,hasFilm:boolean,group=false,limit=6){
    const {messages,peers,circle,names}=this.view(group,now);
    const box=this.load(this.id);
    // Keep counts even when manual messages roll older letters out of the inbox.
    const daily=box.daily?.day===day?box.daily:{
      day,last:-1,privateCount:Number(box.out.some(m=>m.id.endsWith(':hello-'+day))),
      groupCount:Number(box.out.some(m=>m.id===this.id+':group:'+day))
    };
    if(now<=daily.last)return;
    daily.last=now;box.daily=daily;
    if(group&&circle.length>=2&&daily.groupCount<4){
      const n=++daily.groupCount,id=this.id+':group:'+day+':'+n;
      const peer=messages.find(m=>m.to==='group'&&circle.includes(m.sender));
      const text=(peer&&names[peer.sender]?names[peer.sender]+'，':'')+
        ['今天大家都去哪儿玩啦？','我正想找人一起散步，有空吗？','晚点挑部电影一起看吧？','今天聊得真开心，明天见呀。'][n-1];
      box.out.unshift({id,attachment:this.attach?.(text),sender:this.id,to:'group',audience:circle,text,at:now,read:true});
      box.out.splice(50);
    }
    if(!peers.length||daily.privateCount>=limit){this.save(box);return}
    const n=daily.privateCount++;
    const incoming=messages.find(m=>m.to===this.id&&peers.includes(m.sender)&&m.at>(box.out.find(v=>v.to===m.sender)?.at??0));
    const to=incoming?.sender??peers[(Math.floor(now/86400000)+n)%peers.length];
    const lines=incoming?['刚看到你的消息，我正好有空。','好呀，跟你聊两句就放松多了。','我在听呢，后来怎么样了？','等会儿一起歇一歇吧。']:
      [hasFilm?'想找个时间看看收藏，你呢？':'今天过得怎么样？','刚泡了杯茶，想起你了。','最近有听到好听的歌吗？','忙完要不要去转转？','晚饭想吃点什么呀？','有空来我这儿坐坐吧。'];
    this.save(box);
    this.send(to,'hello-'+day+':'+(n+1),(names[to]||'伙伴').slice(0,40)+'，'+lines[n%lines.length],now);
  }
}
import type {Phone} from './phone.ts';
import type {LifeCtx} from './living.ts';

/** Local per-character messages, never forwarded to QQ, StarPost, or model prompts. */
export class PocketService {
  private transfers=new Transfers();
  album?:(p:Phone,c:LifeCtx)=>Album;
  send(p:Phone,c:LifeCtx,to:string,text:string,id:string){
    if(!p.enabled||!c.socialEnabled||p.mailRoom!==c.room||!this.album?.(p,c).s.settings.virtual_qq_enabled)throw Error('请开启虚拟 QQ 与斗图');
    this.mailbox(p,c).manual(to,text.trim().slice(0,240)||'[表情]',id,!!p.mailGroup);
  }
  async image(p:Phone,c:LifeCtx,token:string){
    const message=this.mailbox(p,c).view(p.mailGroup).messages.find(m=>m.attachment===token);
    if(!message||!p.enabled||!c.socialEnabled||p.mailRoom!==c.room)throw Error('消息已变化');
    return this.transfers.get(token,this.album!(p,c),message.sender!==('inst-'+p.owner.slice(0,12)));
  }
  private active?:Pocket;
  private mailbox(p:Phone,c:LifeCtx){
    // A different character using the same installation must not inherit the previous mailbox.
    return new Pocket(c.hubRoot,c.room,'inst-'+p.owner.slice(0,12),(text,id)=>{
      const a=this.album?.(p,c);
      if(!a?.s.settings.virtual_qq_enabled)return;
      const i=id?a.item(id):a.pick(text);
      if(i)return this.transfers.offer(a,i.id);
    });
  }

  close(){
    this.transfers.close();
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
      if(this.album)for(const m of box.view(p.mailGroup).messages){
        if(!m.attachment||m.sender===box.id||!/^[a-f0-9-]{36}$/.test(m.attachment))continue;
        const album=this.album(p,c);
        if(!existsSync(join(album.dir,'mail',m.attachment)))void this.transfers.get(m.attachment,album,true).catch(()=>{});
      }
      if(send)box.chat(c.day,c.now.getTime(),!!p.visits?.length,p.mailGroup,p.mailDailyLimit);
    }catch{/* an unavailable shared folder must not stop an unrelated activity */}
  }

  view(p:Phone,c:LifeCtx,stopped:boolean){
    const box=this.mailbox(p,c),available=!!(p.enabled&&c.socialEnabled&&!stopped);
    const enabled=available&&p.mailRoom===c.room,group=enabled&&!!p.mailGroup;
    const meta={enabled,group,available,self:box.id,notes:p.enabled?p.notes??[]:[]};
    if(enabled){
      try{
        const {messages,names,peers,unread,plans,moments}=box.view(group,c.now.getTime());
        return {...meta,messages,names,peers,unread,plans,moments};
      }catch{meta.available=false;}
    }
    return {...meta,messages:[],names:{} as Record<string,string>,peers:[] as string[],unread:0,plans:[],moments:[]};
  }

  settle(p:Phone,c:LifeCtx,record:(moment:PairMoment,name:string)=>void){
    if(!p.enabled||!c.socialEnabled||p.mailRoom!==c.room)return 0;
    return this.mailbox(p,c).settle(c.now.getTime(),record);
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
    }else if(action==='pocket_invite'||action==='pocket_accept'){
      if(!c.socialEnabled||p.mailRoom!==c.room)throw Error('同城私信未启用');
      const box=this.mailbox(p,c);
      if(action==='pocket_accept')box.accept(String(value),c.now.getTime());
      else {
        const input=value as Pick<PairPlan,'to'|'kind'>;
        box.invite(input?.to,input?.kind,c.now.getTime());
      }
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

import {createServer,createConnection,type Server} from 'node:net';
import {rmSync,statSync} from 'node:fs';
import {Album} from './stickers.ts';

// Mail carries only a random capability. Transfer bytes over local IPC, never the shared hub.
const pipe=(key:string)=>process.platform==='win32'?'\\\\.\\pipe\\city-'+key:'\0city-'+key;
class Transfers{
  servers=new Map<string,Server>();
  pending=new Map<string,Promise<string>>();
  close(){for(const server of this.servers.values())server.close();this.servers.clear();}
  offer(a:Album,id:string){
    const key=randomUUID(),item=a.item(id);
    const packet={category:item.category,tags:item.tags,caption:item.caption,image:a.image(id)};
    this.cache(a,key,packet);
    const file=join(a.dir,'mail',key);
    const server=createServer(socket=>{
      socket.on('error',()=>{}).setTimeout(5000,()=>socket.destroy());
      try{socket.end(readFileSync(file));}catch{socket.destroy();}
    });
    server.on('error',()=>this.servers.delete(key)).listen(pipe(key)).unref();
    this.servers.set(key,server);
    if(this.servers.size>50){
      const first=this.servers.keys().next().value!;
      this.servers.get(first)?.close();this.servers.delete(first);
    }
    return key;
  }
  cache(a:Album,key:string,packet:unknown){
    const dir=join(a.dir,'mail');mkdirSync(dir,{recursive:true});
    writeFileSync(join(dir,key),JSON.stringify(packet));
    const files=readdirSync(dir).filter(x=>/^[a-f0-9-]{36}$/.test(x)).map(x=>join(dir,x));
    if(files.length>100)for(const old of files.sort((x,y)=>statSync(y).mtimeMs-statSync(x).mtimeMs).slice(0,-100))rmSync(old);
  }
  async get(key:string,a:Album,receive:boolean):Promise<string>{
    if(!/^[a-f0-9-]{36}$/.test(key))throw Error('无效附件');
    const file=join(a.dir,'mail',key);
    if(existsSync(file))return JSON.parse(readFileSync(file,'utf8')).image;
    if(this.pending.has(file))return this.pending.get(file)!;
    const request=new Promise<string>((resolve,reject)=>{
      const socket=createConnection(pipe(key));let data='';
      socket.setEncoding('utf8').setTimeout(5000,()=>socket.destroy(Error('超时')));
      socket.on('error',reject).on('data',chunk=>{
        data+=chunk;if(data.length>5700000)socket.destroy(Error('附件过大'));
      }).on('end',()=>{
        try{
          const packet=JSON.parse(data);
          if(!/^data:image\/(gif|png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(packet.image))throw Error('附件格式错误');
          if(receive){
            if(existsSync(a.file))a.s=JSON.parse(readFileSync(a.file,'utf8'));
            a.receive(key,packet);
          }
          this.cache(a,key,packet);resolve(packet.image);
        }catch(err){reject(err);}
      });
    });
    this.pending.set(file,request);
    try{return await request;}finally{this.pending.delete(file);}
  }
}
