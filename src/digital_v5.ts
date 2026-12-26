/**
 * Coopanion City Life v5.0 Digital Life Suite:
 * - Explicit sleep_state (nighttime + daytime nap)
 * - Takeout & Self-Replenishing Market (P0 discoveries, P2 7-day drops, JSON packs)
 * - Steam-like Single-Player Store, Personal Library, Discounts & JSON game packs
 * - License-only Family Sharing & WeGame-style Online Lobby (explicit local NPC fill)
 * - Public no-login Paper Trading simulator with strict 20%/35%/daily-loss guardrails
 * - Virtual PC 2.0 Autonomy toggles (sleep-aware)
 */
import crypto from 'node:crypto';

export interface SleepState {
  is_sleeping: boolean;
  phase: 'night_sleep' | 'nap' | 'awake';
  label: string;
  detail: string;
  wake_at: string;
  bedtime: string;
}

export interface MarketWishItem {
  item_id: string;
  name: string;
  kind: 'outfit' | 'item' | 'food';
  ref_price: number;
  price_known: boolean;
  source_label: string;
  status: 'wishlist' | 'saving' | 'acquired';
  created_at: string;
}

export interface StoreGameEntry {
  game_id: string;
  title: string;
  genre: string;
  original_price: number;
  price_known: boolean;
  free_builtin: boolean;
  summary: string;
  tags: string[];
}

export interface OwnedGameRecord {
  game_id: string;
  title: string;
  genre: string;
  paid_price: number;
  purchased_at: string;
  playtime_min: number;
  sessions: number;
  wins: number;
  best_score: number;
  progress_pct: number;
  rating: number;
  review: string;
}

export interface StockQuote {
  symbol: string;
  name: string;
  sector: string;
  tradable: boolean;
  price: number;
  prev_close: number;
  change_pct: number;
  trade_date: string;
  fetched_at: string;
  expires_at: string;
  source_label: string;
  fresh: boolean;
}

export interface StockPosition {
  symbol: string;
  name: string;
  shares: number;
  cost_basis: number;
}

export interface StockOrder {
  order_id: string;
  side: 'buy' | 'sell';
  symbol: string;
  name: string;
  price: number;
  shares: number;
  amount: number;
  realized_pnl: number;
  trade_date: string;
  created_at: string;
}

export interface PcAutonomySettings {
  store_play_auto: boolean;
  store_browse_auto: boolean;
  store_buy_auto: boolean;
  lobby_auto: boolean;
  stocks_auto: boolean;
  online_stocks_enabled: boolean;
  daily_day: string;
  counts: Record<string, number>;
  last_summary: string;
}

export interface DigitalV5State {
  takeout_orders: Array<{ order_id: string; item_name: string; shop_name: string; total_cost: number; created_at: string }>;
  wishlist: MarketWishItem[];
  acquired_items: MarketWishItem[];
  fresh_drops: Array<{ item_id: string; name: string; kind: 'outfit' | 'item' | 'food'; ref_price: number; price_known: boolean; reason: string; source_label: string; expires_at: string }>;
  discoveries: Array<{ item_id: string; name: string; kind: 'outfit' | 'item' | 'food'; ref_price: number; price_known: boolean; reason: string; source_label: string; source_at: string }>;
  catalog_packs: Array<{ pack_id: string; name: string; version: string; source: string; imported_at: string; items: Array<{ item_id: string; name: string; kind: 'outfit' | 'item' | 'food'; ref_price: number; price_known: boolean }> }>;
  owned_games: Record<string, OwnedGameRecord>;
  game_wishlist: string[];
  game_packs: Array<{ pack_id: string; name: string; version: string; source: string; imported_at: string; games: StoreGameEntry[] }>;
  online_installed: string[];
  online_stats: Record<string, { matches: number; wins: number; streak: number; role_tag: string }>;
  online_history: Array<{ match_id: string; game_id: string; title: string; mode: string; teammates: Array<{ id: string; name: string; is_npc: boolean }>; won: boolean; mvp: boolean; score: number; summary: string; banter: string; played_at: string }>;
  accepted_invites?: Array<{ peer_name: string; game_id: string; expires_at: string }>;
  quote_rev?: number;
  quotes_batch_ok: boolean;
  quotes: Record<string, StockQuote>;
  positions: Record<string, StockPosition>;
  stock_orders: StockOrder[];
  processed_orders: Record<string, StockOrder>;
  daily_pnl_day: string;
  daily_realized_pnl: number;
  daily_position_ref?: Record<string, number>;
  loss_locked_day: string;
  autonomy: PcAutonomySettings;
}

export const WALLET_RESERVE = 30;
export const STOCK_MIN_SPENDABLE = 50;
export const STOCK_MIN_ORDER = 10;
export const STOCK_SINGLE_CAP = 0.2;
export const STOCK_TOTAL_CAP = 0.35;
export const STOCK_DAILY_LOSS_CAP = 0.08;
export const STOCK_MIN_LOSS_LIMIT = 20;

export function createDefaultDigitalV5(): DigitalV5State {
  return {
    takeout_orders: [],
    wishlist: [],
    acquired_items: [],
    fresh_drops: [],
    discoveries: [],
    catalog_packs: [],
    owned_games: {},
    game_wishlist: [],
    game_packs: [],
    online_installed: ['star_rift', 'mist_survival', 'neon_rhythm'],
    online_stats: {},
    online_history: [],
    accepted_invites: [],
    quote_rev: 0,
    quotes_batch_ok: false,
    quotes: {},
    positions: {},
    stock_orders: [],
    processed_orders: {},
    daily_pnl_day: '',
    daily_realized_pnl: 0,
    daily_position_ref: {},
    loss_locked_day: '',
    autonomy: {
      store_play_auto: true,
      store_browse_auto: true,
      store_buy_auto: false,
      lobby_auto: true,
      stocks_auto: false,
      online_stocks_enabled: false,
      daily_day: '',
      counts: {},
      last_summary: '',
    },
  };
}


