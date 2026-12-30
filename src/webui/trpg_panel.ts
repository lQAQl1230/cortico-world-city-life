import {askPage} from './device_ui.ts';
import { area, box, button, el, field, fold, hint, mountPlay, nameOf, num, petTurn, replay, row, select,
  splitList, submit, tag, textInput, tick, when, type PlayHost, type Run, type Trpg } from './play_panel.ts';

type Module = Trpg['modules'][number];
type Session = Trpg['sessions'][number];
type Check = Session['audit_log'][number];
type Rule = Module['ruleset'];
const skills: Record<Rule,Record<string,string>> = {
  coc:{ observe:'观察', library:'图书馆', persuade:'说服', athletics:'体能', will:'意志' },
  dnd:{ str:'力量', dex:'敏捷', wis:'感知', cha:'魅力' },
};
const modes: [string,string][] = [['oneshot','短团'],['campaign','长线战役']];
const difficulty = (rule:Rule, value?:number) => rule === 'coc' ? num(value ?? 0,-100,100) : num(value ?? 12,1,40);

function editor(run:Run) {
  const name = textInput('模组名',64,true), tagline = textInput('一句话介绍',100);
  const hook = area('冒险目标',300), opening = area('开场白',400), tags = textInput('标签 · 逗号分隔',200);
  const rule = select('规则',[['coc','COC'],['dnd','DND']]), mode = select('推荐局制',modes);
  const acts = box('play-stack'), clues = box('play-stack');
  const scenes = Array.from({ length:5 },(_,i) => {
    const title = textInput('第 ' + (i+1) + ' 幕标题',64,i < 3), scene = area('场景描述',400,i < 3);
    const line = row();
    const act = box('play-inset',title,scene,line);
    acts.append(act);
    function resetRule() {
      const r = rule.value as Rule;
      const skill = select('推荐技能',Object.entries(skills[r])), dc = difficulty(r);
      line.replaceChildren(skill,field(r === 'coc' ? '修正' : 'DC',dc));
      return { skill,dc };
    }
    return { title, scene, resetRule, ...resetRule() };
  });
  rule.onchange = () => { for (const a of scenes) Object.assign(a,a.resetRule()); };
  const records: { title:HTMLInputElement; detail:HTMLTextAreaElement; misleading:HTMLInputElement }[] = [];
  const add = button('添加线索',() => addClue());
  function addClue() {
    const title = textInput('线索标题',64,true), detail = area('线索内容',400,true), misleading = tick(false);
    const entry = { title, detail, misleading };
    const line = box('play-inset',title,detail,field('误导线索',misleading));
    if (records.length) line.append(button('移除这条',() => {
      records.splice(records.indexOf(entry),1);
      line.remove();
      add.disabled = false;
    }));
    records.push(entry);
    clues.append(line);
    add.disabled = records.length >= 16;
  }
  addClue();
  const form = submit('保存模组',name,row(rule,mode),tagline,hook,opening,tags,hint('填写 3–5 幕，后两幕可留空。'),acts,clues,add);
  const panel = fold('新建模组',form);
  form.onsubmit = async event => {
    event.preventDefault();
    const module = { name:name.value, ruleset:rule.value, recommended_mode:mode.value,
      tagline:tagline.value, hook:hook.value, opening:opening.value, tags:splitList(tags.value),
      acts:scenes.filter(a => a.title.value || a.scene.value).map(a => ({
        title:a.title.value, scene:a.scene.value, suggested_skill:a.skill.value, dc_or_mod:a.dc.valueAsNumber,
      })),
      clues:records.map(c => ({ title:c.title.value, detail:c.detail.value, misleading:c.misleading.checked })),
    };
    if (await run('create_module',{ module },'模组已上架')) {
      form.reset();
      for (const a of scenes) Object.assign(a,a.resetRule());
      records.length = 0;
      clues.replaceChildren();
      addClue();
      panel.open = false;
    }
  };
  return panel;
}

