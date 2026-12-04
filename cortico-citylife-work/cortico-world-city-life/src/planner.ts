import type { CityPoi } from './presets.ts';
import type { DailyPlan, LifeBlock } from './engine.ts';

export interface PlanRequest {
  date: string;
  weather: { condition: string; temp_min_c: number; temp_max_c: number; is_rain: boolean };
  pois: CityPoi[];
  home: CityPoi;
  recent: Array<{ date: string; poi_ids: string[] }>;
  favorite_poi_ids: string[];
  wake_hour: number;
  sleep_hour: number;
  seed: number;
}

const END_OF_DAY = 23 * 60 + 59;
const LATEST_BEDTIME = 23 * 60;
const MIN_OUTING = 60;
const MAX_OUTING = 120;
const HOME_BREAK = 15;
const MS_PER_DAY = 86_400_000;

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function intBetween(random: () => number, min: number, max: number): number {
  return min + Math.floor(random() * (max - min + 1));
}

function clockMinutes(hour: number, fallback: number): number {
  return Number.isFinite(hour)
    ? Math.max(0, Math.min(LATEST_BEDTIME, Math.round(hour * 60)))
    : fallback;
}

function atMinute(date: string, minute: number): string {
  const hh = String(Math.floor(minute / 60)).padStart(2, '0');
  const mm = String(minute % 60).padStart(2, '0');
  return `${date}T${hh}:${mm}:00`;
}

function recentVisits(req: PlanRequest): Map<string, number> {
  const visits = new Map<string, number>();
  // 只用 UTC 做日历日期相减，避免本地时区和夏令时影响“最近三天”。
  const today = Date.parse(`${req.date}T00:00:00Z`);
  for (const entry of req.recent) {
    const age = (today - Date.parse(`${entry.date}T00:00:00Z`)) / MS_PER_DAY;
    if (!Number.isInteger(age) || age < 1 || age > 7) continue;
    for (const id of entry.poi_ids) {
      visits.set(id, Math.min(visits.get(id) ?? Infinity, age));
    }
  }
  return visits;
}

function outingActivity(
  poi: CityPoi,
  weather: PlanRequest['weather'],
  favorite: boolean,
  age: number | undefined,
  variant: number,
): string {
  const rainy = weather.is_rain;
  const waitForRain = rainy && !poi.is_indoor;

  const copy: Partial<
    Record<CityPoi['category'], { place: string; action: string; hope: string }>
  > = {
    cafe: {
      place: '那家咖啡馆',
      action: '点杯热的，找个靠窗的位置坐坐',
      hope: '正好放空一小会儿',
    },
    park: {
      place: '那个公园',
      action: rainy
        ? '看看雨后的树影和叶子上的水珠'
        : '沿小路走一圈，看看树叶变了没',
      hope: '说不定能发现点新变化',
    },
    mall: {
      place: '那家商场',
      action: '挑两家店逛逛，看看最近上了什么',
      hope: '说不定能碰见合眼缘的',
    },
    food_street: {
      place: '那条小吃街',
      action: '挑两样顺眼的小食，趁热尝尝',
      hope: '没准能发现一家新摊子',
    },
    bookstore: {
      place: '那家书店',
      action: '翻几本刚上架的书，遇到喜欢的再买',
      hope: '说不定能挑到今晚的读物',
    },
    gym: {
      place: '那家健身房',
      action: '踩会儿单车，再练几个熟悉的动作',
      hope: '回来肩背也能松快点',
    },
  };

  const { place, action, hope } = copy[poi.category] ?? {
    place: '那个地方',
    action: '找个顺眼的位置待会儿，看看周围有什么',
    hope: '也算给今天换个环境',
  };

  const weatherLead = rainy
    ? waitForRain
      ? '外面下雨，等雨小些再去'
      : '外面下雨，正好去'
    : weather.temp_max_c >= 30
      ? poi.is_indoor
        ? '今天有点热，想进屋歇歇，去'
        : '今天有点热，等凉快些再去'
      : weather.temp_max_c <= 8
        ? poi.is_indoor
          ? '今天有点冷，想找个暖和的地方，去'
          : '今天有点冷，穿暖和点再去'
        : '今天不冷不热，正好去';

  const memoryLead =
    age === 1
      ? '想起昨天才去过的'
      : favorite
        ? '想起平时就爱去的'
        : age === undefined
          ? '忽然惦记起这几天没去的'
          : '想起前几天去过的';

  const render = (destination: string): string => {
    switch (variant) {
      case 1:
        return `${memoryLead}${destination}，${waitForRain ? '等雨小些再去' : age === undefined ? '正好' : '今天还想'}${action}。`;
      case 2:
        return `去${destination}，${action}，${waitForRain ? '等雨小些就动身' : hope}。`;
      default:
        return `${weatherLead}${destination}，${action}。`;
    }
  };

  const name = poi.name.replace(/[。！？.!?；;\r\n]+/g, '').trim();
  const destination =
    name && !(rainy && /散步|透气|出去走走/.test(name)) ? name : place;
  const text = render(destination);

  return Array.from(text).length <= 45 ? text : render(place);
}

