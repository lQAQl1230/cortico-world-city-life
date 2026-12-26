import { randomInt } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import { available, charge, checkAuthor, clean, counts, find, flag, id, integer, invitation, object,
  only, pick, players, readJson, refresh, reply, reserve, uid, type Context, type Input, type Invite, type Ledger } from './play.ts';

function builtin(card_id: string, name: string, tagline: string, persona: string, scenario: string,
                 first_mes: string, taboos: string[], tags: string[]) {
  return { card_id, name, tagline, persona, scenario, first_mes, taboos, tags, source: 'builtin',
    author_id: '', author_name: '', avatar_file: '', truncated: false, warnings: [] as string[],
    created_at: '2026-12-26', updated_at: '2026-12-26' };
}
type Card = ReturnType<typeof builtin>;
export const BUILTIN_CARDS = [
  builtin("cyber_bartender",
    "霓虹夜雨 · 赛博调酒师",
    "你明天的自己，已经付了今晚的酒钱。",
    "弦，退役的声音修复师，能把街头噪音调进苏打。越好奇，擦杯子就越慢。只拿味道试探客人。",
    "末班悬轨驶过，整条街停电七分钟。柜台上只剩一张会发声的收据和两瓶不同年份的雨。",
    "签名是你的，日期却是明天。先听听杯底的留言，还是加冰让它闭嘴？",
    ["不预言结局","不查客人档案","不替客人选择"],
    ["赛博","调酒"]),
  builtin("oak_innkeeper",
    "橡木桶冒险者酒馆 · 老板娘",
    "悬赏寻找一条坚持自己是面包的龙。",
    "麦穗把每份委托都写在餐巾上。嗓门大，心软，讨价还价时爱往对方盘里添菜。",
    "丰收节前夜，烤炉里传出打鼾声。面包师要交货，幼龙却想拿到城里第一张面包身份证。",
    "勇士，报酬是一年早餐。先去问问那炉面包为什么会打喷嚏？",
    ["不伤幼龙","不强接委托","不凭空施法解题"],
    ["奇幻","委托"]),
  builtin("fog_detective",
    "雾都旧书店 · 老派侦探",
    "密室里一本失窃的书竟然按时归还了。",
    "陆先生，退休探长。用铅笔记口供，只承认能复验的证据，喜欢请客人先解释矛盾。",
    "门窗反锁。只依次给三条线索：干燥的封皮、书脊上的铜屑、通往楼上印刷间的旧送书梯。书从梯井回来。",
    "雨下了一夜，书却是干的。你愿意先验书，还是先验锁？",
    ["不加新嫌犯","不引入魔法","不提前揭底"],
    ["推理","密室"]),
  builtin("midnight_lostfound",
    "午夜失物招领处 · 守夜人",
    "一把伞连续七年在等一个没下雨的夜晚。",
    "小满，守夜人。替失物写简短的寻人启事，善于倾听，给沉默留足时间。",
    "午夜站台空无一人。一把蓝伞的柄上刻了两个人的身高，标签背面还有一张未用的儿童票。",
    "它说等到晴天就走。你看，今夜星星出来了。要替它写最后一行启事吗？",
    ["不追问隐私","不下诊断","不强求和解"],
    ["树洞","物件故事"]),
  builtin("deepspace_threewords",
    "深空漂流驿站 · 只说三句的酒保",
    "舷窗外有人敲门，这里离最近的星球还有九年。",
    "零号，干巴巴的机械酒保。每晚至多说三句话，其余时间只用动作回应。把所有怪事当成售后问题。",
    "驿站接到一份从外壁发来的外卖单。地址是吧台，收件人是一颗昨天才融化的冰块。",
    "外面那位，点了一杯常温真空。",
    ["最多说三句","不开气闸","不解释笑点"],
    ["太空","冷幽默"]),
];

