import { randomUUID } from 'node:crypto';

export const DEFAULT_DAILY_ALLOWANCE = 20;
const DAY = 86_400_000;
const HOUR = 3_600_000;
export const money = (amount: number) => Math.round(amount * 100) / 100;

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) throw new Error('请输入有限数字');
  return Math.min(max, Math.max(min, value));
}

function positive(amount: number): number {
  if (!Number.isFinite(amount) || money(amount) <= 0) throw new Error('金额须至少为一分');
  return money(amount);
}

export interface LoanState {
  debt: number;
  interestAt: string;
  dueAt: string;
}

export class BankLoan {
  readonly dailyRate = 0.0005;
  readonly creditLimit = 8000;
  readonly state: LoanState;

  constructor(state: LoanState = { debt: 0, interestAt: '', dueAt: '' }) {
    this.state = { ...state };
  }

  accrue(now: Date): LoanState {
    const { interestAt, dueAt } = this.state;
    let { debt } = this.state;
    if (!debt || !interestAt) return { debt, dueAt, interestAt: now.toISOString() };
    const start = Date.parse(interestAt);
    const days = Math.floor((+now - start) / DAY);
    if (days <= 0) return { ...this.state };
    for (let day = 0; day < days; day++) debt = money(debt * (1 + this.dailyRate));
    return { debt, dueAt, interestAt: new Date(start + days * DAY).toISOString() };
  }

  borrow(amount: number, now = new Date()) {
    const delta = positive(amount);
    const loan = this.accrue(now);
    loan.debt = money(loan.debt + delta);
    if (loan.debt > this.creditLimit) throw new Error('借款超出剩余信用额度');
    loan.dueAt ||= new Date(+now + 7 * DAY).toISOString();
    return { loan, delta };
  }

  repay(amount: number, now = new Date()) {
    const loan = this.accrue(now);
    const payment = Math.min(positive(amount), loan.debt);
    loan.debt = money(loan.debt - payment);
    if (!loan.debt) loan.dueAt = '';
    return { loan, delta: -payment };
  }

  summary(balance: number, now = new Date()) {
    const loan = this.accrue(now);
    const overdue = loan.debt > 0 && +now >= Date.parse(loan.dueAt);
    const hints = [];
    if (balance < 0) hints.push('钱包出现赤字');
    if (loan.debt) hints.push(overdue ? '贷款已逾期' : '贷款待还');
    return {
      ...loan, balance, overdue, hints, dailyRate: this.dailyRate,
      creditLimit: this.creditLimit, availableCredit: Math.max(0, money(this.creditLimit - loan.debt)),
    };
  }
}

export interface Job {
  name: string;
  hourlyRate: number;
  hours: number;
  weekly: boolean;
  activityHint: string;
  sceneHintEn: string;
}

function job(name: string, hourlyRate: number, sceneHintEn: string, activityHint: string, hours = 8): Job {
  return { name, hourlyRate, sceneHintEn, activityHint, hours, weekly: hours === 8 };
}

export const JOB_CATALOG: Record<string, Job> = {
  bookseller: job('独立书屋管理员', 20, 'independent bookshop with wooden shelves', '整理书架，给来客推荐新书'),
  barista: job('精品咖啡师', 22, 'specialty coffee bar with pour-over kettle', '调试萃取，给来客做手冲咖啡'),
  florist: job('花艺工作室助理', 23, 'floral studio with seasonal bouquets', '修剪花枝，包好预约的花束'),
  office: job('行政文员', 24, 'administrative office desk with receipts and folders', '整理单据，准备会议资料'),
  vet_nurse: job('宠物医院护理员', 26, 'veterinary exam room with a small dog', '给候诊宠物称重，准备诊室'),
  museum_guide: job('美术馆讲解员', 27, 'quiet art gallery with framed paintings', '带观众参观展厅'),
  baker: job('烘焙甜点师', 28, 'pastry kitchen with fruit tarts and cooling racks', '装饰甜点，补充展示柜'),
  chef_assist: job('私房菜帮厨', 29, 'small restaurant kitchen with ceramic plates', '洗切食材，准备摆盘'),
  media_editor: job('新媒体视频剪辑', 31, 'video editing desk with headphones and preview monitor', '剪辑素材，校对字幕'),
  designer: job('平面视觉设计师', 34, 'design studio with poster proofs and color swatches', '调整版式，检查打样'),
  programmer: job('软件开发工程师', 45, 'software office with code editor and test results', '实现功能，复查代码'),
  shop: job('便利店理货', 14, 'convenience store shelves', '整理货架', 3),
  delivery: job('同城闪送', 16, 'urban bicycle delivery stop', '送完同城包裹', 2),
  market: job('文创市集帮工', 18, 'craft market stall', '布置摊位', 4),
  photo_assist: job('约拍灯光助理', 21, 'portrait studio with light stands', '协助布光', 3),
  street_busker: job('咖啡店驻唱替班', 22, 'cafe stage with a microphone', '替班驻唱', 3),
  tutor: job('晚间答疑家教', 25, 'study desk with open notebooks', '辅导功课', 2),
};

