import type { Job, TravelTrip } from './career_travel.ts';
import type { CityMapData, CityPoi } from './presets.ts';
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
  feedback?: string;
}

type OutingStyleCategory = CityPoi['category'] | 'cafe' | 'bookstore' | 'gym';

function inferStyleCategory(poi: CityPoi): OutingStyleCategory {
  const hint = `${poi.name} ${(poi.services ?? []).join(' ')}`;
  if (/咖啡|拿铁|手冲|茶饮|甜品/.test(hint)) return 'cafe';
  if (/书屋|书店|图书|阅读/.test(hint)) return 'bookstore';
  if (/健身|瑜伽|运动/.test(hint)) return 'gym';
  return poi.category;
}

function matchesFeedback(poi: CityPoi, feedback: string): boolean {
  const clean = feedback.trim();
  if (!clean) return false;
  if (poi.name.includes(clean) || clean.includes(poi.name)) return true;
  const text = `${poi.name} ${(poi.services ?? []).join(' ')}`;
  const groups: Array<[RegExp, RegExp]> = [
    [/安静|看书|书店|图书|阅读|写字/, /书|阅读|图书|自习/],
    [/咖啡|甜品|喝茶|下午茶|发呆/, /咖啡|茶|甜品|书/],
    [/公园|散步|晒太阳|透气|绿化/, /公园|散步|长椅/],
    [/吃|小吃|夜宵|甜水|糖水|饭/, /小吃|美食|夜宵|糖水|餐/],
    [/逛街|商场|买|礼物|购物/, /商场|广场|逛街|文具/],
    [/室内|躲雨|避雨|别淋雨/, /.*/],
  ];
  return groups.some(([fbRe, poiRe]) => fbRe.test(clean) && (fbRe.source.includes('室内') ? poi.is_indoor : poiRe.test(text)));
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
    Record<OutingStyleCategory, { place: string; action: string; hope: string }>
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

  const styleCategory = inferStyleCategory(poi);
  const { place, action, hope } = copy[styleCategory] ?? {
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
  const ranges: Partial<Record<OutingStyleCategory, readonly [number, number]>> = {
    cafe: [10, 40],
    food_street: [10, 40],
    bookstore: [0, 60],
    park: [0, 0],
    mall: [0, 120],
  };
  const [min, max] = ranges[inferStyleCategory(poi)] ?? [0, 50];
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
  const feedback = (req.feedback ?? '').trim();
  const feedbackHash = [...feedback].reduce((sum, ch, idx) => sum + ch.charCodeAt(0) * (idx + 17), 0);
  const random = mulberry32((req.seed ^ feedbackHash) >>> 0);
  const { date, weather, home } = req;
  const favorites = new Set(req.favorite_poi_ids);
  const visits = recentVisits(req);
  const wake = clockMinutes(req.wake_hour, 8 * 60);
  const requestedBedtime = clockMinutes(req.sleep_hour, LATEST_BEDTIME);
  const bedtime = requestedBedtime > wake ? requestedBedtime : LATEST_BEDTIME;

  // 硬约束先过滤；同一个点位当天最多安排一次。
  const seen = new Set<string>();
  const stayHomeFeedback = /(不出门|在家|宅|窝着|休息)/.test(feedback);
  const preferIndoorFeedback = /(室内|躲雨|避雨)/.test(feedback);
  const candidates = stayHomeFeedback
    ? []
    : req.pois.filter((poi) => {
        if (poi.poi_id === home.poi_id || seen.has(poi.poi_id)) return false;
        if ((weather.is_rain || preferIndoorFeedback) && poi.is_indoor !== true) return false;
        if ((visits.get(poi.poi_id) ?? Infinity) <= 3 && !favorites.has(poi.poi_id) && !matchesFeedback(poi, feedback)) return false;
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

  // 逐次按权重抽样：常去点保留熟悉感，新点和不同品类增加变化；有微调意见时优先贴合意见。
  for (let i = 0; i < count; i++) {
    const weights = candidates.map((poi) => {
      const age = visits.get(poi.poi_id);
      const memory = age === undefined ? 1.5 : age <= 3 ? 0.65 : 1;
      const favorite = favorites.has(poi.poi_id) ? 1.8 : 1;
      const variety = usedCategories.has(poi.category) ? 0.6 : 1;
      const comfort = !weather.is_rain && poi.is_indoor !== mild ? 1.35 : 1;
      const fbBoost = matchesFeedback(poi, feedback) ? 6 : 1;
      return memory * favorite * variety * comfort * fbBoost;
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
      block_kind: 'leisure',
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
    const nearby = i > 0 && gaps[i] <= 30;
    append(
      cursor + gaps[i],
      nearby ? { ...chosen[i - 1], is_indoor: true } : home,
      i === 0
        ? '出门前先在家做点手头的事，不急着赶时间。'
        : nearby ? '从上一站顺路转场，在街角歇口气再逛下一处。'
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

  let weatherNote = weather.is_rain
    ? count > 0 ? '今天下雨，外出都安排在室内。' : '今天下雨，没有合适的室内去处，就留在家里。'
    : count === 0
      ? '今天不下雨，但没有合适的外出安排，就留在家里。'
      : mild
        ? '今天不下雨，温度也合适，室内外都可以安排。'
        : '今天气温偏高或偏低，选地点时优先考虑室内。';
  if (weather.temp_min_c <= 5 || weather.temp_max_c <= 8) weatherNote += '气温偏低，出门记得多穿件外套保暖。';
  if (weather.temp_max_c >= 33) weatherNote += '天气较热，出门注意防晒补水。';

  return {
    date,
    summary: `${weather.condition} ${weather.temp_min_c}~${weather.temp_max_c}°C`,
    weather_note: weatherNote,
    reject_round: 0,
    locked: false,
    blocks,
  };
}

export function isCommitment(block: LifeBlock): boolean {
  return block.block_kind === 'work' || block.block_kind === 'travel' || block.block_kind === 'part_time';
}

const WORKPLACE_HINTS: Record<string, { categories: string[]; keywords: RegExp[] }> = {
  office: { categories: ['mall', 'campus', 'other'], keywords: [/行政|写字楼|办公|公司|中心|广场/] },
  programmer: { categories: ['campus', 'mall', 'other'], keywords: [/科技|软件|写字楼|办公|学院|广场/] },
  designer: { categories: ['mall', 'campus', 'other'], keywords: [/设计|文创|书|广场|咖啡/] },
  media_editor: { categories: ['mall', 'campus', 'other'], keywords: [/传媒|文化|学院|广场|咖啡/] },
  bookseller: { categories: ['other', 'campus', 'mall'], keywords: [/书|阅读|图书/] },
  barista: { categories: ['other', 'mall', 'food_street'], keywords: [/咖啡|手冲/] },
  baker: { categories: ['food_street', 'mall', 'other'], keywords: [/甜品|烘焙|咖啡|小吃|广场/] },
  chef_assist: { categories: ['food_street', 'mall', 'other'], keywords: [/小吃|餐|食|街/] },
  florist: { categories: ['mall', 'park', 'other'], keywords: [/花|广场|公园|街/] },
  museum_guide: { categories: ['other', 'campus', 'park'], keywords: [/馆|博物|美术|文化|学院/] },
  vet_nurse: { categories: ['mall', 'other', 'park'], keywords: [/宠|广场|园/] },
};

export function resolveWorkplacePoi(
  cityMap: CityMapData | undefined,
  jobId: string,
  jobName = '',
): { poiId: string; poiName: string } {
  const cleanId = jobId.startsWith('job-')
    ? jobId.slice(4)
    : jobId.startsWith('workplace:')
      ? jobId.slice('workplace:'.length)
      : jobId;
  const fallbackId = cleanId ? `job-${cleanId}` : 'job-office';
  const fallbackName = jobName || '办公地点';
  const pois = cityMap?.pois ?? [];
  if (!pois.length) return { poiId: fallbackId, poiName: fallbackName };

  const nonTransit = pois.filter(
    (p) => p.poi_id !== cityMap?.home_poi_id && p.category !== 'home' && p.category !== 'metro' && p.category !== 'bus_stop',
  );
  const pool = nonTransit.length ? nonTransit : pois;
  const hints = WORKPLACE_HINTS[cleanId] ?? { categories: ['mall', 'campus', 'other'], keywords: [/办公|写字楼|广场|公司|文化/] };

  for (const re of hints.keywords) {
    const hit = pool.find((p) => re.test(`${p.name} ${(p.services ?? []).join(' ')}`));
    if (hit) return { poiId: hit.poi_id, poiName: hit.name };
  }
  for (const cat of hints.categories) {
    const hit = pool.find((p) => p.category === cat);
    if (hit) return { poiId: hit.poi_id, poiName: hit.name };
  }
  const chosen = pool[0] ?? pois[0];
  return { poiId: chosen.poi_id, poiName: chosen.name };
}

export function scheduleWorkShift(
  date: string,
  jobId: string,
  job: Job,
  startHour = 9,
  cityMap?: CityMapData,
): LifeBlock {
  const wp = resolveWorkplacePoi(cityMap, jobId, job.name);
  const poiLabel = wp.poiName === job.name ? wp.poiName : `${wp.poiName}（${job.name}）`;
  return {
    block_id: `work-${date}-${jobId}`, block_kind: 'work', job_id: jobId,
    start_at: atMinute(date, startHour * 60), end_at: atMinute(date, (startHour + job.hours) * 60),
    poi_id: wp.poiId, poi_name: poiLabel, is_indoor: true,
    activity: job.activityHint, scene_hint_en: job.sceneHintEn, mood: '专注', work_hourly_rate: job.hourlyRate,
    status: 'planned', is_highlight: true, travel_minutes: 0, travel_cost: 0,
    activity_cost: 0, transport_mode: '',
  };
}

export function scheduleTravelBlocks(date: string, trip: TravelTrip, timezone = 'Asia/Shanghai'): LifeBlock[] {
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  const local = (time: string) => formatter.format(new Date(time)).replace(' ', 'T');
  const times = [trip.departureAt, trip.arrivalAt, trip.returnAt, trip.completedAt].map(local);
  const place = trip.destination;
  const vehicle = trip.mode === 'train' ? 'passenger train with a window view' : 'airliner cabin with a window view';
  const phases = [
    { id: 'outbound', activity: `前往${place.name}`, scene: `outbound journey, ${vehicle}`, visit: false },
    { id: 'visit', activity: `游览${place.attraction || place.name}`, scene: trip.sceneHintEn, visit: true },
    { id: 'return', activity: `从${place.name}返程`, scene: `return journey, ${vehicle}`, visit: false },
  ];
  return phases.flatMap((phase, index) => {
    const start = [times[index], atMinute(date, 0)].sort()[1];
    const end = [times[index + 1], atMinute(date, END_OF_DAY)].sort()[0];
    if (start >= end) return [];
    const block: LifeBlock = {
      block_id: `travel-${trip.id}-${date}-${phase.id}`, block_kind: 'travel',
      trip_id: trip.id, start_at: start, end_at: end,
      poi_id: place.id, poi_name: place.name, is_indoor: !phase.visit,
      activity: phase.activity, scene_hint_en: phase.scene,
      destination_weather: place.weather, destination_weather_tags_en: place.weatherTagsEn,
      status: 'planned', is_highlight: phase.visit, mood: '期待',
      transport_mode: phase.visit ? '' : trip.mode,
      travel_minutes: 0, travel_cost: 0, activity_cost: 0,
    };
    // Compare local wall times independently of the host timezone.
    if (!phase.visit || Date.parse(start + 'Z') + 360 * 60000 > Date.parse(end + 'Z')) return [block];
    const periods: [number, string, boolean, boolean][] = [
      [510, '在当地住处睡个好觉，养足精神', true, false],
      [750, '上午逛逛' + (place.attraction || place.name) + '，感受当地清晨气息', false, true],
      [1080, '下午慢游' + place.name + '街头巷尾' + (place.souvenir ? '，顺便看看' + place.souvenir : ''), false, true],
      [1350, '晚上尝尝' + place.name + '当地特色小吃、看看夜色', false, false],
      [END_OF_DAY, '回到住处洗漱休息，整理今日旅行照片', true, false],
    ];
    let cursor = start;
    return periods.flatMap(([until, activity, is_indoor, is_highlight]) => {
      const boundary = atMinute(date, until);
      const end_at = boundary < end ? boundary : end;
      if (cursor >= end_at) return [];
      const start_at = cursor;
      cursor = end_at;
      return [{ ...block, block_id: block.block_id + '-' + until, start_at, end_at, activity, is_indoor, is_highlight }];
    });
  });
}

/** 固定行程占用对应时段，保留其余空闲时间。 */
export function overlayCommitments(leisure: LifeBlock[], commitments: LifeBlock[]): LifeBlock[] {
  let free = leisure.filter((block) => !isCommitment(block));
  for (const fixed of commitments) {
    free = free.flatMap((block) => {
      if (block.end_at <= fixed.start_at || block.start_at >= fixed.end_at) return [block];
      const fragments: LifeBlock[] = [];
      if (block.start_at < fixed.start_at) fragments.push({ ...block, end_at: fixed.start_at });
      if (block.end_at > fixed.end_at) {
        fragments.push({ ...block, block_id: `${block.block_id}-after-${fixed.block_id}`, start_at: fixed.end_at,
          ...(fragments.length ? { is_highlight: false, activity_cost: 0, travel_cost: 0, travel_minutes: 0 } : {}) });
      }
      return fragments;
    });
  }
  return [...free, ...commitments].sort((a, b) => a.start_at.localeCompare(b.start_at));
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
    // 同一地点连续的就近休息不算新一趟外出。
    const trips = plan.blocks.filter((block, i) => block.poi_id !== home.poi_id &&
      block.poi_id !== plan.blocks[i - 1]?.poi_id);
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
