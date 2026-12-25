/**
 * Private Owner StarPost Listening Board UI (星邮树洞留言板) for Coopanion WebUI.
 * Zero innerHTML, warm paper #F6EFE3 + ink #3A322C + single amber lamp #E9A23B.
 */
import type { StarpostSerializedPost } from '../starpost_board.ts';

export interface StarpostPanelHost {
  container: HTMLElement;
  characterName: string;
  peerNames: Array<{ id: string; name: string }>;
  today: string;
  moodTags: string[];
  dueCapsules: number;
  posts: StarpostSerializedPost[];
  runStarpost: (payload: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
}

const DRAFT_KEY = 'coop.citylife.starpost.draft.v1';

function mk<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
}

function ensureStyles(): void {
  if (document.getElementById('coop-sp-styles')) return;
  const st = document.createElement('style');
  st.id = 'coop-sp-styles';
  st.textContent = `
    @keyframes coopSpBreath { 0%,100%{box-shadow:0 0 6px 1px rgba(233,162,59,.45);opacity:.85} 50%{box-shadow:0 0 15px 4px rgba(233,162,59,.9);opacity:1} }
    .coop-sp-shell { max-width:640px; margin:0 auto; padding:18px 24px 32px; background:#F6EFE3; color:#3A322C; border-radius:16px; line-height:1.75; }
    .coop-sp-card { background:#FFFDF8; border:1px solid #E4D8C5; border-radius:14px; padding:16px 18px; box-shadow:0 4px 14px rgba(58,50,44,.06); transition:transform .18s ease; }
    .coop-sp-card:hover { transform:translateY(-2px); }
    .coop-sp-card.is-lamp { background:#352F2B; color:#F2E9DC; border-color:#4E443C; }
    .coop-sp-muted { color:#7E7266; font-size:12px; }
    .coop-sp-card.is-lamp .coop-sp-muted { color:#BFB4A6; }
    .coop-sp-dot { display:inline-block; width:10px; height:10px; border-radius:50%; background:#E9A23B; animation:coopSpBreath 2.4s ease-in-out infinite; margin-right:6px; vertical-align:middle; }
    .coop-sp-pill { border:1px solid #D9CCB8; background:#FFFDF8; color:#3A322C; border-radius:999px; padding:3px 11px; font-size:12px; cursor:pointer; }
    .coop-sp-pill.is-on { background:#E9A23B; border-color:#E9A23B; color:#2B2118; font-weight:600; }
    .coop-sp-seal { background:#E9A23B; color:#2B2118; border:none; border-radius:999px; padding:7px 18px; font-weight:600; cursor:pointer; }
    .coop-sp-tl { border-left:2px solid #E4D8C5; margin:10px 0 6px 6px; padding-left:12px; display:grid; gap:8px; }
    .coop-sp-card.is-lamp .coop-sp-tl { border-left-color:#5A4F46; }
  `;
  document.head.append(st);
}

let activeFilter = '全部';
let pickedMood = '碎碎念';

