/**
 * Coopanion WebUI Client Bundle for `world:city-life`.
 * Communicates strictly via `ctx.invoke` / `ctx.invokeBinary` (type-only `cortico/*` import).
 */
import type { WebUiClientBundle, WebUiPanel, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import './style.css';

interface CityPoi {
  poi_id: string;
  name: string;
  category: string;
  norm_x: number;
  norm_y: number;
  is_indoor: boolean;
  services: string[];
  price_min: number;
  price_max: number;
  gift_candidates: string[];
}

interface LifeBlock {
  block_id: string;
  start_at: string;
  end_at: string;
  poi_id: string;
  poi_name: string;
  activity: string;
  mood: string;
  status: string;
  image_file?: string;
}

interface TransportMode {
  id: string;
  name: string;
  enabled: boolean;
  speed_kmh: number;
  max_walk_km: number;
  cost: number;
  rain_available: boolean;
}

interface OwnerSlot {
  start: string;
  end: string;
  status: 'work' | 'free' | 'rest';
  poi_id: string;
}

interface StateSnapshot {
  date: string;
  tomorrow_date: string;
  city_map: { city_name: string; home_poi_id: string; pois: CityPoi[] };
  weather: { city: string; condition: string; temp_c: number; temp_min_c: number; temp_max_c: number; is_rain: boolean };
  plan: { date: string; summary: string; weather_note: string; blocks: LifeBlock[] } | null;
  tomorrow_plan: { date: string; summary: string; blocks: LifeBlock[] } | null;
  active_block: LifeBlock | null;
  home_poi: CityPoi;
  owner_schedule: { weekday: OwnerSlot[]; weekend: OwnerSlot[]; today: OwnerSlot[] };
  wallet: {
    balance: number;
    daily_allowance: number;
    transactions: Array<{ at: string; note: string; amount: number }>;
    gifts: Array<{ gift_id: string; name: string; delivered: boolean; price: number }>;
  };
  transports: TransportMode[];
  memories: Array<{ id: string; category: string; summary: string; date: string }>;
  updates: string[];
  settings: {
    cityName: string;
    characterName: string;
    petAvatar: 'cat' | 'whale' | 'star';
    rainToIndoor: boolean;
    enableComfy: boolean;
    autoFillImages: boolean;
    imageWindowStart: string;
    imageWindowEnd: string;
    comfyUrl: string;
    checkpointName: string;
    prepareImagesWithPlan: boolean;
  };
}

const CAT_META: Record<string, { label: string; color: string }> = {
  home: { label: '家', color: '#d96b52' },
  metro: { label: '地铁', color: '#2e6fd8' },
  bus_stop: { label: '公交', color: '#1a948a' },
  park: { label: '公园', color: '#3b9a57' },
  mall: { label: '商圈', color: '#b45491' },
  food_street: { label: '小吃街', color: '#d97c38' },
  campus: { label: '校园', color: '#4d8fa3' },
  other: { label: '展馆/店', color: '#64748b' },
};

const AVATAR_EMOJI: Record<string, string> = {
  cat: '🐱',
  whale: '🐳',
  star: '⭐',
};

const consolePanel: WebUiPanel = {
  mount(ctx: WebUiPanelContext) {
    const { root, signal } = ctx;
    root.classList.add('cl-root');

    let state: StateSnapshot | null = null;
    let activeTab = 'map';
    let selectedPoiId: string | null = null;
    let camera = { zoom: 1, x: 0, y: 0 };
    let dragging: { id: number; startX: number; startY: number; panX: number; panY: number; moved: boolean } | null = null;
    let statusMsg = '';
    const blobUrls = new Map<string, string>();
    ctx.own({
      dispose() {
        for (const u of blobUrls.values()) URL.revokeObjectURL(u);
        blobUrls.clear();
      },
    });

    root.innerHTML = `
      <div class="cl-shell">
        <header class="cl-header">
          <div id="cl-avatar" class="cl-avatar">🐱</div>
          <div class="cl-head-meta">
            <strong id="cl-char-name">小伴</strong>
            <span id="cl-loc-text" class="cl-muted">准备出门逛逛</span>
            <span id="cl-weather-pill" class="cl-pill">—</span>
            <span id="cl-summary-text" class="cl-muted">正在加载城市数据…</span>
          </div>
          <button id="cl-refresh" class="cl-btn" type="button">刷新</button>
        </header>

        <nav class="cl-tabs" role="tablist">
          <button class="cl-tab is-active" data-tab="map" type="button">地图与地点</button>
          <button class="cl-tab" data-tab="status" type="button">今日状态与明日剧本</button>
          <button class="cl-tab" data-tab="settings" type="button">导图与开关</button>
          <button class="cl-tab" data-tab="owner" type="button">我的时间表</button>
          <button class="cl-tab" data-tab="economy" type="button">钱包与礼物</button>
          <button class="cl-tab" data-tab="transports" type="button">交通方式</button>
        </nav>

        <section id="cl-tab-map" class="cl-panel">
          <div class="cl-map-layout">
            <div class="cl-card cl-map-card">
              <div class="cl-map-top">
                <span id="cl-map-city"><strong>城市地图</strong> · 滚轮缩放 / 拖拽平移</span>
                <label class="cl-check"><input id="cl-add-toggle" type="checkbox">＋点图设地点</label>
              </div>
              <div class="cl-stage">
                <canvas id="cl-canvas"></canvas>
                <div class="cl-zoom-box">
                  <button id="cl-zoom-in" class="cl-btn" type="button">＋</button>
                  <button id="cl-zoom-out" class="cl-btn" type="button">−</button>
                  <button id="cl-recenter" class="cl-btn" type="button">全图</button>
                  <output id="cl-zoom-label">1.0x</output>
                </div>
                <div class="cl-legend">
                  <span>🏠 家</span><span>🔵 地铁</span><span>🟢 公园</span><span>🟣 商圈</span><span>🟠 小吃街</span>
                </div>
              </div>
            </div>
            <aside class="cl-card">
              <div style="display:flex;justify-content:space-between;align-items:center">
                <strong>地点列表</strong>
                <span id="cl-poi-count" class="cl-muted">0 个</span>
              </div>
              <p class="cl-muted">勾选“点图设地点”后轻点画布可设新点；点击下方地点或图标可修改。</p>
              <ul id="cl-poi-list" class="cl-poi-list"></ul>
            </aside>
          </div>
        </section>

        <section id="cl-tab-status" class="cl-panel" hidden>
          <div class="cl-actions">
            <button id="cl-gen-today" class="cl-btn primary" type="button">立即生成今日剧本</button>
            <button id="cl-gen-tomorrow" class="cl-btn" type="button">提前准备明日剧本</button>
            <label class="cl-check"><input id="cl-plan-with-images" type="checkbox">同时让 ComfyUI 准备配图</label>
            <button id="cl-reject-toggle" class="cl-btn" type="button">驳回微调明日剧本</button>
            <span id="cl-action-msg" class="cl-muted"></span>
          </div>
          <div id="cl-reject-box" class="cl-card" style="margin-bottom:12px" hidden>
            <div class="cl-field"><label>微调意见（最多2轮）<input id="cl-reject-input" class="cl-input" placeholder="例如：明日下午想安排安静看书或去咖啡店"></label></div>
            <div style="display:flex;gap:8px"><button id="cl-reject-send" class="cl-btn primary" type="button">按意见重排明日</button><button id="cl-reject-cancel" class="cl-btn" type="button">取消</button></div>
          </div>
          <div class="cl-grid-2">
            <div class="cl-card">
              <strong>实时天气</strong>
              <p id="cl-weather-detail" style="margin:8px 0"></p>
              <strong>近期生活随笔</strong>
              <ul id="cl-mem-list" style="padding-left:18px;margin:6px 0"></ul>
            </div>
            <div class="cl-card">
              <div style="display:flex;justify-content:space-between"><strong>当天行程安排</strong><span id="cl-plan-date" class="cl-muted"></span></div>
              <div id="cl-timeline" class="cl-timeline"></div>
            </div>
          </div>
          <div class="cl-card" style="margin-top:12px">
            <div style="display:flex;justify-content:space-between"><strong>明日剧本卡（提前一天准备）</strong><span id="cl-tm-date" class="cl-muted"></span></div>
            <div id="cl-tm-timeline" class="cl-tomorrow-grid"></div>
          </div>
          <div class="cl-card" style="margin-top:12px">
            <div style="display:flex;justify-content:space-between;align-items:center">
              <strong>本周回顾</strong>
              <button id="cl-week-btn" class="cl-btn" type="button">生成本周卡片</button>
            </div>
            <p class="cl-muted" id="cl-week-msg">汇总这一周去过哪、花了多少、遇见谁。</p>
            <div id="cl-week-card"></div>
          </div>
        </section>

        <section id="cl-tab-settings" class="cl-panel" hidden>
          <div class="cl-grid-3">
            <div class="cl-card">
              <strong>免截图自动导图</strong>
              <p class="cl-muted">填城市名或地标即可通过 OpenStreetMap 抓图；如有高德 Web Key 也可填上。</p>
              <div class="cl-field"><label>城市 / 地标<input id="cl-import-addr" class="cl-input" value="上海人民广场"></label></div>
              <div class="cl-field"><label>半径（公里）<input id="cl-import-radius" class="cl-input" type="number" min="0.5" max="20" step="0.5" value="4"></label></div>
              <div class="cl-field"><label>高德 Web Key（选填）<input id="cl-amap-key" class="cl-input" type="password" placeholder="留空走 OpenStreetMap"></label></div>
              <button id="cl-auto-import" class="cl-btn primary" type="button">一键抓取生成地图</button>
            </div>
            <div class="cl-card">
              <strong>基础形象与生活偏好</strong>
              <div class="cl-field"><label>城市名<input id="cl-set-city" class="cl-input"></label></div>
              <div class="cl-field"><label>伙伴称呼<input id="cl-set-name" class="cl-input"></label></div>
              <div class="cl-field"><label>Q版地图头像<select id="cl-set-avatar" class="cl-select"><option value="cat">小猫伙伴 🐱</option><option value="whale">小鲸鱼伙伴 🐳</option><option value="star">星光伙伴 ⭐</option></select></label></div>
              <label class="cl-check" style="margin-bottom:10px"><input id="cl-set-rain" type="checkbox">雨天自动把室外行程改到室内</label>
              <button id="cl-save-basic" class="cl-btn primary" type="button">保存基础设置</button>
            </div>
            <div class="cl-card">
              <strong>ComfyUI 配图开关（按需启用）</strong>
              <p class="cl-muted">没有装 ComfyUI 时保持关闭即可，全功能不受影响。</p>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-comfy" type="checkbox">启用 ComfyUI 场景配图调用</label>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-autofill" type="checkbox">允许白天缺图时立刻补画</label>
              <div class="cl-grid-2">
                <div class="cl-field"><label>窗口开始<input id="cl-set-wstart" class="cl-input" type="time" value="07:00"></label></div>
                <div class="cl-field"><label>窗口结束<input id="cl-set-wend" class="cl-input" type="time" value="22:00"></label></div>
              </div>
              <div class="cl-field"><label>ComfyUI 地址<input id="cl-set-comfyurl" class="cl-input" value="http://127.0.0.1:8188"></label></div>
              <div class="cl-field"><label>大模型文件名（留空自动识别）<input id="cl-set-ckpt" class="cl-input" placeholder="留空自动读取 ComfyUI 第一个模型"></label></div>
              <button id="cl-save-comfy" class="cl-btn primary" type="button">保存 ComfyUI 设置</button>
            </div>
          </div>
        </section>

        <section id="cl-tab-owner" class="cl-panel" hidden>
          <div class="cl-card">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <strong>我的作息时间表</strong>
              <select id="cl-sched-kind" class="cl-select" style="width:auto"><option value="weekday">工作日</option><option value="weekend">周末</option><option value="today">今日临时</option></select>
            </div>
            <div id="cl-sched-rows"></div>
            <div style="display:flex;gap:8px;margin-top:8px"><button id="cl-sched-add" class="cl-btn" type="button">＋添加时段</button><button id="cl-sched-save" class="cl-btn primary" type="button">保存时间表</button></div>
          </div>
        </section>

        <section id="cl-tab-economy" class="cl-panel" hidden>
          <div class="cl-grid-2">
            <div class="cl-card">
              <strong>伙伴钱包</strong>
              <p style="font-size:24px;font-weight:700;margin:8px 0" id="cl-balance">¥0.00</p>
              <div class="cl-field"><label>每日零花钱（元）<input id="cl-daily-allow" class="cl-input" type="number" min="0" step="1"></label></div>
              <button id="cl-save-allow" class="cl-btn" type="button">保存每日额度</button>
              <div class="cl-field" style="margin-top:10px"><label>临时发一笔（元）<input id="cl-grant-amt" class="cl-input" type="number" min="1" step="1" value="20"></label></div>
              <button id="cl-grant-btn" class="cl-btn primary" type="button">发放零花钱</button>
              <ul id="cl-tx-list" style="padding-left:18px;margin-top:10px"></ul>
            </div>
            <div class="cl-card">
              <strong>礼物背包</strong>
              <div id="cl-gift-list" style="display:flex;flex-direction:column;gap:8px;margin-top:8px"></div>
            </div>
          </div>
        </section>

        <section id="cl-tab-transports" class="cl-panel" hidden>
          <div class="cl-card">
            <strong>出行交通工具</strong>
            <p class="cl-muted">规划出行路线时会根据距离、费用和雨天条件自动选择。</p>
            <div id="cl-tr-rows" style="margin-top:8px"></div>
            <div style="display:flex;gap:8px;margin-top:8px"><button id="cl-tr-add" class="cl-btn" type="button">＋添加交通工具</button><button id="cl-tr-save" class="cl-btn primary" type="button">保存交通方式</button></div>
          </div>
        </section>
      </div>

      <div id="cl-poi-modal" class="cl-modal-backdrop" hidden>
        <div class="cl-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong id="cl-poi-modal-title">编辑地点</strong>
            <button id="cl-poi-close" class="cl-btn" type="button">×</button>
          </div>
          <input id="cl-poi-id" type="hidden"><input id="cl-poi-x" type="hidden"><input id="cl-poi-y" type="hidden">
          <div class="cl-field"><label>地点名称<input id="cl-poi-name" class="cl-input" required></label></div>
          <div class="cl-field"><label>类型<select id="cl-poi-cat" class="cl-select"><option value="home">家</option><option value="metro">地铁站</option><option value="bus_stop">公交站</option><option value="park">公园</option><option value="mall">商圈</option><option value="food_street">小吃街</option><option value="campus">校园</option><option value="other">展馆或小店</option></select></label></div>
          <div class="cl-field"><label>服务标签（逗号分隔）<input id="cl-poi-srv" class="cl-input" placeholder="咖啡, 看书, 散步"></label></div>
          <div class="cl-field"><label>可买礼物示例（逗号分隔）<input id="cl-poi-gifts" class="cl-input" placeholder="书签, 明信片"></label></div>
          <div style="display:flex;gap:12px;margin:8px 0">
            <label class="cl-check"><input id="cl-poi-indoor" type="checkbox">室内</label>
            <label class="cl-check"><input id="cl-poi-home" type="checkbox">设为小窝</label>
          </div>
          <div style="display:flex;justify-content:flex-end;gap:8px">
            <button id="cl-poi-del" class="cl-btn danger" type="button" hidden>删除</button>
            <button id="cl-poi-save" class="cl-btn primary" type="button">保存地点</button>
          </div>
        </div>
      </div>

      <div id="cl-photo-modal" class="cl-modal-backdrop" hidden>
        <div class="cl-modal">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong id="cl-photo-title">现场生活照</strong>
            <button id="cl-photo-close" class="cl-btn" type="button">×</button>
          </div>
          <img id="cl-photo-img" alt="场景配图">
          <p id="cl-photo-meta" class="cl-muted"></p>
        </div>
      </div>
    `;

    const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
    const canvas = q<HTMLCanvasElement>('#cl-canvas');
    const cctx = canvas.getContext('2d')!;

    function projection() {
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 420;
      const scale = Math.max(0.1, Math.min((w - 60) / 1000, (h - 60) / 1000));
      const s = scale * camera.zoom;
      const x = (w - 1000 * s) / 2 + camera.x;
      const y = (h - 1000 * s) / 2 + camera.y;
      return { s, x, y, toScreen: (nx: number, ny: number) => ({ sx: x + nx * s, sy: y + ny * s }) };
    }

    function resizeCanvas() {
      const box = canvas.parentElement;
      if (!box) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = box.clientWidth || 640;
      const h = box.clientHeight || 420;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      cctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMap();
    }

    function drawMap() {
      const w = canvas.clientWidth || 640;
      const h = canvas.clientHeight || 420;
      cctx.clearRect(0, 0, w, h);
      cctx.fillStyle = '#f2f4f7';
      cctx.fillRect(0, 0, w, h);
      const p = projection();

      // Gaode-style river belt + parks + road grid
      cctx.fillStyle = '#a8d7f5';
      cctx.beginPath();
      const rv1 = p.toScreen(790, 0), rv2 = p.toScreen(860, 0), rv3 = p.toScreen(885, 1000), rv4 = p.toScreen(805, 1000);
      cctx.moveTo(rv1.sx, rv1.sy); cctx.lineTo(rv2.sx, rv2.sy); cctx.lineTo(rv3.sx, rv3.sy); cctx.lineTo(rv4.sx, rv4.sy); cctx.closePath(); cctx.fill();

      for (const poi of state?.city_map.pois ?? []) {
        if (poi.category !== 'park') continue;
        const sc = p.toScreen(poi.norm_x, poi.norm_y);
        cctx.fillStyle = '#ccead1';
        cctx.beginPath();
        cctx.ellipse(sc.sx, sc.sy, 46 * Math.sqrt(camera.zoom), 32 * Math.sqrt(camera.zoom), 0, 0, Math.PI * 2);
        cctx.fill();
      }

      // Secondary roads
      cctx.strokeStyle = '#ffffff';
      cctx.lineWidth = Math.max(3, 4.5 * Math.sqrt(camera.zoom));
      for (const line of [[140, 260, 920, 260], [100, 480, 940, 480], [140, 690, 910, 690], [320, 80, 320, 920], [560, 80, 560, 920]]) {
        const a = p.toScreen(line[0], line[1]), b = p.toScreen(line[2], line[3]);
        cctx.beginPath(); cctx.moveTo(a.sx, a.sy); cctx.lineTo(b.sx, b.sy); cctx.stroke();
      }
      // Main Gaode yellow-orange avenues
      cctx.strokeStyle = '#f7ca74';
      cctx.lineWidth = Math.max(5, 7 * Math.sqrt(camera.zoom));
      for (const line of [[80, 355, 950, 345], [80, 585, 950, 580], [440, 60, 445, 940], [670, 60, 665, 940]]) {
        const a = p.toScreen(line[0], line[1]), b = p.toScreen(line[2], line[3]);
        cctx.beginPath(); cctx.moveTo(a.sx, a.sy); cctx.lineTo(b.sx, b.sy); cctx.stroke();
      }

      const pois = state?.city_map.pois ?? [];
      const activePoi = pois.find((x) => x.poi_id === state?.active_block?.poi_id) ?? state?.home_poi ?? pois[0];
      if (state?.home_poi && activePoi && activePoi.poi_id !== state.home_poi.poi_id) {
        const a = p.toScreen(state.home_poi.norm_x, state.home_poi.norm_y);
        const b = p.toScreen(activePoi.norm_x, activePoi.norm_y);
        cctx.save();
        cctx.setLineDash([6, 5]);
        cctx.strokeStyle = '#3b82f6';
        cctx.lineWidth = 2.2;
        cctx.beginPath(); cctx.moveTo(a.sx, a.sy); cctx.lineTo(b.sx, b.sy); cctx.stroke();
        cctx.restore();
      }

      const showTransit = camera.zoom >= 1.2;
      cctx.font = '11px system-ui, sans-serif';
      for (const poi of pois) {
        if (!showTransit && (poi.category === 'bus_stop' || poi.category === 'metro')) continue;
        const sc = p.toScreen(poi.norm_x, poi.norm_y);
        const meta = CAT_META[poi.category] ?? CAT_META.other;
        cctx.fillStyle = meta.color;
        cctx.beginPath();
        cctx.arc(sc.sx, sc.sy, poi.poi_id === selectedPoiId ? 9 : 6.5, 0, Math.PI * 2);
        cctx.fill();
        cctx.strokeStyle = '#fff';
        cctx.lineWidth = 2;
        cctx.stroke();

        const label = poi.category === 'home' ? `🏠 ${poi.name}` : poi.name;
        const tw = cctx.measureText(label).width;
        cctx.fillStyle = 'rgba(255,255,255,0.88)';
        cctx.fillRect(sc.sx + 9, sc.sy - 9, tw + 8, 17);
        cctx.fillStyle = '#24332a';
        cctx.fillText(label, sc.sx + 13, sc.sy + 3);
      }

      if (activePoi && state) {
        const sc = p.toScreen(activePoi.norm_x, activePoi.norm_y);
        cctx.fillStyle = '#fff';
        cctx.beginPath(); cctx.arc(sc.sx, sc.sy - 14, 15, 0, Math.PI * 2); cctx.fill();
        cctx.strokeStyle = '#d96b52'; cctx.lineWidth = 2; cctx.stroke();
        cctx.font = '17px system-ui, sans-serif';
        cctx.textAlign = 'center';
        cctx.fillText(AVATAR_EMOJI[state.settings.petAvatar] ?? '🐱', sc.sx, sc.sy - 8);
        cctx.textAlign = 'left';
      }
      q('#cl-zoom-label').textContent = `${camera.zoom.toFixed(1)}x`;
    }

    async function loadThumb(fileName: string, imgEl: HTMLImageElement) {
      if (blobUrls.has(fileName)) { imgEl.src = blobUrls.get(fileName)!; return; }
      try {
        const blob = await ctx.invokeBinary('media', [fileName]);
        const url = URL.createObjectURL(blob);
        blobUrls.set(fileName, url);
        imgEl.src = url;
      } catch {
        imgEl.alt = '配图暂不可用';
      }
    }

    /** 按当前时间重算显示状态：浏览器休眠或面板缓存会让服务端状态过期。 */
    function effectiveStatus(blk: LifeBlock): string {
      if (blk.status === 'cancelled') return 'cancelled';
      const start = new Date(blk.start_at).getTime();
      const end = new Date(blk.end_at).getTime();
      if (!Number.isFinite(start) || !Number.isFinite(end)) return blk.status || 'planned';
      const now = Date.now();
      if (now >= end) return 'completed';
      if (now >= start) return 'active';
      return blk.status === 'modified' ? 'modified' : 'planned';
    }

    function renderBlocks(container: HTMLElement, blocks: LifeBlock[], emptyMsg: string) {
      container.replaceChildren();
      if (!blocks.length) {
        container.append(Object.assign(document.createElement('p'), { className: 'cl-muted', textContent: emptyMsg }));
        return;
      }
      for (const blk of blocks) {
        const row = document.createElement('div');
        row.className = `cl-row ${effectiveStatus(blk)}`;
        const info = document.createElement('div');
        info.style.flex = '1';
        info.innerHTML = `<div><strong>${blk.start_at.slice(11, 16)}–${blk.end_at.slice(11, 16)}</strong> · ${ctx.ui.esc(blk.poi_name)}</div><div class="cl-muted">${ctx.ui.esc(blk.activity)}</div>`;
        row.append(info);
        if (blk.image_file) {
          const btn = document.createElement('button');
          btn.type = 'button'; btn.className = 'cl-thumb';
          const img = document.createElement('img');
          btn.append(img);
          void loadThumb(blk.image_file, img);
          btn.addEventListener('click', () => {
            q('#cl-photo-title').textContent = blk.poi_name;
            q('#cl-photo-meta').textContent = `${blk.start_at.slice(11, 16)}–${blk.end_at.slice(11, 16)} · ${blk.activity}`;
            void loadThumb(blk.image_file!, q<HTMLImageElement>('#cl-photo-img'));
            q('#cl-photo-modal').hidden = false;
          }, { signal });
          row.append(btn);
        }
        container.append(row);
      }
    }

    function renderAll() {
      if (!state) return;
      q('#cl-avatar').textContent = AVATAR_EMOJI[state.settings.petAvatar] ?? '🐱';
      q('#cl-char-name').textContent = state.settings.characterName || '小伴';
      q('#cl-loc-text').textContent = state.active_block ? `${state.active_block.poi_name}` : '准备出发';
      q('#cl-weather-pill').textContent = `${state.weather.temp_c}°C · ${state.weather.condition}`;
      q('#cl-summary-text').textContent = state.active_block?.activity || state.updates[0] || '';
      q('#cl-map-city').innerHTML = `<strong>${ctx.ui.esc(state.city_map.city_name)}</strong> · 共 ${state.city_map.pois.length} 个地点`;
      q('#cl-poi-count').textContent = `${state.city_map.pois.length} 个`;

      const list = q('#cl-poi-list');
      list.replaceChildren();
      for (const poi of state.city_map.pois) {
        const li = document.createElement('li');
        li.className = `cl-poi-item${poi.poi_id === selectedPoiId ? ' is-selected' : ''}`;
        const meta = CAT_META[poi.category] ?? CAT_META.other;
        const left = document.createElement('div');
        left.innerHTML = `<strong>${ctx.ui.esc(poi.name)}</strong><div class="cl-muted">${meta.label} · ${poi.is_indoor ? '室内' : '室外'}</div>`;
        const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn', textContent: '编辑' });
        btn.addEventListener('click', () => openPoiModal(poi), { signal });
        li.append(left, btn);
        list.append(li);
      }

      q('#cl-weather-detail').textContent = `${state.weather.city}：${state.weather.condition}，当前 ${state.weather.temp_c}°C（${state.weather.temp_min_c}~${state.weather.temp_max_c}°C）`;
      const memUl = q('#cl-mem-list');
      memUl.replaceChildren();
      for (const m of state.memories.slice(0, 8)) {
        memUl.append(Object.assign(document.createElement('li'), { textContent: `[${m.category}] ${m.summary}` }));
      }
      q('#cl-plan-date').textContent = state.plan?.date || state.date;
      renderBlocks(q('#cl-timeline'), state.plan?.blocks ?? [], '今天还没生成剧本，点击上方生成按钮即可。');
      q('#cl-tm-date').textContent = state.tomorrow_plan ? `${state.tomorrow_plan.date} · 已准备 ${state.tomorrow_plan.blocks.length} 段` : `${state.tomorrow_date} · 尚未提前准备`;
      renderBlocks(q('#cl-tm-timeline'), state.tomorrow_plan?.blocks ?? [], '可随时点上方「提前准备明日剧本」预先规划明天。');

      q<HTMLInputElement>('#cl-plan-with-images').checked = Boolean(state.settings.prepareImagesWithPlan);
      q<HTMLInputElement>('#cl-set-city').value = state.settings.cityName;
      q<HTMLInputElement>('#cl-set-name').value = state.settings.characterName;
      q<HTMLSelectElement>('#cl-set-avatar').value = state.settings.petAvatar;
      q<HTMLInputElement>('#cl-set-rain').checked = state.settings.rainToIndoor;
      q<HTMLInputElement>('#cl-set-comfy').checked = state.settings.enableComfy;
      q<HTMLInputElement>('#cl-set-autofill').checked = state.settings.autoFillImages;
      q<HTMLInputElement>('#cl-set-wstart').value = state.settings.imageWindowStart;
      q<HTMLInputElement>('#cl-set-wend').value = state.settings.imageWindowEnd;
      q<HTMLInputElement>('#cl-set-comfyurl').value = state.settings.comfyUrl;
      q<HTMLInputElement>('#cl-set-ckpt').value = state.settings.checkpointName;
      if (statusMsg) q('#cl-action-msg').textContent = statusMsg;

      renderScheduleRows();
      renderEconomy();
      renderTransportRows();
      drawMap();
    }

    function openPoiModal(poi: CityPoi | null, nx = 500, ny = 500) {
      q('#cl-poi-modal-title').textContent = poi ? '修改地点' : '新增城市地点';
      q<HTMLInputElement>('#cl-poi-id').value = poi?.poi_id || '';
      q<HTMLInputElement>('#cl-poi-x').value = String(Math.round(poi?.norm_x ?? nx));
      q<HTMLInputElement>('#cl-poi-y').value = String(Math.round(poi?.norm_y ?? ny));
      q<HTMLInputElement>('#cl-poi-name').value = poi?.name || '';
      q<HTMLSelectElement>('#cl-poi-cat').value = poi?.category || 'other';
      q<HTMLInputElement>('#cl-poi-srv').value = (poi?.services ?? []).join(', ');
      q<HTMLInputElement>('#cl-poi-gifts').value = (poi?.gift_candidates ?? []).join(', ');
      q<HTMLInputElement>('#cl-poi-indoor').checked = poi?.is_indoor ?? true;
      q<HTMLInputElement>('#cl-poi-home').checked = poi?.poi_id === state?.city_map.home_poi_id;
      q('#cl-poi-del').hidden = !poi || poi.poi_id === state?.city_map.home_poi_id;
      q('#cl-poi-modal').hidden = false;
    }

    function renderScheduleRows() {
      if (!state) return;
      const kind = q<HTMLSelectElement>('#cl-sched-kind').value as 'weekday' | 'weekend' | 'today';
      const rows = state.owner_schedule[kind] ?? [];
      const box = q('#cl-sched-rows');
      box.replaceChildren();
      rows.forEach((slot, idx) => {
        const row = document.createElement('div'); row.className = 'cl-edit-row';
        const sIn = Object.assign(document.createElement('input'), { className: 'cl-input', value: slot.start, placeholder: '09:00' });
        const eIn = Object.assign(document.createElement('input'), { className: 'cl-input', value: slot.end, placeholder: '18:00' });
        const stSel = document.createElement('select'); stSel.className = 'cl-select';
        stSel.innerHTML = '<option value="work">工作学习</option><option value="free">空闲陪伴</option><option value="rest">睡觉休息</option>';
        stSel.value = slot.status;
        const del = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn danger', textContent: '删除' });
        sIn.addEventListener('change', () => { slot.start = sIn.value; }, { signal });
        eIn.addEventListener('change', () => { slot.end = eIn.value; }, { signal });
        stSel.addEventListener('change', () => { slot.status = stSel.value as OwnerSlot['status']; }, { signal });
        del.addEventListener('click', () => { rows.splice(idx, 1); renderScheduleRows(); }, { signal });
        row.append(sIn, eIn, stSel, del);
        box.append(row);
      });
    }

    function renderEconomy() {
      if (!state) return;
      q('#cl-balance').textContent = `¥${state.wallet.balance.toFixed(2)}`;
      q<HTMLInputElement>('#cl-daily-allow').value = String(state.wallet.daily_allowance);
      const txUl = q('#cl-tx-list'); txUl.replaceChildren();
      for (const tx of state.wallet.transactions.slice(0, 10)) {
        txUl.append(Object.assign(document.createElement('li'), { textContent: `${tx.at} · ${tx.note} · ${tx.amount >= 0 ? '+' : ''}¥${tx.amount}` }));
      }
      const gBox = q('#cl-gift-list'); gBox.replaceChildren();
      for (const g of state.wallet.gifts) {
        const r = document.createElement('div'); r.className = 'cl-row';
        r.append(Object.assign(document.createElement('span'), { textContent: g.name, style: 'flex:1' }));
        const b = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn', textContent: g.delivered ? '已送出' : '标记送出', disabled: g.delivered });
        b.addEventListener('click', () => void callAction('deliverGift', [{ gift_id: g.gift_id }], '礼物已标记送出'), { signal });
        r.append(b);
        gBox.append(r);
      }
    }

    function renderTransportRows() {
      if (!state) return;
      const box = q('#cl-tr-rows'); box.replaceChildren();
      state.transports.forEach((tr, idx) => {
        const row = document.createElement('div'); row.className = 'cl-edit-row';
        const en = Object.assign(document.createElement('input'), { type: 'checkbox', checked: tr.enabled });
        const nm = Object.assign(document.createElement('input'), { className: 'cl-input', value: tr.name });
        const sp = Object.assign(document.createElement('input'), { className: 'cl-input', type: 'number', value: String(tr.speed_kmh) });
        const co = Object.assign(document.createElement('input'), { className: 'cl-input', type: 'number', value: String(tr.cost) });
        const rn = Object.assign(document.createElement('input'), { type: 'checkbox', checked: tr.rain_available });
        const del = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn danger', textContent: '删' });
        en.addEventListener('change', () => { tr.enabled = en.checked; }, { signal });
        nm.addEventListener('change', () => { tr.name = nm.value; }, { signal });
        sp.addEventListener('change', () => { tr.speed_kmh = Number(sp.value); }, { signal });
        co.addEventListener('change', () => { tr.cost = Number(co.value); }, { signal });
        rn.addEventListener('change', () => { tr.rain_available = rn.checked; }, { signal });
        del.addEventListener('click', () => { state!.transports.splice(idx, 1); renderTransportRows(); }, { signal });
        const rnWrap = document.createElement('label'); rnWrap.className = 'cl-check'; rnWrap.append(rn, '雨天可用');
        const enWrap = document.createElement('label'); enWrap.className = 'cl-check'; enWrap.append(en, nm);
        row.append(enWrap, sp, co, rnWrap, del);
        box.append(row);
      });
    }

    async function refreshState() {
      state = await ctx.invoke<StateSnapshot>('state');
      renderAll();
    }

    async function callAction(method: string, args: unknown[], okMsg: string) {
      statusMsg = '处理中…'; q('#cl-action-msg').textContent = statusMsg;
      try {
        const res = await ctx.invoke<{ state?: StateSnapshot; rendered_images?: number; message?: string }>(method, args);
        if (res?.state) state = res.state;
        else await refreshState();
        const extra = typeof res?.rendered_images === 'number' && res.rendered_images > 0 ? `（已生成 ${res.rendered_images} 张配图）` : '';
        statusMsg = `${res?.message || okMsg}${extra}`;
        renderAll();
        void ctx.refresh();
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : String(err);
        q('#cl-action-msg').textContent = statusMsg;
        ctx.ui.toast(statusMsg);
      }
    }

    // Tab switching
    root.querySelectorAll<HTMLButtonElement>('.cl-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab || 'map';
        root.querySelectorAll<HTMLButtonElement>('.cl-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        for (const id of ['map', 'status', 'settings', 'owner', 'economy', 'transports']) {
          q(`#cl-tab-${id}`).hidden = id !== activeTab;
        }
        if (activeTab === 'map') resizeCanvas();
      }, { signal });
    });

    // Map gestures
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      const p = projection();
      const wx = (sx - p.x) / p.s, wy = (sy - p.y) / p.s;
      camera.zoom = Math.max(0.65, Math.min(4.5, camera.zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
      const next = projection();
      camera.x += sx - (next.x + wx * next.s);
      camera.y += sy - (next.y + wy * next.s);
      drawMap();
    }, { passive: false, signal });

    canvas.addEventListener('pointerdown', (e) => {
      canvas.setPointerCapture(e.pointerId);
      dragging = { id: e.pointerId, startX: e.clientX, startY: e.clientY, panX: camera.x, panY: camera.y, moved: false };
    }, { signal });

    canvas.addEventListener('pointermove', (e) => {
      if (!dragging || dragging.id !== e.pointerId) return;
      const dx = e.clientX - dragging.startX, dy = e.clientY - dragging.startY;
      if (Math.hypot(dx, dy) > 5) dragging.moved = true;
      if (dragging.moved) { camera.x = dragging.panX + dx; camera.y = dragging.panY + dy; drawMap(); }
    }, { signal });

    canvas.addEventListener('pointerup', (e) => {
      if (!dragging || dragging.id !== e.pointerId) return;
      const wasMoved = dragging.moved;
      dragging = null;
      if (wasMoved) return;
      const rect = canvas.getBoundingClientRect();
      const sx = e.clientX - rect.left, sy = e.clientY - rect.top;
      const p = projection();
      const hit = (state?.city_map.pois ?? []).find((poi) => {
        const sc = p.toScreen(poi.norm_x, poi.norm_y);
        return Math.hypot(sc.sx - sx, sc.sy - sy) <= 14;
      });
      if (hit) { selectedPoiId = hit.poi_id; openPoiModal(hit); drawMap(); }
      else if (q<HTMLInputElement>('#cl-add-toggle').checked) {
        const nx = (sx - p.x) / p.s, ny = (sy - p.y) / p.s;
        if (nx >= 0 && nx <= 1000 && ny >= 0 && ny <= 1000) openPoiModal(null, nx, ny);
      }
    }, { signal });

    // Button bindings
    q('#cl-refresh').addEventListener('click', () => void refreshState(), { signal });
    q('#cl-zoom-in').addEventListener('click', () => { camera.zoom = Math.min(4.5, camera.zoom * 1.25); drawMap(); }, { signal });
    q('#cl-zoom-out').addEventListener('click', () => { camera.zoom = Math.max(0.65, camera.zoom * 0.8); drawMap(); }, { signal });
    q('#cl-recenter').addEventListener('click', () => { camera = { zoom: 1, x: 0, y: 0 }; drawMap(); }, { signal });
    q('#cl-gen-today').addEventListener('click', () => {
      const wi = q<HTMLInputElement>('#cl-plan-with-images').checked;
      void callAction('generatePlan', [{ with_images: wi }], '今日城市剧本已更新');
    }, { signal });
    q('#cl-gen-tomorrow').addEventListener('click', () => {
      if (!state) return;
      const wi = q<HTMLInputElement>('#cl-plan-with-images').checked;
      void callAction('generatePlan', [{ date: state.tomorrow_date, with_images: wi }], '明日剧本卡已提前准备好');
    }, { signal });
    q('#cl-plan-with-images').addEventListener('change', (ev) => {
      void callAction('saveSettings', [{ prepareImagesWithPlan: (ev.target as HTMLInputElement).checked }], '偏好已更新');
    }, { signal });
    q('#cl-week-btn').addEventListener('click', () => {
      const btn = q<HTMLButtonElement>('#cl-week-btn');
      btn.disabled = true;
      q('#cl-week-msg').textContent = '正在整理这周的生活…';
      void ctx.invoke<{ ok: boolean; summary: { stats: Record<string, unknown>; highlights: string[]; card_html: string } }>('weekSummary', [])
        .then((res) => {
          q('#cl-week-card').innerHTML = res?.summary?.card_html || '';
          q('#cl-week-msg').textContent = res?.summary
            ? `去过 ${res.summary.stats.places} 个地方 · 花了 ¥${res.summary.stats.spend}`
            : '这周还没有记录。';
        })
        .catch((err) => {
          q('#cl-week-msg').textContent = err instanceof Error ? err.message : String(err);
        })
        .finally(() => { btn.disabled = false; });
    }, { signal });

    q('#cl-reject-toggle').addEventListener('click', () => { q('#cl-reject-box').hidden = false; }, { signal });
    q('#cl-reject-cancel').addEventListener('click', () => { q('#cl-reject-box').hidden = true; }, { signal });
    q('#cl-reject-send').addEventListener('click', () => {
      q('#cl-reject-box').hidden = true;
      void callAction('rejectPlan', [{ feedback: q<HTMLInputElement>('#cl-reject-input').value }], '已重排明日剧本');
    }, { signal });

    q('#cl-auto-import').addEventListener('click', () => {
      void callAction('autoImport', [{
        address: q<HTMLInputElement>('#cl-import-addr').value,
        radius_km: Number(q<HTMLInputElement>('#cl-import-radius').value),
        amap_web_key: q<HTMLInputElement>('#cl-amap-key').value,
      }], '地图抓图入库成功');
    }, { signal });
    q('#cl-save-basic').addEventListener('click', () => {
      void callAction('saveSettings', [{
        cityName: q<HTMLInputElement>('#cl-set-city').value,
        characterName: q<HTMLInputElement>('#cl-set-name').value,
        petAvatar: q<HTMLSelectElement>('#cl-set-avatar').value,
        rainToIndoor: q<HTMLInputElement>('#cl-set-rain').checked,
      }], '基础形象设置已保存');
    }, { signal });
    q('#cl-save-comfy').addEventListener('click', () => {
      void callAction('saveSettings', [{
        enableComfy: q<HTMLInputElement>('#cl-set-comfy').checked,
        autoFillImages: q<HTMLInputElement>('#cl-set-autofill').checked,
        imageWindowStart: q<HTMLInputElement>('#cl-set-wstart').value,
        imageWindowEnd: q<HTMLInputElement>('#cl-set-wend').value,
        comfyUrl: q<HTMLInputElement>('#cl-set-comfyurl').value,
        checkpointName: q<HTMLInputElement>('#cl-set-ckpt').value,
      }], 'ComfyUI 设置已保存');
    }, { signal });

    q('#cl-sched-kind').addEventListener('change', renderScheduleRows, { signal });
    q('#cl-sched-add').addEventListener('click', () => {
      if (!state) return;
      const kind = q<HTMLSelectElement>('#cl-sched-kind').value as 'weekday' | 'weekend' | 'today';
      state.owner_schedule[kind].push({ start: '19:00', end: '22:00', status: 'free', poi_id: '' });
      renderScheduleRows();
    }, { signal });
    q('#cl-sched-save').addEventListener('click', () => {
      if (state) void callAction('saveOwnerSchedule', [{ owner_schedule: state.owner_schedule }], '时间表已保存');
    }, { signal });

    q('#cl-save-allow').addEventListener('click', () => {
      void callAction('updateEconomy', [{ daily_allowance: Number(q<HTMLInputElement>('#cl-daily-allow').value) }], '每日额度已保存');
    }, { signal });
    q('#cl-grant-btn').addEventListener('click', () => {
      void callAction('updateEconomy', [{ amount: Number(q<HTMLInputElement>('#cl-grant-amt').value) }], '零花钱已发放');
    }, { signal });

    q('#cl-tr-add').addEventListener('click', () => {
      if (!state) return;
      state.transports.push({ id: `mode-${Date.now().toString(36)}`, name: '小电驴', enabled: true, speed_kmh: 22, max_walk_km: 8, cost: 1, rain_available: false });
      renderTransportRows();
    }, { signal });
    q('#cl-tr-save').addEventListener('click', () => {
      if (state) void callAction('saveTransports', [{ transports: state.transports }], '交通方式已保存');
    }, { signal });

    q('#cl-poi-close').addEventListener('click', () => { q('#cl-poi-modal').hidden = true; }, { signal });
    q('#cl-photo-close').addEventListener('click', () => { q('#cl-photo-modal').hidden = true; }, { signal });
    q('#cl-poi-save').addEventListener('click', () => {
      q('#cl-poi-modal').hidden = true;
      void callAction('upsertPoi', [{
        poi: {
          poi_id: q<HTMLInputElement>('#cl-poi-id').value || undefined,
          name: q<HTMLInputElement>('#cl-poi-name').value,
          category: q<HTMLSelectElement>('#cl-poi-cat').value,
          norm_x: Number(q<HTMLInputElement>('#cl-poi-x').value),
          norm_y: Number(q<HTMLInputElement>('#cl-poi-y').value),
          services: q<HTMLInputElement>('#cl-poi-srv').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          gift_candidates: q<HTMLInputElement>('#cl-poi-gifts').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          is_indoor: q<HTMLInputElement>('#cl-poi-indoor').checked,
        },
        set_home: q<HTMLInputElement>('#cl-poi-home').checked,
      }], '地点已保存');
    }, { signal });
    q('#cl-poi-del').addEventListener('click', () => {
      q('#cl-poi-modal').hidden = true;
      void callAction('deletePoi', [{ poi_id: q<HTMLInputElement>('#cl-poi-id').value }], '地点已删除');
    }, { signal });

    const ro = new ResizeObserver(resizeCanvas);
    ro.observe(root);
    ctx.own({ dispose: () => ro.disconnect() });
    resizeCanvas();
    void refreshState();
    ctx.interval(() => void refreshState(), 20000);
    // 笔记本合盖回来、或标签页切回来时立刻对齐一次，避免看到过期状态。
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void refreshState();
    }, { signal });
  },
};

const bundle: WebUiClientBundle = { panels: { console: consolePanel } };
export default bundle;
