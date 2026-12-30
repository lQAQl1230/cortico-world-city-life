import {createHash,randomUUID} from 'node:crypto';
import {existsSync,mkdirSync,readFileSync,readdirSync,renameSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {inflateRawSync,crc32} from 'node:zlib';

const defaults = [
 {
  "key": "happy",
  "name": "开心",
  "desc": "快乐、愉悦、满足、好心情",
  "custom": false
 },
 {
  "key": "sad",
  "name": "难过",
  "desc": "悲伤、沮丧、失落、emo",
  "custom": false
 },
 {
  "key": "angry",
  "name": "生气",
  "desc": "愤怒、恼火、不满、暴躁",
  "custom": false
 },
 {
  "key": "shy",
  "name": "害羞",
  "desc": "羞涩、不好意思、腼腆",
  "custom": false
 },
 {
  "key": "surprised",
  "name": "惊讶",
  "desc": "意外、震惊、惊奇、啊？",
  "custom": false
 },
 {
  "key": "troll",
  "name": "整活",
  "desc": "调皮、搞怪、发癫、抽象",
  "custom": false
 },
 {
  "key": "cry",
  "name": "哭哭",
  "desc": "哭泣、流泪、委屈、破防",
  "custom": false
 },
 {
  "key": "confused",
  "name": "困惑",
  "desc": "迷茫、不解、疑惑、问号脸",
  "custom": false
 },
 {
  "key": "embarrassed",
  "name": "尴尬",
  "desc": "社死、窘迫、为难、脚趾抠地",
  "custom": false
 },
 {
  "key": "love",
  "name": "喜欢",
  "desc": "喜爱、爱慕、宠溺、心动",
  "custom": false
 },
 {
  "key": "disgust",
  "name": "嫌弃",
  "desc": "厌恶、反感、讨厌、yue",
  "custom": false
 },
 {
  "key": "fear",
  "name": "害怕",
  "desc": "恐惧、担心、紧张、怂",
  "custom": false
 },
 {
  "key": "excitement",
  "name": "兴奋",
  "desc": "激动、亢奋、嗨、上头",
  "custom": false
 },
 {
  "key": "tired",
  "name": "困倦",
  "desc": "疲惫、困、无力、想躺",
  "custom": false
 },
 {
  "key": "sigh",
  "name": "无奈",
  "desc": "叹气、摆烂、算了、心累",
  "custom": false
 },
 {
  "key": "thank",
  "name": "感谢",
  "desc": "道谢、感恩、收到、爱了",
  "custom": false
 },
 {
  "key": "dumb",
  "name": "无语",
  "desc": "呆住、傻眼、离谱、沉默",
  "custom": false
 }
];

const extra:Record<string,string>={happy:'哈哈、笑、😂、😊、好呀、玩',sad:'伤心、遗憾',cry:'呜呜、哭、😭',angry:'气死、😡',love:'爱你、可爱、❤️',thank:'谢谢、谢啦',confused:'？、?',surprised:'哇、天哪',tired:'累、睡、歇',excitement:'太棒、耶'};
const MB=1048576;
const hash=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
const clean=(x:unknown)=>String(x??'').trim().slice(0,120);
const tags=(x:unknown)=>clean(x).split(/[,，、\s]+/).filter(Boolean).slice(0,12);
function decode(data:string,max=4){
  if(typeof data!=='string'||data.length>max*MB*1.34+128)throw Error('文件过大');
  const b=Buffer.from(data.replace(/^data:[^,]*;base64,/,''),'base64');
  if(b.length>max*MB)throw Error('文件过大');
  return b;
}
function format(b:Buffer){
  if(b.length>4*MB)throw Error('单张上限 4MB');
  const h=b.subarray(0,12).toString('hex');
  if(h.startsWith('89504e470d0a1a0a'))return 'png';
  if(h.startsWith('ffd8ff'))return 'jpeg';
  if(/^47494638(37|39)61/.test(h))return 'gif';
  if(/^52494646.{8}57454250/.test(h))return 'webp';
  throw Error('无效图片');
}
type Entry={bytes:Buffer,caption:string,category:string,tags:string[],ref:string};
// Only consume validated bytes. Archive names are never filesystem paths.
export function unzip(b:Buffer):Entry[]{
  const u=(i:number)=>b.readUInt16LE(i),v=(i:number)=>b.readUInt32LE(i);
  const end=b.lastIndexOf(Buffer.from([80,75,5,6]));
  if(end<0||end+22+u(end+20)!==b.length||v(end+4)||u(end+10)>1000)throw Error('无效 ZIP');
  let p=v(end+16),total=0;
  const files:Entry[]=[],meta=Object.create(null);
  for(let i=0;i<u(end+10);i++){
    const local=v(p+42),method=u(p+10),size=v(p+24),packed=v(p+20);
    const raw=b.subarray(p+46,p+46+u(p+28));
    const name=raw.toString().replaceAll('\\','/'),parts=name.split('/');
    if(v(p)!==0x02014b50||v(local)!==0x04034b50||u(local+8)!==method||
       !raw.equals(b.subarray(local+30,local+30+u(local+26)))||
       (u(p+8)|u(local+6))&1||u(p+40)>>12===10||/^\/|:|\0/.test(name)||parts.includes('..'))
      throw Error('不安全的 ZIP 路径');
    const start=local+30+u(local+26)+u(local+28),crc=v(p+16);
    p+=46+raw.length+u(p+30)+u(p+32);
    if((total+=size)>64*MB||start+packed>v(end+16))throw Error('ZIP 超限');
    const json=parts.at(-1)==='semantic_metadata.json';
    if(parts.some(x=>/^(__macosx|previews|thumb_cache)$/i.test(x))||!json&&!/\.(png|jpe?g|webp|gif)$/i.test(name))continue;
    if(size>4*MB||![0,8].includes(method))throw Error('ZIP 条目无效');
    const data=b.subarray(start,start+packed);
    const bytes=method?inflateRawSync(data,{maxOutputLength:Math.max(1,size)}):data;
    if(bytes.length!==size||crc32(bytes)!==crc)throw Error('ZIP 校验失败');
    if(json){Object.assign(meta,JSON.parse(bytes.toString().replace(/^\uFEFF/,'')));continue;}
    format(bytes);
    if(files.length>=200)throw Error('ZIP 最多 200 张');
    files.push({bytes,ref:name,category:parts.at(-2)||'',caption:parts.at(-1)!.replace(/\.[^.]+$/,''),tags:[]});
  }
  if(!files.length||p!==end)throw Error('无效或空 ZIP');
  for(const f of files){
    const parts=f.ref.split('/'),m=meta[f.ref]??meta[parts.slice(-2).join('/')]??meta[parts.at(-1)!];
    f.caption=clean(m?.caption||f.caption);f.tags=tags(m?.tags);
  }
  return files;
}
type Item={id:string,category:string,caption:string,tags:string[],like_score:number,like_reason:string,source:string,source_ref:string,favorite:boolean};
function blank(day:string){
  return {categories:structuredClone(defaults),items:[] as Item[],last_free:0,settings:{send_mode:"free",free_cooldown:45,send_prob:25,like_threshold:65,bili_auto_collect:true,bili_daily_limit:3,virtual_qq_enabled:true},
    bili_daily:{day,count:0},collect_log:[] as object[],seen:[] as string[]};
}
export class Album{
  dir:string;
  file:string;
  s:ReturnType<typeof blank>;
  constructor(root:string,owner:string,day:string,public profile={name:'',interests:''}){
    if(!/^[a-f0-9]{64}$/.test(owner))throw Error('角色无效');
    this.dir=join(root,'stickers',owner);
    this.file=join(this.dir,'album.json');
    this.s=existsSync(this.file)?JSON.parse(readFileSync(this.file,'utf8')):blank(day);
    this.s.settings={...blank(day).settings,...this.s.settings};
    if(this.s.bili_daily.day!==day)this.s.bili_daily={day,count:0};
  }
  save(){
    mkdirSync(this.dir,{recursive:true});
    const tmp=this.file+randomUUID();
    writeFileSync(tmp,JSON.stringify(this.s));renameSync(tmp,this.file);
  }
  state(){
    const {seen,...data}=this.s;
    return {...data,total:data.items.length};
  }
  match(text:string){
    const t=text.toLowerCase();
    return this.s.categories.find(c=>[c.key,c.name,...tags(c.desc),...tags(extra[c.key])].some(w=>t.includes(w.toLowerCase())));
  }
  rate(f:Omit<Entry,'bytes'>){
    const text=[f.caption,...f.tags,f.category].join(' ').toLowerCase();
    const mood=this.s.categories.find(c=>[c.key,c.name].includes(f.category))||this.match(text);
    const cat=mood||this.s.categories[0];
    const hit=this.profile.interests.toLowerCase().match(/[\p{L}\d-]+/gu)?.find(w=>(text+cat.name).includes(w)||[...w].some((_,i)=>i>0&&(text+cat.name).includes(w.slice(i-1,i+1))));
    return {category:cat.key,like_score:Math.min(100,48+(mood?20:0)+(hit?28:0)+(this.profile.name&&text.includes(this.profile.name.toLowerCase())?12:0)),
      like_reason:hit?'很合我的口味：'+hit.slice(0,24):mood?'很适合表达'+cat.name:'暂时没找到心动的点'};
  }
  insert(f:Entry,source:string,auto=false){
    const s=this.s,r=this.rate(f),id=hash(f.bytes);
    const reason=auto&&r.like_score<s.settings.like_threshold?'没达到喜好门槛':s.items.some(i=>i.id===id)?'已有相同图片':s.items.length>=500?'相册已满':'';
    if(!reason){
      format(f.bytes);mkdirSync(this.dir,{recursive:true});
      writeFileSync(join(this.dir,id),f.bytes);
      s.items.push({...r,id,source,source_ref:clean(f.ref),caption:f.caption,tags:f.tags,favorite:false});
    }
    s.collect_log.unshift({...r,source,caption:f.caption,accepted:!reason,reason:reason||r.like_reason,at:Date.now()/1000});
    s.collect_log.splice(30);
    return !reason;
  }
  item(id:string){
    const i=this.s.items.find(x=>x.id===id);
    if(!i||!/^[a-f0-9]{64}$/.test(id))throw Error('找不到表情');
    return i;
  }
  image(id:string){
    const b=readFileSync(join(this.dir,this.item(id).id));
    return 'data:image/'+format(b)+';base64,'+b.toString('base64');
  }
  pick(text:string,category='',query=''){
    const key=this.s.categories.find(c=>c.name===category)?.key||category||this.match(text)?.key;
    const list=this.s.items.filter(i=>(!key?(!text||[i.caption,...i.tags].some(w=>w&&text.includes(w))):i.category===key)&&(!query||[i.caption,...i.tags].join(' ').includes(query)));
    const score=(i:Item)=>i.like_score+(i.favorite?24:0)+Math.random()*6;
    return list.map(item=>({item,rank:score(item)})).sort((a,b)=>b.rank-a.rank)[0]?.item;
  }

  dispatch(mode:unknown,now=Date.now(),random=Math.random){
    const {send_mode,free_cooldown,send_prob}=this.s.settings;
    if(send_mode==='off')return '关闭';
    const prob=send_mode==='prob'||(send_mode==='both'&&mode==='prob');
    if(prob)return random()*100<send_prob?'prob':'prob_miss';
    if(this.s.last_free&&now-this.s.last_free<free_cooldown*1000)return '自由发冷却中';
    return 'free';
  }

  action(a:any,owners:string[]=[]){
    const s=this.s;
    switch(a.action){
      case 'upload':
      case 'import_zip':{
        const zip=a.action==='import_zip';
        const entries:Entry[]=zip?unzip(decode(a.data,10)):(a.files??[a]).map((f:any)=>({
          bytes:decode(f.data),category:clean(f.category||a.category),caption:clean(f.caption||f.filename),tags:tags(f.tags),ref:clean(f.filename)
        }));
        if(entries.length>200)throw Error('批量过大');
        entries.forEach(f=>format(f.bytes));
        const batch=(album:Album)=>{
          const imported=entries.filter(f=>album.insert(f,zip?'zip_import':'owner_import')).length;
          album.save();return imported;
        };
        const imported=batch(this);
        if(a.broadcast_all===true){
          const parent=join(this.dir,'..');
          for(const id of new Set([...owners,...readdirSync(parent)]))
            if(/^[a-f0-9]{64}$/.test(id)&&join(parent,id)!==this.dir)batch(new Album(join(parent,'..'),id,s.bili_daily.day));
        }
        return {imported};
      }
      case 'update_settings':
        for(const [k,v] of Object.entries(a.settings??{})){
          if(k==='send_mode'&&typeof v==='string'&&['off','free','prob','both'].includes(v))s.settings[k]=v;
          else if((k==='free_cooldown'||k==='send_prob')&&typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&(k!=='send_prob'||v<=100))s.settings[k]=v;
          else if((k==='like_threshold'||k==='bili_daily_limit')&&typeof v==='number'&&Number.isInteger(v)&&v>=0&&v<=(k==='like_threshold'?100:10))s.settings[k]=v;
          else if((k==='virtual_qq_enabled'||k==='bili_auto_collect')&&typeof v==='boolean')s.settings[k]=v;
          else throw Error('设置无效');
        }
        break;
      case 'add_category':{
        const name=clean(a.name).slice(0,24);
        if(!name||s.categories.some(c=>c.name===name))throw Error('分类为空或已存在');
        s.categories.push({name,key:randomUUID(),desc:clean(a.desc),custom:true});break;
      }
      case 'delete_category':
        if(s.categories.length<=1)throw Error('请保留至少一个分类');
        s.categories=s.categories.filter(c=>c.key!==a.key);
        for(const i of s.items)if(i.category===a.key)i.category=s.categories[0].key;
        break;
      case 'update_item':{
        const i=this.item(a.id);
        if(s.categories.some(c=>c.key===a.category))i.category=a.category;
        if(a.caption!==undefined)i.caption=clean(a.caption);
        if(a.tags!==undefined)i.tags=tags(a.tags);
        if(typeof a.favorite==='boolean')i.favorite=a.favorite;
        break;
      }
      case 'delete_item':{
        const i=this.item(a.id);
        s.items.splice(s.items.indexOf(i),1);this.save();rmSync(join(this.dir,i.id),{force:true});return {ok:true};
      }
      default:throw Error('未知表情操作');
    }
    this.save();return {ok:true};
  }
  receive(token:string,data:any){
    if(!this.s.settings.virtual_qq_enabled||this.s.seen.includes(token))return;
    const bytes=decode(data.image);format(bytes);
    this.insert({bytes,category:clean(data.category),caption:clean(data.caption),tags:tags(data.tags),ref:'室友分享'},'virtual_qq',true);
    this.s.seen.unshift(token);this.s.seen.splice(100);this.save();
  }
  allowed(){
    return this.s.settings.bili_auto_collect&&this.s.bili_daily.count<this.s.settings.bili_daily_limit;
  }
  async collect(list:Candidate[],get=fetch){
    const day=this.s.bili_daily.day;
    for(const f of list.slice(0,12)){
      if(existsSync(this.file))this.s=JSON.parse(readFileSync(this.file,'utf8'));
      if(this.s.bili_daily.day>day)break;
      if(this.s.bili_daily.day!==day)this.s.bili_daily={day,count:0};
      if(!this.allowed())break;
      try{
        const u=new URL(f.url);
        if(!['bili_comment','bili_emote'].includes(f.source)||u.protocol!=='https:'||u.port||u.username||u.password||!/^([a-z0-9-]+\.)+hdslb\.com$/.test(u.hostname))continue;
        const entry={ref:u.hostname,caption:clean(f.caption),category:'',tags:[],bytes:Buffer.alloc(0) as Buffer};
        if(this.rate(entry).like_score>=this.s.settings.like_threshold){
          const res=await get(u,{redirect:'error',signal:AbortSignal.timeout(4500)});
          if(!res.ok||!res.body)continue;
          const chunks:Uint8Array[]=[];let n=0;
          for await(const chunk of res.body){
            if((n+=chunk.length)>4*MB)throw Error('图片太大');
            chunks.push(chunk);
          }
          entry.bytes=Buffer.concat(chunks);format(entry.bytes);
          // Refresh after network I/O so a concurrent import or switch-off wins.
          if(existsSync(this.file))this.s=JSON.parse(readFileSync(this.file,'utf8'));
          if(this.s.bili_daily.day>day)break;
          if(this.s.bili_daily.day!==day)this.s.bili_daily={day,count:0};
          if(!this.allowed())break;
        }
        if(this.insert(entry,f.source,true))this.s.bili_daily.count++;
        this.save();
      }catch{/* Optional assets must never interrupt playback. */}
    }
  }
}
export type Candidate={url:string,caption:string,source:'bili_comment'|'bili_emote'};