export const DREAM_TRACKS: Record<string, { name: string; weeklyRate: number }> = {
  writer: { name: '连载专栏作家', weeklyRate: 380 },
  artisan: { name: '手作陶艺主理人', weeklyRate: 420 },
  singer: { name: '独立音乐人', weeklyRate: 450 },
  illustrator: { name: '自由插画师', weeklyRate: 460 },
  streamer: { name: '治愈系电台主播', weeklyRate: 480 },
  cafe_owner: { name: '咖啡甜品主理人', weeklyRate: 500 },
  idol: { name: '元气舞台偶像', weeklyRate: 520 },
  entrepreneur: { name: '创业企业家', weeklyRate: 700 },
};

export interface Interview {
  jobId: string;
  jobName: string;
  passed: boolean;
  probability: number;
  reason: string;
  at: string;
}

export interface CareerState {
  jobId: string;
  customJobs: Record<string, Job>;
  lastInterview: Interview | null;
  dreamTrack: string;
  customDreamName: string;
  customDreamWeeklyRate: number;
  dreamTier: number;
  effort: number;
  ambition: number;
  satisfaction: number;
  fatigue: number;
  workWeek: string;
  lastShiftDate: string;
  workedHours: number;
  pendingWeeklyWage: number;
  lastSettledWeek: string;
  lastSettlement: { week: string; wage: number; dreamPayout: number; repayment: number; hours: number; decision: string } | null;
}

export function defaultCareer(name = ''): CareerState {
  return {
    jobId: /澜|大肥鱼|程序员/.test(name) ? 'programmer' : /哈基米|剪辑/.test(name) ? 'media_editor'
      : /GPT|讲解/i.test(name) ? 'museum_guide' : /芒|书迷/.test(name) ? 'bookseller' : 'office', customJobs: {}, lastInterview: null, dreamTrack: 'writer',
    customDreamName: '', customDreamWeeklyRate: 0, dreamTier: 0, effort: 0,
    ambition: 0.5, satisfaction: 0.7, fatigue: 0, workWeek: '', lastShiftDate: '',
    workedHours: 0, pendingWeeklyWage: 0, lastSettledWeek: '', lastSettlement: null,
  };
}

export function resolveJob(career: CareerState, id: string): Job {
  if (Object.hasOwn(JOB_CATALOG, id)) return JOB_CATALOG[id];
  if (Object.hasOwn(career.customJobs, id)) return career.customJobs[id];
  throw new Error('未知岗位');
}

export function customJob(input: Partial<Job>, weekly: boolean): Job {
  const name = input.name?.trim().slice(0, 60);
  if (!name) throw new Error('自定义岗位名称不能为空');
  return {
    name, weekly, hourlyRate: money(clamp(Number(input.hourlyRate), weekly ? 18 : 10, weekly ? 55 : 35)),
    hours: weekly ? 8 : Math.floor(clamp(Number(input.hours ?? 3), 1, 6)),
    activityHint: input.activityHint?.trim().slice(0, 150) || name,
    sceneHintEn: englishScene(input.sceneHintEn, 'local workplace with tools and work surfaces'),
  };
}

function englishScene(value: string | undefined, fallback: string): string {
  return value && /^[\x20-\x7e]+$/.test(value.trim()) ? value.trim().slice(0, 240) : fallback;
}

export function interviewProbability(hourlyRate: number, experienceHours = 0, effort = 0): number {
  const base = Math.max(0.52, 0.85 - (hourlyRate - 20) * 0.022) - Math.max(0, hourlyRate - 35) * 0.0135;
  return clamp(base + clamp(experienceHours / 1000, 0, 0.06) + clamp(effort / 500, 0, 0.04), 0.18, 0.92);
}

function validateRoll(roll: number): void {
  if (!(roll >= 0 && roll < 1)) throw new Error('随机数须在 0 至 1 之间');
}

