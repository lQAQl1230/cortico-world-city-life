import assert from 'node:assert/strict';
import test from 'node:test';
import {MediaPipe,safeLabel} from '../src/media_pipe.ts';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('media: title sanitation',()=>assert.equal(safeLabel('a\u202e\n🌊x',2),'a🌊'));
const ctx={id:'a'.repeat(64),name:'A',day:'2026-12-28',now:'2026-12-28T15:00:00+08:00',enabled:true,online:true,slot:'day',busy:false,model:'host',mood:'calm',valence:50,calmness:55,persona:'喜欢海洋',interests:'海洋'};
function setup(t){
 const dir=mkdtempSync(join(tmpdir(),'city-test-'));
 const media=new MediaPipe(dir);t.after(()=>media.close());
 const calls=[];
 const call=(a,x=ctx)=>media.request(x,a,async (kind,d)=>{
   calls.push([kind,d]);return kind==='model'?{comment:'我最喜欢这只小鲸鱼，它让我想起海边的安静。',evidence:'鲸鱼慢慢跃出海面',feeling:'joy',remember:true}:true;
 });
 return {media,call,calls,dir};
}
async function book(call){
 const s=await call({op:'library',action:'import',name:'蓝鲸.txt',data:Buffer.from('我看见一只鲸鱼慢慢跃出海面。它的身后是一片寂静的海洋。').toString('base64')});
 const key=s.current.key;await call({op:'library',action:'follow',key,enabled:true});
 await call({op:'options',field:'novel_auto',value:true});
 return key;
}
test('media: book reviewed in idle window once, sanitized emotion receipt',async t=>{
 const {call,calls}=setup(t);
 const key=await book(call);
 await call({op:'review',action:'set',key:'local:'+key,enabled:true,echo:true,model:'host'});
 assert.equal((await call({op:'tick'})).acted,true);
 assert.equal((await call({op:'tick'})).acted,undefined);
 const data=await call({op:'state'});
 assert.equal(data.reviews.items[1].rows[0].receipt,'已接收');
 assert.deepEqual(calls.map(x=>x[0]),['model','echo']);
 assert(!JSON.stringify(calls[1]).includes('鲸鱼'));
 await call({op:'forget'});
 assert.equal((await call({op:'state'})).books.books[0].follow,false);
});
test('media: no grant, no model or memory',async t=>{
 const {call,calls}=setup(t);await book(call);
 assert.equal((await call({op:'tick'},{...ctx,slot:''})).acted,undefined);
 assert.equal((await call({op:'read'},{...ctx,online:false})).acted,true);
 assert.equal(calls.length,0);
});
test('media: manual shelf and follow state',async t=>{
 const {call}=setup(t);const url='https://fanqienovel.com/page/12345678';
 await call({op:'batch',items:[{title:'测试',url}]});
 await call({op:'track',url});
 assert.equal((await call({op:'check',url},{...ctx,online:false})).error,'offline');
 assert.equal((await call({op:'state'})).store.pick,url);
 assert.equal((await call({op:'wxShelf',key:'x'})).error,'invalid');
 await assert.rejects(call({op:'window',site:'fq',url:'https://example.org/'}));
});
test('media: four independent, opted-in listeners, no fifth',async t=>{
 const {dir}=setup(t);const song='c'.repeat(64);
 const peers=Array.from('abcde',id=>{
   const m=new MediaPipe(dir);t.after(()=>m.close());
   const call=(mode,data)=>m.request({...ctx,id:id.repeat(64),hub:dir,room:'demo',name:id},{op:'music',mode,...data},async()=>false);
   return call;
 });
 for(const [i,f] of peers.entries()){
   const {token}=await f('start',{source:'file',queue:[song],group:true});
   const out=await f('pulse',{token,song,position:0,playing:true});
   assert.equal(out.members.length,Math.min(i+1,4));
 }
});
test('media: diagnostic-only clients',async t=>{
 const {call}=setup(t);
 for(const source of ['netease','soda','qq','kugou','apple']){
   const res=await call({op:'music',mode:'probe',source});
   assert(!('title' in res));
 }
});