export function renderStarpostBoardPanel(host: StarpostPanelHost): void {
  ensureStyles();
  const { container, characterName, peerNames, today, moodTags, dueCapsules, posts, runStarpost } = host;
  const listeners = [{ id: 'self', name: characterName || '小伴' }, ...peerNames.slice(0, 3)];
  container.textContent = '';

  const shell = mk('div', 'coop-sp-shell');
  shell.append(
    mk('strong', '', '星邮树洞 · 专属倾听信箱'),
    mk('p', 'coop-sp-muted', '只由你发帖，100% 仅存在本机；伙伴空闲时会自己悄悄来看，每人最多只留短短一句话，想接着深聊随时去聊天窗口找她~'),
  );

  // Composer
  const comp = mk('section', 'coop-sp-card');
  comp.style.margin = '10px 0 14px';
  const tagRow = mk('div');
  tagRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px';
  const tagButtons: HTMLButtonElement[] = [];
  for (const t of ['碎碎念', '有点累', '开心事', '小心愿', '悄悄话']) {
    const b = mk('button', `coop-sp-pill${t === pickedMood ? ' is-on' : ''}`, t);
    b.type = 'button';
    b.onclick = () => { pickedMood = t; tagButtons.forEach((x) => x.classList.toggle('is-on', x === b)); };
    tagButtons.push(b);
    tagRow.append(b);
  }
  const ta = mk('textarea');
  ta.rows = 3;
  ta.maxLength = 1500;
  ta.placeholder = '想说什么都可以写在这里……写完先封口留一盏灯，想听谁说话再叫她。';
  ta.style.cssText = 'width:100%;box-sizing:border-box;border:1px solid #DFD3BF;border-radius:10px;padding:10px 12px;background:#FAF5EC;color:#3A322C;font:inherit';
  try { ta.value = localStorage.getItem(DRAFT_KEY) || ''; } catch { /* ignore */ }
  ta.addEventListener('input', () => { try { localStorage.setItem(DRAFT_KEY, ta.value); } catch { /* ignore */ } });

  const optRow = mk('div');
  optRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;justify-content:space-between;align-items:center;margin-top:8px';
  const left = mk('div');
  left.style.cssText = 'display:flex;flex-wrap:wrap;gap:10px;align-items:center;font-size:12px';
  const idleLbl = mk('label');
  const idleChk = mk('input');
  idleChk.type = 'checkbox';
  idleChk.checked = true;
  idleLbl.append(idleChk, ' 允许伙伴空闲时来看看');
  const lampLbl = mk('label');
  const lampChk = mk('input');
  lampChk.type = 'checkbox';
  lampLbl.append(lampChk, ' 晚安留灯');
  const capLbl = mk('label');
  const capDate = mk('input');
  capDate.type = 'date';
  capDate.style.cssText = 'border:1px solid #D9CCB8;border-radius:6px;padding:2px 6px;background:#FFFDF8;font-size:12px';
  capLbl.append('未来拆封日 ', capDate);
  left.append(idleLbl, lampLbl, capLbl);

  const sendBtn = mk('button', 'coop-sp-seal', '封口投递');
  sendBtn.type = 'button';
  sendBtn.onclick = () => {
    const content = ta.value.trim();
    if (!content) return;
    void runStarpost({
      action: 'post', content, mood_tag: pickedMood, lamp_mode: lampChk.checked, allow_idle_check: idleChk.checked, unlock_date: capDate.value || '',
    }, idleChk.checked ? '已投递，伙伴空闲时会自己来看看并留一句话~' : '已收进星邮信箱，为你留着灯').then((ok) => {
      if (ok) { try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } }
    });
  };
  optRow.append(left, sendBtn);
  comp.append(tagRow, ta, optRow);
  shell.append(comp);

  // Filter pills
  const fRow = mk('div');
  fRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;align-items:center';
  for (const tag of ['全部', ...moodTags]) {
    const b = mk('button', `coop-sp-pill${activeFilter === tag ? ' is-on' : ''}`, tag);
    b.type = 'button';
    b.onclick = () => { activeFilter = tag; renderStarpostBoardPanel(host); };
    fRow.append(b);
  }
  if (dueCapsules > 0) fRow.append(mk('span', 'coop-sp-pill is-on', `✉️ ${dueCapsules} 封未来信到期可拆`));
  shell.append(fRow);

  const visible = activeFilter === '全部' ? posts : posts.filter((p) => p.mood_tag === activeFilter);
  const feed = mk('div');
  feed.style.cssText = 'display:grid;gap:12px';
  if (!visible.length) {
    feed.append(mk('p', 'coop-sp-muted', '信箱现在空空的，随时把今天的碎碎念、疲惫或开心事放进来。'));
  }

  for (const post of visible) {
    const card = mk('article', `coop-sp-card${post.lamp_mode ? ' is-lamp' : ''}`);
    const head = mk('div');
    head.style.cssText = 'display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;margin-bottom:6px';
    const hl = mk('div');
    hl.append(mk('span', 'coop-sp-dot'), mk('strong', '', post.mood_tag), mk('span', 'coop-sp-muted', ` · ${post.created_at.replace('T', ' ').slice(0, 16)}`));
    head.append(hl, mk('span', 'coop-sp-muted', post.pinned ? '📌 已置顶' : post.status_note));
    card.append(head);

    if (post.is_sealed) {
      card.append(mk('p', '', `✉️ 这封写给未来自己的信已用火漆封存，将于 ${post.unlock_date} 拆封`));
    } else if (post.unlock_date && !post.unsealed && today >= post.unlock_date) {
      const ub = mk('button', 'coop-sp-seal', `✨ 拆开写给 ${post.unlock_date} 的未来信`);
      ub.type = 'button';
      ub.onclick = () => void runStarpost({ action: 'unseal', post_id: post.post_id }, '未来信件已拆封');
      card.append(ub);
    } else {
      const body = mk('p', '', post.content);
      body.style.cssText = 'margin:6px 0;white-space:pre-wrap';
      card.append(body);

      if (post.replies.length) {
        const tl = mk('div', 'coop-sp-tl');
        for (const r of post.replies) {
          const row = mk('div');
          row.append(mk('strong', '', `${r.speaker_name}${r.sticker ? ` · ${r.sticker}` : ''}`), mk('p', '', r.text));
          tl.append(row);
        }
        card.append(tl);
      }

      const petReplies = post.replies.filter((r) => r.speaker !== 'owner');
      const replied = new Set(petReplies.map((r) => r.speaker));
      const inv = mk('div');
      inv.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center';
      if (petReplies.length < 2) {
        inv.append(mk('span', 'coop-sp-muted', '想听谁聊聊：'));
        for (const l of listeners) {
          if (replied.has(l.id)) continue;
          const b = mk('button', 'coop-sp-pill', `请${l.name}听听`);
          b.type = 'button';
          b.onclick = () => void runStarpost({ action: 'invite_reply', post_id: post.post_id, speaker_id: l.id, speaker_name: l.name }, `${l.name} 已经回信啦`);
          inv.append(b);
        }
      }
      card.append(inv);

      const foot = mk('div');
      foot.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;align-items:center';
      const pinBtn = mk('button', 'coop-sp-pill', post.pinned ? '取消置顶' : '置顶');
      pinBtn.type = 'button';
      pinBtn.onclick = () => void runStarpost({ action: 'pin', post_id: post.post_id }, '已更新置顶');
      const memBtn = mk('button', 'coop-sp-pill', post.saved_to_memory ? '已记进心里' : '请她记进心里');
      memBtn.type = 'button';
      memBtn.disabled = post.saved_to_memory;
      memBtn.onclick = () => void runStarpost({ action: 'save_memory', post_id: post.post_id }, '已记进本地记忆');
      const delBtn = mk('button', 'coop-sp-pill', '删除');
      delBtn.type = 'button';
      delBtn.onclick = () => void runStarpost({ action: 'delete', post_id: post.post_id }, '已删除');
      foot.append(pinBtn, memBtn, delBtn, mk('span', 'coop-sp-muted', '想接着深聊？直接去聊天窗口找她~'));
      card.append(foot);
    }
    feed.append(card);
  }
  shell.append(feed);
  container.append(shell);
}
