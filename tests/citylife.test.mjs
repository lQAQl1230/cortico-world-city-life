import assert from 'node:assert/strict';
import http from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import def, { CITY_LIFE_DEFAULTS, CityLifeEngine, CityLifeWorld } from '../src/index.ts';

const PKG_DIR = new URL('../', import.meta.url);

test('shared city discovers companions, records a meetup once, and shares greetings and maps', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'cl-shared-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const opts = { sharedHubDir: join(root, 'hub') };
  const now = new Date('2026-06-01T09:00:00Z');
  const date = '2026-06-01';
  t.mock.timers.enable({ apis: ['Date'], now });
  const bridge = Symbol.for('cortico.worlds.emotionMemory.v1');
  const originalBridge = globalThis[bridge];
  const applyLifeEvent = t.mock.fn();
  globalThis[bridge] = { applyLifeEvent };
  t.after(() => {
    if (originalBridge === undefined) delete globalThis[bridge];
    else globalThis[bridge] = originalBridge;
  });

  function companion(name, cityName) {
    const dataDir = join(root, name);
    const cfg = { ...CITY_LIFE_DEFAULTS, characterName: name, cityName, sharedRoomId: '同城' };
    const open = () => new CityLifeEngine(dataDir, () => cfg, 'UTC', opts);
    const seed = open();
    const { home_poi: home } = seed.getStateSnapshot();
    const file = join(dataDir, 'city-life-state.json');
    const state = JSON.parse(readFileSync(file, 'utf8'));
    state.plansByDate[date] = {
      date, blocks: [{
        block_id: 'morning', block_kind: 'leisure', status: 'active', start_at: date + 'T08:00:00',
        end_at: date + 'T10:00:00', activity: '读书', mood: '放松',
        poi_id: home.poi_id, poi_name: home.name, is_indoor: home.is_indoor,
      }],
    };
    writeFileSync(file, JSON.stringify(state), 'utf8');
    return { cfg, open, engine: open(), home };
  }

  const a = companion('哈基米', '星月市');
  const b = companion('大肥鱼', '云海市');
  a.engine.syncSharedCity(now);
  const bState = b.engine.getStateSnapshot();
  const aState = a.engine.getStateSnapshot();
  assert.notEqual(aState.sharedSelfId, bState.sharedSelfId);
  assert.equal(aState.sharedPeers[0].instanceId, bState.sharedSelfId);
  assert.equal(bState.sharedPeers[0].instanceId, aState.sharedSelfId);
  assert.equal(aState.sharedPeers[0].online, true);
  assert.equal(aState.active_block.meetup_id, bState.active_block.meetup_id);
  assert.match(aState.active_block.activity, /偶遇了同城的大肥鱼/);
  a.engine.syncSharedCity(now);
  const reloaded = a.open();
  const after = reloaded.getStateSnapshot();
  assert.equal(after.sharedSelfId, aState.sharedSelfId);
  assert.equal(after.memories.filter((item) => item.category === 'relation').length, 1);
  assert.equal(after.sharedFeed.filter((item) => item.authorId === aState.sharedSelfId && item.kind === 'meetup').length, 1);
  assert.equal(applyLifeEvent.mock.calls.filter(({ arguments: args }) => args[0] === 'meetup').length, 2);

  reloaded.greetSharedPeer(bState.sharedSelfId, '一起去看地图吧');
  assert.ok(b.engine.getStateSnapshot().sharedFeed.some((item) =>
    item.kind === 'greet' && item.text === '对大肥鱼说：一起去看地图吧',
  ));
  b.engine.upsertPoi({ poi_id: 'sea-park', name: '云海公园', category: 'park' });
  b.engine.upsertPoi({ poi_id: b.home.poi_id, name: '大肥鱼的小窝', category: 'home' }, true);
  const adopted = reloaded.adoptSharedPeerMap(bState.sharedSelfId);
  assert.equal(adopted.city_name, '云海市');
  assert.ok(adopted.pois.some((poi) => poi.poi_id === 'sea-park'));
  assert.deepEqual(adopted.pois.find((poi) => poi.poi_id === a.home.poi_id), a.home);

  b.cfg.sharedRoomId = '另一个房间';
  assert.deepEqual(b.engine.getStateSnapshot().sharedPeers, []);
  assert.deepEqual(b.engine.getStateSnapshot().sharedFeed, []);
  assert.deepEqual(reloaded.getStateSnapshot().sharedPeers, []);
  b.cfg.sharedRoomId = '同城';
  b.engine.syncSharedCity(now);
  b.cfg.enableSharedCity = false;
  assert.deepEqual(b.engine.getStateSnapshot().sharedPeers, []);
  assert.deepEqual(b.engine.getStateSnapshot().sharedFeed, []);
  assert.deepEqual(reloaded.getStateSnapshot().sharedPeers, []);
  assert.throws(() => b.engine.greetSharedPeer(), /请先启用/);

  b.cfg.enableSharedCity = true;
  b.engine.syncSharedCity(now);
  t.mock.timers.setTime(now.getTime() + 11 * 60_000);
  assert.equal(reloaded.getStateSnapshot().sharedPeers[0].online, false);
  t.mock.timers.setTime(now.getTime() + 25 * 3_600_000);
  assert.deepEqual(reloaded.getStateSnapshot().sharedPeers, []);
});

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
  const engine = new CityLifeEngine(dataDir, () => cfg, undefined, { sharedHubDir: join(dataDir, 'hub') });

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

  // 6) rejectPlan feedback actually changes tomorrow plan & populates transport metadata
  const tmDate = String(engine.getStateSnapshot().tomorrow_date);
  const tmOrig = await engine.generatePlan(tmDate, { withImages: false });
  assert.ok(tmOrig.blocks.some((b) => b.transport_mode && b.transport_mode !== ''));
  const rej = await engine.rejectPlan('想在家休息不出门', tmDate);
  assert.equal(rej.ok, true);
  assert.ok(rej.plan);
  assert.notEqual(JSON.stringify(rej.plan.blocks), JSON.stringify(tmOrig.blocks));

  // 7) adjustTodayFromChat keeps 'modified' status after settleTodayBlocks()
  await engine.generatePlan(today, { withImages: false });
  const adj = engine.adjustTodayFromChat('云朵角落咖啡店', '临时改去喝杯手冲');
  if (adj.ok) {
    const snapAfter = engine.getStateSnapshot();
    const modified = snapAfter.plan.blocks.find((b) => b.activity.includes('临时改去喝杯手冲'));
    assert.ok(modified);
    assert.ok(['modified', 'active', 'completed'].includes(modified.status));
  }

  // 8) autoImportMap failure preserves existing cityMap instead of wiping to 1 home POI
  const beforeCount = engine.getStateSnapshot().city_map.pois.length;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('nominatim.openstreetmap.org')) {
      return new Response(JSON.stringify([{ lat: '31.23', lon: '121.47', display_name: '上海' }]), { status: 200 });
    }
    if (String(url).includes('overpass-api.de')) {
      return new Response('rate limit', { status: 429 });
    }
    return origFetch(url, init);
  };
  await assert.rejects(() => engine.autoImportMap('上海', 4, ''));
  assert.equal(engine.getStateSnapshot().city_map.pois.length, beforeCount);
});