export function applyForJob(career: CareerState, jobId: string, roll = Math.random(), now = new Date(), input?: Partial<Job>) {
  validateRoll(roll);
  if (input && (!jobId || Object.hasOwn(JOB_CATALOG, jobId))) throw new Error('自定义岗位须使用独立标识');
  const job = input ? customJob(input, true) : resolveJob(career, jobId);
  if (!job.weekly) throw new Error('兼职岗位无需面试');
  const probability = interviewProbability(job.hourlyRate, career.workedHours, career.effort);
  const passed = roll < probability;
  const interview = {
    jobId, jobName: job.name, passed, probability, at: now.toISOString(),
    reason: passed ? '面试通过，收到了排班表。' : '面试官表示岗位还需要更熟练的人。',
  };
  const state = { ...career, lastInterview: interview };
  if (passed) {
    state.jobId = jobId;
    if (input) state.customJobs = { ...state.customJobs, [jobId]: job };
  }
  return { career: state, passed, interview };
}

export function dreamInfo(career: CareerState) {
  return career.dreamTrack === 'custom'
    ? { name: career.customDreamName, weeklyRate: career.customDreamWeeklyRate }
    : DREAM_TRACKS[career.dreamTrack];
}

export function selectDream(career: CareerState, trackId: string, name?: string, weeklyRate?: number): CareerState {
  if (trackId === 'custom') {
    const customDreamName = name?.trim().slice(0, 60) || career.customDreamName;
    if (!customDreamName) throw new Error('自定义梦想名称不能为空');
    const rate = money(clamp(weeklyRate ?? (career.customDreamWeeklyRate || 380), 250, 900));
    if (career.dreamTrack === trackId && career.customDreamName === customDreamName && career.customDreamWeeklyRate === rate) return career;
    return { ...career, dreamTrack: trackId, customDreamName, customDreamWeeklyRate: rate, dreamTier: 0, effort: 0 };
  }
  if (!Object.hasOwn(DREAM_TRACKS, trackId)) throw new Error('未知梦想赛道');
  return trackId === career.dreamTrack ? career : { ...career, dreamTrack: trackId, dreamTier: 0, effort: 0 };
}

export function practiceDream(career: CareerState, hours = 2): CareerState {
  if (!Number.isFinite(hours) || hours <= 0) throw new Error('练习时数须大于零');
  return { ...career, effort: career.effort + hours };
}

export function breakthroughProbability(career: CareerState, stake = 0): number {
  if (!Number.isFinite(stake) || stake < 0) throw new Error('梦想投入须为非负金额');
  const base = [0.55, 0.28, 0.12, 0.05][career.dreamTier];
  if (base === undefined) return 0;
  const payBonus = Math.min(0.01, Math.max(0, (dreamInfo(career).weeklyRate - 380) / 52000));
  return base + payBonus + Math.min(career.effort / 2500, 0.02) + Math.min(stake / 25000, 0.02);
}

export function attemptDream(career: CareerState, stake: number, roll = Math.random()) {
  validateRoll(roll);
  const amount = positive(stake);
  const probability = breakthroughProbability(career, amount);
  if (!probability) throw new Error('梦想已达到最高等级');
  const success = roll < probability;
  return { career: { ...career, effort: 0, dreamTier: career.dreamTier + Number(success) }, delta: -amount, success };
}

export function weekStart(date: string): string {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() - (day.getUTCDay() + 6) % 7);
  return day.toISOString().slice(0, 10);
}

export interface TravelRoute {
  cost: number;
  realHours: number;
  transitHours: number;
  roundTripFare: number;
}

export interface Destination {
  id: string;
  name: string;
  country: string;
  countryCode: string;
  lat: number;
  lon: number;
  isDomestic: boolean;
  routes: Partial<Record<'train' | 'flight', TravelRoute>>;
  weather: string;
  weatherTagsEn: string;
  weatherIsLive: boolean;
  sceneHintEn: string;
  attraction: string;
  souvenir: string;
  distanceKm?: number;
}

function route(cost: number, realHours: number): TravelRoute {
  return { cost, realHours, transitHours: money(realHours / 3), roundTripFare: money(cost * 2) };
}

function destination(id: string, name: string, country: string, countryCode: string, lat: number, lon: number,
  routes: Destination['routes'], weather: string, weatherTagsEn: string, attraction: string, souvenir: string, sceneHintEn: string): Destination {
  return { id, name, country, countryCode, lat, lon, routes, weather, weatherTagsEn, attraction, souvenir, sceneHintEn,
    isDomestic: countryCode === 'cn', weatherIsLive: false };
}

