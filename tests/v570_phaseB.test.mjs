import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {crc32} from 'node:zlib';
import {CityLifeEngine} from '../src/engine.ts';
import {CITY_LIFE_DEFAULTS} from '../src/config.ts';
import {VideoBackends,videoTarget} from '../src/video_backends.ts';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2nX1gAAAAASUVORK5CYII=','base64');
const clip=Buffer.from('000000146674797069736f6d0000000069736f6d','hex');
const manual={index:1,filename:'回填.mp4',data:clip.toString('base64')};
function setup(t){
  const root=mkdtempSync(join(tmpdir(),'city-phase-b-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const cfg={...CITY_LIFE_DEFAULTS,enableComfy:true,cloudImageApiBase:'https://example.org/v1',cloudImageApiKey:'test'};
  const engine=new CityLifeEngine(root,()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  const owner=engine.phoneStatus().owner,studio=engine.apps(owner).creator,events=[];
  engine.pushEmotionLifeEvent=async(...a)=>{events.push(a);return true};
  engine.imageFetchFn=async()=>Response.json({data:[{b64_json:png.toString('base64')}]});
  let current;
  const run=async(action,patch={})=>{
    const s=await engine.deviceAction('creatorStudio',{owner,action,backend:'cloud',
      project_id:current?.project_id,revision:current?.revision,...patch});
    if(!s.projects)return s;
    current=s.projects[0];
    return current;
  };
  return {engine,root,owner,events,run,studio};
}
function unzip(bytes){
  const end=bytes.length-22,files=new Map();
  assert.equal(bytes.readUInt32LE(end),0x06054b50);
  let pos=bytes.readUInt32LE(end+16);
  for(let i=0;i<bytes.readUInt16LE(end+10);i++){
    assert.equal(bytes.readUInt32LE(pos),0x02014b50);
    const n=bytes.readUInt16LE(pos+28),key=bytes.toString('utf8',pos+46,pos+46+n);
    const local=bytes.readUInt32LE(pos+42),start=local+30+n;
    assert.equal(bytes.readUInt32LE(local),0x04034b50);
    assert.equal(bytes.toString('utf8',local+30,start),key);
    const data=bytes.subarray(start,start+bytes.readUInt32LE(pos+24));
    assert.equal(crc32(data),bytes.readUInt32LE(pos+16));
    assert.ok(!files.has(key));files.set(key,data);pos+=46+n;
  }
  assert.equal(pos,end);
  return files;
}

test('创作工坊 · 自审门禁、出片、分块审片、ZIP 校验、发布标记和固定情绪回声',async t=>{
  const {run,events,studio}=setup(t);
  // CI can exercise the full state machine without codecs. Opt in to real FFmpeg separately.
  if(!process.env.CITY_TEST_FFMPEG)studio.encoder={available:()=>true,render:async dir=>{
    writeFileSync(join(dir,'cover.png'),png);writeFileSync(join(dir,'final.mp4'),Buffer.concat([clip,Buffer.alloc(524288)]));
  }};
  await assert.rejects(run('create_draft',{source_mode:'free',topic:''}),/自由主题/);
  const first=await run('create_draft',{topic:'私密选题',source_mode:'free'});
  assert.equal(first.shots.length,3);
  assert.equal(first.review.approved,false);
  for(const action of ['produce','reencode','redraw_shot','generate_shot_video'])await assert.rejects(run(action,{index:1}),/自审/);
  await assert.rejects(run('export'),/素材包/);
  await assert.rejects(run('update_draft',{patch:{review:{approved:true}}}),/字段/);
  await assert.rejects(run('self_review',{owner:'invalid'}),/伙伴/);
  assert.equal((await run('self_review')).review.approved,true);
  await assert.rejects(run('produce',{revision:first.revision}),/变更/);
  const ready=await run('produce');
  assert.equal(ready.status,'ready',ready.outputs.video_error);
  assert.equal(ready.outputs.has_video,true);
  const echoes=events.filter(e=>e[0]==='digital_creator');
  assert.equal(echoes.length,1);assert.doesNotMatch(JSON.stringify(echoes),/私密选题|\.png|\.mp4|push in/);
  const asset=await run('asset',{filename:'final.mp4'});
  assert.equal(Buffer.from(asset.data,'base64').toString('ascii',4,8),'ftyp');
  await assert.rejects(run('asset',{filename:'../state.json'}));
  const {path,files,size}=await run('export');
  await assert.rejects(run('download',{path:path+'.tmp'}));
  const parts=[];
  for(let offset=0;offset<size;){
    const chunk=Buffer.from((await run('download',{path,offset})).data,'base64');
    assert.ok(chunk.length>0&&chunk.length<=524288);parts.push(chunk);offset+=chunk.length;
  }
  const archive=Buffer.concat(parts);
  assert.deepEqual(archive,readFileSync(path));
  const entries=unzip(archive);
  assert.deepEqual([...entries.keys()],files);
  assert.match(entries.get('caption_bilibili_douyin.txt').toString(),/B站[\s\S]+抖音/);
  assert.match(entries.get('prompt_pack_flow_muse_jimeng.txt').toString(),/Flow \/ Muse \/ 即梦/);
  assert.match(entries.get('subtitles.srt').toString(),/00:00:15,000/);
  assert.ok(entries.has('cover.png')&&entries.has('final.mp4'));
  assert.equal((await run('mark_status',{status:'published'})).status,'published');
  await assert.rejects(run('redraw_shot',{index:1}),/撤回/);
  await assert.rejects(run('download',{path}),/重新导出/);
  assert.equal((await run('mark_status',{status:'ready'})).status,'ready');
});

test('创作工坊 · 降级只导出素材，合成失败与缺失 FFmpeg 均抑制 digital_creator',async t=>{
  const {run,events,studio}=setup(t);
  studio.encoder={available:()=>false,render:async()=>{throw Error('编码失败')}};
  await run('create_draft',{source_mode:'web_discovery',topic:'网页灵感'});
  await run('self_review');
  const partial=await run('produce');
  assert.equal(partial.status,'partial_ready');assert.match(partial.outputs.video_error,/未检测到/);
  studio.encoder.available=()=>true;
  const failed=await run('reencode');
  assert.equal(failed.status,'partial_ready');assert.match(failed.outputs.video_error,/合成失败/);
  const zip=unzip(readFileSync((await run('export')).path));
  assert.ok(zip.has('shot_1.png')&&!zip.has('final.mp4'));
  await assert.rejects(run('mark_status',{status:'published'}),/审片/);
  assert.ok(!events.some(e=>e[0]==='digital_creator'));
});

test('分镜和重画 · 自动片段失效，手动片段保留并须明确确认沿用',async t=>{
  const {run,studio}=setup(t);
  studio.encoder.available=()=>false;
  studio.video.resolve=async()=>['93.184.216.34'];
  studio.video.transport=async()=>({raw:clip});
  await run('settings',{settings:{enabled:true,daily_limit:0,default_provider:'custom_http',
    providers:{custom_http:{submit_url:'https://example.org/render'}}}});
  await run('create_draft',{source_mode:'city_life'});
  await run('self_review');
  const generate=()=>run('generate_shot_video',{index:1,provider:'custom_http'});
  const edit=()=>run('update_draft',{patch:{shots:[{index:1,video_prompt:'横移'}]}});
  assert.equal((await generate()).shots[0].clip_source,'generated');
  const changed=await edit();
  assert.equal(changed.shots[0].clip_file,'');assert.equal(changed.review.approved,false);
  await run('self_review');await generate();
  assert.equal((await run('redraw_shot',{index:1})).shots[0].clip_source,'');
  await run('attach_clip',manual);
  const stale=await run('update_draft',{patch:{shots:[{index:1,duration_sec:4}]}});
  assert.equal(stale.shots[0].manual_clip_stale,true);
  assert.equal(stale.shots[0].clip_file,'clip_1.mp4');
  await run('self_review');
  assert.equal((await run('attach_clip',manual)).shots[0].manual_clip_stale,false);
  const redraw=await run('redraw_shot',{index:1});
  assert.equal(redraw.shots[0].manual_clip_stale,true);
  assert.equal(redraw.shots[0].clip_source,'manual');
  await assert.rejects(run('produce'),/过时/);
  assert.equal((await run('produce',{keep_stale:true})).status,'partial_ready');
  assert.deepEqual(Buffer.from((await run('asset',{filename:'clip_1.mp4'})).data,'base64'),clip);
  await assert.rejects(run('attach_clip',{...manual,filename:'wrong.webm'}),/扩展名/);
});

test('视频接口 · URL 脱敏往返、同域空密钥保留、跨域清除、0 不限',async t=>{
  const {root,owner}=setup(t),requests=[];
  const v=new VideoBackends(root,owner,async req=>{requests.push(req);return {raw:clip}},async()=>['93.184.216.34']);
  const set=custom_http=>v.update({enabled:true,default_provider:'custom_http',daily_limit:0,providers:{custom_http}});
  const submit_url='https://example.org/make?k=private&private',poll_url_template='https://example.org/{id}?auth=private';
  const view=set({submit_url,poll_url_template,api_key:'test-secret'});
  assert.doesNotMatch(JSON.stringify(view),/private|test-secret/);
  assert.equal(view.providers.custom_http.submit_url,'https://example.org/make?k=***&***');
  set({...view.providers.custom_http,api_key:''});
  const generate=()=>v.generate('2026-12-29',{ratio:'9:16',prompt:'海边',duration_sec:5},()=>true);
  await generate();
  assert.equal(requests[0].headers.Authorization,'Bearer test-secret');
  assert.equal(requests[0].url.href,submit_url);
  assert.throws(()=>set({submit_url:'https://new.example.org/make?k=***'}),/重新填写/);
  assert.equal(set({submit_url:'https://new.example.org/make',api_key:''}).providers.custom_http.has_api_key,false);
  await generate();assert.equal(requests[1].headers.Authorization,undefined);
  assert.equal(v.state('2026-12-29').used,2);
  for(const name of ['openai_compat','jimeng','veo']){
    const update=api_base=>v.update({providers:{[name]:{api_base,api_key:api_base.includes('one.')?'test-secret':''}}});
    const saved=update('https://one.example.org/?token=private');
    assert.doesNotMatch(JSON.stringify(saved),/test-secret|private/);
    assert.equal(update('https://two.example.org/').providers[name].has_api_key,false);
  }
});

test('视频接口 · 内网、混合 DNS 与重定向均在连接前拒绝',async t=>{
  for(const url of ['https://127.1','https://[::1]','https://169.254.169.254','https://10.1.2.3','https://192.168.1.1','https://a.internal','http://example.org'])
    assert.throws(()=>videoTarget(url),url);
  assert.throws(()=>videoTarget('https://10.1.2.3',true));
  assert.equal(videoTarget('http://127.0.0.1:8188',true).port,'8188');
  const {root,owner}=setup(t);
  let count=0,ips=['93.184.216.34','10.0.0.1'];
  const v=new VideoBackends(root,owner,async()=>{
    count++;
    return count===1?{raw:Buffer.from('{"url":"https://cdn.example.org/movie"}')}:{raw:Buffer.alloc(0),location:'https://127.0.0.1/movie'};
  },async()=>ips);
  v.update({enabled:true,default_provider:'custom_http',providers:{custom_http:{submit_url:'https://example.org/job'}}});
  const run=()=>v.generate('today',{ratio:'16:9',prompt:'窗外',duration_sec:5},()=>true);
  await assert.rejects(run());assert.equal(count,0);assert.equal(v.state('today').used,0);
  ips=['93.184.216.34'];await assert.rejects(run());assert.equal(count,2);assert.equal(v.state('today').used,1);
});

const json=value=>({raw:Buffer.from(JSON.stringify(value))});
for(const provider of ['openai_compat','jimeng','veo','custom_http']){
  test('视频任务 · '+provider+' 提交、轮询、下载和跨域凭据隔离',async t=>{
    const {root,owner}=setup(t),requests=[];
    const url='https://cdn.example.org/video',api_base='https://video.example.org/v1';
    const responses={
      openai_compat:[{id:'job'},{status:'completed'}],
      jimeng:[{id:'job'},{content:{video_url:url}}],
      veo:[{name:'operations/job'},{done:true,response:{generatedVideos:[{video:{uri:url}}]}}],
      custom_http:[{task_id:'job'},{data:[{url}]}],
    }[provider];
    const v=new VideoBackends(root,owner,async req=>{
      requests.push(req);
      return responses.length?json(responses.shift()):{raw:clip};
    },async()=>['93.184.216.34']);
    const fields=provider==='custom_http'?{submit_url:api_base,poll_url_template:api_base+'/jobs/{task_id}'}:{api_base};
    v.update({enabled:true,default_provider:provider,daily_limit:1,providers:{[provider]:{...fields,api_key:'sample'}}});
    const run=()=>v.generate('today',{ratio:'9:16',prompt:'晨光',duration_sec:5,frame:png},()=>true);
    assert.deepEqual((await run()).bytes,clip);
    assert.equal(requests.length,3);
    const [submit,poll,download]=requests;
    assert.ok(submit.body.includes('晨光'));
    assert.match(poll.url.pathname,/\/job$/);
    if(provider==='veo')assert.equal(submit.headers['x-goog-api-key'],'sample');
    else assert.equal(submit.headers.Authorization,'Bearer sample');
    if(provider==='openai_compat'){
      assert.match(download.url.pathname,/\/job\/content$/);
      assert.ok(submit.body.includes(png));
    }else{
      assert.equal(download.url.href,url);assert.deepEqual(download.headers,{});
      assert.ok(submit.body.includes(png.toString('base64')));
    }
    await assert.rejects(run(),/额度/);assert.equal(requests.length,3);
  });
}

test('视频任务 · ComfyUI 本地首帧、工作流节点与输出回读',async t=>{
  const {root,owner}=setup(t),requests=[];
  const responses=[{devices:[{vram_free:9000*1024*1024}]},{name:'frame.png'},{prompt_id:'job'},
    {job:{outputs:{out:{videos:[{filename:'clip.mp4'}]}}}}];
  const v=new VideoBackends(root,owner,async req=>{
    requests.push(req);return responses.length?json(responses.shift()):{raw:clip};
  });
  v.upload('local.json',JSON.stringify({a:{class_type:'CLIPTextEncode',inputs:{text:''}},
    b:{class_type:'LoadImage',inputs:{image:''}},c:{class_type:'KSampler',inputs:{seed:-1}}}));
  v.update({enabled:true,default_provider:'comfy_i2v',providers:{comfy_i2v:{workflow_name:'local.json',
    positive_node_id:'a',image_node_id:'b',seed_node_id:'c'}}});
  const run=comfyUrl=>v.generate('today',{comfyUrl,ratio:'9:16',prompt:'晨光',duration_sec:5,frame:png},()=>true);
  await assert.rejects(run('https://example.org'),/本机/);
  assert.deepEqual((await run('http://localhost:8188')).bytes,clip);
  assert.deepEqual(requests.map(r=>r.url.pathname),['/system_stats','/upload/image','/prompt','/history/job','/view']);
  assert.ok(requests.every(r=>r.address==='127.0.0.1'));
  const graph=JSON.parse(requests[2].body).prompt;
  assert.equal(graph.a.inputs.text,'晨光');assert.equal(graph.b.inputs.image,'frame.png');assert.ok(graph.c.inputs.seed>=0);
  assert.equal(v.state('today').used,1);
});

test('5.7.0 · 三端预览、工坊入口与全界面无原生弹窗',()=>{
  const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
  const pkg=JSON.parse(read('package.json'));
  assert.equal(pkg.version,'5.10.0');assert.equal(JSON.parse(read('describe.json')).version,pkg.version);
  assert.equal(pkg.cortico.screenshots.length,3);
  for(const path of pkg.cortico.screenshots)assert.ok(readFileSync(new URL('../'+path,import.meta.url)).length);
  const ui=readdirSync(new URL('../src/webui/',import.meta.url)).filter(f=>f.endsWith('.ts')).map(f=>'src/webui/'+f);
  for(const file of [...ui,'dist/webui.js'])assert.doesNotMatch(read(file),/\b(?:confirm|alert)\s*\(/,file);
  const bundle=read('dist/webui.js');
  for(const key of ['creator-app','self_review','manual_clip_stale','partial_ready','mark_status','generate_shot_video','comfy_i2v','showModal'])assert.ok(bundle.includes(key),key);
});