function activityCost(poi: CityPoi, random: () => number): number {
  const ranges: Partial<Record<CityPoi['category'], readonly [number, number]>> = {
    cafe: [10, 40],
    food_street: [10, 40],
    bookstore: [0, 60],
    park: [0, 0],
    mall: [0, 120],
  };
  const [min, max] = ranges[poi.category] ?? [0, 50];
  if (min === max) return min;

  // 有可用的标价时参考标价，但消费始终落在品类规定的范围内。
  const low = Math.max(min, Math.ceil(poi.price_min));
  const high = Math.min(max, Math.floor(poi.price_max));
  const [floor, ceiling] = Number.isFinite(low) && Number.isFinite(high) && low <= high
    ? [low, high]
    : [min, max];
  const center = Math.round((floor + ceiling) / 2);
  return intBetween(random, Math.max(floor, center - 8), Math.min(ceiling, center + 8));
}

export function planDay(req: PlanRequest): DailyPlan {
  const random = mulberry32(req.seed);
  const { date, weather, home } = req;
  const favorites = new Set(req.favorite_poi_ids);
  const visits = recentVisits(req);
  const wake = clockMinutes(req.wake_hour, 8 * 60);
  const requestedBedtime = clockMinutes(req.sleep_hour, LATEST_BEDTIME);
  const bedtime = requestedBedtime > wake ? requestedBedtime : LATEST_BEDTIME;

  // 硬约束先过滤；同一个点位当天最多安排一次。
  const seen = new Set<string>();
  const candidates = req.pois.filter((poi) => {
    if (poi.poi_id === home.poi_id || seen.has(poi.poi_id)) return false;
    if (weather.is_rain && poi.is_indoor !== true) return false;
    if ((visits.get(poi.poi_id) ?? Infinity) <= 3 && !favorites.has(poi.poi_id)) return false;
    seen.add(poi.poi_id);
    return true;
  });

  const minOutingTime = (count: number): number =>
    count * MIN_OUTING + Math.max(0, count - 1) * HOME_BREAK;

  // 先留出晨间时间；白天较短时，避免多睡会儿懒觉式的长晨间块挤掉可行的外出。
  const awake = bedtime - wake;
  let reserveCount = Math.min(2, candidates.length);
  while (reserveCount > 0 && awake < 60 + minOutingTime(reserveCount)) reserveCount--;
  const morningMin = Math.min(60, awake);
  const morningMax = Math.min(120, awake - minOutingTime(reserveCount));
  const morningEnd = wake + intBetween(random, morningMin, morningMax);

  const available = bedtime - morningEnd;
  let count = Math.min(candidates.length, intBetween(random, 2, 3));
  while (count > 0 && minOutingTime(count) > available) count--;

  const chosen: CityPoi[] = [];
  const usedCategories = new Set<CityPoi['category']>();
  const mild = weather.temp_max_c > 8 && weather.temp_max_c < 30;

  // 逐次按权重抽样：常去点保留熟悉感，新点和不同品类增加变化。
  for (let i = 0; i < count; i++) {
    const weights = candidates.map((poi) => {
      const age = visits.get(poi.poi_id);
      const memory = age === undefined ? 1.5 : age <= 3 ? 0.65 : 1;
      const favorite = favorites.has(poi.poi_id) ? 1.8 : 1;
      const variety = usedCategories.has(poi.category) ? 0.6 : 1;
      const comfort = !weather.is_rain && poi.is_indoor !== mild ? 1.35 : 1;
      return memory * favorite * variety * comfort;
    });
    let ticket = random() * weights.reduce((total, weight) => total + weight, 0);
    let index = weights.length - 1;
    for (let j = 0; j < weights.length; j++) {
      ticket -= weights[j];
      if (ticket < 0) {
        index = j;
        break;
      }
    }
    const [poi] = candidates.splice(index, 1);
    chosen.push(poi);
    usedCategories.add(poi.category);
  }

  // 先保证每段外出和回家间隔的下限，再随机分配剩余时间。
  let slack = available - minOutingTime(count);
  const durations = chosen.map(() => {
    const extra = intBetween(random, 0, Math.min(MAX_OUTING - MIN_OUTING, slack));
    slack -= extra;
    return MIN_OUTING + extra;
  });
  const cuts = chosen.map(() => intBetween(random, 0, slack)).sort((a, b) => a - b);
  const gaps = [...cuts, slack].map((end, i) =>
    end - (cuts[i - 1] ?? 0) + (i > 0 && i < count ? HOME_BREAK : 0),
  );

  const blocks: LifeBlock[] = [];
  const sleepBlocks = new Set<LifeBlock>();
  let cursor = 0;

  function append(
    end: number,
    poi: CityPoi,
    activity: string,
    mood: string,
    highlight = false,
    cost = 0,
  ): void {
    if (end <= cursor) return;
    blocks.push({
      block_id: `${date}-${blocks.length + 1}`,
      start_at: atMinute(date, cursor),
      end_at: atMinute(date, end),
      poi_id: poi.poi_id,
      poi_name: poi.name,
      is_indoor: poi.is_indoor,
      activity,
      mood,
      status: 'planned',
      is_highlight: highlight,
      transport_mode: '',
      travel_minutes: 0,
      travel_cost: 0,
      activity_cost: cost,
    });
    cursor = end;
  }

  function appendSleep(end: number, activity: string): void {
    if (end <= cursor) return;
    append(end, home, activity, '安稳');
    sleepBlocks.add(blocks[blocks.length - 1]);
  }

  appendSleep(wake, '接着睡，养足精神再起床。');
  append(morningEnd, home, '先吃早饭、收拾屋子，留点时间慢慢醒神。', '自在');

  const variantOffset = intBetween(random, 0, 2);
  for (let i = 0; i < chosen.length; i++) {
    const poi = chosen[i];
    append(
      cursor + gaps[i],
      home,
      i === 0
        ? '出门前先在家做点手头的事，不急着赶时间。'
        : '两趟出门之间回家歇歇，喝口水再走。',
      '松弛',
    );
    append(
      cursor + durations[i],
      poi,
      outingActivity(poi, weather, favorites.has(poi.poi_id), visits.get(poi.poi_id), (i + variantOffset) % 3),
      favorites.has(poi.poi_id) ? '惬意' : '期待',
      true,
      activityCost(poi, random),
    );
  }

  append(
    bedtime,
    home,
    count > 0
      ? '把外出的事办完了，回家吃点东西，留些时间给自己。'
      : weather.is_rain
        ? '下雨又没有合适的室内去处，索性在家读点东西、给自己做顿饭。'
        : '今天没排到合适的去处，就在家做顿饭，把搁了几天的书翻几页。',
    '踏实',
  );
  appendSleep(END_OF_DAY, '洗漱后关灯睡觉，不再安排出门。');

  // 外出不足两段时，优先用清醒时的居家安排补足亮点。
  let highlightCount = count;
  for (const block of [...blocks.filter((item) => !sleepBlocks.has(item)), ...sleepBlocks]) {
    if (highlightCount >= 2) break;
    if (!block.is_highlight) {
      block.is_highlight = true;
      highlightCount++;
    }
  }

  const weatherNote = weather.is_rain
    ? count > 0 ? '今天下雨，外出都安排在室内。' : '今天下雨，没有合适的室内去处，就留在家里。'
    : count === 0
      ? '今天不下雨，但没有合适的外出安排，就留在家里。'
      : mild
        ? '今天不下雨，温度也合适，室内外都可以安排。'
        : '今天气温偏高或偏低，选地点时优先考虑室内。';

  return {
    date,
    summary: `${weather.condition} ${weather.temp_min_c}~${weather.temp_max_c}°C`,
    weather_note: weatherNote,
    reject_round: 0,
    locked: false,
    blocks,
  };
}

