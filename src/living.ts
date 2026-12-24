import * as goals from './goals.ts';
import { createHash } from "node:crypto";

export type LifeState = Record<string, any>;

export type LifeCtx = {
  now: Date;
  day: string;
  hour: number;
  minute: number;
  id: string;
  name: string;
  city: string;
  hubRoot: string;
  room: string;
  balance: number; debt?:number;
  busy: boolean;
  home: boolean;
  rain: boolean;
  tempSwing: number;
  mood: string;
  care: boolean;
  enabled: boolean;
  healthEnabled: boolean;
  socialEnabled: boolean;
  pay: (amount: number, note: string) => boolean;
  emit: (text: string, joy: number, purchase?: string) => void;
  commit: () => void;
};

type Joy = -1 | 0 | 1;

type Food = {
  name: string;
  price: number;
  gain: number;
  tags: readonly string[];
};

type Asset = {
  name: string;
  last_use: string | null;
};

type Wish = {
  name: string;
  price: number;
};

type Health = Record<string, unknown> & {
  sick: boolean;
  label: string;
  recovery: number;
  last_day: string;
  care_day: string;
  positive_day: string;
};

type LifeEvent = {
  key: string;
  day: string;
  time: string;
  text: string;
  cost: number;
  kind: string;
};

type Meal = {
  name: string;
  cost: number;
  gain: number;
  text: string;
};

const FOODS: readonly Food[] = [
  {
    name: "鸡蛋面",
    price: 10,
    gain: 40,
    tags: ["warm", "quick", "comfort"],
  },
  {
    name: "小米粥",
    price: 8,
    gain: 30,
    tags: ["warm", "quick", "comfort"],
  },
  {
    name: "番茄汤饭",
    price: 14,
    gain: 45,
    tags: ["warm", "comfort"],
  },
  { name: "麻辣拌", price: 16, gain: 45, tags: ["exciting"] },
  {
    name: "烤鸡饭",
    price: 18,
    gain: 50,
    tags: ["quick", "exciting"],
  },
  {
    name: "红豆包",
    price: 8,
    gain: 25,
    tags: ["quick", "sweet", "comfort"],
  },
  {
    name: "水果酸奶",
    price: 12,
    gain: 25,
    tags: ["quick", "sweet"],
  },
  { name: "蔬菜饺子", price: 14, gain: 40, tags: ["warm"] },
];

export const GOODS: readonly Wish[] = [
  { name: "折叠滑板车", price: 160 },
  { name: "小电驴", price: 960 },
  { name: "机械键盘", price: 120 },
  { name: "手作工具箱", price: 85 },
  { name: "水彩画具", price: 68 },
  { name: "便携相机", price: 350 },
  { name: "阅读灯", price: 48 },
  { name: "黑胶唱机", price: 260 },
  { name: "自行车", price: 280 },
  { name: "游戏机", price: 480 },
  { name: "舒适椅", price: 220 },
  { name: "书架", price: 180 },
];

const FOOD_NAMES = new Set(FOODS.map((food) => food.name));

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

function isRecord(value: unknown): value is Record<string, any> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function number(value: unknown, fallback = 0): number {
  if (
    typeof value !== "number" &&
    (typeof value !== "string" || value.trim() === "")
  ) {
    return fallback;
  }
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function count(value: unknown): number {
  return Math.floor(clamp(number(value), 0, Number.MAX_SAFE_INTEGER));
}

function day(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return "";
  }
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(timestamp)) return "";
  return new Date(timestamp).toISOString().slice(0, 10) === value ? value : "";
}

function tick(value: unknown): number | null {
  if (typeof value !== "string" || value === "") return null;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : null;
}

function validTime(c: LifeCtx): boolean {
  return (
    c.now instanceof Date &&
    Number.isFinite(c.now.getTime()) &&
    day(c.day) !== "" &&
    Number.isInteger(c.hour) &&
    c.hour >= 0 &&
    c.hour <= 23 &&
    Number.isInteger(c.minute) &&
    c.minute >= 0 &&
    c.minute <= 59
  );
}

function stale(s: LifeState, c: LifeCtx): boolean {
  const previousDay = day(s.day);
  const previousTick = tick(s.last_tick);
  return (
    (previousDay !== "" && c.day < previousDay) ||
    (previousTick !== null && c.now.getTime() < previousTick)
  );
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item: unknown): item is string => typeof item === "string")
    : [];
}

function favorites(value: unknown): string[] {
  return [...new Set(strings(value).filter((name) => FOOD_NAMES.has(name)))].slice(
    0,
    3,
  );
}

