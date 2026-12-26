import { area, box, button, el, field, fold, hint, mountPlay, nameOf, petTurn, replay, row, select,
  splitList, submit, tag, textInput, tick, when, type PlayHost, type Run, type Tavern } from './play_panel.ts';

type Card = Tavern['cards'][number];
type Session = Tavern['sessions'][number];

function editor(run: Run) {
  const name = textInput('角色名',64,true), tagline = textInput('一句话介绍',100);
  const persona = area('角色设定',350), scenario = area('场景',250), first = area('开场白',240);
  const taboos = area('禁忌 · 每行一条，最多三条',242), tags = textInput('标签 · 逗号分隔',200);
  const form = submit('保存角色卡',name,tagline,persona,scenario,first,taboos,tags);
  const panel = fold('新建角色卡',form);
  form.onsubmit = async event => {
    event.preventDefault();
    const card = { name:name.value, tagline:tagline.value, persona:persona.value, scenario:scenario.value,
      first_mes:first.value, taboos:splitList(taboos.value), tags:splitList(tags.value) };
    if (await run('create_card',{ card },'角色卡已上架')) {
      form.reset();
      panel.open = false;
    }
  };
  return panel;
}

function setup(data:Tavern, card:Card, run:Run, warn:(text:string) => void) {
  const mode = select('扮演方式',[['self','本色进店'],['mask','套小马甲演戏']],data.settings.default_play_mode);
  const players = row(el('b','参局者'));
  const masks = box('play-stack',hint('直接开局可自定马甲，邀约局由酒馆分配身份。'));
  const choices = Object.entries(data.names).map(([id,name]) => {
    const join = tick(id === 'owner' || id === data.cid);
    players.append(field(name,join));
    const alias = textInput(name + '的化名',40), role = textInput(name + '的身份',80);
    const mask = row(el('b',name),alias,role);
    masks.append(mask);
    mask.hidden = !join.checked;
    join.onchange = () => { mask.hidden = !join.checked; };
    return { id, join, alias, role };
  });
  masks.hidden = mode.value !== 'mask';
  mode.onchange = () => { masks.hidden = mode.value !== 'mask'; };
  function start(invite:boolean) {
    const picked = choices.filter(p => p.join.checked);
    const participants = picked.map(p => p.id);
    const common = { card_id:card.card_id, play_mode:mode.value };
    if (invite) {
      const to_ids = participants.filter(id => id !== 'owner');
      if (!to_ids.length) return warn('请勾选至少一位桌宠');
      return run('create_invite',{ ...common, from_id:'owner', to_ids },'邀约已发送');
    }
    if (!participants.length) return warn('请至少选择一位参局者');
    const masks = Object.fromEntries(picked.map(p => [p.id,{ alias:p.alias.value, role:p.role.value }]));
    return run('create_session',{ ...common, participants, masks },'已开局');
  }
  const preview = fold('查看人设与场景',el('p',card.persona),el('p',card.scenario),hint(card.taboos.join(' · ')));
  return box('play-stack',row(el('h3',card.name),...card.tags.map(tag)),el('p',card.first_mes || card.tagline),
    preview,players,mode,masks,row(button('直接开局',() => start(false),'play-primary'),button('发送邀约',() => start(true))),
    hint('发邀时主人自动入座，等待所选桌宠应约。'));
}

function dialogue(data:Tavern, s:Session) {
  const log = box('play-log');
  for (const m of s.messages) {
    const mask = s.masks[m.speaker_id];
    const who = m.role === 'npc' ? 'NPC · ' + m.speaker_name :
      (data.names[m.speaker_id] || m.speaker_name) + (mask ? ' 饰 ' + mask.alias + ' · ' + mask.role : '');
    log.append(box(m.role === 'owner' ? 'tav-bubble tav-mine' : 'tav-bubble',el('b',who),el('p',m.text)));
  }
  return log;
}

function live(data:Tavern, s:Session, playing:boolean, run:Run) {
  const { session_id } = s;
  const progress = el('progress');
  progress.max = s.max_rounds;
  progress.value = s.round_count;
  const stage = box('play-stack',row(tag(s.play_mode === 'mask' ? '马甲局' : '本色局'),
    hint(s.participants.map(id => nameOf(data,id)).join('、')),tag(s.round_count + ' / ' + s.max_rounds + ' 轮')),
    progress,dialogue(data,s));
  if (!playing) return stage;
  if (s.participants.includes('owner')) {
    const line = area('主人发言',500,true);
    const form = submit('发言',line);
    form.onsubmit = event => {
      event.preventDefault();
      if (line.value.trim()) void run('append_turn',{ session_id, speaker_id:'owner', text:line.value });
    };
    stage.append(form);
  }
  stage.append(petTurn(data,s,run),button('散场出小票',() => run('finish_session',{ session_id },'小票已归档')));
  return stage;
}

function archive(data:Tavern, s:Session) {
  const receipt = s.receipt!;
  const ticket = box('play-paper',row(el('b','MINI TAVERN  /  散场小票'),el('code','#' + s.session_id.slice(0,8))),
    el('h3',receipt.card_name),hint(when(receipt.finished_at) + ' · ' + receipt.rounds + ' 轮'),
    hint(receipt.participants.map(id => nameOf(data,id)).join('、')),el('p',receipt.summary));
  for (const [id,line] of Object.entries(receipt.quips)) ticket.append(el('p',nameOf(data,id) + ' · ' + line));
  ticket.append(replay('回放完整对白',() => dialogue(data,s)));
  return ticket;
}

export function mountTavernPanel(host:PlayHost<Tavern>) {
  return mountPlay<Tavern,Card,Session>(host,{
    title:'迷你酒馆', watch:'旁观回放', play:'亲自上机', shelf:'共用书架', stage:'实时吧台', history:'散场小票 · 回放',
    entries:data => data.cards, sessions:data => data.sessions, sessionTitle:s => s.card_name,
    editor, setup, live, archive,
  },true);
}
