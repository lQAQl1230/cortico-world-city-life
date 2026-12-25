import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CITY_LIFE_DEFAULTS, cityLifeConfigGroups } from '../src/config.ts';
import { CityLifeEngine } from '../src/engine.ts';
import { CityLifeWorld } from '../src/world.ts';
import { parseTencentQuotes, computeSleepState } from '../src/digital_v5.ts';

function makeHarness() {
  const dir = mkdtempSync(join(tmpdir(), 'coop-city-v500-'));
  const cfg = { ...CITY_LIFE_DEFAULTS };
  const engine = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
  const world = new CityLifeWorld({ dataDir: dir, timezone: 'Asia/Shanghai', cfg, persist: (p) => Object.assign(cfg, p) });
  return { dir, cfg, engine, world, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test('v5.0 expands preset pet avatars from 3 to 4 including mang', async () => {
  const h = makeHarness();
  try {
    const groups = cityLifeConfigGroups();
    const avatarField = groups[0]?.schema?.properties?.['worlds.city-life.petAvatar'];
    assert.ok(avatarField?.enum?.includes('mang'), 'petAvatar enum includes mang');
    const res = await h.world.webUi('zh').invoke('console', 'saveSettings', [{ petAvatar: 'mang', characterName: '芒' }]);
    assert.equal(res.ok, true);
    assert.equal(res.state.settings.petAvatar, 'mang');
  } finally {
    h.cleanup();
  }
});

test('v5.0 sleep_state covers night_sleep, daytime nap wake_at, and top-level is_sleeping', () => {
  const h = makeHarness();
  try {
    const night = computeSleepState(new Date('2026-12-25T02:00:00+08:00'), 8, 23, null, '02:00');
    assert.equal(night.is_sleeping, true);
    assert.equal(night.phase, 'night_sleep');
    assert.equal(night.wake_at, '08:00');
    const nap = computeSleepState(new Date('2026-12-25T13:30:00+08:00'), 8, 23, { activity: '回卧室午休补觉', end_at: '2026-12-25T14:30:00' }, '13:30');
    assert.equal(nap.is_sleeping, true);
    assert.equal(nap.phase, 'nap');
    assert.equal(nap.wake_at, '14:30');
    const snap = h.engine.getStateSnapshot();
    assert.equal(typeof snap.is_sleeping, 'boolean');
    assert.equal(snap.is_sleeping, snap.sleep_state.is_sleeping);
  } finally {
    h.cleanup();
  }
});

test('v5.0 takeout, self-replenishing market, Steam store & WeGame explicit NPC fill', async () => {
  const h = makeHarness();
  try {
    h.engine.updateEconomy({ amount: 300 });
    const tOut = await h.engine.runDigitalV5('order_takeout', { item_id: 'latte' });
    assert.match(tOut.message, /热拿铁/);
    const mkt = await h.engine.runDigitalV5('refresh_market', {});
    assert.match(mkt.message, /7 天/);
    const snap1 = h.engine.getStateSnapshot();
    const target = snap1.digital_v5.store_catalog.find((g) => g.game_id === 'cat_cafe_tycoon');
    assert.ok(target && !target.owned);
    const bought = await h.engine.runDigitalV5('buy_game', { game_id: target.game_id, expected_price: target.final_price });
    assert.match(bought.message, /喵呜夜宵馆/);
    const played = await h.engine.runDigitalV5('play_game', { game_id: target.game_id });
    assert.match(played.message, /进度/);
    const lobby = await h.engine.runDigitalV5('play_online', { game_id: 'star_rift', with_peers: false });
    assert.ok(lobby.result.teammates.every((t) => t.is_npc && t.name.includes('本地NPC')));
  } finally {
    h.cleanup();
  }
});

test('v5.0 paper stocks enforce opt-in online quotes, 20%/35% caps, idempotency, and day-latched loss lock', async () => {
  const h = makeHarness();
  try {
    h.engine.updateEconomy({ amount: 500 });
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 50, expected_price: 4.0 }));
    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: true });
    const now = new Date('2026-12-25T10:30:00+08:00');
    const mockRaw = 'v_sh510300="1~沪深300ETF~510300~4.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103000~0.05~1.27";';
    const ref = await h.engine.runDigitalV5('refresh_quotes', {}, { now, fetcher: async (iso) => parseTencentQuotes(mockRaw, iso) });
    assert.match(ref.message, /已同步 1 项/);
    const buy1 = await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 100, expected_price: 4.0, client_order_id: 'ord-1' }, { now });
    assert.match(buy1.message, /买入/);
    const buyDup = await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 100, expected_price: 4.0, client_order_id: 'ord-1' }, { now });
    assert.match(buyDup.message, /幂等忽略/);
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 250, expected_price: 4.0, client_order_id: 'ord-big' }, { now }), /风控上限/);
    const crashRaw = 'v_sh510300="1~沪深300ETF~510300~1.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225110000~-2.95~-74.68";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now, fetcher: async (iso) => parseTencentQuotes(crashRaw, iso) });
    const sold = await h.engine.runDigitalV5('sell_stock', { symbol: 'sh510300', sell_pct: 100, expected_price: 1.0, client_order_id: 'sell-1' }, { now });
    assert.match(sold.message, /卖出/);
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 20, expected_price: 1.0, client_order_id: 'ord-lock' }, { now }), /亏损红线/);
  } finally {
    h.cleanup();
  }
});