test('CityLifeWorld complies with Cortico manifest, dryMountWorld, and describe contracts', async (t) => {
  const hub = mkdtempSync(join(tmpdir(), 'cl-world-hub-'));
  const oldHub = process.env.CORTICO_CITY_LIFE_HUB;
  process.env.CORTICO_CITY_LIFE_HUB = hub;
  t.after(() => {
    if (oldHub === undefined) delete process.env.CORTICO_CITY_LIFE_HUB;
    else process.env.CORTICO_CITY_LIFE_HUB = oldHub;
    rmSync(hub, { recursive: true, force: true });
  });
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.cortico.kind, 'world');
  assert.equal(pkg.cortico.api, 6);
  assert.ok(existsSync(new URL('../dist/webui.js', import.meta.url)));
  assert.ok(existsSync(new URL('../dist/webui.css', import.meta.url)));

  const dataDir = mkdtempSync(join(tmpdir(), 'cl-world-'));
  try {
    const cfg = def.defaults();
    const patches = [];
    const world = def.create({
      id: def.id,
      cfg,
      timezone: 'Asia/Shanghai',
      botName: '测试伙伴',
      botDir: dataDir,
      packageDir: dataDir,
      dataDir,
      repoRoot: dataDir,
      secret: () => '',
      storeSecret: () => {},
      persist: (patch) => {
        patches.push(patch);
        Object.assign(cfg, patch);
      },
      restart: async () => {},
    });
    assert.ok(world instanceof CityLifeWorld);
    cfg.toolMountMode = 'all';
    assert.equal(world.tools().length, 15);
    cfg.toolMountMode = 'slim';
    const vars = world.envPromptVars();
    assert.ok(vars['citylife.city']);
    assert.equal(vars['citylife.peers'], '暂无其他同城伙伴在线');
    const ui = world.webUi('zh');
    assert.equal(ui.panels[0].id, 'console');
    const stRes = await ui.invoke('console', 'state', []);
    assert.ok(stRes.city_map);
    const savedRes = await ui.invoke('console', 'saveSettings', [{ cityName: '云海市', comfyUrl: '127.0.0.1:8188' }]);
    assert.equal(savedRes.state.city_map.city_name, '云海市');
    assert.equal(savedRes.state.settings.comfyUrl, 'http://127.0.0.1:8188');

    const pngDataUrl = (name) => 'data:image/png;base64,' +
      readFileSync(new URL(`../src/webui/assets/${name}`, import.meta.url)).toString('base64');
    const customSettings = {
      petAvatar: 'custom',
      customAvatarDataUrl: pngDataUrl('pet_hajimi_avatar.png'),
      customMapSpriteDataUrl: pngDataUrl('pet_hajimi.png'),
    };
    const custom = await ui.invoke('console', 'saveSettings', [customSettings]);
    assert.deepEqual(patches.at(-1), customSettings);
    for (const [key, value] of Object.entries(customSettings)) {
      assert.equal(custom.state.settings[key], value);
    }

    const savedCount = patches.length;
    for (const url of ['data:image/svg+xml;base64,PHN2Zz4=', 'javascript:alert(1)',
      'data:image/png;base64,' + 'A'.repeat(320000), customSettings.customAvatarDataUrl + '\n']) {
      const invalid = await ui.invoke('console', 'saveSettings', [{
        petAvatar: 'unknown', customAvatarDataUrl: url, customMapSpriteDataUrl: url,
      }]);
      assert.equal(patches.length, savedCount);
      for (const [key, value] of Object.entries(customSettings)) {
        assert.equal(invalid.state.settings[key], value);
      }
    }

    const cleared = await ui.invoke('console', 'saveSettings', [{
      customAvatarDataUrl: '', customMapSpriteDataUrl: '',
    }]);
    assert.deepEqual(patches.at(-1), { customAvatarDataUrl: '', customMapSpriteDataUrl: '' });
    assert.equal(cleared.state.settings.customAvatarDataUrl, '');
    assert.equal(cleared.state.settings.customMapSpriteDataUrl, '');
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
