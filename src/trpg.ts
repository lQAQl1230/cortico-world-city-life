import { randomInt } from 'node:crypto';
import { available, charge, checkAuthor, clean, counts, find, flag, id, integer, invitation, object,
  only, pick, players, readJson, refresh, reply, reserve, uid, type Context, type Input, type Invite, type Ledger, type Rng } from './play.ts';

const skills = { coc:['observe','library','persuade','athletics','will'], dnd:['str','dex','wis','cha'] };
type Rule = keyof typeof skills;
type Mode = 'oneshot' | 'campaign';
type Sheet = { name:string; hp:number; max_hp:number; san?:number; max_san?:number; luck?:number;
  skills?:Record<string,number>; str?:number; dex?:number; wis?:number; cha?:number };
const preset: Record<string, number[]> = {
  owner:[60,60,60,60,60,60,14,14,14,14], hajimi:[55,40,90,25,50,90,8,14,12,18],
  dafeiyu:[85,90,30,45,55,55,12,14,17,9], gpt:[90,75,35,30,90,50,9,12,18,10], mang:[85,90,25,25,55,65,8,15,17,8],
};
function sheet(ctx: Context, cid: string, rule: Rule, data: Input = {}) {
  const values = preset[cid] ?? preset.owner;
  const card: Sheet = { name:ctx.names[cid] || cid, hp:12, max_hp:12 };
  if (rule === 'coc') {
    card.san = card.max_san = 60;
    card.luck = values[5];
    card.skills = Object.fromEntries(skills.coc.map((k,i) => [k,values[i]]));
  } else [card.str,card.dex,card.wis,card.cha] = values.slice(6);
  for (const [k,v] of Object.entries(data)) {
    if (!Object.hasOwn(card,k)) throw Error('无效属性');
    if (k === 'name') card.name = clean(v,32) || card.name;
    else if (k === 'skills') {
      for (const [key,value] of Object.entries(object(v))) card.skills![pick(key,...skills.coc)] = integer(value,1,100);
    } else Object.assign(card,{ [k]:integer(v,1,skills.dnd.includes(k) ? 20 : 100) });
  }
  card.hp = Math.min(card.hp,card.max_hp);
  if (card.san) card.san = Math.min(card.san,card.max_san!);
  return card;
}
function required(v: unknown, n: number) {
  const text = clean(v ?? '',n);
  if (!text) throw Error('缺少标题或内容');
  return text;
}
function difficulty(rule: Rule, value: unknown) {
  return rule === 'coc' ? integer(value ?? 0,-100,100) : integer(value ?? 12,1,40);
}
function moduleData(p: Input, source: string, module_id = uid(), author_id = '', author_name = '') {
  const ruleset = pick(p.ruleset ?? 'coc','coc','dnd');
  const recommended_mode = pick(p.recommended_mode ?? 'oneshot','oneshot','campaign');
  const tags = p.tags ?? [];
  if (!Array.isArray(tags)) throw Error('标签应为列表');
  if (!Array.isArray(p.acts) || p.acts.length < 3 || p.acts.length > 5) throw Error('需要 3 到 5 幕');
  if (!Array.isArray(p.clues) || !p.clues.length || p.clues.length > 16) throw Error('需要 1 到 16 条线索');
  const acts = p.acts.map(v => {
    const a = object(v);
    return { title:required(a.title,64), scene:required(a.scene,400),
      suggested_skill:pick(a.suggested_skill ?? skills[ruleset][0],...skills[ruleset]), dc_or_mod:difficulty(ruleset,a.dc_or_mod) };
  });
  const keys = new Set<string>();
  const clues = p.clues.map((v,i) => {
    const c = object(v), clue_id = c.clue_id ?? 'c' + (i+1);
    if (typeof clue_id !== 'string' || !/^[\p{L}\p{N}_-]{1,64}$/u.test(clue_id) || keys.has(clue_id)) throw Error('线索编号无效或重复');
    keys.add(clue_id);
    return { clue_id, title:required(c.title,64), detail:required(c.detail,400), misleading:c.misleading === true };
  });
  return { module_id, source, author_id, author_name, name:required(p.name,64), ruleset, recommended_mode,
    tagline:clean(p.tagline ?? '',100), hook:clean(p.hook ?? '',300), opening:clean(p.opening ?? '',400),
    acts, clues, tags:tags.slice(0,8).map(t => clean(t,24)).filter(Boolean) };
}
export const BUILTIN_MODULES = [
  moduleData({ name:'合租屋断电怪谈', ruleset:'coc', recommended_mode:'oneshot',
    tagline:'停电后，多了一户人家。', hook:'查清谁在替全楼交电费。', opening:'冰箱熄了，门铃却响了。门外有人喊：五号房，签收！', tags:["日常","怪谈"],
    acts:[
      { title:'黑楼道', scene:'四扇门下，漏出五道光。', suggested_skill:'observe', dc_or_mod:10 },
      { title:'旧账本', scene:'门房的缴费簿每页都粘着糖纸。', suggested_skill:'library', dc_or_mod:0 },
      { title:'认领失物', scene:'对讲机那头的小孩问，你还记得我的名字吗？', suggested_skill:'persuade', dc_or_mod:-5 },
    ],
    clues:[
      { title:'第五道光', detail:'光来自踢脚线上的玩具屋。' },
      { title:'收据', detail:'付款人写着小满。' },
      { title:'糖纸', detail:'背面写着搬家时忘带我的家。' },
      { title:'开关', detail:'喊小满，玩具屋亮起，全楼复电。' },
    ],
  },'builtin','power_outage'),
  moduleData({ name:'闭馆之后', ruleset:'coc', recommended_mode:'oneshot',
    tagline:'没人借的书自己走回书架。', hook:'天亮前替它找到读者。', opening:'闭馆铃后，地板上响起书页拍地的声音。', tags:["图书馆","温情"],
    acts:[
      { title:'纸脚印', scene:'灰尘里有一排小小的页码。', suggested_skill:'observe', dc_or_mod:5 },
      { title:'空白索引', scene:'目录柜里只剩一张未寄的明信片。', suggested_skill:'library', dc_or_mod:0 },
      { title:'最后一页', scene:'阅览室的椅子拉开了，等你读完结尾。', suggested_skill:'will', dc_or_mod:-5 },
    ],
    clues:[
      { title:'倒序', detail:'页码从末页倒数到七。' },
      { title:'七号桌', detail:'桌下刻着盲文。' },
      { title:'借阅证', detail:'读者是每晚来听故事的导盲犬。' },
      { title:'晚安', detail:'念完最后一句，书在狗窝睡着了。' },
    ],
  },'builtin','after_closing'),
  moduleData({ name:'银龙档案馆的误导卷宗', ruleset:'coc', recommended_mode:'campaign',
    tagline:'一份明天才会签署的口供。', hook:'替银龙复核失火案。', opening:'馆长摊开一份焦黑的证词，落款是你的笔迹。', tags:["悬疑","辨伪"],
    acts:[
      { title:'封印', scene:'蜡印里嵌着鳞片。', suggested_skill:'observe', dc_or_mod:5 },
      { title:'校时', scene:'钟塔与卷宗日期矛盾。', suggested_skill:'library', dc_or_mod:-5 },
      { title:'交叉询问', scene:'镜中的证人只肯倒着说话。', suggested_skill:'persuade', dc_or_mod:0 },
      { title:'逆火', scene:'倒流的火焰逼近原件。', suggested_skill:'will', dc_or_mod:-10 },
    ],
    clues:[
      { title:'口供', detail:'银龙午夜纵火，证人亲眼所见。', misleading:true },
      { title:'停钟', detail:'午夜前钟塔已沉入湖底。' },
      { title:'镜字', detail:'反读口供可见银龙在救火。' },
      { title:'水印', detail:'伪件来自湖底印坊。' },
      { title:'航图', detail:'沿月光下潜，可追查印坊主人。' },
    ],
  },'builtin','silver_archive'),
  moduleData({ name:'星陨遗迹的低语委托', ruleset:'dnd', recommended_mode:'campaign',
    tagline:'坠星悬赏找回自己的声音。', hook:'在潮汐淹没遗迹前归还星核。', opening:'一枚银币在掌中开口：带我回天上。', tags:["奇幻","探索"],
    acts:[
      { title:'断桥', scene:'浮石随潮水翻转。', suggested_skill:'dex', dc_or_mod:11 },
      { title:'守门人', scene:'石像索要一句真话。', suggested_skill:'cha', dc_or_mod:13 },
      { title:'逆转星盘', scene:'齿轮被珊瑚卡死。', suggested_skill:'str', dc_or_mod:14 },
      { title:'听潮', scene:'星核唱出两种旋律。', suggested_skill:'wis', dc_or_mod:15 },
    ],
    clues:[
      { title:'刻度', detail:'每第三声浪退一步。' },
      { title:'誓言', detail:'守门人曾是领航员。' },
      { title:'星槽', detail:'银币恰好嵌入北极星。' },
      { title:'和声', detail:'低声部指向沉没的第二座塔。' },
    ],
  },'builtin','starfall_ruins'),
];

