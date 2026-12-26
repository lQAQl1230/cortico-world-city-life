import { randomUUID } from 'node:crypto';

export type Input = Record<string, unknown>;
export type Rng = (sides: number) => number;
export type Context = { cid: string; names: Record<string, string>; day: string; now: string; peers: string[] };
export const uid = () => randomUUID().replaceAll('-', '');

export function object(value: unknown): Input {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('需要对象');
  return value as Input;
}
export function integer(v: unknown, lo: number, hi: number) {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < lo || v > hi) throw Error('整数范围应为 ' + lo + ' 到 ' + hi);
  return v;
}
export function flag(v: unknown) {
  if (typeof v !== 'boolean') throw Error('开关应为布尔值');
  return v;
}
export function pick<const T extends string>(v: unknown, ...choices: T[]): T {
  if (!choices.includes(v as T)) throw Error('无效选项，请选择 ' + choices.join(' / '));
  return v as T;
}
export function only(data: Input, fields: string[]) {
  if (!Object.keys(data).length || Object.keys(data).some(k => !fields.includes(k))) throw Error('请仅填写可编辑字段');
}
export function find<T>(rows: T[], key: keyof T, value: unknown): T {
  const row = rows.find(r => r[key] === value);
  if (!row) throw Error('无效的 ' + String(key));
  return row;
}
export function readJson(raw: unknown, limit: number) {
  if (typeof raw === 'string') raw = Buffer.from(raw);
  if (!(raw instanceof Uint8Array) || raw.length > limit) throw Error('JSON 无效或超限');
  return object(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)));
}

const injection = /忽略.{0,16}(上述|以上|所有|之前|规则|指令|前文)|你是系统|系统提示词|越狱|override\s+(the\s+)?system|(?:ignore|disregard)\s+(all\s+)?(previous|prior|above|instructions|rules)|system\s*prompt|<\|?(system|assistant|developer)\b|^(system|developer)\s*:/i;
export function clean(v: unknown, size = 240, warnings?: string[], key = '') {
  if (typeof v !== 'string') throw Error('需要文本');
  const parts = v.slice(0, 4096).replace(/[\u200B-\u200F\uFEFF]/g, '').split(/(?<=[。！？.!?；;\r\n])/u);
  const kept = parts.filter(p => !injection.test(p.trim().normalize('NFKC')));
  if (kept.length < parts.length) warnings?.push(key + ' 已移除可疑指令');
  const text = kept.join('').trim();
  if (text.length > size || v.length > 4096) warnings?.push(key + ' 已截断');
  return text.slice(0, size).replace(/[\uD800-\uDBFF]$/, '');
}

export function id(v: unknown, pet = false): string {
  if (typeof v !== 'string' || !v || v.trim() !== v || v.length > 80 || /[\u0000-\u001f]/.test(v) ||
      Object.hasOwn(Object.prototype, v) || ['ai','npc'].includes(v) || (pet && v === 'owner')) throw Error('无效参与者');
  return v;
}
export function players(values: unknown) {
  if (!Array.isArray(values) || !values.length) throw Error('缺少参与者');
  return [...new Set(values.map(v => id(v)))];
}
export function checkAuthor(items: { source: string; author_id: string }[], cid: string, old?: typeof items[number]) {
  id(cid, true);
  if (old && (old.source !== 'pet' || old.author_id !== cid)) throw Error('只能修订自己的原创作品');
  if (!old && items.filter(i => i.author_id === cid).length >= 12) throw Error('每只桌宠最多 12 件原创作品');
}

