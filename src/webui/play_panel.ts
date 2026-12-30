import {askPage} from './device_ui.ts';
import type { Input } from '../play.ts';
import type { PlayStore } from '../play_store.ts';

export type Tavern = ReturnType<PlayStore['tavernSnapshot']>;
export type Trpg = ReturnType<PlayStore['trpgSnapshot']>;
type Snapshot = Tavern | Trpg;
type Session = Snapshot['sessions'][number];
type Entry = Tavern['cards'][number] | Trpg['modules'][number];
export interface PlayHost<S> {
  container: HTMLElement;
  signal: AbortSignal;
  read: () => Promise<S>;
  write: (action: string, payload: Input) => Promise<{ ok: boolean; message: string; snapshot: S; result: unknown }>;
  error: (message: string) => void;
}
export type Run = (action: string, payload: Input, message?: string) => Promise<boolean>;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text) node.textContent = text;
  return node;
}
export function box(cls: string, ...children: (Node | string)[]) {
  const node = el('div', '', cls);
  node.append(...children);
  return node;
}
export const row = (...nodes: (Node | string)[]) => box('play-row', ...nodes);
export const hint = (text: string) => el('small', text);
export const tag = (text: string) => el('span', text, 'play-tag');
export function fold(title: string, ...nodes: Node[]) {
  const d = el('details');
  d.append(el('summary', title), ...nodes);
  return d;
}
export function button(title: string, click: () => unknown, cls = '') {
  const b = el('button', title, cls);
  b.type = 'button';
  b.onclick = () => { click(); };
  return b;
}
export function field(label: string, input: HTMLElement) {
  const l = el('label');
  l.append(label, input);
  return l;
}
export function select(title: string, options: [string, string][], value?: string) {
  const s = el('select');
  s.setAttribute('aria-label', title);
  for (const [id, label] of options) {
    const opt = el('option', label);
    opt.value = id;
    s.append(opt);
  }
  if (value !== undefined) s.value = value;
  return s;
}
export function tick(checked: boolean) {
  return Object.assign(el('input'), { type:'checkbox', checked });
}
export function num(value: number, min: number, max: number) {
  return Object.assign(el('input'), { type:'number', value:String(value), min:String(min), max:String(max), required:true });
}
export function textInput(title: string, maxLength: number, required = false) {
  const t = Object.assign(el('input'), { type:'text', placeholder:title, maxLength, required });
  t.setAttribute('aria-label', title);
  return t;
}
export function area(title: string, maxLength: number, required = false) {
  const t = Object.assign(el('textarea'), { placeholder:title, rows:2, maxLength, required });
  t.setAttribute('aria-label', title);
  return t;
}
export function submit(title: string, ...nodes: Node[]) {
  const f = el('form', '', 'play-stack');
  const b = el('button', title, 'play-primary');
  b.type = 'submit';
  f.append(...nodes, b);
  return f;
}
export const splitList = (value: string) => value.split(/[,，、\n]/).map(t => t.trim()).filter(Boolean);
export const nameOf = (data: Snapshot, id: string) => id === 'ai' ? 'AI' : data.names[id] || id;
export const when = (date: string) => new Date(date).toLocaleString('zh-CN', { hour12:false });
export function replay(title: string, render: () => HTMLElement) {
  const d = fold(title);
  d.ontoggle = () => { if (d.open && d.childElementCount === 1) d.append(render()); };
  return d;
}
export function petTurn(data: Snapshot, s: Session, run: Run) {
  const pets = s.participants.filter(id => id !== 'owner');
  const pick = select('行动桌宠', pets.map(id => [id, nameOf(data,id)]));
  const controls = row(pick, button('让桌宠接一轮', () => run('run_pet_turn', { session_id:s.session_id, cid:pick.value })));
  controls.hidden = !pets.length;
  return controls;
}
export function importButton(tavern: boolean, run: Run, warn: (text: string) => void) {
  const file = el('input');
  file.type = 'file';
  file.accept = tavern ? '.json,.png' : '.json';
  file.hidden = true;
  file.onchange = async () => {
    const item = file.files?.[0];
    file.value = '';
    if (!item) return;
    try {
      if (tavern && /\.png$/i.test(item.name)) {
        if (item.size > 5 * 1024 * 1024) throw Error('PNG 不能超过 5 MB');
        const png = await new Promise<string>((resolve,reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(Error('无法读取 PNG'));
          reader.onload = () => resolve(String(reader.result).split(',')[1]);
          reader.readAsDataURL(item);
        });
        await run('import_card_png', { png }, '已导入 PNG 角色卡');
      } else {
        const limit = tavern ? 256 : 128;
        if (!/\.json$/i.test(item.name) || item.size > limit * 1024) throw Error('请选择不超过 ' + limit + ' KB 的 JSON');
        const json = new TextDecoder('utf-8', { fatal:true }).decode(await item.arrayBuffer());
        await run(tavern ? 'import_card_json' : 'import_module_json', { json }, '已导入 JSON');
      }
    } catch (err) { warn(String(err)); }
  };
  return row(file, button(tavern ? '导入 JSON / PNG' : '导入 JSON', () => file.click()));
}