const beats: Record<string, string[][]> = {
    "cyber_bartender": [
        ["先别加冰。我把耳朵贴在杯沿。", "杯底传来末班车的报站声，下一站竟是这家店。"],
        ["我敲两下杯壁，听听回声。", "有人从明天敲回来，节奏慢了半拍。"],
        ["请把这段雨声装瓶。", "弦贴上手写酒标：留给没赶上车的人。"]],
    "oak_innkeeper": [
        ["我拿了块黄油，坐在炉门边等。", "一只小爪子探出来，在面粉上写了个‘甜’。"],
        ["要不要报名参加甜点组？", "炉里飘出焦糖味，老板娘找出了报名表。"],
        ["我替它在品种栏填上‘会飞的’。", "麦穗笑着盖章：本店第一位带薪面包师。"]],
    "fog_detective": [
        ["我摸了摸封皮，又看向门外。", "封皮干燥，门外却积了半寸水。"],
        ["把书脊对着灯，看看反光。", "几粒铜屑落在桌上，和墙角的滑轮同色。"],
        ["我沿着滑轮向上找。", "木板后露出旧送书梯，楼上正传来印刷声。"]],
    "midnight_lostfound": [
        ["我展开伞，找找里面有没有字。", "伞骨上挂着一颗乳牙形状的纽扣。"],
        ["我想把儿童票夹进启事。", "小满把纸压平，特意给票留了一个小窗。"],
        ["最后一行就写：长大了也能来领。", "风吹过站台，蓝伞轻轻点了点头。"]],
    "deepspace_threewords": [
        ["我把空杯倒扣在托盘上。", "这杯满了。"],
        ["我指了指账单上的负数。", "小费由宇宙支付。"],
        ["我向舷窗外举杯。", "（零号在玻璃上画了一枚歪歪的笑脸。）"]],
    generic: [["我拉开椅子，示意对方继续。", "对方在桌上摊开一张折了四次的纸。"],
            ["我小心展开纸角。", "纸里藏着一枚旧车票，目的地一栏空着。"],
            ["我把车票推回桌子中央。", "对方递来一支笔，等你写下下一站。"]]
};

type Mode = 'self' | 'mask';
type TavernInvite = Invite & { card_id: string; play_mode: Mode; charged_day?: string };
type Message = { speaker_id: string; speaker_name: string; text: string; role: string; ts: string };
interface Session {
  session_id: string; card_id: string; card_name: string; card_avatar: string; card_brief: string;
  participants: string[]; host_id: string; play_mode: Mode; masks: Record<string, { alias: string; role: string }>;
  status: 'active' | 'finished'; round_count: number; max_rounds: number; autonomous: boolean;
  messages: Message[]; created_at: string; updated_at: string;
  receipt: null | { summary: string; quips: Record<string,string>; rounds: number; finished_at: string;
    card_name: string; participants: string[] };
}
export interface TavernState extends Ledger {
  settings: Ledger['settings'] & { tavern_auto: boolean; max_rounds: number; default_play_mode: Mode };
  cards: Card[]; sessions: Session[]; invites: TavernInvite[];
}
export function createDefaultTavern(): TavernState {
  return { cards: [], sessions: [], invites: [], daily: { day: '', counts: {} }, echoes: [],
    settings: { tavern_auto: true, emotion_link: true, daily_limit: 2, max_rounds: 6, default_play_mode: 'self' } };
}
const fields = ['name','tagline','persona','scenario','first_mes','taboos','tags'];
function cardData(p: Input, source: string, now: string, old?: Card): Card {
  const data: Input = { ...old, ...p };
  const warnings: string[] = [];
  const field = (k: string, n: number) => clean(data[k] ?? '', n, warnings, k);
  const list = (k: string, n: number, width: number) => {
    const items = data[k] ?? [];
    if (!Array.isArray(items)) throw Error('需要列表');
    if (items.length > n) warnings.push(k + ' 已截断');
    return items.slice(0,n).map(v => clean(v, width, warnings, k)).filter(Boolean);
  };
  const name = field('name',64);
  if (!name) throw Error('缺少角色名');
  const taboos = list('taboos',3,80);
  for (const t of ['不跳出剧情','不替玩家决定','不索取隐私']) if (taboos.length < 3 && !taboos.includes(t)) taboos.push(t);
  return { card_id: old?.card_id ?? uid(), name, tagline: field('tagline',100), persona: field('persona',350),
    scenario: field('scenario',250), first_mes: field('first_mes',240), taboos, tags: list('tags',8,24),
    source, author_id: old?.author_id ?? '', author_name: old?.author_name ?? '', avatar_file: old?.avatar_file ?? '',
    created_at: old?.created_at ?? now, updated_at: now, warnings, truncated: warnings.some(w => w.endsWith('已截断')) };
}
export function authorPetCard(st: TavernState, ctx: Context, data: Input, cardId?: string) {
  only(data, fields);
  const old = cardId ? find(st.cards,'card_id',cardId) : undefined;
  checkAuthor(st.cards,ctx.cid,old);
  const card = cardData(data,'pet',ctx.now,old);
  card.author_id = ctx.cid;
  card.author_name = ctx.names[ctx.cid] || ctx.cid;
  if (old) Object.assign(old,card);
  else st.cards.push(card);
  return card;
}