type Module = ReturnType<typeof moduleData>;
type Check = ReturnType<typeof resolveCheck> & { player_id:string; turn:number; act:number; chapter:number; excerpt:string };
type Host = { kp_mode:'owner'|'ai'|'pet'; kp_id:string };
type TrpgInvite = Invite & Host & { campaign_mode:Mode; module_id:string };
interface Session extends Host {
  session_id:string; module_id:string; module:Module; participants:string[]; sheets:Record<string,Sheet>;
  ruleset:Rule; campaign_mode:Mode; revision:number; max_rounds:number; chapter:number; chapters:Input[];
  chapter_start:number; act:number; round_count:number; phase:string; status:'active'|'finished';
  paused:boolean; autonomous:boolean; messages:Input[]; audit_log:Check[]; clues:Module['clues'];
  created_at:string; updated_at:string; finished_at?:string; report:Input|null;
}
export interface TrpgState extends Ledger {
  settings: Ledger['settings'] & { trpg_auto:boolean; default_oneshot_rounds:number };
  modules:Module[]; sessions:Session[]; invites:TrpgInvite[];
}
export function createDefaultTrpg(): TrpgState {
  return { settings:{ trpg_auto:true, daily_limit:2, emotion_link:true, default_oneshot_rounds:8 },
    daily:{ day:'', counts:{} }, echoes:[], modules:[], sessions:[], invites:[] };
}
const modules = (st: TrpgState) => [...BUILTIN_MODULES,...st.modules];
export function authorPetModule(st: TrpgState, ctx: Context, data: Input, moduleId?: string) {
  only(data,['name','ruleset','recommended_mode','tagline','hook','opening','acts','clues','tags']);
  const old = moduleId ? find(st.modules,'module_id',moduleId) : undefined;
  checkAuthor(st.modules,ctx.cid,old);
  const item = moduleData({ ...old,...data },'pet',moduleId,ctx.cid,ctx.names[ctx.cid] || ctx.cid);
  if (old) Object.assign(old,item);
  else st.modules.unshift(item);
  return item;
}
const labels = { crit_success:'大成功', hard_success:'困难成功', success:'成功', fail:'失败', crit_fail:'大失败' };
// A test RNG follows randomInt(max), with an exclusive upper bound. Never take it from RPC data.
export function resolveCheck(rule: Rule, card: Sheet, skill: string, diff?: unknown, rng: Rng = randomInt) {
  pick(rule,'coc','dnd');
  pick(skill,...skills[rule]);
  const coc = rule === 'coc', sides = coc ? 100 : 20;
  const value = difficulty(rule,diff);
  const mod = coc ? value : Math.floor((integer(card[skill as keyof Sheet],1,20)-10)/2);
  const target = coc ? Math.max(1,Math.min(100,integer(card.skills?.[skill],1,100)+mod)) : null;
  const dc = coc ? null : value;
  const roll = 1 + integer(rng(sides),0,sides-1);
  const total = coc ? roll : roll+mod;
  const grade = target !== null
    ? roll <= 5 ? 'crit_success' : roll >= 96 ? 'crit_fail' : roll <= target/2 ? 'hard_success' : roll <= target ? 'success' : 'fail'
    : roll === 20 ? 'crit_success' : roll === 1 ? 'crit_fail' : total >= value+5 ? 'hard_success' : total >= value ? 'success' : 'fail';
  const bad = grade === 'crit_fail';
  return { audit_id:uid(), ruleset:rule, expr:coc ? '1d100' : '1d20' + (mod >= 0 ? '+' : '') + mod,
    roll, mod, total, target, dc, skill, grade, label:!coc && grade === 'hard_success' ? '精彩成功' : labels[grade],
    hp_delta:bad && card.hp > 1 ? -1 : 0, san_delta:bad && coc && (card.san ?? 0) > 1 ? -1 : 0 };
}
function host(st: TrpgState, ctx: Context, p: Input, ids: string[]): Host {
  const kp_mode = pick(p.kp_mode ?? 'ai','owner','ai','pet');
  if (kp_mode !== 'pet') return { kp_mode, kp_id:kp_mode };
  if (p.kp_id) return { kp_mode, kp_id:id(p.kp_id,true) };
  // Rotate across tables, keeping the host of an ongoing campaign stable.
  const pool = ids.filter(k => k !== 'owner' && ids.length > 1).sort();
  if (!pool.length) pool.push(...[ctx.cid,...ctx.peers].filter(k => !ids.includes(k)));
  if (!pool.length) throw Error('需要一位桌宠主持和至少一位玩家');
  const previous = st.sessions.find(s => s.kp_mode === 'pet' && pool.includes(s.kp_id));
  const next = previous ? (pool.indexOf(previous.kp_id)+1) % pool.length : 0;
  return { kp_mode, kp_id:pool[next] };
}
function message(s: Session, kind: string, speaker_id: string, text: string, fields: Input = {}) {
  s.messages.push({ kind, speaker_id, text, chapter:s.chapter, act:s.act, turn:s.round_count,...fields });
}
function save(s: Session, ctx: Context) {
  s.updated_at = ctx.now;
  s.revision++;
  return s;
}
function start(st: TrpgState, ctx: Context, p: Input) {
  const module = structuredClone(find(modules(st),'module_id',p.module_id));
  const ruleset = module.ruleset;
  if (p.ruleset !== undefined && p.ruleset !== ruleset) throw Error('请选择对应规则的模组');
  const campaign_mode = pick(p.campaign_mode ?? 'oneshot','oneshot','campaign');
  const ids = players(p.participants ?? [ctx.cid]);
  const kp = host(st,ctx,p,ids);
  const participants = ids.filter(k => k !== kp.kp_id);
  const data = object(p.sheets ?? {});
  if (!participants.length || Object.keys(data).some(cid => !participants.includes(cid))) throw Error('需要有效的非主持玩家和角色卡');
  const sheets = Object.fromEntries(participants.map(k => [k,sheet(ctx,k,ruleset,object(data[k] ?? {}))]));
  const max_rounds = campaign_mode === 'campaign' ? 0
    : Math.max(integer(p.max_rounds ?? st.settings.default_oneshot_rounds,4,16),module.acts.length);
  const s: Session = { session_id:uid(), module_id:module.module_id, module, participants, sheets, ruleset, campaign_mode,
    ...kp, revision:0, max_rounds, chapter:1, chapters:[], chapter_start:0, act:1, round_count:0, phase:'action',
    status:'active', paused:false, autonomous:flag(p.autonomous ?? false), messages:[], audit_log:[], clues:[],
    created_at:ctx.now, updated_at:ctx.now, report:null };
  message(s,'kp',kp.kp_id,module.opening || module.hook);
  message(s,'scene',kp.kp_id,module.acts[0].scene);
  st.sessions.unshift(s);
  return save(s,ctx);
}
const scene = (s: Session) => s.module.acts[s.act-1];
function advance(s: Session) {
  if (s.act < s.module.acts.length) {
    s.act++;
    message(s,'scene',s.kp_id,scene(s).scene);
  }
}
function unlock(s: Session, key?: unknown) {
  const pool = key ? [find(s.module.clues,'clue_id',key)] : s.module.clues;
  const clue = pool.find(c => !s.clues.some(old => old.clue_id === c.clue_id));
  if (!clue) return;
  s.clues.push(clue);
  message(s,'clue',s.kp_id,clue.detail,{ clue_id:clue.clue_id });
}