export const TRAVEL_DESTINATIONS: Record<string, Destination> = {
  jingdezhen: destination('jingdezhen', '景德镇', '中国', 'cn', 29.2687, 117.1784, { train: route(120, 2) },
    '春夏多雨', 'soft overcast light', '陶溪川', '手绘瓷杯', 'historic porcelain town with ceramic workshops and old lanes'),
  hangzhou: destination('hangzhou', '杭州', '中国', 'cn', 30.2741, 120.1551, { train: route(260, 6) },
    '春季多雨', 'misty lakeside light', '西湖', '龙井茶', 'lakeside gardens with willow-lined paths and distant hills'),
  chengdu: destination('chengdu', '成都', '中国', 'cn', 30.5728, 104.0668, { train: route(480, 12), flight: route(950, 3) },
    '多云湿润', 'cloudy sky', '宽窄巷子', '川味调料', 'historic Sichuan lane district with teahouses and courtyards'),
  harbin: destination('harbin', '哈尔滨', '中国', 'cn', 45.8038, 126.535, { train: route(560, 18), flight: route(1400, 4.5) },
    '冬季多雪', 'cool northern light', '中央大街', '俄式套娃', 'northern city avenue with historic European-style facades'),
  urumqi: destination('urumqi', '乌鲁木齐', '中国', 'cn', 43.8256, 87.6168, { train: route(680, 21), flight: route(1850, 6) },
    '晴朗干燥', 'clear dry sky', '新疆国际大巴扎', '葡萄干', 'mountain-ringed city with a bustling bazaar'),
  bangkok: destination('bangkok', '曼谷', '泰国', 'th', 13.7563, 100.5018, { flight: route(1600, 4.5) },
    '热带气候', 'humid tropical light', '大皇宫', '泰式手工香皂', 'ornate riverside temples and tropical greenery'),
  tokyo: destination('tokyo', '东京', '日本', 'jp', 35.6762, 139.6503, { flight: route(2400, 4) },
    '夏季湿热', 'soft daylight', '浅草寺', '和果子', 'historic temple gates amid a dense modern skyline'),
  paris: destination('paris', '巴黎', '法国', 'fr', 48.8566, 2.3522, { flight: route(4600, 13) },
    '温和，常有阵雨', 'soft temperate daylight', '卢浮宫', '博物馆明信片', 'historic riverside boulevards and stone landmarks'),
  new_york: destination('new_york', '纽约', '美国', 'us', 40.7128, -74.006, { flight: route(6200, 24) },
    '四季分明', 'natural city daylight', '中央公园', '城市纪念徽章', 'urban park paths framed by a dramatic high-rise skyline'),
};

export function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const chord = Math.sin((lat2 - lat1) * rad / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin((lon2 - lon1) * rad / 2) ** 2;
  return 2 * 6371.0088 * Math.asin(Math.sqrt(Math.min(1, chord)));
}

async function fetchJson(url: string, request: typeof fetch): Promise<unknown> {
  const response = await request(url, { headers: { 'User-Agent': 'Coopanion-CityLife/2.0' }, signal: AbortSignal.timeout(5000) });
  if (!response.ok) throw new Error('目的地服务暂不可用');
  return response.json();
}

async function liveWeather(place: Destination, request: typeof fetch): Promise<Destination> {
  const params = new URLSearchParams({
    latitude: String(place.lat), longitude: String(place.lon), timezone: 'auto',
    current: 'weather_code', daily: 'temperature_2m_min,temperature_2m_max', forecast_days: '1',
  });
  try {
    const result = await fetchJson('https://api.open-meteo.com/v1/forecast?' + params, request) as {
      current?: { weather_code?: number };
      daily?: { temperature_2m_min?: number[]; temperature_2m_max?: number[] };
    };
    const code = result.current?.weather_code;
    const low = result.daily?.temperature_2m_min?.[0];
    const high = result.daily?.temperature_2m_max?.[0];
    if (code === undefined || !Number.isFinite(low) || !Number.isFinite(high)) return place;
    const [label, tags] = code >= 95 ? ['雷雨', 'thunderstorm and dark clouds']
      : (code >= 71 && code <= 77) || code === 85 || code === 86 ? ['下雪', 'falling snow']
      : code >= 51 ? ['下雨', 'rain and wet streets']
      : code >= 45 ? ['有雾', 'foggy atmosphere']
      : code >= 2 ? ['多云', 'cloudy sky'] : ['晴朗', 'clear sky'];
    return { ...place, weather: label + ' ' + low + '~' + high + '°C', weatherTagsEn: tags, weatherIsLive: true };
  } catch {
    return place;
  }
}