export const TAKEOUT_MENU = [
  { item_id: 'latte', shop_name: '街角咖啡馆', name: '热拿铁', ref_price: 22, delivery_fee: 3 },
  { item_id: 'milk_tea', shop_name: '巷口茶饮店', name: '珍珠奶茶', ref_price: 18, delivery_fee: 3 },
  { item_id: 'beef_noodle', shop_name: '老街面馆', name: '红烧牛肉面', ref_price: 32, delivery_fee: 4 },
  { item_id: 'chicken_bento', shop_name: '暖灯便当屋', name: '照烧鸡腿饭', ref_price: 34, delivery_fee: 4 },
  { item_id: 'croissant', shop_name: '街边烘焙屋', name: '黄油可颂', ref_price: 14, delivery_fee: 3 },
  { item_id: 'sesame_tangyuan', shop_name: '晚风糖水铺', name: '芝麻汤圆', ref_price: 16, delivery_fee: 3 },
];

export const STORE_CATALOG: StoreGameEntry[] = [
  { game_id: 'garden', title: '云朵花房', genre: '经营', original_price: 0, price_known: true, free_builtin: true, summary: '搭配花材，完成小店订单的轻松模拟经营。', tags: ['经营', '治愈'] },
  { game_id: 'beacon', title: '星港信标', genre: '解谜', original_price: 0, price_known: true, free_builtin: true, summary: '推理航线，点亮归港信标的安静逻辑解谜。', tags: ['解谜', '星空'] },
  { game_id: 'beat', title: '雨巷节拍', genre: '节奏', original_price: 0, price_known: true, free_builtin: true, summary: '听着雨声接住每一个节拍的治愈音游。', tags: ['节奏', '音乐'] },
  { game_id: 'lantern_vale', title: '提灯谷物语', genre: '经营', original_price: 58, price_known: true, free_builtin: false, summary: '搬进山谷旧木屋，耕作酿茶并修缮百年灯塔。', tags: ['种田', '经营'] },
  { game_id: 'clockwork_bay', title: '发条港侦探录', genre: '解谜', original_price: 48, price_known: true, free_builtin: false, summary: '在蒸汽钟楼与雨夜码头间收集线索破案。', tags: ['解谜', '推理'] },
  { game_id: 'starlight_aria', title: '星轨咏叹调', genre: 'RPG', original_price: 128, price_known: true, free_builtin: false, summary: '搭乘环轨列车穿越七座浮空站台的音乐 RPG。', tags: ['RPG', '音乐'] },
  { game_id: 'pixel_bakery', title: '巷口像素烘焙屋', genre: '模拟', original_price: 36, price_known: true, free_builtin: false, summary: '揉面控温研发限定吐司与曲奇。', tags: ['模拟', '烘焙'] },
  { game_id: 'mist_chronicle', title: '雾都手账：白鸽信使', genre: '视觉小说', original_price: 42, price_known: true, free_builtin: false, summary: '扮演夜班信使替陌生人送出未寄出的回信。', tags: ['剧情', '阅读'] },
  { game_id: 'sky_atelier', title: '云端工坊：风筝与星图', genre: '策略', original_price: 68, price_known: true, free_builtin: false, summary: '设计滑翔翼与气象风筝完成高空测绘。', tags: ['策略', '天文'] },
  { game_id: 'cat_cafe_tycoon', title: '喵呜夜宵馆', genre: '经营', original_price: 28, price_known: true, free_builtin: false, summary: '深夜营业的猫咪食堂，用热汤治愈街坊。', tags: ['经营', '猫'] },
  { game_id: 'echo_blade', title: '回响之刃：霜月纪', genre: '动作', original_price: 148, price_known: true, free_builtin: false, summary: '清冷像素动作冒险，探索沉睡的霜月遗迹。', tags: ['动作', '冒险'] },
  { game_id: 'tiny_rail', title: '微缩铁道模拟器', genre: '模拟', original_price: 52, price_known: true, free_builtin: false, summary: '在书桌沙盘上铺设环海小火车与四季景观。', tags: ['模拟', '沙盒'] },
  { game_id: 'amber_island', title: '琥珀岛考古手记', genre: '冒险', original_price: 88, price_known: true, free_builtin: false, summary: '登岛测绘古遗址并整理专属博物馆图鉴。', tags: ['冒险', '收集'] },
];

export const ONLINE_CATALOG = [
  { game_id: 'star_rift', title: '星海峡谷', genre: 'MOBA 竞技', roles: ['打野带节奏', '中单法核', '辅助护航', '边路抗压'], summary: '5v5 轻竞技峡谷开黑，免费入库。' },
  { game_id: 'mist_survival', title: '雾港生存战', genre: '合作生存', roles: ['基地建筑师', '物资搜集手', '灶台大厨', '探路侦察'], summary: '四人在雨雾海岛分工建营地扛过涨潮夜。' },
  { game_id: 'neon_rhythm', title: '霓虹音律房', genre: '联机音游', roles: ['高难全连手', '节奏领唱', '合奏拍档', '气氛担当'], summary: '组队合奏打歌比拼连击率与默契分。' },
  { game_id: 'cloud_detective', title: '云端推理局', genre: '桌游推理', roles: ['逻辑主理人', '细节捕手', '演技担当', '直觉派'], summary: '短局推理桌游，找出飞艇里的捣蛋鬼。' },
  { game_id: 'sky_kart', title: '浮空竞速赛', genre: '派对赛车', roles: ['弯道漂移王', '道具捣蛋鬼', '冲刺手', '稳健领跑'], summary: '欢乐空中赛道竞速，三分钟一局。' },
  { game_id: 'star_tower', title: '星塔副本团', genre: '合作闯关', roles: ['前排盾卫', '远程输出', '奶妈支援', '机制指挥'], summary: '组队攻略十层星塔机关与 Boss，不氪金。' },
];

export const STOCK_WATCHLIST = [
  { symbol: 'sh000300', name: '沪深300指数', sector: '宽基指数', tradable: false },
  { symbol: 'sh510300', name: '沪深300ETF', sector: '宽基ETF', tradable: true },
  { symbol: 'sz159915', name: '创业板ETF', sector: '成长ETF', tradable: true },
  { symbol: 'sh518880', name: '黄金ETF', sector: '避险ETF', tradable: true },
  { symbol: 'sh513100', name: '纳指ETF', sector: '海外ETF', tradable: true },
  { symbol: 'sh600519', name: '贵州茅台', sector: '消费蓝筹', tradable: true },
  { symbol: 'sz002594', name: '比亚迪', sector: '新能源', tradable: true },
  { symbol: 'sz300750', name: '宁德时代', sector: '科技制造', tradable: true },
];

