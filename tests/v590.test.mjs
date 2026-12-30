import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {RealGame} from '../src/real_game.ts';
import {IdleCouse} from '../src/idle_couse.ts';
import {runPython} from '../src/local_sidecar.ts';
import {bindCityLifeTools} from '../src/tools.ts';
import {Pocket} from '../src/pocket.ts';
import {change,load} from '../src/phone.ts';

const owner='a'.repeat(64);
function temp(t){
  const root=mkdtempSync(join(tmpdir(),'city590-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
async function table(t,busy=()=>false){
  const prompts=[],memories=[];
  const game=new RealGame(temp(t),owner,async p=>{prompts.push(p);return '听到啦！'},
    (_,m)=>memories.push(m),()=>{},busy);
  t.after(()=>game.stop());
  const base=await game.apiBase();
  assert.match(base,/^http:\/\/127\.0\.0\.1:\d+\/api\/v2\/real-game\/$/);
  const read=async()=> (await (await fetch(base+'state')).json()).data;
  const {server_id}=await read();
  assert.ok(server_id);
  async function post(path,data){
    const response=await fetch(base+path,{method:'POST',headers:{'x-citylife-server-id':server_id},body:JSON.stringify(data)});
    assert.equal(response.status,200);
    return (await response.json()).data;
  }
  const event=(event,extra={})=>post('buckshot/event',{event,match_id:'first',...extra});
  return {game,base,read,post,event,prompts,memories};
}

test('5.9.0 real_game 动态回环、未开局聊天与玩家自射视角',async t=>{
  const {game,base,read,event,prompts}=await table(t);
  assert.notEqual((await table(t)).base,base);
  assert.equal((await fetch(base+'action',{method:'POST',body:'{}'})).status,403);
  assert.deepEqual((await read()).live,{});
  await event('round_start',{health_player:3,health_dealer:4,live_count:1,blank_count:2});
  assert.deepEqual((await read()).live,{health_player:3,health_dealer:4,live_count:1,blank_count:2});
  await event('player_shot',{target:'self',shell:'blank'});
  assert.match(prompts.at(-1),/主人向自己开枪（空弹）/);
  assert.equal((await read()).live.blank_count,1);
  assert.ok(game.state().log.includes('主人向自己开枪（空弹）'));
  await game.action({action:'clear_log'});
  const s=await game.action({action:'owner_chat',text:'在吗'});
  assert.equal(s.in_match,false);
  assert.deepEqual(s.live,{});
  assert.match(prompts.at(-1),/尚未开局.*在吗/);
  assert.doesNotMatch(prompts.at(-1),/blank_count/);
  assert.deepEqual(s.log,['主人说 · 在吗','龙娘GPT · 听到啦！']);
});

test('5.9.0 idle_autoplay 门禁、单局结算、ESC 取消自动关闭',async t=>{
  let busy=false,locked=true,seconds=600,spawns=0,running=false;
  const {game,event,post,read,memories}=await table(t,()=>busy);
  // Replace OS probes and process launch only. Exercise the real scheduler and HTTP bridge.
  game.kit=async op=>{
    if(op==='status')return {ready:true,running};
    assert.equal(op,'spawn');spawns++;running=true;return {pid:4321};
  };
  game.idle=async()=>({locked,seconds});
  const tick=()=>game.maybeTriggerIdleAutoplay();
  assert.equal(await tick(),false);
  await game.action({action:'configure',idle_autoplay:true});
  assert.equal(await tick(),false);
  locked=false;seconds=599;assert.equal(await tick(),false);
  seconds=600;busy=true;assert.equal(await tick(),false);
  busy=false;running=true;assert.equal(await tick(),false);
  running=false;assert.equal(await tick(),true);
  assert.equal((await read()).match_mode,'pet_vs_pet');
  assert.equal(await tick(),false);
  await event('round_start',{live_count:2});
  await event('result',{result:'loss'});
  await event('result',{result:'loss'});
  assert.equal(memories.length,1);
  assert.equal(game.state().wins.hajimi,1);
  const end=await read();
  assert.equal(end.auto_close_pending,true);
  assert.equal(end.auto_game_pid,4321);
  assert.deepEqual(end.live,{});
  const esc=await post('action',{action:'toggle_takeover',value:false});
  assert.equal(esc.auto_close_pending,false);
  assert.equal(esc.auto_game_pid,0);
  assert.equal(esc.takeover,false);
  running=false;
  await game.action({action:'detect'});
  assert.equal(await tick(),false);
  assert.equal(spawns,1);
});

test('5.9.0 real_game_buckshot.py 自定义 api_base 与隔离挂载',async t=>{
  const {base}=await table(t);
  const root=temp(t);
  const result=await runPython(['-c',String.raw`
import json, os, shutil, sys
from pathlib import Path
from kit import real_game_buckshot as k
base=sys.argv[1]
root=Path(sys.argv[2]).resolve()
os.environ['APPDATA']=str(root)
try: k.validate_base('https://example.org/')
except ValueError: pass
else: raise AssertionError('non-local bridge accepted')
assert b'KEY_ESCAPE' in k._BOOT and b'auto_close_pending' in k._BOOT
if k.DEFAULT_EXE.is_file():
    exe=root/'game.exe'
    assert all(p.resolve().is_relative_to(root) for p in k._paths(exe))
    shutil.copyfile(k.DEFAULT_EXE,exe)
    patch=k.install_mod(exe,api_base=base)
    assert k.mod_status(exe,base)['installed']
    files=k.parse_gdpc(Path(patch).read_bytes())
    assert len(files)==5
    dealer=files[k.TARGET]
    assert base.encode() in k._paths(exe)[1].read_bytes()
    k.uninstall_mod(exe,base)
    assert not any(p.exists() for p in k._paths(exe))
else:
    source='func DealerChoice():\n\tinv_playerside.append(x)\n\tfor i in range(itemManager.itemArray_dealer.size()):\n\t\tCoinFlip() # magnifying glass\n\tif (dealerWantsToUse != ""):\n\t\tdeath.Kill("dealer", false, true)\n\t\tawait(death.Kill("player", false, false))\n\t#EJECTING SHELLS\n\tif (outOfHealth):\n'
    dealer=k.patch_dealer_script(source,api_base=base).encode()
assert base.encode() in dealer and (base==k.DEFAULT_API or k.DEFAULT_API.encode() not in dealer)
print(json.dumps(dict(ok=True,exe=k.DEFAULT_EXE.is_file())))
`,base,root]);
  assert.equal(result.ok,true);
  t.diagnostic(result.exe?'EXE copy, five scripts':'synthetic dealer fixture');
});

test('5.9.0 idle_couse 配置、便签、收回和工具边界',async t=>{
  const root=temp(t),make=()=>new IdleCouse(root,owner,async()=>assert.fail('unexpected AI'),()=>true);
  const app=make();
  const config={pet_id:'feiyu',target:'paint',cursor_style:'ring',cursor_color:'#7dd3fc',cursor_size:56,idle_min:1,rotate:true,ai_mode:true};
  await app.action({action:'save_config',config});
  assert.deepEqual(make().state().config,config);
  await assert.rejects(app.action({action:'save_config',cursor_size:57}),/尺寸/);
  await assert.rejects(app.action({action:'start_sandbox'}),/真实游戏/);
  const dir=join(root,'idle_couse','sandbox');
  mkdirSync(dir,{recursive:true});
  writeFileSync(join(dir,'pet_sticky_notes.jsonl'),'{"summary":"第一张"}\nbroken\n{"summary":"第二张"}\n');
  assert.deepEqual(app.state().notes.map(n=>n.summary),['第二张','第一张']);
  assert.deepEqual((await app.action({action:'clear_notes'})).notes,[]);
  const child=new EventEmitter();
  let command='';
  child.stdin={end(data){command=data;child.emit('close',0)}};
  child.once('close',()=>{app.child=undefined});
  app.child=child;
  assert.equal(app.state().running,true);
  assert.equal((await app.action({action:'revoke'})).running,false);
  assert.equal(command,'revoke\n');
  const tools=bindCityLifeTools({});
  assert.equal(tools.length,15);
  assert.ok(tools.every(x=>!/couse|real_?game/i.test(x.name)));
});

test('5.9.0 pocket 私聊 1–30、持久化与跨日重置',t=>{
  const root=temp(t),p=load({},owner);
  assert.equal(p.mailDailyLimit,6);
  for(const bad of [0,31,2.5,'6'])assert.throws(()=>change(p,'mail_limit',bad));
  const sender=new Pocket(root,'default','inst-000000000001');
  const peer=new Pocket(root,'default','inst-000000000002');
  const now=Date.now();
  peer.presence('伙伴',true,now);
  for(const limit of [1,30]){
    change(p,'mail_limit',limit);
    const saved=load(p,owner);
    assert.equal(saved.mailDailyLimit,limit);
    for(let i=0;i<32;i++)sender.chat('day',now+limit*100+i,false,false,saved.mailDailyLimit);
    assert.equal(peer.view().messages.length,limit);
  }
  sender.chat('next',now+4000,false,false,1);
  assert.equal(peer.view().messages.length,31);
});
