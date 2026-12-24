import {canonical,type Trial} from './video.ts';
import {isTopic,type Topic} from './discovery.ts';

export type Entry={
 key:string;at:number;count:number;seconds:number;favorite:boolean;group:boolean;
 title?:string;topic?:Topic;rating?:number;memo?:string;thought?:string;score?:number;reviewId?:string;source?:string;
};
type Book={journal?:boolean;entries?:Entry[]};
const text=(v:unknown,n:number)=>typeof v==='string'?v.replace(/[\u0000-\u001f]/g,' ').trim().slice(0,n)||undefined:undefined;
export const rating=(v:unknown)=>typeof v==='number'&&Number.isInteger(v)&&v>=1&&v<=10?v:undefined;
function trim(rows:Entry[]){
 let stars=Math.min(50,rows.filter(v=>v.favorite).length);
 let others=100-stars;
 return rows.filter(v=>v.favorite ? stars-- > 0 : others-- > 0);
}
export function loadEntries(raw:unknown){
 const rows:Entry[]=[];
 if(!Array.isArray(raw))return rows;
 const seen=new Set<string>();
 for(const v of raw.slice(0,101)){
  try{
   if(!v||canonical(v.key)!==v.key||seen.has(v.key)||!Number.isSafeInteger(v.at)||v.at<0||
     v.at>8640000000000000||!Number.isFinite(v.seconds)||v.seconds<6||v.seconds>300)continue;
   seen.add(v.key);
   const thought=text(v.thought,160);
   rows.push({key:v.key,at:v.at,seconds:v.seconds,group:v.group===true,count:Number.isSafeInteger(v.count)&&v.count>0?v.count:1,
    title:text(v.title,120),favorite:v.favorite===true,rating:rating(v.rating),memo:text(v.memo,160),topic:isTopic(v.topic)?v.topic:undefined,
    thought,score:thought?rating(v.score):undefined,reviewId:thought?text(v.reviewId,48):undefined,source:thought?text(v.source,32):undefined});
  }catch{continue;}
 }
 return trim(rows);
}
export function record(book:Book,v:Trial,now=Date.now()){
 if(!book.journal||v.status!=='done'||!Number.isFinite(v.seconds)||v.seconds<6||v.seconds>300||v.key==='auto'||canonical(v.key)!==v.key)return;
 const rows=book.entries??[],old=rows.find(x=>x.key===v.key);
 const entry:Entry={...old,key:v.key,title:v.title||old?.title,topic:v.topic??old?.topic,group:v.mode==='group',
   count:(old?.count??0)+1,seconds:v.seconds,at:now,favorite:!!old?.favorite};
 delete entry.thought;delete entry.score;delete entry.source;delete entry.reviewId;
 if(v.thought&&v.evidence?.length){
    entry.thought=text(v.thought,160);entry.reviewId=v.reviewId;entry.score=rating(v.score);
    entry.source=[v.visual?'画面':'',v.spoken?'语音':''].filter(Boolean).join('、')||'字幕';
 }
 book.entries=trim([entry,...rows.filter(x=>x.key!==v.key)]);
}
export function forget(book:Book,v:Trial){
 const entry=book.entries?.find(x=>x.key===v.key&&x.reviewId&&x.reviewId===v.reviewId);
 if(entry){delete entry.thought;delete entry.score;delete entry.source;delete entry.reviewId;}
}
export function change(book:Book,action:string,value:any){
 if(action==='journal_on'||action==='journal_off'){book.journal=action==='journal_on';return;}
 if(action==='journal_clear'){book.entries=[];return;}
 const entry=book.entries?.find(x=>x.key===value?.key);
 if(!entry)throw Error('找不到手记');
 if(action==='journal_delete'){book.entries=book.entries!.filter(x=>x!==entry);return;}
 if(action==='journal_star'){
   if(!entry.favorite&&book.entries!.filter(x=>x.favorite).length>=50)throw Error('最多收藏 50 条');
   entry.favorite=!entry.favorite;return;
 }
 if(action==='journal_edit'&&typeof value.memo==='string'&&value.memo.length<=160&&
    (value.rating===null||rating(value.rating)!==undefined)){
    entry.rating=rating(value.rating);entry.memo=text(value.memo,160);return;
 }
 throw Error('手记操作无效');
}

