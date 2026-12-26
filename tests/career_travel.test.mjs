import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { CITY_LIFE, CITY_LIFE_DEFAULTS, CityLifeEngine } from '../src/index.ts';
import { BankLoan, JOB_CATALOG, interviewProbability } from '../src/career_travel.ts';
import { CITY_LIFE_SPEAKER_ID, EmotionMemoryEngine } from '../../cortico-world-emotion-memory/src/engine.ts';
import { EMOTION_MEMORY_DEFAULTS } from '../../cortico-world-emotion-memory/src/config.ts';

const monday = new Date('2026-06-01T00:15:00Z');
const bridge = Symbol.for('cortico.worlds.emotionMemory.v1');

function setup(t, config = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: monday });
  const dir = mkdtempSync(join(tmpdir(), 'cl-v2-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (input) => {
    const url = new URL(String(input));
    requests.push(url);
    if (url.hostname === 'nominatim.openstreetmap.org') {
      const international = url.searchParams.get('q') === 'Edinburgh';
      return Response.json([international
        ? { name: 'Edinburgh', lat: '55.9533', lon: '-3.1883', address: { country: 'United Kingdom', country_code: 'gb' } }
        : { name: '苏州', lat: '31.2989', lon: '120.5853', address: { country: '中国', country_code: 'cn' } }]);
    }
    if (url.hostname === 'api.open-meteo.com') {
      const destination = url.searchParams.get('current') === 'weather_code';
      return Response.json(destination
        ? { current: { weather_code: 61 }, daily: { temperature_2m_min: [8], temperature_2m_max: [12] } }
        : { current: { temperature_2m: 22, weathercode: 0 },
          daily: { time: ['2026-06-01', '2026-06-02'], weathercode: [0, 0], temperature_2m_max: [25, 25], temperature_2m_min: [15, 15], precipitation_sum: [0, 0] } });
    }
    throw new Error('Unexpected request: ' + url);
  });
  const cfg = { ...CITY_LIFE_DEFAULTS, enabled: true, enableAiAutonomy: false, enableComfy: false, ...config };
  return { dir, requests, engine: new CityLifeEngine(dir, () => cfg, undefined, { sharedHubDir: join(dir, 'hub') }) };
}

test('manifest matches all fourteen localized tools and the source prompt', () => {
  const manifest = JSON.parse(readFileSync(new URL('../describe.json', import.meta.url), 'utf8'));
  assert.equal(manifest.tools.length, 14);
  assert.deepEqual(manifest.tools, CITY_LIFE.describe.tools);
  for (const tool of manifest.tools) {
    assert.ok(tool.summary.zh && tool.summary.en && tool.parameters.properties, tool.name);
  }
  assert.equal(manifest.prompts[0].content, readFileSync(new URL('../src/ENV_PROMPT.md', import.meta.url), 'utf8'));
});

test('default allowance is 20 RMB and a failed dream investment can overdraw the wallet', async (t) => {
  const { engine } = setup(t);
  const before = engine.getStateSnapshot().wallet;
  const balance = before.balance;
  assert.equal(before.daily_allowance, 20);
  const initial = engine.getCareerState();
  const switched = await engine.dreamAction({ action: 'switch', trackId: 'illustrator' });
  assert.equal(switched.career.dreamTrack, 'illustrator');
  const custom = await engine.dreamAction({ action: 'custom', name: '独立制琴师', weeklyRate: 520 });
  assert.deepEqual(custom.career.dream, { name: '独立制琴师', weeklyRate: 520 });
  const practiced = await engine.dreamAction({ action: 'practice', hours: 4 });
  assert.ok(practiced.career.breakthroughProbability > custom.career.breakthroughProbability);
  const failed = await engine.dreamAction({ action: 'attempt', stake: balance + 17, roll: 0.99 });
  assert.equal(failed.success, false);
  assert.equal(failed.career.dreamTier, initial.dreamTier);
  assert.equal(failed.career.effort, 0);
  assert.equal(engine.getStateSnapshot().wallet.balance, -17);
});