const NPC_POOL = [
  { id: 'npc_zhou', name: '街角路人·小舟（本地NPC）', is_npc: true },
  { id: 'npc_lin', name: '夜班店员·阿林（本地NPC）', is_npc: true },
  { id: 'npc_qing', name: '咖啡馆常客·清澄（本地NPC）', is_npc: true },
  { id: 'npc_tang', name: '网吧邻座·小棠（本地NPC）', is_npc: true },
];

export function floorCent(val: number): number {
  return Math.floor(Math.max(0, Number(val) || 0) * 100 + 1e-9) / 100;
}

export function hashId(prefix: string, raw: string): string {
  return `${prefix}_${crypto.createHash('sha256').update(raw).digest('hex').slice(0, 14)}`;
}

export function computeSleepState(
  now: Date,
  wakeHour: number,
  sleepHour: number,
  activeBlock?: { activity?: string; end_at?: string } | null,
  hhmm?: string,
): SleepState {
  const wh = Math.max(5, Math.min(12, Math.round(wakeHour || 7)));
  const sh = Math.max(19, Math.min(24, Math.round(sleepHour || 23)));
  const wakeAt = `${String(wh).padStart(2, '0')}:00`;
  const bedtime = sh >= 24 ? '23:59' : `${String(sh).padStart(2, '0')}:30`;
  const [h, m] = hhmm && /^\d{2}:\d{2}$/.test(hhmm)
    ? hhmm.split(':').map(Number)
    : [now.getHours(), now.getMinutes()];
  const night = h < wh || (sh < 24 && (h > sh || (h === sh && m >= 30)));
  if (activeBlock) {
    const act = String(activeBlock.activity ?? '');
    if (/(睡觉|入睡|熟睡|就寝|接着睡|还在睡|睡懒觉|午休|午睡|打盹|补觉)/.test(act)) {
      const isNap = /(午休|午睡|打盹|补觉)/.test(act);
      const napWake = isNap && typeof activeBlock.end_at === 'string' && activeBlock.end_at.length >= 16
        ? activeBlock.end_at.slice(11, 16)
        : wakeAt;
      return { is_sleeping: true, phase: isNap ? 'nap' : 'night_sleep', label: isNap ? '正在午休' : '正在睡觉', detail: act, wake_at: napWake, bedtime };
    }
    return { is_sleeping: false, phase: 'awake', label: '清醒中', detail: act, wake_at: wakeAt, bedtime };
  }
  if (night) {
    return { is_sleeping: true, phase: 'night_sleep', label: '正在睡觉', detail: `在卧室熟睡中，预计 ${wakeAt} 左右起床`, wake_at: wakeAt, bedtime };
  }
  return { is_sleeping: false, phase: 'awake', label: '清醒中', detail: '', wake_at: wakeAt, bedtime };
}

export function spendableBalance(walletBalance: number, state: DigitalV5State): { spendable: number; savingReserved: number; free: number } {
  const free = Math.max(0, Number((walletBalance - WALLET_RESERVE).toFixed(2)));
  const saving = state.wishlist.find((w) => w.status === 'saving');
  const target = saving && saving.ref_price > 0 ? saving.ref_price : 0;
  const savingReserved = target > 0 ? Number(Math.min(free, target).toFixed(2)) : 0;
  return { spendable: Number(Math.max(0, free - savingReserved).toFixed(2)), savingReserved, free };
}

export function saleInfoForGame(game: StoreGameEntry, dayIso: string): { final_price: number; on_sale: boolean; discount_pct: number; is_historic_low: boolean } {
  const orig = Number((game.original_price || 0).toFixed(2));
  if (game.free_builtin || !game.price_known || orig <= 0) {
    return { final_price: game.price_known ? orig : 0, on_sale: false, discount_pct: 0, is_historic_low: false };
  }
  const wk = dayIso.slice(0, 7) + '-W' + String(Math.ceil(Number(dayIso.slice(8, 10) || 1) / 7));
  const h = parseInt(crypto.createHash('sha256').update(`pc_sale:v1:${wk}:${game.game_id}`).digest('hex').slice(0, 8), 16);
  if (h % 10 >= 3) return { final_price: orig, on_sale: false, discount_pct: 0, is_historic_low: false };
  const pct = [20, 30, 40, 50][Math.floor(h / 10) % 4];
  const sale = Number(Math.max(0.01, Math.min(orig, (orig * (100 - pct)) / 100)).toFixed(2));
  return { final_price: sale, on_sale: sale < orig, discount_pct: sale < orig ? pct : 0, is_historic_low: pct >= 40 && sale < orig };
}

export function parseTencentQuotes(rawText: string, nowIso: string): Record<string, StockQuote> {
  const nowMs = Date.parse(nowIso) || Date.now();
  const out: Record<string, StockQuote> = {};
  const bySym = new Map(STOCK_WATCHLIST.map((w) => [w.symbol, w]));
  for (const line of String(rawText || '').split(/\r?\n/)) {
    const m = /^\s*v_([a-z]{2}\d{6})="([^"]+)"/.exec(line.trim());
    if (!m) continue;
    const meta = bySym.get(m[1]);
    if (!meta) continue;
    const parts = m[2].split('~');
    if (parts.length < 33) continue;
    const price = Number(Number(parts[3]).toFixed(4));
    const prev = Number(Number(parts[4]).toFixed(4));
    if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(prev) || prev <= 0) continue;
    const ts = String(parts[30] || '');
    if (!/^\d{14}$/.test(ts)) continue;
    const tradeDate = `${ts.slice(0, 4)}-${ts.slice(4, 6)}-${ts.slice(6, 8)}`;
    const quoteIso = `${tradeDate}T${ts.slice(8, 10)}:${ts.slice(10, 12)}:${ts.slice(12, 14)}+08:00`;
    const quoteMs = Date.parse(quoteIso);
    if (!Number.isFinite(quoteMs) || (nowMs - quoteMs) > 4 * 86400_000 || (quoteMs - nowMs) > 3600_000) continue;
    const expMs = Math.min(nowMs + 12 * 3600_000, quoteMs + 4 * 86400_000);
    if (expMs <= nowMs) continue;
    out[meta.symbol] = {
      symbol: meta.symbol, name: meta.name, sector: meta.sector, tradable: meta.tradable,
      price, prev_close: prev, change_pct: Number((((price - prev) / prev) * 100).toFixed(2)),
      trade_date: tradeDate, fetched_at: nowIso, expires_at: new Date(expMs).toISOString(),
      source_label: '腾讯财经公开行情（免登录）', fresh: true,
    };
  }
  return out;
}

