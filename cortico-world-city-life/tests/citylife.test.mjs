import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import def, { CITY_LIFE_DEFAULTS, CityLifeEngine, CityLifeWorld } from '../src/index.ts';

const PKG_DIR = new URL('../', import.meta.url);

test('CityLifeEngine plans, adapts to rain, manages economy & renders via ComfyUI', async (t) => {
  const dataDir = mkdtempSync(join(tmpdir(), 'cl-eng-'));
  const tinyPng = Buffer.from(
    '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000b49444154789c6360000000020001e221bc330000000049454e44ae426082',
    'hex',
  );
  const promptsSeen = [];
  const server = http.createServer((req, res) => {
    if (req.url === '/system_stats') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"system":{"comfyui_version":"test"}}');
    } else if (req.url === '/object_info/CheckpointLoaderSimple') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        CheckpointLoaderSimple: { input: { required: { ckpt_name: [['starter-sdxl.safetensors']] } } },
      }));
    } else if (req.url === '/prompt' && req.method === 'POST') {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        promptsSeen.push(JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"prompt_id":"job-1"}');
      });
    } else if (req.url?.startsWith('/history/')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        'job-1': { outputs: { '7': { images: [{ filename: 'out.png', subfolder: '', type: 'output' }] } } },
      }));
    } else if (req.url?.startsWith('/view?')) {
      res.writeHead(200, { 'Content-Type': 'image/png' });
      res.end(tinyPng);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const addr = server.address();
  const comfyUrl = `http://127.0.0.1:${addr.port}`;

  t.after(() => {
    server.close();
    rmSync(dataDir, { recursive: true, force: true });
  });

  const cfg = {
    ...CITY_LIFE_DEFAULTS,
    enabled: true,
    enableComfy: false,
    autoFillImages: false,
    comfyUrl,
  };
  const engine = new CityLifeEngine(dataDir, () => cfg);

  // Stub network fetch only for open-meteo so offline tests stay deterministic
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('api.open-meteo.com')) {
      return new Response(JSON.stringify({
        current: { temperature_2m: 22, weathercode: 0 },
        daily: { time: [engine.getStateSnapshot().date], weathercode: [0], temperature_2m_max: [25], temperature_2m_min: [15], precipitation_sum: [0] },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return origFetch(url, init);
  };
  t.after(() => { globalThis.fetch = origFetch; });

  const today = String(engine.getStateSnapshot().date);
  // 1) withImages: false must not call ComfyUI
  const pNoImg = await engine.generatePlan(today, { withImages: false });
  assert.equal(pNoImg.rendered_images, 0);
  assert.equal(promptsSeen.length, 0);

  // 2) withImages: true auto-discovers checkpoint and renders highlight blocks
  const pWithImg = await engine.generatePlan(today, { withImages: true });
  assert.ok(pWithImg.rendered_images >= 1);
  assert.ok(promptsSeen.length >= 1);
  assert.equal(promptsSeen[0].prompt['1'].inputs.ckpt_name, 'starter-sdxl.safetensors');
  const renderedBlk = pWithImg.blocks.find((b) => b.image_file);
  assert.ok(renderedBlk);
  assert.ok(engine.getMediaBytes(renderedBlk.image_file));
  assert.equal(engine.getMediaBytes('../../package.json'), null);

  // 3) POI upsert & home deletion protection
  const poi = engine.upsertPoi({ name: '甜品小铺', category: 'other', norm_x: 320, norm_y: 410, is_indoor: true });
  assert.equal(poi.name, '甜品小铺');
  assert.throws(() => engine.deletePoi('home-1'));
  assert.equal(engine.deletePoi(poi.poi_id), true);

  // 4) Wallet & gift delivery
  const beforeBal = engine.getStateSnapshot().wallet.balance;
  engine.updateEconomy({ amount: 50, daily_allowance: 40 });
  assert.equal(engine.getStateSnapshot().wallet.balance, beforeBal + 50);
  const gift = engine.buyGift('book-1', '星星徽章', 20);
  assert.equal(engine.deliverGift(gift.gift_id).delivered, true);

  // 5) Owner schedule & transport save
  engine.saveOwnerSchedule({
    weekday: [{ start: '09:00', end: '18:00', status: 'work', poi_id: '' }],
    weekend: [{ start: '10:00', end: '22:00', status: 'free', poi_id: 'home-1' }],
    today: [],
  });
  assert.equal(engine.saveTransports([{ id: 'walk', name: '步行', enabled: true, speed_kmh: 5, max_walk_km: 2, cost: 0, rain_available: false }]).length, 1);
});

test('CityLifeWorld complies with Cortico manifest, dryMountWorld, and describe contracts', async () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.cortico.kind, 'world');
  assert.equal(pkg.cortico.api, 6);
  assert.ok(existsSync(new URL('../dist/webui.js', import.meta.url)));
  assert.ok(existsSync(new URL('../dist/webui.css', import.meta.url)));

  const dataDir = mkdtempSync(join(tmpdir(), 'cl-world-'));
  try {
    const world = def.create({
      id: def.id,
      cfg: def.defaults(),
      timezone: 'Asia/Shanghai',
      botName: '测试伙伴',
      botDir: dataDir,
      packageDir: dataDir,
      dataDir,
      repoRoot: dataDir,
      secret: () => '',
      storeSecret: () => {},
      persist: () => {},
      restart: async () => {},
    });
    assert.ok(world instanceof CityLifeWorld);
    assert.equal(world.tools().length, 6);
    const vars = world.envPromptVars();
    assert.ok(vars['citylife.city']);
    const ui = world.webUi('zh');
    assert.equal(ui.panels[0].id, 'console');
    const stRes = await ui.invoke('console', 'state', []);
    assert.ok(stRes.city_map);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }

  const corticoSrc = process.env.COOPANION_CORTICO_SRC?.trim();
  if (corticoSrc && existsSync(join(corticoSrc, 'extensions', 'dry-mount.ts'))) {
    const { parseExtensionManifest } = await import(pathToFileURL(join(corticoSrc, 'extensions', 'manifest.ts')).href);
    const { dryMountWorld, collectToolNames } = await import(pathToFileURL(join(corticoSrc, 'extensions', 'dry-mount.ts')).href);
    const { checkDescribe } = await import(pathToFileURL(join(corticoSrc, 'extensions', 'describe-export.ts')).href);
    const { loadBuiltinWorlds } = await import(pathToFileURL(join(corticoSrc, 'worlds', 'index.ts')).href);

    const parsed = parseExtensionManifest(pkg, 'en');
    assert.equal(parsed.ok, true, parsed.reasons?.join('\n'));
    assert.equal(parsed.warnings.length, 0, parsed.warnings.join('\n'));

    const scratch = mkdtempSync(join(tmpdir(), 'cl-cortico-'));
    try {
      const pkgPath = new URL('../', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
      const builtins = await loadBuiltinWorlds(['console']);
      const { taken } = collectToolNames(builtins, { scratchDir: scratch });
      const dry = await dryMountWorld(def, {
        scratchDir: scratch,
        packageDir: pkgPath,
        language: 'en',
        hasWebUiClient: true,
        takenToolNames: taken,
      });
      assert.deepEqual(dry.failures, []);
      assert.deepEqual(dry.warnings, []);
      const desc = await checkDescribe('world', def, pkg.cortico.describe, {
        scratchDir: scratch,
        packageDir: pkgPath,
      });
      assert.deepEqual(desc.failures, []);
      assert.deepEqual(desc.warnings, []);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
});