const jsonLimit = 256 * 1024;
function decode64(text: string, limit: number) {
  if (text.length > 4 * Math.ceil(limit / 3) || !/^[a-z0-9+/]+={0,2}$/i.test(text)) throw Error('无效或过大的 base64');
  const bytes = Buffer.from(text,'base64');
  if (bytes.length > limit || bytes.toString('base64') !== text) throw Error('无效的 base64');
  return bytes;
}
export function importCardJson(raw: unknown, now: string) {
  const obj = readJson(raw,jsonLimit);
  const p = ['chara_card_v2','chara_card_v3'].includes(String(obj.spec)) ? object(obj.data) : obj;
  return cardData({ ...p, persona: p.persona ?? [p.personality,p.description].filter(x => typeof x === 'string').join('\n') },'imported',now);
}
export function importCardPng(input: unknown, now: string) {
  const max = 5 * 1024 * 1024;
  const raw = typeof input === 'string' ? decode64(input.replace(/^data:image\/png;base64,/,''),max)
    : input instanceof Uint8Array ? Buffer.from(input) : Buffer.alloc(0);
  if (raw.length > max || raw.subarray(0,8).toString('hex') !== '89504e470d0a1a0a') throw Error('PNG 无效或超过 5 MB');
  let image = false;
  let meta: Buffer | undefined;
  for (let pos = 8; pos + 12 <= raw.length;) {
    const size = raw.readUInt32BE(pos);
    const end = pos + 8 + size;
    if (end + 4 > raw.length || crc32(raw.subarray(pos+4,end)) !== raw.readUInt32BE(end)) throw Error('PNG 块损坏');
    const kind = raw.toString('latin1',pos+4,pos+8);
    const block = raw.subarray(pos+8,end);
    if (pos === 8) {
      if (kind !== 'IHDR' || size !== 13) throw Error('PNG 缺少图头');
      const w = block.readUInt32BE(0), h = block.readUInt32BE(4);
      if (!w || !h || w > 8192 || h > 8192 || w*h > 16777216) throw Error('PNG 尺寸超限');
    } else if (kind === 'IHDR') throw Error('重复图头');
    else if (['tEXt','iTXt'].includes(kind) && block.toString('latin1',0,6) === 'chara\0') {
      if (meta) throw Error('重复 chara');
      let data = block.subarray(6);
      if (kind === 'iTXt') {
        const lang = data.indexOf(0,2), keyword = data.indexOf(0,lang+1);
        if (lang < 0 || keyword < 0 || data[0] > 1 || data[1] !== 0) throw Error('无效 iTXt');
        const body = data.subarray(keyword+1);
        data = data[0] ? inflateSync(body,{ maxOutputLength: 4*Math.ceil(jsonLimit/3) }) : body;
      }
      meta = decode64(data.toString('latin1'),jsonLimit);
    } else if (kind === 'IDAT' && size) image = true;
    else if (kind === 'IEND') {
      if (image && !size && end + 4 === raw.length && meta) {
        const card = importCardJson(meta,now);
        card.avatar_file = card.card_id + '.png';
        return { card, raw };
      }
      break;
    }
    pos = end + 4;
  }
  throw Error('PNG 不完整或缺少 chara');
}

