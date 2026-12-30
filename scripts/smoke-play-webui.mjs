/** Optional local browser check after build. Run with --experimental-transform-types --import ./scripts/cortico-loader.mjs. */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32 } from 'node:zlib';
import { chromium } from '../vendor/playwright-core/index.mjs';
import { CITY_LIFE_DEFAULTS } from '../src/config.ts';
import { CityLifeWorld } from '../src/world.ts';

const browser = await chromium.launch({ channel:process.env.CHROME_CHANNEL || 'chrome', headless:true });
const dataDir = mkdtempSync(join(tmpdir(),'city-webui-'));
try {
  const cfg = { ...CITY_LIFE_DEFAULTS, characterName:'小猫', enableSharedCity:false, enableAiAutonomy:false };
  const ui = new CityLifeWorld({ cfg, dataDir, timezone:'Asia/Shanghai', persist() {} }).webUi('zh');
  const page = await browser.newPage({ viewport:{ width:1100, height:900 } });
  const errors = [];
  page.on('pageerror',error => { errors.push(error.message); console.error(error.message); });
  page.on('dialog',d => d.accept());
  page.setDefaultTimeout(4500);
  await page.exposeFunction('rpc',async (method,args = []) => {
    if(method==='stickers'&&args[0]?.action==='mail')return 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
    const result=await ui.invoke('console',method,args);
    if(method==='phoneStatus') {
      // Exercise the two bubble directions without creating a shared profile.
      const box=result.pocket, at=Date.now();
      box.names={guest:'小雨'};
      box.messages=[
        {id:'reply',attachment:'sample',sender:box.self,to:'guest',at,read:true,text:'好呀，一起去吧'},
        {id:'hello',sender:'guest',to:box.self,at:at-1000,read:true,text:'去海边吗？'},
      ];
    }
    return result;
  });
  await page.route('**/*',route => route.abort());
  await page.route('https://city.test/**',route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/') return route.fulfill({ contentType:'text/html',body:'<meta charset="utf-8"><main></main>' });
    if (!['/webui.js','/webui.css'].includes(path)) return route.abort();
    return route.fulfill({ contentType:path.endsWith('js') ? 'text/javascript' : 'text/css',
      body:readFileSync(new URL('../dist' + path,import.meta.url)) });
  });
  await page.goto('https://city.test/');
  await page.addStyleTag({ url:'/webui.css' });
  await page.evaluate(async () => {
    const { default:bundle } = await import('/webui.js');
    bundle.panels.console.mount({ root:document.querySelector('main'), signal:new AbortController().signal,
      invoke:window.rpc, interval() {}, own() {}, refresh() {}, ui:{ esc:String, toast:console.warn } });
  });
  const tab = key => page.locator('[data-tab=' + key + ']').click();
  const open = key => page.locator('#pc-tiles [data-open=' + key + ']').click();
  const tav = page.locator('.tavern-app'), tr = page.locator('.trpg-app');
  const click = async (app,name) => {
    await app.getByRole('button',{ name,exact:true }).click();
    await page.waitForFunction(() => !document.querySelector('[inert]'));
    assert.equal(await app.locator('.play-error').count(),0,await app.locator('.play-status').textContent());
  };
  const narrow = async app => {
    await page.setViewportSize({ width:350,height:790 });
    assert.deepEqual(await app.evaluate(node => [node,...node.querySelectorAll('.play-row,.play-card,.play-used')]
      .filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.className)),[]);
    await page.setViewportSize({ width:1100,height:900 });
  };
  await ui.invoke('console','updateEconomy',[{amount:10000}]);
  const clickButton=(root,name)=>root.getByRole('button',{name,exact:true}).click();
  const device=async (key,ratio)=>{
    const value=await page.locator('#'+key+'-display').evaluate(n=>n.offsetWidth/n.offsetHeight);
    assert.ok(Math.abs(value-ratio)<.01,key+' ratio '+value);
  };
  const wall=async (key,target)=>{
    const file=page.locator('#'+key+'-wallpaper-input');
    await file.setInputFiles({name:'paper.png',mimeType:'image/png',buffer:readFileSync(new URL('../assets/icon.png',import.meta.url))});
    await page.locator(target+'.custom-wall').waitFor();
    await page.locator('#'+key+'-wallpaper-reset').click();
    await page.locator(target+'.custom-wall').waitFor({state:'detached'});
  };
  await clickButton(page.locator('.cl-primary'),'设置');
  assert.ok(await page.locator('#cl-tab-settings').isVisible());
  await clickButton(page.locator('.cl-primary'),'数字世界');
  assert.equal(await page.locator('#ph-apps button').count(),10);
  await page.locator('#ph-apps [data-open=stickers]').click();
  const stickers=page.locator('#sticker-app');
  await stickers.locator('.sticker-expand-btn').click();
  assert.equal(await stickers.locator('.is-expanded button').count(),19);
  await stickers.locator('.sticker-expand-btn').click();
  await clickButton(stickers,'导入');
  await stickers.locator('input[type=file]').setInputFiles({name:'开心.gif',mimeType:'image/gif',buffer:Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==','base64')});
  await clickButton(stickers,'开始导入');
  await stickers.locator('.sticker-preview img[src]').click();
  await clickButton(stickers,'关闭');
  await stickers.locator('.sticker-heart').click();
  await stickers.locator('[title=取消收藏]').waitFor();
  await clickButton(stickers,'设置');
  await stickers.locator('.sticker-log').waitFor();
  await clickButton(stickers,'关闭');
  assert.deepEqual(errors,[]);
  console.log('Sticker UI passed');
  await page.locator('#ph-dock [data-open=settings]').click();
  await wall('phone','.ph-shell');
  await page.locator('#ph-dock [data-open=home]').click();
  await page.locator('#ph-apps [data-open=chat]').click();
  await page.locator('#qq-search').fill('海边');
  await page.locator('.qq-contact').click();
  await page.locator('.qq-sticker-bubble .qq-sticker-img[src]').waitFor();
  await page.locator('.qq-stream article.mine').waitFor();
  assert.equal(await page.locator('.qq-stream article').count(),2);
  await page.locator('#cl-inbox>button').click();
  await page.locator('#qq-settings').click();
  await page.locator('#qq-drawer').waitFor();
  await tab('computer');
  await device('pc',16/9);
  await wall('pc','#pc-display');
  await open('tv');
  const tv=page.locator('#tv-display');
  const tvTab=async key=>tv.locator('[data-tv='+key+']').click();
  const tvAction=async name=>{
    await clickButton(tv,name);
    await page.waitForFunction(()=>!document.querySelector('#tv-display').inert);
  };
  await tv.locator('.tv-poster').first().waitFor();
  await device('tv',21/9);
  assert.equal(await tv.locator('.tv-poster').count(),6);
  await tvAction('让伙伴自己选片');
  await tvTab('history');
  await tv.getByText(/轨道|第七次日出/).first().waitFor();
  await tvTab('settings');
  await wall('tv','#tv-display');
  await tvAction('落日');
  await tvTab('consoles');
  assert.equal(await tv.locator('.tv-grid article').count(),8);
  for(const key of ['ps','xbox','ns']) {
    await tv.locator('[data-platform='+key+']').click();
    assert.equal(await tv.locator('.tv-grid article').count(),8);
  }
  await clickButton(tv.locator('.tv-card').first(),'♡ 加入愿望单');
  await tv.locator('.tv-card').first().getByText('♥ 移出愿望单').waitFor();
  await tvTab('wishlist');
  await tvAction('购买 ¥2,199');
  await tvTab('consoles');
  await tvAction('购买 ¥429');
  await tvAction('单人游玩');
  assert.equal((await ui.invoke('console','tvSnapshot',[])).play_history[0].mode,'solo');
  await tvTab('import');
  // A short silent, in-memory video exercises actual decoding, with external requests blocked.
  // 3 solid teal frames, 64x64, VP9/WebM.
  const clip=Buffer.from(
    'GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwH/////////EU2bdKtNu4tTq4QVSalmU6yBoU27i1OrhBZU'+
    'rmtTrIHNTbuMU6uEElTDZ1OsggEa7AEAAAAAAABoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'+
    'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmpyrXsYMPQkBNgI1M'+
    'YXZmNjIuMTIuMTAyV0GNTGF2ZjYyLjEyLjEwMhZUrmvIrgEAAAAAAAA/14EBc8WI8VQlowgb/7KcgQAitZyDdW5kiIEAhoVWX1ZQ'+
    'OYOBASPjg4QF9eEA4JCwgUC6gUCagQJVsIRVuYEBElTDZ9xzc6BjwIBnyJpFo4dFTkNPREVSRIeNTGF2ZjYyLjEyLjEwMnNztmPA'+
    'i2PFiPFUJaMIG/+yZ8ilRaOHRU5DT0RFUkSHmExhdmM2Mi4yOC4xMDEgbGlidnB4LXZwOR9DtnXc54EAo62BAACAgkmDQgAD8AP2'+
    'ADgkHBhKAAAwYAAAfKn//8VRn//gZB///y5GWDJSiACjk4EAZACGAECSnABQAAADIAAAVHCjk4EAyACGAECSnABO4AADIAAAVHA=','base64');
  await tv.getByLabel('本地视频').setInputFiles({name:'local.webm',mimeType:'video/webm',buffer:clip});
  await tv.getByLabel('电影名称').fill('<img src=x> 本地测试');
  await tvAction('加入共享片库');
  assert.equal(await tv.locator('.tv-poster img').count(),0);
  await tvAction('本地播放');
  await tv.locator('video').evaluate(v=>v.play());
  await page.waitForFunction(()=>document.querySelector('#tv-display video')?.videoWidth>0);
  await tvAction('关闭播放器');
  await tvAction('移除');
  assert.equal(await tv.locator('.tv-poster').count(),6);
  await page.setViewportSize({width:350,height:790});
  for(const key of ['movies','consoles','settings','import']){
    await tvTab(key);
    assert.ok(await tv.locator('.tv-pane').evaluate(n=>n.scrollWidth<=n.clientWidth+1),key+' overflow');
  }
  await page.setViewportSize({width:1100,height:900});
  await tvAction('同城放映 ↗');
  await page.locator('#pv-lobby').waitFor();
  console.log('TV, full-price checkout, local video decoding, wallpapers, navigation and narrow layouts passed');

  await tab('computer');
  await open('tavern');
  await tav.locator('.play-pick').first().waitFor();
  await click(tav,'亲自上机');
  await tav.getByLabel('扮演方式').selectOption('mask');
  await tav.getByLabel('主人的化名').fill('夜行人');
  await narrow(tav);
  await click(tav,'直接开局');
  const line = '<img src=x onerror=alert(1)> 晚安';
  await tav.getByLabel('主人发言').fill(line);
  const session = (await ui.invoke('console','tavernSnapshot',[])).sessions[0];
  await ui.invoke('console','tavernAction',[{ action:'run_pet_turn',session_id:session.session_id }]);
  await click(tav,'刷新');
  assert.equal(await tav.getByLabel('主人发言').inputValue(),line);
  await click(tav,'发言');
  assert.equal(await tav.locator('img').count(),0);
  assert.ok((await tav.locator('.play-log').textContent()).includes('夜行人'));
  await click(tav,'让桌宠接一轮');
  await click(tav,'散场出小票');
  await tav.getByText('回放完整对白').click();
  await tav.locator('.play-paper .play-log').waitFor();
  assert.ok((await tav.locator('.play-paper .play-log').textContent()).includes(line));
  await tav.getByLabel('自主游玩').uncheck();
  await click(tav,'保存');
  await tav.getByText('新建角色卡').click();
  await tav.getByLabel('角色名').fill('旧书商');
  await click(tav,'保存角色卡');
  await tav.locator('.play-entry').filter({ hasText:'旧书商' }).getByText('删除').click();
  await tav.getByText('旧书商').waitFor({ state:'detached' });
  const upload = async (app,name,mimeType,buffer,title) => {
    await app.locator('input[type=file]').setInputFiles({ name,mimeType,buffer });
    await app.locator('.play-pick').filter({ hasText:title }).waitFor();
  };
  await upload(tav,'card.json','application/json',Buffer.from('{"name":"抄写员"}'),'抄写员');
  const base = await page.evaluate(() => document.createElement('canvas').toDataURL().split(',')[1]);
  const png = Buffer.from(base,'base64');
  const meta = Buffer.from('tEXtchara\0' + Buffer.from('{"name":"装帧师"}').toString('base64'));
  const size = Buffer.alloc(4), crc = Buffer.alloc(4);
  size.writeUInt32BE(meta.length-4);
  crc.writeUInt32BE(crc32(meta));
  await upload(tav,'card.png','image/png',Buffer.concat([png.subarray(0,-12),size,meta,crc,png.subarray(-12)]),'装帧师');
  await click(tav,'发送邀约');
  await ui.invoke('console','tavernAction',[{ action:'create_invite',card_id:session.card_id,to_ids:['owner'] }]);
  await click(tav,'刷新');
  await click(tav,'婉拒');
  await tab('digital5');
  const auto = page.locator('input[name=tavern_auto]');
  await auto.waitFor();
  assert.equal(await auto.isChecked(),false);
  await auto.check();
  await page.waitForFunction(() => !document.querySelector('[inert]'));
  assert.equal((await ui.invoke('console','tavernSnapshot',[])).settings.tavern_auto,true);
  console.log('Tavern, safe replay and PC switches passed');
  await tab('computer');
  await open('trpg');
  await tr.locator('.play-pick').first().waitFor();
  await click(tr,'亲自上桌');
  await tr.getByText('微调角色卡属性').click();
  await tr.getByLabel('观察').first().fill('75');
  await click(tr,'直接开团');
  await tr.getByLabel('描述你的行动').fill('检查门锁');
  await click(tr,'掷骰行动');
  await tr.locator('.trpg-grade').waitFor();
  assert.match(await tr.locator('.trpg-check').textContent(),/校验号 [a-f0-9]{32}/);
  await narrow(tr);
  await tr.locator('.play-pick').filter({ hasText:'星陨遗迹' }).click();
  await tr.getByLabel('主持人').selectOption('owner');
  await click(tr,'直接开团');
  await tr.getByLabel('描述场景或裁决').fill('钟声响起');
  await tr.getByLabel('指定检定玩家').selectOption({ index:1 });
  await click(tr,'提交裁决');
  await click(tr,'休整并进入下一章');
  await click(tr,'暂停');
  await click(tr,'恢复');
  await click(tr,'让桌宠接一轮');
  await click(tr,'正式结团出战报');
  await tr.getByText('查看线索与完整战报').click();
  await tr.locator('.play-paper .play-log').waitFor();
  assert.ok((await tr.locator('.play-paper').textContent()).includes('钟声响起'));
  assert.equal(await tr.locator('.play-card .trpg-grade').count(),1);
  await narrow(tr);
  const download = page.waitForEvent('download');
  await tr.getByText('导出 JSON').first().click();
  const exported = readFileSync(await (await download).path());
  const module = JSON.parse(exported);
  module.name = '联测卷宗';
  await upload(tr,'module.json','application/json',Buffer.from(JSON.stringify(module)),module.name);
  await click(tr,'发送组团邀请');
  await ui.invoke('console','trpgAction',[{ action:'create_invite',module_id:module.module_id,to_ids:['owner'] }]);
  await click(tr,'刷新');
  await click(tr,'接受');
  await tr.getByLabel('描述你的行动').waitFor();
  console.log('JSON/PNG imports, module download and invitations passed');
  assert.deepEqual(errors,[]);
  console.log('COC, DND, KP, chapters, archive, table switching and narrow layouts passed');
} finally {
  await browser.close();
  rmSync(dataDir,{ recursive:true, force:true });
}
