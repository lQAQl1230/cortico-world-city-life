import {DeviceStore,limit,type Echo} from './device_store.ts';

export const activities={focus:'专注学习',game:'玩游戏',create:'创作',music:'听歌',video:'看视频',rest:'休息'};
type Activity=keyof typeof activities;
type Session={category:Activity,start:number,manual:boolean,peeked:boolean};
function defaults(){
  return {enabled:false,auto_peek:false,emotion_link:true,detect:false,cooldown:1800,daily_limit:3,
    day:'',count:0,lastPeek:0,receipt:'',session:null as Session|null};
}

export class Presence {
  private db:DeviceStore<ReturnType<typeof defaults>>;
  private probing=false;
  private revision=0;
  constructor(root:string,owner:string,private echo:Echo){
    this.db=new DeviceStore(root,owner,'presence',defaults);
  }
  view(day:string){
    const s=this.db.read();
    const label=s.enabled&&s.session?activities[s.session.category]:'';
    return {...s,count:s.day===day?s.count:0,label,
      hint:label&&s.session?.peeked&&s.auto_peek?'投屏里看到主人正在'+label+'，可以安静陪伴。':''};
  }
  action(a:any,day:string,now=Date.now()){
    const s=this.db.read();
    let event:'focus_companion'|'game_companion'|undefined;
    const finish=()=>{
      const old=s.session;
      if(!old)return;
      s.session=null;
      const kind=old.category;
      s.receipt=activities[kind]+' · 陪伴了 '+Math.max(1,Math.round((now-old.start)/60000))+' 分钟';
      if(s.emotion_link&&(kind==='game'||kind==='focus'))event=kind==='game'?'game_companion':'focus_companion';
    };
    if(s.day!==day){s.day=day;s.count=0}
    switch(a.action){
      case 'settings':
        for(const [k,v] of Object.entries(a.settings)){
          if(k==='daily_limit'||k==='cooldown')s[k]=limit(v);
          else if((k==='enabled'||k==='auto_peek'||k==='emotion_link'||k==='detect')&&typeof v==='boolean')s[k]=v;
          else throw Error('无效投屏设置');
        }
        if(!s.enabled||(!s.detect&&!s.session?.manual))finish();
        if(!s.auto_peek&&s.session)s.session.peeked=false;
        break;
      case 'start':case 'detected':{
        const manual=a.action==='start';
        if(!s.enabled||(!manual&&(!s.detect||s.session?.manual)))throw Error('请先确认投屏权限');
        if(!manual&&!a.category){finish();break}
        if(!Object.hasOwn(activities,a.category))throw Error('未知状态');
        if(s.session?.category!==a.category){
          finish();
          s.session={category:a.category,start:now,manual,peeked:false};
        }else if(manual)s.session.manual=true;
        break;
      }
      case 'stop':finish();break;
      case 'peek':
        if(!s.enabled||!s.session||!s.auto_peek||s.session.peeked||
           (s.lastPeek&&now-s.lastPeek<s.cooldown*1000)||(s.daily_limit&&s.count>=s.daily_limit))return this.view(day);
        s.count++;s.lastPeek=now;s.session.peeked=true;
        break;
      default:throw Error('未知投屏操作');
    }
    this.db.save(s);this.revision++;
    if(event)this.echo(event);
    return this.view(day);
  }
  async tick(day:string,probe:()=>Promise<string>,active:()=>boolean){
    const s=this.view(day);
    if(!s.enabled||this.probing)return;
    if(s.detect&&!s.session?.manual){
      this.probing=true;
      const revision=this.revision;
      try{
        const category=await probe().catch(()=>'');
        if(!active()||revision!==this.revision)return;
        if(category!==(s.session?.category||''))this.action({action:'detected',category},day);
      }finally{this.probing=false}
    }
    if(active())this.action({action:'peek'},day);
  }
}
