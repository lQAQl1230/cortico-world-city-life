import type { LifeBlock } from './engine.ts';

export interface WeekDay {
  date: string;
  blocks: LifeBlock[];
  spend: number;
}

export interface WeekMemory {
  date: string;
  category: string;
  summary: string;
}

export interface WeekInput {
  week_start: string;
  week_end: string;
  days: WeekDay[];
  memories: WeekMemory[];
  companion_names: string[];
  character_name: string;
}

export interface WeekSummary {
  stats: { places: number; spend: number; meetups: number; new_spots: number; top_poi: string };
  highlights: string[];
  card_html: string;
}

type Visit = { name: string; count: number };

const HTML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isVisitedPlace(block: LifeBlock): boolean {
  // 只把进行中或已完成的行程算作到访；改过计划不代表已经到场。
  if (block.status !== 'active' && block.status !== 'completed') return false;

  // 行程块没有 POI 类别，也没有地点表可查，只识别明确的 ID 和站点名称。
  const id = block.poi_id.trim().toLowerCase().replace(/[-\s]+/g, '_');
  const name = block.poi_name.trim();
  return (
    name !== '' &&
    !/^(?:poi_)?(?:home|metro(?:_station)?|bus_stop)(?:_?\d+)?$/.test(id) &&
    !/^(?:家|我家|自己家|住宅|住所|home)$/i.test(name) &&
    !/(?:地铁(?:站|口|[A-Z]\d*口|出入口)?|公交(?:车)?(?:站|站台|站点)|巴士站)$/i.test(name)
  );
}

function rankVisits(a: Visit, b: Visit): number {
  return b.count - a.count || compareText(a.name, b.name);
}

function memoryText(memory: WeekMemory): string {
  return memory.summary.replace(/\s+/g, ' ').trim().replace(/[。！？.!?]+$/, '');
}

function buildHighlights(
  input: WeekInput,
  stats: WeekSummary['stats'],
  topVisits: number,
  relations: WeekMemory[],
  discoveries: WeekMemory[],
): string[] {
  const highlights: string[] = [];

  const add = (line: string): void => {
    if (highlights.length < 5 && !highlights.includes(line)) highlights.push(line);
  };

  // 优先用到访和记忆原文写亮点；没有对应素材就不占一条。
  if (stats.top_poi) {
    add(topVisits > 1
      ? `我这周在「${stats.top_poi}」出现了 ${topVisits} 次……才不是特意记次数呢。`
      : `我这周去过「${stats.top_poi}」，哼，这种小事我也会记得。`);
  }

  if (relations.length > 0) {
    const detail = relations.map(memoryText).find((text) => text !== '');
    add(detail
      ? `我把这段相遇记下来了：「${detail}」，别笑我啊。`
      : `我这周记下了 ${relations.length} 次碰面，哼，还是值得留一笔的。`);
  }

  if (discoveries.length > 0) {
    const detail = discoveries.map(memoryText).find((text) => text !== '');
    add(detail
      ? `我还留了一条新探索的记忆：「${detail}」，可别说我没记住。`
      : `我这周记了 ${discoveries.length} 条新探索，才没有白逛呢。`);
  }

  const mood = input.memories.filter((memory) => memory.category === 'mood')
    .map(memoryText).find((text) => text !== '');
  if (mood) add(`我给这周的心情留了一句：「${mood}」，就给你看一眼哦。`);

  if (stats.spend > 0) add(`我这周一共花了 ¥${stats.spend}，账我自己可是记着的。`);
  if (stats.places > 1) add(`我这周一共去了 ${stats.places} 个地方，哼，还挺能跑的嘛。`);

  for (const memory of input.memories) {
    if (highlights.length >= 3) break;
    if (memory.category !== 'location' || memory.summary.includes('新探索')) continue;
    const detail = memoryText(memory);
    if (detail) add(`我还留了条地点记忆：「${detail}」，这条也不想忘。`);
  }

  return highlights;
}

function renderCard(
  input: WeekInput,
  stats: WeekSummary['stats'],
  places: Visit[],
  highlights: string[],
): string {
  const metrics = [
    { key: 'places', label: '去过地点', value: `${stats.places}` },
    { key: 'spend', label: '本周消费', value: `¥${stats.spend}` },
    { key: 'meetups', label: '碰面次数', value: `${stats.meetups}` },
    { key: 'new_spots', label: '新探索', value: `${stats.new_spots}` },
  ];
  const metricHtml = metrics.map(({ key, label, value }) =>
    `<div style="padding:8px 6px;background:#fffcf9;border-radius:10px;overflow-wrap:anywhere;">
      <dt style="font-size:12px;">${label}</dt>
      <dd data-stat="${key}" style="margin:3px 0 0;color:#4e8065;font-size:18px;font-weight:700;">${value}</dd>
    </div>`,
  ).join('');

  // 所有来自输入的文字均转义，只作为文本显示。
  const placeHtml = places.length > 0
    ? `<ul style="margin:6px 0 0;padding-left:1.3em;">${places.map(({ name, count }) =>
      `<li style="margin:3px 0;">${escapeHtml(name)} <span style="color:#4e8065;">×${count}</span></li>`,
    ).join('')}</ul>`
    : '<p style="margin:6px 0 0;">这周还没有到访记录。</p>';

  const highlightHtml = highlights.length > 0
    ? `<ul style="margin:6px 0 0;padding-left:1.3em;">${highlights.map((line) =>
      `<li style="margin:4px 0;">${escapeHtml(line)}</li>`,
    ).join('')}</ul>`
    : '<p style="margin:6px 0 0;">这周还没有可回顾的片段。</p>';

  return `<article lang="zh-CN" style="box-sizing:border-box;width:100%;min-width:320px;max-width:520px;padding:18px;border:1px solid #ecd8c9;border-radius:16px;background:#fff7f1;color:#24332a;font-family:system-ui,sans-serif;font-size:14px;line-height:1.5;overflow-wrap:anywhere;">
    <header>
      <h2 style="margin:0;font-size:22px;">${escapeHtml(input.character_name)} 的一周</h2>
      <p style="margin:4px 0 0;color:#4e8065;">${escapeHtml(input.week_start)} — ${escapeHtml(input.week_end)}</p>
    </header>
    <dl style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:14px 0;">${metricHtml}</dl>
    <section style="margin-top:12px;">
      <h3 style="margin:0;font-size:16px;">去过的地方</h3>
      ${stats.top_poi ? `<p style="margin:4px 0 0;color:#4e8065;">最常去：${escapeHtml(stats.top_poi)}</p>` : ''}
      ${placeHtml}
    </section>
    <section style="margin-top:14px;">
      <h3 style="margin:0;font-size:16px;">这周我想记住的事</h3>
      ${highlightHtml}
    </section>
  </article>`;
}