export function assets(value: unknown): Asset[] {
  if (!Array.isArray(value)) return [];
  const result: Asset[] = [];
  const owned = new Set<string>();
  for (const item of value) {
    if (!isRecord(item) || typeof item.name !== "string") continue;
    const name = item.name.trim();
    if (!name || owned.has(name)) continue;
    owned.add(name);
    result.push({ name, last_use: day(item.last_use) || null });
  }
  return result;
}

function wish(value: unknown, owned: readonly Asset[]): Wish | null {
  if (!isRecord(value) || typeof value.name !== "string") return null;
  if (owned.some((asset) => asset.name === value.name)) return null;
  const entry = GOODS.find((item) => item.name === value.name);
  return entry ? { ...entry } : null;
}

function health(value: unknown): Health {
  const source = isRecord(value) ? value : {};
  const sick = source.sick === true;
  const label = typeof source.label === "string" ? source.label.trim() : "";
  return {
    ...source,
    sick,
    label: sick ? label || "轻微不适" : "",
    recovery: sick ? Math.floor(clamp(number(source.recovery), 0, 100)) : 100,
    last_day: day(source.last_day),
    care_day: day(source.care_day),
    positive_day: day(source.positive_day),
  };
}

function clearHealth(h: Health): void {
  h.sick = false;
  h.label = "";
  h.recovery = 100;
}

function events(value: unknown): LifeEvent[] {
  if (!Array.isArray(value)) return [];
  const result: LifeEvent[] = [];
  const keys = new Set<string>();
  for (const item of value) {
    if (
      !isRecord(item) ||
      !day(item.day) ||
      typeof item.key !== "string" ||
      typeof item.text !== "string" ||
      typeof item.kind !== "string" ||
      typeof item.time !== "string" ||
      !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.time) ||
      keys.has(item.key)
    ) {
      continue;
    }
    keys.add(item.key);
    result.push({
      key: item.key,
      day: item.day,
      time: item.time,
      text: item.text,
      cost: Math.max(0, number(item.cost)),
      kind: item.kind,
    });
  }
  return result;
}