test('job catalog, interview odds, gig income and weekly settlement use configured rates', async (t) => {
  const { engine } = setup(t);
  assert.deepEqual(engine.getCareerState().jobs, JOB_CATALOG);
  assert.ok(interviewProbability(20) > interviewProbability(55));
  assert.ok(interviewProbability(45, 40, 5) > interviewProbability(45));
  assert.throws(() => engine.setJob('delivery'), /长工/);
  assert.equal(engine.setJob('barista').jobId, 'barista');
  const rejected = await engine.applyJob('programmer', undefined, 0.99);
  assert.equal(rejected.passed, false);
  assert.equal(rejected.interview.probability, interviewProbability(45));
  assert.equal(engine.getCareerState().jobId, 'barista');

  const customJob = { name: '模型展览布置师', hourlyRate: 46, sceneHintEn: 'model exhibition hall' };
  const accepted = await engine.applyJob(undefined, customJob, 0);
  assert.equal(accepted.passed, true);
  assert.equal(accepted.interview.probability, interviewProbability(46));
  assert.deepEqual(engine.getCareerState().job, {
    ...customJob, weekly: true, hours: 8, activityHint: customJob.name,
  });
  const balance = engine.getStateSnapshot().wallet.balance;
  const gig = await engine.runGig('delivery');
  assert.equal(gig.wage, JOB_CATALOG.delivery.hourlyRate * JOB_CATALOG.delivery.hours);
  assert.equal(engine.getStateSnapshot().wallet.balance, balance + gig.wage);

  const plan = await engine.generatePlan();
  assert.equal(plan.blocks.find((b) => b.block_kind === 'work').job_id, accepted.interview.jobId);
  t.mock.timers.setTime(+new Date('2026-06-01T10:00:00Z'));
  engine.getStateSnapshot();
  const before = engine.getStateSnapshot().wallet.balance;
  const settlement = engine.settleWeek();
  assert.equal(settlement.hours, 8);
  assert.equal(settlement.wage, 8 * 46);
  assert.equal(engine.getStateSnapshot().wallet.balance, before + settlement.wage);
  assert.equal(engine.settleWeek(), null);
});

test('bank accrues compound interest, rejects over-limit borrowing and caps repayment at debt', async (t) => {
  const { engine } = setup(t);
  const initial = engine.getStateSnapshot().wallet.balance;
  const borrowed = await engine.borrowBank(4000);
  assert.equal(borrowed.creditLimit, 8000);
  assert.equal(borrowed.availableCredit, 4000);
  assert.equal(borrowed.balance, initial + 4000);
  await assert.rejects(engine.borrowBank(4000.01), /额度/);

  const later = new Date(+monday + 8 * 86400000);
  const roundedCompound = Array.from({ length: 8 }).reduce((debt) => Math.round(debt * 1.0005 * 100) / 100, 4000);
  assert.ok(roundedCompound > 4000 + 8 * 2);
  assert.equal(new BankLoan(borrowed).accrue(later).debt, roundedCompound);
  assert.equal(engine.bankSummary(later).debt, roundedCompound);
  assert.equal(engine.bankSummary(later).overdue, true);
  t.mock.timers.setTime(+later);
  const partial = await engine.repayBank(1000);
  assert.equal(partial.debt, roundedCompound - 1000);
  const cleared = await engine.repayBank(8000);
  assert.equal(cleared.balance, Number((partial.balance - partial.debt).toFixed(2)));
  assert.equal(cleared.debt, 0);
  assert.equal(cleared.dueAt, '');
  assert.equal(cleared.availableCredit, 8000);
});