export async function fetchPublicTencentQuotes(nowIso: string): Promise<Record<string, StockQuote>> {
  const joined = STOCK_WATCHLIST.map((w) => w.symbol).join(',');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    const resp = await fetch(`https://qt.gtimg.cn/q=${joined}`, {
      signal: ctrl.signal,
      redirect: 'error',
      headers: { 'User-Agent': 'CityLifePaperSim/1.0' },
    });
    if (!resp.ok) return {};
    const buf = await resp.arrayBuffer();
    const text = new TextDecoder('gbk', { fatal: false }).decode(buf);
    return parseTencentQuotes(text, nowIso);
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

export function pickLocalNpcs(seed: string, count = 2): Array<{ id: string; name: string; is_npc: boolean }> {
  const h = parseInt(crypto.createHash('sha256').update(seed).digest('hex').slice(0, 8), 16);
  const out: Array<{ id: string; name: string; is_npc: boolean }> = [];
  for (let i = 0; i < Math.min(count, NPC_POOL.length); i++) out.push(NPC_POOL[(h + i) % NPC_POOL.length]);
  return out;
}


export function quoteFresh(q: StockQuote | undefined, nowIso: string): boolean {
  if (!q || !Number.isFinite(q.price) || q.price <= 0) return false;
  const nowMs = Date.parse(nowIso) || Date.now();
  const expMs = Date.parse(q.expires_at);
  return Number.isFinite(expMs) && expMs > nowMs;
}

export function computeStockRisk(spendable: number, state: DigitalV5State, nowIso: string) {
  const today = nowIso.slice(0, 10);
  const sameDay = state.daily_pnl_day === today;
  const dailyRealized = sameDay ? state.daily_realized_pnl : 0;
  const refs = sameDay && state.daily_position_ref ? state.daily_position_ref : {};
  let totalCost = 0;
  let totalMkt = 0;
  let freshUnr = 0;
  let todayUnr = 0;
  let allPriced = true;
  const okBatch = state.autonomy.online_stocks_enabled && state.quotes_batch_ok;
  for (const pos of Object.values(state.positions)) {
    if (!pos || pos.shares <= 0 || pos.cost_basis <= 0) continue;
    totalCost = Number((totalCost + pos.cost_basis).toFixed(2));
    const q = okBatch ? state.quotes[pos.symbol] : undefined;
    const refPrice = refs[pos.symbol];
    if (q && quoteFresh(q, nowIso) && Number.isFinite(refPrice) && refPrice > 0) {
      const mv = Number((pos.shares * q.price).toFixed(2));
      totalMkt = Number((totalMkt + mv).toFixed(2));
      freshUnr = Number((freshUnr + mv - pos.cost_basis).toFixed(2));
      todayUnr = Number((todayUnr + pos.shares * (q.price - refPrice)).toFixed(2));
    } else {
      allPriced = false;
      totalMkt = Number((totalMkt + pos.cost_basis).toFixed(2));
    }
  }
  const pool = Number(Math.max(0, spendable + totalCost).toFixed(2));
  const maxTotal = floorCent(pool * STOCK_TOTAL_CAP);
  const remExposure = floorCent(Math.max(0, maxTotal - totalCost));
  const maxSingle = spendable >= STOCK_MIN_SPENDABLE
    ? floorCent(Math.min(floorCent(spendable * STOCK_SINGLE_CAP), remExposure))
    : 0;
  const lossLimit = Math.max(STOCK_MIN_LOSS_LIMIT, floorCent(pool * STOCK_DAILY_LOSS_CAP));
  const dailyPnl = allPriced ? Number((dailyRealized + todayUnr).toFixed(2)) : Number(dailyRealized.toFixed(2));
  const lossLocked = state.loss_locked_day === today || (allPriced && dailyPnl <= -lossLimit);
  return {
    total_cost_basis: totalCost, total_market_value: totalMkt, unrealized_pnl: freshUnr,
    daily_pnl: dailyPnl, daily_loss_limit: lossLimit, loss_locked: lossLocked,
    max_total_exposure: maxTotal, max_single_buy: (lossLocked || !allPriced) ? 0 : maxSingle,
    all_positions_priced: allPriced,
  };
}

export interface DigitalV5Host {
  state: DigitalV5State;
  walletBalance: () => number;
  changeWallet: (delta: number, note: string) => void;
  emitEmotion: (eventType: string, reason: string, deltas: Array<{ axis: string; dir: 'up' | 'down'; tier: 'low' | 'mid' | 'high' }>, note: string, lifeTag: string, soothing?: boolean) => void;
  isSleeping: () => boolean;
  playTable?: () => { message: string; result: unknown } | undefined;
  peerNames: () => string[];
  nowIso: string;
  fetcher?: (nowIso: string) => Promise<Record<string, StockQuote>>;
}

export async function runDigitalV5Action(host: DigitalV5Host, action: string, payload: Record<string, unknown> = {}): Promise<{ message: string; result?: unknown }> {
  const st = host.state;
  const nowIso = host.nowIso;
  const today = nowIso.slice(0, 10);
  const { spendable, free } = spendableBalance(host.walletBalance(), st);

  if (action === 'order_takeout') {
    const item = TAKEOUT_MENU.find((m) => m.item_id === String(payload.item_id || ''));
    if (!item) throw new Error('未知白名单外卖菜品');
    const total = Number((item.ref_price + item.delivery_fee).toFixed(2));
    if (spendable < total) throw new Error('可用余额不足（已预留保底与储蓄心愿）');
    host.changeWallet(-total, `外卖 · ${item.shop_name} · ${item.name}`);
    const order = { order_id: crypto.randomUUID(), item_name: item.name, shop_name: item.shop_name, total_cost: total, created_at: nowIso };
    st.takeout_orders = [...st.takeout_orders, order].slice(-30);
    host.emitEmotion('takeout_wish', `外卖吃了${item.name}`, [{ axis: 'valence', dir: 'up', tier: 'low' }, { axis: 'energy', dir: 'up', tier: 'low' }], `点了${item.shop_name}的${item.name}`, 'takeout_wish', true);
    return { message: `已下单外卖「${item.name}」（¥${total}）`, result: order };
  }

  if (action === 'refresh_market') {
    const expIso = new Date((Date.parse(nowIso) || Date.now()) + 7 * 86400_000).toISOString();
    const drops = [
      { item_id: hashId('drop', '水洗浅蓝衬衫'), name: '水洗浅蓝衬衫', kind: 'outfit' as const, ref_price: 150, price_known: true, reason: '换季衣柜上新 · 7天有效', source_label: '本期上新', expires_at: expIso },
      { item_id: hashId('drop', '雾蓝针织围巾'), name: '雾蓝针织围巾', kind: 'outfit' as const, ref_price: 79, price_known: true, reason: '降温上新 · 软乎乎保暖', source_label: '本期上新', expires_at: expIso },
      { item_id: hashId('drop', '恒温陶瓷暖杯垫'), name: '恒温陶瓷暖杯垫', kind: 'item' as const, ref_price: 65, price_known: true, reason: '桌边喝热饮不再变凉', source_label: '本期上新', expires_at: expIso },
    ];
    st.fresh_drops = drops;
    if (!st.discoveries.length) {
      st.discoveries = [{ item_id: hashId('disc', '手冲陶瓷滤杯'), name: '手冲陶瓷滤杯', kind: 'item', ref_price: 72, price_known: true, reason: '逛过街角咖啡馆后种草同款', source_label: '逛街发现', source_at: nowIso }];
    }
    return { message: '已刷新本期 7 天上新与逛街发现（绝不自动扣款）' };
  }

  if (action === 'add_wish') {
    const name = String(payload.name || '').trim().slice(0, 80);
    const kind = (payload.kind === 'outfit' || payload.kind === 'food' ? payload.kind : 'item');
    const price = Number(payload.ref_price || 0);
    if (!name || !Number.isFinite(price) || price < 0) throw new Error('商品名称或参考价无效');
    if (st.wishlist.length >= 40) throw new Error('种草清单已满');
    const item: MarketWishItem = {
      item_id: crypto.randomUUID(), name, kind, ref_price: Number(price.toFixed(2)),
      price_known: price > 0, source_label: String(payload.source_label || '市集种草').slice(0, 60),
      status: 'wishlist', created_at: nowIso,
    };
    st.wishlist.push(item);
    return { message: `已收入种草单「${name}」（未扣款）`, result: item };
  }

  if (action === 'set_saving') {
    const item = st.wishlist.find((w) => w.item_id === String(payload.item_id || ''));
    if (!item || item.ref_price <= 0) throw new Error('请先填写大于 0 的参考价');
    for (const w of st.wishlist) if (w.status === 'saving') w.status = 'wishlist';
    item.status = 'saving';
    return { message: `已设为攒钱心愿「${item.name}」` };
  }

  if (action === 'acquire_wish') {
    const idx = st.wishlist.findIndex((w) => w.item_id === String(payload.item_id || ''));
    if (idx < 0) throw new Error('未找到种草项');
    const item = st.wishlist[idx];
    if (!item.price_known || item.ref_price <= 0) throw new Error('未定价商品暂不可入手');
    const avail = item.status === 'saving' ? free : spendable;
    if (avail < item.ref_price) throw new Error('可用余额不足（已保护保底金）');
    host.changeWallet(-item.ref_price, `市集心愿达成 · ${item.name}`);
    item.status = 'acquired';
    st.wishlist.splice(idx, 1);
    st.acquired_items = [...st.acquired_items, item].slice(-40);
    const tag = item.kind === 'outfit' ? 'wardrobe' : 'takeout_wish';
    host.emitEmotion(tag, `心愿达成入手${item.name}`, [{ axis: 'valence', dir: 'up', tier: 'mid' }], `攒够预算入手了「${item.name}」`, tag);
    return { message: `心愿达成！已入手「${item.name}」` };
  }

  if (action === 'buy_game') {
    const gid = String(payload.game_id || '');
    const allGames = [...STORE_CATALOG, ...st.game_packs.flatMap((p) => p.games)];
    const g = allGames.find((x) => x.game_id === gid);
    if (!g) throw new Error('未知单机游戏');
    if (g.free_builtin || st.owned_games[gid]) return { message: `《${g.title}》已在个人库中` };
    if (!g.price_known) throw new Error('未定价游戏暂不可购买');
    const sale = saleInfoForGame(g, today);
    if (sale.final_price > 0) {
      const exp = Number(payload.expected_price);
      if (payload.expected_price === undefined || !Number.isFinite(exp) || Math.round(exp * 100) !== Math.round(sale.final_price * 100)) {
        throw new Error(`价格已变动或缺少确认价（当前 ¥${sale.final_price.toFixed(2)}），请刷新后确认`);
      }
      if (spendable < sale.final_price) throw new Error('可用闲钱不足（已保护保底金与储蓄心愿）');
      host.changeWallet(-sale.final_price, `单机游戏 · ${g.title}`);
    }
    st.owned_games[gid] = {
      game_id: gid, title: g.title, genre: g.genre, paid_price: sale.final_price, purchased_at: nowIso,
      playtime_min: 0, sessions: 0, wins: 0, best_score: 0, progress_pct: 0, rating: 0, review: '',
    };
    st.game_wishlist = st.game_wishlist.filter((id) => id !== gid);
    host.emitEmotion('coop_game', `买断单机《${g.title}》`, [{ axis: 'valence', dir: 'up', tier: 'low' }], `在星汽商城买断了《${g.title}》入库`, 'coop_game');
    return { message: `已买断《${g.title}》并加入个人游戏库！` };
  }

  if (action === 'toggle_game_wishlist') {
    const gid = String(payload.game_id || '');
    if (st.owned_games[gid]) throw new Error('已在个人库中');
    if (st.game_wishlist.includes(gid)) {
      st.game_wishlist = st.game_wishlist.filter((id) => id !== gid);
      return { message: '已移出游戏愿望单' };
    }
    st.game_wishlist = [...st.game_wishlist, gid].slice(-40);
    return { message: '已加入游戏愿望单' };
  }

  if (action === 'play_game') {
    const gid = String(payload.game_id || '');
    const builtin = STORE_CATALOG.find((g) => g.game_id === gid && g.free_builtin);
    const rec = st.owned_games[gid] ?? (builtin ? {
      game_id: gid, title: builtin.title, genre: builtin.genre, paid_price: 0, purchased_at: '',
      playtime_min: 0, sessions: 0, wins: 0, best_score: 0, progress_pct: 0, rating: 0, review: '',
    } : null);
    if (!rec) throw new Error('尚未拥有该单机游戏');
    rec.playtime_min += 30;
    rec.sessions += 1;
    const score = 55 + (parseInt(hashId('s', `${gid}:${rec.sessions}:${nowIso}`).slice(2, 6), 16) % 45);
    const won = score >= 70;
    if (won) rec.wins += 1;
    rec.best_score = Math.max(rec.best_score, score);
    rec.progress_pct = Math.min(100, rec.progress_pct + (won ? 12 : 7));
    st.owned_games[gid] = rec;
    host.emitEmotion('coop_game', `玩单机《${rec.title}》`, [{ axis: won ? 'valence' : 'calmness', dir: 'up', tier: 'low' }], `玩了 30 分钟《${rec.title}》（进度 ${rec.progress_pct}%）`, 'coop_game');
    return { message: `刚玩完 30 分钟《${rec.title}》（进度 ${rec.progress_pct}%）` };
  }

  if (action === 'play_online') {
    const gid = String(payload.game_id || '');
    const og = ONLINE_CATALOG.find((g) => g.game_id === gid);
    if (!og) throw new Error('未知联机网游');
    if (!st.online_installed.includes(gid)) st.online_installed.push(gid);
    const livePeers = new Set(host.peerNames());
    const nowMs = Date.parse(nowIso) || Date.now();
    const validInvites = (st.accepted_invites ?? []).filter((inv) => inv.game_id === gid && livePeers.has(inv.peer_name) && Date.parse(inv.expires_at) > nowMs);
    const accepted = [...new Set(validInvites.map((inv) => inv.peer_name))];
    const usePeers = payload.with_peers === true && accepted.length > 0;
    const teammates = usePeers
      ? accepted.slice(0, 3).map((n, i) => ({ id: `peer_${i}`, name: n, is_npc: false }))
      : pickLocalNpcs(`${gid}:${nowIso}`, 2);
    const cur = st.online_stats[gid] ?? { matches: 0, wins: 0, streak: 0, role_tag: og.roles[0] };
    cur.matches += 1;
    const score = 45 + (parseInt(hashId('o', `${gid}:${cur.matches}:${nowIso}`).slice(2, 6), 16) % 56);
    const won = score >= 65;
    const mvp = won && score >= 82;
    cur.wins += won ? 1 : 0;
    cur.streak = won ? Math.max(1, cur.streak + 1) : -1;
    cur.role_tag = og.roles[cur.matches % og.roles.length];
    st.online_stats[gid] = cur;
    const names = teammates.map((t) => t.name).join('、');
    const summary = `和${names}打了一局《${og.title}》（${cur.role_tag}），${won ? (mvp ? '拿下胜利并斩获 MVP！' : '拿下胜利！') : `惜败收场（${score} 分）`}`;
    const rec = {
      match_id: crypto.randomUUID(), game_id: gid, title: og.title,
      mode: usePeers ? '同城室友开黑' : '单人匹配（本地NPC补位）',
      teammates, won, mvp, score, summary,
      banter: won ? '配合超丝滑，下局还一起！' : '差一点翻盘，下把赢回来！', played_at: nowIso,
    };
    st.online_history = [...st.online_history, rec].slice(-20);
    host.emitEmotion('coop_game', `联机《${og.title}》${won ? '胜利' : '惜败'}`, [{ axis: won ? 'valence' : 'calmness', dir: won ? 'up' : 'down', tier: won && usePeers ? 'mid' : 'low' }], summary, 'coop_game');
    return { message: summary, result: rec };
  }

  if (action === 'refresh_quotes') {
    if (!st.autonomy.online_stocks_enabled) {
      st.quotes_batch_ok = false;
      st.quotes = {};
      return { message: '未开启模拟证券联网开关，保持离线（今日行情未更新，暂停成交）' };
    }
    const myRev = (st.quote_rev = (st.quote_rev ?? 0) + 1);
    const fn = host.fetcher ?? fetchPublicTencentQuotes;
    const parsed = await fn(nowIso);
    if (st.quote_rev !== myRev || !st.autonomy.online_stocks_enabled) {
      return { message: '旧行情请求已失效并忽略' };
    }
    if (!Object.keys(parsed).length) {
      st.quotes_batch_ok = false;
      return { message: '今日行情未更新（公开接口超时或暂不可用，暂停成交）' };
    }
    st.quotes = parsed;
    st.quotes_batch_ok = true;
    if (st.daily_pnl_day !== today) {
      st.daily_pnl_day = today;
      st.daily_realized_pnl = 0;
      st.daily_position_ref = {};
    }
    if (!st.daily_position_ref) st.daily_position_ref = {};
    for (const pos of Object.values(st.positions)) {
      if (pos && pos.shares > 0 && parsed[pos.symbol] && st.daily_position_ref[pos.symbol] === undefined) {
        st.daily_position_ref[pos.symbol] = parsed[pos.symbol].price;
      }
    }
    const riskNow = computeStockRisk(spendable, st, nowIso);
    if (riskNow.all_positions_priced && riskNow.loss_locked) st.loss_locked_day = today;
    return { message: `已同步 ${Object.keys(parsed).length} 项腾讯公开免登录行情` };
  }

  if (action === 'buy_stock') {
    if (!st.autonomy.online_stocks_enabled || !st.quotes_batch_ok) throw new Error('今日行情未更新或未开启联网，暂停成交');
    const sym = String(payload.symbol || '');
    const q = st.quotes[sym];
    if (!q || !q.tradable || !quoteFresh(q, nowIso)) throw new Error('标的不在可交易白名单或行情已过期');
    const exp = Number(payload.expected_price);
    if (!Number.isFinite(exp) || Number(exp.toFixed(4)) !== Number(q.price.toFixed(4))) throw new Error(`行情已变动为 ¥${q.price}，请刷新后再确认`);
    const oid = String(payload.client_order_id || '').trim();
    if (!oid) throw new Error('缺少 client_order_id 委托号，拒绝下单以防重复扣款');
    if (!st.processed_orders) st.processed_orders = {};
    const dup = st.processed_orders[oid] ?? st.stock_orders.find((o) => o.order_id === oid);
    if (dup) return { message: `重复委托已幂等忽略（${dup.name}）`, result: dup };
    const cost = Number(Number(payload.amount || 0).toFixed(2));
    if (!Number.isFinite(cost) || cost < STOCK_MIN_ORDER) throw new Error(`单笔模拟买入不少于 ¥${STOCK_MIN_ORDER}`);
    const risk = computeStockRisk(spendable, st, nowIso);
    if (risk.loss_locked) { st.loss_locked_day = today; throw new Error('今日已触及亏损红线，自动停手禁买（次日解锁，仅允许减仓止损）'); }
    if (!risk.all_positions_priced) throw new Error('存在未更新行情的持仓，暂停新开仓');
    if (cost > risk.max_single_buy) throw new Error(`超出风控上限（本次最多可买 ¥${risk.max_single_buy.toFixed(2)}）`);
    const shares = Number((cost / q.price).toFixed(6));
    host.changeWallet(-cost, `模拟证券买入 · ${q.name}`);
    const pos = st.positions[sym] ?? { symbol: sym, name: q.name, shares: 0, cost_basis: 0 };
    if (st.daily_pnl_day !== today) {
      st.daily_pnl_day = today;
      st.daily_realized_pnl = 0;
      st.daily_position_ref = {};
    }
    if (!st.daily_position_ref) st.daily_position_ref = {};
    const prevShares = pos.shares;
    const prevRef = st.daily_position_ref[sym] ?? q.price;
    const nextShares = Number((prevShares + shares).toFixed(6));
    st.daily_position_ref[sym] = nextShares > 0
      ? Number(((prevShares * prevRef + shares * q.price) / nextShares).toFixed(6))
      : q.price;
    pos.shares = nextShares;
    pos.cost_basis = Number((pos.cost_basis + cost).toFixed(2));
    st.positions[sym] = pos;
    const order: StockOrder = { order_id: oid, side: 'buy', symbol: sym, name: q.name, price: q.price, shares, amount: cost, realized_pnl: 0, trade_date: q.trade_date, created_at: nowIso };
    st.stock_orders = [...st.stock_orders, order].slice(-30);
    st.processed_orders[oid] = order;
    const keys = Object.keys(st.processed_orders);
    if (keys.length > 500) delete st.processed_orders[keys[0]];
    return { message: `已模拟买入《${q.name}》¥${cost.toFixed(2)}`, result: order };
  }

  if (action === 'sell_stock') {
    if (!st.autonomy.online_stocks_enabled || !st.quotes_batch_ok) throw new Error('今日行情未更新或未开启联网，暂停成交');
    const sym = String(payload.symbol || '');
    const q = st.quotes[sym];
    if (!q || !quoteFresh(q, nowIso)) throw new Error('行情未更新或已过期，暂停成交');
    const exp = Number(payload.expected_price);
    if (!Number.isFinite(exp) || Number(exp.toFixed(4)) !== Number(q.price.toFixed(4))) throw new Error(`行情已变动为 ¥${q.price}，请刷新后再确认`);
    const oid = String(payload.client_order_id || '').trim();
    if (!oid) throw new Error('缺少 client_order_id 委托号，拒绝卖出以防重复入账');
    if (!st.processed_orders) st.processed_orders = {};
    const dup = st.processed_orders[oid] ?? st.stock_orders.find((o) => o.order_id === oid);
    if (dup) return { message: `重复卖出已幂等忽略（${dup.name}）`, result: dup };
    const pos = st.positions[sym];
    if (!pos || pos.shares <= 0) throw new Error('当前未持有该标的');
    const pct = Math.max(1, Math.min(100, Math.round(Number(payload.sell_pct ?? 100))));
    let soldShares = pct === 100 ? pos.shares : Number(((pos.shares * pct) / 100).toFixed(6));
    let soldCost = pct === 100 ? pos.cost_basis : Number((pos.cost_basis * Math.min(1, soldShares / pos.shares)).toFixed(2));
    let remShares = Number(Math.max(0, pos.shares - soldShares).toFixed(6));
    let remCost = Number(Math.max(0, pos.cost_basis - soldCost).toFixed(2));
    if (remShares <= 0.0001 || remCost <= 0.01) { soldShares = pos.shares; soldCost = pos.cost_basis; remShares = 0; remCost = 0; }
    const proceeds = Number((soldShares * q.price).toFixed(2));
    const realized = Number((proceeds - soldCost).toFixed(2));
    host.changeWallet(proceeds, `模拟证券卖出 · ${q.name}（盈亏 ${realized >= 0 ? '+' : ''}${realized.toFixed(2)}）`);
    if (remShares <= 0) delete st.positions[sym];
    else st.positions[sym] = { symbol: sym, name: q.name, shares: remShares, cost_basis: remCost };
    if (st.daily_pnl_day !== today) { st.daily_realized_pnl = 0; st.daily_position_ref = {}; st.daily_pnl_day = today; }
    if (!st.daily_position_ref) st.daily_position_ref = {};
    const sellRef = st.daily_position_ref[sym] ?? q.price;
    const todayRealizedDelta = Number((soldShares * (q.price - sellRef)).toFixed(2));
    if (remShares <= 0) delete st.daily_position_ref[sym];
    st.daily_realized_pnl = Number((st.daily_realized_pnl + todayRealizedDelta).toFixed(2));
    const sellRisk = computeStockRisk(spendable + proceeds, st, nowIso);
    if (sellRisk.all_positions_priced && sellRisk.loss_locked) st.loss_locked_day = today;
    const order: StockOrder = { order_id: oid, side: 'sell', symbol: sym, name: q.name, price: q.price, shares: soldShares, amount: proceeds, realized_pnl: realized, trade_date: q.trade_date, created_at: nowIso };
    st.stock_orders = [...st.stock_orders, order].slice(-30);
    st.processed_orders[oid] = order;
    const skeys = Object.keys(st.processed_orders);
    if (skeys.length > 500) delete st.processed_orders[skeys[0]];
    host.emitEmotion('paper_market', `模拟盘卖出《${q.name}》`, [{ axis: realized >= 0 ? 'valence' : 'calmness', dir: realized >= 0 ? 'up' : 'down', tier: 'low' }], `模拟盘卖出《${q.name}》（盈亏 ${realized >= 0 ? '+' : ''}${realized.toFixed(2)}）`, 'paper_market');
    return { message: `已卖出《${q.name}》回款 ¥${proceeds.toFixed(2)}`, result: order };
  }

  if (action === 'update_autonomy') {
    for (const k of ['store_play_auto', 'store_browse_auto', 'store_buy_auto', 'lobby_auto', 'stocks_auto', 'online_stocks_enabled'] as const) {
      if (typeof payload[k] === 'boolean') st.autonomy[k] = payload[k] as boolean;
    }
    if (!st.autonomy.online_stocks_enabled) {
      st.quote_rev = (st.quote_rev ?? 0) + 1;
      st.quotes_batch_ok = false;
      st.quotes = {};
    }
    return { message: '已保存电脑 2.0 自主行为与行情联网开关' };
  }

  if (action === 'run_autonomy') {
    if (host.isSleeping()) return { message: '伙伴正在睡觉休息，暂停电脑自主行动' };
    if (st.autonomy.daily_day !== today) { st.autonomy.daily_day = today; st.autonomy.counts = {}; }
    if (st.autonomy.lobby_auto && (st.autonomy.counts.lobby ?? 0) < 1) {
      const r = await runDigitalV5Action(host, 'play_online', { game_id: ONLINE_CATALOG[0].game_id, with_peers: false });
      st.autonomy.counts.lobby = 1;
      st.autonomy.last_summary = r.message;
      return r;
    }
    if (st.autonomy.store_play_auto && (st.autonomy.counts.store_play ?? 0) < 1) {
      const r = await runDigitalV5Action(host, 'play_game', { game_id: Object.keys(st.owned_games)[0] || 'garden' });
      st.autonomy.counts.store_play = 1;
      st.autonomy.last_summary = r.message;
      return r;
    }
    if (st.autonomy.store_browse_auto && (st.autonomy.counts.store_browse ?? 0) < 1) {
      const cand = STORE_CATALOG.find((g) => !g.free_builtin && !st.owned_games[g.game_id] && !st.game_wishlist.includes(g.game_id));
      if (cand) {
        const r = await runDigitalV5Action(host, 'toggle_game_wishlist', { game_id: cand.game_id });
        st.autonomy.counts.store_browse = 1;
        st.autonomy.last_summary = `逛商城把《${cand.title}》加入了愿望单`;
        return { message: st.autonomy.last_summary, result: r };
      }
    }
    if (st.autonomy.store_buy_auto && (st.autonomy.counts.store_buy ?? 0) < 1) {
      const cand = STORE_CATALOG
        .filter((g) => !g.free_builtin && !st.owned_games[g.game_id] && g.price_known)
        .map((g) => ({ g, sale: saleInfoForGame(g, today) }))
        .find((x) => x.sale.final_price > 0 && x.sale.final_price <= Math.min(spendable, 60));
      if (cand) {
        const r = await runDigitalV5Action(host, 'buy_game', { game_id: cand.g.game_id, expected_price: cand.sale.final_price });
        st.autonomy.counts.store_buy = 1;
        st.autonomy.last_summary = r.message;
        return r;
      }
    }
    if (st.autonomy.stocks_auto && st.autonomy.online_stocks_enabled && st.quotes_batch_ok && (st.autonomy.counts.stocks ?? 0) < 1) {
      const risk = computeStockRisk(spendable, st, nowIso);
      const q = Object.values(st.quotes).find((x) => x.tradable && quoteFresh(x, nowIso));
      if (!risk.loss_locked && risk.all_positions_priced && risk.max_single_buy >= STOCK_MIN_ORDER && q) {
        const amt = Number(Math.min(20, risk.max_single_buy).toFixed(2));
        const r = await runDigitalV5Action(host, 'buy_stock', { symbol: q.symbol, amount: amt, expected_price: q.price, client_order_id: `auto-${today}-${q.symbol}` });
        st.autonomy.counts.stocks = 1;
        st.autonomy.last_summary = r.message;
        return r;
      }
    }
    return host.playTable?.() ?? { message: '今日电脑自主次数已安排完毕' };
  }

  throw new Error(`未知的数字生活操作：${action}`);
}

export function buildDigitalV5Snapshot(walletBalance: number, st: DigitalV5State, nowIso: string, peerNames: string[]) {
  const today = nowIso.slice(0, 10);
  const { spendable, savingReserved } = spendableBalance(walletBalance, st);
  const risk = computeStockRisk(spendable, st, nowIso);
  const okBatch = st.autonomy.online_stocks_enabled && st.quotes_batch_ok;
  const quotes = STOCK_WATCHLIST.map((m) => {
    const q = okBatch ? st.quotes[m.symbol] : undefined;
    return q && quoteFresh(q, nowIso)
      ? { ...q, fresh: true }
      : { ...m, price: 0, prev_close: 0, change_pct: 0, trade_date: '', fetched_at: '', expires_at: '', source_label: '今日行情未更新', fresh: false };
  });
  const catalog = [...STORE_CATALOG, ...st.game_packs.flatMap((p) => p.games)].map((g) => ({
    ...g,
    ...saleInfoForGame(g, today),
    owned: g.free_builtin || Boolean(st.owned_games[g.game_id]),
    wishlisted: st.game_wishlist.includes(g.game_id) && !g.free_builtin && !st.owned_games[g.game_id],
  }));
  const library = catalog.filter((g) => g.owned).map((g) => ({
    ...g,
    ...(st.owned_games[g.game_id] ?? { playtime_min: 0, sessions: 0, wins: 0, best_score: 0, progress_pct: 0, rating: 0, review: '' }),
  }));
  return {
    available_balance: spendable, saving_reserved: savingReserved, wallet_balance: walletBalance,
    takeout_menu: TAKEOUT_MENU, takeout_orders: st.takeout_orders,
    wishlist: st.wishlist, acquired_items: st.acquired_items,
    fresh_drops: st.fresh_drops.filter((d) => Date.parse(d.expires_at) > (Date.parse(nowIso) || Date.now())),
    discoveries: st.discoveries,
    store_catalog: catalog, game_library: library,
    online_catalog: ONLINE_CATALOG.map((g) => ({ ...g, installed: st.online_installed.includes(g.game_id), ...(st.online_stats[g.game_id] ?? { matches: 0, wins: 0, streak: 0, role_tag: '' }) })),
    online_history: st.online_history,
    has_roommates: peerNames.length > 0, roommates: peerNames,
    quotes_fresh: quotes.some((q) => q.fresh), quotes,
    positions: Object.values(st.positions).map((p) => {
      const q = quotes.find((x) => x.symbol === p.symbol);
      const fresh = Boolean(q?.fresh);
      const mv = fresh ? Number((p.shares * (q?.price || 0)).toFixed(2)) : p.cost_basis;
      return { ...p, current_price: fresh ? q!.price : 0, market_value: mv, unrealized_pnl: fresh ? Number((mv - p.cost_basis).toFixed(2)) : 0, price_fresh: fresh };
    }),
    stock_orders: st.stock_orders, risk, autonomy: st.autonomy,
  };
}
