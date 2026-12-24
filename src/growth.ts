import {isTopic,topics,type Topic} from './discovery.ts';
import type {Phone} from './phone.ts';
import type {LifeBlock} from './engine.ts';
export const themes={
 cat:['萌宠','画一张小猫速写','绘画'],moon:['月球','查一查最近的天文馆','旅行'],
 mars:['航天','整理想去的科技馆清单','旅行'],ocean:['海洋','把海边散步写进旅行愿望','旅行'],
 art:['绘画','试着搭配一套水彩色系的衣服','衣物'],music:['音乐','轻声哼一段喜欢的旋律','练习'],
 book:['文学','读几页古典小说','阅读'],python:['编程','写几行小程序','练习'],html:['网页','画一张个人主页草图','练习']
} as const;
export function infer(title:string){
 return (Object.keys(topics) as Topic[]).find(k=>topics[k].slice(1).some(w=>title.toLowerCase().includes(w.toLowerCase())));
}
export function interests(p:Phone,now:number){
 const scores=new Map<Topic,number>();
 if(p.learning&&p.journal)for(const v of p.entries??[]){
  const days=(now-v.at)/86400000;
  const k=v.topic??infer(v.title??'');
  if(!isTopic(k)||days<0||days>=60)continue;
  const gain=Math.min(2,Math.max(-2,(v.score === undefined ? 0 : (v.score-5.5)/2)+(v.favorite?1:0)+Math.min(3,Math.max(0,v.count-1))*.2));
  scores.set(k,(scores.get(k)??0)+gain*2**(-days/7));
 }
 return Array.from(scores,([key,value])=>({key,label:themes[key][0],value:Math.max(-2,Math.min(2,Math.round(value*100)/100))}))
  .filter(v=>Math.abs(v.value)>=.05).sort((a,b)=>b.value-a.value);
}
export function suggest(p:Phone,now:number,fallback:Topic){
 const ranks=interests(p,now);
 if(!ranks.length||((p.turn??0)+1)%4===0)return fallback;
 const last=(p.visits??[]).slice(-2).map(x=>x.topic);
 return ranks.find(x=>x.value>0&&!last.includes(x.key))?.key??
  (ranks.some(x=>x.key===fallback&&x.value<0)?(Object.keys(themes) as Topic[]).find(k=>!last.includes(k)&&!ranks.some(x=>x.key===k&&x.value<0))??fallback:fallback);
}
export function inspiration(p:Phone,now:number,target:string){
 if(!p.ideas||!p.enabled)return '';
 const top=interests(p,now).filter(t=>t.value>=.5).slice(0,3);
 if(!top.length)return '';
 const day=Math.floor(Date.parse(target+'T00:00:00Z')/86400000);
 if(!Number.isFinite(day)||day%3===0)return '';
 const [,act,category]=themes[top[day%top.length].key];
 return category+'灵感 · '+act;
}
export function inspire(blocks:LifeBlock[],home:string,idea:string){
 if(!idea)return;
 const slot=blocks.find(b=>b.poi_id===home&&b.status==='planned'&&b.block_kind==='leisure'&&
   !b.job_id&&!b.trip_id&&!b.meetup_id&&!b.travel_minutes&&!b.travel_cost&&!b.activity_cost&&
   !/睡|吃|饭|工作|上课|游戏|病|约会|训练|会议|灵感/.test(b.activity)&&/歇歇|休息|空闲|自由|发呆|手头的事|留些时间|翻几页/.test(b.activity));
 if(slot)slot.activity+='　'+idea+'。';
}
