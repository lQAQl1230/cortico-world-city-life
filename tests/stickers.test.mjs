import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {deflateRawSync,crc32} from 'node:zlib';
import {Album} from '../src/stickers.ts';
import {appendReplies} from '../src/video.ts';
import {PocketService} from '../src/pocket.ts';
import {CityLifeEngine} from '../src/engine.ts';
import {bindCityLifeTools} from '../src/tools.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';

const owner='a'.repeat(64),other='b'.repeat(64),day='2026-12-27';
const gif=Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64');
const upload={action:'upload',data:gif.toString('base64'),category:'happy'};
function setup(t){
  const root=mkdtempSync(join(tmpdir(),'sticker-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return {root,a:new Album(root,owner,day)};
}
function zip(path){
  const name=Buffer.from(path),data=deflateRawSync(gif);
  const l=Buffer.alloc(30),c=Buffer.alloc(46),e=Buffer.alloc(22);
  l.writeUInt32LE(0x04034b50);l.writeUInt16LE(8,8);l.writeUInt32LE(crc32(gif),14);
  l.writeUInt32LE(data.length,18);l.writeUInt32LE(gif.length,22);l.writeUInt16LE(name.length,26);
  c.writeUInt32LE(0x02014b50);l.copy(c,6,4);
  e.writeUInt32LE(0x06054b50);e.writeUInt16LE(1,8);e.writeUInt16LE(1,10);
  e.writeUInt32LE(c.length+name.length,12);e.writeUInt32LE(l.length+name.length+data.length,16);
  return Buffer.concat([l,name,data,c,name,e]).toString('base64');
}
test('17 default moods, custom categories and last category guard',t=>{
  const {a}=setup(t);
  assert.equal(a.s.categories.map(c=>c.key).join('/'),'happy/sad/angry/shy/surprised/troll/cry/confused/embarrassed/love/disgust/fear/excitement/tired/sigh/thank/dumb');
  a.action({action:'add_category',name:'摸鱼',desc:'下班'});
  assert.equal(a.match('下班').name,'摸鱼');
  for(const {key} of a.s.categories.slice(1))a.action({action:'delete_category',key});
  assert.throws(()=>a.action({action:'delete_category',key:'happy'}));
});
test('magic, size, SHA dedup, owner isolation, broadcast and rolling log',t=>{
  const {root,a}=setup(t);
  for(const data of ['AAAA',Buffer.alloc(4194305).toString('base64')])assert.throws(()=>a.action({...upload,data}));
  assert.equal(a.action(upload).imported,1);
  assert.equal(new Album(root,other,day).state().total,0);
  assert.equal(a.action({...upload,broadcast_all:true},[other]).imported,0);
  assert.equal(new Album(root,other,day).state().total,1);
  a.action({action:'upload',files:Array(31).fill(upload)});
  assert.equal(a.s.collect_log.length,30);
  assert.equal(a.s.items.length,1);
});
test('ZIP deflate Chinese / English and traversal rejection',t=>{
  const {a}=setup(t);
  const load=path=>a.action({action:'import_zip',data:zip(path)});
  for(const name of ['../x.gif','C:/x.gif','memes\\..\\x.gif','/x.gif'])assert.throws(()=>load(name),/不安全/);
  for(const dir of ['memes/喜欢','categories/love','love']){
    load(dir+'/one.gif');assert.equal(a.s.items[0].category,'love');
    a.action({action:'delete_item',id:a.s.items[0].id});
  }
});
test('Bilibili replies, liking threshold, origin, toggle and daily quota',async t=>{
  const {a,root}=setup(t),list=[];
  const url='https://i.hdslb.com/';
  appendReplies(list,[{content:{message:'哈哈',pictures:[{img_src:url+'a'}],emote:{笑:{url:url+'b'}}}}]);
  assert.deepEqual(list.map(x=>x.source),['bili_comment','bili_emote']);
  let n=0;
  const get=async(u,opt)=>{assert.equal(opt.redirect,'error');return new Response(Buffer.concat([gif,Buffer.from([++n])]));};
  await a.collect([{...list[0],url:'https://i.hdslb.com.invalid/x'},{...list[0],caption:'xx'}],get);
  assert.equal(n,0);assert.equal(a.s.collect_log[0].accepted,false);
  await a.collect([...list,...list],get);assert.equal(n,3);
  const next=new Album(root,owner,'next');
  next.action({action:'update_settings',settings:{bili_auto_collect:false}});
  await next.collect(list,get);assert.equal(n,3);
  next.action({action:'update_settings',settings:{bili_auto_collect:true}});
  await next.collect(list,get);assert.equal(n,5);
});
test('virtual QQ manual private / group, automatic greeting and roommate collection',async t=>{
  const {root,a}=setup(t);a.action(upload);
  a.action({...upload,category:'confused',data:Buffer.concat([gif,Buffer.from([1])]).toString('base64')});
  const c={room:'town',hubRoot:join(root,'hub'),day,now:new Date(),socialEnabled:true,name:'A'};
  const users=[owner,other,'c'.repeat(64)].map(owner=>{
    const p={owner,mailRoom:c.room,enabled:true,mailGroup:true},svc=new PocketService();
    svc.album=p=>new Album(root,p.owner,day);svc.sync(p,c);
    return {svc,p};
  });
  try{
    const [x,y]=users;
    x.svc.sync(x.p,c,true);
    for(const to of ['inst-'+other.slice(0,12),'group'])x.svc.send(x.p,c,to,'哈哈',a.s.items[0].id);
    const messages=y.svc.view(y.p,c,false).messages;
    assert.ok(messages.length>=3);
    for(const m of messages)assert.match(await y.svc.image(y.p,c,m.attachment),/^data:image\/gif/);
    assert.equal(y.svc.album(y.p).s.items[0].source,'virtual_qq');
  }finally{users.forEach(x=>x.svc.close());}
});
test('bound LLM tool returns original sticker blob and stock-only hint',async t=>{
  const {root}=setup(t);
  const e=new CityLifeEngine(root,()=>({...CITY_LIFE_DEFAULTS}),'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  assert.equal(e.stickerHint(),'');e.stickers(upload);
  assert.match(e.stickerHint(),/开心×1/);
  const tool=bindCityLifeTools(e).find(x=>x.name==='city_life_send_sticker');
  const res=await tool.handler({category:'happy'});
  assert.equal(res.blobs[0].mime,'image/gif');assert.deepEqual(res.blobs[0].bytes,gif);
});

test('four magic signatures, item edits, 500 cap and roommate threshold',t=>{
  const {a}=setup(t);
  for(const hex of ['89504e470d0a1a0a','ffd8ff','524946460000000057454250','474946383761']){
    a.action({...upload,data:Buffer.from(hex,'hex').toString('base64')});
  }
  assert.equal(a.s.items.length,4);
  const id=a.s.items[0].id;
  a.action({action:'update_item',id,caption:'甜甜圈',favorite:true,tags:'咖啡，下午茶'});
  assert.equal(a.pick('','happy','咖啡').id,id);
  a.action({action:'update_settings',settings:{like_threshold:99}});
  a.receive('message',{category:'happy',image:upload.data});
  assert.equal(a.s.collect_log[0].accepted,false);
  while(a.s.items.length<500)a.s.items.push({...a.s.items[0],id:String(a.s.items.length)});
  assert.equal(a.action(upload).imported,0);
  assert.equal(a.s.collect_log[0].reason,'相册已满');
});
