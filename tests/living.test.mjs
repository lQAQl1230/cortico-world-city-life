import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CITY_LIFE_DEFAULTS, CityLifeEngine } from '../src/index.ts';

const DAY = '2026-06-01';
const START = Date.parse(`${DAY}T09:00:00Z`);
const DAY_MS = 86_400_000;
const BRIDGE = Symbol.for('cortico.worlds.emotionMemory.v1');

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'city-life-living-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  t.mock.timers.enable({ apis: ['Date'], now: START });

  const descriptor = Object.getOwnPropertyDescriptor(globalThis, BRIDGE);
  Object.defineProperty(globalThis, BRIDGE, {
    configurable: true,
    writable: true,
    value: { applyLifeEvent: t.mock.fn() },
  });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, BRIDGE, descriptor);
    else delete globalThis[BRIDGE];
  });

  // Any accidental service access fails locally instead of reaching a real service.
  if (typeof globalThis.fetch === 'function') {
    t.mock.method(globalThis, 'fetch', async () => {
      throw new Error('living.test.mjs forbids external fetch');
    });
  }

  const hub = join(root, 'hub');
  let sequence = 0;

  function companion({
    balance = 25,
    config = {},
    living = {},
  } = {}) {
    const name = `生活测试伙伴${++sequence}`;
    const directory = join(root, `companion-${sequence}`);
    const file = join(directory, 'city-life-state.json');
    const cfg = {
      ...CITY_LIFE_DEFAULTS,
      characterName: name,
      cityName: '生活集成测试市',
      sharedRoomId: 'living-integration',
      enableDailyLife: true,
      enableAiAutonomy: true,
      enableHealth: false,
      enableSocial: false,
      enableSharedCity: true,
      ...config,
    };

    const read = () => JSON.parse(readFileSync(file, 'utf8'));

    function open() {
      const engine = new CityLifeEngine(
        directory,
        () => cfg,
        'UTC',
        { sharedHubDir: hub },
      );
      // Replace the asynchronous service boundary while retaining real tick logic.
      t.mock.method(engine, 'moodHint', async () => '');
      return engine;
    }

    const seed = open();
    seed.getStateSnapshot();
    seed.save();
    const saved = read();
    saved.wallet.balance = balance;
    saved.plansByDate = {
      [DAY]: { date: DAY, blocks: [] },
    };
    saved.living = {
      day: DAY,
      last_tick: new Date(START).toISOString(),
      fullness: 10,
      seen: [],
      meals_today: 0,
      snacks_today: 0,
      assets: [],
      wish: {},
      favorites: [],
      recent_foods: [],
      life_events: [],
      health: {
        sick: false,
        label: '',
        recovery: 100,
        last_day: DAY,
        care_day: '',
        positive_day: '',
      },
      ...living,
    };
    writeFileSync(file, JSON.stringify(saved), 'utf8');

    return {
      cfg,
      file,
      read,
      open,
      engine: open(),
    };
  }

  async function tick(engine, at = START, care = false) {
    t.mock.timers.setTime(at);
    await engine.livingTick(new Date(at), care);
  }

  return { companion, tick };
}

test('real living tick charges one meal once across repeated ticks and restart', async (t) => {
  const { companion, tick } = fixture(t);
  const pet = companion();

  await tick(pet.engine);
  const first = pet.read();
  const firstView = pet.engine.getStateSnapshot().dailyLife;

  assert.equal(firstView.meals_today, 1);
  assert.equal(firstView.events.filter((event) => event.kind === 'meal').length, 1);
  assert.ok(firstView.today_cost > 0);
  assert.ok(first.wallet.balance >= 0);
  assert.equal(first.wallet.balance, 25 - firstView.today_cost);
  assert.equal(first.living.seen.filter((slot) => slot === 'breakfast').length, 1);

  await tick(pet.engine);
  assert.deepEqual(pet.read(), first);

  const reopened = pet.open();
  await tick(reopened);
  assert.deepEqual(pet.read(), first);
  assert.deepEqual(reopened.getStateSnapshot().dailyLife, firstView);

  await tick(reopened, START + 60_000);
  const later = pet.read();
  assert.deepEqual(later.wallet, first.wallet);
  assert.equal(later.living.meals_today, 1);
  assert.equal(
    later.living.life_events.filter((event) => event.kind === 'meal').length,
    1,
  );
  assert.ok(later.living.fullness < first.living.fullness);

  const afterMinute = pet.read();
  await tick(reopened, START + 60_000);
  assert.deepEqual(pet.read(), afterMinute);
});

