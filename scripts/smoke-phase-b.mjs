// Offline browser check after build. Set CITY_TEST_FFMPEG=1 to exercise real encoding.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function smokePhaseB(page,world,ui,cfg){
  const real=!!process.env.CITY_TEST_FFMPEG;
  const phone=await ui.invoke('console','phoneStatus',[]);
  if(!real)world.engine.apps(phone.owner).creator.encoder.available=()=>false;
  cfg.enableComfy=true;
  cfg.cloudImageApiBase='https://example.org/v1';cfg.cloudImageApiKey=randomUUID();
  world.engine.imageFetchFn=async()=>Response.json({
    data:[{b64_json:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2nX1gAAAAASUVORK5CYII='}]
  });
  await page.locator('[data-tab=computer]').click();
  await page.locator('#pc-tiles [data-open=creator]').click();
  const app=page.locator('#creator-app');
  const button=name=>app.getByRole('button',{name,exact:true});
  const click=name=>button(name).click();
  const accept=()=>page.locator('.city-page-dialog').getByText('确认',{exact:true}).click();
  await app.getByLabel('灵感来源').selectOption('free');
  await app.getByLabel('选题').fill('海边的灯塔');
  await click('创建草稿');
  assert.ok(await button('出片合成').isDisabled());
  await app.getByLabel('字幕').first().fill('海边的第一束光');
  await click('保存分镜');
  await click('伙伴自审');
  await button('自审已通过').waitFor();
  await app.getByText(/^视频引擎 ·/).click();
  for(const key of ['openai_compat','jimeng','veo','comfy_i2v','custom_http'])await app.getByLabel('默认引擎').selectOption(key);
  await app.getByLabel('提交 URL').fill('https://example.org/video?token=private');
  await app.getByLabel('API 密钥').fill('test-only');
  await app.getByLabel('每日提交').fill('0');
  await click('保存视频设置');
  await app.getByText(/视频引擎 · 自定义 HTTP/).click();
  assert.equal(await app.getByLabel('提交 URL').inputValue(),'https://example.org/video?token=***');
  assert.equal(await app.getByLabel('API 密钥').inputValue(),'');
  await page.setViewportSize({width:390,height:860});
  assert.ok(await app.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
  await page.setViewportSize({width:1100,height:900});
  await app.getByLabel('补画方式').selectOption('cloud');
  await click('出片合成');
  await accept();
  await button('下载发布素材包').waitFor({timeout:20000});
  if(real){
    const result=await ui.invoke('console','creatorStudio',[{action:'state'}]);
    assert.equal(result.projects[0].status,'ready',result.projects[0].outputs.video_error);
    await click('本地审片');
    await page.waitForFunction(()=>document.querySelector('#creator-app video')?.duration>0);
    await click('关闭预览');
  }else{
    await app.locator('article:last-child .creator-warning').waitFor();
    assert.equal(await button('标记已发布').count(),0);
  }
  const [download]=await Promise.all([page.waitForEvent('download'),click('下载发布素材包')]);
  assert.match(download.suggestedFilename(),/\.zip$/);
  assert.equal(await download.failure(),null);
  if(real){
    await click('标记已发布');await accept();
    await click('撤回待审');await accept();
    await button('标记已发布').waitFor();
  }
}