test('v5.0 covers early-morning planner sleep text, market wish RPCs, expected_price, client_order_id, and rebound-persistent loss lock', async () => {
  const h = makeHarness();
  try {
    const earlySleep = computeSleepState(new Date('2026-12-25T05:30:00+08:00'), 8, 23, { activity: '接着睡，养足精神再起床。', end_at: '2026-12-25T08:00:00' }, '05:30');
    assert.equal(earlySleep.is_sleeping, true);
    assert.equal(earlySleep.phase, 'night_sleep');

    h.engine.updateEconomy({ amount: 600 });
    const wishRes = await h.world.webUi('zh').invoke('console', 'digitalV5Action', [{
      action: 'add_wish',
      payload: { name: '浅蓝衬衫', kind: 'outfit', ref_price: 80, price_known: true, source_label: '市集' },
    }]);
    assert.equal(wishRes.ok, true);
    const wishId = wishRes.result.item_id;
    const acqRes = await h.world.webUi('zh').invoke('console', 'digitalV5Action', [{
      action: 'acquire_wish',
      payload: { item_id: wishId },
    }]);
    assert.equal(acqRes.ok, true);

    await assert.rejects(() => h.engine.runDigitalV5('buy_game', { game_id: 'cat_cafe_tycoon' }), /缺少确认价|变动/);
    const npcFallback = await h.engine.runDigitalV5('play_online', { game_id: 'star_rift', with_peers: true });
    assert.ok(npcFallback.result.teammates.every((t) => t.is_npc));

    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: true });
    const now = new Date('2026-12-25T10:30:00+08:00');
    const staleRaw = 'v_sh510300="1~沪深300ETF~510300~4.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261215103000~0.05~1.27";';
    assert.equal(Object.keys(parseTencentQuotes(staleRaw, now.toISOString())).length, 0);

    const freshRaw = 'v_sh510300="1~沪深300ETF~510300~4.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103000~0.05~1.27";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now, fetcher: async (iso) => parseTencentQuotes(freshRaw, iso) });
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 50, expected_price: 4.0 }, { now }), /client_order_id/);
    await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 120, expected_price: 4.0, client_order_id: 'c1' }, { now });
    await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 100, expected_price: 4.0, client_order_id: 'c2' }, { now });
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 80, expected_price: 4.0, client_order_id: 'c3' }, { now }), /风控上限/);

    const crashNow = new Date('2026-12-25T11:05:00+08:00');
    const crashRaw = 'v_sh510300="1~沪深300ETF~510300~1.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225110000~-2.95~-74.68";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: crashNow, fetcher: async (iso) => parseTencentQuotes(crashRaw, iso) });
    const reboundNow = new Date('2026-12-25T14:05:00+08:00');
    const reboundRaw = 'v_sh510300="1~沪深300ETF~510300~4.500~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225140000~0.55~13.92";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: reboundNow, fetcher: async (iso) => parseTencentQuotes(reboundRaw, iso) });
    const reloaded = new CityLifeEngine(h.dir, () => h.cfg, 'Asia/Shanghai', { sharedHubDir: join(h.dir, 'hub') });
    await assert.rejects(() => reloaded.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 20, expected_price: 4.5, client_order_id: 'after-rebound' }, { now: reboundNow }), /亏损红线/);
  } finally {
    h.cleanup();
  }
});

test('v5.0 guards against partial-quote false loss lock, offline quote reuse, and forged accepted_peers', async () => {
  const h = makeHarness();
  try {
    h.engine.updateEconomy({ amount: 1000 });
    const forged = await h.engine.runDigitalV5('play_online', { game_id: 'star_rift', with_peers: true, accepted_peers: ['大肥鱼'] });
    assert.ok(forged.result.teammates.every((t) => t.is_npc));

    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: true });
    const now1 = new Date('2026-12-25T10:30:00+08:00');
    const q1 = 'v_sh510300="1~沪深300ETF~510300~4.000~3.950~3.960~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103000~0.05~1.27";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: now1, fetcher: async (iso) => parseTencentQuotes(q1, iso) });
    await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 200, expected_price: 4.0, client_order_id: 'p1' }, { now: now1 });
    // Quote batch missing held symbol sh510300 must NOT falsely trigger loss lock
    const qMissing = 'v_sz159915="1~创业板ETF~159915~2.000~1.980~1.990~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103500~0.02~1.01";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: now1, fetcher: async (iso) => parseTencentQuotes(qMissing, iso) });
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: now1, fetcher: async (iso) => parseTencentQuotes(q1, iso) });
    const snapOk = h.engine.getStateSnapshot();
    assert.equal(snapOk.digital_v5.risk.loss_locked, false);

    // Toggling offline clears quote cache so re-enabling cannot trade stale quotes
    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: false });
    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: true });
    await assert.rejects(() => h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 20, expected_price: 4.0, client_order_id: 'stale-reopen' }, { now: now1 }), /行情未更新/);
  } finally {
    h.cleanup();
  }
});

