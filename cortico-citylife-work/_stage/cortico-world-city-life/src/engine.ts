/**
 * Self-contained pure-Node City Life Engine for Coopanion.
 * Persists state in JSON under `dataDir`, runs weather & OSM imports,
 * plans today/tomorrow blocks, and optionally triggers local ComfyUI rendering.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { planDay, type PlanRequest } from './planner.ts';
import { buildWeekSummary, type WeekDay, type WeekInput, type WeekSummary } from './weekly.ts';
import { basename, extname, join, resolve } from 'node:path';
import type { CityLifeConfigSection } from './config.ts';
import {
  createDefaultCityMap,
  createDefaultOwnerSchedule,
  createDefaultTransports,
  type CityMapData,
  type CityPoi,
  type OwnerSchedule,
  type OwnerSlot,
  type PoiCategory,
  type TransportMode,
} from './presets.ts';

export interface WeatherInfo {
  date: string;
  city: string;
  condition: string;
  temp_c: number;
  temp_min_c: number;
  temp_max_c: number;
  is_rain: boolean;
  precip_mm: number;
  fetched_at: string;
}

export interface LifeBlock {
  block_id: string;
  start_at: string;
  end_at: string;
  poi_id: string;
  poi_name: string;
  is_indoor: boolean;
  activity: string;
  mood: string;
  status: 'planned' | 'active' | 'completed' | 'modified' | 'cancelled';
  is_highlight: boolean;
  transport_mode: string;
  travel_minutes: number;
  travel_cost: number;
  activity_cost: number;
  image_file?: string;
}

export interface DailyPlan {
  date: string;
  summary: string;
  weather_note: string;
  reject_round: number;
  locked: boolean;
  blocks: LifeBlock[];
}

export interface GiftItem {
  gift_id: string;
  name: string;
  delivered: boolean;
  price: number;
  bought_poi_id: string;
}

export interface WalletTx {
  at: string;
  note: string;
  amount: number;
}

export interface MemoryItem {
  id: string;
  category: 'location' | 'relation' | 'mood';
  summary: string;
  poi_id: string;
  date: string;
}

interface PersistedState {
  cityMap: CityMapData;
  transports: TransportMode[];
  ownerSchedule: OwnerSchedule;
  wallet: {
    balance: number;
    daily_allowance: number;
    last_allowance_date: string;
    transactions: WalletTx[];
    gifts: GiftItem[];
  };
  weatherByDate: Record<string, WeatherInfo>;
  plansByDate: Record<string, DailyPlan>;
  memories: MemoryItem[];
  updates: string[];
  prepareImagesWithPlan: boolean;
}

const VALID_CATEGORIES = new Set<PoiCategory>([
  'home', 'metro', 'bus_stop', 'park', 'mall', 'food_street', 'campus', 'other',
]);

const WMO_TEXT: Record<number, { label: string; rain: boolean }> = {
  0: { label: '晴朗', rain: false },
  1: { label: '多云转晴', rain: false },
  2: { label: '多云', rain: false },
  3: { label: '阴天', rain: false },
  45: { label: '有雾', rain: false },
  48: { label: '薄雾', rain: false },
  51: { label: '毛毛雨', rain: true },
  53: { label: '小雨', rain: true },
  55: { label: '细雨', rain: true },
  61: { label: '小雨', rain: true },
  63: { label: '中雨', rain: true },
  65: { label: '大雨', rain: true },
  80: { label: '阵雨', rain: true },
  81: { label: '中阵雨', rain: true },
  82: { label: '强阵雨', rain: true },
  95: { label: '雷阵雨', rain: true },
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function dateStrInTz(date = new Date(), timeZone = 'Asia/Shanghai'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

function hhmmInTz(date = new Date(), timeZone = 'Asia/Shanghai'): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone, hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(date);
  const map = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return `${map.hour}:${map.minute}`;
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function distKm(a: CityPoi, b: CityPoi): number {
  const dx = (a.norm_x - b.norm_x) / 1000 * 6;
  const dy = (a.norm_y - b.norm_y) / 1000 * 6;
  return Math.max(0.1, Number(Math.hypot(dx, dy).toFixed(2)));
}

function inTimeWindow(nowHhmm: string, startHhmm: string, endHhmm: string): boolean {
  if (!startHhmm || !endHhmm || startHhmm === endHhmm) return true;
  const nowM = toMinutes(nowHhmm);
  const sM = toMinutes(startHhmm);
  const eM = toMinutes(endHhmm);
  if (sM <= eM) return nowM >= sM && nowM <= eM;
  return nowM >= sM || nowM <= eM;
}

export class CityLifeEngine {
  private readonly stateFile: string;
  private readonly mediaDir: string;
  private state: PersistedState;

  constructor(
    private readonly dataDir: string,
    private readonly getCfg: () => CityLifeConfigSection,
    private readonly timezone = 'Asia/Shanghai',
  ) {
    mkdirSync(dataDir, { recursive: true });
    this.mediaDir = join(dataDir, 'city-life-media');
    mkdirSync(this.mediaDir, { recursive: true });
    this.stateFile = join(dataDir, 'city-life-state.json');
    this.state = this.load();
  }

  private load(): PersistedState {
    if (existsSync(this.stateFile)) {
      try {
        const raw = JSON.parse(readFileSync(this.stateFile, 'utf8')) as Partial<PersistedState>;
        if (raw && typeof raw === 'object' && raw.cityMap?.pois?.length) {
          return {
            cityMap: raw.cityMap,
            transports: raw.transports?.length ? raw.transports : createDefaultTransports(),
            ownerSchedule: raw.ownerSchedule ?? createDefaultOwnerSchedule(),
            wallet: raw.wallet ?? this.defaultWallet(),
            weatherByDate: raw.weatherByDate ?? {},
            plansByDate: raw.plansByDate ?? {},
            memories: Array.isArray(raw.memories) ? raw.memories : [],
            updates: Array.isArray(raw.updates) ? raw.updates : [],
            prepareImagesWithPlan: Boolean(raw.prepareImagesWithPlan),
          };
        }
      } catch {
        // Fall through cleanly to fresh defaults if file was corrupted.
      }
    }
    return {
      cityMap: createDefaultCityMap(this.getCfg().cityName),
      transports: createDefaultTransports(),
      ownerSchedule: createDefaultOwnerSchedule(),
      wallet: this.defaultWallet(),
      weatherByDate: {},
      plansByDate: {},
      memories: [
        {
          id: 'mem-init-1',
          category: 'location',
          summary: '在青禾独立书屋靠窗的位置发呆，挑了一枚银杏叶书签。',
          poi_id: 'book-1',
          date: dateStrInTz(new Date(), this.timezone),
        },
        {
          id: 'mem-init-2',
          category: 'mood',
          summary: '今天风很温柔，慢慢出门逛逛也不错。',
          poi_id: 'home-1',
          date: dateStrInTz(new Date(), this.timezone),
        },
      ],
      updates: ['城市生活已就绪，可以随时在地图上添加常去的小店或生成今日剧本。'],
      prepareImagesWithPlan: false,
    };
  }

  private defaultWallet(): PersistedState['wallet'] {
    return {
      balance: 200,
      daily_allowance: 30,
      last_allowance_date: dateStrInTz(new Date(), this.timezone),
      transactions: [
        { at: dateStrInTz(new Date(), this.timezone), note: '初始生活零花钱', amount: 200 },
      ],
      gifts: [
        { gift_id: 'gift-init-1', name: '手绘城市明信片', delivered: false, price: 15, bought_poi_id: 'book-1' },
      ],
    };
  }

  private save(): void {
    writeFileSync(this.stateFile, JSON.stringify(this.state, null, 2), 'utf8');
  }

  private todayStr(): string {
    return dateStrInTz(new Date(), this.timezone);
  }

  private tomorrowStr(): string {
    return addDays(this.todayStr(), 1);
  }

  private syncAllowance(): void {
    const today = this.todayStr();
    if (this.state.wallet.last_allowance_date !== today && this.state.wallet.daily_allowance > 0) {
      const add = this.state.wallet.daily_allowance;
      this.state.wallet.balance = Number((this.state.wallet.balance + add).toFixed(2));
      this.state.wallet.last_allowance_date = today;
      this.state.wallet.transactions.unshift({ at: today, note: '每日零花钱到账', amount: add });
      this.state.wallet.transactions = this.state.wallet.transactions.slice(0, 40);
      this.save();
    }
  }

  private settleTodayBlocks(): void {
    const today = this.todayStr();
    const plan = this.state.plansByDate[today];
    if (!plan) return;
    const nowM = toMinutes(hhmmInTz(new Date(), this.timezone));
    let dirty = false;
    for (const blk of plan.blocks) {
      if (blk.status === 'cancelled') continue;
      const sM = toMinutes(blk.start_at.slice(11, 16));
      const eM = blk.end_at.slice(11, 16) === '24:00' ? 1440 : toMinutes(blk.end_at.slice(11, 16));
      const nextStatus: LifeBlock['status'] =
        nowM >= eM ? 'completed' : nowM >= sM && nowM < eM ? 'active' : 'planned';
      if (blk.status !== nextStatus) {
        blk.status = nextStatus;
        dirty = true;
      }
    }
    if (dirty) this.save();
  }

  async ensureTodayPlan(): Promise<DailyPlan> {
    const today = this.todayStr();
    if (!this.state.plansByDate[today]) {
      return this.generatePlan(today, { withImages: false });
    }
    this.settleTodayBlocks();
    return this.state.plansByDate[today];
  }

  getWeatherSync(date = this.todayStr()): WeatherInfo {
    const existing = this.state.weatherByDate[date];
    if (existing) return existing;
    return {
      date,
      city: this.state.cityMap.city_name || this.getCfg().cityName,
      condition: '晴朗多云',
      temp_c: 20,
      temp_min_c: 15,
      temp_max_c: 24,
      is_rain: false,
      precip_mm: 0,
      fetched_at: new Date().toISOString(),
    };
  }

  async refreshWeather(date = this.todayStr()): Promise<WeatherInfo> {
    const { center_lat, center_lon, city_name } = this.state.cityMap;
    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${encodeURIComponent(center_lat)}&longitude=${encodeURIComponent(center_lon)}&daily=weathercode,temperature_2m_max,temperature_2m_min,precipitation_sum&current=temperature_2m,weathercode&timezone=${encodeURIComponent(this.timezone)}`;
      const resp = await fetch(url, { signal: AbortSignal.timeout(6000) });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const json = (await resp.json()) as {
        current?: { temperature_2m?: number; weathercode?: number };
        daily?: { time?: string[]; weathercode?: number[]; temperature_2m_max?: number[]; temperature_2m_min?: number[]; precipitation_sum?: number[] };
      };
      const idx = Math.max(0, (json.daily?.time ?? []).indexOf(date));
      const code = Number(
        (date === this.todayStr() ? json.current?.weathercode : json.daily?.weathercode?.[idx]) ??
        json.daily?.weathercode?.[idx] ?? 1,
      );
      const mapped = WMO_TEXT[code] ?? { label: code >= 51 ? '有雨' : '多云', rain: code >= 51 };
      const tmax = Number(json.daily?.temperature_2m_max?.[idx] ?? 23);
      const tmin = Number(json.daily?.temperature_2m_min?.[idx] ?? 14);
      const precip = Number(json.daily?.precipitation_sum?.[idx] ?? 0);
      const info: WeatherInfo = {
        date,
        city: city_name || this.getCfg().cityName,
        condition: mapped.label,
        temp_c: Number(json.current?.temperature_2m ?? Math.round((tmax + tmin) / 2)),
        temp_min_c: Math.round(tmin),
        temp_max_c: Math.round(tmax),
        is_rain: mapped.rain || precip >= 1.5,
        precip_mm: Number(precip.toFixed(1)),
        fetched_at: new Date().toISOString(),
      };
      this.state.weatherByDate[date] = info;
      this.save();
      if (date === this.todayStr() && info.is_rain && this.getCfg().rainToIndoor) {
        this.adaptWeatherToIndoor(date);
      }
      return info;
    } catch {
      const fallback = this.getWeatherSync(date);
      this.state.weatherByDate[date] = fallback;
      this.save();
      return fallback;
    }
  }

  adaptWeatherToIndoor(date = this.todayStr()): { changed: boolean; message: string } {
    const plan = this.state.plansByDate[date];
    const weather = this.getWeatherSync(date);
    if (!plan || !weather.is_rain) return { changed: false, message: '天气不需要室内改排。' };
    const indoorPois = this.state.cityMap.pois.filter((p) => p.is_indoor && p.category !== 'metro' && p.category !== 'bus_stop');
    const home = this.state.cityMap.pois.find((p) => p.poi_id === this.state.cityMap.home_poi_id) ?? this.state.cityMap.pois[0];
    const nowM = date === this.todayStr() ? toMinutes(hhmmInTz(new Date(), this.timezone)) : 0;
    let changed = 0;
    for (const blk of plan.blocks) {
      if (blk.status === 'completed' || blk.status === 'cancelled') continue;
      if (toMinutes(blk.start_at.slice(11, 16)) < nowM && blk.status !== 'active') continue;
      if (!blk.is_indoor) {
        const alt = indoorPois[changed % Math.max(1, indoorPois.length)] ?? home;
        blk.poi_id = alt.poi_id;
        blk.poi_name = alt.name;
        blk.is_indoor = true;
        blk.activity = `外面转成${weather.condition}了，改去${alt.name}${alt.services[0] ? `（${alt.services[0]}）` : '避雨歇歇'}`;
        blk.status = 'modified';
        this.invalidateBlockImage(blk);
        changed += 1;
      }
    }
    if (changed > 0) {
      this.state.updates.unshift(`${weather.condition}自动把 ${changed} 段室外行程改到了室内。`);
      this.state.updates = this.state.updates.slice(0, 12);
      this.save();
      return { changed: true, message: `已因${weather.condition}将 ${changed} 段室外日程改为室内。` };
    }
    return { changed: false, message: '未发现受降雨影响的待办室外行程。' };
  }

  private pickTransport(from: CityPoi, to: CityPoi, rain: boolean): { mode: TransportMode; minutes: number; cost: number } {
    const km = distKm(from, to);
    const pool = this.state.transports.filter(
      (t) => t.enabled && (!rain || t.rain_available) && km <= t.max_walk_km && t.cost <= Math.max(0, this.state.wallet.balance),
    );
    const chosen = pool[0] ?? this.state.transports[0] ?? createDefaultTransports()[0];
    const minutes = Math.max(4, Math.round((km / Math.max(1, chosen.speed_kmh)) * 60));
    return { mode: chosen, minutes, cost: chosen.cost };
  }

  /** 本周回顾：把这一周的计划、消费和记忆汇总成一张卡片。 */
  weekSummary(weekStart?: string): WeekSummary {
    const today = this.todayStr();
    const start = weekStart ?? this.mondayOf(today);
    const days: WeekDay[] = [];
    for (let index = 0; index < 7; index += 1) {
      const date = addDays(start, index);
      const plan = this.state.plansByDate[date];
      const blocks = plan?.blocks ?? [];
      const spend = blocks
        .filter((block) => block.status !== 'cancelled')
        .reduce((sum, block) => sum + (block.activity_cost || 0) + (block.travel_cost || 0), 0);
      days.push({ date, blocks, spend: Number(spend.toFixed(2)) });
    }
    const end = days[6].date;
    const input: WeekInput = {
      week_start: start,
      week_end: end,
      days,
      memories: this.state.memories
        .filter((memory) => memory.date >= start && memory.date <= end)
        .map((memory) => ({ date: memory.date, category: memory.category, summary: memory.summary })),
      companion_names: [],
      character_name: this.getCfg().characterName || '小伴',
    };
    return buildWeekSummary(input);
  }

  /** 取某天所在的周一（ISO 周）。 */
  private mondayOf(date: string): string {
    const day = new Date(`${date}T12:00:00Z`).getUTCDay();
    const offset = day === 0 ? 6 : day - 1;
    return addDays(date, -offset);
  }

  /** 新行程生成器：有理由的约束采样；失败时返回 null，调用方退回旧模板。 */
  private tryPlanDay(
    targetDate: string,
    weather: WeatherInfo,
    home: CityPoi,
    pool: CityPoi[],
  ): LifeBlock[] | null {
    try {
      const recent = Object.values(this.state.plansByDate)
        .filter((plan) => plan.date < targetDate)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 7)
        .map((plan) => ({
          date: plan.date,
          poi_ids: plan.blocks
            .filter((block) => block.status !== 'cancelled')
            .map((block) => block.poi_id),
        }));

      // 记忆里出现两次以上的地点，当作"常去"。
      const counts = new Map<string, number>();
      for (const memory of this.state.memories) {
        if (!memory.poi_id) continue;
        counts.set(memory.poi_id, (counts.get(memory.poi_id) ?? 0) + 1);
      }
      const favorites = [...counts.entries()]
        .filter(([, count]) => count >= 2)
        .map(([poiId]) => poiId);

      const seed =
        Number(targetDate.replace(/-/g, '')) ^
        [...targetDate].reduce((sum, char) => sum + char.charCodeAt(0), 0);

      const request: PlanRequest = {
        date: targetDate,
        weather: {
          condition: weather.condition,
          temp_min_c: weather.temp_min_c,
          temp_max_c: weather.temp_max_c,
          is_rain: weather.is_rain,
        },
        pois: pool.filter((poi) => poi.poi_id !== home.poi_id),
        home,
        recent,
        favorite_poi_ids: favorites,
        wake_hour: 8,
        sleep_hour: 23,
        seed,
      };

      const plan = planDay(request);
      const blocks = plan?.blocks ?? [];
      if (blocks.length < 4) return null;
      if (blocks[0].start_at.slice(11, 16) !== '00:00') return null;
      if (blocks[blocks.length - 1].end_at.slice(11, 16) !== '23:59') return null;
      return blocks;
    } catch {
      return null;
    }
  }

  async generatePlan(
    targetDate = this.todayStr(),
    opts: { withImages?: boolean; feedback?: string } = {},
  ): Promise<DailyPlan & { rendered_images?: number }> {
    const weather = await this.refreshWeather(targetDate);
    const cfg = this.getCfg();
    const avoidOutdoor = weather.is_rain && cfg.rainToIndoor;
    const home = this.state.cityMap.pois.find((p) => p.poi_id === this.state.cityMap.home_poi_id) ?? this.state.cityMap.pois[0];
    const visitable = this.state.cityMap.pois.filter(
      (p) => p.poi_id !== home.poi_id && p.category !== 'metro' && p.category !== 'bus_stop' && (!avoidOutdoor || p.is_indoor),
    );
    const pool = visitable.length ? visitable : [home];

    const feedback = (opts.feedback ?? '').trim();
    const seedOffset = Math.abs(targetDate.split('-').reduce((a, x) => a + Number(x), 0) + feedback.length);
    const pick = (i: number) => pool[(seedOffset + i) % pool.length];
    const slotDefs: Array<{ start: string; end: string; poi: CityPoi; act: (p: CityPoi) => string; mood: string; hl: boolean }> = [
      { start: '00:00', end: '08:00', poi: home, act: () => '好好睡觉，清晨慢慢醒来准备早饭', mood: '慵懒', hl: false },
      { start: '08:00', end: '10:00', poi: home, act: (p) => `在${p.name}收拾桌面、听轻音乐看一会儿窗外`, mood: '平静', hl: false },
      {
        start: '10:00', end: '12:30',
        poi: feedback.includes('安静') || feedback.includes('书') ? (pool.find((x) => x.services.includes('阅读')) ?? pick(0)) : pick(0),
        act: (p) => `去${p.name}${p.services[0] ? `逛逛（${p.services[0]}）` : '散散心'}`, mood: '开心', hl: true,
      },
      { start: '12:30', end: '14:30', poi: pick(1), act: (p) => `在${p.name}吃午饭小憩一会儿`, mood: '惬意', hl: false },
      { start: '14:30', end: '17:30', poi: pick(2), act: (p) => `下午在${p.name}${p.services[0] ? `体验${p.services[0]}` : '悠闲散步'}${feedback ? '（已按微调意见调整）' : ''}`, mood: '欣喜', hl: true },
      { start: '17:30', end: '20:30', poi: pick(3), act: (p) => `傍晚去${p.name}${p.category === 'food_street' ? '吃点热乎小吃' : '慢悠悠逛街'}`, mood: '放松', hl: true },
      { start: '20:30', end: '24:00', poi: home, act: (p) => `回到${p.name}写今天的小记，早点休息`, mood: '犯困', hl: false },
    ];

    let prev = home;
    const prevPlan = this.state.plansByDate[targetDate];
    if (prevPlan) {
      for (const oldBlk of prevPlan.blocks) this.invalidateBlockImage(oldBlk);
    }

    const blocks: LifeBlock[] = this.tryPlanDay(targetDate, weather, home, pool) ?? slotDefs.map((slot, idx) => {
      const tr = slot.poi.poi_id === prev.poi_id
        ? { mode: { id: 'stay', name: '就地停留' }, minutes: 0, cost: 0 }
        : this.pickTransport(prev, slot.poi, weather.is_rain);
      prev = slot.poi;
      return {
        block_id: `blk-${targetDate}-${idx + 1}`,
        start_at: `${targetDate}T${slot.start}:00`,
        end_at: `${targetDate}T${slot.end === '24:00' ? '23:59' : slot.end}:00`,
        poi_id: slot.poi.poi_id,
        poi_name: slot.poi.name,
        is_indoor: slot.poi.is_indoor,
        activity: slot.act(slot.poi),
        mood: slot.mood,
        status: 'planned',
        is_highlight: slot.hl,
        transport_mode: tr.mode.id,
        travel_minutes: tr.minutes,
        travel_cost: tr.cost,
        activity_cost: 0,
      };
    });

    const plan: DailyPlan = {
      date: targetDate,
      summary: `${weather.city} ${weather.condition} ${weather.temp_min_c}~${weather.temp_max_c}°C`,
      weather_note: `${weather.condition} ${weather.temp_c}°C${weather.is_rain ? '（雨天已优先室内）' : ''}`,
      reject_round: feedback ? (prevPlan?.reject_round ?? 0) + 1 : 0,
      locked: false,
      blocks,
    };
    this.state.plansByDate[targetDate] = plan;
    if (targetDate === this.todayStr()) this.settleTodayBlocks();
    this.state.updates.unshift(`已为 ${targetDate} 生成 ${blocks.length} 段城市生活剧本。`);
    this.state.updates = this.state.updates.slice(0, 12);
    this.save();

    let renderedImages = 0;
    const shouldRender = opts.withImages !== undefined
      ? opts.withImages
      : (cfg.enableComfy && this.state.prepareImagesWithPlan);
    if (shouldRender) {
      renderedImages = await this.renderPlanPhotos(targetDate, { force: opts.withImages === true, maxBlocks: 2 });
    }
    return { ...plan, rendered_images: renderedImages };
  }

  async rejectPlan(feedback: string, targetDate = this.tomorrowStr()): Promise<{ ok: boolean; message: string; plan: DailyPlan | null }> {
    const clean = feedback.trim();
    if (!clean) return { ok: false, message: '请先写一句想怎么微调。', plan: this.state.plansByDate[targetDate] ?? null };
    const existing = this.state.plansByDate[targetDate];
    if (existing && existing.reject_round >= 2) {
      existing.locked = true;
      this.save();
      return { ok: false, message: '明日剧本已达到微调上限（2轮），已锁定。', plan: existing };
    }
    const updated = await this.generatePlan(targetDate, { feedback: clean, withImages: false });
    return { ok: true, message: `已按你的想法调整好 ${targetDate} 的行程（第 ${updated.reject_round}/2 轮）。`, plan: updated };
  }

  adjustTodayFromChat(poiName: string, newActivity: string): { ok: boolean; message: string } {
    const today = this.todayStr();
    const plan = this.state.plansByDate[today];
    if (!plan) return { ok: false, message: '今日剧本尚未生成，请先准备今天的生活安排。' };
    const needle = poiName.trim();
    const matchedPoi = this.state.cityMap.pois.find((p) => p.name.includes(needle) || needle.includes(p.name));
    const target = [...plan.blocks].find((b) => b.status === 'planned') ?? [...plan.blocks].find((b) => b.status === 'active');
    if (!target) return { ok: false, message: '今天后面的日程已经全部结束或不可改期啦。' };
    if (matchedPoi) {
      target.poi_id = matchedPoi.poi_id;
      target.poi_name = matchedPoi.name;
      target.is_indoor = matchedPoi.is_indoor;
    } else if (needle) {
      target.poi_name = needle;
    }
    target.activity = newActivity.trim() || `去${target.poi_name}逛一逛`;
    target.status = 'modified';
    this.invalidateBlockImage(target);
    this.state.updates.unshift(`按约定把「${target.poi_name}」调成了：${target.activity}`);
    this.state.updates = this.state.updates.slice(0, 12);
    this.save();
    return { ok: true, message: `好呀，已经把 ${target.start_at.slice(11, 16)} 之后的安排改到【${target.poi_name}】：${target.activity}` };
  }

  upsertPoi(raw: Partial<CityPoi>, setHome = false): CityPoi {
    const poiId = String(raw.poi_id || '').trim() || `poi-${Date.now().toString(36)}`;
    const prev = this.state.cityMap.pois.find((p) => p.poi_id === poiId);
    const cat = VALID_CATEGORIES.has(raw.category as PoiCategory) ? (raw.category as PoiCategory) : (prev?.category ?? 'other');
    const normX = Math.max(0, Math.min(1000, Number(raw.norm_x ?? prev?.norm_x ?? 500)));
    const normY = Math.max(0, Math.min(1000, Number(raw.norm_y ?? prev?.norm_y ?? 500)));
    const priceMin = Math.max(0, Number(raw.price_min ?? prev?.price_min ?? 0));
    const priceMax = Math.max(priceMin, Number(raw.price_max ?? prev?.price_max ?? priceMin));
    const item: CityPoi = {
      poi_id: poiId,
      name: String(raw.name || prev?.name || '新地点').trim().slice(0, 80) || '新地点',
      category: cat,
      norm_x: Math.round(normX),
      norm_y: Math.round(normY),
      is_indoor: raw.is_indoor !== undefined ? Boolean(raw.is_indoor) : (prev?.is_indoor ?? !['park', 'food_street', 'bus_stop'].includes(cat)),
      services: Array.isArray(raw.services) ? raw.services.map((s) => String(s).trim()).filter(Boolean).slice(0, 10) : (prev?.services ?? []),
      price_min: priceMin,
      price_max: priceMax,
      gift_candidates: Array.isArray(raw.gift_candidates) ? raw.gift_candidates.map((s) => String(s).trim()).filter(Boolean).slice(0, 10) : (prev?.gift_candidates ?? []),
    };
    const idx = this.state.cityMap.pois.findIndex((p) => p.poi_id === poiId);
    if (idx >= 0) this.state.cityMap.pois[idx] = item;
    else this.state.cityMap.pois.push(item);
    if (setHome || item.category === 'home') {
      this.state.cityMap.home_poi_id = item.poi_id;
    }
    this.save();
    return item;
  }

  deletePoi(poiId: string): boolean {
    if (poiId === this.state.cityMap.home_poi_id) throw new Error('不能删除当前默认小窝');
    const before = this.state.cityMap.pois.length;
    this.state.cityMap.pois = this.state.cityMap.pois.filter((p) => p.poi_id !== poiId);
    if (this.state.cityMap.pois.length === before) return false;
    this.save();
    return true;
  }

  async autoImportMap(addressOrCity: string, radiusKm = 4, amapWebKey = ''): Promise<CityMapData> {
    const query = addressOrCity.trim();
    if (!query) throw new Error('请输入城市或中心地标名称');
    const rKm = Math.max(0.5, Math.min(25, Number(radiusKm) || 4));
    let centerLat = this.state.cityMap.center_lat;
    let centerLon = this.state.cityMap.center_lon;
    let cityLabel = query;
    const rawPois: Array<{ name: string; category: PoiCategory; lat: number; lon: number }> = [];

    if (amapWebKey.trim()) {
      const geoResp = await fetch(
        `https://restapi.amap.com/v3/geocode/geo?address=${encodeURIComponent(query)}&key=${encodeURIComponent(amapWebKey.trim())}`,
        { signal: AbortSignal.timeout(8000) },
      );
      const geoData = (await geoResp.json()) as { status?: string; geocodes?: Array<{ location?: string; city?: string }> };
      const loc = geoData.geocodes?.[0]?.location;
      if (geoData.status !== '1' || !loc) throw new Error('高德地理编码未找到该地址');
      const [lonS, latS] = loc.split(',');
      centerLon = Number(lonS);
      centerLat = Number(latS);
      cityLabel = geoData.geocodes?.[0]?.city || query;
      const types: Array<[string, PoiCategory]> = [
        ['150500', 'metro'], ['150700', 'bus_stop'], ['110100', 'park'], ['060100', 'mall'], ['050000', 'food_street'], ['141200', 'campus'],
      ];
      for (const [tcode, cat] of types) {
        const aroundResp = await fetch(
          `https://restapi.amap.com/v3/place/around?location=${centerLon},${centerLat}&radius=${Math.round(rKm * 1000)}&types=${tcode}&offset=5&key=${encodeURIComponent(amapWebKey.trim())}`,
          { signal: AbortSignal.timeout(8000) },
        );
        const aroundData = (await aroundResp.json()) as { pois?: Array<{ name?: string; location?: string }> };
        for (const p of aroundData.pois ?? []) {
          const [plon, plat] = (p.location ?? '').split(',').map(Number);
          if (p.name && Number.isFinite(plat) && Number.isFinite(plon)) rawPois.push({ name: p.name, category: cat, lat: plat, lon: plon });
        }
      }
    } else {
      const nomResp = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`,
        { headers: { 'User-Agent': 'cortico-world-city-life/1.0' }, signal: AbortSignal.timeout(8000) },
      );
      const nom = (await nomResp.json()) as Array<{ lat?: string; lon?: string; display_name?: string }>;
      if (!nom.length) throw new Error('OpenStreetMap 未搜索到该位置，请换个地名试试');
      centerLat = Number(nom[0].lat);
      centerLon = Number(nom[0].lon);
      cityLabel = String(nom[0].display_name || query).split(',')[0].trim() || query;
      const radiusM = Math.round(rKm * 1000);
      const overpassQuery = `[out:json][timeout:12];(node["station"="subway"](around:${radiusM},${centerLat},${centerLon});node["highway"="bus_stop"](around:${radiusM},${centerLat},${centerLon});way["leisure"="park"](around:${radiusM},${centerLat},${centerLon});node["shop"="mall"](around:${radiusM},${centerLat},${centerLon});node["amenity"~"cafe|restaurant|library"](around:${radiusM},${centerLat},${centerLon}););out center 24;`;
      const ovResp = await fetch('https://overpass-api.de/api/interpreter', {
        method: 'POST',
        body: `data=${encodeURIComponent(overpassQuery)}`,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'cortico-world-city-life/1.0' },
        signal: AbortSignal.timeout(12000),
      });
      if (ovResp.ok) {
        const ovData = (await ovResp.json()) as {
          elements?: Array<{ lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }>;
        };
        for (const el of ovData.elements ?? []) {
          const tags = el.tags ?? {};
          const name = tags.name || tags['name:zh'];
          const lat = el.lat ?? el.center?.lat;
          const lon = el.lon ?? el.center?.lon;
          if (!name || lat === undefined || lon === undefined) continue;
          const cat: PoiCategory = tags.station === 'subway' ? 'metro'
            : tags.highway === 'bus_stop' ? 'bus_stop'
            : tags.leisure === 'park' ? 'park'
            : tags.shop === 'mall' ? 'mall'
            : tags.amenity === 'library' ? 'campus'
            : tags.amenity === 'restaurant' ? 'food_street'
            : 'other';
          rawPois.push({ name, category: cat, lat, lon });
        }
      }
    }

    const latSpan = Math.max(0.015, (rKm * 2) / 111);
    const lonSpan = Math.max(0.015, (rKm * 2) / (111 * Math.cos((centerLat * Math.PI) / 180)));
    const projected: CityPoi[] = [
      {
        poi_id: 'home-imported',
        name: `${cityLabel}小窝`,
        category: 'home',
        norm_x: 500,
        norm_y: 500,
        is_indoor: true,
        services: ['休息', '日常据点'],
        price_min: 0,
        price_max: 0,
        gift_candidates: ['城市明信片'],
      },
    ];
    const seen = new Set<string>([projected[0].name]);
    for (const [idx, item] of rawPois.entries()) {
      if (seen.has(item.name) || projected.length >= 22) continue;
      seen.add(item.name);
      const nx = Math.round(500 + ((item.lon - centerLon) / lonSpan) * 840);
      const ny = Math.round(500 - ((item.lat - centerLat) / latSpan) * 840);
      projected.push({
        poi_id: `imp-${idx + 1}`,
        name: item.name,
        category: item.category,
        norm_x: Math.max(55, Math.min(945, nx)),
        norm_y: Math.max(55, Math.min(945, ny)),
        is_indoor: !['park', 'bus_stop', 'food_street'].includes(item.category),
        services: item.category === 'food_street' ? ['美食', '小吃'] : item.category === 'mall' ? ['逛街', '饮品'] : ['日常打卡'],
        price_min: item.category === 'park' ? 0 : 15,
        price_max: item.category === 'park' ? 15 : 65,
        gift_candidates: item.category === 'mall' || item.category === 'other' ? ['纪念小礼', '城市明信片'] : [],
      });
    }
    this.state.cityMap = {
      city_name: cityLabel,
      center_lat: centerLat,
      center_lon: centerLon,
      home_poi_id: 'home-imported',
      pois: projected,
    };
    this.save();
    return this.state.cityMap;
  }

  saveOwnerSchedule(schedule: OwnerSchedule): OwnerSchedule {
    const cleanSlot = (slot: OwnerSlot): OwnerSlot => {
      if (!/^\d{2}:\d{2}$/.test(slot.start) || !/^\d{2}:\d{2}$/.test(slot.end)) {
        throw new Error('时间格式请使用 HH:MM');
      }
      if (slot.start >= slot.end && slot.end !== '24:00') throw new Error('结束时间必须晚于开始时间');
      const status = slot.status === 'work' || slot.status === 'rest' ? slot.status : 'free';
      return { start: slot.start, end: slot.end, status, poi_id: String(slot.poi_id || '') };
    };
    this.state.ownerSchedule = {
      weekday: (schedule.weekday ?? []).map(cleanSlot),
      weekend: (schedule.weekend ?? []).map(cleanSlot),
      today: (schedule.today ?? []).map(cleanSlot),
    };
    this.save();
    return this.state.ownerSchedule;
  }

  updateEconomy(patch: { daily_allowance?: number; amount?: number }): PersistedState['wallet'] {
    if (patch.daily_allowance !== undefined) {
      const val = Number(patch.daily_allowance);
      if (!Number.isFinite(val) || val < 0) throw new Error('每日零花钱不能小于 0');
      this.state.wallet.daily_allowance = Number(val.toFixed(2));
    }
    if (patch.amount !== undefined) {
      const val = Number(patch.amount);
      if (!Number.isFinite(val) || val <= 0) throw new Error('本次发放金额必须大于 0');
      this.state.wallet.balance = Number((this.state.wallet.balance + val).toFixed(2));
      this.state.wallet.transactions.unshift({ at: this.todayStr(), note: '老板发放零花钱', amount: Number(val.toFixed(2)) });
      this.state.wallet.transactions = this.state.wallet.transactions.slice(0, 40);
    }
    this.save();
    return this.state.wallet;
  }

  deliverGift(giftId: string): GiftItem {
    const gift = this.state.wallet.gifts.find((g) => g.gift_id === giftId);
    if (!gift) throw new Error('找不到这件礼物');
    gift.delivered = true;
    this.state.updates.unshift(`已把准备好的礼物「${gift.name}」送出。`);
    this.state.updates = this.state.updates.slice(0, 12);
    this.save();
    return gift;
  }

  buyGift(poiId: string, giftName: string, price = 25): GiftItem {
    const cost = Math.max(0, Number(price) || 0);
    if (cost > this.state.wallet.balance) throw new Error('零花钱余额不足，先发点零花钱再来买吧');
    this.state.wallet.balance = Number((this.state.wallet.balance - cost).toFixed(2));
    const item: GiftItem = {
      gift_id: `gift-${Date.now().toString(36)}`,
      name: giftName.trim() || '城市小礼物',
      delivered: false,
      price: cost,
      bought_poi_id: poiId,
    };
    this.state.wallet.gifts.unshift(item);
    this.state.wallet.transactions.unshift({ at: this.todayStr(), note: `买礼物：${item.name}`, amount: -cost });
    this.state.wallet.transactions = this.state.wallet.transactions.slice(0, 40);
    this.save();
    return item;
  }

  saveTransports(transports: TransportMode[]): TransportMode[] {
    const cleaned = transports.map((m) => {
      const speed = Number(m.speed_kmh);
      const maxKm = Number(m.max_walk_km);
      const cost = Number(m.cost);
      if (!m.name?.trim() || !Number.isFinite(speed) || speed <= 0) throw new Error('交通方式名称与速度须为正数');
      return {
        id: String(m.id || `mode-${Date.now().toString(36)}`),
        name: m.name.trim().slice(0, 24),
        enabled: Boolean(m.enabled),
        speed_kmh: speed,
        max_walk_km: Number.isFinite(maxKm) && maxKm > 0 ? maxKm : 5,
        cost: Number.isFinite(cost) && cost >= 0 ? cost : 0,
        rain_available: Boolean(m.rain_available),
      };
    });
    if (!cleaned.length) throw new Error('至少保留一种交通方式');
    this.state.transports = cleaned;
    this.save();
    return this.state.transports;
  }

  recordMemory(category: 'location' | 'relation' | 'mood', summary: string, poiId = ''): MemoryItem {
    const item: MemoryItem = {
      id: `mem-${Date.now().toString(36)}`,
      category,
      summary: summary.trim().slice(0, 140),
      poi_id: poiId,
      date: this.todayStr(),
    };
    this.state.memories.unshift(item);
    this.state.memories = this.state.memories.slice(0, 40);
    this.save();
    return item;
  }

  setPrepareImagesWithPlan(enabled: boolean): boolean {
    this.state.prepareImagesWithPlan = Boolean(enabled);
    this.save();
    return this.state.prepareImagesWithPlan;
  }

  private invalidateBlockImage(blk: LifeBlock): void {
    if (!blk.image_file) return;
    try {
      const target = this.resolveMediaPath(blk.image_file);
      if (target && existsSync(target)) rmSync(target, { force: true });
    } catch {
      // ignore invalid path
    }
    blk.image_file = undefined;
  }

  resolveMediaPath(fileName: string): string | null {
    const base = basename(fileName);
    if (!fileName || base !== fileName) return null;
    if (!['.png', '.jpg', '.jpeg', '.webp'].includes(extname(base).toLowerCase())) return null;
    const root = resolve(this.mediaDir);
    const full = resolve(root, base);
    return full.startsWith(root) ? full : null;
  }

  getMediaBytes(fileName: string): { bytes: Uint8Array; mime: string } | null {
    const path = this.resolveMediaPath(fileName);
    if (!path || !existsSync(path)) return null;
    const ext = extname(path).toLowerCase();
    const mime = ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ext === '.webp' ? 'image/webp' : 'image/png';
    return { bytes: new Uint8Array(readFileSync(path)), mime };
  }

  private async pickCheckpoint(comfyUrl: string, preferred: string): Promise<string> {
    if (preferred.trim()) return preferred.trim();
    const resp = await fetch(`${comfyUrl}/object_info/CheckpointLoaderSimple`, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) throw new Error('无法读取 ComfyUI 模型列表');
    const data = (await resp.json()) as {
      CheckpointLoaderSimple?: { input?: { required?: { ckpt_name?: [string[]] } } };
    };
    const choices = data.CheckpointLoaderSimple?.input?.required?.ckpt_name?.[0] ?? [];
    if (!choices.length) throw new Error('ComfyUI 目录下未找到大模型文件（checkpoint）');
    return choices[0];
  }

  async ensureBlockPhoto(
    date: string,
    blockId: string,
    opts: { force?: boolean } = {},
  ): Promise<{ ok: boolean; file: string; message: string }> {
    const plan = this.state.plansByDate[date];
    const blk = plan?.blocks.find((b) => b.block_id === blockId);
    if (!plan || !blk) return { ok: false, file: '', message: '找不到对应日程块。' };
    if (blk.image_file && this.resolveMediaPath(blk.image_file) && existsSync(this.resolveMediaPath(blk.image_file)!)) {
      return { ok: true, file: blk.image_file, message: '命中已缓存的场景图。' };
    }
    const cfg = this.getCfg();
    if (!opts.force) {
      if (!cfg.enableComfy) return { ok: false, file: '', message: '未开启 ComfyUI 场景配图调用开关。' };
      const nowHhmm = hhmmInTz(new Date(), this.timezone);
      const inWin = inTimeWindow(nowHhmm, cfg.imageWindowStart, cfg.imageWindowEnd);
      if (!inWin && !cfg.autoFillImages) {
        return { ok: false, file: '', message: '当前不在设定的生图时间段内，且“白天缺图立刻补画”已关闭。' };
      }
    }

    const comfyBase = (cfg.comfyUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
    const ckpt = await this.pickCheckpoint(comfyBase, cfg.checkpointName);
    const seed = Math.floor(Math.random() * 2_000_000_000);
    const prompt = `1girl, solo, anime illustration, cute chibi aesthetic, ${blk.is_indoor ? 'cozy indoor scenery' : 'sunny outdoor city street'}, ${blk.poi_name}, best quality, masterpiece, soft lighting`;
    const workflow = {
      '1': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: ckpt } },
      '2': { class_type: 'CLIPTextEncode', inputs: { text: prompt, clip: ['1', 1] } },
      '3': { class_type: 'CLIPTextEncode', inputs: { text: 'lowres, bad anatomy, watermark, blurry, text', clip: ['1', 1] } },
      '4': { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1024, batch_size: 1 } },
      '5': {
        class_type: 'KSampler',
        inputs: {
          seed, steps: 20, cfg: 6.5, sampler_name: 'euler', scheduler: 'normal',
          denoise: 1, model: ['1', 0], positive: ['2', 0], negative: ['3', 0], latent_image: ['4', 0],
        },
      },
      '6': { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
      '7': { class_type: 'SaveImage', inputs: { filename_prefix: `citylife_${date}_${blk.block_id}`, images: ['6', 0] } },
    };

    const submit = await fetch(`${comfyBase}/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: workflow }),
      signal: AbortSignal.timeout(10000),
    });
    if (!submit.ok) throw new Error(`提交 ComfyUI 任务失败 (${submit.status})`);
    const { prompt_id: promptId } = (await submit.json()) as { prompt_id?: string };
    if (!promptId) throw new Error('ComfyUI 未返回任务 ID');

    const deadline = Date.now() + 180_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 1200));
      const histResp = await fetch(`${comfyBase}/history/${encodeURIComponent(promptId)}`, { signal: AbortSignal.timeout(5000) });
      if (!histResp.ok) continue;
      const hist = (await histResp.json()) as Record<string, { outputs?: Record<string, { images?: Array<{ filename: string; subfolder?: string; type?: string }> }> }>;
      const entry = hist[promptId];
      if (!entry) continue;
      for (const nodeOut of Object.values(entry.outputs ?? {})) {
        const img = nodeOut.images?.[0];
        if (!img?.filename) continue;
        const viewUrl = `${comfyBase}/view?filename=${encodeURIComponent(img.filename)}&subfolder=${encodeURIComponent(img.subfolder ?? '')}&type=${encodeURIComponent(img.type ?? 'output')}`;
        const viewResp = await fetch(viewUrl, { signal: AbortSignal.timeout(15000) });
        if (!viewResp.ok) throw new Error('下载 ComfyUI 生成图片失败');
        const bytes = Buffer.from(await viewResp.arrayBuffer());
        const fileName = `${date}_${blk.block_id}.png`;
        writeFileSync(join(this.mediaDir, fileName), bytes);
        blk.image_file = fileName;
        this.save();
        return { ok: true, file: fileName, message: '场景配图已生成并缓存。' };
      }
    }
    throw new Error('等待 ComfyUI 出图超时');
  }

  async renderPlanPhotos(date: string, opts: { force?: boolean; maxBlocks?: number } = {}): Promise<number> {
    const plan = this.state.plansByDate[date];
    if (!plan) return 0;
    const candidates = [...plan.blocks]
      .filter((b) => b.status !== 'cancelled' && b.status !== 'completed')
      .sort((a, b) => (a.is_highlight === b.is_highlight ? 0 : a.is_highlight ? -1 : 1));
    let count = 0;
    const limit = opts.maxBlocks ?? 2;
    for (const blk of candidates) {
      if (count >= limit) break;
      try {
        const res = await this.ensureBlockPhoto(date, blk.block_id, { force: opts.force });
        if (res.ok) count += 1;
      } catch {
        break;
      }
    }
    return count;
  }

  getStateSnapshot(): Record<string, unknown> {
    this.syncAllowance();
    this.settleTodayBlocks();
    const cfg = this.getCfg();
    const today = this.todayStr();
    const tomorrow = this.tomorrowStr();
    const plan = this.state.plansByDate[today] ?? null;
    const tomorrowPlan = this.state.plansByDate[tomorrow] ?? null;
    const activeBlock = plan?.blocks.find((b) => b.status === 'active') ?? plan?.blocks[0] ?? null;
    const nextBlock = plan?.blocks.find((b) => b.status === 'planned') ?? null;
    const homePoi = this.state.cityMap.pois.find((p) => p.poi_id === this.state.cityMap.home_poi_id) ?? this.state.cityMap.pois[0];
    return {
      date: today,
      tomorrow_date: tomorrow,
      city_map: this.state.cityMap,
      weather: this.getWeatherSync(today),
      plan,
      tomorrow_plan: tomorrowPlan,
      active_block: activeBlock,
      next_block: nextBlock,
      home_poi: homePoi,
      owner_schedule: this.state.ownerSchedule,
      wallet: this.state.wallet,
      transports: this.state.transports,
      memories: this.state.memories,
      updates: this.state.updates,
      settings: {
        cityName: cfg.cityName,
        characterName: cfg.characterName,
        petAvatar: cfg.petAvatar,
        rainToIndoor: cfg.rainToIndoor,
        enableComfy: cfg.enableComfy,
        autoFillImages: cfg.autoFillImages,
        imageWindowStart: cfg.imageWindowStart,
        imageWindowEnd: cfg.imageWindowEnd,
        comfyUrl: cfg.comfyUrl,
        checkpointName: cfg.checkpointName,
        engineUrl: cfg.engineUrl,
        prepareImagesWithPlan: this.state.prepareImagesWithPlan,
      },
    };
  }
}