function setup(data:Trpg, m:Module, run:Run, warn:(msg:string) => void) {
  const rule = m.ruleset, coc = rule === 'coc';
  const mode = select('局制',modes,m.recommended_mode);
  const rounds = num(data.settings.default_oneshot_rounds,4,16), limit = field('轮数',rounds);
  limit.hidden = mode.value === 'campaign';
  mode.onchange = () => { limit.hidden = mode.value === 'campaign'; };
  const pets = Object.keys(data.presets).filter(id => id !== 'owner');
  const kp = select('主持人',[['ai','AI 托管 KP'],['owner','主人当 KP'],['','桌宠轮值 KP'],
    ...pets.map((id):[string,string] => [id,nameOf(data,id) + ' 当 KP'])]);
  const players = row(el('b','参团者')), sheetsPanel = fold('微调角色卡属性');
  const choices = Object.entries(data.presets).map(([id,preset]) => {
    const join = tick(id === 'owner' || id === data.cid);
    players.append(field(preset.name,join));
    const card = preset[rule], attrs = coc ? { ...skills.coc, luck:'幸运' } : skills.dnd;
    const panel = box('play-inset',el('b',preset.name));
    const inputs = Object.entries(attrs).map(([key,label]) => {
      const value = card.skills?.[key] ?? Number(card[key as keyof typeof card]);
      const input = num(value,1,coc ? 100 : 20);
      panel.append(field(label,input));
      return { key,input };
    });
    sheetsPanel.append(panel);
    join.onchange = update;
    return { id,join,panel,inputs };
  });
  const rotate = hint('每团轮换一位桌宠主持，其余成员当玩家。轮值桌宠使用预设属性。');
  function update() {
    rotate.hidden = !!kp.value;
    for (const p of choices) {
      p.join.disabled = p.id === kp.value;
      p.panel.hidden = !p.join.checked || p.join.disabled || (!kp.value && p.id !== 'owner');
    }
  }
  kp.onchange = update;
  update();
  function start(invite:boolean) {
    const picked = choices.filter(p => p.join.checked && !p.join.disabled);
    const participants = picked.map(p => p.id);
    if (!participants.length) return warn('请至少选择一名非主持玩家');
    const config = { module_id:m.module_id, campaign_mode:mode.value,
      kp_mode:kp.value === 'ai' || kp.value === 'owner' ? kp.value : 'pet', kp_id:kp.value };
    if (invite) {
      if (kp.value !== 'owner' && !participants.includes('owner')) return warn('发邀时请让主人担任玩家或 KP');
      const to_ids = participants.filter(id => id !== 'owner');
      if (!to_ids.length) return warn('请勾选至少一位桌宠');
      return run('create_invite',{ ...config, from_id:'owner', to_ids },'已发送组团邀请');
    }
    if (!limit.hidden && !rounds.reportValidity()) return;
    const sheets: Record<string,unknown> = {};
    for (const p of picked) {
      if (p.panel.hidden) continue;
      const attrs: Record<string,number> = {};
      for (const { key,input } of p.inputs) {
        if (!input.checkValidity()) { sheetsPanel.open = true; input.reportValidity(); return; }
        attrs[key] = input.valueAsNumber;
      }
      const { luck,...values } = attrs;
      sheets[p.id] = coc ? { skills:values,luck } : attrs;
    }
    return run('create_session',{ ...config, participants, sheets, max_rounds:rounds.valueAsNumber },'已开团');
  }
  return box('play-stack',row(el('h3',m.name),tag(rule.toUpperCase()),...m.tags.map(tag)),
    el('p',m.hook || m.tagline),row(mode,limit,kp),rotate,players,sheetsPanel,
    row(button('直接开团',() => start(false),'play-primary'),button('发送组团邀请',() => start(true))),
    hint('邀请使用默认角色卡和默认轮数，首位桌宠接受后开团。'));
}

function checkLine(c:Check) {
  const target = c.target === null ? 'DC ' + c.dc : '目标 ' + c.target;
  const line = box('trpg-check',row(tag(skills[c.ruleset][c.skill]),el('code',c.expr + ' → ' + c.total + ' / ' + target),
    el('b',c.label,'trpg-grade')),el('code','校验号 ' + c.audit_id));
  line.dataset.grade = c.grade;
  if (c.hp_delta || c.san_delta) line.append(hint('HP ' + c.hp_delta + (c.san_delta ? ' · SAN ' + c.san_delta : '')));
  return line;
}