function invitations(data: Snapshot, run: Run) {
  const labels = { pending:'待答复', accepted:'已应约', declined:'已婉拒', expired:'已失效' };
  const list = box('play-stack'), old = fold('已处理邀请');
  for (const i of data.invites) {
    if (i.from_id !== 'owner' && !i.responses.owner) continue;
    const title = 'card_id' in i && 'cards' in data
      ? (data.cards.find(c => c.card_id === i.card_id)?.name ?? '已移除角色卡') + (i.play_mode === 'mask' ? ' · 马甲局' : ' · 本色局')
      : 'module_id' in i && 'modules' in data
        ? (data.modules.find(m => m.module_id === i.module_id)?.name ?? '已移除模组') +
          (i.campaign_mode === 'campaign' ? ' · 长线' : ' · 短团') + ' · KP ' + nameOf(data,i.kp_id) : '';
    const states = Object.entries(i.responses).map(([id,v]) => nameOf(data,id) + ' ' + labels[v]);
    const line = row(el('b', nameOf(data,i.from_id) + ' 邀约 · ' + title), hint(states.join(' / ')));
    if (i.message) line.append(el('span',i.message));
    if (i.responses.owner === 'pending') {
      const reply = (accept: boolean) => run('respond_invite', { invite_id:i.invite_id, responder_id:'owner', accept }, accept ? '已入座' : '已婉拒');
      line.append(button('接受', () => reply(true), 'play-primary'), button('婉拒', () => reply(false)));
    }
    (Object.values(i.responses).includes('pending') ? list : old).append(line);
  }
  if (!list.childElementCount) list.append(hint('暂无待答复的邀请'));
  if (old.childElementCount > 1) list.append(old);
  return list;
}

type View<S extends Snapshot, E extends Entry, T extends Session> = {
  title: string; watch: string; play: string; shelf: string; stage: string; history: string;
  entries: (data:S) => E[];
  sessions: (data:S) => T[];
  editor: (run:Run) => HTMLElement;
  setup: (data:S, entry:E, run:Run, warn:(msg:string) => void) => HTMLElement;
  sessionTitle: (s:T) => string;
  live: (data:S, s:T, playing:boolean, run:Run) => HTMLElement;
  archive: (data:S, s:T) => HTMLElement;
};
const entryId = (e: Entry) => 'card_id' in e ? e.card_id : e.module_id;

