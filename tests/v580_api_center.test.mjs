import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import https from 'node:https';
import dns from 'node:dns/promises';
import {syncBuiltinESMExports} from 'node:module';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
import {CITY_LIFE_TOOL_DECLS,bindCityLifeTools} from '../src/tools.ts';
import {CityLifeWorld} from '../src/world.ts';
import {probeLink} from '../src/api_probe.ts';

function setup(t,legacy={}){
  const dataDir=mkdtempSync(join(tmpdir(),'city-580-'));
  t.after(()=>rmSync(dataDir,{recursive:true,force:true}));
  const cfg={...CITY_LIFE_DEFAULTS,enableSharedCity:false,...legacy};
  const open=()=>new CityLifeWorld({cfg,dataDir,timezone:'Asia/Shanghai',persist:p=>Object.assign(cfg,p)});
  const world=open(),ui=world.webUi('zh');
  const rpc=(m,p)=>ui.invoke('console',m,[p]);
  const api=(action='state',p={})=>rpc('apiCenter',{action,...p});
  return {cfg,open,world,rpc,api,save:patch=>api('save',{patch})};
}
async function server(t){
  const calls=[];
  let status=200;
  const listener=createServer((req,res)=>{
    calls.push([req.method,req.url,req.headers.authorization]);
    if(!status)return;
    res.writeHead(status,{Location:'/never-follow'});res.end('private-body');
  });
  await new Promise((resolve,reject)=>listener.on('error',reject).listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+listener.address().port;
  const close=()=>{listener.closeAllConnections();listener.close()};
  t.after(()=>{if(listener.listening)close()});
  return {calls,base,close,set:n=>{status=n}};
}

test('5.8D · 默认五项、按能力挂载、全量兼容及重启恢复',async t=>{
  const {world,open,api,save,cfg}=setup(t);
  assert.equal(cfg.enabled,false);
  assert.equal(cfg.toolMountMode,'slim');
  const names=()=>world.tools().map(t=>t.name);
  assert.deepEqual(names(),['citylife_status','citylife_plan','citylife_adjust','citylife_memory','citylife_photo']);
  assert.deepEqual((await api()).tools,names());
  await save({enableTavern:true,enableTrpg:true,enableTravel:true});
  assert.equal(names().length,10);
  assert.ok(names().includes('city_life_tavern_invite')&&names().includes('city_life_trpg_author'));
  assert.deepEqual(open().tools().map(t=>t.name),names());
  await save({toolMountMode:'all'});
  assert.deepEqual(names(),CITY_LIFE_TOOL_DECLS.map(t=>t.name));
  assert.equal(bindCityLifeTools(world.engine).length,15);
  assert.equal((await api('reset_overrides')).tools.length,5);
});

test('5.8D · 表情需要库存和自由发权限',async t=>{
  const {rpc,api}=setup(t);
  const has=async()=>(await api()).tools.includes('city_life_send_sticker');
  assert.equal(await has(),false);
  await rpc('stickers',{action:'upload',data:'R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',category:'happy'});
  for(const send_mode of ['free','prob','off','both']){
    await rpc('stickers',{action:'update_settings',settings:{send_mode}});
    assert.equal(await has(),['free','both'].includes(send_mode));
  }
});

test('5.8D · 五组灯、三档预设和运行时路由，重置继承旧设置',async t=>{
  const {world,api,save,cfg}=setup(t,{dailyImageQuota:0,cloudImageModel:'inherited'});
  const s=await api();
  assert.deepEqual(s.presets,['zero_config','single_key','expert']);
  assert.deepEqual(Object.keys(s.groups),['text','vision','image','video','map']);
  for(const g of Object.values(s.groups))assert.ok(['green','yellow','gray'].includes(g.status)&&g.summary);
  assert.equal(s.groups.image.status,'gray');
  assert.equal(s.video.default_provider,'ffmpeg_only');
  assert.equal(Object.keys(s.video.providers).length,5);
  const key=randomUUID();
  const single=await api('apply_preset',{preset:'single_key',patch:{
    singleBase:'https://one.example/v1',singleKey:key,singleTextModel:'chat',singleVisionModel:'eye',
    singleImageModel:'draw',enableComfy:true}});
  const center=world.engine.center;
  assert.equal(single.groups.text.status,'green');
  assert.equal(center.visionRoute().model,'eye');
  assert.equal(center.textRoute().url,'https://one.example/v1/chat/completions');
  assert.equal(center.runtime().cloudImageApiKey,key);
  assert.equal(center.runtime().cloudImageModel,'draw');
  assert.ok(!JSON.stringify(single).includes(key));
  await save({preset:'expert',cloudTextBase:'https://two.example/v1',cloudTextKey:key,cloudTextModel:'writer'});
  assert.equal(center.textRoute().model,'writer');
  await api('reset_overrides');
  assert.equal(center.textRoute(),undefined);
  assert.equal(center.runtime().cloudImageModel,'inherited');
  assert.equal(cfg.dailyImageQuota,0);
  assert.equal(cfg.enabled,false);
});

test('5.8D · 模型、地图、视频凭据只写，换域名或端口清除',async t=>{
  const {save,rpc,api}=setup(t);
  const key=randomUUID(),url='https://one.example/v1';
  const saved=await save({singleBase:url,singleKey:key,cloudTextBase:url,cloudTextKey:key,
    cloudVisionBase:url,cloudVisionKey:key,cloudImageApiBase:url,cloudImageApiKey:key,
    amapJsKey:key,amapJsSecurityCode:key,amapWebKey:key,baiduAk:key,
    video:{providers:{openai_compat:{api_base:url,api_key:key},custom_http:{submit_url:url+'?token='+key}}}});
  for(const x of [saved,await api(),await rpc('panelExtras'),await rpc('state')])assert.ok(!JSON.stringify(x).includes(key));
  assert.equal(saved.hasKey['video:openai_compat'],true);
  assert.equal((await save({singleKey:'',cloudImageApiKey:''})).hasKey.cloudImageApiKey,true);
  const other='https://two.example/v1';
  const after=await save({singleBase:other,singleKey:'',cloudTextBase:other,cloudVisionBase:other,
    cloudImageApiBase:'https://one.example:8443/v1',cloudImageApiKey:'',
    video:{providers:{openai_compat:{api_base:other,api_key:''}}}});
  for(const k of ['singleKey','cloudTextKey','cloudVisionKey','cloudImageApiKey','video:openai_compat'])
    assert.equal(after.hasKey[k],false);
  assert.equal((await save({amapWebKey:'__CLEAR__'})).hasKey.amapWebKey,false);
  await assert.rejects(save({enabled:true}));
  await assert.rejects(save({toolMountMode:'other'}));
});

test('5.8D · 宿主地址变化不携带中心密钥，旧设置页写入后同步',async t=>{
  const {cfg,save,world,rpc,api}=setup(t,{cloudImageApiBase:'https://one.example/v1'});
  await save({cloudImageApiKey:randomUUID()});
  cfg.cloudImageApiBase='https://two.example/v1';
  assert.equal(world.engine.center.runtime().cloudImageApiBase,'https://one.example/v1');
  await rpc('saveSettings',{cloudImageApiBase:'https://three.example/v1'});
  assert.equal((await api()).hasKey.cloudImageApiKey,false);
  assert.equal((await api()).config.cloudImageApiBase,'https://three.example/v1');
});

test('5.8D · 本机 200 / 401 / 404 / 405 / 禁重定向 / 端口关闭',async t=>{
  const {api}=setup(t),s=await server(t);
  const check=()=>api('test_target',{target:'comfyUrl',url:s.base});
  for(const [code,pattern] of [[200,/连通.*ms/],[401,/密钥/],[404,/路径/],[405,/不支持/],[302,/重定向/]]){
    s.set(code);
    const result=await check();
    assert.equal(result.ok,code===200);
    assert.equal(result.http_status,code);
    assert.ok(result.latency_ms>=0);
    assert.match(result.message,pattern);
    assert.doesNotMatch(JSON.stringify(result),/private-body/);
  }
  assert.equal(s.calls.length,5);
  for(const req of s.calls)assert.deepEqual(req,['GET','/system_stats',undefined]);
  s.close();
  assert.match((await check()).message,/端口未开/);
});

test('5.8D · 分组和全部检测不提交任务，复用同一 ComfyUI 检查',async t=>{
  const {api,save}=setup(t),s=await server(t);
  await save({comfyUrl:s.base,video:{providers:{jimeng:{api_base:''},veo:{api_base:''},
    custom_http:{allow_local_webhook:true,submit_url:s.base+'/submit?private=1'}}}});
  const image=await api('test_group',{group:'image'});
  assert.equal(image.checks.comfyUrl.ok,true);
  assert.equal(image.checks.cloudImageApiBase.status,'unconfigured');
  s.calls.length=0;
  const all=await api('test_group',{group:'all'});
  assert.deepEqual(all.checks.comfyUrl,all.checks['video:comfy_i2v']);
  assert.equal(s.calls.length,2);
  assert.ok(s.calls.some(([method,path])=>method==='HEAD'&&path==='/submit'));
  assert.ok(s.calls.every(([method])=>method!=='POST'));
  await assert.rejects(api('test_group',{group:'invalid'}));
  await assert.rejects(api('test_target',{target:'__proto__',url:s.base}));
});

test('5.8D · 超时覆盖 DNS 和未返回响应的服务',async t=>{
  const s=await server(t);s.set(0);
  const start=performance.now();
  const results=await Promise.all([probeLink(s.base,'comfy'),
    probeLink('https://example.org','models','',()=>new Promise(()=>{}))]);
  for(const d of results)assert.match(d.message,/超时/);
  assert.ok(performance.now()-start<3200);
});

test('5.8D · 本地仅环回，云端仅公网 HTTPS，混合 DNS 全拒绝',async t=>{
  const {api}=setup(t);
  for(const url of ['http://example.org','https://127.0.0.1','https://0x7f000001','https://10.2.1.1',
    'https://169.254.169.254','https://192.168.0.1','https://172.16.0.1','https://[::1]',
    'https://[::ffff:7f00:1]','https://[fe80::1]','https://[fd00::1]','https://localhost']){
    const d=await api('test_target',{target:'cloudImageApiBase',url});
    assert.match(d.message,/禁止内网探测/);
  }
  for(const url of ['http://192.168.1.1','https://example.org','http://user:password@localhost'])
    assert.equal((await api('test_target',{target:'comfyUrl',url})).ok,false);
  const d=await probeLink('https://example.org','models','',async()=>['93.184.216.34','10.0.0.1']);
  assert.match(d.message,/禁止内网探测/);
});

test('5.8D · 云端固定解析结果，仅原地址的模型清单携带凭据',async t=>{
  const {api,save}=setup(t);
  const key=randomUUID(),requests=[];
  const base='https://one.example/v1';
  await save({cloudImageApiBase:base,cloudImageApiKey:key,
    video:{providers:{openai_compat:{api_base:base,api_key:key}}}});
  const lookup=t.mock.method(dns,'lookup',async()=>[{address:'93.184.216.34',family:4}]);
  const request=t.mock.method(https,'request',(opts,done)=>{
    requests.push(opts);
    return {on(){},end(){done({statusCode:200,destroy(){}})}};
  });
  syncBuiltinESMExports();
  try{
    for(const url of [undefined,base+'/tenant','https://other.example/v1']){
      const result=await api('test_target',{target:'cloudImageApiBase',url});
      assert.equal(result.ok,true);
      assert.ok(!JSON.stringify(result).includes(key));
    }
    await api('test_target',{target:'video:openai_compat'});
    await api('test_target',{target:'video:openai_compat',url:base+'/tenant'});
    assert.equal(requests.length,5);
    for(const req of requests){
      assert.equal(req.hostname,'93.184.216.34');
      assert.equal(req.method,'GET');
      assert.equal(req.servername,req.headers.Host);
      assert.match(req.path,/\/models$/);
      assert.equal(req.rejectUnauthorized,true);
    }
    assert.equal(requests[0].path,'/v1/models');
    assert.equal(requests[0].headers.Authorization,'Bearer '+key);
    assert.equal(requests[1].headers.Authorization,undefined);
    assert.equal(requests[2].headers.Authorization,undefined);
    assert.equal(requests[3].headers.Authorization,'Bearer '+key);
    assert.equal(requests[4].headers.Authorization,undefined);
  }finally{lookup.mock.restore();request.mock.restore();syncBuiltinESMExports()}
});

test('5.8D · 旧 URL 移除用户信息、查询及片段',async t=>{
  const key=randomUUID();
  const {api,rpc}=setup(t,{cloudImageApiBase:'https://u:'+key+'@one.example/v1?key='+key+'#'+key,
    emotionEngineUrl:'http://127.0.0.1:7777/?auth='+key,cloudImageApiKey:key});
  for(const state of [await api(),await rpc('state')])assert.ok(!JSON.stringify(state).includes(key));
});

test('5.8D · 全 WebUI 无原生确认或提示框，重置走页内 dialog',()=>{
  const root=new URL('../src/webui/',import.meta.url);
  for(const name of readdirSync(root).filter(n=>/\.(ts|js|html)$/.test(n)).concat('../../dist/webui.js')){
    assert.doesNotMatch(readFileSync(new URL(name,root),'utf8'),/\b(?:confirm|alert)\s*\(/,name);
  }
  assert.match(readFileSync(new URL('api_center_panel.ts',root),'utf8'),/await askPage\(/);
  assert.match(readFileSync(new URL('device_ui.ts',root),'utf8'),/\.showModal\(/);
});