function narrative(data:Trpg,s:Session) {
  const log = box('play-log');
  for (const m of s.messages) {
    if (m.kind === 'check') {
      log.append(checkLine(m.check as Check));
      continue;
    }
    const id = String(m.speaker_id);
    const who = m.kind === 'action' ? s.sheets[id]?.name || nameOf(data,id)
      : m.kind === 'scene' ? '第 ' + m.act + ' 幕' : m.kind === 'clue' ? '发现线索'
      : m.kind === 'chapter' ? '章节' : 'KP · ' + nameOf(data,id);
    log.append(box('trpg-line',el('b',who),el('p',String(m.text))));
  }
  return log;
}

function characters(s:Session) {
  const grid = box('trpg-grid');
  for (const card of Object.values(s.sheets)) {
    const item = box('play-inset',el('b',card.name));
    for (const key of ['hp','san'] as const) {
      const value = card[key], max = key === 'hp' ? card.max_hp : card.max_san;
      if (value === undefined || !max) continue;
      const bar = el('progress','',key);
      bar.max = max;
      bar.value = value;
      item.append(el('code',key.toUpperCase() + ' ' + value + '/' + max),bar);
    }
    const attrs = Object.entries(skills[s.ruleset]).map(([k,label]) => label + ' ' + (card.skills?.[k] ?? card[k as keyof typeof card]));
    if (card.luck != null) attrs.push('幸运 ' + card.luck);
    item.append(hint(attrs.join(' · ')));
    grid.append(item);
  }
  return grid;
}

function chapters(s:Session) {
  const log = fold('章节归档 · ' + s.chapters.length);
  log.hidden = !s.chapters.length;
  for (const c of s.chapters) log.append(el('h4','第 ' + c.chapter + ' 章 · ' + c.title + (c.rest ? ' / 已休整' : '')),el('p',String(c.summary)));
  return log;
}

function clues(s:Session) {
  const board = box('trpg-grid');
  for (const c of s.clues) board.append(box('trpg-pin',el('b',c.title),el('p',c.detail)));
  if (!s.clues.length) board.append(hint('尚未发现线索'));
  return box('',el('h4','线索图钉板 · ' + s.clues.length + ' / ' + s.module.clues.length),board);
}

function campaignControls(s:Session, run:Run) {
  const { session_id } = s;
  const controls = row(button(s.paused ? '恢复' : '暂停',() =>
    run('set_campaign_controls',{ session_id, paused:!s.paused })));
  if (s.kp_mode !== 'owner') controls.append(button(s.autonomous ? '关闭自主续跑' : '允许自主续跑',() =>
    run('set_campaign_controls',{ session_id, autonomous:!s.autonomous })));
  else controls.append(hint('主人主持 · 手动推进'));
  if (!s.paused) {
    const title = textInput('本章标题（可选）',80), summary = area('本章摘要（可选）',1000);
    const next = button('休整并进入下一章',() => run('advance_chapter',{
      session_id, title:title.value, summary:summary.value, rest:true,
    },'章节已归档'));
    next.disabled = s.round_count <= s.chapter_start;
    controls.append(fold('填写章节备注',title,summary),next);
    if (next.disabled) controls.append(hint('本章行动一次后可休整'));
  }
  return controls;
}