function expire(st: TrpgState, ctx: Context, s: Session) {
  for (const i of st.invites) if (i.session_id === s.session_id) refresh(i,ctx.now,true);
}
function finish(st: TrpgState, ctx: Context, s: Session) {
  expire(st,ctx,s);
  if (s.status === 'finished') return s;
  const scores: Record<string,number> = Object.fromEntries(s.participants.map(cid => [cid,0]));
  for (const c of s.audit_log) scores[c.player_id] += c.grade === 'crit_success' ? 3 : c.grade === 'hard_success' ? 2 : c.grade === 'success' ? 1 : 0;
  const highlights = s.audit_log.filter(c => c.grade.startsWith('crit_'));
  const mvp_id = s.participants.reduce((a,b) => scores[a] >= scores[b] ? a : b);
  const quips: Record<string,string> = {};
  for (const cid of [...s.participants,s.kp_id]) {
    if (cid === 'ai') continue;
    quips[cid] = cid === s.kp_id ? '收好卷宗，下一桌见。' : cid === mvp_id ? '下次还让我打头阵！'
      : scores[cid] ? '我的笔记里还有一条支线。' : '骰子欠我一次漂亮的翻盘。';
    const card = s.sheets[cid];
    const high = cid === mvp_id || highlights.some(c => c.player_id === cid && c.grade === 'crit_success');
    const low = highlights.some(c => c.player_id === cid && c.grade === 'crit_fail') ||
      (card?.san && card.san < card.max_san! * 0.7);
    reserve(st,ctx.day,cid,s.session_id,high ? 'highlight' : low ? 'fumble' : 'normal');
  }
  s.status = s.phase = 'finished';
  s.finished_at = ctx.now;
  s.report = { theme:'cold-archive', title:s.module.name, mvp_id, highlights, clues:s.clues, clue_count:s.clues.length,
    quips, audit_count:s.audit_log.length, chapters:s.chapter, rounds:s.round_count };
  return save(s,ctx);
}
const outcomes: Record<string,string> = {
  crit_fail:'脚下一滑，摆了个标准的谢幕姿势。好在趴下看，反倒发现了突破口！',
  fail:'动静惊动了暗处的旁观者。换个角度，看看它在躲什么。',
  success:'推测对上了现场的痕迹，可以顺着这条路走。',
  hard_success:'两处细节严丝合缝，连藏在背后的用意也清楚了。',
  crit_success:'抢在变故前抓住了关键，整队都跟上了！',
};
function turn(st: TrpgState, ctx: Context, s: Session, cid: string, text: string, skill: unknown, rng?: Rng, diff?: unknown) {
  const card = s.sheets[cid];
  if (s.status !== 'active' || !card) throw Error('团已结束或非本团玩家');
  const a = scene(s);
  const check = resolveCheck(s.ruleset,card,pick(skill || a.suggested_skill,...skills[s.ruleset]),diff ?? a.dc_or_mod,rng);
  const n = ++s.round_count;
  s.audit_log.push({ ...check, player_id:cid, turn:n, act:s.act, chapter:s.chapter, excerpt:text.slice(0,100) });
  card.hp += check.hp_delta;
  if (card.san) card.san += check.san_delta;
  message(s,'action',cid,text);
  message(s,'check',cid,check.expr + ' → ' + check.total + ' · ' + check.label,{ check });
  message(s,'kp',s.kp_id,card.name + '：' + outcomes[check.grade]);
  if (check.grade !== 'fail' || n % 2 === 0) unlock(s);
  if (s.max_rounds && n >= s.max_rounds) return finish(st,ctx,s);
  const elapsed = n - s.chapter_start;
  if (1 + Math.floor(s.max_rounds ? elapsed*s.module.acts.length/s.max_rounds : elapsed/2) > s.act) advance(s);
  return save(s,ctx);
}
export function playerAction(st: TrpgState, ctx: Context, s: Session, p: Input, rng?: Rng) {
  return turn(st,ctx,s,id(p.player_id ?? ctx.cid),required(p.text,500),p.skill,rng);
}
export function kpNarrate(st: TrpgState, ctx: Context, s: Session, p: Input, rng?: Rng) {
  if (s.kp_mode === 'ai' || s.kp_id !== (p.kp_id ?? 'owner')) throw Error('仅本团主持可以裁决');
  const narration = clean(p.text ?? '',800);
  if (!p.player_id && (p.skill || p.dc_or_mod != null || !(narration || p.clue_id || p.advance_act === true))) throw Error('缺少检定玩家或主持动作');
  if (narration) message(s,'kp',s.kp_id,narration);
  if (p.clue_id) unlock(s,p.clue_id);
  if (p.advance_act === true) advance(s);
  return p.player_id ? turn(st,ctx,s,id(p.player_id),'响应主持指定的检定',p.skill,rng,p.dc_or_mod) : save(s,ctx);
}
export function advanceChapter(st: TrpgState, ctx: Context, s: Session, p: Input = {}) {
  if (s.campaign_mode !== 'campaign' || s.status !== 'active') throw Error('仅进行中的战役可分章');
  if (s.round_count <= s.chapter_start) throw Error('本章尚未推进任何行动，无法归档休整');
  const rest = flag(p.rest ?? true);
  s.chapters.push({ chapter:s.chapter, title:clean(p.title ?? '',80) || scene(s).title,
    summary:clean(p.summary ?? '',1000) || '共 ' + (s.round_count-s.chapter_start) + ' 次检定，累计发现 ' + s.clues.length + ' 条线索。',
    start_round:s.chapter_start+1, end_round:s.round_count, rest });
  if (rest) for (const c of Object.values(s.sheets)) {
    c.hp = Math.min(c.max_hp,c.hp+2);
    if (c.san) c.san = Math.min(c.max_san!,c.san+2);
  }
  for (const cid of [...s.participants,s.kp_id]) reserve(st,ctx.day,cid,s.session_id + ':chapter:' + s.chapter,'chapter');
  s.chapter++;
  s.chapter_start = s.round_count;
  s.act = 1;
  message(s,'chapter',s.kp_id,'第 ' + s.chapter + ' 章 · ' + scene(s).scene);
  return save(s,ctx);
}
function respond(st: TrpgState, ctx: Context, i: TrpgInvite, cid: string, accept: unknown) {
  const target = reply(i,cid,accept,ctx.now);
  let session: Session | null = null;
  if (accept) {
    if (!i.session_id) {
      session = start(st,ctx,{ ...i, participants:[i.from_id,cid] });
      i.session_id = session.session_id;
    } else {
      session = find(st.sessions,'session_id',i.session_id);
      if (i.responses[cid] === 'pending' && cid !== session.kp_id) {
        if (session.status !== 'active') throw Error('邀请已失效');
        session.participants.push(cid);
        session.sheets[cid] = sheet(ctx,cid,session.ruleset);
        save(session,ctx);
      }
    }
  }
  i.responses[cid] = target;
  refresh(i,ctx.now);
  return { invite:i, session };
}
const moves: Record<string,string> = {
  observe:'我蹲下来沿边缘找反光。', library:'我翻到索引末尾，找被擦掉的条目。', persuade:'我请对方再讲一遍经过。',
  athletics:'我跨过障碍去查看另一头。', will:'我定了定神，屏住呼吸。', str:'我用肩膀顶住机关。',
  dex:'我贴着边缘轻轻跃过。', wis:'我闭上眼睛分辨回声。', cha:'我试着讲一个能打动它的故事。',
};
function petTurn(st: TrpgState, ctx: Context, s: Session, cid: string, rng?: Rng) {
  return turn(st,ctx,s,id(cid,true),moves[scene(s).suggested_skill],undefined,rng);
}
export function runAutonomousTrpg(st: TrpgState, ctx: Context, rng?: Rng) {
  const cid = id(ctx.cid,true);
  if (!st.settings.trpg_auto) return { acted:false, reason:'disabled' };
  if (!available(st,ctx)) return { acted:false, reason:'daily_limit' };
  for (const i of st.invites) {
    if (i.responses[cid] !== 'pending') continue;
    if (i.session_id && !st.sessions.some(s => s.session_id === i.session_id && s.status === 'active' && !s.paused)) continue;
    const result = respond(st,ctx,i,cid,true);
    charge(st,ctx);
    return { acted:true, sub:'invite', summary:'接受了跑团邀请', ...result };
  }
  const active = st.sessions.find(s => s.status === 'active' && s.campaign_mode === 'campaign' &&
    s.participants.includes(cid) && s.kp_mode !== 'owner' && !s.paused && s.autonomous === true);
  if (active) {
    petTurn(st,ctx,active,cid,rng);
    charge(st,ctx);
    return { acted:true, sub:'resume', summary:'在长线战役中行动了一轮', session:active };
  }
  const pool = modules(st).filter(m => m.recommended_mode === 'oneshot');
  const s = start(st,ctx,{ module_id:pool[randomInt(pool.length)].module_id, autonomous:true });
  while (s.status === 'active') petTurn(st,ctx,s,cid,rng);
  charge(st,ctx);
  return { acted:true, sub:'oneshot', summary:'跑完了一场短团', session:s };
}
export function snapshot(st: TrpgState, ctx: Context, cid = '') {
  const presets = Object.fromEntries(Object.entries(ctx.names).map(([k,name]) => [k,{ name,coc:sheet(ctx,k,'coc'),dnd:sheet(ctx,k,'dnd') }]));
  return structuredClone({ modules:modules(st), presets, settings:st.settings, daily_counts:counts(st,ctx.day),
    sessions:st.sessions.filter(s => !cid || s.participants.includes(cid) || s.kp_id === cid).sort((a,b) => b.updated_at.localeCompare(a.updated_at)),
    invites:st.invites.filter(i => !cid || i.from_id === cid || i.to_ids.includes(cid)) });
}
export function runTrpgAction(st: TrpgState, ctx: Context, action: string, p: Input = {}, rng?: Rng) {
  const session = (active = true) => {
    const s = find(st.sessions,'session_id',p.session_id);
    if (active && s.status !== 'active') throw Error('团已结束');
    return s;
  };
  switch (action) {
    case 'update_settings': {
      const v = object(p.settings ?? p);
      only(v,Object.keys(st.settings));
      const cfg = { ...st.settings,...v };
      flag(cfg.trpg_auto); flag(cfg.emotion_link);
      integer(cfg.daily_limit,0,10); integer(cfg.default_oneshot_rounds,4,16);
      return st.settings = cfg;
    }
    case 'create_module':
    case 'import_module_json': {
      const item = action === 'create_module' ? moduleData(object(p.module ?? p.data ?? p),'custom')
        : moduleData(readJson(p.json ?? p.raw,131072),'imported');
      st.modules.unshift(item);
      return item;
    }
    case 'author_pet_module': {
      const { module_id,...draft } = p;
      return authorPetModule(st,ctx,object(p.module ?? p.data ?? draft),module_id === undefined ? undefined : id(module_id));
    }
    case 'export_module_json': return JSON.stringify(find(modules(st),'module_id',p.module_id));
    case 'delete_module': {
      const m = find(st.modules,'module_id',p.module_id);
      if (st.invites.some(i => i.module_id === m.module_id && !i.session_id && i.status === 'pending')) throw Error('模组仍有待处理邀请');
      st.modules.splice(st.modules.indexOf(m),1);
      return true;
    }
    case 'create_invite': {
      const module = find(modules(st),'module_id',p.module_id);
      const inv = invitation(p,ctx);
      const item = { ...inv, ...host(st,ctx,p,[inv.from_id,...inv.to_ids]), module_id:module.module_id,
        campaign_mode:pick(p.campaign_mode ?? 'oneshot','oneshot','campaign') };
      st.invites.unshift(item);
      return item;
    }
    case 'respond_invite': return respond(st,ctx,find(st.invites,'invite_id',p.invite_id),id(p.responder_id ?? ctx.cid),p.accept);
    case 'create_session': return start(st,ctx,p);
    case 'player_action': return playerAction(st,ctx,session(),p,rng);
    case 'kp_narrate': return kpNarrate(st,ctx,session(),p,rng);
    case 'run_pet_turn': return petTurn(st,ctx,session(),id(p.cid ?? ctx.cid,true),rng);
    case 'advance_chapter': return advanceChapter(st,ctx,session(),p);
    case 'set_campaign_controls': {
      const s = session();
      if (s.campaign_mode !== 'campaign') throw Error('仅长线战役可设置自主续跑');
      const { session_id,...changes } = p;
      only(changes,['paused','autonomous']);
      for (const value of Object.values(changes)) flag(value);
      return save(Object.assign(s,changes),ctx);
    }
    case 'finish_session': return finish(st,ctx,session(false));
    case 'delete_session': {
      const s = session(false);
      expire(st,ctx,s);
      st.sessions.splice(st.sessions.indexOf(s),1);
      return true;
    }
    case 'run_autonomy': return runAutonomousTrpg(st,ctx,rng);
    default: throw Error('未知跑团操作');
  }
}
