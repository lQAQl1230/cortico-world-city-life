import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { action, advance, GAME_LIBRARY, partnerGame, recordSharedGame, scoreGame, view } from '../src/virtual_pc.ts';
import { CityLifeEngine } from '../src/engine.ts';
import { CITY_LIFE_DEFAULTS } from '../src/config.ts';
import { advancePartners } from '../src/partners.ts';

function context(overrides = {}) {
  return {
    now: new Date('2026-12-21T10:00:00+08:00'), day: '2026-12-21', hour: 10, minute: 0,
    id: 'pet-a', name: '小伴', city: '星海湾', hubRoot: '', room: 'test', balance: 100,
    busy: false, home: true, rain: false, tempSwing: 0, mood: 'neutral', care: false,
    enabled: true, healthEnabled: false, socialEnabled: false, pay: () => false,
    emit: () => {}, commit: () => {}, ...overrides,
  };
}

test('defaults stay quiet and do not spend the wallet', () => {
  const state = {};
  const c = context();
  assert.equal(view(state).auto, false);
  assert.equal(view(state).enabled, true);
  assert.equal(advance(state, c), null);
  assert.equal(state.computer.session, null);
  assert.equal(state.computer.starts, 0);
  assert.equal(c.balance, 100);
});

test('manual games require an enabled home leisure window', () => {
  const state = {};
  assert.throws(() => action(state, context({ home: false }), 'play', 'beat'), /只在家中空闲/);
  assert.throws(() => action(state, context({ busy: true }), 'play', 'beat'), /只在家中空闲/);
  assert.throws(() => action(state, context({ enabled: false }), 'play', 'beat'), /关闭/);
  assert.throws(() => action(state, context(), 'play', 'unknown'), /不存在/);
  action(state, context(), 'play', 'beat');
  assert.equal(view(state).active.game, 'beat');
});

test('deterministic six minute round saves independently without game downloads', () => {
  const state = {};
  const c = context();
  action(state, c, 'play', 'beacon');
  c.now = new Date(c.now.getTime() + 180_000);
  assert.equal(advance(state, c), null);
  c.now = new Date(c.now.getTime() + 180_000);
  const result = advance(state, c);
  assert.equal(result.game, 'beacon');
  assert.equal(GAME_LIBRARY[result.game].title, '星港信标');
  assert.equal(view(state).active, null);
  assert.deepEqual(view(state).games.find((g) => g.key === 'beacon').save,
    { rounds: 1, wins: Number(result.won), best: result.score });
  assert.equal(view(state).history.length, 1);
});

test('missed ticks and leaving home interrupt without granting progress', () => {
  const state = {};
  const c = context();
  action(state, c, 'play', 'garden');
  c.now = new Date(c.now.getTime() + 8 * 60_000);
  assert.equal(advance(state, c), null);
  assert.equal(view(state).active, null);
  assert.equal(view(state).games.find((g) => g.key === 'garden').save.rounds, 0);
  action(state, c, 'play', 'garden');
  c.now = new Date(c.now.getTime() + 180_000);
  assert.equal(advance(state, context({ ...c, now: c.now, home: false })), null);
  assert.equal(view(state).active, null);
});

test('auto play is opt-in, respects the daily cap and stops when disabled', () => {
  const state = {};
  const c = context();
  action(state, c, 'auto', true);
  assert.equal(view(state).auto, true);
  advance(state, c);
  assert.ok(view(state).active);
  action(state, c, 'power', false);
  assert.equal(view(state).active, null);
  assert.equal(view(state).auto, true);
  assert.equal(advance(state, c), null);
});

test('the daily cap counts starts and reset clears only local game records', () => {
  const state = {};
  const c = context();
  action(state, c, 'play', 'garden');
  action(state, c, 'stop');
  action(state, c, 'play', 'beat');
  action(state, c, 'stop');
  assert.throws(() => action(state, c, 'play', 'beacon'), /次数已达上限/);
  action(state, c, 'reset');
  assert.equal(view(state).starts, 0);
  assert.equal(view(state).games.find((g) => g.key === 'garden').save.rounds, 0);
});

test('the daily game limit rolls over on the first action after midnight', () => {
  const state = { computer: { day: '2026-12-20', starts: 2 } };
  const next = context({ now: new Date('2026-12-21T10:00:00+08:00'), day: '2026-12-21' });
  action(state, next, 'play', 'garden');
  assert.equal(view(state).starts, 1);
  assert.equal(view(state).active.game, 'garden');
});

test('mood link defaults off and only affects a finished session when enabled', () => {
  const state = {};
  assert.equal(view(state).moodLink, false);
  action(state, context(), 'mood', true);
  assert.equal(view(state).moodLink, true);
  assert.throws(() => action(state, context(), 'mood', 'yes'), /无效/);
});

test('existing shared game invitations use the same selected title', () => {
  const state = { computer: { enabled: true, share: true, favorite: 'beat' }, assets: [] };
  assert.equal(partnerGame(state, '2026-12-21'), '雨巷节拍');
  assert.equal(partnerGame({ computer: { enabled: false, favorite: 'beat' }, assets: [] }), '');
  assert.equal(partnerGame({ computer: { enabled: true, share: false, favorite: 'beat' }, assets: [] }), '');
  assert.equal(partnerGame({ assets: [{ name: '游戏机' }] }), '游戏机');
});

test('round scoring is repeatable with bounded output', () => {
  assert.deepEqual(scoreGame('stable-seed', 3), scoreGame('stable-seed', 3));
  const result = scoreGame('stable-seed', 1000);
  assert.ok(result.score >= 0 && result.score <= 100);
});