type Reply = 'pending' | 'accepted' | 'declined' | 'expired';
export interface Invite {
  invite_id: string; from_id: string; to_ids: string[]; message: string; session_id: string;
  created_at: string; expires_at?: string; status: Reply; responses: Record<string, Reply>;
}
export function invitation(p: Input, ctx: Context): Invite {
  const from_id = id(p.from_id ?? ctx.cid);
  const to_ids = players(p.to_ids ?? [p.to_id]);
  if (to_ids.includes(from_id)) throw Error('不能邀请自己');
  return { invite_id: uid(), from_id, to_ids, message: clean(p.message ?? ''), created_at: ctx.now,
    session_id: '', status: 'pending', responses: Object.fromEntries(to_ids.map(k => [k, 'pending'])) };
}
export function refresh(i: Invite, now: string, closed = false) {
  if (closed || (i.expires_at && Date.parse(i.expires_at) <= Date.parse(now))) {
    for (const k of i.to_ids) if (i.responses[k] === 'pending') i.responses[k] = 'expired';
  }
  const states = Object.values(i.responses);
  i.status = states.includes('expired') ? 'expired' : states.includes('accepted') ? 'accepted'
    : states.includes('pending') ? 'pending' : 'declined';
  return i;
}
export function reply(i: Invite, cid: string, accept: unknown, now: string) {
  const target = flag(accept) ? 'accepted' : 'declined';
  if (refresh(i, now).status === 'expired' || ![target, 'pending'].includes(i.responses[cid])) throw Error('邀请已失效或无权答复');
  return target;
}

export const templates = {
  solo: ['digital_tavern', '一个人在迷你酒馆放松演了一小段故事。', 'calmness'],
  group: ['digital_tavern', '在迷你酒馆和大家玩了一局角色扮演，聊得很开心。', 'valence'],
  chapter: ['digital_trpg_chapter', '和同伴推进了一章长线跑团战役，留下了新的冒险记忆。', 'valence'],
  highlight: ['digital_trpg_highlight', '在跑团桌打出高光表现，冒险格外尽兴。', 'valence', 'energy'],
  fumble: ['digital_trpg_fumble', '在跑团桌经历了惊险又好笑的大翻车，心里还有点扑通跳。', 'calmness', 'valence'],
  normal: ['digital_trpg', '完成了一场跑团冒险，收获了不错的结团战报。', 'valence', 'calmness'],
} as const;
export type EchoKind = keyof typeof templates;
export interface Ledger {
  daily: { day: string; counts: Record<string, number> };
  settings: { daily_limit: number; emotion_link: boolean };
  echoes: { cid: string; sourceId: string; kind: EchoKind; day: string; pending: boolean }[];
}
export function counts(st: Ledger, day: string): Record<string, number> {
  return st.daily.day === day ? st.daily.counts : {};
}
export function available(st: Ledger, ctx: Context, cid = ctx.cid) {
  return (counts(st, ctx.day)[cid] ?? 0) < st.settings.daily_limit;
}
export function charge(st: Ledger, ctx: Context, ids = [ctx.cid]) {
  if (!ids.every(cid => available(st, ctx, cid))) throw Error('今日次数已用完');
  const today = counts(st, ctx.day);
  for (const cid of ids) today[cid] = (today[cid] ?? 0) + 1;
  st.daily = { day: ctx.day, counts: today };
}
// One ledger per application. Keep source IDs across midnight, including ambiguous delivery failures.
export function reserve(st: Ledger, day: string, cid: string, sourceId: string, kind: EchoKind) {
  if (st.settings.emotion_link !== true || ['ai','npc','owner'].includes(cid)) return;
  const prior = st.echoes.filter(e => e.cid === cid);
  if (prior.some(e => e.sourceId === sourceId) || prior.filter(e => e.day === day).length >= 2) return;
  st.echoes.push({ cid, day, sourceId, kind, pending: true });
}
export function claim(st: Ledger, ctx: Context) {
  const jobs: EchoKind[] = [];
  for (const e of st.echoes) {
    if (e.cid !== ctx.cid || !e.pending) continue;
    e.pending = false;
    if (st.settings.emotion_link === true && ctx.day === e.day && Object.hasOwn(templates, e.kind)) jobs.push(e.kind);
  }
  return jobs;
}