test('open-world destinations resolve domestic and overseas routes and place highlighted weather-aware scenes into plans', async (t) => {
  const { engine, requests } = setup(t);
  const domestic = await engine.resolveDestination('苏州');
  const overseas = await engine.resolveDestination('Edinburgh');
  assert.equal(domestic.isDomestic, true);
  assert.ok(domestic.routes.train && domestic.routes.flight);
  assert.equal(overseas.routes.train, undefined);
  assert.equal(overseas.isDomestic, false);
  assert.deepEqual([overseas.lat, overseas.lon], [55.9533, -3.1883]);
  assert.ok(overseas.distanceKm > domestic.distanceKm);
  assert.ok(overseas.routes.flight.transitHours < overseas.routes.flight.realHours);
  assert.equal(overseas.weather, '下雨 8~12°C');
  assert.equal(overseas.weatherIsLive, true);
  assert.ok(requests.some((url) => url.searchParams.get('q') === 'Edinburgh'));

  const departureAt = '2026-06-02T00:30:00Z';
  const input = { query: 'Edinburgh', visitDays: 2, departureAt, sceneHintEn: 'view from a stone castle on a hill' };
  await assert.rejects(engine.startTravel({ ...input, mode: 'train' }), /不支持/);
  await assert.rejects(engine.startTravel({ ...input, mode: 'flight' }), /余额/);
  const balance = engine.getStateSnapshot().wallet.balance;
  const trip = await engine.startTravel({ ...input, mode: 'flight', allowNegative: true });
  assert.equal(trip.totalFare, overseas.routes.flight.roundTripFare);
  assert.equal(engine.getStateSnapshot().wallet.balance, balance - trip.totalFare);
  assert.equal(engine.getStateSnapshot().travelTrips[0].status, 'scheduled');
  const plan = await engine.generatePlan('2026-06-02');
  const travel = plan.blocks.filter((b) => b.block_kind === 'travel');
  const visit = travel.find((b) => b.is_highlight);
  assert.ok(travel.some((b) => !b.is_highlight));
  assert.match(visit.scene_hint_en, /^[\x20-\x7e]+$/);
  assert.match(visit.scene_hint_en, /stone castle/);
  assert.equal(visit.destination_weather, overseas.weather);
  assert.equal(visit.destination_weather_tags_en, 'rain and wet streets');
});

test('generating tomorrow again refreshes its schedule', async (t) => {
  const { engine } = setup(t);
  const tomorrow = '2026-06-02';
  const itinerary = (plan) => plan.blocks.map(({ poi_id, start_at, activity }) => [poi_id, start_at, activity]);
  const first = await engine.generatePlan(tomorrow);
  const original = itinerary(first);
  const refreshed = await engine.generatePlan(tomorrow);
  assert.notDeepEqual(itinerary(refreshed), original);
});

test('generatePlan waits for autonomy and uses its new job in the first script', async (t) => {
  const { engine } = setup(t, { enableAiAutonomy: true });
  let autonomousRequests = 0;
  engine.setCognition(async (brief) => {
    if (!brief.includes('action 可为 none')) return null;
    autonomousRequests++;
    return JSON.stringify({ action: 'apply_job', job_id: 'bookseller' });
  });
  t.mock.method(Math, 'random', () => 0);
  const plan = await engine.generatePlan();
  assert.equal(plan.blocks.find((b) => b.block_kind === 'work').job_id, 'bookseller');
  assert.equal(engine.getStateSnapshot().lastAutonomousAction.action, 'apply_job');
  assert.equal(engine.getStateSnapshot().lastAutonomousAction.acted, true);
  await engine.generatePlan('2026-06-02');
  assert.equal(autonomousRequests, 1);
});

test('a forced unexpected event changes leisure only and records the wallet and plan adjustment', async (t) => {
  const { engine } = setup(t);
  await engine.generatePlan();
  await engine.startTravel({ query: '苏州', mode: 'train', departureAt: '2026-06-01T10:00:00Z', allowNegative: true });
  const snapshot = engine.getStateSnapshot();
  const originals = structuredClone(snapshot.plan.blocks);
  const fixed = originals.filter((b) => ['work', 'travel'].includes(b.block_kind));
  assert.ok(fixed.some((b) => b.block_kind === 'work'));
  assert.ok(fixed.some((b) => b.block_kind === 'travel'));
  const balance = snapshot.wallet.balance;
  engine.setCognition(async (brief) => {
    assert.match(brief, /空闲时段/);
    assert.doesNotMatch(brief, /"block_kind":"(?:work|travel)"/);
    return JSON.stringify({ should_happen: true, new_activity: '在街角帮忙摆好手作摊位。', reason: '碰巧遇见义卖', wallet_delta: 12 });
  });
  const event = await engine.triggerUnexpectedEvent(true);
  assert.equal(event.triggered, true);
  assert.ok(originals.some((b) => b.block_id === event.block.block_id && b.activity !== event.block.activity));
  assert.equal(event.block.activity, '在街角帮忙摆好手作摊位。');
  assert.equal(event.block.status, 'modified');
  const after = engine.getStateSnapshot();
  assert.equal(after.wallet.balance, balance + 12);
  assert.equal(after.plan.replan_count, 1);
  assert.deepEqual(after.plan.blocks.filter((b) => ['work', 'travel'].includes(b.block_kind)), fixed);
});

