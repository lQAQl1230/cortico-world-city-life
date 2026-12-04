import assert from 'node:assert/strict';
import test from 'node:test';
import { buildWeekSummary, weeklySelfCheck } from '../src/weekly.ts';

function block(poiName, cost = 0) {
  return {
    block_id: `b-${poiName}`,
    start_at: '2026-12-02T10:00:00',
    end_at: '2026-12-02T12:00:00',
    poi_id: poiName,
    poi_name: poiName,
    is_indoor: true,
    activity: '待一会儿',
    mood: '平静',
    status: 'completed',
    is_highlight: true,
    transport_mode: 'walk',
    travel_minutes: 0,
    travel_cost: 0,
    activity_cost: cost,
  };
}

const input = {
  week_start: '2026-12-01',
  week_end: '2026-12-07',
  days: [
    { date: '2026-12-01', blocks: [block('慢屿手冲', 20), block('白蛇塘公园', 0)], spend: 26 },
    { date: '2026-12-02', blocks: [block('慢屿手冲', 18)], spend: 18.5 },
    { date: '2026-12-03', blocks: [], spend: 0 },
  ],
  memories: [
    { date: '2026-12-01', category: 'location', summary: '【新探索】第一次来到白蛇塘公园：水面很静' },
    { date: '2026-12-02', category: 'relation', summary: '在湾悦天地碰见了哈基米' },
  ],
  companion_names: ['哈基米'],
  character_name: '大肥鱼',
};

test('周报内部不变量全部通过', () => {
  assert.deepEqual(weeklySelfCheck(), []);
});

test('统计数字与输入一致', () => {
  const { stats } = buildWeekSummary(input);
  assert.equal(stats.places, 2);
  assert.equal(stats.spend, 44.5);
  assert.equal(stats.meetups, 1);
  assert.equal(stats.new_spots, 1);
  assert.equal(stats.top_poi, '慢屿手冲');
});

test('亮点 3-5 条，且不编造不存在的地点', () => {
  const { highlights } = buildWeekSummary(input);
  assert.ok(highlights.length >= 3 && highlights.length <= 5, `条数 ${highlights.length}`);
  const text = highlights.join('\n');
  assert.ok(text.includes('慢屿手冲') || text.includes('哈基米'));
});

test('卡片是自包含 HTML，无脚本与外部资源', () => {
  const { card_html: html } = buildWeekSummary(input);
  assert.ok(html.includes('大肥鱼'));
  assert.ok(/¥\s?44\.5/.test(html));
  assert.ok(!/<script/i.test(html));
  assert.ok(!/<link/i.test(html));
  assert.ok(!/https?:\/\//i.test(html));
});

test('空周不崩，数字为零', () => {
  const empty = buildWeekSummary({
    week_start: '2026-12-01',
    week_end: '2026-12-07',
    days: [],
    memories: [],
    companion_names: [],
    character_name: '小伴',
  });
  assert.equal(empty.stats.places, 0);
  assert.equal(empty.stats.spend, 0);
  assert.ok(empty.highlights.length <= 5);
});
