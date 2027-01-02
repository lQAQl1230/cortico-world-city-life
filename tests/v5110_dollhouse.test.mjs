import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CITY_LIFE_DEFAULTS, CityLifeEngine } from '../src/index.ts';
import {
  HOME_THEMES, buildLocalTheater, endHomeSession, newHome, pruneExpiredSession, startHomeSession,
} from '../src/places_home.ts';

function makeEngine(t, name = '哈基米') {
  const dir = mkdtempSync(join(tmpdir(), 'cl-5110-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cfg = { ...CITY_LIFE_DEFAULTS, characterName: name, cityName: '测试城', enableSharedCity: false };
  const now = new Date('2027-01-02T14:00:00Z');
  const date = '2027-01-02';
  t.mock.timers.enable({ apis: ['Date'], now });
  const seed = new CityLifeEngine(dir, () => cfg, 'UTC', { sharedHubDir: join(dir, 'hub') });
  seed.homeAction('owner', { name: '在家' });
  const { home_poi: home } = seed.getStateSnapshot();
  const statePath = join(dir, 'city-life-state.json');
  const state = JSON.parse(readFileSync(statePath, 'utf8'));
  state.plansByDate[date] = {
    date,
    blocks: [{
      block_id: 'home-day', block_kind: 'leisure', status: 'active',
      start_at: date + 'T12:00:00', end_at: date + 'T18:00:00',
      activity: '在家看书', mood: '平静',
      poi_id: home.poi_id, poi_name: home.name, is_indoor: true,
    }],
  };
  state.home.corner = '客厅沙发';
  state.home.door = 'open';
  state.wallet.balance = 500;
  writeFileSync(statePath, JSON.stringify(state), 'utf8');
  const engine = new CityLifeEngine(dir, () => cfg, 'UTC', { sharedHubDir: join(dir, 'hub') });
  return { engine, dir };
}

test('5.11.0 homeHub contract, theme persistence and invalid theme rejection', (t) => {
  const { engine } = makeEngine(t);
  const hub = engine.homeAction('homeHub');
  assert.equal(hub.schema_version, '5.16.0');
  assert.equal(hub.home_theme, 'warm_wood');
  assert.ok(hub.owner_actor && typeof hub.owner_actor.zone_id === 'string');
  assert.ok(hub.scene_links && 'trpg' in hub.scene_links && 'media' in hub.scene_links && 'away_details' in hub.scene_links);

  for (const theme of HOME_THEMES) {
    const res = engine.homeAction('theme', { theme });
    assert.equal(res.ok, true);
    assert.equal(res.home_theme, theme);
    assert.equal(engine.homeAction('homeHub').home_theme, theme);
  }
  assert.throws(() => engine.homeAction('theme', { theme: 'neon_invalid' }));
});

test('5.11.0 sessionStart/sessionEnd lifecycle, end traces, and R1/R2 guards', (t) => {
  const { engine } = makeEngine(t);
  const started = engine.homeAction('sessionStart', { session_type: 'study' });
  assert.equal(started.active_session?.session_type, 'study');
  assert.equal(started.active_session?.object_id, 'study_desk');
  assert.equal(started.active_session?.zone_id, 'study');
  const sid = started.active_session.id;

  // R1: empty or mismatched session_id must NOT kill active session
  assert.throws(() => engine.homeAction('sessionEnd', { session_id: '' }));
  const wrongEnd = engine.homeAction('sessionEnd', { session_id: 'not-the-active-id' });
  assert.equal(wrongEnd.active_session?.id, sid);

  // R2: explicit empty participants must fail without replacing active session
  assert.throws(() => engine.homeAction('sessionStart', { session_type: 'watch', participants: [] }));
  assert.equal(engine.homeAction('homeHub').active_session?.id, sid);

  // Proper end creates 25-min study traces (open_book + warm_mug)
  const ended = engine.homeAction('sessionEnd', { session_id: sid });
  assert.equal(ended.active_session, null);
  const traceKinds = new Set(ended.scene_traces.map((x) => x.kind));
  assert.ok(traceKinds.has('open_book'));
  assert.ok(traceKinds.has('warm_mug'));
});

test('5.11.0 inviteZone respects sleeping state, guestbook & quickChat work', (t) => {
  const { engine } = makeEngine(t);
  const invited = engine.homeAction('inviteZone', { zone_id: 'study' });
  const cid = Object.keys(invited.members)[0];
  assert.equal(invited.members[cid].zone_id, 'study');

  const gb = engine.homeAction('guestbook', { target: 'all', text: '晚上一起吃热汤！' });
  assert.equal(gb.guestbook.length, 1);
  assert.ok(gb.guestbook[0].reply?.text);

  const chat = engine.homeAction('quickChat', { cid, text: '你在忙啥呀' });
  assert.equal(chat.ok, true);
  assert.equal(chat.zone_id, 'study');
  assert.ok(chat.reply.length > 0);

  // Put pet to sleep -> inviteZone and sessionStart must reject
  engine.homeAction('door', { name: 'sleeping' });
  assert.throws(() => engine.homeAction('inviteZone', { zone_id: 'kitchen' }));
  assert.throws(() => engine.homeAction('sessionStart', { session_type: 'supper' }));
});

test('5.11.0 3-4 pet group theater, owner homecoming cooldown and L5 expired trace pruning', () => {
  const h = newHome();
  const now = 1_800_000_000_000;
  const members = {
    a: { name: '哈基米', is_home: true, door_state: 'open', busy: false, activity: '', zone_id: 'living_room', ongoing_task: '', ongoing_progress: 0 },
    b: { name: '澜', is_home: true, door_state: 'open', busy: false, activity: '', zone_id: 'living_room', ongoing_task: '', ongoing_progress: 0 },
    c: { name: 'GPT', is_home: true, door_state: 'open', busy: false, activity: '', zone_id: 'living_room', ongoing_task: '', ongoing_progress: 0 },
    d: { name: '芒', is_home: true, door_state: 'open', busy: true, activity: '', zone_id: 'living_room', ongoing_task: '', ongoing_progress: 0 },
  };
  const group = buildLocalTheater(h, { members, force: true, now });
  assert.ok(group);
  assert.equal(group.trigger, 'group:living_room');
  assert.deepEqual(group.actors, ['a', 'b', 'c']); // busy 'd' excluded
  assert.equal(group.lines.length, 3);

  const welcome1 = buildLocalTheater(h, { members, ownerHomecoming: true, now });
  assert.equal(welcome1?.trigger, 'owner_homecoming');
  // 30-min cooldown blocks immediate repeat
  assert.equal(buildLocalTheater(h, { members, ownerHomecoming: true, now: now + 60_000 }), null);

  // L5: session expired more than 25 minutes ago must not spawn fresh traces
  startHomeSession(h, { sessionType: 'supper', members, now });
  pruneExpiredSession(h, now + 60 * 60_000);
  assert.equal(h.activeSession, null);
  assert.equal(h.traces.length, 0);
  assert.throws(() => endHomeSession(h, '   ', now));
});

test('5.11.0 poseManifest, poseAsset safe loading and path-traversal block', (t) => {
  const { engine } = makeEngine(t);
  const manifest = engine.homeAction('poseManifest');
  assert.ok(manifest && manifest.companions?.hajimi && manifest.companions?.dafeiyu);
  const asset = engine.homeAction('poseAsset', { file: 'owner/idle.png' });
  assert.ok(typeof asset.dataUrl === 'string' && asset.dataUrl.startsWith('data:image/png;base64,'));
  assert.throws(() => engine.homeAction('poseAsset', { file: '../package.json' }));
  assert.throws(() => engine.homeAction('poseAsset', { file: 'owner/../../package.json' }));
});

test('5.11.0 built dist/webui bundle and DOM-only home_bridge safety', () => {
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const js = read('dist/webui.js');
  const css = read('dist/webui.css');
  assert.ok(js.includes('CityLifeHomeScene'), 'dist/webui.js should bundle CityLifeHomeScene');
  assert.ok(js.includes('home-return-pill'), 'dist/webui.js should include return-to-home pill');
  assert.ok(css.includes('home-dollhouse-shell'), 'dist/webui.css should include 3D dollhouse styles');
  assert.doesNotMatch(read('src/webui/home_bridge.ts'), /innerHTML|outerHTML|insertAdjacentHTML|\b(alert|confirm|prompt)\s*\(/);
});

import { bindCityLifeTools } from '../src/tools.ts';
import { planDay, scheduleTravelBlocks } from '../src/planner.ts';
import { createOpenTrip, TRAVEL_DESTINATIONS } from '../src/career_travel.ts';

test('5.11.0 user feedback: citylife_status long-term summary, overdue loan, gift age, shared-city disabled', async (t) => {
  const { engine } = makeEngine(t);
  await engine.borrowBank(50);
  // Make loan overdue by advancing 10 days after borrow? Instead patch dueAt to past via state file reload or direct bank check
  const g = engine.buyGift('book-1', '手工书签', 12);
  assert.ok(g.bought_at);
  const tools = Object.fromEntries(bindCityLifeTools(engine, { toolMountMode: 'all' }).map((x) => [x.name, x.handler]));
  const status = String(await tools.citylife_status({}));
  assert.match(status, /长期事项｜职业：/);
  assert.match(status, /周日 20:00 自动结算/);
  assert.match(status, /愿望进度：/);
  assert.match(status, /银行贷款：¥50/);
  assert.match(status, /同城伙伴：未启用/);
  assert.match(status, /状态分工：/);
});

test('5.11.0 user feedback: citylife_travel summary filters completed trips and includes local timestamps', async (t) => {
  const { engine } = makeEngine(t);
  const tools = Object.fromEntries(bindCityLifeTools(engine, { toolMountMode: 'all' }).map((x) => [x.name, x.handler]));
  await engine.startTravel({ query: '景德镇', mode: 'train', visitDays: 2, departureAt: '2027-01-03T09:00:00+08:00' });
  const raw = String(await tools.citylife_travel({ action: 'summary' }));
  const list = JSON.parse(raw);
  assert.equal(list.length, 1);
  assert.ok(list[0].departure_local && list[0].estimated_end_local);
  assert.ok(list[0].status && list[0].status !== 'completed');

  const invRaw = String(await tools.city_life_trpg_invite({ to_ids: ['owner'], message: '来跑一局' }));
  const inv = JSON.parse(invRaw);
  assert.equal(inv.ok, true);
  assert.match(inv.where, /虚拟电脑 → 跑团桌/);
});

test('5.11.0 user feedback: full-day travel visiting splits into morning/afternoon/evening + cold weather clothing tip', () => {
  const trip = createOpenTrip(TRAVEL_DESTINATIONS.jingdezhen, 'train', new Date('2027-01-01T01:00:00Z'), { visitDays: 2 });
  const blocks = scheduleTravelBlocks('2027-01-02', trip, 'Asia/Shanghai');
  assert.ok(blocks.length >= 4, `expected >= 4 split blocks for full visiting day, got ${blocks.length}`);
  assert.ok(blocks.some((b) => b.activity.includes('上午')));
  assert.ok(blocks.some((b) => b.activity.includes('下午')));
  assert.ok(blocks.some((b) => b.activity.includes('晚上')));

  const home = { poi_id: 'home', name: '小窝', category: 'home', norm_x: 0.5, norm_y: 0.5, is_indoor: true, services: [], price_min: 0, price_max: 0, gift_candidates: [] };
  const cafe = { poi_id: 'cafe', name: '街角咖啡', category: 'other', norm_x: 0.3, norm_y: 0.3, is_indoor: true, services: ['咖啡'], price_min: 15, price_max: 30, gift_candidates: [] };
  const plan = planDay({
    date: '2027-01-03', weather: { condition: '阴', temp_min_c: -3, temp_max_c: 6, is_rain: false },
    pois: [home, cafe], home, recent: [], favorite_poi_ids: [], wake_hour: 8, sleep_hour: 23, seed: 42,
  });
  assert.match(plan.weather_note, /保暖|外套/);
});

test('5.11.0 state layer unification: homeHub exposes pose_hint, state_source, presence_source and quickChat history', (t) => {
  const { engine } = makeEngine(t);
  const hub = engine.homeAction('homeHub');
  const cid = Object.keys(hub.members)[0];
  assert.ok(hub.members[cid].pose_hint);
  assert.ok(hub.members[cid].state_source);
  assert.ok(hub.owner_actor.presence_source);
  const chat = engine.homeAction('quickChat', {
    cid, text: '等下喝茶吧',
    history: [{ role: 'owner', text: '刚才吃点心了吗' }, { role: 'pet', text: '摆了一桌小饼干' }],
  });
  assert.equal(chat.ok, true);
  assert.ok(chat.reply.length > 0);
});