test('active leisure sends a mood delta once and persists its block ID', async (t) => {
  const { dir, engine } = setup(t);
  const sunday = new Date('2026-06-07T05:00:00Z');
  t.mock.timers.setTime(sunday.getTime());
  const plan = await engine.ensureTodayPlan();
  const active = {
    ...plan.blocks[0],
    block_id: 'sunday-cafe',
    start_at: '2026-06-07T13:00:00',
    end_at: '2026-06-07T14:00:00',
    poi_id: 'cafe-test',
    block_kind: 'leisure',
    status: 'active',
    activity: '在咖啡店喝杯手冲',
    mood: '惬意',
  };
  plan.blocks = [active];
  const applyLifeEvent = t.mock.fn();
  const previous = Object.getOwnPropertyDescriptor(globalThis, bridge);
  Object.defineProperty(globalThis, bridge, { configurable: true, value: { applyLifeEvent } });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, bridge, previous);
    else delete globalThis[bridge];
  });

  assert.deepEqual(await Promise.all([
    engine.syncActiveBlockEmotion(sunday), engine.syncActiveBlockEmotion(sunday),
  ]), [true, false]);
  assert.deepEqual(applyLifeEvent.mock.calls[0].arguments.slice(0, 3), [
    'daytime_routine', active.activity, [
      { axis: 'calmness', dir: 'up', tier: 'low' },
      { axis: 'valence', dir: 'up', tier: 'low' },
    ],
  ]);
  const reloaded = new CityLifeEngine(dir, () => CITY_LIFE_DEFAULTS, undefined, { sharedHubDir: join(dir, 'hub') });
  assert.equal(await reloaded.syncActiveBlockEmotion(sunday), false);
  assert.equal(applyLifeEvent.mock.callCount(), 1);
});

test('life events change real emotion axes without creating a speaker and cognition reads the resulting mood', async (t) => {
  const { dir, engine } = setup(t);
  const moods = new EmotionMemoryEngine(join(dir, 'emotion'), () => ({ ...EMOTION_MEMORY_DEFAULTS, enabled: true }));
  const previous = Object.getOwnPropertyDescriptor(globalThis, bridge);
  Object.defineProperty(globalThis, bridge, { configurable: true, value: moods });
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, bridge, previous);
    else delete globalThis[bridge];
  });
  const axis = (snapshot, name) => snapshot.axes_meta.find(({ key }) => key === name).value;
  const before = moods.getStateSnapshot();
  await engine.runGig('delivery');
  await engine.borrowBank(125);
  const after = moods.getStateSnapshot();
  assert.ok(axis(after, 'valence') > axis(before, 'valence'));
  assert.ok(axis(after, 'calmness') < axis(before, 'calmness'));
  assert.deepEqual(after.speakers, before.speakers);
  assert.match(moods.composeInjection('another-speaker'), /贷款|借入|同城闪送/);
  assert.equal(moods.trustFor(CITY_LIFE_SPEAKER_ID), moods.trustFor('unknown-speaker'));
  const hint = moods.getMoodPromptHint();
  let brief;
  engine.setCognition(async (input) => {
    brief = input;
    return JSON.stringify({ name: '陶艺工坊助理', hourlyRate: 25 });
  });
  assert.equal((await engine.imagineCareerSuggestion('job')).source, 'cognition');
  assert.ok(brief.includes(hint.summary));
});