// The desktop and the PC autonomy switches share one RPC state per mounted app.
export function mountPlay<S extends Snapshot, E extends Entry, T extends Session>(
  host: PlayHost<S>, view: View<S,E,T>, tavern: boolean,
) {
  const { container, signal } = host;
  const autoKey = tavern ? 'tavern_auto' : 'trpg_auto';
  const roundsKey = tavern ? 'max_rounds' : 'default_oneshot_rounds';
  let data: S | undefined, toggle: HTMLInputElement | undefined;
  let playing = false, busy = false, serial = 0, selected = '', current = '';
  const status = el('div', '', 'play-status');
  status.setAttribute('role','status');
  function notice(text: string, error = false) {
    status.textContent = text;
    status.classList.toggle('play-error',error);
    if (error) host.error(text);
  }
  const warn = (msg: string) => notice(msg,true);
  const watch = button(view.watch, () => setMode(false));
  const play = button(view.play, () => setMode(true));
  const reload = button('刷新', () => refresh(true));
  const header = row(el('h3',view.title), watch, play, reload);
  const auto = tick(false), emotion = tick(false), limit = num(2,0,10), rounds = tavern ? num(6,2,12) : num(8,4,16);
  const used = hint('');
  used.className = 'play-used';
  const settings = submit('保存',field('自主游玩',auto), field('情绪联动',emotion),
    field('每日次数',limit), field(tavern ? '每局轮数' : '短团默认轮数',rounds));
  settings.className = 'play-row';
  settings.onsubmit = event => {
    event.preventDefault();
    void run('update_settings',{ [autoKey]:auto.checked, emotion_link:emotion.checked,
      daily_limit:limit.valueAsNumber, [roundsKey]:rounds.valueAsNumber }, '设定已保存');
  };
  const invites = box(''), shelf = box('play-shelf'), setup = box('play-card'), stage = box('play-card');
  const history = box('play-archive');
  const editor = view.editor(run);
  const library = box('play-card',row(el('h3',view.shelf),importButton(tavern,run,warn)), editor, shelf);
  const desk = box('play-desk',library,box('play-stack',setup,stage));
  const body = box('play-stack',box('play-card',settings,used),box('play-card',el('h4','邀请'),invites),
    desk,el('h3',view.history),history);
  body.hidden = true;
  container.replaceChildren(header,status,body);

  function drawSetup() {
    const entry = data && view.entries(data).find(e => entryId(e) === selected);
    setup.hidden = !playing || !entry;
    if (data && entry) setup.replaceChildren(view.setup(data,entry,run,warn));
  }
  function setMode(value: boolean) {
    playing = value;
    watch.setAttribute('aria-pressed',String(!value));
    play.setAttribute('aria-pressed',String(value));
    setup.hidden = !playing || !selected;
    if (data) drawSessions(data);
  }
  function drawShelf(entries: E[]) {
    const offset = shelf.scrollTop;
    shelf.replaceChildren();
    const groups = { builtin:'内置', pet:'桌宠原创', custom:'自建', imported:'导入' };
    for (const [source,label] of Object.entries(groups)) {
      const items = entries.filter(e => e.source === source);
      shelf.append(el('h4',label + '  /  ' + items.length));
      for (const item of items) {
        const id = entryId(item);
        const pick = button(item.name, () => {
          if (selected !== id) { selected = id; drawSetup(); }
          shelf.querySelectorAll('button[aria-pressed]').forEach(b => b.setAttribute('aria-pressed',String(b === pick)));
          setMode(true);
          setup.scrollIntoView({ block:'nearest' });
        },'play-pick');
        pick.setAttribute('aria-pressed',String(id === selected));
        if ('ruleset' in item) pick.append(row(tag(item.ruleset.toUpperCase()),tag(item.recommended_mode === 'campaign' ? '长线' : '短团')));
        if (item.tagline) pick.append(hint(item.tagline));
        if (item.author_name) pick.append(hint(item.author_name + ' 原创'));
        const actions = row();
        if (!tavern) actions.append(button('导出 JSON', () => run('export_module_json',{ module_id:id },'已导出模组')));
        if (source !== 'builtin') actions.append(button('删除', async() => {
          if (await askPage('从共用架删除《' + item.name + '》？')) void run(tavern ? 'delete_card' : 'delete_module',
            tavern ? { card_id:id } : { module_id:id }, '已删除');
        },'play-danger'));
        shelf.append(box('play-entry',pick,actions));
      }
    }
    shelf.scrollTop = offset;
  }
  function drawSessions(next:S) {
    const active = view.sessions(next).filter(s => s.status === 'active');
    const s = active.find(s => s.session_id === current) ?? active[0];
    stage.replaceChildren(el('h3',view.stage));
    delete stage.dataset.session;
    if (!s) {
      stage.append(hint('暂无进行中的桌局。选择架上的故事，或接受邀请入座。'));
      return;
    }
    current = s.session_id;
    stage.dataset.session = current;
    const picker = select('切换进行中的桌局',active.map(t => [t.session_id,view.sessionTitle(t) + ' · ' + t.session_id.slice(0,6)]), current);
    picker.onchange = () => { current = picker.value; drawSessions(next); };
    stage.append(picker,view.live(next,s,playing,run));
    const log = stage.querySelector<HTMLElement>('.play-log');
    if (log) requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
  }
  function syncToggle() {
    if (!toggle) return;
    toggle.disabled = busy || !data;
    toggle.checked = !!data && ('tavern_auto' in data.settings ? data.settings.tavern_auto : data.settings.trpg_auto);
  }
  function update(next:S, action = '', result?: unknown) {
    const previous = data;
    data = next;
    const cfg = next.settings;
    const changed = (a:unknown,b:unknown) => JSON.stringify(a) !== JSON.stringify(b);
    const namesChanged = !previous || changed(previous.names,next.names);
    const saved = action === 'update_settings';
    if (!previous || saved || changed(previous.settings,cfg)) {
      auto.checked = 'tavern_auto' in cfg ? cfg.tavern_auto : cfg.trpg_auto;
      emotion.checked = cfg.emotion_link;
      limit.value = String(cfg.daily_limit);
      rounds.value = String('max_rounds' in cfg ? cfg.max_rounds : cfg.default_oneshot_rounds);
    }
    syncToggle();
    used.textContent = '今日已用 · ' + Object.keys(next.names).filter(id => id !== 'owner')
      .map(id => nameOf(next,id) + ' ' + (next.daily_counts[id] ?? 0) + '/' + cfg.daily_limit).join('  ·  ');
    const entries = view.entries(next);
    const shelfChanged = !previous || changed(view.entries(previous),entries);
    const res = result as { card_id?:string; module_id?:string; session_id?:string; session?:Session } | undefined;
    const created = ['create_card','create_module','import_card_json','import_card_png','import_module_json'].includes(action);
    if (created) {
      selected = res?.card_id ?? res?.module_id ?? '';
      playing = true;
    }
    if (!entries.some(e => entryId(e) === selected)) selected = entries[0] ? entryId(entries[0]) : '';
    if (shelfChanged || namesChanged || changed(previous?.invites,next.invites)) invites.replaceChildren(invitations(next,run));
    if (shelfChanged) drawShelf(entries);
    const defaultsChanged = previous && 'default_oneshot_rounds' in previous.settings &&
      'default_oneshot_rounds' in cfg && previous.settings.default_oneshot_rounds !== cfg.default_oneshot_rounds;
    if (shelfChanged || namesChanged || defaultsChanged) drawSetup();
    if (action === 'create_session' || res?.session) {
      current = res?.session?.session_id ?? res?.session_id ?? '';
      playing = true;
    }
    body.hidden = false;
    if (created || namesChanged || changed(previous?.sessions,next.sessions)) setMode(playing);
    const finished = view.sessions(next).filter(s => s.status === 'finished');
    if (namesChanged || changed(previous && view.sessions(previous).filter(s => s.status === 'finished'),finished)) {
      history.replaceChildren(...finished.map(s => view.archive(next,s)));
      if (!finished.length) history.append(hint('故事结束后会在这里归档。'));
    }
    if (action === 'create_session' || res?.session) stage.scrollIntoView({ block:'nearest' });
    const index = action ? finished.findIndex(s => s.session_id === res?.session_id) : -1;
    if (index >= 0) history.children[index]?.scrollIntoView({ block:'nearest' });
  }
  async function run(action:string, payload:Input, message = '已更新桌局') {
    if (busy || signal.aborted) return false;
    busy = true;
    ++serial;
    container.inert = true;
    syncToggle();
    notice('处理中…');
    try {
      const response = await host.write(action,payload);
      if (signal.aborted) return false;
      if (!response.ok) throw Error(response.message);
      update(response.snapshot,action,response.result);
      if (action === 'export_module_json' && typeof response.result === 'string') {
        const link = el('a');
        link.href = URL.createObjectURL(new Blob([response.result],{ type:'application/json' }));
        link.download = 'trpg-' + payload.module_id + '.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href),1000);
      }
      const warnings = (response.result as {warnings?:string[]})?.warnings;
      notice([message,...(warnings ?? [])].join(' · '));
      return true;
    } catch (err) {
      if (!signal.aborted) warn(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      busy = false;
      container.inert = false;
      syncToggle();
    }
  }
  async function refresh(manual = false) {
    if (busy || signal.aborted) return;
    const request = ++serial;
    if (manual) notice('读取中…');
    try {
      const next = await host.read();
      if (request !== serial || signal.aborted) return;
      // A shared table can advance while the owner is composing. Keep local text
      // only on the same table, never carry it over to another session.
      const session = stage.dataset.session;
      const drafts = Array.from(stage.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea,input[type=text]'),
        input => ({ key:input.placeholder, value:input.value, focused:input.matches(':focus'),
          start:input.selectionStart, end:input.selectionEnd }));
      update(next);
      if (session && session === stage.dataset.session) {
        for (const input of stage.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea,input[type=text]')) {
          const draft = drafts.find(d => d.key === input.placeholder);
          if (!draft || draft.value === input.value) continue;
          input.value = draft.value;
          if (draft.focused) {
            input.focus({ preventScroll:true });
            input.setSelectionRange(draft.start,draft.end);
          }
        }
      }
      if (manual) notice('已刷新');
    } catch (err) {
      if (request === serial && !signal.aborted) notice(String(err),true);
    }
  }
  return {
    refresh,
    bindToggle(input:HTMLInputElement) {
      toggle = input;
      syncToggle();
      input.onchange = () => void run('update_settings',{ [autoKey]:input.checked },'自主开关已更新');
    },
  };
}
