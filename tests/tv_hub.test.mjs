import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { CityLifeEngine, CityLifeWorld, CITY_LIFE_DEFAULTS } from '../src/index.ts';
import { STORE_CATALOG, WALLET_RESERVE } from '../src/digital_v5.ts';

const now=new Date('2026-12-26T14:00:00+08:00');
const day=n=>new Date(+now+n*86400000);
const ns={platform:'ns'}, game={game_id:'ns_hyrule_wild'};
const data=(kind,b)=>'data:image/'+kind+';base64,'+b.toString('base64');
const png=data('png',readFileSync(new URL('../assets/icon.png',import.meta.url)));
function setup(t) {
  const root=mkdtempSync(join(tmpdir(),'city-tv-'));
  t.after(()=>rmSync(root,{force:true,recursive:true}));
  const cfg={...CITY_LIFE_DEFAULTS,characterName:'小猫',sharedRoomId:'tv-test',enableSharedCity:true,enableAiAutonomy:true,enableDailyLife:true};
  const open=(name='a')=>new CityLifeEngine(join(root,name),()=>cfg,'Asia/Shanghai',{sharedHubDir:join(root,'hub')});
  const a=open(),b=open('b');
  const act=(action,p={},time=now)=>a.runTvAction(action,p,{now:time}).result;
  const auto=(n=0)=>act('run_autonomy',{},day(n));
  const view=()=>a.tvSnapshot(now);
  const fund=balance=>a.updateEconomy({amount:balance-view().wallet_balance});
  return {root,cfg,open,a,b,act,auto,view,fund};
}

test('TV · 三台原价主机和 24 款独占，价格不随促销周变化',t=>{
  const {view,a}=setup(t);
  const {consoles,games}=view();
  assert.deepEqual(consoles.map(c=>[c.name,c.price,c.hdmi]),[
    ['Switch（NS）',2199,'HDMI 1'],['PlayStation 5（PS）',3599,'HDMI 2'],['Xbox Series X（Xbox）',3899,'HDMI 3']]);
  for(const c of consoles)assert.equal(games.filter(g=>g.platform===c.platform).length,8);
  for(const k of ['game_id','title']){
    assert.equal(new Set(games.map(g=>g[k])).size,24);
    assert.ok(!games.some(g=>STORE_CATALOG.some(p=>p[k]===g[k])));
  }
  for(const x of [...consoles,...games]){
    assert.equal(x.on_sale,false);assert.equal(x.discount_pct,0);
    assert.equal(x.price,x.original_price);assert.equal(x.price,x.final_price);
  }
  assert.deepEqual(a.tvSnapshot(day(9)).games,games);
  consoles[0].price=0;
  assert.equal(view().consoles[0].price,2199);
});

