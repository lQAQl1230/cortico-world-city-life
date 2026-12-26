/**
 * Safe DOM renderer for Coopanion City Life v5.0 Digital Life & PC 2.0 tab.
 * Zero innerHTML: all user/external strings are bound via textContent.
 */

export interface DigitalV5PanelDeps {
  container: HTMLElement;
  runAction: (action: string, payload?: Record<string, unknown>, okMsg?: string) => Promise<boolean>;
  signal: AbortSignal;
  playSwitches: Record<'tavern_auto' | 'trpg_auto', (input: HTMLInputElement) => void>;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  cls = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
}

function makeBtn(label: string, onClick: () => void, signal: AbortSignal, primary = false): HTMLButtonElement {
  const b = el('button', primary ? 'cl-btn primary' : 'cl-btn', label);
  b.type = 'button';
  b.addEventListener('click', onClick, { signal });
  return b;
}

function makeCard(title: string, subtitle?: string): HTMLElement {
  const card = el('article', 'cl-card cl-d5-card');
  const head = el('div', 'cl-d5-head');
  head.append(el('strong', '', title));
  if (subtitle) head.append(el('span', 'cl-muted', subtitle));
  card.append(head);
  return card;
}

function renderTakeoutCard(d5: any, deps: DigitalV5PanelDeps): HTMLElement {
  const card = makeCard('外卖与自补充市集', `可支配 ¥${Number(d5.available_balance ?? 0).toFixed(2)}`);
  const row = el('div', 'cl-d5-list');
  for (const item of (d5.takeout_menu ?? []).slice(0, 6)) {
    const line = el('div', 'cl-d5-row');
    const total = Number(item.ref_price || 0) + Number(item.delivery_fee || 0);
    line.append(el('span', '', `${item.name}（${item.shop_name} · ¥${total}）`));
    line.append(makeBtn('点一份', () => { void deps.runAction('order_takeout', { item_id: item.item_id }, `已下单 ${item.name}`); }, deps.signal));
    row.append(line);
  }
  const mktBar = el('div', 'cl-d5-actions');
  mktBar.append(makeBtn('刷新本期市集上新', () => { void deps.runAction('refresh_market', {}, '已刷新 7 天市集上新'); }, deps.signal, true));
  const drops = el('div', 'cl-d5-list');
  for (const d of (d5.fresh_drops ?? []).slice(0, 4)) {
    const line = el('div', 'cl-d5-row');
    line.append(el('span', '', `✨ ${d.name}（¥${d.ref_price} · ${d.reason}）`));
    line.append(makeBtn('加心愿', () => {
      void deps.runAction('add_wish', { name: d.name, kind: d.kind, ref_price: d.ref_price, price_known: d.price_known, source_label: d.source_label }, `已加入心愿单：${d.name}`);
    }, deps.signal));
    drops.append(line);
  }
  const wishes = el('div', 'cl-d5-list');
  for (const w of (d5.wishlist ?? [])) {
    const line = el('div', 'cl-d5-row');
    line.append(el('span', '', `🎯 ${w.name}（¥${w.ref_price} · ${w.status === 'saving' ? '正在攒钱' : '心愿单'}）`));
    line.append(makeBtn('买下', () => { void deps.runAction('acquire_wish', { item_id: w.item_id }, `已买下 ${w.name}`); }, deps.signal));
    wishes.append(line);
  }
  card.append(row, mktBar, drops, wishes);
  return card;
}

function renderStoreCard(d5: any, deps: DigitalV5PanelDeps): HTMLElement {
  const libCount = Array.isArray(d5.game_library) ? d5.game_library.length : 0;
  const card = makeCard('单机游戏商城与个人库', `已入库 ${libCount} 款`);
  const libBox = el('div', 'cl-d5-list');
  for (const g of (d5.game_library ?? [])) {
    const line = el('div', 'cl-d5-row');
    line.append(el('span', '', `🎮 ${g.title}（${g.playtime_min || 0}m · ${g.progress_pct || 0}%）`));
    line.append(makeBtn('玩一局', () => { void deps.runAction('play_game', { game_id: g.game_id }, `游玩了《${g.title}》`); }, deps.signal, true));
    libBox.append(line);
  }
  const storeBox = el('div', 'cl-d5-list');
  for (const g of (d5.store_catalog ?? []).filter((x: any) => !x.owned)) {
    const line = el('div', 'cl-d5-row');
    const saleTag = g.on_sale ? ` · -${g.discount_pct}%${g.is_historic_low ? ' 史低' : ''}` : '';
    line.append(el('span', '', `🛒 ${g.title}（¥${g.final_price}${saleTag}）`));
    line.append(makeBtn('购买', () => {
      void deps.runAction('buy_game', { game_id: g.game_id, expected_price: g.final_price }, `已购入《${g.title}》`);
    }, deps.signal));
    storeBox.append(line);
  }
  card.append(libBox, storeBox);
  return card;
}

function renderLobbyCard(d5: any, deps: DigitalV5PanelDeps): HTMLElement {
  const peers: string[] = Array.isArray(d5.roommates) ? d5.roommates : [];
  const card = makeCard('网游联机大厅', peers.length ? `同城在线：${peers.join('、')}（未应约时默认本地NPC补位）` : '当前单人，匹配将使用显式本地NPC补位');
  const box = el('div', 'cl-d5-list');
  for (const g of (d5.online_catalog ?? [])) {
    const line = el('div', 'cl-d5-row');
    line.append(el('span', '', `🕹️ ${g.title}（${g.genre} · ${g.matches || 0}局/${g.wins || 0}胜）`));
    line.append(makeBtn('开一局(本地NPC补位)', () => {
      void deps.runAction('play_online', { game_id: g.game_id, with_peers: false }, `完成了《${g.title}》对局`);
    }, deps.signal, false));
    box.append(line);
  }
  const hist = el('div', 'cl-d5-list');
  for (const h of (d5.online_history ?? []).slice(-3).reverse()) {
    const tnames = Array.isArray(h.teammates) ? h.teammates.map((t: any) => t.name).join('、') : '';
    hist.append(el('div', 'cl-muted', `· ${h.title}（${h.won ? '胜' : '惜败'}${h.mvp ? '/MVP' : ''}）队友：${tnames}｜${h.banter}`));
  }
  card.append(box, hist);
  return card;
}