test('v5.0 cross-day partial quote + sell A before B refresh keeps per-position baseline isolated from historical loss', async () => {
  const h = makeHarness();
  try {
    h.engine.updateEconomy({ amount: 1000 });
    await h.engine.runDigitalV5('update_autonomy', { online_stocks_enabled: true });
    const day1 = new Date('2026-12-25T10:30:00+08:00');
    const qDay1 = [
      'v_sh510300="1~沪深300ETF~510300~4.000~4.000~4.000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103000~0.00~0.00";',
      'v_sz159915="1~创业板ETF~159915~2.000~2.000~2.000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261225103000~0.00~0.00";',
    ].join('\n');
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: day1, fetcher: async (iso) => parseTencentQuotes(qDay1, iso) });
    await h.engine.runDigitalV5('buy_stock', { symbol: 'sh510300', amount: 100, expected_price: 4.0, client_order_id: 'd1-a' }, { now: day1 });
    await h.engine.runDigitalV5('buy_stock', { symbol: 'sz159915', amount: 180, expected_price: 2.0, client_order_id: 'd1-b' }, { now: day1 });

    // Day 2: first batch only has A (at 4.0), misses B (which dropped overnight to 0.5). Sell A first, then refresh B.
    const day2 = new Date('2026-12-26T10:30:00+08:00');
    const qDay2OnlyA = 'v_sh510300="1~沪深300ETF~510300~4.000~4.000~4.000~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261226103000~0.00~0.00";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: day2, fetcher: async (iso) => parseTencentQuotes(qDay2OnlyA, iso) });
    await h.engine.runDigitalV5('sell_stock', { symbol: 'sh510300', sell_pct: 100, expected_price: 4.0, client_order_id: 'd2-sell-a' }, { now: day2 });

    const qDay2B = 'v_sz159915="1~创业板ETF~159915~0.500~2.000~0.500~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~0~20261226103500~-1.50~-75.00";';
    await h.engine.runDigitalV5('refresh_quotes', {}, { now: day2, fetcher: async (iso) => parseTencentQuotes(qDay2B, iso) });
    const snap = h.engine.getStateSnapshot();
    // Overnight historical drop on B establishes B's day-2 baseline (0.5) and must NOT trigger a false day-2 loss lock
    assert.equal(snap.digital_v5.risk.loss_locked, false);
  } finally {
    h.cleanup();
  }
});

test('v5.0.2 statutory holiday day-off skips work shifts on normal Chinese public holidays', async () => {
  const { statutoryHolidayFor, isStatutoryHoliday } = await import('../src/festivals.ts');
  assert.equal(statutoryHolidayFor('2026-02-16')?.name, '春节假期');
  assert.equal(statutoryHolidayFor('2026-02-16')?.total_days, 8);
  assert.equal(statutoryHolidayFor('2026-10-01')?.name, '国庆假期');
  assert.equal(statutoryHolidayFor('2026-05-01')?.total_days, 5);
  assert.equal(isStatutoryHoliday('2026-12-25'), false);

  const h = makeHarness();
  try {
    // 2026-10-01 (Thursday, National Day) -> no work block scheduled
    const holidayPlan = await h.engine.generatePlan('2026-10-01', { runAutonomy: false });
    assert.equal(holidayPlan.blocks.some((b) => b.block_kind === 'work'), false);
    // 2026-12-25 (Friday, Christmas, not a statutory day off) -> normal work block scheduled
    const xmasPlan = await h.engine.generatePlan('2026-12-25', { runAutonomy: false });
    assert.equal(xmasPlan.blocks.some((b) => b.block_kind === 'work'), true);
    // Disabling holidayDayOff restores work block on 2026-10-01
    h.engine.saveFestivals({ enabled: true, builtins: true, holidayDayOff: false, events: [] });
    const workOnHoliday = await h.engine.generatePlan('2026-10-01', { runAutonomy: false });
    assert.equal(workOnHoliday.blocks.some((b) => b.block_kind === 'work'), true);
  } finally {
    h.cleanup();
  }
});