/** SHA-256 派生稳定随机源，不依赖进程哈希或全局随机状态。 */
function rng(c: LifeCtx, topic: string): () => number {
  const material = JSON.stringify(["city_life:v2.1.0", c.id, c.day, topic]);
  const digest = createHash("sha256").update(material, "utf8").digest();
  let seed = digest.readUInt32BE(0);
  return () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let value = seed;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function choose<T>(items: readonly T[], random: () => number): T {
  return items[Math.floor(random() * items.length)]!;
}

function balance(c: LifeCtx): number {
  return Math.max(0, number(c.balance));
}

function seen(s: LifeState, key: string): boolean {
  return Array.isArray(s.seen) && s.seen.includes(key);
}

function mark(s: LifeState, key: string): void {
  if (!Array.isArray(s.seen)) s.seen = [];
  if (!s.seen.includes(key)) s.seen.push(key);
}

function record(
  s: LifeState,
  c: LifeCtx,
  key: string,
  text: string,
  kind: string,
  cost = 0,
  joy: Joy = 0,
): void {
  const eventKey = `${c.day}:${key}`;
  if (!Array.isArray(s.life_events)) s.life_events = [];
  if (
    s.life_events.some(
      (item: unknown) => isRecord(item) && item.key === eventKey,
    )
  ) {
    return;
  }
  s.life_events.push({
    key: eventKey,
    day: c.day,
    time: `${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`,
    text,
    cost,
    kind,
  } satisfies LifeEvent);
  c.emit(text, joy, kind === 'purchase' ? s.purchaseName : undefined);
}

/**
 * 初始化并按真实经过的小时衰减饱腹；重复调用不会重复衰减。
 * 只清理本日公共去重字段，不接触 s.social，也不操作钱包或文件。
 */
export function rollDay(s: LifeState, c: LifeCtx): void {
  if (!validTime(c) || stale(s, c)) return;

  const previousDay = day(s.day);
  const previousTick = tick(s.last_tick);
  const now = c.now.getTime();
  const elapsed = previousTick === null ? 0 : (now - previousTick) / HOUR_MS;
  const fullness = clamp(number(s.fullness, 45), 0, 100);

  if (previousDay !== c.day) {
    const yesterday = new Date(
      Date.parse(`${c.day}T00:00:00.000Z`) - DAY_MS,
    )
      .toISOString()
      .slice(0, 10);
    s.yesterday_meals =
      previousDay === yesterday ? count(s.meals_today) : null;
    s.day = c.day;
    s.seen = [];
    s.meals_today = 0;
    s.snacks_today = 0;
  } else {
    // partners 可能已经标记共餐，必须保留原有餐时标记。
    s.seen = [...new Set(strings(s.seen))];
    s.meals_today = count(s.meals_today);
    s.snacks_today = count(s.snacks_today);
  }

  s.fullness = clamp(fullness - elapsed * 4, 0, 100);
  s.last_tick = c.now.toISOString();
  s.assets = assets(s.assets);
  s.wish = wish(s.wish, s.assets) ?? {};
  s.favorites = favorites(s.favorites);
  s.recent_foods = strings(s.recent_foods)
    .filter((name) => FOOD_NAMES.has(name))
    .slice(-3);
  s.health = health(s.health);

  if (c.healthEnabled !== true) {
    clearHealth(s.health);
    if (!s.health.last_day || c.day > s.health.last_day) {
      s.health.last_day = c.day;
    }
  }

  const cutoff = new Date(
    Date.parse(`${c.day}T00:00:00.000Z`) - 6 * DAY_MS,
  )
    .toISOString()
    .slice(0, 10);
  s.life_events = events(s.life_events).filter(
    (event) => event.day >= cutoff && event.day <= c.day,
  );
}

function risk(s: LifeState, c: LifeCtx): {
  probability: number;
  noMeals: boolean;
} {
  let probability = 0.005;
  if (number(c.tempSwing) >= 10) probability += 0.005;

  const meals = s.yesterday_meals;
  const known =
    typeof meals === "number" && Number.isInteger(meals) && meals >= 0;
  const noMeals = known && meals === 0;
  if (noMeals) probability += 0.01;
  else if (known && meals === 1) probability += 0.005;

  return { probability: Math.min(0.02, probability), noMeals };
}

function recover(
  s: LifeState,
  c: LifeCtx,
  h: Health,
  gain: number,
): void {
  h.recovery = Math.min(100, h.recovery + gain);
  if (h.recovery < 100) return;
  clearHealth(h);
  record(
    s,
    c,
    "health:recovered",
    "今天身体已经恢复了，可以轻松安排生活啦。",
    "health",
    0,
    1,
  );
}

/** 真实关怀只推进病中关怀，不消费每日自然恢复及开心加速机会。 */
function advanceCare(s: LifeState, c: LifeCtx): void {
  if (
    c.enabled !== true ||
    c.healthEnabled !== true ||
    c.home !== true ||
    c.busy !== false ||
    s.day !== c.day
  ) {
    return;
  }

  const h = health(s.health);
  if (
    !h.sick ||
    (h.last_day && h.last_day > c.day) ||
    (h.care_day && h.care_day >= c.day)
  ) {
    return;
  }

  h.care_day = c.day;
  s.health = h;
  recover(s, c, h, 10);
}

function advanceHealth(s: LifeState, c: LifeCtx): void {
  if (c.healthEnabled !== true) return;

  const h = s.health as Health;
  if (h.last_day && c.day < h.last_day) return;

  const newDay = h.last_day !== c.day;
  if (newDay) h.last_day = c.day;

  if (!h.sick) {
    if (!newDay) return;
    const { probability, noMeals } = risk(s, c);
    if (rng(c, "health")() >= probability) return;

    h.sick = true;
    h.label = noMeals ? "肠胃不适" : "轻微感冒";
    h.recovery = 0;
    record(
      s,
      c,
      "health:sick",
      `今天有些${h.label}，想放慢节奏，好好休息。`,
      "health",
      0,
      -1,
    );
    return;
  }

  let gain = newDay ? 25 : 0;
  if (
    c.mood === "positive" &&
    (!h.positive_day || h.positive_day < c.day)
  ) {
    gain += 5;
    h.positive_day = c.day;
  }
  recover(s, c, h, gain);
}

function freeMeal(): Meal {
  return {
    name: "家中存粮",
    cost: 0,
    gain: 30,
    text: "用零元存粮简单垫肚子。",
  };
}

function selectFood(s: LifeState, c: LifeCtx, slot: string): Meal {
  const sick = c.healthEnabled === true && s.health.sick === true;
  const warm = sick || c.care === true || number(c.tempSwing) >= 8;
  let candidates = [...FOODS];

  if (warm) {
    candidates = candidates.filter((food) => food.tags.includes("warm"));
  }
  if (c.busy) {
    candidates = candidates.filter((food) => food.tags.includes("quick"));
  }
  if (slot.startsWith("snack")) {
    const snacks = candidates.filter((food) => food.gain <= 30);
    if (snacks.length) candidates = snacks;
  }

  let mode: "home" | "delivery" | "shop";
  if (c.home) {
    mode = choose(["home", "delivery"] as const, rng(c, `${slot}:mode`));
  } else {
    mode = c.busy || c.rain ? "delivery" : "shop";
  }

  const extra = { home: -2, delivery: 5, shop: 0 }[mode];
  const budget = balance(c);
  candidates = candidates.filter((food) => food.price + extra < budget);
  if (!candidates.length) return freeMeal();

  const score = (food: Food): number => {
    let value = s.favorites.includes(food.name) ? 1 : 0;
    value -=
      3 *
      s.recent_foods.filter((name: string) => name === food.name).length;
    if (c.mood === "positive") {
      if (food.tags.some((tag) => tag === "exciting" || tag === "sweet")) {
        value += 3;
      }
    } else if (c.mood === "negative") {
      if (food.tags.includes("comfort")) value += 3;
    } else if (c.mood === "tired") {
      if (food.tags.includes("warm")) value += 2;
      if (food.tags.includes("quick")) value += 2;
    }
    return value;
  };

  const best = Math.max(...candidates.map(score));
  const food = choose(
    candidates.filter((item) => score(item) === best),
    rng(c, `${slot}:food`),
  );
  const location = {
    home: "在家做简餐",
    delivery: "点外卖（含配送加价）",
    shop: "到店或小吃街",
  }[mode];

  return {
    name: food.name,
    cost: food.price + extra,
    gain: food.gain,
    text: `${location}吃了${food.name}。`,
  };
}

function mealJoy(s: LifeState, c: LifeCtx, name: string): Joy {
  if (name === "家中存粮" || seen(s, "meal_joy")) return 0;

  const favorite = s.favorites.includes(name);
  const tags = FOODS.find((food) => food.name === name)?.tags ?? [];
  const preferences: Record<string, readonly string[]> = {
    positive: ["exciting", "sweet"],
    negative: ["comfort"],
    tired: ["warm", "quick"],
  };
  const preferred =
    favorite ||
    tags.some((tag) => (preferences[c.mood] ?? []).includes(tag));
  const comforted =
    (c.mood === "negative" || c.mood === "tired") && favorite;

  if (comforted || (s.fullness <= 25 && preferred)) {
    mark(s, "meal_joy");
    return 1;
  }
  return 0;
}

function mealSlot(s: LifeState, c: LifeCtx): string | null {
  if (c.hour >= 6 && c.hour < 11) return "breakfast";
  if (c.hour >= 11 && c.hour < 15) return "lunch";
  if (c.hour >= 17 && c.hour < 21) return "dinner";
  if (s.fullness <= 25) {
    if (c.hour >= 15 && c.hour < 17) return "snack_afternoon";
    if (c.hour >= 21 && c.hour < 24) return "snack_night";
  }
  return null;
}

function eat(s: LifeState, c: LifeCtx): void {
  const slot = mealSlot(s, c);
  if (!slot || seen(s, slot)) return;

  if (s.fullness >= 70) {
    mark(s, slot);
    record(s, c, slot, "还很饱，这餐先不吃。", "skip");
    return;
  }

  let meal = selectFood(s, c, slot);
  if (meal.cost > 0 && !c.pay(meal.cost, `日常饮食：${meal.name}`)) {
    meal = freeMeal();
  }

  mark(s, slot);
  const joy = mealJoy(s, c, meal.name);
  s.fullness = Math.min(100, s.fullness + meal.gain);
  if (slot.startsWith("snack")) s.snacks_today += 1;
  else s.meals_today += 1;

  if (meal.name !== "家中存粮") {
    s.recent_foods = [...s.recent_foods, meal.name].slice(-3);
    if (!s.favorites.includes(meal.name) && s.favorites.length < 3) {
      s.favorites.push(meal.name);
    }
  }

  record(s, c, slot, meal.text, "meal", meal.cost, joy);
}

function advanceWish(s: LifeState, c: LifeCtx): void {
  goals.arrange(s,c,GOODS);
  const intent=s.goalIntent;
  if(!intent||intent.day!==c.day||seen(s,'purchase'))return;
  const price=s.funds[intent.key]?.price;
  const msg=goals.purchase(s,c,GOODS,intent.key,intent.name);
  if(!msg)return;
  delete s.goalIntent;
  mark(s,'purchase');
  s.purchaseName=intent.name;
  record(s,c,'purchase',msg,'purchase',price,1);
  delete s.purchaseName;
}

function useAsset(s: LifeState, c: LifeCtx): void {
  if (c.hour < 6 || c.busy || seen(s, "use")) return;

  const sick = c.healthEnabled === true && s.health.sick === true;
  const eligible = (s.assets as Asset[]).filter((asset) => {
    if (asset.last_use && asset.last_use >= c.day) return false;
    if (["自行车", "折叠滑板车", "小电驴"].includes(asset.name)) return !c.home && !c.rain && !sick;
    return c.home;
  });
  if (!eligible.length) return;

  // 当天第一次具备使用条件时只抽一次，不因重复 tick 变成必用。
  mark(s, "use");
  const random = rng(c, "use");
  if (random() >= 0.55) return;

  const asset = choose(eligible, random);
  asset.last_use = c.day;
  record(
    s,
    c,
    "use",
    `闲下来用了一会儿${asset.name}。`,
    "use",
    0,
    1,
  );
}

/**
 * 调用顺序为 rollDay -> advancePartners -> advanceLife。
 * 所有支出仅经 pay 扣款；本模块不自行 commit，也不执行任何文件 I/O。
 */
export function advanceLife(s: LifeState, c: LifeCtx): void {
  if (!validTime(c) || stale(s, c)) return;

  if (c.care === true) {
    advanceCare(s, c);
    return;
  }

  // 支持独立调用；同一时刻重复初始化不会覆盖共餐标记。
  rollDay(s, c);
  if (c.enabled !== true || s.day !== c.day) return;

  goals.dress(s,c);
  advanceHealth(s, c);
  eat(s, c);
  advanceWish(s, c);
  useAsset(s, c);
}

/** 只读投影：不初始化状态、不推进时间、不操作钱包或文件。 */
export function lifeView(s: LifeState, c: LifeCtx): any {
  const owned = assets(s.assets);
  const currentWish = wish(s.wish, owned);
  const h = health(s.health);
  const healthEnabled = c.healthEnabled === true;
  const sameDay = day(s.day) === c.day;
  const today = events(s.life_events)
    .filter((event) => event.day === c.day)
    .sort((left, right) => left.time.localeCompare(right.time))
    .map(({ day: eventDay, time, text, cost, kind }) => ({
      day: eventDay,
      time,
      text,
      cost,
      kind,
    }));

  return {
    fullness: clamp(number(s.fullness, 45), 0, 100),
    health_enabled: healthEnabled,
    health: {
      sick: healthEnabled && h.sick,
      label: healthEnabled ? h.label : "",
      recovery: healthEnabled ? h.recovery : 100,
    },
    meals_today: sameDay ? count(s.meals_today) : 0,
    wish: currentWish ?? {}, funds:goals.project(s,c,GOODS),wearing:s.wearing||'',wardrobe:s.wardrobe||[],lastGoal:s.lastGoal||'',
    assets: owned.map((asset) => ({ ...asset })),
    favorites: favorites(s.favorites),
    events: today,
    today_cost: today.reduce((total, event) => total + event.cost, 0),
    available_savings: Math.max(0, balance(c) - 150),
  };
}

/** 只读生成生活及次日健康提示，不预设角色已经康复。 */
export function lifeHint(s: LifeState, c: LifeCtx): string {
  const h = health(s.health);
  const currentWish = wish(s.wish, assets(s.assets));
  const parts: string[] = [];

  if (c.healthEnabled !== true) {
    parts.push("健康模拟未开启。");
  } else if (h.sick) {
    parts.push(
      `仍有${h.label}，恢复进度${h.recovery}%；` +
        "次日适当减少劳累，安排休息和规律饮食。" +
        "自然恢复通常需要3至5天；" +
        "在家且不忙时的真实私聊关怀每天可帮助恢复一次，" +
        "积极心情每天也可独立帮助恢复一次，不要预设已经康复。",
    );
  } else {
    parts.push("身体状态良好，次日可按正常节奏安排生活。");
  }

  parts.push(`当前饱腹度${Math.round(clamp(number(s.fullness, 45), 0, 100))}%。`);

  if(s.funds)parts.push('愿望进度 '+goals.project(s,c,GOODS).filter(g=>g.name).map(g=>g.name+' '+g.saved+'/'+g.price).join('、')+'。');
  if(s.wearing)parts.push('穿着'+s.wearing+'。');
  if (c.enabled !== true) parts.push("自主日常未开启。");
  return parts.join("");
}