function renderStocksAndAutonomyCard(d5: any, deps: DigitalV5PanelDeps): HTMLElement {
  const risk = d5.risk ?? {};
  const auto = d5.autonomy ?? {};
  const sub = risk.loss_locked ? '今日已触发亏损红线停手' : `单笔上限 ¥${Number(risk.max_single_buy ?? 0).toFixed(2)}`;
  const card = makeCard('虚拟证券模拟盘 & 电脑自主开关', sub);
  card.append(el('p', 'cl-muted', '纯零花钱虚拟模拟，参考公开延迟行情，绝非投资建议。'));

  const topBar = el('div', 'cl-d5-actions');
  topBar.append(makeBtn('刷新今日公开行情', () => { void deps.runAction('refresh_quotes', {}, '已尝试刷新行情'); }, deps.signal, true));
  topBar.append(makeBtn('立即巡检一次电脑自主', () => { void deps.runAction('run_autonomy', {}, '已完成电脑自主巡检'); }, deps.signal));
  card.append(topBar);

  const qBox = el('div', 'cl-d5-list');
  for (const q of (d5.quotes ?? [])) {
    const line = el('div', 'cl-d5-row');
    const txt = q.fresh ? `${q.name} ¥${Number(q.price).toFixed(4)} (${q.change_pct >= 0 ? '+' : ''}${Number(q.change_pct).toFixed(2)}%)` : `${q.name}（今日行情未更新）`;
    line.append(el('span', '', txt));
    if (q.tradable && q.fresh && Number(risk.max_single_buy ?? 0) >= 10) {
      const amt = Number(Math.min(20, Number(risk.max_single_buy)).toFixed(2));
      line.append(makeBtn(`模拟买¥${amt.toFixed(2)}`, () => {
        void deps.runAction('buy_stock', { symbol: q.symbol, amount: amt, expected_price: q.price, client_order_id: `ui-${Date.now()}` }, `已模拟买入 ${q.name}`);
      }, deps.signal));
    }
    qBox.append(line);
  }
  const pBox = el('div', 'cl-d5-list');
  for (const p of (d5.positions ?? [])) {
    const line = el('div', 'cl-d5-row');
    const pnl = Number(p.unrealized_pnl ?? 0);
    const pnlText = p.price_fresh ? `浮盈 ${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)}` : '浮盈 待行情更新';
    line.append(el('span', '', `持仓 ${p.name} · 成本 ¥${Number(p.cost_basis).toFixed(2)} · ${pnlText}`));
    if (p.price_fresh && Number(p.current_price) > 0) {
      line.append(makeBtn('全部卖出', () => {
        void deps.runAction('sell_stock', { symbol: p.symbol, sell_pct: 100, expected_price: p.current_price, client_order_id: `sell-${Date.now()}` }, `已卖出 ${p.name}`);
      }, deps.signal));
    }
    pBox.append(line);
  }

  const toggleGrid = el('div', 'cl-d5-toggles');
  const defs: Array<[string, string]> = [
    ['online_stocks_enabled', '允许联网读取公开行情（默认关）'],
    ['store_play_auto', '自主游玩单机库游戏'],
    ['store_browse_auto', '自主逛商城加心愿单'],
    ['store_buy_auto', '自主购买单机游戏（默认关）'],
    ['lobby_auto', '自主联机开黑'],
    ['stocks_auto', '自主轻量模拟交易（默认关）'],
  ];
  for (const [key, label] of defs) {
    const lbl = el('label', 'cl-check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(auto[key]);
    cb.addEventListener('change', async () => {
      const next = cb.checked;
      const ok = await deps.runAction('update_autonomy', { [key]: next }, `已更新：${label}`);
      if (!ok) cb.checked = !next;
    }, { signal: deps.signal });
    lbl.append(cb, label);
    toggleGrid.append(lbl);
  }
  for (const key of ['tavern_auto','trpg_auto'] as const) {
    const label = el('label','cl-check');
    const cb = el('input');
    cb.type = 'checkbox';
    cb.name = key;
    deps.playSwitches[key](cb);
    label.append(cb,key === 'tavern_auto' ? '自主游玩迷你酒馆' : '自主游玩跑团桌');
    toggleGrid.append(label);
  }
  card.append(qBox, pBox, toggleGrid);
  return card;
}

export function renderDigitalV5Panel(state: any, deps: DigitalV5PanelDeps): void {
  const box = deps.container;
  box.replaceChildren();
  const d5 = state?.digital_v5;
  if (!d5) {
    box.append(el('p', 'cl-muted', '数字生活数据正在加载中…'));
    return;
  }
  const sleep = state?.sleep_state;
  if (sleep?.is_sleeping) {
    box.append(el('div', 'cl-banner', `💤 ${sleep.label}（预计 ${sleep.wake_at} 醒来）· 睡眠期间已自动暂停电脑自主行为`));
  }
  const grid = el('div', 'cl-grid-2 cl-d5-grid');
  grid.append(
    renderTakeoutCard(d5, deps),
    renderStoreCard(d5, deps),
    renderLobbyCard(d5, deps),
    renderStocksAndAutonomyCard(d5, deps),
  );
  box.append(grid);
}
