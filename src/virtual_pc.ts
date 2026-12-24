/** Offline, fictional desktop games for one companion. */
import type { LifeCtx, LifeState } from './living.ts';

export const GAME_LIBRARY = {
  garden: { title: '云朵花房', genre: '经营', description: '搭配花材，完成小店订单', tags: ['花', '植物', '经营', '田园', '园艺', '自然', '种田'] },
  beacon: { title: '星港信标', genre: '解谜', description: '推理航线，点亮归港信标', tags: ['解谜', '推理', '星空', '宇宙', '天文', '逻辑', '策略'] },
  beat: { title: '雨巷节拍', genre: '节奏', description: '听着雨声，接住每一个节拍', tags: ['节奏', '音乐', '钢琴', '唱歌', '音游', '吉他'] },
} as const;

export type GameKey = keyof typeof GAME_LIBRARY;
export type Favorite = GameKey | 'auto';
export const GAME_KEYS = Object.keys(GAME_LIBRARY) as GameKey[];
const SESSION_MS = 6 * 60_000;
const MAX_GAMES_PER_DAY = 2;

type Computer = {
  rollback?: any;
  enabled: boolean;
  auto: boolean;
  share: boolean;
  favorite: Favorite;
  moodLink: boolean;
  day: string;
  starts: number;
  session: null | { game: GameKey; startedAt: number; checkpoint: number; progress: number; seed: string };
  saves: Partial<Record<GameKey, { rounds: number; wins: number; best: number }>>;
  history: Array<{ game: GameKey; won: boolean; score: number; at: string }>;
  lastSharedAt: number;
};