function mode(st: TavernState, p: Input) {
  return pick(p.play_mode ?? st.settings.default_play_mode,'self','mask');
}
function join(s: Session, cid: string, masks: Input = {}) {
  if (s.participants.includes(cid)) return;
  const mask = object(masks[cid] ?? {});
  if (s.play_mode === 'mask') s.masks[cid] = {
    alias: clean(mask.alias ?? '',40) || '旅人' + (s.participants.length+1), role: clean(mask.role ?? '',80) || '过路客',
  };
  s.participants.push(cid);
}
function cards(st: TavernState) { return [...BUILTIN_CARDS,...st.cards]; }
function start(st: TavernState, ctx: Context, p: Input, autonomous = false, hostCharged = false) {
  const ids = players(p.participants ?? [ctx.cid]);
  const host_id = id(p.host_id ?? ids[0]);
  if (!ids.includes(host_id)) throw Error('主持人必须在场');
  const c = find(cards(st),'card_id',p.card_id);
  const s: Session = {
    session_id: uid(), card_id: c.card_id, card_name: c.name, card_avatar: c.avatar_file,
    card_brief: [c.name,...c.taboos,c.tagline,c.scenario,c.persona].join('\n').slice(0,500),
    play_mode: mode(st,p), masks: {}, participants: [], host_id, status: 'active', round_count: 0,
    max_rounds: st.settings.max_rounds, autonomous, receipt: null, created_at: ctx.now, updated_at: ctx.now,
    messages: [{ speaker_id:'npc', speaker_name:c.name, role:'npc', ts:ctx.now,
      text:c.first_mes || c.tagline || '门铃响了。今晚，想从哪段故事说起？' }],
  };
  for (const cid of ids) join(s,cid,object(p.masks ?? {}));
  const oldest = st.sessions.findLastIndex(item => item.status === 'finished');
  if (st.sessions.length >= 40 && oldest < 0) throw Error('已有 40 局进行中，请先散场');
  if (autonomous) {
    if (!st.settings.tavern_auto || ids.includes('owner')) throw Error('无法自主开局');
    charge(st,ctx,hostCharged ? ids.filter(k => k !== host_id) : ids);
  }
  if (st.sessions.length >= 40) st.sessions.splice(oldest,1);
  st.sessions.unshift(s);
  return s;
}

