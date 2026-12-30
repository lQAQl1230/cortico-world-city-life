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
let world;
try {
  const cfg = { ...CITY_LIFE_DEFAULTS, characterName:'小猫', enableSharedCity:false, enableAiAutonomy:false };
  world = new CityLifeWorld({ cfg, dataDir, timezone:'Asia/Shanghai', persist() {} });
  const ui=world.webUi('zh');
  const p=await ui.invoke('console','phoneStatus',[]);
  await ui.invoke('console','phoneAction',[{action:'on',value:{owner:p.owner,version:p.version}}]);
  const page = await browser.newPage({ viewport:{ width:1100, height:900 } });
  const errors = [];
  page.on('pageerror',error => { errors.push(error.message); console.error(error.message); });
  page.on('dialog',d => {errors.push('unexpected native dialog');void d.dismiss()});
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
  await page.locator('.cl-primary').getByRole('button',{name:'数字世界'}).click();await page.waitForTimeout(450);
  if(process.argv.includes('--phase-b')){
    const {smokePhaseB}=await import('./smoke-phase-b.mjs');
    await smokePhaseB(page,world,ui,cfg);
    assert.deepEqual(errors,[]);
    console.log('Phase B browser OK');
  }else if(process.argv.includes('--phase-a')){
    const {smokePhaseA}=await import('./smoke-phase-a.mjs');
    await smokePhaseA(page,world,ui,cfg);
    assert.deepEqual(errors,[]);
    console.log('Phase A browser OK');
  }else{
  await page.locator('#ph-apps [data-open=shelf]').click();
  const app=page.locator('#cm-media');
  await app.getByText('本地藏书',{exact:true}).click();
  await app.locator('input[type=file]').setInputFiles({name:'蓝鲸.txt',mimeType:'text/plain',buffer:Buffer.from('一只鲸鱼从海洋中游过，平静的浪花轻轻拍在岸边。')});
  await app.getByText('导入',{exact:true}).click();
  await app.getByText(/蓝鲸.txt/).click();
  await app.getByText('允许追读',{exact:true}).click();
  await app.getByText('空闲时自主阅读',{exact:true}).click();
  await app.getByText('现在读一次',{exact:true}).click();
  await app.getByText(/今日阅读 1/).waitFor();
  await page.setViewportSize({width:390,height:860});
  console.log('shelf',await app.evaluate(n=>[n.clientWidth,n.scrollWidth]));
  await page.locator('#ph-dock [data-open=home]').click();
  await page.locator('#ph-apps [data-open=songs]').click();
  await app.getByText('开始同听',{exact:true}).waitFor();
  console.log('songs',await app.evaluate(n=>[n.clientWidth,n.scrollWidth]));
  await app.locator('select').first().selectOption('file');
  const wave=Buffer.alloc(44+16000*9);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);
  wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);wave.writeUInt32LE(16000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(wave.length-44,40);
  for(let i=44;i<wave.length;i+=2)wave.writeInt16LE(Math.round(2000*Math.sin(.1*i)),i);
  await app.locator('input[type=file]').setInputFiles({name:'tone.wav',mimeType:'audio/wav',buffer:wave});
  await app.getByText('开始同听',{exact:true}).click();
  await page.waitForTimeout(7300);
  console.log('Audio timing',await app.innerText());
  assert.match(await app.innerText(),/[4-9] 秒/);
  await app.getByText('结束同听',{exact:true}).click();
  assert.deepEqual(errors,[]);
  console.log('media browser OK');
  }
}finally{
  world.engine.setPhoneRunning(false);
  await browser.close();
}
