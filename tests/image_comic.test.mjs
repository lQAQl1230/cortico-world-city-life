import {randomUUID as fixtureId} from 'node:crypto';
const dummyKey='sk-'+fixtureId();
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CITY_LIFE_DEFAULTS } from '../src/config.ts';
import { CityLifeEngine } from '../src/engine.ts';
import { CityLifeWorld } from '../src/world.ts';
import {
  buildCloudNaturalPrompt,
  createEmptyImageStudioState,
  pickComposition4D,
  recordComposition4D,
} from '../src/image_studio.ts';

// Minimal valid 1x1 PNG bytes
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO2nX1gAAAAASUVORK5CYII=',
  'base64',
);

function makeCloudFetch(opts = {}) {
  let calls = 0;
  const fn = async (url, init) => {
    calls += 1;
    if (opts.failOnCall === calls || opts.alwaysFail) {
      return new Response(JSON.stringify({ error: { message: 'Upstream rejected '+dummyKey } }), { status: 500 });
    }
    return new Response(JSON.stringify({ data: [{ b64_json: PNG_BYTES.toString('base64') }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { fn, getCalls: () => calls };
}

test('4D composition diversity produces varied non-repeating 12-render windows and strips LoRA', () => {
  const studio = createEmptyImageStudioState();
  const sigs = [];
  const shots = new Set();
  const angles = new Set();
  for (let i = 0; i < 30; i += 1) {
    const c = pickComposition4D(studio, { isIndoor: i % 2 === 0, isRain: false, hour: 14, seedHint: `blk_${i}` });
    assert.ok(!sigs.slice(-12).includes(c.signature), `repeated composition within 12 window: ${c.signature}`);
    recordComposition4D(studio, c);
    sigs.push(c.signature);
    shots.add(c.shot);
    angles.add(c.angle);
  }
  assert.ok(shots.size >= 3);
  assert.ok(angles.size >= 3);
  const prompt = buildCloudNaturalPrompt({
    avatar: 'mang',
    scene: '<lora:test_lora:0.8> cozy bookstore reading corner',
    outfit: '<lora:dress:0.7> cream knit cardigan',
    compositionPrompt: 'medium shot, golden afternoon light',
  });
  assert.ok(!prompt.includes('<lora:'));
  assert.ok(prompt.includes('orange hair'));
});

test('Settings strip cloudImageApiKey and clear key when cloudImageApiBase changes', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'coop-img-sec-'));
  try {
    let cfg = { ...CITY_LIFE_DEFAULTS, enabled: true };
    const world = new CityLifeWorld({
      dataDir: dir,
      timezone: 'Asia/Shanghai',
      cfg,
      persist: (patch) => { cfg = { ...cfg, ...patch }; Object.assign(world.opts.cfg, patch); },
    });
    const res1 = await world.invoke('console', 'saveSettings', [{
      imageBackend: 'cloud',
      cloudImageApiBase: 'https://api.example.com/v1',
      cloudImageApiKey: dummyKey,
      dailyImageQuota: 4,
      weeklyComicQuota: 3,
    }]);
    assert.equal(res1.ok, true);
    assert.equal(res1.state.settings.hasCloudImageKey, true);
    assert.equal('cloudImageApiKey' in res1.state.settings, false);
    assert.ok(!JSON.stringify(res1.state).includes(dummyKey));
    assert.equal(res1.state.settings.dailyImageQuota, 4);
    assert.equal(res1.state.settings.weeklyComicQuota, 3);

    // Changing apiBase without a new key must auto-clear the old key
    const res2 = await world.invoke('console', 'saveSettings', [{
      cloudImageApiBase: 'https://other.example.com/v1',
    }]);
    assert.equal(res2.state.settings.hasCloudImageKey, false);
    assert.equal(cfg.cloudImageApiKey, '');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Cloud ensureBlockPhoto enforces daily quota, releases on error, and redacts API key', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'coop-img-daily-'));
  try {
    const cfg = {
      ...CITY_LIFE_DEFAULTS,
      enabled: true,
      enableComfy: true,
      imageBackend: 'cloud',
      cloudImageApiBase: 'https://api.example.com/v1',
      cloudImageApiKey: dummyKey,
      cloudImageModel: 'gpt-image-1',
      dailyImageQuota: 1,
    };
    const eng = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
    const plan = await eng.generatePlan(eng.getStateSnapshot().date, { withImages: false });
    assert.ok(plan.blocks.length >= 2);

    // 1. Failing upstream call must release quota and redact secret key
    eng.imageFetchFn = makeCloudFetch({ alwaysFail: true }).fn;
    const failRes = await eng.ensureBlockPhoto(plan.date, plan.blocks[0].block_id, { force: true });
    assert.equal(failRes.ok, false);
    assert.ok(!failRes.message.includes(dummyKey));

    // 2. Subsequent call succeeds (quota was released), second block hits dailyImageQuota=1
    const mock = makeCloudFetch();
    eng.imageFetchFn = mock.fn;
    const okRes = await eng.ensureBlockPhoto(plan.date, plan.blocks[0].block_id, { force: true });
    assert.equal(okRes.ok, true);
    assert.equal(okRes.backend, 'cloud');
    const secondRes = await eng.ensureBlockPhoto(plan.date, plan.blocks[1].block_id, { force: true });
    assert.equal(secondRes.ok, false);
    assert.match(secondRes.message, /额度已满/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Four-panel memory comics: draft, render, redraw without double quota, cloud_direct resume, and explicit share', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'coop-img-comic-'));
  try {
    const cfg = {
      ...CITY_LIFE_DEFAULTS,
      enabled: true,
      enableComfy: true,
      imageBackend: 'cloud',
      cloudImageApiBase: 'https://api.example.com/v1',
      cloudImageApiKey: dummyKey,
      cloudImageModel: 'gpt-image-1',
      weeklyComicQuota: 1,
    };
    const eng = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
    const mock = makeCloudFetch();
    eng.imageFetchFn = mock.fn;

    // Forged event_id rejected even with summary
    await assert.rejects(() => eng.runComicAction('draft', { event_id: 'blk:2099-01-01:fake', summary: '编造' }));

    // Create 4-panel draft from custom note
    const d1 = await eng.runComicAction('draft', { summary: '在咖啡店画草图时遇到流浪橘猫', layout: '2x2', mode: 'four_panel', backend: 'cloud' });
    assert.equal(d1.ok, true);
    const comicId = d1.comic.comic_id;
    assert.equal(d1.comic.shared, false);

    // Cannot share before rendered
    await assert.rejects(() => eng.runComicAction('share', { comic_id: comicId, target: 'city_feed' }));

    // Render all 4 panels (consumes 1 weekly quota)
    const r1 = await eng.runComicAction('render', { comic_id: comicId, resume: true });
    assert.equal(r1.ok, true);
    assert.equal(r1.comic.status, 'rendered');
    assert.equal(r1.comic.quota_charged, true);
    assert.equal(mock.getCalls(), 4);

    // Single-panel redraw must NOT double-charge weekly quota (cap=1)
    const rd = await eng.runComicAction('redraw_panel', { comic_id: comicId, panel_index: 2 });
    assert.equal(rd.ok, true);
    assert.equal(mock.getCalls(), 5);

    // Second comic in same week MUST hit weeklyComicQuota=1
    const d2 = await eng.runComicAction('draft', { summary: '第二篇漫画', mode: 'cloud_direct', backend: 'cloud' });
    const r2 = await eng.runComicAction('render', { comic_id: d2.comic.comic_id });
    assert.equal(r2.ok, false);
    assert.equal(r2.status, 'quota_exhausted');

    // Raise weekly quota to 2 -> test cloud_direct single-call + resume no double-call
    cfg.weeklyComicQuota = 2;
    const r2Ok = await eng.runComicAction('render', { comic_id: d2.comic.comic_id, resume: true });
    assert.equal(r2Ok.ok, true);
    assert.equal(mock.getCalls(), 6);
    const r2Again = await eng.runComicAction('render', { comic_id: d2.comic.comic_id, resume: true });
    assert.equal(r2Again.ok, true);
    assert.equal(mock.getCalls(), 6);

    // Explicit share succeeds once rendered
    const sh = await eng.runComicAction('share', { comic_id: comicId, target: 'city_feed', note: '超可爱' });
    assert.equal(sh.ok, true);
    assert.equal(sh.comic.shared, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Codex regressions: restart persistence, cloud master switch, concurrency coalescing, SSRF guard, and real sharedFeed publish', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'coop-img-reg-'));
  try {
    const cfg = {
      ...CITY_LIFE_DEFAULTS,
      enabled: true,
      enableComfy: false,
      imageBackend: 'cloud',
      cloudImageApiBase: 'https://api.example.com/v1',
      cloudImageApiKey: dummyKey,
      cloudImageModel: 'gpt-image-1',
      dailyImageQuota: 2,
      weeklyComicQuota: 2,
    };
    const eng = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
    const plan = await eng.generatePlan(eng.getStateSnapshot().date, { withImages: false });

    // 1. Master switch OFF blocks cloud billing even when force=true
    const blocked = await eng.ensureBlockPhoto(plan.date, plan.blocks[0].block_id, { force: true });
    assert.equal(blocked.ok, false);
    assert.match(blocked.message, /总开关/);

    // 2. Turn master switch ON -> concurrent ensureBlockPhoto coalesces into 1 fetch call
    cfg.enableComfy = true;
    const mock = makeCloudFetch();
    eng.imageFetchFn = mock.fn;
    const [p1, p2] = await Promise.all([
      eng.ensureBlockPhoto(plan.date, plan.blocks[0].block_id, { force: true }),
      eng.ensureBlockPhoto(plan.date, plan.blocks[0].block_id, { force: true }),
    ]);
    assert.equal(p1.ok, true);
    assert.equal(p2.ok, true);
    assert.equal(mock.getCalls(), 1);

    // 3. Create & render comic, then share to city_feed -> verify real sharedFeed entry
    const d = await eng.runComicAction('draft', { summary: '雨后天台看晚霞', mode: 'cloud_direct', backend: 'cloud' });
    const [rA, rB] = await Promise.all([
      eng.runComicAction('render', { comic_id: d.comic.comic_id, resume: true }),
      eng.runComicAction('render', { comic_id: d.comic.comic_id, resume: true }),
    ]);
    assert.equal(rA.ok, true);
    assert.equal(rB.ok, true);
    assert.equal(mock.getCalls(), 2); // Only 1 cloud_direct call total!

    const sh = await eng.runComicAction('share', { comic_id: d.comic.comic_id, target: 'city_feed', note: '晚霞超美' });
    assert.equal(sh.ok, true);
    const snapBefore = eng.getStateSnapshot();
    assert.ok(snapBefore.sharedFeed.some((item) => item.text.includes('雨后天台看晚霞') || item.text.includes('四格回忆漫画')));

    // 4. Restart persistence: new CityLifeEngine restores comics & quota ledger
    const eng2 = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
    const snapAfter = eng2.getStateSnapshot();
    assert.equal(snapAfter.image_studio.comics.length, 1);
    assert.equal(snapAfter.image_studio.comics[0].comic_id, d.comic.comic_id);
    assert.equal(snapAfter.image_studio.comics[0].quota_charged, true);

    // 5. SSRF guard rejects cloud image url pointing to 127.0.0.1
    eng2.imageFetchFn = async () => new Response(JSON.stringify({ data: [{ url: 'http://127.0.0.1:8080/internal.png' }] }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const ssrfRes = await eng2.ensureBlockPhoto(plan.date, plan.blocks[1].block_id, { force: true });
    assert.equal(ssrfRes.ok, false);
    assert.match(ssrfRes.message, /安全校验/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