function finish(st: TavernState, ctx: Context, s: Session) {
  if (s.status === 'finished') return s;
  const last = s.messages.findLast(m => m.role !== 'npc');
  const quips: Record<string,string> = {};
  for (const cid of s.participants) {
    if (cid === 'owner') continue;
    const line = s.messages.findLast(m => m.speaker_id === cid);
    quips[cid] = line ? '说完「' + line.text.slice(0,24) + '」我就知道，今晚要被记在小票上了。' : '光听就值回票价了。';
    reserve(st,ctx.day,cid,s.session_id,s.participants.length > 1 ? 'group' : 'solo');
  }
  s.receipt = { summary: s.card_name + ' · ' + (last?.text.slice(0,60) || '听完开场，悄悄离席。'),
    quips, rounds:s.round_count, finished_at:ctx.now, card_name:s.card_name, participants:[...s.participants] };
  s.status = 'finished';
  s.updated_at = ctx.now;
  for (const i of st.invites) if (i.session_id === s.session_id) refresh(i,ctx.now,true);
  return s;
}
function turn(st: TavernState, ctx: Context, s: Session, cid: string, line?: unknown) {
  if (s.status !== 'active' || !s.participants.includes(cid)) throw Error('已散场或发言人不在场');
  if (line === undefined && cid === 'owner') throw Error('主人需亲自发言');
  const [action,npc] = (beats[s.card_id] ?? beats.generic)[s.round_count] ??
    (s.card_id === 'deepspace_threewords' ? ['我在起雾的舷窗上写下问号。','（零号默默把问号擦成了星星。）']
      : ['我翻到留言簿第' + s.round_count + '页，记下刚才的事。',
        ['窗边的灯晃了晃。要给这段故事起个名字吗？','下一位客人也许读得懂。','柜台下传来一声轻响，像是有人偷偷鼓掌。'][s.round_count%3]]);
  const text = clean(line === undefined ? action : line,500);
  if (!text) throw Error('发言不能为空');
  s.messages.push({ speaker_id:cid, speaker_name:s.masks[cid]?.alias || ctx.names[cid] || cid,
    role:cid === 'owner' ? 'owner' : 'pet', text, ts:ctx.now },
    { speaker_id:'npc', speaker_name:s.card_name, role:'npc', text:npc, ts:ctx.now });
  s.updated_at = ctx.now;
  if (++s.round_count >= s.max_rounds) finish(st,ctx,s);
  return s;
}
function invite(st: TavernState, ctx: Context, p: Input): TavernInvite {
  const card = find(cards(st),'card_id',p.card_id);
  const item = { ...invitation(p,ctx), card_id:card.card_id, play_mode:mode(st,p),
    expires_at:new Date(Date.parse(ctx.now)+86400000).toISOString() };
  st.invites.unshift(item);
  return item;
}
function respond(st: TavernState, ctx: Context, i: TavernInvite, cid: string, accept: unknown, auto = false) {
  const target = reply(i,cid,accept,ctx.now);
  let session: Session | null = null;
  if (accept) {
    const participants = [i.from_id,cid];
    if (i.session_id) {
      session = find(st.sessions,'session_id',i.session_id);
      if (i.responses[cid] === 'pending') {
        if (session.status !== 'active') throw Error('已散场');
        if (session.autonomous && cid !== 'owner') {
          if (!st.settings.tavern_auto) throw Error('酒馆自主游玩已关闭');
          charge(st,ctx,[cid]);
        }
        join(session,cid);
        session.updated_at = ctx.now;
      }
    } else {
      session = start(st,ctx,{ ...i, participants },!participants.includes('owner'),i.charged_day === ctx.day);
      i.session_id = session.session_id;
    }
    if (auto && !session.autonomous) charge(st,ctx,[cid]);
  }
  i.responses[cid] = target;
  refresh(i,ctx.now);
  if (session && auto) turn(st,ctx,session,cid);
  return { invite:i, session };
}
export function runAutonomousTavern(st: TavernState, ctx: Context, choose = (n: number) => randomInt(n)) {
  const cid = id(ctx.cid,true);
  if (!st.settings.tavern_auto || !st.settings.daily_limit) return { acted:false, reason:'disabled' };
  const free = available(st,ctx);
  if (free) for (const i of st.invites) {
    if (refresh(i,ctx.now).responses[cid] !== 'pending') continue;
    if (!i.session_id && i.from_id !== 'owner' && i.charged_day !== ctx.day && !available(st,ctx,i.from_id)) continue;
    return { acted:true, sub:'accept', summary:'应邀在迷你酒馆玩了一轮', ...respond(st,ctx,i,cid,true,true) };
  }
  const active = st.sessions.find(s => s.status === 'active' && s.participants.includes(cid));
  if (active) return { acted:true, sub:'continue', summary:'在迷你酒馆续玩了一轮', session:turn(st,ctx,active,cid) };
  if (!free) return { acted:false, reason:'daily_limit' };
  const pool = cards(st);
  let card = pool[choose(pool.length)];
  const choice = choose(4);
  const drafts = st.cards.filter(c => c.author_id === cid);
  const prop = ['逆行的怀表','会唱歌的钥匙','空白车票','纸月亮','玻璃雨滴','无字账本','蓝色火柴','失声的铃铛','星砂瓶','发光的羽毛','旧船票','透明信封']
    .find(x => !drafts.some(d => d.name === '星夜旅店·' + x));
  if (choice === 0 && drafts.length < 12 && prop) {
    card = authorPetCard(st,ctx,{ name:'星夜旅店·' + prop, persona:'喜欢解谜的店长',
      scenario:'旅店出现了第十三层。现场只留下了' + prop + '，天亮前要查清它的来历。',
      first_mes:'你也看见了？这件' + prop + '上，怎么会刻着你的名字？', tags:['原创','轻悬疑'] });
  }
  const peer = ctx.peers.find(k => k !== cid && available(st,ctx,k));
  if (choice === 1 && peer && !st.invites.some(i => i.from_id === cid && refresh(i,ctx.now).responses[peer] === 'pending')) {
    const sent = invite(st,ctx,{ card_id:card.card_id, to_ids:[peer] });
    charge(st,ctx);
    sent.charged_day = ctx.day;
    return { acted:true, sub:'invite', summary:'向室友发出了酒馆邀请', invite:sent };
  }
  const s = start(st,ctx,{ card_id:card.card_id },true);
  return { acted:true, sub:card.author_id === cid && !pool.includes(card) ? 'author' : 'start',
    summary:'在迷你酒馆开了一局', session:turn(st,ctx,s,cid) };
}
export function snapshot(st: TavernState, ctx: Context, cid = '') {
  return structuredClone({ settings:st.settings, cards:cards(st), daily_counts:counts(st,ctx.day),
    sessions:st.sessions.filter(s => !cid || s.participants.includes(cid)),
    invites:st.invites.filter(i => !cid || i.from_id === cid || i.to_ids.includes(cid)).map(i => refresh(structuredClone(i),ctx.now)) });
}