function controls(data:Trpg,s:Session,run:Run) {
  const { session_id, ruleset } = s;
  const scene = s.module.acts[s.act-1];
  const skill = select('检定技能',[['','本幕推荐 · ' + skills[ruleset][scene.suggested_skill]],...Object.entries(skills[ruleset])]);
  const tray = box('play-stack');
  if (!s.paused && s.kp_mode === 'owner') {
    const text = area('描述场景或裁决',800);
    const player = select('指定检定玩家',[['','不指定检定'],...s.participants.map((id):[string,string] => [id,s.sheets[id].name])]);
    const locked = s.module.clues.filter(c => !s.clues.some(k => k.clue_id === c.clue_id));
    const clue = select('解锁线索',[['','不解锁线索'],...locked.map((c):[string,string] => [c.clue_id,c.title])]);
    clue.hidden = !locked.length;
    const advance = tick(false), next = field('推进下一幕',advance);
    next.hidden = s.act >= s.module.acts.length;
    const dc = difficulty(ruleset,scene.dc_or_mod);
    const check = row(skill,field(ruleset === 'coc' ? '修正' : 'DC',dc));
    check.hidden = true;
    player.onchange = () => { check.hidden = !player.value; };
    tray.append(el('h4','主人 KP 控制台'),text,row(player,clue,next),check,button('提交裁决',() => {
      if (player.value && !dc.reportValidity()) return;
      return run('kp_narrate',{ session_id, kp_id:'owner', text:text.value, clue_id:clue.value, advance_act:advance.checked,
        ...(player.value ? { player_id:player.value, skill:skill.value, dc_or_mod:dc.valueAsNumber } : {}) });
    },'play-primary'));
  } else if (!s.paused && s.participants.includes('owner')) {
    const text = area('描述你的行动',500,true);
    const form = submit('掷骰行动',text,skill);
    form.onsubmit = event => {
      event.preventDefault();
      if (text.value.trim()) void run('player_action',{ session_id, player_id:'owner', text:text.value, skill:skill.value });
    };
    tray.append(form);
  }
  if (!s.paused) tray.append(petTurn(data,s,run));
  tray.append(button('正式结团出战报',async() => {
    if (await askPage('正式结束《' + s.module.name + '》并归档？结团后无法续跑。')) void run('finish_session',{ session_id },'战报已归档');
  },'play-danger'));
  return tray;
}

function live(data:Trpg,s:Session,playing:boolean,run:Run) {
  const long = s.campaign_mode === 'campaign';
  const title = (long ? '第 ' + s.chapter + ' 章 · ' : '') + '第 ' + s.act + ' 幕 · ' + s.module.acts[s.act-1].title;
  const stage = box('play-stack',row(tag(s.ruleset.toUpperCase()),tag(long ? '长线战役' : '短团'),
    tag('KP · ' + nameOf(data,s.kp_id)),tag(s.round_count + ' / ' + (s.max_rounds || '∞') + ' 轮')),
    el('h3',title),chapters(s));
  if (s.paused) stage.append(tag('已暂停'));
  if (long && playing) stage.append(campaignControls(s,run));
  stage.append(characters(s),narrative(data,s),clues(s));
  if (playing) stage.append(controls(data,s,run));
  return stage;
}

function archive(data:Trpg,s:Session) {
  const report = s.report!;
  const paper = box('play-paper',row(el('b','TRPG  /  结团战报'),el('code','#' + s.session_id.slice(0,8))),
    el('h3',s.module.name),hint(when(s.finished_at!) + ' · ' + s.ruleset.toUpperCase() + ' · KP ' + nameOf(data,s.kp_id)),
    el('code',s.chapter + ' 章 / ' + s.round_count + ' 轮 / ' + report.audit_count + ' 次检定 / ' + s.clues.length + ' 条线索'),
    el('h4','MVP · ' + nameOf(data,String(report.mvp_id))));
  for (const [id,line] of Object.entries(report.quips as Record<string,string>)) paper.append(el('p',nameOf(data,id) + ' · ' + line));
  for (const c of report.highlights as Check[]) paper.append(el('p',nameOf(data,c.player_id) + ' · ' + c.excerpt),checkLine(c));
  paper.append(chapters(s),replay('查看线索与完整战报',() => box('play-stack',clues(s),narrative(data,s))));
  return paper;
}

export function mountTrpgPanel(host:PlayHost<Trpg>) {
  return mountPlay<Trpg,Module,Session>(host,{
    title:'跑团桌', watch:'旁观与战报', play:'亲自上桌', shelf:'共用模组架', stage:'主舞台', history:'结团战报 · 档案卡',
    entries:data => data.modules, sessions:data => data.sessions, sessionTitle:s => s.module.name,
    editor, setup, live, archive,
  },false);
}