test('shared game completion stores an independent result and observes the same daily limit', () => {
  const state = { computer: { enabled: true, share: true, favorite: 'beat' } };
  const c = context();
  const first = recordSharedGame(state, c, GAME_LIBRARY.beat.title, 'invite-1');
  assert.ok(first);
  assert.equal(view(state).starts, 1);
  assert.equal(view(state).games.find((g) => g.key === 'beat').save.rounds, 1);
  recordSharedGame(state, c, GAME_LIBRARY.beat.title, 'invite-2');
  assert.equal(view(state).starts, 2);
  assert.equal(partnerGame(state, c.day), '');
  assert.equal(recordSharedGame(state, c, GAME_LIBRARY.beat.title, 'invite-3'), null);
});

test('same-title game sharing uses Coopanion invite acceptance, cross-instance history and no wallet fee', () => {
  const root = mkdtempSync(join(tmpdir(), 'citylife-shared-pc-'));
  const room = 'test-room';
  const directory = resolve(root, room, 'partners-v210');
  const identity = process.platform === 'win32' ? directory.toLowerCase() : directory;
  const key = createHash('sha256').update(identity).digest('hex');
  const local = (other) => ({ receipts: {}, counters: {}, relations: { [other]: 100 }, events: [], gifts: [], active: { text: '', until: 0 } });
  const stateA = { assets: [], computer: { enabled: true, share: false, favorite: 'beat' },
    social: { partners_v210: { version: 1, rooms: { [key]: local('pet-b') } } } };
  const stateB = { assets: [], computer: { enabled: true, share: false, favorite: 'beat' },
    social: { partners_v210: { version: 1, rooms: { [key]: local('pet-a') } } } };
  const start = Date.parse('2026-06-01T00:00:00Z');
  const makeContext = (id, name, at) => {
    const minutes = 480 + Math.round((at.getTime() - start) / 60_000);
    return { ...context({ now: at, day: '2026-06-01', hour: Math.floor(minutes / 60), minute: minutes % 60,
      id, name, hubRoot: root, room, enabled: true, socialEnabled: true, balance: 100, mood: 'positive' }),
      pay: () => { paid += 1; return true; }, commit: () => {} };
  };
  let paid = 0;
  try {
    const at = new Date(start);
    advancePartners(stateA, makeContext('pet-a', '哈基米', at));
    advancePartners(stateB, makeContext('pet-b', '澜', at));
    stateA.computer.share = true;
    stateB.computer.share = true;
    let complete = false;
    for (let index = 1; index < 50 && !complete; index++) {
      const now = new Date(start + index * 180_000);
      advancePartners(stateA, makeContext('pet-a', '哈基米', now));
      advancePartners(stateB, makeContext('pet-b', '澜', now));
      const eventsA = stateA.social.partners_v210.rooms[key].events;
      const eventsB = stateB.social.partners_v210.rooms[key].events;
      complete = eventsA.some((event) => event.kind === 'game' && event.status === 'success')
        && eventsB.some((event) => event.kind === 'game' && event.status === 'success');
    }
    assert.equal(complete, true);
    assert.equal(view(stateA).games.find((g) => g.key === 'beat').save.rounds, 1);
    assert.equal(view(stateB).games.find((g) => g.key === 'beat').save.rounds, 1);
    assert.equal(view(stateA).games.find((g) => g.key === 'garden').save.rounds, 0);
    assert.equal(view(stateB).games.find((g) => g.key === 'garden').save.rounds, 0);
    assert.equal(paid, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('panel actions persist through an engine restart and never touch the wallet', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-21T10:00:00+08:00') });
  const root = mkdtempSync(join(tmpdir(), 'citylife-pc-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = { ...CITY_LIFE_DEFAULTS, enableDailyLife: true, enableAiAutonomy: true };
  const make = () => new CityLifeEngine(root, () => config, 'Asia/Shanghai', { sharedHubDir: join(root, 'hub') });
  const engine = make();
  const before = engine.getStateSnapshot().wallet.balance;
  const started = engine.computerAction('play', 'beat');
  assert.equal(started.dailyLife.computer.active.game, 'beat');
  assert.equal(started.wallet.balance, before);
  engine.computerAction('auto', true);
  engine.computerAction('mood', true);
  const after = make().getStateSnapshot();
  assert.equal(after.dailyLife.computer.auto, true);
  assert.equal(after.dailyLife.computer.moodLink, true);
  assert.equal(after.dailyLife.computer.active.game, 'beat');
  const raw = JSON.parse(readFileSync(join(root, 'city-life-state.json'), 'utf8'));
  assert.equal(raw.living.computer.session.game, 'beat');
  assert.equal(raw.wallet.balance, before);
});

test('manual virtual games progress when autonomous city decisions are disabled', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-21T10:00:00+08:00') });
  const root = mkdtempSync(join(tmpdir(), 'citylife-manual-pc-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const config = { ...CITY_LIFE_DEFAULTS, enableDailyLife: true, enableAiAutonomy: false };
  const engine = new CityLifeEngine(root, () => config, 'Asia/Shanghai', { sharedHubDir: join(root, 'hub') });
  const balance = engine.getStateSnapshot().wallet.balance;
  engine.computerAction('play', 'garden');
  await engine.livingTick(new Date('2026-12-21T10:03:00+08:00'));
  await engine.livingTick(new Date('2026-12-21T10:06:00+08:00'));
  const state = engine.getStateSnapshot();
  assert.equal(state.dailyLife.computer.active, null);
  assert.equal(state.dailyLife.computer.games.find((g) => g.key === 'garden').save.rounds, 1);
  assert.equal(state.wallet.balance, balance);
});
