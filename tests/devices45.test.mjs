import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Pocket} from '../src/pocket.ts';
import {Screening} from '../src/screening.ts';
import {take,blocked,videoMinutes} from '../src/phone.ts';
function dir(t){
 const d=mkdtempSync(join(tmpdir(),'city45-'));t.after(()=>rmSync(d,{force:true,recursive:true}));return d;
}
test('4.5 separate video and reading limits, no resets',()=>{
 const p={used:[],enabled:true,online:true,videoLimits:{seconds:300,daily:1}},day='2026-12-23';
 assert.equal(videoMinutes(p),7);
 take(p,day,'a',true);assert.ok(blocked(p,day,'b',false,true));
 take(p,day,'b');take(p,day,'c');assert.ok(blocked(p,day,'d',false));
 delete p.videoLimits;assert.ok(blocked(p,day,'e',false,true));
});
test('4.5 three-way opt-in, idempotent day and private audience',t=>{
 const root=dir(t),now=Date.now();
 const [a,b,c,d]=[1,2,3,4].map(i=>new Pocket(root,'default','inst-'+String(i).padStart(12,'0')));
 for(const box of [a,b,c])box.presence('pet',true,now,true);
 d.presence('out',true,now,false);
 for(let i=0;i<3;i++)a.chat('2026-12-23',now,false,true);
 assert.equal(a.view(true,now).messages.length,2);
 assert.equal(b.view(true,now).messages.filter(m=>m.to==='group').length,1);
 assert.equal(d.view(true,now).messages.filter(m=>m.to==='group').length,0);
 const msg=b.view(true,now).messages.find(m=>m.to==='group');
 b.read(msg.id,true);assert.ok(b.view(true,now).messages.find(m=>m.id===msg.id).read);
 assert.equal([b,c,d].flatMap(x=>x.view(false,now).messages).length,1);
});
test('4.5 group playback cannot exceed shortest consent',t=>{
 const root=dir(t);
 const host=new Screening(root,'default','a','free','inst-000000000001','host',{device:'客厅电视',key:'BV1ouUWzPED9'},300);
 const code=host.view().code;
 const guests=[120,45,180].map((n,i)=>new Screening(root,'default','p'+i,'free','inst-00000000000'+(i+2),'guest',{code},n));
 host.start();assert.equal(host.limitSeconds,45);
 assert.ok(host.tick(50));assert.equal(host.view().seconds,45);
 for(const peer of guests){assert.ok(peer.tick());assert.equal(peer.limitSeconds,45);}
});