test('TV · 主机门槛、平台、原价、账本和重启后防重复购买',t=>{
  const {a,act,view,fund,open,b}=setup(t);
  fund(30000);
  for(const c of view().consoles){
    const g=view().games.find(g=>g.platform===c.platform);
    for(const op of ['buy_game','play_game'])assert.throws(()=>act(op,g),/先购入/);
    assert.equal(act('buy_console',{...c,price:1}).paid_price,c.price);
    assert.throws(()=>act('buy_console',c),/重复/);
    assert.throws(()=>act('play_game',g),/先购买/);
    assert.throws(()=>act('buy_game',{...g,platform:'bogus'}));
    const before=view().wallet_balance;
    act('buy_game',g);
    assert.equal(view().wallet_balance,before-g.price);
    assert.throws(()=>act('buy_game',g),/重复/);
    assert.equal(act('play_game',g).session.mode,'solo');
  }
  assert.equal(a.getStateSnapshot().wallet.transactions.filter(x=>x.note.startsWith('客厅电视')).length,6);
  assert.equal(b.tvSnapshot().consoles.some(c=>c.owned),false);
  assert.deepEqual(open().tvSnapshot(now),view());
  for(const platform of ['__proto__','constructor','pc',''])assert.throws(()=>act('buy_console',{platform}));
});
test('TV · 保底金和市集储蓄先于电视支出',async t=>{
  const {a,act,view,fund}=setup(t);
  fund(2199+WALLET_RESERVE+99.99);
  const {result}=await a.runDigitalV5('add_wish',{name:'旅行箱',ref_price:100});
  await a.runDigitalV5('set_saving',{item_id:result.item_id});
  assert.equal(view().available_balance,2198.99);
  assert.throws(()=>act('buy_console',ns),/可用余额不足/);
  a.updateEconomy({amount:0.01});
  act('buy_console',ns);
  assert.equal(view().available_balance,0);
  assert.equal(view().wallet_balance,WALLET_RESERVE+100);
});
test('TV · 保存失败时同步回滚扣款、所有权和心愿',t=>{
  const {a,act,view,fund,open}=setup(t);
  fund(5000);act('toggle_wishlist',ns);
  const before=view();
  a.save=()=>{throw Error('disk');};
  assert.throws(()=>act('buy_console',ns),/disk/);
  assert.deepEqual(view(),before);assert.deepEqual(open().tvSnapshot(now),before);
});
test('TV · 心愿目标新增、撤销和达成，支持提前收藏游戏',t=>{
  const {a,act,view,fund}=setup(t);
  assert.ok(act('toggle_wishlist',ns).wishlisted);
  const goal=a.getStateSnapshot().dailyLife.wish_goals[0];
  assert.equal(goal.target_amount,2199);assert.equal(goal.status,'active');
  assert.equal(act('toggle_wishlist',ns).wishlisted,false);
  assert.equal(view().wish_goals[0].status,'cancelled');
  act('toggle_wishlist',game);
  assert.equal(view().games[0].wishlisted,true);
  fund(5000);act('buy_console',ns);act('buy_game',game);
  assert.equal(view().wishlist.length,0);assert.equal(view().wish_goals.at(-1).status,'completed');
  assert.throws(()=>act('toggle_wishlist',game));
});
test('TV · 默认关闭、居家与睡眠检查、跨日及电影优先，主机关机也可看',t=>{
  const {a,act,auto,cfg,b,open}=setup(t);
  assert.equal(auto().acted,false);
  act('save_settings',{settings:{tv_auto_movie:true,tv_auto_console:true,tv_theme:'warm'}});
  assert.equal(b.tvSnapshot().settings.tv_auto_movie,false);
  a.computerAction('power',false);
  cfg.enableAiAutonomy=false;assert.equal(auto().acted,false);cfg.enableAiAutonomy=true;
  assert.equal(act('run_autonomy',{},new Date('2026-12-26T02:00:00+08:00')).acted,false);
  const context=a.dailyLifeContext.bind(a);
  a.dailyLifeContext=(...args)=>({...context(...args),home:false});
  assert.equal(auto().acted,false);a.dailyLifeContext=context;
  a.videoPending=()=>true;assert.equal(auto().acted,false);a.videoPending=()=>false;
  assert.equal(auto().kind,'tv_movie');
  assert.equal(auto().sub_action,'auto_wish_console');
  assert.equal(auto().acted,false);
  assert.equal(open().runTvAction('run_autonomy',{},{now}).result.acted,false);
  assert.equal(auto(1).kind,'tv_movie');
});
test('TV · 后台空闲钩子每次只执行一项活动',async t=>{
  const {a,act,view}=setup(t);
  act('save_settings',{tv_auto_movie:true,tv_auto_console:true});
  for(const fn of ['ensureTodayPlan','syncAllowance','settleTodayBlocks','settleWeek','livingTick','unexpectedSchedule','syncSharedCity'])
    a[fn]=()=>({handled:true});
  await a.backgroundTick(now);
  assert.equal(view().watch_history.length,1);assert.equal(view().wishlist.length,0);
  await a.backgroundTick(now);
  assert.equal(view().wishlist.length,1);assert.equal(view().watch_history.length,1);
});
test('TV · 自主按性格选主机，严格保留额外 ¥300',t=>{
  const {act,auto,view,fund}=setup(t);
  act('save_settings',{tv_auto_console:true});
  assert.equal(auto().sub_action,'auto_wish_console');
  assert.equal(view().wishlist[0].platform,'ns');
  fund(2199+WALLET_RESERVE+299.99);
  assert.equal(auto(1).acted,false);
  fund(2199+WALLET_RESERVE+300);
  assert.equal(auto(1).sub_action,'auto_buy_console');
  assert.equal(view().available_balance,300);
  assert.equal(view().play_history[0].mode,'auto_buy');
  assert.equal(view().wishlist.length,0);
});
test('TV · 自主购买独占游戏保留 ¥150，随后会游玩和收藏',t=>{
  const {act,auto,view,fund}=setup(t);
  act('save_settings',{tv_auto_console:true});
  fund(2199+429+WALLET_RESERVE+149.99);
  act('buy_console',ns);act('toggle_wishlist',game);
  assert.notEqual(auto().sub_action,'auto_buy_game');
  assert.equal(view().games.some(g=>g.owned),false);
  fund(429+WALLET_RESERVE+150);
  assert.equal(auto(1).sub_action,'auto_buy_game');
  assert.equal(view().available_balance,150);
  const results=Array.from({length:10},(_,i)=>auto(i+2));
  assert.ok(results.some(r=>r.session?.mode==='solo'));
  assert.ok(view().play_history.some(r=>r.mode==='auto_wish'&&r.game_id));
});
test('TV · 内置片不可删除，私享历史与角色口吻',t=>{
  const {a,b,act,view}=setup(t);
  assert.equal(view().movies.length,6);
  assert.throws(()=>act('delete_movie',{movie_id:'orbit'}));
  a.state.living??={};a.state.living.characterTrait='安静';
  assert.match(act('watch_movie',{movie_id:'orbit'}).review,/让我缓一缓/);
  assert.match(view().watch_history[0].summary,/和主人/);
  assert.equal(b.tvSnapshot().watch_history.length,0);
  assert.equal(act('pet_watch_now').screening.movie_id,'rain');
  assert.throws(()=>act('watch_movie',{movie_id:'orbit',mode:'invalid'}));
});
test('TV · 同房间共享影片与共同手记，室友不获得主机',t=>{
  const {a,b,act,view,fund,cfg}=setup(t);
  b.syncSharedCity(now);
  const id=b.tvSnapshot(now).character_id;
  const {movie_id}=act('import_movie',{title:'归途',source_kind:'local_file',path:'ignored'}).movies[0];
  assert.equal(b.tvSnapshot(now).movies[0].path,undefined);
  assert.equal(b.tvSnapshot(now).movies[0].movie_id,movie_id);
  for(const ids of [[],[view().character_id],['missing'],[id,id]])
    assert.throws(()=>act('watch_movie',{movie_id,mode:'friends',companion_ids:ids}));
  const r=act('watch_movie',{movie_id,mode:'friends',companion_ids:[id]});
  assert.deepEqual(b.tvSnapshot(now).watch_history,[r.screening]);
  assert.notEqual(b.runTvAction('pet_watch_now',{},{now}).result.screening.movie_id,movie_id);
  fund(5000);act('buy_console',ns);act('buy_game',game);
  const play=act('play_game',{...game,mode:'coop',partner_id:id});
  assert.deepEqual(b.tvSnapshot(now).play_history,[play.session]);
  assert.equal(b.tvSnapshot().games[0].owned,false);
  cfg.enableSharedCity=false;assert.equal(view().movies.length,6);
  cfg.enableSharedCity=true;act('delete_movie',{movie_id});
  assert.equal(b.tvSnapshot(now).movies.length,6);assert.equal(a.tvSnapshot(now).watch_history.length,1);
});
test('TV · 非法来源、时长、凭据或混合坏包无部分写入',t=>{
  const {act,view}=setup(t);
  for(const source_url of ['javascript:alert(1)','file:///x','//example.org','data:text/plain,x','http://','http:///oops','https://a:bad',
    'https://bad host','https://x\\@y','https://u:p@x','https://@x','https://x:0','https://x:65536',' https://x','https://x\n','http://%61.com']){
    assert.throws(()=>act('import_movie_pack',{movies:[{title:'ok'},{title:'bad',source_url}]}));
  }
  for(const duration_min of [0,1.1,true,1441,'90'])assert.throws(()=>act('import_movie',{title:'x',duration_min}));
  assert.throws(()=>act('import_movie',{title:'x',source_kind:'local_file',source_url:'http://example.org'}));
  assert.equal(view().movies.length,6);
  for(const source_url of ['http://example.org/a','https://example.org/a?b=c'])
    assert.equal(act('import_movie',{title:'远航',source_url}).movies[0].source_kind,'url');
});
test('TV · 片包三种格式、单批 20 部、共享 60 部与 66 部轮换',t=>{
  const {act,view}=setup(t);
  const pack=Array.from({length:20},(_,i)=>({title:'电影'+i}));
  assert.throws(()=>act('import_movie_pack',{pack:[...pack,pack[0]]}));
  for(const value of [pack,{movies:pack},JSON.stringify(pack)])act('import_movie_pack',{pack:value});
  assert.throws(()=>act('import_movie',{title:'第 61 部'}));
  const ids=Array.from({length:66},()=>act('pet_watch_now').screening.movie_id);
  assert.equal(new Set(ids).size,66);
  assert.equal(act('pet_watch_now').screening.movie_id,ids[0]);
  assert.equal(view().watch_history.length,30);
});
test('TV · 设置白名单与失败回滚',t=>{
  const {act,view}=setup(t);
  for(const settings of [{tv_auto_movie:true,tv_auto_console:1},{tv_theme:'bad'},{unknown:true}])
    assert.throws(()=>act('save_settings',{settings}));
  assert.equal(view().settings.tv_auto_movie,false);
  assert.throws(()=>act('other'));
});
test('TV · 三端与不同角色壁纸互相隔离，重启保留、独立重置',t=>{
  const {a,b,open,cfg}=setup(t);
  const webp=Buffer.from('524946460c000000574542505650384c00000000','hex');
  const files={phone:png,pc:data('jpeg',Buffer.from('ffd8ffe0ffd9','hex')),tv:data('webp',webp)};
  for(const [device,url] of Object.entries(files))a.wallpaperAction('set',device,url);
  for(const [device,url] of Object.entries(files)){
    assert.equal(open().wallpaperAction('get',device).data_url,url);
    assert.equal(b.wallpaperAction('get',device).has_wallpaper,false);
  }
  cfg.characterName='室友';assert.equal(a.wallpaperAction('get','phone').has_wallpaper,false);
  cfg.characterName='小猫';a.wallpaperAction('reset','pc');
  assert.equal(a.wallpaperAction('get','pc').has_wallpaper,false);
  assert.equal(a.wallpaperAction('get','tv').data_url,files.tv);
  assert.equal(a.wallpaperAction('get','phone').data_url,png);
});
test('TV · 壁纸格式检查与 6 MiB 边界',t=>{
  const {a}=setup(t);
  const size=6*1024*1024;
  const bytes=Buffer.alloc(size+1);
  bytes.write('89504e470d0a1a0a','hex');
  a.wallpaperAction('set','tv',data('png',bytes.subarray(0,size)));
  for(const bad of [data('png',bytes),data('png',Buffer.from('bad')),png.replace('png','jpeg'),'data:image/svg+xml;base64,AA=='])
    assert.throws(()=>a.wallpaperAction('set','tv',bad));
  assert.throws(()=>a.wallpaperAction('reset','../pc'));
  assert.ok(a.wallpaperAction('get','tv').has_wallpaper);
});
test('TV · WebUI RPC 扁平与嵌套操作，忽略伪造的身份和价格',async t=>{
  const {root,cfg}=setup(t);
  cfg.enableSharedCity=false;
  const w=new CityLifeWorld({dataDir:join(root,'ui'),cfg,timezone:'Asia/Shanghai',persist(){}});
  const ui=w.webUi('zh'),rpc=(method,p)=>ui.invoke('console',method,[p]);
  const initial=await rpc('tvSnapshot');
  assert.equal(initial.games.length,24);
  await rpc('tvAction',{action:'toggle_wishlist',...ns});
  await rpc('updateEconomy',{amount:3000});
  const result=await rpc('tvAction',{action:'buy_console',payload:{...ns,cid:'other',price:0}});
  assert.equal(result.snapshot.character_id,initial.character_id);
  assert.equal(result.result.paid_price,2199);
  assert.equal(result.state.tv.wishlist.length,0);
  assert.equal((await rpc('wallpaperAction',{device:'pc',action:'set',data_url:png})).data_url,png);
});


test('TV · 两个同时到达的购买 RPC 只有一笔成功并扣款一次',async t=>{
  const {root,cfg}=setup(t);
  cfg.enableSharedCity=false;
  const ui=new CityLifeWorld({dataDir:join(root,'concurrent'),cfg,timezone:'Asia/Shanghai',persist(){}}).webUi('zh');
  await ui.invoke('console','updateEconomy',[{amount:9000}]);
  const before=await ui.invoke('console','tvSnapshot',[]);
  const calls=await Promise.allSettled([1,2].map(()=>ui.invoke('console','tvAction',[{action:'buy_console',platform:'ps'}])));
  assert.equal(calls.filter(r=>r.status==='fulfilled').length,1);
  assert.match(String(calls.find(r=>r.status==='rejected').reason),/重复/);
  assert.equal((await ui.invoke('console','tvSnapshot',[])).wallet_balance,before.wallet_balance-3599);
});

