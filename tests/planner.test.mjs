import assert from 'node:assert/strict';
import test from 'node:test';
import { planDay, plannerSelfCheck } from '../src/planner.ts';

function poi(id, category, indoor, price = 0) {
  return {
    poi_id: id,
    name: id,
    category,
    norm_x: 0,
    norm_y: 0,
    is_indoor: indoor,
    services: [],
    price_min: price,
    price_max: price,
    gift_candidates: [],
  };
}

const home = poi('家', 'home', true);
const base = {
  date: '2026-12-06',
  weather: { condition: '多云', temp_min_c: 14, temp_max_c: 24, is_rain: false },
  pois: [poi('公园', 'park', false), poi('咖啡馆', 'cafe', true, 30), poi('书店', 'bookstore', true)],
  home,
  recent: [],
  favorite_poi_ids: [],
  wake_hour: 8,
  sleep_hour: 23,
  seed: 20261206,
};

test('planner 内部不变量全部通过', () => {
  assert.deepEqual(plannerSelfCheck(), []);
});

test('同一天同 seed 生成完全相同的计划', () => {
  assert.equal(JSON.stringify(planDay(base)), JSON.stringify(planDay(base)));
});

test('时间轴 00:00 到 23:59 连续、无重叠', () => {
  const plan = planDay(base);
  assert.equal(plan.blocks[0].start_at.slice(11, 16), '00:00');
  assert.equal(plan.blocks.at(-1).end_at.slice(11, 16), '23:59');
  for (let i = 1; i < plan.blocks.length; i += 1) {
    assert.equal(plan.blocks[i].start_at, plan.blocks[i - 1].end_at);
  }
});

test('雨天只去室内，没有室内点就留在家', () => {
  const rain = { ...base, weather: { ...base.weather, condition: '小雨', is_rain: true } };
  const withIndoor = planDay(rain);
  const trips = withIndoor.blocks.filter((b) => b.poi_id !== home.poi_id);
  assert.ok(trips.length >= 1);
  assert.ok(trips.every((b) => b.is_indoor));

  const noIndoor = planDay({ ...rain, pois: [poi('公园', 'park', false)] });
  assert.equal(noIndoor.blocks.filter((b) => b.poi_id !== home.poi_id).length, 0);
});

test('最近三天去过的非常去点今天不再选，常去点则保留机会', () => {
  const recent = [{ date: '2026-12-04', poi_ids: ['书店'] }];
  for (let seed = 0; seed < 10; seed += 1) {
    const plan = planDay({ ...base, recent, seed });
    assert.ok(plan.blocks.every((b) => b.poi_id !== '书店'), `seed=${seed} 仍选了三日内去过的点`);
  }
  // 常去点保留在候选里：多试几个种子，至少要能选中一次。
  const hits = Array.from({ length: 10 }, (_, seed) =>
    planDay({ ...base, recent, favorite_poi_ids: ['书店'], seed }).blocks.some((b) => b.poi_id === '书店'),
  );
  assert.ok(hits.some(Boolean), '常去点始终没被选到');
});

test('活动文案写出理由，不只报地名', () => {
  const plan = planDay(base);
  for (const trip of plan.blocks.filter((b) => b.poi_id !== home.poi_id)) {
    assert.ok(trip.activity.length >= 8, `文案过短: ${trip.activity}`);
  }
  assert.ok(plan.blocks.filter((b) => b.is_highlight).length >= 2);
});

test('微调意见能改变选点与安排（含在家休息意见）', () => {
  const orig = planDay(base);
  const adjusted = planDay({ ...base, feedback: '明天想安静看书去书店' });
  const stayHome = planDay({ ...base, feedback: '明天想不出门在家休息' });
  assert.notEqual(JSON.stringify(orig.blocks), JSON.stringify(adjusted.blocks));
  assert.equal(stayHome.blocks.filter((b) => b.poi_id !== home.poi_id).length, 0);
});