export function plannerSelfCheck(): string[] {
  const errors: string[] = [];

  function fixture(id: string, category: CityPoi['category'], indoor: boolean): CityPoi {
    return {
      poi_id: id,
      name: id,
      category,
      norm_x: 0,
      norm_y: 0,
      is_indoor: indoor,
      services: [],
      price_min: 0,
      price_max: 0,
      gift_candidates: [],
    };
  }

  const home = fixture('家', 'home', true);
  const park = fixture('小公园', 'park', false);
  const cafe = fixture('街角咖啡馆', 'cafe', true);
  const bookstore = fixture('旧书店', 'bookstore', true);
  const gym = fixture('健身房', 'gym', true);
  const base: PlanRequest = {
    date: '2026-12-05',
    weather: { condition: '多云', temp_min_c: 14, temp_max_c: 24, is_rain: false },
    pois: [park, cafe, bookstore, gym],
    home,
    recent: [{ date: '2026-12-02', poi_ids: [bookstore.poi_id] }],
    favorite_poi_ids: [],
    wake_hour: 8,
    sleep_hour: 23,
    seed: 42,
  };

  function check(label: string, req: PlanRequest, minTrips: number, maxTrips: number): LifeBlock[] {
    const plan = planDay(req);
    const at = (minute: number): string => atMinute(req.date, minute);
    const trips = plan.blocks.filter((block) => block.poi_id !== home.poi_id);
    const minutes = (timestamp: string): number =>
      Number(timestamp.slice(11, 13)) * 60 + Number(timestamp.slice(14, 16));

    let previousEnd = at(0);
    for (const block of plan.blocks) {
      if (block.start_at !== previousEnd || block.start_at >= block.end_at) {
        errors.push(`${label}：${block.block_id} 存在空档、重叠或非正时长`);
      }
      previousEnd = block.end_at;
    }
    if (previousEnd !== at(END_OF_DAY)) errors.push(`${label}：未覆盖到 23:59`);

    const highlights = plan.blocks.filter((block) => block.is_highlight).length;
    if (highlights < 2 || highlights > 3) errors.push(`${label}：亮点数量不正确`);
    if (trips.length < minTrips || trips.length > maxTrips) {
      errors.push(`${label}：外出次数不正确`);
    }
    for (const trip of trips) {
      const length = minutes(trip.end_at) - minutes(trip.start_at);
      if (length < MIN_OUTING || length > MAX_OUTING) errors.push(`${label}：外出时长不正确`);
      if (trip.start_at < at(req.wake_hour * 60 + 60) || trip.end_at > at(req.sleep_hour * 60)) {
        errors.push(`${label}：外出侵占晨间或睡眠时间`);
      }
      if (req.weather.is_rain && !trip.is_indoor) errors.push(`${label}：雨天安排了户外地点`);
    }
    if (JSON.stringify(plan) !== JSON.stringify(planDay(req))) {
      errors.push(`${label}：相同输入未生成相同计划`);
    }
    return trips;
  }

  for (let seed = 0; seed < 12; seed++) {
    const trips = check(`无雨 seed=${seed}`, { ...base, seed }, 2, 3);
    if (trips.some((trip) => trip.poi_id === bookstore.poi_id)) {
      errors.push(`无雨 seed=${seed}：选了三天内去过的非常去点`);
    }
  }

  const rain = { ...base, weather: { ...base.weather, condition: '小雨', is_rain: true } };
  check('雨天只剩一个可用点', { ...rain, pois: [park, cafe, bookstore] }, 1, 1);
  check('雨天没有可用点', { ...rain, pois: [park, bookstore] }, 0, 0);
  check('常去点豁免', { ...rain, favorite_poi_ids: [bookstore.poi_id] }, 2, 3);
  check('早点睡', { ...base, sleep_hour: 20 }, 2, 3);

  return errors;
}
