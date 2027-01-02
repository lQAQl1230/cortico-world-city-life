import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {VoiceHub} from '../src/voice_hub.ts';
import {RealGame} from '../src/real_game.ts';

process.env.CITYLIFE_DISABLE_REAL_INPUT='1';
process.env.CITYLIFE_DISABLE_LOCAL_AUDIO='1';
const owner='a'.repeat(64);
function setup(t){
  const dir=mkdtempSync(join(tmpdir(),'city510-'));
  const prompts=[],think=async text=>{prompts.push(text);return '听见了'};
  const hub=new VoiceHub(dir,owner,think,()=>game);
  const game=new RealGame(dir,owner,think,()=>{},()=>{},()=>false,hub);
  t.after(()=>{game.stop();hub.stop();rmSync(dir,{recursive:true,force:true})});
  return {game,hub,dir,prompts};
}
test('5.10.0 manifest parity and DOM-only panels',()=>{
  const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8');
  const pkg=JSON.parse(read('package.json')),desc=JSON.parse(read('describe.json'));
  assert.equal(pkg.version,'5.11.0');
  assert.equal(desc.version,pkg.version);
  assert.equal(desc.description,pkg.description);
  for(const panel of ['voice','real_game'])assert.doesNotMatch(read('src/webui/'+panel+'_panel.ts'),/innerHTML|\b(alert|confirm|prompt)\s*\(/);
});
test('Voice Hub backends, mute, role persistence and isolation',async t=>{
  const {hub,dir}=setup(t);
  for(const backend of ['remote','edge','off','local_8097']){
    const s=await hub.action({action:'configure',backend,master:'all_on'});
    assert.equal(s.backend,backend);
    assert.equal((await hub.probe()).available,false);
    await hub.speakForScene('gpt','测试','phone');
  }
  assert.deepEqual(hub.state().log.map(row=>row.status),Array(4).fill('静音'));
  await hub.action({action:'set_role',role:'mang',speed:1.5});
  const open=id=>new VoiceHub(dir,id,async()=>null,()=>null).state();
  assert.equal(open(owner).roles.mang.speed,1.5);
  assert.equal(open('b'.repeat(64)).log.length,0);
  await assert.rejects(hub.action({action:'configure',backend:'invalid'}));
});
test('PTT confirmation, direct phone talk and game delivery',async t=>{
  const {hub,game,prompts}=setup(t);
  for(const backend of ['local_paraformer','openai_stt','browser_speech']){
    const s=await hub.voiceStt({action:'configure',backend,ptt_enabled:true,ptt_key:'F9',beep_enabled:false});
    assert.equal(s.stt.backend,backend);
    assert.equal(s.stt.ptt_key,'F9');
  }
  assert.equal((await hub.action({action:'record_start'})).recording,true);
  const draft=await hub.action({action:'record_stop',text:'在吗'});
  assert.equal(draft.draft,'在吗');
  assert.equal(prompts.length,0);
  const s=await hub.action({action:'submit_transcript',text:draft.draft,target:draft.target,confirmed:true});
  assert.equal(s.talk.at(-1).text,'听见了');
  await hub.voiceStt({action:'configure',send_mode_phone:'direct'});
  assert.equal((await hub.action({action:'submit_transcript',text:'早'})).target,'phone');
  await hub.action({action:'submit_transcript',text:'轮到谁',target:'game'});
  assert.ok(game.state().log.includes('主人说 · 轮到谁'));
});
test('Buckshot speech mode and game selection',async t=>{
  const {game}=setup(t);
  assert.equal(game.state().speech_mode,'normal');
  assert.equal((await game.action({action:'configure',speech_mode:'chatty'})).speech_mode,'chatty');
  await assert.rejects(game.action({action:'configure',speech_mode:'unknown'}));
  await assert.rejects(game.action({action:'select_game',game:'unknown'}));
  assert.equal((await game.action({action:'select_game',game:'kingdom_two_crowns'})).active_game,'kingdom_two_crowns');
  assert.equal((await game.action({action:'select_game',game:'buckshot_roulette'})).speech_mode,'chatty');
});
test('Kingdom dry probe, seats, all seven directives, voice and stop',async t=>{
  const {game,hub}=setup(t);
  const call=(action,p={})=>game.action({action,...p});
  await call('select_game',{game:'kingdom_two_crowns'});
  assert.equal((await call('kingdom_probe')).kingdom.input_enabled,false);
  for(const seat of ['bottom_hjk','top_arrows','top_wasd'])
    assert.equal((await call('kingdom_config',{seat})).kingdom.pet_seat,seat);
  await assert.rejects(call('kingdom_config',{seat:'fake'}));
  assert.equal((await call('kingdom_start')).kingdom.simulation,true);
  await assert.rejects(call('select_game',{game:'buckshot_roulette'}));
  await assert.rejects(call('kingdom_config',{seat:'bottom_hjk'}));
  await assert.rejects(call('kingdom_command',{command:'unknown'}));
  for(const focus of ['buy_hammer','buy_bow','recruit','collect_coins','upgrade_wall','upgrade_camp','pay_merchant']){
    const {kingdom:k}=await call('kingdom_command',{command:'task_'+focus});
    assert.equal(k.focus,focus);
    assert.ok(k.goal&&k.ledger);
    assert.deepEqual(k.held_keys,[]);
  }
  assert.equal((await hub.action({action:'submit_transcript',text:'停下'})).target,'game');
  assert.ok(game.state().kingdom.chat.some(m=>m.source==='voice'&&m.text==='停下'));
  assert.equal((await call('kingdom_stop')).kingdom.running,false);
  await call('select_game',{game:'buckshot_roulette'});
});