test('health recovery, real care and positive mood have independent daily limits', async (t) => {
  const { companion, tick } = fixture(t);
  const pet = companion({
    balance: 0,
    config: { enableHealth: true },
    living: {
      health: {
        sick: true,
        label: '轻微感冒',
        recovery: 40,
        last_day: '2026-05-31',
        care_day: '',
        positive_day: '',
      },
    },
  });

  await tick(pet.engine);
  assert.equal(pet.read().living.health.recovery, 65);
  assert.equal(pet.read().living.health.last_day, DAY);

  await tick(pet.engine);
  assert.equal(pet.read().living.health.recovery, 65);

  const beforeCare = pet.read();
  await tick(pet.engine, START, true);
  const cared = pet.read();
  assert.equal(cared.living.health.recovery, 75);
  assert.equal(cared.living.health.care_day, DAY);
  assert.equal(cared.living.health.positive_day, '');
  assert.deepEqual(cared.wallet, beforeCare.wallet);
  assert.equal(cared.living.meals_today, beforeCare.living.meals_today);
  assert.equal(cared.living.snacks_today, beforeCare.living.snacks_today);

  await tick(pet.engine, START, true);
  assert.deepEqual(pet.read(), cared);

  const reopened = pet.open();
  reopened.moodHint = async () => '开心';
  await tick(reopened);
  const positive = pet.read();
  assert.equal(positive.living.health.recovery, 80);
  assert.equal(positive.living.health.positive_day, DAY);

  await tick(reopened);
  await tick(reopened, START, true);
  assert.deepEqual(pet.read(), positive);

  pet.cfg.enableHealth = false;
  await tick(reopened);
  const disabled = reopened.getStateSnapshot().dailyLife;
  assert.equal(disabled.health_enabled, false);
  assert.deepEqual(disabled.health, {
    sick: false,
    label: '',
    recovery: 100,
  });
  assert.equal(pet.read().living.health.sick, false);

  const afterDisable = pet.read();
  await tick(reopened, START, true);
  assert.deepEqual(pet.read(), afterDisable);
});

test('care does not accelerate recovery during an active work commitment', async (t) => {
  const { companion, tick } = fixture(t);
  const pet = companion({
    balance: 0,
    config: { enableHealth: true },
    living: {
      health: {
        sick: true,
        label: '轻微感冒',
        recovery: 40,
        last_day: DAY,
        care_day: '',
        positive_day: '',
      },
    },
  });

  const saved = pet.read();
  saved.plansByDate[DAY].blocks = [{
    block_id: 'living-test-work',
    block_kind: 'work',
    status: 'active',
    start_at: `${DAY}T08:00:00`,
    end_at: `${DAY}T10:00:00`,
    activity: '处理工作',
    mood: '平静',
    poi_id: saved.cityMap.home_poi_id,
    poi_name: '家',
    is_indoor: true,
  }];
  writeFileSync(pet.file, JSON.stringify(saved), 'utf8');
  const engine = pet.open();

  await tick(engine, START, true);
  assert.equal(pet.read().living.health.recovery, 40);
  assert.equal(pet.read().living.health.care_day, '');

  // At the exclusive end boundary, the work block no longer makes care busy.
  await tick(engine, Date.parse(`${DAY}T10:00:00Z`), true);
  assert.equal(pet.read().living.health.recovery, 50);
  assert.equal(pet.read().living.health.care_day, DAY);
});

test('zero balance uses free food without purchases or overspending across restart', async (t) => {
  const { companion, tick } = fixture(t);
  const pet = companion({ balance: 0 });
  const initialWallet = pet.read().wallet;
  const times = [9, 12, 16, 18, 22].map((hour) =>
    Date.parse(`${DAY}T${String(hour).padStart(2, '0')}:00:00Z`),
  );

  let engine = pet.engine;
  for (const at of times) {
    await tick(engine, at);
    const committed = pet.read();
    assert.equal(committed.wallet.balance, 0);
    assert.deepEqual(committed.wallet, initialWallet);
    assert.equal(committed.living.assets.length, 0);
    assert.ok(committed.living.fullness >= 0);
    assert.ok(committed.living.fullness <= 100);

    engine = pet.open();
    await tick(engine, at);
    assert.deepEqual(pet.read(), committed);
  }

  const view = engine.getStateSnapshot().dailyLife;
  const meals = view.events.filter((event) => event.kind === 'meal');
  assert.ok(meals.length >= 3);
  assert.ok(meals.every((event) => event.cost === 0 && /存粮/.test(event.text)));
  assert.equal(view.today_cost, 0);
  assert.equal(view.available_savings, 0);
  assert.equal(view.events.some((event) => event.kind === 'purchase'), false);
});