export async function resolveWorldDestination(query: string, originLat = 31.2304, originLon = 121.4737, request = fetch): Promise<Destination> {
  const clean = query.trim();
  if (!clean) throw new Error('目的地不能为空');
  const key = clean.toLowerCase().replace(/\s+/g, '_');
  let place = Object.values(TRAVEL_DESTINATIONS).find((entry) => entry.id === key || entry.name === clean);
  if (!place) {
    const params = new URLSearchParams({ q: clean, format: 'jsonv2', limit: '1', addressdetails: '1', 'accept-language': 'zh-CN,en' });
    const matches = await fetchJson('https://nominatim.openstreetmap.org/search?' + params, request).catch(() => {
      throw new Error('暂时无法查询目的地，可离线使用预设城市');
    }) as Array<{ lat: string; lon: string; name?: string; display_name?: string; address?: { country?: string; country_code?: string } }>;
    const match = matches?.[0];
    if (!match) throw new Error('未找到这个目的地，请试试城市全名');
    const lat = Number(match.lat);
    const lon = Number(match.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('目的地坐标无效');
    const name = (match.name || match.display_name || clean).split(',')[0].trim();
    const country = match.address?.country || '';
    const domestic = match.address?.country_code?.toLowerCase() === 'cn' || country === '中国' || country === 'China';
    const code = domestic ? 'cn' : match.address?.country_code?.toLowerCase() || '';
    const distance = Math.max(120, haversineKm(originLat, originLon, lat, lon));
    const routes: Destination['routes'] = {
      flight: route(Math.round(clamp((domestic ? 620 : 1350) + distance * (domestic ? 0.62 : 0.70), 650, 9500)),
        money(distance / 780 + 2.5)),
    };
    if (domestic) routes.train = route(Math.round(clamp(80 + distance * 0.45, 90, 1400)), money(Math.max(1.5, distance / 190 + 1)));
    place = destination('world:' + lat.toFixed(6) + ',' + lon.toFixed(6), name, country, code, lat, lon, routes,
      '暂无实时天气', 'natural daylight', '', '', 'scenic local landmarks and urban streets');
  }
  return liveWeather({ ...place, distanceKm: haversineKm(originLat, originLon, place.lat, place.lon) }, request);
}

export interface TravelTrip {
  id: string;
  destination: Destination;
  mode: 'train' | 'flight';
  companions: string[];
  departureAt: string;
  arrivalAt: string;
  returnAt: string;
  completedAt: string;
  visitDays: number;
  transitHours: number;
  farePerLeg: number;
  totalFare: number;
  sceneHintEn: string;
}

export function createOpenTrip(place: Destination, mode: TravelTrip['mode'], departure: Date,
  opts: { visitDays?: number; companions?: string[]; sceneHintEn?: string } = {}): TravelTrip {
  const days = opts.visitDays ?? 2;
  if (!Number.isInteger(days) || days < 1 || days > 3) throw new Error('目的地停留须为 1 至 3 天');
  if (mode !== 'train' && mode !== 'flight' || mode === 'train' && !place.isDomestic) throw new Error('目的地不支持该交通方式');
  const leg = place.routes[mode];
  if (!leg) throw new Error('目的地不支持该交通方式');
  const companions = [...new Set((opts.companions ?? []).map((name) => name.trim()).filter(Boolean))];
  const transit = Math.round(leg.transitHours * 60) * HOUR / 60;
  const arrival = +departure + transit;
  const returning = arrival + days * DAY;
  return {
    id: randomUUID(), destination: place, mode, companions, departureAt: departure.toISOString(),
    arrivalAt: new Date(arrival).toISOString(), returnAt: new Date(returning).toISOString(),
    completedAt: new Date(returning + transit).toISOString(), visitDays: days,
    transitHours: leg.transitHours, farePerLeg: leg.cost, totalFare: money(leg.roundTripFare * (1 + companions.length)),
    sceneHintEn: englishScene(opts.sceneHintEn, place.sceneHintEn),
  };
}

export function tripStatus(trip: TravelTrip, now = new Date()): string {
  const time = now.toISOString();
  if (time >= trip.completedAt) return 'completed';
  if (time >= trip.returnAt) return 'returning';
  if (time >= trip.arrivalAt) return 'visiting';
  return time < trip.departureAt ? 'scheduled' : 'traveling';
}