export function buildWeekSummary(input: WeekInput): WeekSummary {
  const visitsById = new Map<string, Visit>();
  const visitsByName = new Map<string, Visit>();
  let totalSpend = 0;

  for (const day of input.days) {
    totalSpend += day.spend;

    for (const block of day.blocks) {
      if (!isVisitedPlace(block)) continue;
      const name = block.poi_name.trim();
      const id = block.poi_id.trim();
      const key = id ? `id:${id}` : `name:${name}`;

      // 地点数按 ID 去重；最常去的地点按名称累计次数。
      const place = visitsById.get(key);
      if (place) {
        place.count += 1;
        if (compareText(name, place.name) < 0) place.name = name;
      } else {
        visitsById.set(key, { name, count: 1 });
      }

      const named = visitsByName.get(name);
      if (named) named.count += 1;
      else visitsByName.set(name, { name, count: 1 });
    }
  }

  const top = [...visitsByName.values()].sort(rankVisits)[0];
  const relations = input.memories.filter((memory) => memory.category === 'relation');
  const discoveries = input.memories.filter(
    (memory) => memory.category === 'location' && memory.summary.includes('新探索'),
  );

  // 补偿求和时常见的浮点尾差，再四舍五入到一位小数。
  const scaledSpend = totalSpend * 10;
  const spend = Math.round(scaledSpend + Number.EPSILON * Math.abs(scaledSpend)) / 10;
  const stats: WeekSummary['stats'] = {
    places: visitsById.size,
    spend,
    meetups: relations.length,
    new_spots: discoveries.length,
    top_poi: top?.name ?? '',
  };

  const highlights = buildHighlights(input, stats, top?.count ?? 0, relations, discoveries);
  const places = [...visitsById.values()].sort(rankVisits);
  return { stats, highlights, card_html: renderCard(input, stats, places, highlights) };
}

export function weeklySelfCheck(): string[] {
  const base: WeekInput = {
    week_start: '2026-12-07',
    week_end: '2026-12-13',
    days: [],
    memories: [],
    companion_names: [],
    character_name: '大肥鱼',
  };
  const visit: LifeBlock = {
    block_id: 'visit-1',
    start_at: '2026-12-07T10:00:00',
    end_at: '2026-12-07T11:00:00',
    poi_id: 'bookstore_1',
    poi_name: '街角书店',
    is_indoor: true,
    activity: '想找本书慢慢看',
    mood: '惬意',
    status: 'completed',
    is_highlight: false,
    transport_mode: '',
    travel_minutes: 0,
    travel_cost: 0,
    activity_cost: 12.5,
  };
  const populated: WeekInput = {
    ...base,
    days: [{
      date: base.week_start,
      spend: 12.5,
      blocks: [
        visit,
        { ...visit, block_id: 'visit-2', poi_id: 'home', poi_name: '家' },
        { ...visit, block_id: 'visit-3', poi_id: 'park_1', poi_name: '公园' },
      ],
    }],
    memories: [
      { date: base.week_start, category: 'location', summary: '新探索：街角书店' },
      { date: base.week_start, category: 'relation', summary: '在书店碰见了哈基米' },
      { date: base.week_start, category: 'mood', summary: '看书时很惬意' },
    ],
    companion_names: ['哈基米'],
  };

  const errors: string[] = [];
  for (const [label, input] of [['空白周', base], ['有记录的一周', populated]] as const) {
    const { stats, highlights, card_html } = buildWeekSummary(input);
    const metrics = {
      places: stats.places,
      spend: stats.spend,
      meetups: stats.meetups,
      new_spots: stats.new_spots,
    };

    for (const [key, value] of Object.entries(metrics)) {
      if (!Number.isFinite(value) || value < 0) errors.push(`${label}：${key} 不是非负有限数`);
      const display = key === 'spend' ? `¥${value}` : `${value}`;
      if (!new RegExp(`data-stat="${key}"[^>]*>`).test(card_html) ||
          !card_html.includes(`>${display}</dd>`)) {
        errors.push(`${label}：卡片缺少 ${key} 的统计数字`);
      }
    }

    if (highlights.length > 5) errors.push(`${label}：亮点超过 5 条`);
  }

  return errors;
}