test('three real engines exchange partner events in an isolated shared city', async (t) => {
  const { companion, tick } = fixture(t);
  const pets = Array.from({ length: 3 }, () => companion({
    balance: 10_000,
    config: { enableSocial: true },
    living: {
      fullness: 80,
      assets: [
        { name: '自行车', last_use: null },
        { name: '游戏机', last_use: null },
        { name: '舒适椅', last_use: null },
        { name: '书架', last_use: null },
      ],
    },
  }));

  const ids = pets.map((pet) => pet.engine.getStateSnapshot().sharedSelfId);
  assert.equal(new Set(ids).size, 3);
  assert.ok(ids.every((id) => typeof id === 'string' && id.length > 0));

  const views = () => pets.map((pet) => pet.engine.getStateSnapshot().partners);
  const participated = (view, index) =>
    view.events.length > 0
    && Object.entries(view.relations).some(([id, strength]) =>
      ids.includes(id) && id !== ids[index] && strength > 0,
    );

  let finished = false;
  let lastAt = START;

  // Exercise invitation, acceptance and reconciliation through ordinary ticks.
  // The finite window also covers identities with different deterministic RNG.
  for (let day = 0; day < 7 && !finished; day += 1) {
    for (let minute = 0; minute <= 11 * 60 && !finished; minute += 5) {
      lastAt = START + day * DAY_MS + minute * 60_000;

      for (const pet of pets) await tick(pet.engine, lastAt);
      for (const pet of [...pets].reverse()) await tick(pet.engine, lastAt);

      finished = views().every(participated);
    }
  }

  const social = views();
  assert.ok(
    finished,
    `Expected all three companions to participate: ${JSON.stringify(social)}`,
  );

  for (let index = 0; index < pets.length; index += 1) {
    const view = social[index];
    assert.equal(view.enabled, true);
    assert.ok(view.events.every((event) =>
      typeof event.text === 'string'
      && event.text.length > 0
      && Number.isFinite(Date.parse(event.time)),
    ));
    assert.ok(Object.keys(view.relations).every((id) =>
      ids.includes(id) && id !== ids[index],
    ));
    assert.ok(pets[index].read().wallet.balance >= 0);
  }

  // A terminal event must not be applied again when its participant restarts.
  const beforeRestart = pets.map((pet) => pet.read().wallet);
  for (const pet of pets) pet.engine = pet.open();
  for (const pet of pets) await tick(pet.engine, lastAt);
  for (const pet of [...pets].reverse()) await tick(pet.engine, lastAt);

  for (let index = 0; index < pets.length; index += 1) {
    assert.deepEqual(pets[index].read().wallet, beforeRestart[index]);
    assert.equal(pets[index].engine.getStateSnapshot().sharedSelfId, ids[index]);
    assert.ok(participated(
      pets[index].engine.getStateSnapshot().partners,
      index,
    ));
  }
});

test('global daily-life switches prevent progression and wallet changes', async (t) => {
  const { companion, tick } = fixture(t);

  for (const config of [
    { enableDailyLife: false, enableSocial: true },
    { enableAiAutonomy: false, enableSocial: true },
  ]) {
    const pet = companion({ balance: 1_000, config });
    const before = readFileSync(pet.file, 'utf8');

    await tick(pet.engine);
    await tick(pet.engine, START + 3_600_000, true);
    await tick(pet.open(), START + DAY_MS);

    assert.equal(readFileSync(pet.file, 'utf8'), before);
    const snapshot = pet.engine.getStateSnapshot();
    assert.equal(snapshot.partners.enabled, false);
    assert.equal(snapshot.partners.events.length, 0);
    assert.equal(snapshot.lifeNote, '');
  }
});

test('social and shared-city switches disable partner activity while meals still advance', async (t) => {
  const { companion, tick } = fixture(t);

  for (const config of [
    { enableSocial: false, enableSharedCity: true },
    { enableSocial: true, enableSharedCity: false },
  ]) {
    const pet = companion({ balance: 0, config });

    await tick(pet.engine);
    const first = pet.read();
    const snapshot = pet.engine.getStateSnapshot();

    assert.equal(snapshot.dailyLife.meals_today, 1);
    assert.equal(snapshot.dailyLife.today_cost, 0);
    assert.equal(snapshot.partners.enabled, false);
    assert.equal(snapshot.partners.events.length, 0);
    assert.deepEqual(Object.keys(snapshot.partners.relations), []);
    assert.equal(first.wallet.balance, 0);

    const reopened = pet.open();
    await tick(reopened);
    assert.deepEqual(pet.read(), first);
    assert.equal(reopened.getStateSnapshot().partners.events.length, 0);
  }
});

test('invalid living tick dates reject without changing persisted state', async (t) => {
  const { companion } = fixture(t);
  const pet = companion();
  const before = readFileSync(pet.file, 'utf8');

  await assert.rejects(
    () => pet.engine.livingTick(new Date(NaN)),
    /日常生活时间无效/,
  );
  await assert.rejects(
    () => pet.engine.livingTick('2026-06-01T09:00:00Z'),
    /日常生活时间无效/,
  );

  assert.equal(readFileSync(pet.file, 'utf8'), before);
});