function isRecord(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function game(value: unknown): value is GameKey {
  return typeof value === 'string' && (GAME_KEYS as string[]).includes(value);
}

function computer(s: LifeState): Computer {
  const raw = isRecord(s.computer) ? s.computer : {};
  const saves: Computer['saves'] = {};
  if (isRecord(raw.saves)) {
    for (const key of GAME_KEYS) {
      const item = raw.saves[key];
      if (!isRecord(item)) continue;
      saves[key] = {
        rounds: clampInt(item.rounds, 0, 1_000_000),
        wins: clampInt(item.wins, 0, 1_000_000),
        best: clampInt(item.best, 0, 100),
      };
    }
  }
  const rawSession = isRecord(raw.session) ? raw.session : null;
  const session = rawSession && game(rawSession.game)
    && finite(rawSession.startedAt) && finite(rawSession.checkpoint)
    && finite(rawSession.progress) && rawSession.progress >= 0 && rawSession.progress <= SESSION_MS
    && typeof rawSession.seed === 'string' && rawSession.seed.length <= 160
    ? { game: rawSession.game, startedAt: rawSession.startedAt, checkpoint: rawSession.checkpoint,
      progress: rawSession.progress, seed: rawSession.seed }
    : null;
  const favorite: Favorite = game(raw.favorite) ? raw.favorite : 'auto';
  const history = Array.isArray(raw.history) ? raw.history.filter((row: unknown) =>
    isRecord(row) && game(row.game) && typeof row.won === 'boolean'
    && finite(row.score) && finite(Date.parse(String(row.at))),
  ).slice(0, 10).map((row: any) => ({ game: row.game, won: row.won,
    score: clampInt(row.score, 0, 100), at: String(row.at) })) : [];
  const value: Computer = {
    ...(validate(raw.rollback) ? {rollback:raw.rollback} : {}),
    enabled: raw.enabled !== false,
    auto: raw.auto === true,
    share: raw.share === true,
    favorite,
    moodLink: raw.moodLink === true,
    day: typeof raw.day === 'string' ? raw.day : '',
    starts: clampInt(raw.starts, 0, MAX_GAMES_PER_DAY),
    session,
    saves,
    history,
    lastSharedAt: finite(raw.lastSharedAt) ? raw.lastSharedAt : 0,
  };
  s.computer = value;
  return value;
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clampInt(value: unknown, min: number, max: number): number {
  const number = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : min;
  return Math.max(min, Math.min(max, number));
}

function hash(text: string): number {
  let value = 2166136261;
  for (let index = 0; index < text.length; index++) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

export function scoreGame(seed: string, rounds: number): { won: boolean; score: number } {
  const skill = clampInt(rounds, 0, 20);
  const score = Math.min(100, (hash(seed) % 86) + Math.round(skill * 0.75));
  return { won: score >= 50, score };
}

function pick(pc: Computer, seed: string): GameKey {
  if (pc.favorite !== 'auto') return pc.favorite;
  return GAME_KEYS[hash(seed) % GAME_KEYS.length];
}

function begin(pc: Computer, c: LifeCtx, selected?: string): void {
  if (!c.enabled || !pc.enabled) throw new Error('数字生活或虚拟电脑已关闭');
  if (!c.home || c.busy) throw new Error('只在家中空闲时段开玩');
  if (pc.session) throw new Error('游戏正在进行');
  if (pc.day !== c.day) {
    pc.day = c.day;
    pc.starts = 0;
  }
  if (pc.day === c.day && pc.starts >= MAX_GAMES_PER_DAY) throw new Error('今日开玩次数已达上限');
  const key = selected === undefined ? pc.favorite : selected;
  if (key !== 'auto' && !game(key)) throw new Error('游戏不存在');
  const seedBase = `${c.id}:${c.day}:${c.now.getTime()}:${pc.starts}`;
  const chosen = key === 'auto' ? pick(pc, seedBase) : key;
  const seed = `${seedBase}:${chosen}`;
  pc.day = c.day;
  pc.starts += 1;
  pc.session = { game: chosen, startedAt: c.now.getTime(), checkpoint: c.now.getTime(), progress: 0, seed };
}

export function action(s: LifeState, c: LifeCtx, method: string, value?: unknown): void {
  const pc = computer(s);
  switch (method) {
    case 'pc_import':
    case 'pc_undo': {
      const before = portable(pc);
      const undo = method === 'pc_undo';
      const target = undo ? pc.rollback : isRecord(value) && value.data;
      if (pc.enabled || pc.session || !isRecord(value) || !validate(value.before) ||
          !validate(target) || !equal(value.before,before) || equal(before,target)) {
        throw new Error('请先关闭电脑，检查存档和当前战绩是否已变化');
      }
      if (undo) delete pc.rollback;
      else pc.rollback = before;
      pc.favorite = target.favorite;
      pc.saves = structuredClone(target.saves);
      return;
    }
    case 'power':
      pc.enabled = value === true;
      if (!pc.enabled) pc.session = null;
      return;
    case 'auto':
      if (typeof value !== 'boolean') throw new Error('无效的自动开玩设置');
      if (!pc.enabled) throw new Error('虚拟电脑已关闭');
      pc.auto = value;
      return;
    case 'share':
      if (typeof value !== 'boolean') throw new Error('无效的邀约设置');
      if (!pc.enabled) throw new Error('虚拟电脑已关闭');
      pc.share = value;
      return;
    case 'favorite':
      if (value !== 'auto' && !game(value)) throw new Error('游戏不存在');
      if(pc.favorite!==value) delete pc.rollback;
      pc.favorite = value as Favorite;
      return;
    case 'mood':
      if (typeof value !== 'boolean') throw new Error('无效的情绪联动设置');
      pc.moodLink = value;
      return;
    case 'play':
      begin(pc, c, typeof value === 'string' ? value : undefined);
      return;
    case 'stop':
      pc.session = null;
      return;
    case 'reset':
      pc.session = null;
      pc.starts = 0;
      pc.day = c.day;
      delete pc.rollback;
      pc.saves = {};
      pc.history = [];
      pc.auto = false;
      return;
    default:
      throw new Error('未知电脑操作');
  }
}

export function advance(s: LifeState, c: LifeCtx, allowAuto = true): null | { game: GameKey; won: boolean; score: number; text: string } {
  const pc = computer(s);
  if (pc.day !== c.day) {
    pc.day = c.day;
    pc.starts = 0;
  }
  if (pc.session) {
    const session = pc.session;
    if (!pc.enabled || !c.enabled || !c.home || c.busy) {
      pc.session = null;
      return null;
    }
    const elapsed = c.now.getTime() - session.checkpoint;
    if (elapsed <= 0) return null;
    if (elapsed > 7 * 60_000) {
      pc.session = null;
      return null;
    }
    session.checkpoint = c.now.getTime();
    session.progress = Math.min(SESSION_MS, session.progress + Math.min(3 * 60_000, elapsed));
    if (session.progress < SESSION_MS) return null;
    const save = pc.saves[session.game] ?? { rounds: 0, wins: 0, best: 0 };
    const outcome = scoreGame(session.seed, save.rounds);
    delete pc.rollback;
    pc.saves[session.game] = { rounds: save.rounds + 1, wins: save.wins + Number(outcome.won),
      best: Math.max(save.best, outcome.score) };
    pc.history = [{ game: session.game, ...outcome, at: c.now.toISOString() }, ...pc.history].slice(0, 10);
    pc.session = null;
    return { game: session.game, ...outcome,
      text: `${GAME_LIBRARY[session.game].title}模拟局结束，${outcome.won ? '赢下' : '完成'}一局（${outcome.score} 分）。` };
  }
  if (allowAuto && pc.enabled && pc.auto && c.enabled && c.home && !c.busy && pc.starts < MAX_GAMES_PER_DAY
    && c.now.getTime() - pc.lastSharedAt >= SESSION_MS) {
    begin(pc, c);
  }
  return null;
}

export function view(s: LifeState): Record<string, unknown> {
  const pc = computer({ ...s });
  return {
    portable: portable(pc), canUndo: !!pc.rollback,
    enabled: pc.enabled,
    auto: pc.auto,
    share: pc.share,
    favorite: pc.favorite,
    moodLink: pc.moodLink,
    starts: pc.starts,
    dailyLimit: MAX_GAMES_PER_DAY,
    active: pc.session ? { game: pc.session.game, progress: pc.session.progress, duration: SESSION_MS } : null,
    saves: pc.saves,
    history: pc.history,
    games: GAME_KEYS.map((key) => ({ key, ...GAME_LIBRARY[key], save: pc.saves[key] ?? { rounds: 0, wins: 0, best: 0 } })),
  };
}

export function partnerGame(s: LifeState, day?: string): string {
  const pc = isRecord(s.computer) ? s.computer : {};
  if (pc.enabled !== false && pc.share === true && pc.favorite !== 'auto' && game(pc.favorite)
    && !pc.session
    && (!day || pc.day !== day || clampInt(pc.starts, 0, MAX_GAMES_PER_DAY) < MAX_GAMES_PER_DAY)) {
    return GAME_LIBRARY[pc.favorite].title;
  }
  if (!Array.isArray(s.assets)) return '';
  const asset = s.assets.find((item: unknown) => isRecord(item) && typeof item.name === 'string'
    && item.name.length <= 100 && /游戏|主机|棋|扑克牌|game|console/i.test(item.name));
  return asset?.name ?? '';
}

export function sharesVirtualGame(s: LifeState, day?: string): boolean {
  const pc = isRecord(s.computer) ? s.computer : {};
  return pc.enabled !== false && pc.share === true && game(pc.favorite) && !pc.session
    && (!day || pc.day !== day || clampInt(pc.starts, 0, MAX_GAMES_PER_DAY) < MAX_GAMES_PER_DAY);
}

export function isVirtualGameTitle(title: string): boolean {
  return GAME_KEYS.some((key) => GAME_LIBRARY[key].title === title);
}

export function recordSharedGame(
  s: LifeState, c: LifeCtx, title: string, invitationId: string,
): null | { game: GameKey; won: boolean; score: number; text: string } {
  const key = GAME_KEYS.find((candidate) => GAME_LIBRARY[candidate].title === title);
  if (!key || !sharesVirtualGame(s, c.day) || partnerGame(s, c.day) !== title) return null;
  const pc = computer(s);
  if (pc.day !== c.day) {
    pc.day = c.day;
    pc.starts = 0;
  }
  if (pc.starts >= MAX_GAMES_PER_DAY) return null;
  const save = pc.saves[key] ?? { rounds: 0, wins: 0, best: 0 };
  const outcome = scoreGame(`${invitationId}:${c.id}:${key}`, save.rounds);
  pc.starts += 1;
  pc.lastSharedAt = c.now.getTime();
  delete pc.rollback;
  pc.saves[key] = { rounds: save.rounds + 1, wins: save.wins + Number(outcome.won),
    best: Math.max(save.best, outcome.score) };
  pc.history = [{ game: key, ...outcome, at: c.now.toISOString() }, ...pc.history].slice(0, 10);
  return { game: key, ...outcome, text: `${GAME_LIBRARY[key].title}同城模拟局结束，${outcome.won ? '赢下' : '完成'}一局（${outcome.score} 分）。` };
}

function portable(pc: Computer) {
  return {schema:'city-pc/1', favorite:pc.favorite, saves:Object.fromEntries(
    GAME_KEYS.map(k=>[k,{...(pc.saves[k] ?? {rounds:0,wins:0,best:0})}]))};
}

function equal(a:any,b:any) {
  return a.favorite===b.favorite && GAME_KEYS.every(k=>['rounds','wins','best'].every(f=>a.saves[k][f]===b.saves[k][f]));
}
function validate(raw:any) {
  const games = ["garden", "beacon", "beat"];
  const exact = (value:any, keys:string[]) =>
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d && d.enumerable && Object.hasOwn(d, "value");
    });
  const integer = (value:any, max:number) =>
    Number.isInteger(value) && value >= 0 && value <= max;

  if (!exact(raw, ["schema", "favorite", "saves"])) return false;
  if (raw.schema !== "city-pc/1") return false;
  if (!["auto", ...games].includes(raw.favorite)) return false;
  if (!exact(raw.saves, games)) return false;

  return games.every(game => {
    const save = raw.saves[game];
    return exact(save, ["rounds", "wins", "best"]) &&
      integer(save.rounds, 1000000) &&
      integer(save.wins, save.rounds) &&
      integer(save.best, 100);
  });
}
