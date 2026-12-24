import { createHash, randomUUID } from 'node:crypto';
import {
  mkdirSync, readdirSync, readFileSync, renameSync, rmSync,
  statSync, writeFileSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import type { LifeCtx, LifeState } from './living.ts';
import { isVirtualGameTitle, partnerGame, recordSharedGame, sharesVirtualGame } from './virtual_pc.ts';

type Kind = 'lunch' | 'dinner' | 'flower' | 'game' | 'visit';
type Status = 'pending' | 'accepted' | 'success' | 'cancelled';

interface Invitation {
  id: string;
  from: string;
  to: string;
  fromName: string;
  toName: string;
  day: string;
  kind: Kind;
  treat: boolean;
  game: string;
  created: number;
  expires: number;
  status: Status;
  finished: number;
  reason: string;
  reserved: Record<string, boolean>;
  acknowledged: Record<string, boolean>;
}

interface Receipt {
  invitation: Invitation;
  amount: number;
  status: 'held' | 'applied' | 'refunded';
  finished: number;
}

interface Counts {
  started: number;
  participated: number;
}

interface PartnerEvent {
  text: string;
  time: string;
  kind: string;
  status: string;
}

interface PartnerGift {
  name: string;
  from_name: string;
  day: string;
}

interface Local {
  receipts: Record<string, Receipt>;
  counters: Record<string, Counts>;
  relations: Record<string, number>;
  events: PartnerEvent[];
  gifts: PartnerGift[];
  active: { text: string; until: number };
}

interface Store {
  version: 1;
  rooms: Record<string, Local>;
}

interface Presence {
  id: string;
  name: string;
  city: string;
  day: string;
  at: number;
  step: number;
  enabled: boolean;
  busy: boolean;
  home: boolean;
  care: boolean;
  healthEnabled: boolean;
  sick: boolean;
  mood: string;
  balance: number;
  used: number;
  seen: string[];
  game: string;
}

interface Ledger {
  version: 1;
  peers: Record<string, Presence>;
  invitations: Record<string, Invitation>;
}

interface Scope {
  key: string;
  directory: string;
}

const KEY = 'partners_v210';
const STEP = 180_000;
const OFFLINE = 420_000;
const DAY = 86_400_000;
const MAX_PEERS = 256;
const MAX_INVITATIONS = 512;
const MAX_RECEIPTS = 512;
const MAX_BYTES = 8 * 1024 * 1024;
const KINDS: Kind[] = ['lunch', 'dinner', 'flower', 'game', 'visit'];
const localLocks = new Set<string>();
const walletFaults = new Set<string>();

function dict<T>(): Record<string, T> {
  return Object.create(null) as Record<string, T>;
}

function own(value: object, key: string): boolean {
  return Object.hasOwn(value, key);
}

function object(value: unknown): value is Record<string, any> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function identifier(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
    && !/[\u0000-\u001f\u007f]/.test(value);
}

function dayKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function short(value: unknown, limit = 100): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, limit)
    : '';
}