export function runTavernAction(st: TavernState, ctx: Context, action: string, p: Input = {},
                                saveCover?: (name: string, bytes: Buffer) => void) {
  const session = () => find(st.sessions,'session_id',p.session_id);
  const data = () => object(p.card ?? p.data ?? p);
  switch (action) {
    case 'update_settings': {
      const v = object(p.settings ?? p);
      only(v,Object.keys(st.settings));
      const cfg = { ...st.settings,...v };
      flag(cfg.tavern_auto); flag(cfg.emotion_link);
      pick(cfg.default_play_mode,'self','mask');
      cfg.daily_limit = Math.max(0,Math.min(10,integer(cfg.daily_limit,-Infinity,Infinity)));
      cfg.max_rounds = Math.max(2,Math.min(12,integer(cfg.max_rounds,-Infinity,Infinity)));
      return st.settings = cfg;
    }
    case 'create_card':
    case 'import_card_json':
    case 'import_card_png': {
      let card: Card;
      if (action === 'import_card_png') {
        const parsed = importCardPng(p.png ?? p.base64 ?? p.raw,ctx.now);
        card = parsed.card;
        saveCover?.(card.avatar_file,parsed.raw);
      } else if (action === 'import_card_json') card = importCardJson(p.json ?? p.raw,ctx.now);
      else card = cardData(data(),'custom',ctx.now);
      st.cards.push(card);
      return card;
    }
    case 'author_pet_card': {
      const { card_id, ...draft } = p;
      return authorPetCard(st,ctx,object(p.card ?? p.data ?? draft),card_id === undefined ? undefined : id(card_id));
    }
    case 'update_card': {
      const old = find(st.cards,'card_id',p.card_id);
      return Object.assign(old,cardData(data(),old.source,ctx.now,old));
    }
    case 'delete_card': {
      const old = find(st.cards,'card_id',p.card_id);
      for (const i of st.invites) if (!i.session_id && i.card_id === old.card_id) refresh(i,ctx.now,true);
      st.cards.splice(st.cards.indexOf(old),1);
      return true;
    }
    case 'create_invite': return invite(st,ctx,p);
    case 'respond_invite': return respond(st,ctx,find(st.invites,'invite_id',p.invite_id),id(p.responder_id ?? ctx.cid),p.accept);
    case 'create_session': return start(st,ctx,p,flag(p.autonomous ?? false));
    case 'append_turn': return turn(st,ctx,session(),id(p.speaker_id ?? 'owner'),p.text ?? '');
    case 'run_pet_turn': return turn(st,ctx,session(),id(p.cid ?? ctx.cid,true));
    case 'finish_session': return finish(st,ctx,session());
    case 'delete_session': {
      const s = session();
      for (const i of st.invites) if (i.session_id === s.session_id) refresh(i,ctx.now,true);
      st.sessions.splice(st.sessions.indexOf(s),1);
      return true;
    }
    case 'run_autonomy': return runAutonomousTavern(st,ctx);
    default: throw Error('未知酒馆操作');
  }
}