function integer(value: unknown): number {
  return finite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function enabled(c: LifeCtx): boolean {
  return c.enabled === true && c.socialEnabled === true;
}

function scopeFor(c: LifeCtx): Scope | undefined {
  if (typeof c.hubRoot !== 'string' || !c.hubRoot
    || typeof c.room !== 'string' || !c.room || c.room.length > 160
    || c.room === '.' || c.room === '..'
    || /[\\/\u0000]/.test(c.room)) return undefined;
  const root = resolve(c.hubRoot);
  const directory = resolve(root, c.room, 'partners-v210');
  const path = relative(root, directory);
  if (!path || path === '..' || path.startsWith('../') || path.startsWith('..\\')
    || isAbsolute(path)) return undefined;
  const identity = process.platform === 'win32' ? directory.toLowerCase() : directory;
  return {
    directory,
    key: createHash('sha256').update(identity).digest('hex'),
  };
}

function getStore(s: LifeState): Store | undefined {
  const value = object(s.social) && own(s.social, KEY) ? s.social[KEY] : undefined;
  return object(value) && value.version === 1 && object(value.rooms)
    ? value as Store : undefined;
}

function localState(s: LifeState, key: string): Local | undefined {
  const store = getStore(s);
  const value = store && own(store.rooms, key) ? store.rooms[key] : undefined;
  return object(value) && object(value.receipts) && object(value.counters)
    && object(value.relations) && Array.isArray(value.events)
    && Array.isArray(value.gifts) && object(value.active)
    ? value as Local : undefined;
}

function ensureLocal(s: LifeState, key: string): Local {
  const existing = localState(s, key);
  if (existing) return existing;
  if (!object(s.social)) s.social = {};
  let store = getStore(s);
  if (!store) {
    if (own(s.social, KEY)) throw new Error('Unsupported partner state');
    store = { version: 1, rooms: dict<Local>() };
    Object.defineProperty(s.social, KEY, {
      value: store, enumerable: true, configurable: true, writable: true,
    });
  }
  if (Object.keys(store.rooms).length >= 16) throw new Error('Partner room limit');
  const result: Local = {
    receipts: dict<Receipt>(),
    counters: dict<Counts>(),
    relations: dict<number>(),
    events: [],
    gifts: [],
    active: { text: '', until: 0 },
  };
  store.rooms[key] = result;
  return result;
}

function counts(local: Local | undefined, day: string): Counts {
  const value = local && own(local.counters, day) ? local.counters[day] : undefined;
  return {
    started: integer(value?.started),
    participated: integer(value?.participated),
  };
}

function receipt(local: Local | undefined, id: string): Receipt | undefined {
  return local && own(local.receipts, id) ? local.receipts[id] : undefined;
}

function familiarity(local: Local | undefined, id: string): number {
  const value = local && own(local.relations, id) ? local.relations[id] : 0;
  return finite(value) ? clamp(value, 0, 100) : 0;
}

function heldCount(local: Local | undefined, day: string): number {
  return local ? Object.values(local.receipts).filter((item) =>
    object(item) && item.status === 'held' && object(item.invitation)
    && item.invitation.day === day,
  ).length : 0;
}

function usedCount(local: Local | undefined, day: string): number {
  return counts(local, day).participated + heldCount(local, day);
}

function hasMeal(s: LifeState, kind: Kind): boolean {
  return (kind === 'lunch' || kind === 'dinner')
    && Array.isArray(s.seen) && s.seen.includes(kind);
}

function gameAsset(s: LifeState, day?: string): string {
  return partnerGame(s, day);
}

function random(key: string): number {
  return createHash('sha256').update(key).digest().readUInt32BE(0) / 0x1_0000_0000;
}

function kindName(kind: Kind): string {
  return {
    lunch: '午餐', dinner: '晚餐', flower: '送花', game: '一起游戏', visit: '探病',
  }[kind];
}

function fee(invitation: Invitation, id: string): number {
  if (invitation.kind === 'lunch' || invitation.kind === 'dinner') {
    return invitation.treat ? (id === invitation.from ? 36 : 0) : 18;
  }
  if (id !== invitation.from) return 0;
  return invitation.kind === 'flower' ? 12 : invitation.kind === 'visit' ? 10 : 0;
}

function affordable(balance: number, amount: number): boolean {
  return finite(balance) && balance >= 0 && (amount === 0 || balance >= amount + 10);
}

function participant(invitation: Invitation, id: string): boolean {
  return invitation.from === id || invitation.to === id;
}

function sameInvitation(a: Invitation, b: Invitation): boolean {
  return a.id === b.id && a.from === b.from && a.to === b.to
    && a.fromName === b.fromName && a.toName === b.toName
    && a.day === b.day && a.kind === b.kind && a.treat === b.treat
    && a.game === b.game && a.created === b.created && a.expires === b.expires;
}

function restoreState(s: LifeState, backup: LifeState): void {
  for (const key of Object.keys(s)) delete s[key];
  Object.assign(s, backup);
}

/**
 * The engine's synchronous commit atomically persists s and the wallet.
 * No shared reservation is advertised until this transaction has committed.
 */
function transaction(s: LifeState, c: LifeCtx, change: () => boolean): boolean {
  if (walletFaults.has(c.id)) return false;
  let backup: LifeState;
  try { backup = copy(s); } catch { return false; }
  const balance = c.balance;
  let committing = false;
  try {
    if (!change()) throw new Error('Partner transaction declined');
    committing = true;
    c.commit();
    return true;
  } catch {
    try {
      const correction = c.balance - balance;
      if (!finite(correction)
        || (correction !== 0 && c.pay(correction, '同城社交事务回滚') !== true)
        || c.balance !== balance) {
        throw new Error('Wallet rollback failed');
      }
      restoreState(s, backup);
      if (committing) c.commit();
    } catch {
      walletFaults.add(c.id);
      throw new Error('Partner wallet requires reload');
    }
    if (committing) {
      walletFaults.add(c.id);
      throw new Error('Partner commit failed; reload before retrying');
    }
    return false;
  }
}

function trimLocal(local: Local, now: number, day: string): void {
  local.events = local.events.slice(0, 80);
  local.gifts = local.gifts.slice(0, 64);
  const terminal = Object.entries(local.receipts)
    .filter(([, value]) => object(value) && value.status !== 'held')
    .sort((a, b) => integer(a[1].finished) - integer(b[1].finished));
  let size = Object.keys(local.receipts).length;
  for (const [id, value] of terminal) {
    if (size <= 128 && now - integer(value.finished) < 3 * DAY) continue;
    delete local.receipts[id];
    size--;
  }
  const days = Object.keys(local.counters).filter(dayKey).sort().reverse();
  const retained = new Set([day, ...days.slice(0, 8)]);
  for (const value of Object.keys(local.counters)) {
    if (!retained.has(value)) delete local.counters[value];
  }
  const relations = Object.entries(local.relations)
    .filter(([id, value]) => identifier(id) && finite(value))
    .sort((a, b) => b[1] - a[1]).slice(0, MAX_PEERS);
  local.relations = dict<number>();
  for (const [id, value] of relations) local.relations[id] = clamp(value, 0, 100);
}

function eligible(s: LifeState, c: LifeCtx, invitation: Invitation): boolean {
  if (!enabled(c) || c.busy || invitation.day !== c.day
    || hasMeal(s, invitation.kind)) return false;
  if (invitation.kind === 'game') {
    if (!c.home) return false;
    if (sharesVirtualGame(s, c.day) && gameAsset(s, c.day) === invitation.game) return true;
    if (!c.care) return false;
    if (invitation.from === c.id && gameAsset(s, c.day) !== invitation.game) return false;
  }
  if (invitation.kind === 'visit' && invitation.to === c.id
    && (!c.healthEnabled || !object(s.health) || s.health.sick !== true)) return false;
  return true;
}

function reserve(s: LifeState, c: LifeCtx, key: string, invitation: Invitation): boolean {
  const local = localState(s, key);
  const existing = receipt(local, invitation.id);
  if (existing) {
    return existing.status === 'held'
      && sameInvitation(existing.invitation, invitation)
      && existing.amount === fee(invitation, c.id);
  }
  const amount = fee(invitation, c.id);
  if (!eligible(s, c, invitation) || invitation.expires <= c.now.getTime()
    || usedCount(local, c.day) >= 2 || !affordable(c.balance, amount)
    || (local && Object.keys(local.receipts).length >= MAX_RECEIPTS)
    || (invitation.from === c.id && counts(local, c.day).started >= 1)) return false;
  return transaction(s, c, () => {
    const state = ensureLocal(s, key);
    if (amount > 0 && c.pay(amount, `同城社交预付：${kindName(invitation.kind)}`) !== true) {
      return false;
    }
    state.receipts[invitation.id] = {
      invitation: copy(invitation), amount, status: 'held', finished: 0,
    };
    const today = counts(state, c.day);
    if (invitation.from === c.id) today.started++;
    state.counters[c.day] = today;
    trimLocal(state, c.now.getTime(), c.day);
    return true;
  });
}

function successText(invitation: Invitation, id: string): string {
  const mine = invitation.from === id;
  const name = mine ? invitation.toName : invitation.fromName;
  switch (invitation.kind) {
    case 'lunch':
    case 'dinner':
      return `和${name}一起吃了${kindName(invitation.kind)}（${
        invitation.treat ? (mine ? '我请客' : '对方请客') : 'AA'
      }）`;
    case 'flower':
      return mine ? `送给${name}一束花` : `收到${name}送的一束花`;
    case 'game':
      return `和${name}一起玩了${invitation.game || '游戏'}`;
    case 'visit':
      return mine ? `探望了生病的${name}` : `${name}来看望我`;
  }
}

function addEvent(local: Local, event: PartnerEvent): void {
  local.events.unshift(event);
  local.events.sort((a, b) => b.time.localeCompare(a.time));
  local.events = local.events.slice(0, 80);
}

function applySuccess(
  s: LifeState, c: LifeCtx, key: string, invitation: Invitation,
): boolean {
  const existing = receipt(localState(s, key), invitation.id);
  if (!existing || existing.status !== 'held'
    || !sameInvitation(existing.invitation, invitation)
    || existing.amount !== fee(invitation, c.id)) return false;
  const text = successText(invitation, c.id);
  let gameResult: ReturnType<typeof recordSharedGame> = null;
  const committed = transaction(s, c, () => {
    const local = ensureLocal(s, key);
    const current = local.receipts[invitation.id];
    if (!current || current.status !== 'held') return false;
    current.status = 'applied';
    current.finished = invitation.finished;
    const other = invitation.from === c.id ? invitation.to : invitation.from;
    local.relations[other] = clamp(
      familiarity(local, other) + (invitation.kind === 'visit' ? 8 : 5), 0, 100,
    );
    const today = counts(local, invitation.day);
    today.participated++;
    local.counters[invitation.day] = today;

    if (invitation.day === c.day
      && (invitation.kind === 'lunch' || invitation.kind === 'dinner')
      && !hasMeal(s, invitation.kind)) {
      if (!Array.isArray(s.seen)) s.seen = [];
      s.seen.push(invitation.kind);
      s.meals_today = integer(s.meals_today) + 1;
      s.fullness = clamp((finite(s.fullness) ? s.fullness : 0) + 45, 0, 100);
    }
    if (invitation.kind === 'flower' && invitation.to === c.id) {
      local.gifts.unshift({
        name: '鲜花', from_name: invitation.fromName, day: invitation.day,
      });
    }
    if (invitation.kind === 'game') {
      gameResult = recordSharedGame(s, c, invitation.game, invitation.id);
    }
    if (invitation.kind === 'game' && invitation.from === c.id
      && Array.isArray(s.assets)) {
      const asset = s.assets.find((value: unknown) =>
        object(value) && value.name === invitation.game,
      );
      if (asset) asset.last_use = new Date(invitation.finished).toISOString();
    }
    if (invitation.kind === 'visit' && invitation.to === c.id
      && c.healthEnabled && object(s.health) && s.health.sick === true) {
      s.health.recovery = clamp(
        (finite(s.health.recovery) ? s.health.recovery : 0) + 5, 0, 100,
      );
    }
    const until = invitation.finished + 30 * 60_000;
    if (until > c.now.getTime()
      && (!finite(local.active.until) || until >= local.active.until)) {
      local.active = { text, until };
    }
    addEvent(local, {
      text, time: new Date(invitation.finished).toISOString(),
      kind: invitation.kind, status: 'success',
    });
    trimLocal(local, c.now.getTime(), c.day);
    return true;
  });
  if (committed) {
    try { c.emit(text, 1); } catch { /* Durable effects must not replay notifications. */ }
    if (gameResult && s.computer?.moodLink === true) {
      try { c.emit(gameResult.text, gameResult.won ? 1 : -1); } catch { /* Optional local mood link. */ }
    }
  }
  return committed;
}

function refund(
  s: LifeState, c: LifeCtx, key: string, id: string, reason: string, finished: number,
): boolean {
  const existing = receipt(localState(s, key), id);
  if (!existing || existing.status !== 'held' || !finite(existing.amount)
    || existing.amount < 0 || existing.amount > 36) return false;
  return transaction(s, c, () => {
    const local = ensureLocal(s, key);
    const current = local.receipts[id];
    if (!current || current.status !== 'held') return false;
    if (current.amount > 0
      && c.pay(-current.amount, `同城社交退款：${kindName(current.invitation.kind)}`) !== true) {
      return false;
    }
    current.status = 'refunded';
    current.finished = finished;
    addEvent(local, {
      text: `${kindName(current.invitation.kind)}邀请已结束：${reason}${
        current.amount > 0 ? `，已退还${current.amount}元` : ''
      }`,
      time: new Date(finished).toISOString(),
      kind: current.invitation.kind,
      status: 'cancelled',
    });
    trimLocal(local, c.now.getTime(), c.day);
    return true;
  });
}

function online(peer: Presence | undefined, now: number): peer is Presence {
  return !!peer && peer.enabled && peer.at <= now + 120_000 && now - peer.at < OFFLINE;
}

function presence(s: LifeState, c: LifeCtx, key: string): Presence {
  return {
    id: c.id,
    name: short(c.name) || '同城伙伴',
    city: c.city,
    day: c.day,
    at: c.now.getTime(),
    step: Math.floor(c.now.getTime() / STEP),
    enabled: enabled(c),
    busy: c.busy === true,
    home: c.home === true,
    care: c.care === true,
    healthEnabled: c.healthEnabled === true,
    sick: c.healthEnabled === true && object(s.health) && s.health.sick === true,
    mood: short(c.mood, 20),
    balance: c.balance,
    used: usedCount(localState(s, key), c.day),
    seen: Array.isArray(s.seen)
      ? s.seen.filter((value: unknown) => typeof value === 'string').slice(0, 32) : [],
    game: gameAsset(s, c.day),
  };
}

function decodePresence(value: unknown, id: string): Presence | undefined {
  if (!object(value) || value.id !== id || !identifier(id)
    || typeof value.name !== 'string' || typeof value.city !== 'string'
    || value.city.length > 256 || !dayKey(value.day)
    || !finite(value.at) || !Number.isSafeInteger(value.step)
    || !finite(value.balance) || typeof value.enabled !== 'boolean'
    || typeof value.busy !== 'boolean' || typeof value.home !== 'boolean'
    || typeof value.care !== 'boolean' || typeof value.healthEnabled !== 'boolean'
    || typeof value.sick !== 'boolean' || !Array.isArray(value.seen)) return undefined;
  return {
    id, name: short(value.name), city: value.city, day: value.day,
    at: value.at, step: value.step, balance: value.balance,
    enabled: value.enabled, busy: value.busy, home: value.home, care: value.care,
    healthEnabled: value.healthEnabled, sick: value.sick,
    mood: short(value.mood, 20), used: integer(value.used),
    seen: value.seen.filter((item: unknown) => typeof item === 'string').slice(0, 32),
    game: short(value.game),
  };
}

function decodeInvitation(value: unknown, id: string): Invitation | undefined {
  if (!object(value) || value.id !== id || !/^[a-f0-9-]{36}$/.test(id)
    || !identifier(value.from) || !identifier(value.to) || value.from === value.to
    || typeof value.fromName !== 'string' || typeof value.toName !== 'string'
    || !dayKey(value.day) || !KINDS.includes(value.kind)
    || typeof value.treat !== 'boolean' || typeof value.game !== 'string'
    || !finite(value.created) || !finite(value.expires) || value.created < 0
    || value.expires <= value.created || value.expires - value.created > 30 * 60_000
    || !['pending', 'accepted', 'success', 'cancelled'].includes(value.status)
    || !finite(value.finished) || !object(value.reserved)
    || !object(value.acknowledged)) return undefined;
  if ((value.status === 'success' || value.status === 'cancelled')
    && (value.finished < value.created
      || (value.status === 'success' && value.finished >= value.expires))) return undefined;
  const reserved = dict<boolean>();
  const acknowledged = dict<boolean>();
  for (const member of [value.from, value.to]) {
    reserved[member] = own(value.reserved, member) && value.reserved[member] === true;
    acknowledged[member] = own(value.acknowledged, member)
      && value.acknowledged[member] === true;
  }
  if (value.status === 'success' && (!reserved[value.from] || !reserved[value.to])) {
    return undefined;
  }
  return {
    id, from: value.from, to: value.to,
    fromName: short(value.fromName), toName: short(value.toName),
    day: value.day, kind: value.kind, treat: value.treat, game: short(value.game),
    created: value.created, expires: value.expires, status: value.status,
    finished: value.finished, reason: short(value.reason, 160),
    reserved, acknowledged,
  };
}

function readJson(path: string, maximum = MAX_BYTES): unknown {
  const info = statSync(path);
  if (!info.isFile() || info.size > maximum) throw new Error('Invalid partner file');
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function loadLedger(path: string): Ledger {
  let value: unknown;
  try {
    value = readJson(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return { version: 1, peers: dict<Presence>(), invitations: dict<Invitation>() };
    }
    throw error;
  }
  if (!object(value) || value.version !== 1 || !object(value.peers)
    || !object(value.invitations) || Object.keys(value.peers).length > MAX_PEERS
    || Object.keys(value.invitations).length > MAX_INVITATIONS) {
    throw new Error('Unsupported partner ledger');
  }
  const ledger: Ledger = {
    version: 1, peers: dict<Presence>(), invitations: dict<Invitation>(),
  };
  for (const [id, input] of Object.entries(value.peers)) {
    const peer = decodePresence(input, id);
    if (!peer) throw new Error('Malformed partner presence');
    ledger.peers[id] = peer;
  }
  for (const [id, input] of Object.entries(value.invitations)) {
    const invitation = decodeInvitation(input, id);
    if (!invitation) throw new Error('Malformed partner invitation');
    ledger.invitations[id] = invitation;
  }
  return ledger;
}

function atomicJson(path: string, value: unknown): void {
  const content = JSON.stringify(value);
  if (Buffer.byteLength(content, 'utf8') > MAX_BYTES) throw new Error('Partner file limit');
  const temporary = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, content, { encoding: 'utf8', flag: 'wx' });
    renameSync(temporary, path);
  } finally {
    try { rmSync(temporary, { force: true }); } catch { /* Best effort cleanup. */ }
  }
}

function deadProcess(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

interface Ticket {
  name: string;
  number: number;
}

/**
 * A filesystem bakery lock avoids unlinking or replacing a live owner's lock.
 * Each contender owns a unique, exclusively created file. Ticket updates use
 * atomic rename; dead-process files can be ignored and safely removed by name.
 * Contention yields immediately so the synchronous engine never waits on a peer.
 */
function acquireLock(directory: string): (() => void) | undefined {
  if (localLocks.has(directory)) return undefined;
  localLocks.add(directory);
  const locks = join(directory, 'locks');
  const token = randomUUID();
  const name = `${process.pid}-${token}.json`;
  const path = join(locks, name);
  let created = false;
  const release = (): void => {
    if (created) {
      try { rmSync(path, { force: true }); } catch { /* Dead process recovery remains safe. */ }
    }
    localLocks.delete(directory);
  };

  const scan = (): Ticket[] => {
    const entries = readdirSync(locks);
    if (entries.length > 2048) throw new Error('Partner lock directory limit');
    const result: Ticket[] = [];
    for (const entry of entries) {
      const match = /^([1-9]\d*)-([a-f0-9-]{36})\.json$/.exec(entry);
      if (!match || entry === name) continue;
      const pid = Number(match[1]);
      if (!Number.isSafeInteger(pid)) throw new Error('Invalid partner lock PID');
      const otherPath = join(locks, entry);
      if (deadProcess(pid)) {
        try { rmSync(otherPath, { force: true }); } catch { /* Ignore dead unique slots. */ }
        continue;
      }
      let value: unknown;
      try {
        value = readJson(otherPath, 4096);
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
        throw error;
      }
      if (!object(value) || value.pid !== pid || value.token !== match[2]
        || !Number.isSafeInteger(value.number) || value.number < 0) {
        throw new Error('Incomplete or invalid live partner lock');
      }
      result.push({ name: entry, number: value.number });
    }
    return result;
  };

  try {
    mkdirSync(locks, { recursive: true });
    writeFileSync(path, JSON.stringify({ pid: process.pid, token, number: 0 }), {
      encoding: 'utf8', flag: 'wx',
    });
    created = true;
    const observed = scan();
    const number = 1 + observed.reduce((maximum, item) => Math.max(maximum, item.number), 0);
    if (!Number.isSafeInteger(number)) throw new Error('Partner lock ticket overflow');
    atomicJson(path, { pid: process.pid, token, number });
    for (const item of scan()) {
      if (item.number === 0 || item.number < number
        || (item.number === number && item.name < name)) {
        release();
        return undefined;
      }
    }
    return release;
  } catch {
    release();
    return undefined;
  }
}

function cancel(invitation: Invitation, reason: string, now: number): void {
  if (invitation.status === 'success' || invitation.status === 'cancelled') return;
  invitation.status = 'cancelled';
  invitation.reason = reason;
  invitation.finished = Math.max(invitation.created, now);
}

function pruneLedger(ledger: Ledger, now: number): void {
  for (const [id, invitation] of Object.entries(ledger.invitations)) {
    if (invitation.status === 'cancelled' && now - invitation.finished > 2 * DAY) {
      delete ledger.invitations[id];
    } else if (invitation.status === 'success'
      && invitation.acknowledged[invitation.from]
      && invitation.acknowledged[invitation.to]
      && now - invitation.finished > DAY) {
      delete ledger.invitations[id];
    }
  }
  const referenced = new Set<string>();
  for (const invitation of Object.values(ledger.invitations)) {
    if (invitation.status === 'pending' || invitation.status === 'accepted') {
      referenced.add(invitation.from);
      referenced.add(invitation.to);
    }
  }
  for (const [id, peer] of Object.entries(ledger.peers)) {
    if (!referenced.has(id) && now - peer.at > DAY) delete ledger.peers[id];
  }
}

function occupied(ledger: Ledger, id: string): boolean {
  return Object.values(ledger.invitations).some((invitation) =>
    participant(invitation, id)
    && (invitation.status === 'pending' || invitation.status === 'accepted'),
  );
}

function acceptance(
  s: LifeState, c: LifeCtx, key: string, invitation: Invitation,
): boolean {
  if (!eligible(s, c, invitation) || !affordable(c.balance, fee(invitation, c.id))) {
    return false;
  }
  const relation = familiarity(localState(s, key), invitation.from);
  const mood = c.mood === 'positive' ? 0.13
    : c.mood === 'negative' ? -0.25 : c.mood === 'tired' ? -0.18 : 0;
  const economy = c.balance < 40 ? -0.15 : c.balance >= 100 ? 0.06 : 0;
  const kindness = invitation.kind === 'flower' || invitation.kind === 'visit' ? 0.15 : 0;
  const chance = clamp(0.57 + relation / 250 + mood + economy + kindness, 0.08, 0.97);
  return random(`${invitation.id}:${c.id}:accept`) < chance;
}

function selectKind(s: LifeState, c: LifeCtx, peer: Presence): Kind | undefined {
  const minute = c.hour * 60 + c.minute;
  if (minute >= 630 && minute <= 655
    && !hasMeal(s, 'lunch') && !peer.seen.includes('lunch')) return 'lunch';
  if (minute >= 990 && minute <= 1015
    && !hasMeal(s, 'dinner') && !peer.seen.includes('dinner')) return 'dinner';
  if (c.healthEnabled && peer.healthEnabled && peer.sick) return 'visit';
  if (c.home && peer.home && sharesVirtualGame(s, c.day)
    && gameAsset(s, c.day) && gameAsset(s, c.day) === peer.game) return 'game';
  if (c.home && c.care && peer.home && peer.care && gameAsset(s, c.day)) return 'game';
  if (c.hour >= 12 && c.hour < 18) return 'flower';
  return undefined;
}

function expiry(kind: Kind, c: LifeCtx): number {
  const now = c.now.getTime();
  if (kind !== 'lunch' && kind !== 'dinner') return now + 15 * 60_000;
  const cutoff = kind === 'lunch' ? 660 : 1020;
  return now + (cutoff - c.hour * 60 - c.minute) * 60_000
    - c.now.getSeconds() * 1000 - c.now.getMilliseconds();
}

function proposal(
  s: LifeState, c: LifeCtx, key: string, ledger: Ledger,
): Invitation | undefined {
  const local = localState(s, key);
  const now = c.now.getTime();
  if (!enabled(c) || c.busy || counts(local, c.day).started >= 1
    || usedCount(local, c.day) >= 2 || occupied(ledger, c.id)
    || Object.keys(ledger.invitations).length >= MAX_INVITATIONS
    || (local && Object.keys(local.receipts).length >= MAX_RECEIPTS)) return undefined;

  const step = Math.floor(now / STEP);
  const candidates = Object.values(ledger.peers)
    .filter((peer) => peer.id !== c.id && online(peer, now) && !peer.busy
      && peer.city === c.city && peer.day === c.day && peer.used < 2
      && !occupied(ledger, peer.id))
    .map((peer) => ({ peer, kind: selectKind(s, c, peer) }))
    .filter((item): item is { peer: Presence; kind: Kind } => !!item.kind)
    .sort((a, b) => a.peer.id.localeCompare(b.peer.id));
  if (!candidates.length) return undefined;

  const weights = candidates.map((item) => 1 + familiarity(local, item.peer.id) / 20);
  let choice = random(`${c.id}:${c.day}:${step}:peer`)
    * weights.reduce((total, value) => total + value, 0);
  let index = 0;
  while (index < candidates.length - 1 && choice >= weights[index]) {
    choice -= weights[index++];
  }
  const { peer, kind } = candidates[index];
  const relation = familiarity(local, peer.id);
  const meal = kind === 'lunch' || kind === 'dinner';
  const mood = c.mood === 'positive' ? 0.11
    : c.mood === 'negative' ? -0.12 : c.mood === 'tired' ? -0.09 : 0;
  const economy = c.balance < 40 ? -0.08 : c.balance >= 100 ? 0.05 : 0;
  const chance = clamp(
    (meal ? 0.31 : 0.07) + relation / 500 + mood + economy, 0.01, 0.75,
  );
  if (random(`${c.id}:${c.day}:${step}:propose`) >= chance) return undefined;

  let treat = meal && affordable(c.balance, 36)
    && random(`${c.id}:${c.day}:${step}:treat`) < 0.2 + relation / 500;
  if (meal && !affordable(peer.balance, 18)) {
    if (!affordable(c.balance, 36)) return undefined;
    treat = true;
  }
  const invitation: Invitation = {
    id: randomUUID(), from: c.id, to: peer.id,
    fromName: short(c.name) || '同城伙伴', toName: peer.name,
    day: c.day, kind, treat, game: kind === 'game' ? gameAsset(s, c.day) : '',
    created: now, expires: expiry(kind, c), status: 'pending',
    finished: 0, reason: '', reserved: dict<boolean>(), acknowledged: dict<boolean>(),
  };
  invitation.reserved[c.id] = false;
  invitation.reserved[peer.id] = false;
  invitation.acknowledged[c.id] = false;
  invitation.acknowledged[peer.id] = false;
  return affordable(c.balance, fee(invitation, c.id))
    && affordable(peer.balance, fee(invitation, peer.id)) ? invitation : undefined;
}

function reconcile(
  s: LifeState, c: LifeCtx, key: string, ledger: Ledger,
): void {
  const now = c.now.getTime();
  for (const invitation of Object.values(ledger.invitations)) {
    if (invitation.status === 'success' || invitation.status === 'cancelled') continue;
    const from = ledger.peers[invitation.from];
    const to = ledger.peers[invitation.to];
    if (now >= invitation.expires) {
      cancel(invitation, '邀请过期', now);
    } else if (!online(from, now) || !online(to, now)) {
      cancel(invitation, '伙伴已离线或关闭社交', now);
    } else if (from.city !== to.city || from.day !== invitation.day
      || to.day !== invitation.day) {
      cancel(invitation, '城市或日期已变化', now);
    } else if (from.busy || to.busy) {
      cancel(invitation, '伙伴正在忙碌', now);
    } else if (invitation.kind === 'game'
      && (!from.home || !to.home || from.game !== invitation.game
        || (isVirtualGameTitle(invitation.game)
          ? to.game !== invitation.game
          : (!from.care || !to.care)))) {
      cancel(invitation, '暂时无法一起游戏', now);
    } else if (invitation.kind === 'visit' && (!to.healthEnabled || !to.sick)) {
      cancel(invitation, '当前无需探病', now);
    } else if (participant(invitation, c.id)) {
      if (!eligible(s, c, invitation)) {
        cancel(invitation, '当前状态不适合参加', now);
        continue;
      }
      const current = receipt(localState(s, key), invitation.id);
      if (current) {
        if (!sameInvitation(current.invitation, invitation)
          || current.amount !== fee(invitation, c.id) || current.status !== 'held') {
          cancel(invitation, '本机收据状态不一致', now);
          continue;
        }
        invitation.reserved[c.id] = true;
        if (invitation.to === c.id) invitation.status = 'accepted';
      } else if (invitation.reserved[c.id]) {
        cancel(invitation, '缺少本机预付收据', now);
      }
    }
  }
}

function respond(s: LifeState, c: LifeCtx, key: string, ledger: Ledger): void {
  const incoming = Object.values(ledger.invitations)
    .filter((invitation) => invitation.to === c.id && invitation.status === 'pending')
    .sort((a, b) => a.created - b.created || a.id.localeCompare(b.id));
  for (const invitation of incoming) {
    if (usedCount(localState(s, key), c.day) >= 2
      || Object.values(ledger.invitations).some((other) =>
        other.id !== invitation.id && participant(other, c.id)
        && (other.status === 'accepted'
          || (other.status === 'pending' && other.from === c.id)),
      )) {
      cancel(invitation, '今天已有安排', c.now.getTime());
    } else if (!acceptance(s, c, key, invitation)) {
      cancel(invitation, '对方婉拒了邀请', c.now.getTime());
    } else if (!reserve(s, c, key, invitation)) {
      cancel(invitation, '预付失败或余额不足', c.now.getTime());
    } else {
      invitation.reserved[c.id] = true;
      invitation.status = 'accepted';
    }
  }
}

function finishReady(ledger: Ledger, now: number): void {
  for (const invitation of Object.values(ledger.invitations)) {
    if (invitation.status !== 'accepted') continue;
    if (now >= invitation.expires) {
      cancel(invitation, '邀请过期', now);
    } else if (!online(ledger.peers[invitation.from], now)
      || !online(ledger.peers[invitation.to], now)) {
      cancel(invitation, '伙伴已离线或关闭社交', now);
    } else if (invitation.reserved[invitation.from] && invitation.reserved[invitation.to]) {
      invitation.status = 'success';
      invitation.finished = now;
    }
  }
}

function settle(
  s: LifeState, c: LifeCtx, key: string, ledger: Ledger,
): boolean {
  let changed = false;
  for (const id of Object.keys(localState(s, key)?.receipts ?? {})) {
    let current = receipt(localState(s, key), id);
    if (!current || !object(current.invitation) || !participant(current.invitation, c.id)) {
      continue;
    }
    const invitation = ledger.invitations[id];
    if (invitation && !sameInvitation(current.invitation, invitation)) continue;
    if (current.status === 'held') {
      if (invitation?.status === 'success') {
        applySuccess(s, c, key, invitation);
      } else if (invitation?.status === 'cancelled') {
        refund(s, c, key, id, invitation.reason || '邀请结束', invitation.finished);
      } else if (!invitation && c.now.getTime() >= current.invitation.expires) {
        refund(s, c, key, id, '未完成的邀请已过期', c.now.getTime());
      }
    }
    current = receipt(localState(s, key), id);
    if (invitation && current
      && ((invitation.status === 'success' && current.status === 'applied')
        || (invitation.status === 'cancelled' && current.status === 'refunded'))
      && !invitation.acknowledged[c.id]) {
      invitation.acknowledged[c.id] = true;
      changed = true;
    }
  }
  return changed;
}

export function advancePartners(s: LifeState, c: LifeCtx): void {
  const now = c.now instanceof Date ? c.now.getTime() : NaN;
  if (!finite(now) || now < 0 || !identifier(c.id) || walletFaults.has(c.id)
    || !dayKey(c.day) || typeof c.city !== 'string' || c.city.length > 256
    || !finite(c.balance) || !Number.isInteger(c.hour) || c.hour < 0 || c.hour > 23
    || !Number.isInteger(c.minute) || c.minute < 0 || c.minute > 59) return;
  const scope = scopeFor(c);
  if (!scope || (!enabled(c) && !localState(s, scope.key))) return;

  let unlock: (() => void) | undefined;
  try {
    mkdirSync(scope.directory, { recursive: true });
    unlock = acquireLock(scope.directory);
    if (!unlock) return;

    const path = join(scope.directory, 'room.json');
    const ledger = loadLedger(path);
    pruneLedger(ledger, now);
    const previous = ledger.peers[c.id];
    if (!previous && Object.keys(ledger.peers).length >= MAX_PEERS) return;
    const next = presence(s, c, scope.key);
    const stepDue = !previous || previous.step !== next.step;
    const stateChanged = !previous || previous.enabled !== next.enabled
      || previous.day !== next.day || previous.city !== next.city
      || previous.busy !== next.busy || previous.home !== next.home
      || previous.care !== next.care || previous.healthEnabled !== next.healthEnabled
      || previous.sick !== next.sick || previous.game !== next.game;
    if (stepDue || stateChanged) ledger.peers[c.id] = next;

    if (!enabled(c)) {
      for (const invitation of Object.values(ledger.invitations)) {
        if (participant(invitation, c.id)) cancel(invitation, '本机已关闭社交', now);
      }
    }

    reconcile(s, c, scope.key, ledger);
    if (enabled(c)) respond(s, c, scope.key, ledger);
    if (stepDue && enabled(c)) {
      const invitation = proposal(s, c, scope.key, ledger);
      if (invitation && reserve(s, c, scope.key, invitation)) {
        invitation.reserved[c.id] = true;
        ledger.invitations[invitation.id] = invitation;
      }
    }

    if (stepDue || stateChanged) ledger.peers[c.id] = presence(s, c, scope.key);
    finishReady(ledger, now);

    // The terminal decision must be durable before applying either side's effects.
    atomicJson(path, ledger);
    if (settle(s, c, scope.key, ledger)) {
      const refreshed = presence(s, c, scope.key);
      if (!stepDue && !stateChanged && previous) {
        refreshed.at = previous.at;
        refreshed.step = previous.step;
      }
      ledger.peers[c.id] = refreshed;
      atomicJson(path, ledger);
    }
  } catch {
    // Do not reinterpret corrupt or unavailable storage as an empty room.
    // Durable holds remain available for reconciliation after restart/reconnection.
  } finally {
    unlock?.();
  }
}

export function partnerView(s: LifeState, c: LifeCtx): any {
  const scope = scopeFor(c);
  const local = scope ? localState(s, scope.key) : undefined;
  const relations = dict<number>();
  if (local) {
    for (const [id, value] of Object.entries(local.relations).slice(0, MAX_PEERS)) {
      if (identifier(id) && finite(value)) relations[id] = clamp(value, 0, 100);
    }
  }
  const now = c.now instanceof Date ? c.now.getTime() : NaN;
  return {
    enabled: enabled(c),
    events: local ? local.events.filter((item) =>
      object(item) && typeof item.text === 'string'
      && typeof item.time === 'string' && finite(Date.parse(item.time)),
    ).map((item) => ({
      text: short(item.text, 300),
      time: item.time,
      kind: short(item.kind, 30),
      status: short(item.status, 30),
    })).sort((a, b) => b.time.localeCompare(a.time)).slice(0, 80) : [],
    active: local && finite(now) && finite(local.active.until)
      && local.active.until > now ? short(local.active.text, 300) : '',
    relations,
    gifts: local ? local.gifts.filter((item) =>
      object(item) && typeof item.name === 'string'
      && typeof item.from_name === 'string' && dayKey(item.day),
    ).slice(0, 64).map((item) => ({
      name: short(item.name), from_name: short(item.from_name), day: item.day,
    })) : [],
  };
}

export function partnerHint(s: LifeState, c: LifeCtx): string {
  if (!enabled(c)) return '自主社交已关闭';
  const scope = scopeFor(c);
  const local = scope ? localState(s, scope.key) : undefined;
  const now = c.now instanceof Date ? c.now.getTime() : NaN;
  if (local && finite(now) && finite(local.active.until) && local.active.until > now) {
    return short(local.active.text, 300);
  }
  if (walletFaults.has(c.id)) return '社交存档暂不可用，请重新加载后继续';
  if (heldCount(local, c.day) > 0) return '正在等待同城伙伴确认邀请';
  if (usedCount(local, c.day) >= 2) return '今天的同城活动已经安排满了';
  if (c.busy) return '先忙完当前的事情，再和同城伙伴见面';
  if (counts(local, c.day).started >= 1) return '今天已主动邀请过伙伴，仍可接受邀请';
  return '有空时会自主邀请同城伙伴，付费活动会保留至少10元';
}
