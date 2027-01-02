import {mountApiCenter} from './api_center_panel.ts';
import {askPage} from './device_ui.ts';
import {mountMedia} from './media_panel.ts';
/**
 * Coopanion WebUI Client Bundle for `world:city-life`.
 * Communicates strictly via `ctx.invoke` / `ctx.invokeBinary` (type-only `cortico/*` import).
 */
import type { WebUiClientBundle, WebUiPanel, WebUiPanelContext } from 'cortico/web/shared/client-panel.ts';
import type { Destination, TravelTrip } from '../career_travel.ts';
import type { CityLifeEngine } from '../engine.ts';
import type { FestivalSettings, FestivalEvent } from '../festivals.ts';
import type { PetAvatarKind } from '../config.ts';
import type { SharedFeedItem, SharedPeer } from '../shared_hub.ts';
import catSprite from './assets/pet_hajimi.png';
import catAvatar from './assets/pet_hajimi_avatar.png';
import whaleSprite from './assets/pet_dafeiyu.png';
import whaleAvatar from './assets/pet_dafeiyu_avatar.png';
import starSprite from './assets/pet_gpt.png';
import starAvatar from './assets/pet_gpt_avatar.png';
import mangSprite from './assets/pet_mang.png';
import mangAvatar from './assets/pet_mang_avatar.png';
import { renderDigitalV5Panel } from './digital_v5_panel.ts';
import { renderComicStudioPanel, type ComicPanelCandidate } from './comic_panel.ts';
import { renderStarpostBoardPanel } from './starpost_panel.ts';
import { mountTv, mountWallpaper } from './tv_panel.ts';
import { mountTavernPanel } from './tavern_panel.ts';
import { mountTrpgPanel } from './trpg_panel.ts';
import type { PlayHost, Tavern, Trpg } from './play_panel.ts';
import type { ComicRecord } from '../image_studio.ts';
import type { StarpostSerializedPost } from '../starpost_board.ts';
import './style.css';
import { createCoopanionHome3D } from './home_bridge.ts';

function validate(raw:any) {
  const games = ["garden", "beacon", "beat"];
  const exact = (value:any, keys:string[]) =>
    value !== null &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype &&
    Reflect.ownKeys(value).length === keys.length &&
    keys.every(key => {
      const d = Object.getOwnPropertyDescriptor(value, key);
      return d && d.enumerable && Object.hasOwn(d, "value");
    });
  const integer = (value:any, max:number) =>
    Number.isInteger(value) && value >= 0 && value <= max;

  if (!exact(raw, ["schema", "favorite", "saves"])) return false;
  if (raw.schema !== "city-pc/1") return false;
  if (!["auto", ...games].includes(raw.favorite)) return false;
  if (!exact(raw.saves, games)) return false;

  return games.every(game => {
    const save = raw.saves[game];
    return exact(save, ["rounds", "wins", "best"]) &&
      integer(save.rounds, 1000000) &&
      integer(save.wins, save.rounds) &&
      integer(save.best, 100);
  });
}
function renderPort(root:any,pc:any,send:any,busy:boolean){
  const box=root.querySelector("textarea"), preview=root.querySelector("[data-port=preview]");
  const btn=(k:string)=>root.querySelector("[data-port="+k+"]");
  const copy=btn("copy"),apply=btn("apply"),undo=btn("undo");
  const before=pc.portable, blocked=busy||pc.enabled||pc.active||pc.games.some((g:any)=>g.progress>0);
  undo.hidden=!pc.canUndo;
  undo.disabled=!!blocked;
  copy.disabled=!before;
  copy.onclick=async()=>{
    const text=JSON.stringify(before);
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent="已复制 ✓";
      setTimeout(()=>copy.textContent="复制 JSON",2000);
    }catch{
      box.value=text; box.select(); apply.disabled=true;
      preview.textContent="请手动复制选中的存档。";
    }
  };
  function check(){
    apply.disabled=true;
    const hint=blocked?"请先完成对局并关闭游戏。":"";
    if(!box.value.trim()){preview.textContent=hint;return;}
    try{
      const data=JSON.parse(box.value);
      if(!validate(data))throw Error();
      const sum=(x:any)=>Object.keys(x.saves).reduce((n,k)=>n+x.saves[k].rounds,0);
      const same=before.favorite===data.favorite && Object.keys(before.saves).every(k=>
        ["rounds","wins","best"].every(f=>before.saves[k][f]===data.saves[k][f]));
      preview.textContent="检测到 3 款游戏 · "+sum(data)+" 局，当前 "+sum(before)+" 局。"+
        (same?"存档相同。":hint);
      apply.disabled=!!blocked||same;
      apply.onclick=async()=>{
        if(apply.disabled || !await askPage("替换当前角色的累计战绩和偏好？仅保留最近一次导入前的备份。"))return;
        apply.disabled=true;
        send("pc_import",{before,data});
      };
    }catch{preview.textContent="内容无法识别，请重新粘贴。";}
  }
  undo.onclick=async()=>{
    if(!undo.disabled && await askPage("恢复当前角色上次导入前的战绩和偏好？")){
      undo.disabled=true;
      send("pc_undo",{before});
    }
  };
  box.oninput=check;
  check();
}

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
  free_time?: {start:string,end:string};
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
  is_sleeping?: boolean;
  sleep_state?: { is_sleeping: boolean; phase: string; label: string; detail: string; wake_at: string; bedtime: string };
  digital_v5?: Record<string, unknown>;
  dailyLife?: {
    wish_goals?:Array<{title:string; progress:number; target_amount:number; status:string}>;
    fullness: number;
    health_enabled: boolean;
    health: { sick: boolean; label: string; recovery: unknown };
    meals_today: number;
    road?:{text:string;progress:number};mastery?:string[];streetLog?:string[];shops?:Array<{name:string;place:string;count:number;rank:string}>;trait?:string;
    funds?:Array<{label:string;name:string;saved:number;price:number;status:string}>;wearing?:string;wardrobe?:string[];lastGoal?:string;
    wish: { name: string; price: number } | null;
    assets: Array<{ name: string; last_use: string }>;
    favorites: string[];
    events: Array<{ day: string; time: string; text: string; cost: number; kind: string }>;
    today_cost: number;
    available_savings: number;
    computer?: {
      portable: unknown; canUndo: boolean;
      enabled: boolean; auto: boolean; share: boolean; favorite: string; moodLink: boolean; starts: number; dailyLimit: number;
      active: null | { game: string; progress: number; duration: number };
      games: Array<{ key: string; title: string; genre: string; description: string; save: { rounds: number; wins: number; best: number } }>;
      history: Array<{ game: string; won: boolean; score: number; at: string }>;
    };
  } | null;
  partners?: {
    enabled: boolean;
    events: Array<{ text: string; time: string; kind: string; status: string }>;
    active: string;
    relations: Record<string, number>;
    gifts: Array<{ name: string; from_name: string; day: string }>;
  } | null;
  sharedPeers: SharedPeer[];
  sharedFeed: SharedFeedItem[];
  date: string;
  careerState: ReturnType<CityLifeEngine['getCareerState']>;
  bankLoan: ReturnType<CityLifeEngine['bankSummary']>;
  lastAutonomousAction?: Awaited<ReturnType<CityLifeEngine['runAutonomousLifeTick']>>;
  travelTrips: Array<TravelTrip & { status: string }>;
  tomorrow_date: string;
  city_map: { city_name: string; home_poi_id: string; pois: CityPoi[] };
  weather: { city: string; condition: string; temp_c: number; temp_min_c: number; temp_max_c: number; is_rain: boolean };
  plan: { date: string; summary: string; weather_note: string; blocks: LifeBlock[] } | null;
  tomorrow_plan: { date: string; summary: string; blocks: LifeBlock[] } | null;
  plan_label?:string;
  active_block: LifeBlock | null;
  home_poi: CityPoi;
  festivals?: FestivalSettings & {preset:string[]};
  owner_schedule: { weekday: OwnerSlot[]; weekend: OwnerSlot[]; today: OwnerSlot[] };
  wallet: {
    balance: number;
    daily_allowance: number;
    transactions: Array<{ at: string; note: string; amount: number }>;
    gifts: Array<{ gift_id: string; name: string; delivered: boolean; price: number }>;
  };
  transports: TransportMode[];
  memories: Array<{ id: string; category: string; summary: string; date: string; occurrences?: number }>;
  updates: string[];
  settings: {
    enableSharedCity: boolean;
    enableDailyLife: boolean;
    enableSocial: boolean;
    enableHealth: boolean;
    sharedRoomId: string;
    cityName: string;
    characterName: string;
    petAvatar: PetAvatarKind;
    customAvatarDataUrl: string;
    customMapSpriteDataUrl: string;
    rainToIndoor: boolean;
    enableAiAutonomy: boolean;
    emotionEngineUrl: string;
    enableComfy: boolean;
    autoFillImages: boolean;
    imageWindowStart: string;
    imageWindowEnd: string;
    comfyUrl: string;
    comfyRoot?: string;
    checkpointName: string;
    imageBackend?: 'comfy' | 'cloud';
    cloudImageApiBase?: string;
    hasCloudImageKey?: boolean;
    cloudImageModel?: string;
    cloudImageSize?: string;
    cloudImageUseRef?: boolean;
    dailyImageQuota?: number;
    weeklyComicQuota?: number;
    enableCompositionDiversity?: boolean;
    prepareImagesWithPlan: boolean;
  };
  image_studio?: {
    candidates: ComicPanelCandidate[];
    comics: ComicRecord[];
    weeklyQuota: number;
    dailyQuota: number;
  };
  starpost_board?: {
    today: string;
    mood_tags: string[];
    due_capsules: number;
    posts: StarpostSerializedPost[];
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

const PET_ART = {
  cat: { avatar: catAvatar, sprite: catSprite, halo: 'rgba(154,106,255,.16)', stroke: 'rgba(154,106,255,.72)', border: '#ecc6b8' },
  whale: { avatar: whaleAvatar, sprite: whaleSprite, halo: 'rgba(77,107,254,.15)', stroke: 'rgba(77,107,254,.68)', border: '#9ed0f5' },
  star: { avatar: starAvatar, sprite: starSprite, halo: 'rgba(130,104,226,.17)', stroke: 'rgba(130,104,226,.74)', border: '#c6b6f7' },
  mang: { avatar: mangAvatar, sprite: mangSprite, halo: 'rgba(244,142,66,.18)', stroke: 'rgba(232,122,42,.74)', border: '#f7c59f' },
};

type PetSettings = Pick<StateSnapshot['settings'], 'petAvatar' | 'customAvatarDataUrl' | 'customMapSpriteDataUrl'>;
type PetImageField = 'customAvatarDataUrl' | 'customMapSpriteDataUrl';
const EMPTY_PET_SETTINGS: PetSettings = { petAvatar: 'cat', customAvatarDataUrl: '', customMapSpriteDataUrl: '' };

function petArt(settings: PetSettings) {
  const kind = settings.petAvatar;
  if (kind === 'custom' && settings.customAvatarDataUrl) {
    return {
      ...PET_ART.cat,
      avatar: settings.customAvatarDataUrl,
      sprite: settings.customMapSpriteDataUrl || settings.customAvatarDataUrl,
      badge: !settings.customMapSpriteDataUrl,
    };
  }
  return { ...(kind === 'whale' || kind === 'star' || kind === 'mang' ? PET_ART[kind] : PET_ART.cat), badge: false };
}

async function importPetImage(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
    throw new Error('请选择 PNG、JPEG、WebP 或 GIF 图片。');
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 192 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法处理图片');
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    // 192×192 的 RGBA PNG 足以保留透明度，并低于保存长度限制。
    const dataUrl = canvas.toDataURL('image/png');
    if (!dataUrl.startsWith('data:image/png;base64,') || dataUrl.length >= 300000) {
      throw new Error('无法生成可保存的头像图片。');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(url);
  }
}

const consolePanel: WebUiPanel = {
  mount(ctx: WebUiPanelContext) {
    const { root, signal } = ctx;
    root.classList.add('cl-root');

    let state: StateSnapshot | null = null;
    let petDraft: PetSettings | null = null;
    const mapSprites = new Map<string, HTMLImageElement>();
    let festivalDirty = false;
    let festivalRendered = '';
    let sharedSettingsDirty = false;
    const importingPetImages = new Map<PetImageField, File>();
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

    // Only static templates and the escaped card produced by weekly.ts use markup.
    const templateNodes=(markup:string)=>Array.from(new DOMParser().parseFromString(markup,'text/html').body.childNodes);
    root.replaceChildren(...templateNodes(`
      <div class="cl-shell">
        <header class="cl-header">
          <img id="cl-avatar" class="cl-avatar" alt="">
          <div class="cl-head-meta">
            <strong id="cl-char-name">小伴</strong>
            <span id="cl-loc-text" class="cl-muted">准备出门逛逛</span>
            <span id="cl-weather-pill" class="cl-pill">—</span>
            <span id="cl-summary-text" class="cl-muted">正在加载城市数据…</span>
          </div>
          <button id="cl-refresh" class="cl-btn" type="button">刷新</button>
        </header>

        <nav class="cl-primary" aria-label="城市生活一级入口"></nav>
        <nav class="cl-tabs" role="tablist">
          <button class="cl-tab is-active" data-tab="map" type="button">地图与地点</button>
          <button class="cl-tab" data-tab="real" type="button">真实世界</button>
          <button class="cl-tab" data-tab="nest" type="button">合租小窝</button>
          <button class="cl-tab" data-tab="phone" type="button">虚拟手机</button>
          <button class="cl-tab" data-tab="tv" type="button">客厅电视</button>
          <button class="cl-tab" data-tab="computer" type="button">虚拟电脑</button>
          <button class="cl-tab" data-tab="digital5" type="button">商城·联机·证券</button>
          <button class="cl-tab" data-tab="status" type="button">今日状态与明日剧本</button>
          <button class="cl-tab" data-tab="settings" type="button">导图与开关</button>
          <button class="cl-tab" data-tab="owner" type="button">我的时间表</button>
          <button class="cl-tab" data-tab="economy" type="button">钱包与礼物</button>
          <button class="cl-tab" data-tab="transports" type="button">交通方式</button>
          <button class="cl-tab" data-tab="career" type="button">职场·梦想·远行</button>
          <button class="cl-tab" data-tab="starpost" type="button">星邮树洞</button>
        </nav>
        <div id="cl-banner" class="cl-banner" role="status" hidden></div>

        <section id="cl-tab-starpost" class="cl-panel" hidden><div id="cl-starpost-board"></div></section>

        <section id="cl-tab-map" class="cl-panel">
          <div class="cl-map-layout">
            <div class="cl-card cl-map-card">
              <div class="cl-map-top">
                <span id="cl-map-city"><strong>城市地图</strong> · 滚轮缩放 / 拖拽平移</span>
                <span id="cl-shared-count" class="cl-muted"></span>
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
          <div class="cl-card cl-shared-city">
            <strong>同城伙伴（本机多开互通）</strong>
            <div id="cl-shared-peers" class="cl-shared-peers"></div>
            <div id="cl-shared-feed" hidden>
              <strong>同城动态</strong>
              <ul class="cl-shared-feed"></ul>
            </div>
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
          <div id="cl-comic-studio-host"></div>
        </section>

        <section id="cl-tab-settings" class="cl-panel" hidden>
          <div id="cl-api-center" class="cl-card"></div>
          <div class="cl-grid-3">
            <div class="cl-card">
              <strong>免截图自动导图</strong>
              <p class="cl-muted">填城市名或地标即可通过 OpenStreetMap 抓图；如有高德 Web Key 也可填上。</p>
              <div class="cl-field"><label>城市 / 地标<input id="cl-import-addr" class="cl-input" value="上海人民广场"></label></div>
              <div class="cl-field"><label>半径（公里）<input id="cl-import-radius" class="cl-input" type="number" min="0.5" max="20" step="0.5" value="4"></label></div>
              <div class="cl-field"><label>高德 Web Key（选填）<input id="cl-amap-key" class="cl-input" type="password" placeholder="留空沿用 API 中心或 OpenStreetMap"></label></div>
              <button id="cl-auto-import" class="cl-btn primary" type="button">一键抓取生成地图</button>
            </div>
            <div class="cl-card">
              <strong>基础形象与生活偏好</strong>
              <div class="cl-field"><label>城市名<input id="cl-set-city" class="cl-input"></label></div>
              <div class="cl-field"><label>伙伴称呼<input id="cl-set-name" class="cl-input"></label></div>
              <div class="cl-field"><label>伙伴形象<select id="cl-set-avatar" class="cl-select"><option value="cat">小猫伙伴（哈基米）</option><option value="whale">小鲸鱼伙伴（大肥鱼）</option><option value="star">星光伙伴（龙娘）</option><option value="mang">暖橙伙伴（芒）</option><option value="custom">自行导入头像</option></select></label></div>
              <img id="cl-avatar-preview" class="cl-avatar cl-avatar-preview" alt="头像预览">
              <div id="cl-custom-pet" class="cl-custom-pet" hidden>
                <label class="cl-field">头像图片（主图）<input id="cl-custom-avatar" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>
                <label class="cl-field">地图全身立绘（选填，建议透明 PNG）<input id="cl-custom-sprite" type="file" accept="image/png,image/jpeg,image/webp,image/gif"></label>
                <div id="cl-custom-pet-status" class="cl-muted" role="status"></div>
                <button id="cl-clear-custom" class="cl-btn" type="button">清除自定义</button>
              </div>
              <label class="cl-check" style="margin-bottom:10px"><input id="cl-set-rain" type="checkbox">雨天自动把室外行程改到室内</label>
              <div class="cl-field"><label class="cl-check"><input id="cl-set-shared" type="checkbox">启用本机多开同城联动</label></div>
              <div class="cl-field"><label>同城共享房间名<input id="cl-set-room" class="cl-input" maxlength="32" placeholder="多开填同一名称即同城"></label></div>
              <button id="cl-save-basic" class="cl-btn primary" type="button">保存设置</button>
            </div>
            <div class="cl-card">
              <strong>AI 自主生活与情绪联动</strong>
              <p><label class="cl-check"><input id="cl-set-autonomy" type="checkbox">开启 AI 每日自主决策与突发事件</label></p>
              <button id="cl-save-autonomy" class="cl-btn" type="button">保存自主生活设置</button>
            </div>
            <div class="cl-card">
              <strong>配图时段与配额</strong>
              <p class="cl-muted">生图总开关与后端请在上方 API 中心设置。</p>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-autofill" type="checkbox">允许白天缺图时立刻补画</label>
              <label class="cl-check" style="margin-bottom:8px"><input id="cl-set-diversity" type="checkbox" checked>启用四维防同质化构图（景别×视角×姿态×光影）</label>
              <div class="cl-grid-2">
                <div class="cl-field"><label>每日配图上限（0 不限）<input id="cl-set-dailyq" class="cl-input" type="number" min="0" max="6" value="2"></label></div>
                <div class="cl-field"><label>每周漫画上限（0–7）<input id="cl-set-weeklyq" class="cl-input" type="number" min="0" max="7" value="2"></label></div>
              </div>
              <div class="cl-grid-2">
                <div class="cl-field"><label>窗口开始<input id="cl-set-wstart" class="cl-input" type="time" value="07:00"></label></div>
                <div class="cl-field"><label>窗口结束<input id="cl-set-wend" class="cl-input" type="time" value="22:00"></label></div>
              </div>
              <div class="cl-field"><label>ComfyUI 根目录（可选，仅用于离线扫描 models/loras）<input id="cl-set-comfyroot" class="cl-input" autocomplete="off"></label></div>
              <div class="cl-field"><label>本地大模型文件名（留空自动识别）<input id="cl-set-ckpt" class="cl-input" placeholder="留空自动读取 ComfyUI 第一个模型"></label></div>
              <button id="cl-save-comfy" class="cl-btn primary" type="button">保存生图与配额设置</button>
            </div>
          </div>
        </section>

        <section id="cl-tab-owner" class="cl-panel" hidden>
          <form class="cl-card" id="cl-festival" hidden>
            <strong>剧本的节日依据</strong>
            <p>每年按公历重复，2 月 29 日仅在闰年生效。生日优先，日期相同时选第一项。保存后，下一次生成剧本会优先在空闲时安排一件小事。</p>
            <p>节日名称和灵感可能出现在行程、同城动态及已授权的模型上下文中。建议使用昵称。</p>
            <fieldset id="cl-festival-fields">
              <div class="cl-actions">
                <label class="cl-check"><input type="checkbox" id="cl-festival-enabled">让节日和生日影响剧本</label>
                <label class="cl-check"><input type="checkbox" id="cl-festival-builtins">加入城市预设节日</label>
              </div>
              <p id="cl-festival-presets"></p>
              <div id="cl-festival-rows"></div>
              <div class="cl-actions">
                <button class="cl-btn" type="button" id="cl-festival-add">＋添加节日或生日</button>
                <button class="cl-btn primary" type="submit">保存节日设置</button>
                <span role="status" id="cl-festival-result"></span>
              </div>
            </fieldset>
          </form>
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

        <section id="cl-tab-real" class="cl-panel cl-life" hidden>
          <article class="cl-card">
            <div class="cl-life-row"><strong>常居生活圈</strong>
              <select id="cl-layer" class="cl-select"><option>示意</option><option>2D</option><option>3D 立体</option><option>卫星+路网</option></select>
              <span class="cl-muted" id="cl-geo-note"></span>
            </div>
            <div id="cl-geo"></div>
            <p class="cl-muted">首个常居点为圆心。高德图层需 JS Key，会向高德请求地图。与行程地点同名时使用场景提示词，拍照工具默认附带最新实景，可在扩展配置中关闭。</p>
            <form class="cl-life-row" id="cl-place">
              <input class="cl-input" required name="name" maxlength="48" placeholder="地点名（与行程一致）">
              <input class="cl-input" required name="lon" type="number" step="any" min="-180" max="180" placeholder="高德经度">
              <input class="cl-input" required name="lat" type="number" step="any" min="-90" max="90" placeholder="高德纬度">
              <input class="cl-input" name="scenePrompt" maxlength="500" placeholder="场景提示词">
              <label><input type="checkbox" name="temporary">临时点</label>
              <button class="cl-btn primary">保存同名地点</button>
            </form>
          </article>
          <div id="cl-places" class="cl-life-grid"></div>
          <article class="cl-card"><strong>地点时间线</strong><div id="cl-geo-log"></div></article>
        </section>
        <section id="cl-tab-nest" class="cl-panel cl-life" hidden>
          <div class="home-view-bar" role="group" aria-label="小窝视图">
            <button type="button" id="cl-home-3d" aria-pressed="true">3D 高楼小窝</button>
            <button type="button" id="cl-home-2d" aria-pressed="false">2D 卡片视图</button>
          </div>
          <div class="home-dollhouse-host"></div>
          <div class="home-cards" hidden>
          <article class="cl-card cl-owner-now"><strong id="cl-now"></strong><p id="cl-cast" hidden></p><div class="cl-life-row" id="cl-quick"></div>
            <form class="cl-life-row" id="cl-owner-now"><input class="cl-input" maxlength="48" name="name" placeholder="自定义状态 · 留空清除"><button class="cl-btn">切换状态</button></form>
          </article>
          <div id="cl-rooms" class="cl-life-grid"></div>
          <article class="cl-card"><strong>家里新添的小物</strong><p id="cl-items"></p>
            <form class="cl-life-row" id="cl-item"><input required class="cl-input" name="name" maxlength="48" placeholder="例如，阳台的小花盆"><button class="cl-btn">记一笔 · 不扣钱</button></form>
          </article>
          <article class="cl-card"><strong id="cl-shop-title"></strong><div class="cl-life-row" id="cl-shop"></div>
            <form class="cl-life-row" id="cl-custom"><input required class="cl-input" name="name" maxlength="48" placeholder="自定义爱好物品"><input required type="number" name="price" class="cl-input" min=".01" step=".01" placeholder="价格"><button class="cl-btn">加入商店</button></form>
          </article>
          <article class="cl-card"><strong>小窝足迹</strong><div id="cl-nest-log"></div></article>
          </div>
        </section>
        <section id="cl-tab-phone" class="cl-panel" hidden>
          <div class="ph-shell" data-screen="home">
            <header><div><small id="ph-device-name">星海湾　/　随身设备</small><h2 id="ph-name">虚拟手机</h2></div>
              <label>启用手机<input type="checkbox" role="switch" id="ph-power" disabled></label></header>
            <svg class="cl-sky" preserveAspectRatio="xMidYMax slice" viewBox="0 0 360 118" aria-hidden="true">
                <circle cx="273" cy="46" r="42" fill="#ffd9a6" opacity=".12"/>
                <circle cx="273" cy="46" r="30" fill="#ffe4bf"/>
                <path fill="#6579b5" d="M0 78Q60 16 128 62T238 69L360 43V118H0Z"/>
                <path fill="#314c82" d="M0 35H28V62H40V45H58V31H64V16H66V31H72V44H80V69H95V60H115V75H145V66H168V56H176V43H181V56H190V81H245V72H302V47H320V66H331V29H360V118H0Z"/>
                <path fill="#213760" d="M0 80H360V118H0Z"/>
                <path stroke="#f8d5b4" stroke-width="2" d="M8 48h8m29 5h6m14 3h5m-6 6h4m93 11h3m144-16h6m23-15h11m-11 9h5M248 84h45m-37 5h27m-15 5h18m-34 4h22m-9 5h11"/>
                <path stroke="#8ad5fc" stroke-linecap="round" d="M15 91h36m18 8h50m32-8h23m39 12h22m-141 6h47M103 24h6m-3-3v6m105-15h4m-2-2v4m-26 18h3m-52 3h2"/>
              </svg><nav id="ph-apps" aria-label="手机应用"></nav>
            <div id="ph-window">
            <section data-screen="starpost" id="ph-starpost"></section>
            <section data-screen="songs shelf"><div id="cm-media"></div></section>
            <section data-screen="presence"><div class="dv-app" id="presence-app"></div></section>
            <section data-screen="voice"><div class="dv-app" id="voice-app"></div></section>
            <section data-screen="openReader"><div class="dv-app" id="reader-app"></div></section>
            <section data-screen="stickers"><div id="sticker-app"></div></section>
            <section data-screen="settings"><nav id="ph-more"></nav>
            <div id="phone-wall"></div>
            <div class="ph-perms">
              <label>允许真实网页阅读<input id="ph-online" type="checkbox" role="switch" disabled></label>
              <label>空闲时自主阅读<input id="ph-auto" type="checkbox" role="switch" disabled></label>
              <label>AI 自主娱乐<input id="ph-leisure" type="checkbox" role="switch" disabled></label>
              <p class="cl-muted" id="ph-decisions"></p>
            </div>
            <p class="ph-muted">自主阅读使用固定公开页面。开放阅读仅按你的操作访问公开 HTTPS 网址。网站可见网络出口，关闭联网后已有记录保留在本机。</p>
            <details class="cl-card"><summary>模型、生活交接与分享</summary>
              <label>娱乐与时间标记 <select id="ph-model" class="cl-select"><option value="host">宿主认知</option><option value="custom">专用接口</option></select></label>
              <p id="ph-cost" class="cl-muted"></p>
              <label><input type="checkbox" id="ph-handoff"> 在角色环境提示中带入生活交接</label>
              <p id="ph-brief" class="cl-muted"></p>
              <p>下方仅查询本角色独立配置。关注与热评只在面板显示，不进入模型。每次点击访问 B 站，分享仅发送公开链接。</p>
              <div class="pv-line"><button id="ph-login" type="button" class="cl-btn" disabled>检查关注接口登录</button>
                <button id="ph-follow" type="button" class="cl-btn" disabled>查看关注更新</button></div>
              <p id="ph-channel" class="cl-muted" style="overflow-wrap:anywhere"></p>
              <p id="ph-report" style="white-space:pre-wrap;overflow-wrap:anywhere" role="status"></p>
            </details>
            </section>
            <section data-screen="alerts"><h3>通知中心</h3><p id="cl-reminders"></p><button id="cl-open-mail" type="button">查看虚拟 QQ</button><p id="cl-room-tip"></p></section>
            <section data-screen="chat" class="qq-shell">
              <div class="qq-top"><strong>虚拟 QQ</strong><button id="qq-settings" type="button" aria-expanded="false">聊天设置</button></div>
              <div id="qq-drawer" hidden>
              <p id="cl-mail-state"></p><label>允许同城伙伴互发问候<input type="checkbox" id="cl-mail-on" disabled></label>
              <label>加入同城小群<input type="checkbox" id="cl-circle-on" disabled></label>
              <label>每日自动私聊上限<input id="cl-mail-limit" type="number" min="1" max="30" step="1" required disabled></label>
              <button id="cl-mail-save" type="button" disabled>保存上限</button>
              <p class="ph-muted">仅本机同一共享城市。自动私聊每天 1–30 条，小群至少三位，每天最多自动问候四次。消息不发到真实 QQ。</p>
              </div>
              <input type="search" aria-label="搜索联系人或聊天记录" id="qq-search" placeholder="搜索联系人或聊天记录">
              <div id="cl-inbox"></div></section>
            <section data-screen="notes"><h3>城市记事本</h3><textarea id="cl-note" maxlength="240" rows="4" aria-label="私人笔记" placeholder="记下今天想留住的事…"></textarea>
              <button id="cl-note-save" type="button" disabled>保存到本机</button><p class="ph-muted">此伙伴专属，最多 50 条，每条 240 字。</p><div id="cl-notes"></div></section>
            <section id="ph-video" data-screen="video">
              <h3>B 站 · 播放身份</h3>
              <p id="edge-state" role="status"></p>
              <div class="pv-line"><button type="button" id="edge-guest" disabled>使用游客</button>
                <button type="button" id="edge-login" disabled>打开独立 Edge 登录</button>
                <button type="button" id="edge-personal" disabled>使用个人模式</button>
                <button type="button" id="edge-refresh">刷新状态</button></div>
              <p class="ph-muted">公开选片使用游客。请在独立窗口登录后关闭窗口，再选个人模式。个人播放会影响历史和推荐。切回游客保留登录，退出账号请在独立窗口操作。</p>
              <h3>B 站 · 观看设置</h3>
              <fieldset id="pv-limits" disabled>
                <label>单次时长（秒）<input id="pv-seconds" type="number" min="10" max="300" step="1" required></label>
                <label>每天视频次数<input id="pv-daily" type="number" min="1" max="40" step="1" required></label>
                <button type="button" id="pv-set">保存上限</button><button type="button" id="pv-reset">恢复预设</button>
                <p id="pv-limit-state" role="status"></p>
                <small>每次 10–300 秒，每天 1–40 次。自定义时网页另计两次。加载计入时长，失败也计次。</small>
              </fieldset>
              <h3>单次试播</h3>
              <div class="pv-line"><label><input type="checkbox" id="pv-auto">本次按兴趣选片</label>
                <label><input type="checkbox" id="pv-review">本次写观后感</label></div>
              <div id="pv-frame" hidden><label><input id="pv-vision" type="checkbox">本次读取画面</label><span id="pv-dest"></span><label id="pv-voice-wrap" hidden><input id="pv-voice" type="checkbox">本次转写视频语音</label></div>
              <div id="pv-preference" hidden><input type="text" id="pv-hint" aria-label="本次兴趣词" maxlength="60" placeholder="例如 海洋、钢琴，留空参考收藏">
                <p class="ph-muted">兴趣词只在本机匹配。向 B 站发送一个预设主题，最多核对三条公开详情。搜索和播放合计一次，内容可能不符合预期。</p></div>
              <p id="pv-policy" class="ph-muted"></p>
              <div class="pv-line"><strong id="pv-key">尚未选片</strong><span id="pv-clock">0s</span>
                <span id="pv-state" role="status">未授权</span><button type="button" id="pv-stop" hidden>撤销</button>
              </div>
              <p id="pv-info"></p>
              <p id="pv-note" role="status"></p>
              <details id="pv-result" hidden><summary>观后感 · 核对字幕</summary>
                <div id="pv-proof"></div><p id="pv-thought"></p>
                <button type="button" id="pv-link">记入情绪与记忆</button> <button id="pv-forget" type="button">清除本次观后感</button>
              </details>
              <div class="pv-line"><input id="pv-input" type="text" autocomplete="off" maxlength="1024" aria-label="BV 号或视频链接" placeholder="BV 号或 www.bilibili.com 视频链接">
                <button type="button" id="pv-start" disabled>授权试播一次</button>
              </div>
              <p class="ph-muted">与网页阅读分别授权。24 小时内遇到居家空闲时段，按所选身份使用 Edge 在设置上限内静音播放。网站可见网络出口，画面补读需单次授权。</p>
            </section>
            <section id="cinema" data-screen="video">
              <strong>视频日常</strong>
              <div class="watch-row" id="pv-levels">
                <button type="button" id="pv-eco">节能 · 3 分钟</button>
                <button type="button" id="pv-standard">标准 · 15 分钟 ★</button>
                <button type="button" id="pv-immersive">沉浸 · 60 分钟</button>
              </div>
              <p id="pv-budget" role="status"></p>
              <div id="pv-permissions" hidden>
                <div class="model-checks">
                  <label><input type="checkbox" id="pv-ai">AI 选题与观后感</label>
                  <label><input type="checkbox" id="pv-images">画面识别</label>
                  <label><input type="checkbox" id="pv-audio">语音转写</label>
                  <label><input type="checkbox" id="pv-talk">观影讨论</label>
                </div>
                <p id="pv-services" class="ph-muted"></p>
              </div>
              <div class="watch-row">
                <button type="button" id="pv-watch">自主选片</button>
                <button type="button" id="pv-pair">连看</button>
                <button type="button" id="pv-social">同城放映</button>
              </div>
              <p class="ph-muted" id="pv-auto-status"></p>
              <div id="pv-lobby" hidden>
                <p class="ph-muted">仅本机同城，2 至 4 人。房主输入 BV 号，伙伴在各自面板输入放映码。五分钟内开播，离席即停。</p>
                <div id="pv-setup">
                  <div class="watch-row"><select id="pv-room" aria-label="放映设备"><option>客厅电视</option><option>卧室电脑</option></select>
                  <input id="pv-film" placeholder="BV 号或链接" aria-label="放映视频"><button type="button" id="pv-open">创建放映室</button></div>
                  <div class="watch-row"><input id="pv-code" maxlength="10" placeholder="十位放映码" aria-label="放映码"><button type="button" id="pv-join">加入放映</button></div>
                </div>
                <p id="pv-people" role="status"></p>
                <button type="button" id="pv-go" hidden>开始放映</button>
                <button type="button" id="pv-leave" hidden>离开</button>
              </div>
              <p id="pv-last"></p><p id="pv-chat" style="white-space:pre-line"></p>
            </section>
            <section data-screen="journal" id="pj-book" aria-label="观影手记">
              <div class="pj-row"><strong>观影手记</strong><button id="pj-toggle" type="button">开启记录</button></div>
              <p class="ph-muted" id="pj-tip"></p>
              <details id="pj-more"><summary>兴趣与生活 · <span id="pj-tags">未开启</span></summary>
                <div class="pj-row">
                  <label>候选来源 <select id="pj-feed"><option value="search">主题搜索</option><option value="home">公开首页</option><option value="popular">热门</option><option value="related">相关推荐</option></select></label>
                  <button type="button" id="pj-learning">兴趣成长</button>
                  <button type="button" id="pj-ideas">明日灵感</button>
                  <button type="button" id="pj-invite">自主约看</button>
                </div>
                <p class="ph-muted">兴趣参考伙伴评分、收藏和重看，七天后权重减半。自主约看仅限本机同城，每天最多一场。三项均需先开启手记。</p>
                <p id="pj-preview"></p>
              </details>
              <div class="pj-row"><button id="pj-all" type="button">历史</button><button id="pj-stars" type="button">♥ 收藏</button>
                <button id="pj-rated" type="button">已评分</button><button type="button" id="pj-clear">清空手记</button></div>
              <div id="pj-list"></div>
              <div class="pj-row" id="pj-nav" hidden><button id="pj-prev" type="button">上一页</button><span id="pj-page"></span><button id="pj-next" type="button">下一页</button></div>
            </section>
            <div class="ph-grid" data-screen="read saved">
              <article data-screen="read">
                <h3>随身阅读</h3><div id="ph-sources"></div>
                <button id="ph-read" type="button" disabled>读一次</button>
                <p id="ph-status" role="status">正在读取设备</p>
                <div id="ph-article" hidden><strong id="ph-title"></strong><p id="ph-text"></p>
                  <button id="ph-save" type="button">收藏本页</button>
                </div>
              </article>
              <article data-screen="saved">
                <h3>我的收藏</h3><div id="ph-saved"></div>
                <p class="ph-muted">收藏只保存来源。选中后，下一次阅读才会重新访问。最近一次正文可查看 24 小时。</p>
                <button id="ph-clear" type="button" disabled>清除正文、收藏和试播记录</button>
              </article>
            </div>
            </div>
            <footer><span id="ph-ring" aria-hidden="true"></span><div><strong id="ph-quota"></strong>
              <p class="ph-muted">网页每天最多两次，每个空闲时段一次。失败和中断也计次。</p></div>
              <button type="button" id="ph-refresh" title="刷新状态" aria-label="刷新状态">↻</button></footer>
            <nav id="ph-dock" aria-label="手机快捷栏"></nav>
          </div>
        </section>
        <section id="cl-tab-tv" class="cl-panel" hidden></section>
        <section id="cl-tab-computer" class="cl-panel cl-life" hidden>
          <div id="pc-display" data-app="desktop">
          <header class="mac-menu">
            <strong><i aria-hidden="true"></i> 星海湾　桌面</strong><div id="pc-wall"></div>
            <label><input id="cl-pc-power" type="checkbox">启用虚拟电脑</label>
          </header>
          <nav id="pc-tiles" aria-label="桌面应用"></nav>
          <div id="creator-app" class="dv-app" data-panel="creator" hidden></div>
          <div id="draw-app" class="dv-app" data-panel="draw" hidden></div>
          <div class="cl-life-grid cl-pc-grid" data-panel="games">
            <article class="cl-card"><strong>游戏偏好</strong>
              <label for="cl-pc-favorite">最常玩的游戏</label>
              <select id="cl-pc-favorite" class="cl-select"></select>
              <label class="cl-pc-check"><input id="cl-pc-auto" type="checkbox">空闲时自主开玩</label>
              <label class="cl-pc-check"><input id="cl-pc-share" type="checkbox">参与同城游戏邀约</label>
              <label class="cl-pc-check"><input id="cl-pc-mood" type="checkbox">结算时联动心情</label>
              <p class="cl-muted">同城邀约沿用伙伴互动，双方要选中同一款游戏。对方会结合自己的偏好和心情决定。每天最多开始两局，心情联动默认关闭。</p>
            </article>
            <article class="cl-card"><strong>当前游戏</strong><p id="cl-pc-status" class="cl-pc-status">等待读取</p>
              <div class="cl-life-row"><button id="cl-pc-play" class="cl-btn" type="button">开始模拟游戏</button>
                <button id="cl-pc-stop" class="cl-btn" type="button">结束本局</button></div>
              <p id="cl-pc-count" class="cl-muted"></p>
            </article>
          </div>
          <details data-panel="port" id="pc-port" class="cl-card">
  <summary>存档迁移</summary>
  <p>只替换三款游戏的累计局数、胜场、最高分和偏好。历史、钱包、权限不随存档迁移。请先完成当前对局并关闭游戏。新战绩或更改偏好会清除撤销记录。</p>
  <button type="button" data-port="copy">复制 JSON</button>
  <textarea rows="4" maxlength="2048" aria-label="游戏存档 JSON" placeholder="粘贴另一端导出的 JSON"></textarea>
  <p data-port="preview" role="status"></p>
  <button type="button" data-port="apply" disabled>确认导入</button>
  <button type="button" data-port="undo" hidden>撤销上次导入</button>
</details>
          <article data-panel="games" class="cl-card"><strong>游戏库与个人存档</strong><div id="cl-pc-games" class="cl-life-grid cl-pc-games"></div></article>
          <article data-panel="history" class="cl-card"><strong>同城游戏动态</strong><p id="cl-pc-social" class="cl-muted">游戏邀请由现有的同城伙伴互动管理。</p><div id="cl-pc-history"></div></article>
          <section data-panel="realgame" class="dv-app" id="realgame-app" hidden></section>
          <nav id="pc-bar" aria-label="电脑任务栏"></nav></div>
        </section>
        <section id="cl-tab-digital5" class="cl-panel" hidden></section>
        <section id="cl-tab-transports" class="cl-panel" hidden>
          <div class="cl-card">
            <strong>出行交通工具</strong>
            <p class="cl-muted">规划出行路线时会根据距离、费用和雨天条件自动选择。</p>
            <div id="cl-tr-rows" style="margin-top:8px"></div>
            <div style="display:flex;gap:8px;margin-top:8px"><button id="cl-tr-add" class="cl-btn" type="button">＋添加交通工具</button><button id="cl-tr-save" class="cl-btn primary" type="button">保存交通方式</button></div>
          </div>
        </section>

        <section id="cl-tab-career" class="cl-panel" hidden>
          <p id="cl-autonomy-status" class="cl-banner cl-autonomy-status" role="status" hidden></p>
          <div class="cl-actions"><button id="cl-autonomy" class="cl-btn" type="button">触发一次 AI 自主巡检</button><button id="cl-surprise" class="cl-btn" type="button">触发突发事件</button></div>
          <div class="cl-grid-2 cl-career-grid">
            <article class="cl-card">
              <h3>职业与面试</h3>
              <p id="cl-job-status" class="cl-career-status"></p>
              <p id="cl-interview" class="cl-muted"></p>
              <div class="cl-field"><label>长工岗位<select id="cl-job" class="cl-select"></select></label></div>
              <div class="cl-actions"><button id="cl-save-job" class="cl-btn" type="button">保存岗位</button><button id="cl-apply-job" class="cl-btn" type="button">投简历面试</button><button id="cl-settle" class="cl-btn" type="button">按周结算</button></div>
              <div class="cl-form-pair"><div class="cl-field"><label>自定义岗位名称<input id="cl-job-name" class="cl-input" maxlength="60"></label></div><div class="cl-field"><label>时薪（18–55 元）<input id="cl-job-rate" class="cl-input" type="number" min="18" max="55" step="0.01" value="24"></label></div></div>
              <div class="cl-actions"><button id="cl-imagine-job" class="cl-btn" type="button">AI 构思岗位</button><button id="cl-apply-custom" class="cl-btn" type="button">申请自定义岗位</button></div>
              <div class="cl-field"><label>零工岗位<select id="cl-gig-job" class="cl-select"></select></label></div>
              <button id="cl-gig" class="cl-btn" type="button">打一次零工</button>
            </article>
            <article class="cl-card">
              <h3>梦想</h3>
              <p id="cl-dream-status" class="cl-career-status"></p>
              <div class="cl-field"><label>预设梦想<select id="cl-dream" class="cl-select"></select></label></div>
              <div class="cl-actions"><button id="cl-switch-dream" class="cl-btn" type="button">切换赛道</button></div>
              <div class="cl-form-pair"><div class="cl-field"><label>自定义梦想名称<input id="cl-dream-name" class="cl-input" maxlength="60"></label></div><div class="cl-field"><label>每级周收入（元）<input id="cl-dream-rate" class="cl-input" type="number" min="250" max="900" step="0.01" value="380"></label></div></div>
              <div class="cl-actions"><button id="cl-imagine-dream" class="cl-btn" type="button">AI 构思梦想</button><button id="cl-custom-dream" class="cl-btn" type="button">保存自定义梦想</button><button id="cl-practice" class="cl-btn" type="button">练习梦想</button></div>
              <div class="cl-field"><label>本次投入（元，可产生负余额）<input id="cl-stake" class="cl-input" type="number" min="0.01" step="0.01" value="20"></label></div>
              <button id="cl-attempt" class="cl-btn" type="button">挑战突破</button>
            </article>
            <article class="cl-card">
              <h3>银行贷款</h3>
              <p id="cl-bank-status" class="cl-career-status"></p>
              <div class="cl-form-pair"><div><div class="cl-field"><label>借款金额（元）<input id="cl-borrow-amount" class="cl-input" type="number" min="0.01" step="0.01"></label></div><button id="cl-borrow" class="cl-btn" type="button">借款</button></div><div><div class="cl-field"><label>还款金额（元）<input id="cl-repay-amount" class="cl-input" type="number" min="0.01" step="0.01"></label></div><button id="cl-repay" class="cl-btn" type="button">还款</button></div></div>
            </article>
            <article class="cl-card">
              <h3>开放世界旅行</h3>
              <div class="cl-field"><label>目的地<input id="cl-query" class="cl-input" placeholder="输入城市或地标"></label></div>
              <div class="cl-actions"><button id="cl-resolve" class="cl-btn" type="button">解析全球目的地</button><button id="cl-imagine-travel" class="cl-btn" type="button">AI 构思旅行</button></div>
              <div id="cl-destination" class="cl-career-status" aria-live="polite"></div>
              <div class="cl-form-pair"><div class="cl-field"><label>交通方式<select id="cl-travel-mode" class="cl-select"><option value="train">火车</option><option value="flight">飞机</option></select></label></div><div class="cl-field"><label>停留天数<input id="cl-visit-days" class="cl-input" type="number" min="1" max="3" value="2"></label></div></div>
              <button id="cl-start-travel" class="cl-btn" type="button">出发旅游</button>
              <h4>当前与近期旅行</h4><div id="cl-trips" class="cl-trip-list"></div>
            </article>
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
          <div class="cl-grid-2">
            <div class="cl-field"><label>最低消费（元）<input id="cl-poi-pmin" class="cl-input" type="number" min="0" step="1" value="0"></label></div>
            <div class="cl-field"><label>最高消费（元）<input id="cl-poi-pmax" class="cl-input" type="number" min="0" step="1" value="0"></label></div>
          </div>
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
    `));

    const q = <T extends HTMLElement>(sel: string) => root.querySelector<T>(sel)!;
    function playHost<S>(key: string, read: PlayHost<S>['read'], write: PlayHost<S>['write']): PlayHost<S> {
      const container = document.createElement('section');
      container.className = key + '-app';
      container.dataset.panel = key;
      container.hidden = true;
      q('#pc-bar').before(container);
      return { container, signal, read, write, error: message => setBanner(message,true,5000) };
    }
    const tavern = mountTavernPanel(playHost<Tavern>('tavern',
      () => ctx.invoke('tavernSnapshot'),
      (action,payload) => ctx.invoke('tavernAction',[{ action,payload }])));
    const trpg = mountTrpgPanel(playHost<Trpg>('trpg',
      () => ctx.invoke('trpgSnapshot'),
      (action,payload) => ctx.invoke('trpgAction',[{ action,payload }])));
    function refreshPlayApps() {
      if (activeTab === 'digital5') {
        void tavern.refresh();
        void trpg.refresh();
      } else if (activeTab === 'computer') {
        const key = q('#pc-display').dataset.app;
        if (key === 'tavern') void tavern.refresh();
        if (key === 'trpg') void trpg.refresh();
      }
    }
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
      const activeId = state?.active_block?.poi_id ?? '';
      const activePoi = pois.find((x) => x.poi_id === activeId)
        ?? ((activeId.startsWith('job-') || activeId.startsWith('workplace:'))
          ? (pois.find((x) => x.poi_id !== state?.city_map.home_poi_id && x.category !== 'home' && x.category !== 'metro' && x.category !== 'bus_stop') ?? pois[0])
          : undefined)
        ?? state?.home_poi
        ?? pois[0];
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

      const companions = (state?.sharedPeers ?? [])
        .filter((peer) => peer.online || Date.now() - Date.parse(peer.updatedAt) <= 900_000)
        .map((peer) => ({ poi: peer.currentPoi, name: peer.characterName, settings: peer }));
      const markers = [
        ...(activePoi && state ? [{ poi: activePoi, name: state.settings.characterName || '小伴', settings: state.settings }] : []),
        ...companions,
      ];
      const groups = new Map<string, typeof markers>();
      for (const marker of markers) {
        const key = `${marker.poi.norm_x},${marker.poi.norm_y}`;
        const group = groups.get(key);
        if (group) group.push(marker);
        else groups.set(key, [marker]);
      }
      for (const group of groups.values()) {
        group.forEach(({ poi, name, settings }, index) => {
          const { sx, sy } = p.toScreen(poi.norm_x, poi.norm_y);
          drawCompanion(sx + (index - (group.length - 1) / 2) * 34, sy, name, petArt(settings));
        });
      }
      q('#cl-zoom-label').textContent = `${camera.zoom.toFixed(1)}x`;

      function drawCompanion(x: number, y: number, name: string, art: ReturnType<typeof petArt>) {
        const mapSprite = mapSprites.get(art.sprite);
        const size = 46;
        const pulse = 2 * Math.sin(performance.now() / 350);
        cctx.save();
        cctx.beginPath();
        cctx.arc(x, y, 23 + pulse, 0, Math.PI * 2);
        cctx.fillStyle = art.halo;
        cctx.fill();
        cctx.strokeStyle = art.stroke;
        cctx.lineWidth = 2;
        cctx.stroke();
        cctx.beginPath();
        cctx.ellipse(x, y + size * 0.34, size * 0.28, size * 0.1, 0, 0, Math.PI * 2);
        cctx.fillStyle = 'rgba(36,51,42,.22)';
        cctx.fill();

        if (mapSprite?.complete && mapSprite.naturalWidth) {
          const { naturalWidth: width, naturalHeight: height } = mapSprite;
          if (art.badge) {
            const radius = 17;
            const crop = Math.min(width, height);
            cctx.beginPath();
            cctx.arc(x, y - 3, radius, 0, Math.PI * 2);
            cctx.save();
            cctx.clip();
            cctx.fillStyle = '#fff';
            cctx.fill();
            cctx.drawImage(mapSprite, (width - crop) / 2, (height - crop) / 2, crop, crop,
              x - radius, y - 3 - radius, radius * 2, radius * 2);
            cctx.restore();
            cctx.strokeStyle = '#fff';
            cctx.lineWidth = 2.5;
            cctx.stroke();
          } else {
            const scale = size / Math.max(width, height);
            cctx.drawImage(mapSprite, x - width * scale / 2, y - size * 0.56, width * scale, height * scale);
          }
        }
        cctx.font = '11px system-ui, sans-serif';
        const label = name.slice(0, 24);
        const width = cctx.measureText(label).width;
        cctx.fillStyle = 'rgba(255,255,255,.92)';
        cctx.fillRect(x - width / 2 - 4, y + 20, width + 8, 16);
        cctx.fillStyle = '#24332a';
        cctx.fillText(label, x - width / 2, y + 32);
        cctx.restore();
      }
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
        const heading=document.createElement('div'), time=document.createElement('strong'), detail=document.createElement('div');
        time.textContent=blk.start_at.slice(11,16)+'–'+blk.end_at.slice(11,16);
        heading.append(time,' · '+blk.poi_name);
        detail.className='cl-muted';
        detail.textContent=blk.activity+(blk.free_time?' · 自由安排 '+blk.free_time.start+'–'+blk.free_time.end:'');
        info.append(heading,detail);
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
            const photoImg = q<HTMLImageElement>('#cl-photo-img');
            photoImg.removeAttribute('src');
            photoImg.alt = '加载中…';
            void loadThumb(blk.image_file!, photoImg);
            q('#cl-photo-modal').hidden = false;
          }, { signal });
          row.append(btn);
        }
        container.append(row);
      }
    }

    function setAvatarImage(element: HTMLImageElement, art: ReturnType<typeof petArt>) {
      if (element.getAttribute('src') !== art.avatar) element.src = art.avatar;
      element.style.borderColor = art.border;
    }

    function renderPetDraft() {
      const settings = petDraft ?? state?.settings ?? EMPTY_PET_SETTINGS;
      const isCustom = settings.petAvatar === 'custom';
      q<HTMLSelectElement>('#cl-set-avatar').value = settings.petAvatar;
      setAvatarImage(q<HTMLImageElement>('#cl-avatar-preview'), petArt(settings));
      q('#cl-custom-pet').hidden = !isCustom;
      q('#cl-custom-pet-status').textContent = settings.customAvatarDataUrl
        ? (settings.customMapSpriteDataUrl ? '头像和地图立绘已选定。' : '地图将使用圆形头像徽章。')
        : '请导入头像图片。没有主图时会显示哈基米。';
    }

    function renderAll() {
      if (!state) return;
      q('#cl-gen-tomorrow').textContent = state.tomorrow_plan?.blocks?.length ? '刷新明日剧本' : '提前准备明日剧本';
      const art = petArt(state.settings);
      setAvatarImage(q<HTMLImageElement>('#cl-avatar'), art);
      renderSharedCity(art);
      q('#cl-char-name').textContent = state.settings.characterName || '小伴';
      const sleep = state.sleep_state;
      q('#cl-loc-text').textContent = sleep?.is_sleeping
        ? `💤 ${sleep.label} · 预计 ${sleep.wake_at} 醒`
        : (state.dailyLife?.road ? '途中' : state.active_block?.poi_name || state.home_poi?.name || '小窝');
      q('#cl-weather-pill').textContent = `${state.weather.temp_c}°C · ${state.weather.condition}`;
      q('#cl-summary-text').textContent = sleep?.is_sleeping
        ? (sleep.detail || `${sleep.label}中`)
        : (state.plan_label || state.active_block?.activity || '今日暂无安排');
      const city=document.createElement('strong');
      city.textContent=state.city_map.city_name;
      q('#cl-map-city').replaceChildren(city,` · 共 ${state.city_map.pois.length} 个地点`);
      q('#cl-poi-count').textContent = `${state.city_map.pois.length} 个`;

      const list = q('#cl-poi-list');
      list.replaceChildren();
      for (const poi of state.city_map.pois) {
        const li = document.createElement('li');
        li.className = `cl-poi-item${poi.poi_id === selectedPoiId ? ' is-selected' : ''}`;
        const meta = CAT_META[poi.category] ?? CAT_META.other;
        const left = document.createElement('div');
        const name=document.createElement('strong'), detail=document.createElement('div');
        name.textContent=poi.name;
        detail.className='cl-muted';
        detail.textContent=meta.label+' · '+(poi.is_indoor?'室内':'室外');
        left.append(name,detail);
        const btn = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn', textContent: '编辑' });
        btn.addEventListener('click', () => openPoiModal(poi), { signal });
        li.append(left, btn);
        list.append(li);
      }

      q('#cl-weather-detail').textContent = `${state.weather.city}：${state.weather.condition}，当前 ${state.weather.temp_c}°C（${state.weather.temp_min_c}~${state.weather.temp_max_c}°C）`;
      const memUl = q('#cl-mem-list');
      memUl.replaceChildren();
      for (const m of state.memories.slice(0, 8)) {
        memUl.append(Object.assign(document.createElement('li'), { textContent: `[${m.category}] ${m.summary}` + ((m.occurrences ?? 1) > 1 ? ` · ${m.occurrences} 次` : '') }));
      }
      q('#cl-plan-date').textContent = state.plan?.date || state.date;
      renderBlocks(q('#cl-timeline'), state.plan?.blocks ?? [], '今天还没生成剧本，点击上方生成按钮即可。');
      q('#cl-tm-date').textContent = state.tomorrow_plan ? `${state.tomorrow_plan.date} · 已准备 ${state.tomorrow_plan.blocks.length} 段` : `${state.tomorrow_date} · 尚未提前准备`;
      renderBlocks(q('#cl-tm-timeline'), state.tomorrow_plan?.blocks ?? [], '可随时点上方「提前准备明日剧本」预先规划明天。');

      q<HTMLInputElement>('#cl-plan-with-images').checked = Boolean(state.settings.prepareImagesWithPlan);
      q<HTMLInputElement>('#cl-set-city').value = state.settings.cityName;
      q<HTMLInputElement>('#cl-set-name').value = state.settings.characterName;
      renderPetDraft();
      q<HTMLInputElement>('#cl-set-rain').checked = state.settings.rainToIndoor;
      if (!sharedSettingsDirty) {
        q<HTMLInputElement>('#cl-set-shared').checked = state.settings.enableSharedCity;
        q<HTMLInputElement>('#cl-set-room').value = state.settings.sharedRoomId;
      }
      q<HTMLInputElement>('#cl-set-autofill').checked = state.settings.autoFillImages;
      q<HTMLInputElement>('#cl-set-wstart').value = state.settings.imageWindowStart;
      q<HTMLInputElement>('#cl-set-wend').value = state.settings.imageWindowEnd;
      q<HTMLInputElement>('#cl-set-comfyroot').value = state.settings.comfyRoot||'';
      q<HTMLInputElement>('#cl-set-ckpt').value = state.settings.checkpointName;
      q<HTMLInputElement>('#cl-set-diversity').checked = state.settings.enableCompositionDiversity !== false;
      q<HTMLInputElement>('#cl-set-dailyq').value = String(state.settings.dailyImageQuota ?? 2);
      q<HTMLInputElement>('#cl-set-weeklyq').value = String(state.settings.weeklyComicQuota ?? 2);
      if (statusMsg) q('#cl-action-msg').textContent = statusMsg;

      renderScheduleRows();
      renderFestivals();
      renderEconomy();
      renderTransportRows();
      renderComputer();
      renderComicStudioPanel({
        container: q('#cl-comic-studio-host'),
        characterName: state.settings.characterName || '小伴',
        candidates: state.image_studio?.candidates ?? [],
        comics: state.image_studio?.comics ?? [],
        weeklyQuota: state.image_studio?.weeklyQuota ?? 2,
        runComic: (payload, okMsg = '漫画操作完成') => callAction('comicAction', [payload], okMsg),
        loadMediaBlob: (fileName) => ctx.invokeBinary('media', [fileName]),
      });
      renderStarpostBoardPanel({
        container: q('#cl-starpost-board'),
        characterName: state.settings.characterName || '小伴',
        peerNames: (state.sharedPeers ?? []).map((p) => ({ id: p.instanceId, name: p.characterName })),
        today: state.starpost_board?.today || state.date,
        moodTags: state.starpost_board?.mood_tags ?? ['碎碎念', '有点累', '开心事', '小心愿', '漫画留念', '悄悄话'],
        dueCapsules: state.starpost_board?.due_capsules ?? 0,
        posts: state.starpost_board?.posts ?? [],
        runStarpost: (payload, okMsg = '星邮操作完成') => callAction('starpostAction', [payload], okMsg),
      });
      renderDigitalV5Panel(state, {
        container: q('#cl-tab-digital5'),
        playSwitches: { tavern_auto:tavern.bindToggle, trpg_auto:trpg.bindToggle },
        runAction: (action, payload = {}, okMsg = '操作已完成') => callAction('digitalV5Action', [{ action, payload }], okMsg),
        signal,
      });
      void renderExtra();
      drawMap();
    }

    function renderComputer() {
      if (!state?.dailyLife?.computer) return;
      const pc = state.dailyLife.computer;
      renderPort(q('#pc-port'),pc,sendComputerAction,false);
      const power = q<HTMLInputElement>('#cl-pc-power');
      const favorite = q<HTMLSelectElement>('#cl-pc-favorite');
      power.checked = pc.enabled;
      q<HTMLInputElement>('#cl-pc-auto').checked = pc.auto;
      q<HTMLInputElement>('#cl-pc-share').checked = pc.share;
      q<HTMLInputElement>('#cl-pc-mood').checked = pc.moodLink;
      favorite.replaceChildren(new Option('按心情随意挑选', 'auto'));
      for (const game of pc.games) favorite.add(new Option(`${game.title} · ${game.genre}`, game.key));
      favorite.value = pc.favorite;
      favorite.disabled = !pc.enabled;
      q<HTMLInputElement>('#cl-pc-auto').disabled = !pc.enabled;
      q<HTMLInputElement>('#cl-pc-share').disabled = !pc.enabled;
      q<HTMLInputElement>('#cl-pc-mood').disabled = !pc.enabled;
      const title = (key: string) => pc.games.find((item) => item.key === key)?.title ?? '模拟游戏';
      const active = pc.active;
      q('#cl-pc-status').textContent = active
        ? `${title(active.game)} · ${Math.floor(active.progress / 60_000)} / ${Math.floor(active.duration / 60_000)} 分钟`
        : pc.enabled ? '电脑已开启，等待手动开始或空闲时段' : '虚拟电脑已关闭';
      q('#cl-pc-count').textContent = `今日开始 ${pc.starts} / ${pc.dailyLimit} 局`;
      q<HTMLButtonElement>('#cl-pc-play').disabled = !pc.enabled || !!active || pc.starts >= pc.dailyLimit;
      q<HTMLButtonElement>('#cl-pc-stop').disabled = !active;

      const games = q('#cl-pc-games');
      games.replaceChildren();
      for (const game of pc.games) {
        const card = document.createElement('article');
        card.className = 'cl-card cl-pc-game';
        const heading = document.createElement('strong');
        heading.textContent = game.title;
        const genre = document.createElement('span');
        genre.className = 'cl-pill';
        genre.textContent = game.genre;
        const description = document.createElement('p');
        description.textContent = game.description;
        const save = document.createElement('p');
        save.className = 'cl-muted';
        save.textContent = `${game.save.rounds} 局 · 胜 ${game.save.wins} · 最高 ${game.save.best} 分`;
        card.append(heading, genre, description, save);
        games.append(card);
      }
      const log = q('#cl-pc-history');
      log.replaceChildren();
      for (const item of pc.history.slice(0, 5)) {
        const row = document.createElement('p');
        row.className = 'cl-muted';
        row.textContent = `${title(item.game)} · ${item.won ? '胜利' : '完成'} · ${item.score} 分 · ${new Date(item.at).toLocaleString()}`;
        log.append(row);
      }
      const events = (state.partners?.events ?? []).filter((item) => item.kind === 'game').slice(0, 4);
      const social = q('#cl-pc-social');
      social.textContent = state.partners?.active
        ? `当前伙伴活动：${state.partners.active}`
        : events.length ? events.map((item) => `${item.text}（${item.status}）`).join(' · ')
          : '等待现有同城伙伴系统产生游戏邀约。双方选中同一款游戏时可参与，活动和邀约仍按城市生活权限调度。';
    }

    async function sendComputerAction(action: string, value?: unknown) {
      try {
        state = await ctx.invoke<StateSnapshot>('computerAction', [{ action, value }]);
        statusMsg = '虚拟电脑状态已更新';
        renderAll();
      } catch (error) {
        setBanner(String(error), true);
      }
    }

    function renderSharedCity(art: ReturnType<typeof petArt>) {
      if (!state) return;
      const peers = state.sharedPeers ?? [];
      const sprites = new Set([art.sprite, ...peers.map((peer) => petArt(peer).sprite)]);
      for (const src of mapSprites.keys()) if (!sprites.has(src)) mapSprites.delete(src);
      for (const src of sprites) {
        if (mapSprites.has(src)) continue;
        const img = new Image();
        img.addEventListener('load', drawMap, { once: true, signal });
        mapSprites.set(src, img);
        img.src = src;
      }
      q('#cl-shared-count').textContent = state.settings.enableSharedCity
        ? `同城 ${peers.filter((peer) => peer.online).length} 位在线` : '';
      const list = q('#cl-shared-peers');
      list.replaceChildren();
      if (!peers.length) {
        list.textContent = state.settings.enableSharedCity ? '暂无同城伙伴' : '本机多开同城联动已关闭';
      }
      for (const peer of peers) {
        const row = document.createElement('div');
        row.className = 'cl-shared-peer';
        const img = document.createElement('img');
        img.className = 'cl-avatar';
        img.alt = '';
        setAvatarImage(img, petArt(peer));
        const detail = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = `${peer.characterName} · ${peer.online ? '在线' : '离线'}`;
        const activity = document.createElement('div');
        activity.className = 'cl-muted';
        activity.textContent = `${peer.currentPoi.name} · ${peer.currentActivity}`;
        detail.append(name, activity);
        const actions = document.createElement('div');
        actions.className = 'cl-actions';
        for (const [method, label, success] of [
          ['greetPeer', '打个招呼', '招呼已发布'],
          ['adoptPeerMap', '同步TA的城市地图', '城市地图已同步'],
        ]) {
          const button = document.createElement('button');
          button.type = 'button';
          button.className = 'cl-btn';
          button.textContent = label;
          button.disabled = method === 'adoptPeerMap' && !peer.cityPois?.length;
          button.addEventListener('click', async () => {
            button.disabled = true;
            try {
              await callAction(method, [{ targetInstanceId: peer.instanceId }], success);
            } finally {
              button.disabled = false;
            }
          });
          actions.append(button);
        }
        row.append(img, detail, actions);
        list.append(row);
      }
      const feed = state.sharedFeed ?? [];
      q('#cl-shared-feed').hidden = !feed.length;
      q('.cl-shared-feed').replaceChildren(...feed.map((item) => Object.assign(document.createElement('li'), {
        textContent: `${new Date(item.at).toLocaleString()} · ${item.authorName} · ${item.text}`,
      })));
    }

    function openPoiModal(poi: CityPoi | null, nx = 500, ny = 500) {
      q('#cl-poi-modal-title').textContent = poi ? '修改地点' : '新增城市地点';
      q<HTMLInputElement>('#cl-poi-id').value = poi?.poi_id || '';
      q<HTMLInputElement>('#cl-poi-x').value = String(Math.round(poi?.norm_x ?? nx));
      q<HTMLInputElement>('#cl-poi-y').value = String(Math.round(poi?.norm_y ?? ny));
      q<HTMLInputElement>('#cl-poi-name').value = poi?.name || '';
      q<HTMLSelectElement>('#cl-poi-cat').value = poi?.category || 'other';
      q<HTMLInputElement>('#cl-poi-srv').value = (poi?.services ?? []).join(', ');
      q<HTMLInputElement>('#cl-poi-pmin').value = String(poi?.price_min ?? 0);
      q<HTMLInputElement>('#cl-poi-pmax').value = String(poi?.price_max ?? 0);
      q<HTMLInputElement>('#cl-poi-gifts').value = (poi?.gift_candidates ?? []).join(', ');
      q<HTMLInputElement>('#cl-poi-indoor').checked = poi?.is_indoor ?? true;
      q<HTMLInputElement>('#cl-poi-home').checked = poi?.poi_id === state?.city_map.home_poi_id;
      q('#cl-poi-del').hidden = !poi || poi.poi_id === state?.city_map.home_poi_id;
      q('#cl-poi-modal').hidden = false;
    }

    function addFestival(item?:FestivalEvent) {
      const rows=q('#cl-festival-rows');
      if(rows.childElementCount>=64){setBanner('最多添加 64 个节日或生日',true,4000);return;}
      const row=document.createElement('div');
      row.className='cl-festival-item';
      row.append(...templateNodes('<label>类型<select name="kind" class="cl-select"><option value="festival">节日</option><option value="birthday">生日</option></select></label>'+
        '<label>月日<input name="date" class="cl-input" required maxlength="5" placeholder="05-20" pattern="[0-9]{2}-[0-9]{2}"></label>'+
        '<label>名称或昵称<input name="name" class="cl-input" required maxlength="32" placeholder="例如小禾"></label>'+
        '<label>剧本灵感（选填）<input name="hint" class="cl-input" maxlength="80" placeholder="例如写一张生日卡"></label>'+
        '<button class="cl-btn" type="button">移除</button>'));
      if(item)row.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[name]').forEach(f=>{
        f.value=item[f.name as keyof FestivalEvent]||'';
      });
      row.querySelector('button')!.onclick=()=>{row.remove();markFestivalDirty();};
      rows.append(row);
    }
    function markFestivalDirty(){
      festivalDirty=true;
      q('#cl-festival-result').textContent='尚未保存';
    }
    function renderFestivals(){
      const cfg=state?.festivals;
      q('#cl-festival').hidden=!cfg;
      if(!cfg||festivalDirty||festivalRendered===JSON.stringify(cfg))return;
      festivalRendered=JSON.stringify(cfg);
      input('festival-enabled').checked=cfg.enabled;
      input('festival-builtins').checked=cfg.builtins;
      q('#cl-festival-presets').textContent=cfg.preset.join('　');
      q('#cl-festival-rows').replaceChildren();
      cfg.events.forEach(addFestival);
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
        stSel.append(new Option('工作学习','work'),new Option('空闲陪伴','free'),new Option('睡觉休息','rest'));
        stSel.value = slot.status;
        const del = Object.assign(document.createElement('button'), { type: 'button', className: 'cl-btn danger', textContent: '删除' });
        sIn.addEventListener('input', () => { slot.start = sIn.value; }, { signal });
        eIn.addEventListener('input', () => { slot.end = eIn.value; }, { signal });
        stSel.addEventListener('change', () => { slot.status = stSel.value as OwnerSlot['status']; }, { signal });
        del.addEventListener('click', () => { rows.splice(idx, 1); renderScheduleRows(); }, { signal });
        row.append(sIn, eIn, stSel, del);
        box.append(row);
      });
    }

    let lifeSettingsDirty = false;
    let lifeSettingsPending = false;
    let lifeCarePending = false;
    let lifeUi: {
      section: HTMLElement;
      content: HTMLElement;
      daily: HTMLInputElement;
      social: HTMLInputElement;
      health: HTMLInputElement;
      save: HTMLButtonElement;
    } | null = null;

    function lifeText(value: unknown, fallback = '—'): string {
      if (typeof value === 'string') return value.trim() || fallback;
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
      return fallback;
    }

    function lifeNumber(value: unknown): number {
      return typeof value === 'number' && Number.isFinite(value) ? value : 0;
    }

    function lifeMoney(value: unknown): string {
      return `¥${lifeNumber(value).toFixed(2)}`;
    }

    function lifeRecords(value: unknown): Array<Record<string, unknown>> {
      if (!Array.isArray(value)) return [];
      return value.filter((item): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item));
    }

    function lifeElement<K extends keyof HTMLElementTagNameMap>(
      tag: K,
      className: string,
      text?: string,
    ): HTMLElementTagNameMap[K] {
      const node = document.createElement(tag);
      node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function lifeIcon(): SVGSVGElement {
      const ns = 'http://www.w3.org/2000/svg';
      const svg = document.createElementNS(ns, 'svg');
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('width', '18');
      svg.setAttribute('height', '18');
      svg.setAttribute('fill', 'none');
      svg.setAttribute('stroke', 'currentColor');
      svg.setAttribute('stroke-width', '1.5');
      svg.setAttribute('stroke-linecap', 'round');
      svg.setAttribute('stroke-linejoin', 'round');
      svg.setAttribute('aria-hidden', 'true');
      const path = document.createElementNS(ns, 'path');
      path.setAttribute('d', 'M6 3h12v18H6z M9 8h6 M9 12h6 M9 16h4');
      svg.append(path);
      return svg;
    }

    function lifeCard(parent: HTMLElement, title: string, color: string): HTMLElement {
      const card = lifeElement('article', `cl-life-card cl-life-${color}`);
      const heading = lifeElement('h4', 'cl-life-card-title');
      heading.append(lifeIcon(), document.createTextNode(title));
      card.append(heading);
      parent.append(card);
      return card;
    }

    function lifeLine(parent: HTMLElement, text: string, muted = false): void {
      parent.append(lifeElement('p', muted ? 'cl-life-note' : 'cl-life-line', text));
    }

    function lifeList(parent: HTMLElement, rows: string[], empty: string): void {
      if (!rows.length) {
        lifeLine(parent, empty, true);
        return;
      }
      const list = lifeElement('ul', 'cl-life-list');
      for (const text of rows) list.append(lifeElement('li', '', text));
      parent.append(list);
    }

    function ensureLifeUi(): NonNullable<typeof lifeUi> {
      if (lifeUi) return lifeUi;
      const section = lifeElement('section', 'cl-life-section');
      section.setAttribute('aria-label', '城市生活手账');
      const header = lifeElement('div', 'cl-life-header');
      header.append(lifeElement('h3', 'cl-life-title', '城市生活手账'));
      const controls = lifeElement('div', 'cl-life-controls');
      const makeToggle = (id: string, text: string): HTMLInputElement => {
        const label = lifeElement('label', 'cl-life-toggle');
        const checkbox = lifeElement('input', '');
        checkbox.type = 'checkbox';
        checkbox.id = id;
        checkbox.addEventListener('change', () => {
          lifeSettingsDirty = true;
        }, { signal });
        label.append(checkbox, document.createTextNode(text));
        controls.append(label);
        return checkbox;
      };
      const daily = makeToggle('cl-life-enable-daily', '日常生活');
      const social = makeToggle('cl-life-enable-social', '伙伴社交');
      const health = makeToggle('cl-life-enable-health', '健康生活');
      const save = lifeElement('button', 'cl-btn', '保存生活开关');
      save.type = 'button';
      controls.append(save);
      const content = lifeElement('div', 'cl-life-content');
      header.append(controls);
      section.append(header, content);
      q('#cl-tab-economy').prepend(section);
      lifeUi = { section, content, daily, social, health, save };

      save.addEventListener('click', async () => {
        if (lifeSettingsPending || !state) return;
        const payload = {
          enableDailyLife: daily.checked,
          enableSocial: social.checked,
          enableHealth: health.checked,
        };
        lifeSettingsPending = true;
        renderDailyLife();
        try {
          const saved = await callAction('saveSettings', [payload], '生活开关已保存');
          if (saved) lifeSettingsDirty = false;
        } catch (error) {
          if (!signal.aborted) {
            setBanner(error instanceof Error ? error.message : '生活开关保存失败，请重试。', false, 5000);
          }
        } finally {
          lifeSettingsPending = false;
          if (!signal.aborted) renderDailyLife();
        }
      }, { signal });
      return lifeUi;
    }

    function renderDailyLife(): void {
      if (!state || signal.aborted) return;
      const ui = ensureLifeUi();
      if (!lifeSettingsDirty && !lifeSettingsPending) {
        ui.daily.checked = state.settings.enableDailyLife === true;
        ui.social.checked = state.settings.enableSocial === true;
        ui.health.checked = state.settings.enableHealth === true;
      }
      ui.daily.disabled = lifeSettingsPending;
      ui.social.disabled = lifeSettingsPending;
      ui.health.disabled = lifeSettingsPending;
      ui.save.disabled = lifeSettingsPending;
      ui.save.textContent = lifeSettingsPending ? '正在保存…' : '保存生活开关';
      ui.content.replaceChildren();

      const life = state.dailyLife;
      const partners = state.partners;
      ui.content.append(lifeElement('h3', 'cl-life-subtitle', '日常生活'));
      if (!state.settings.enableDailyLife) {
        lifeLine(ui.content, '日常生活尚未开启，已有手账保留展示。', true);
      }
      if (!life) {
        lifeLine(ui.content, '暂未获取到日常生活数据，请刷新后查看。', true);
      } else {
        const grid = lifeElement('div', 'cl-life-grid');
        ui.content.append(grid);

        const healthCard = lifeCard(grid, '饱腹与健康', 'green');
        const fullness = Math.round(Math.max(0, Math.min(100, lifeNumber(life.fullness))));
        lifeLine(healthCard, `饱腹 ${fullness}%`);
        const fullnessBar = lifeElement('progress', 'cl-life-progress');
        fullnessBar.max = 100;
        fullnessBar.value = fullness;
        fullnessBar.setAttribute('aria-label', '饱腹程度');
        healthCard.append(fullnessBar);
        lifeLine(healthCard, `今日用餐 ${Math.max(0, Math.floor(lifeNumber(life.meals_today)))} 次`, true);
        if (!life.health_enabled) {
          lifeLine(healthCard, '健康生活已关闭', true);
        } else {
          const sick = life.health?.sick === true;
          lifeLine(healthCard, lifeText(life.health?.label, sick ? '身体不适' : '状态良好'));
          if (sick) {
            const recovery = lifeText(life.health?.recovery, '');
            if (recovery) lifeLine(healthCard, `恢复：${recovery}`, true);
            const care = lifeElement('button', 'cl-btn', lifeCarePending ? '正在关怀…' : '关怀伙伴');
            care.type = 'button';
            care.disabled = lifeCarePending;
            care.addEventListener('click', async () => {
              if (lifeCarePending) return;
              lifeCarePending = true;
              renderDailyLife();
              try {
                await callAction('carePartner', [], '已关怀伙伴');
              } catch (error) {
                if (!signal.aborted) {
                  setBanner(error instanceof Error ? error.message : '关怀失败，请重试。', false, 5000);
                }
              } finally {
                lifeCarePending = false;
                if (!signal.aborted) renderDailyLife();
              }
            }, { signal });
            healthCard.append(care);
          }
        }

        const spending = lifeCard(grid, '今日开销', 'brown');
        spending.append(lifeElement('p', 'cl-life-amount', lifeMoney(life.today_cost)));
        lifeLine(spending, `可用积蓄 ${lifeMoney(life.available_savings)}`, true);

        const wish=lifeCard(grid,'目标储蓄 · 留用 ¥150','amber');
        for(const item of life.funds??[]){
          lifeLine(wish,item.label+' · '+(item.name||'暂无候选'));
          lifeLine(wish,lifeMoney(item.saved)+' / '+lifeMoney(item.price)+' · '+item.status,true);
          const progress=lifeElement('progress','cl-life-progress');
          progress.max=item.price||1;progress.value=item.saved;
          progress.setAttribute('aria-label',item.label+'储蓄进度');wish.append(progress);
        }
        for(const g of life.wish_goals??[]) if(g.status==='active'){
          lifeLine(wish,'客厅心愿 · '+g.title);
          lifeLine(wish,'钱包 '+lifeMoney(g.progress)+' / 原价 '+lifeMoney(g.target_amount),true);
        }
        if(life.wearing)lifeLine(wish,'今日穿搭 · '+life.wearing);
        if(life.wardrobe?.length)lifeLine(wish,'衣柜 · '+life.wardrobe.join('、'),true);
        if(life.lastGoal)lifeLine(wish,life.lastGoal,true);
        const street=lifeCard(grid,'街巷与行程','green');
        if(life.mastery?.length)lifeLine(street,'已掌握 · '+life.mastery.join('、'));
        if(life.road)lifeLine(street,life.road.text+' · '+life.road.progress+'%');
        lifeList(street,(life.shops??[]).map(x=>x.place+' · '+x.name+' · '+x.rank+' ×'+x.count),'还没有常去的小店。');
        lifeList(street,(life.streetLog??[]).slice(0,5),'暂时没有路上见闻。');
        const assets = lifeCard(grid, '随身物品与偏爱', 'blue');
        lifeList(assets, lifeRecords(life.assets).map(item =>
          `${lifeText(item.name, '物品')} · 最近使用 ${lifeText(item.last_use, '尚未使用')}`),
        '还没有记录物品。');
        const favorites = Array.isArray(life.favorites)
          ? life.favorites.filter((item): item is string => typeof item === 'string' && !!item.trim())
          : [];
        lifeLine(assets, favorites.length ? `偏爱：${favorites.join('、')}` : '偏爱正在慢慢发现。', true);

        const events = lifeCard(grid, '最近生活事件', 'purple');
        const todayEvents = lifeRecords(life.events)
          .filter(event => event.day === state?.date)
          .slice(-8);
        lifeList(events, todayEvents.map(event => {
          const cost = lifeNumber(event.cost);
          const costText = cost > 0 ? ` · 支出 ${lifeMoney(cost)}`
            : cost < 0 ? ` · 返还 ${lifeMoney(-cost)}` : '';
          return `${lifeText(event.time)} · ${lifeText(event.text, '生活记录')}${costText}`;
        }), '今天还没有生活事件。');
      }

      ui.content.append(lifeElement('h3', 'cl-life-subtitle', '伙伴往来'));
      if (!partners) {
        lifeLine(ui.content, '暂未获取到伙伴往来数据，请刷新后查看。', true);
        return;
      }
      const socialGrid = lifeElement('div', 'cl-life-social-grid');
      ui.content.append(socialGrid);
      const current = lifeCard(socialGrid, '当前', 'green');
      lifeLine(current, partners.enabled ? '伙伴往来已开启' : '伙伴往来未开启', true);
      lifeLine(current, lifeText(partners.active, '此刻没有正在进行的往来。'));

      const history = lifeCard(socialGrid, '往来记录', 'brown');
      lifeList(history, lifeRecords(partners.events).slice(0, 8).map(event => {
        const status = lifeText(event.status, '');
        return `${lifeText(event.time)} · ${lifeText(event.text, '往来记录')}${status ? ` · ${status}` : ''}`;
      }), '还没有往来记录。');

      const relations = lifeCard(socialGrid, '关系', 'blue');
      const relationRows = partners.relations && typeof partners.relations === 'object'
        && !Array.isArray(partners.relations)
        ? Object.entries(partners.relations)
          .filter(([, score]) => typeof score === 'number' && Number.isFinite(score))
          .sort(([nameA, scoreA], [nameB, scoreB]) => scoreB - scoreA || nameA.localeCompare(nameB))
          .map(([name, score]) => `${name} · ${score}`)
        : [];
      lifeList(relations, relationRows, '还没有认识的伙伴。');

      const gifts = lifeCard(socialGrid, '花束', 'purple');
      lifeList(gifts, lifeRecords(partners.gifts).map(gift =>
        `${lifeText(gift.name, '花束')} · 来自 ${lifeText(gift.from_name, '伙伴')} · ${lifeText(gift.day)}`),
      '还没有收到花束。');
    }

    function renderEconomy() {
      renderDailyLife();
      if (!state) return;
      renderCareer();
      q('#cl-balance').classList.toggle('is-negative', state.wallet.balance < 0);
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
        if (tr.id.startsWith('owned-')) {
          row.textContent='已解锁 · '+tr.name+' ¥'+tr.cost+' / '+tr.speed_kmh+' km/h · 晴天可用';
          row.style.display='block'; box.append(row); return;
        }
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
      refreshPlayApps();
    }

    let bannerTimer: number | null = null;
    function setBanner(msg: string, isError = false, autoHideMs = 0) {
      const banner = q('#cl-banner');
      if (bannerTimer !== null) {
        window.clearTimeout(bannerTimer);
        bannerTimer = null;
      }
      if (!msg) {
        banner.hidden = true;
        return;
      }
      banner.textContent = msg;
      banner.classList.toggle('is-error', isError);
      banner.hidden = false;
      if (autoHideMs > 0) {
        bannerTimer = window.setTimeout(() => { banner.hidden = true; bannerTimer = null; }, autoHideMs);
      }
    }

    async function callAction(method: string, args: unknown[], okMsg: string) {
      statusMsg = '处理中…';
      q('#cl-action-msg').textContent = statusMsg;
      setBanner(statusMsg, false, 0);
      try {
        const res = await ctx.invoke<{ state?: StateSnapshot; rendered_images?: number; message?: string; ok?: boolean }>(method, args);
        if (res?.state) state = res.state;
        else await refreshState();
        const extra = typeof res?.rendered_images === 'number' && res.rendered_images > 0 ? `（已生成 ${res.rendered_images} 张配图）` : '';
        statusMsg = `${res?.message || okMsg}${extra}`;
        const failed = res?.ok === false;
        setBanner(statusMsg, failed, 4200);
        renderAll();
        void ctx.refresh();
        return !failed;
      } catch (err) {
        statusMsg = err instanceof Error ? err.message : String(err);
        q('#cl-action-msg').textContent = statusMsg;
        setBanner(statusMsg, true, 5000);
        ctx.ui.toast(statusMsg);
        return false;
      }
    }

    const input = (id: string) => q<HTMLInputElement>('#cl-' + id);
    const select = (id: string) => q<HTMLSelectElement>('#cl-' + id);
    const value = (id: string) => input(id).value.trim();
    const yen = (amount: number) => '¥' + amount.toFixed(2);
    const percent = (rate: number) => (rate * 100).toFixed(1) + '%';
    const modeName = { train: '火车', flight: '飞机' };
    const tripStatus = { scheduled: '待出发', traveling: '去程途中', visiting: '游览中', returning: '返程途中', completed: '已结束' };
    let travelHint: { query: string; scene: string } | undefined;
    let jobHint: { name: string; scene: string } | undefined;
    let savedAutonomy: boolean | undefined;

    function updateOptions(id: string, options: Array<[string, string]>, preferred: string) {
      const control = select(id);
      const selected = control.value || preferred;
      control.replaceChildren(...options.map(([key, label]) => new Option(label, key)));
      if (options.some(([key]) => key === selected)) control.value = selected;
    }

    function renderCareer() {
      if (!state) return;
      const { careerState: career, bankLoan: bank, lastAutonomousAction: action, travelTrips, settings } = state;
      const banner = q('#cl-autonomy-status');
      const actionNames: Record<string, string> = {
        none: '今日照常进行', borrow_bank: '借款', repay_bank: '还款', apply_job: '面试',
        part_time_gig: '做零工', practice_dream: '练习梦想', attempt_dream: '挑战突破', start_travel: '安排旅行',
      };
      banner.hidden = !action;
      if (action) {
        const reason = action.reason === 'pending' ? '处理中…' : action.reason;
        banner.textContent = [action.date, actionNames[action.action] ?? action.action, reason].filter(Boolean).join(' · ');
      }
      if (savedAutonomy === undefined || input('set-autonomy').checked === savedAutonomy) {
        input('set-autonomy').checked = settings.enableAiAutonomy;
      }
      savedAutonomy = settings.enableAiAutonomy;
      q('#cl-job-status').textContent = career.job.name + ' · 本周已工作 ' + career.workedHours + ' 小时 · 待结工资 ' + yen(career.pendingWeeklyWage)
        + ' · 标准周 ' + career.job.hours * 5 + ' 小时 / ' + yen(career.job.hours * 5 * career.job.hourlyRate);
      const interview = career.lastInterview;
      q('#cl-interview').textContent = interview
        ? interview.jobName + ' · ' + (interview.passed ? '通过' : '未通过') + ' · 通过率 ' + percent(interview.probability) + ' · ' + interview.reason
        : '暂无面试记录';
      const jobs = Object.entries(career.jobs);
      updateOptions('job', jobs.filter(([, job]) => job.weekly).map(([id, job]) => [id, job.name + ' · ' + yen(job.hourlyRate) + '/小时']), career.jobId);
      updateOptions('gig-job', jobs.filter(([, job]) => !job.weekly).map(([id, job]) => [id, job.name + ' · ' + yen(job.hourlyRate * job.hours) + '/次']), 'delivery');
      updateOptions('dream', Object.entries(career.dreamTracks).map(([id, dream]) => [id, dream.name]), career.dreamTrack);
      q('#cl-dream-status').textContent = career.dream.name + ' · 等级 ' + career.dreamTier
        + ' · 基础突破率 ' + percent(career.breakthroughProbability) + ' · 周收入 ' + yen(career.dream.weeklyRate * career.dreamTier);
      q('#cl-bank-status').textContent = '欠款 ' + yen(bank.debt) + ' · 可借 ' + yen(bank.availableCredit) + ' / ' + yen(bank.creditLimit)
        + (bank.overdue ? ' · 已逾期' : '');
      const trips = [...travelTrips].reverse();
      const visible = [...trips.filter((trip) => trip.status !== 'completed'), ...trips.filter((trip) => trip.status === 'completed').slice(0, 3)];
      const cards = visible.map((trip) => {
        const card = document.createElement('article');
        card.className = 'cl-trip';
        const title = document.createElement('strong');
        title.textContent = trip.destination.name + ' · ' + (tripStatus[trip.status as keyof typeof tripStatus] ?? trip.status);
        const details = document.createElement('p');
        details.className = 'cl-muted';
        const dates = [trip.departureAt, trip.completedAt].map((date) => new Date(date).toLocaleString('zh-CN'));
        details.textContent = modeName[trip.mode] + ' · 停留 ' + trip.visitDays + ' 天 · 往返 ' + yen(trip.totalFare)
          + ' · ' + dates.join(' 至 ') + ' · ' + trip.destination.weather;
        card.append(title, details);
        return card;
      });
      q('#cl-trips').replaceChildren(...(cards.length ? cards : ['暂无旅行记录']));
    }

    function renderDestination(place?: Destination) {
      const output = q('#cl-destination');
      const mode = select('travel-mode');
      for (const option of Array.from(mode.options)) {
        option.disabled = place ? !place.routes[option.value as TravelTrip['mode']] : false;
      }
      if (mode.selectedOptions[0]?.disabled) mode.value = place?.routes.flight ? 'flight' : 'train';
      if (!place) {
        output.textContent = '';
        return;
      }
      const location = document.createElement('strong');
      location.textContent = [place.name, place.country, place.isDomestic ? '国内' : '海外'].filter(Boolean).join(' · ');
      const weather = document.createElement('p');
      const distance = place.distanceKm === undefined ? '' : ' · 距离 ' + place.distanceKm.toFixed(0) + ' km';
      weather.textContent = place.lat.toFixed(4) + '°, ' + place.lon.toFixed(4) + '°' + distance
        + ' · ' + (place.weatherIsLive ? '实时天气 ' : '') + place.weather;
      const routes = document.createElement('ul');
      for (const mode of ['train', 'flight'] as const) {
        const line = document.createElement('li');
        const route = place.routes[mode];
        line.textContent = modeName[mode] + (route
          ? ' · 单程 ' + yen(route.cost) + ' · 往返 ' + yen(route.roundTripFare) + ' · 单程 ' + route.realHours + ' 小时（模拟 ' + route.transitHours + ' 小时）'
          : ' · 无可用路线');
        routes.append(line);
      }
      output.replaceChildren(location, weather, routes);
    }

    function requiredText(id: string, label: string) {
      const text = value(id);
      if (!text) throw new Error('请填写' + label);
      return text;
    }

    function number(id: string, label: string) {
      const field = input(id);
      if (!field.value || !field.checkValidity()) throw new Error('请填写有效的' + label);
      return field.valueAsNumber;
    }

    const rpc = <T,>(method: string, payload?: object) => ctx.invoke<T>(method, payload ? [payload] : []);
    let careerPending = false;
    function bindCareer(id: string, run: () => Promise<string>, refresh = true) {
      const button = q<HTMLButtonElement>('#cl-' + id);
      button.addEventListener('click', async () => {
        if (careerPending) return;
        careerPending = true;
        button.disabled = true;
        setBanner('处理中…');
        try {
          const message = await run();
          if (refresh) await refreshState();
          setBanner(message, false, 6000);
        } catch (err) {
          setBanner(err instanceof Error ? err.message : String(err), true, 6000);
        } finally {
          careerPending = false;
          button.disabled = false;
        }
      }, { signal });
    }

    bindCareer('save-autonomy', async () => {
      const enabled = input('set-autonomy').checked;
      const res = await rpc<{ state: StateSnapshot }>('saveSettings', { enableAiAutonomy: enabled });
      state = res.state;
      savedAutonomy = enabled;
      renderAll();
      return '自主生活设置已保存';
    }, false);
    bindCareer('autonomy', async () => {
      const result = await rpc<NonNullable<StateSnapshot['lastAutonomousAction']>>('runAutonomyTick');
      return result.reason === 'disabled' ? '请先在设置中开启 AI 自主决策'
        : result.reason || (result.acted ? '今日自主行动已记录' : '今日巡检结果 · 无需行动');
    });
    bindCareer('surprise', async () => {
      const result = await rpc<{ triggered: boolean; reason?: string }>('triggerUnexpectedEvent', { force: true });
      return result.reason || (result.triggered ? '突发事件已加入剧本' : '这次未触发突发事件');
    });
    bindCareer('save-job', async () => {
      await rpc('setJob', { jobId: select('job').value });
      return '岗位已保存';
    });
    async function apply(payload: object) {
      const result = await rpc<{ interview: NonNullable<StateSnapshot['careerState']['lastInterview']> }>('applyJob', payload);
      return result.interview.reason + ' 通过率 ' + percent(result.interview.probability);
    }
    bindCareer('apply-job', () => apply({ jobId: select('job').value }));
    bindCareer('apply-custom', () => {
      const name = requiredText('job-name', '岗位名称');
      return apply({ customJob: { name, hourlyRate: number('job-rate', '时薪'), sceneHintEn: jobHint?.name === name ? jobHint.scene : undefined } });
    });
    bindCareer('gig', async () => {
      const result = await rpc<{ wage: number }>('runGig', { jobId: select('gig-job').value });
      return '零工收入 ' + yen(result.wage) + ' 已到账';
    });
    bindCareer('settle', async () => {
      const result = await rpc<{ wage: number; dreamPayout: number; repayment: number } | null>('settleWeek');
      return result ? '本周已结算 · 工资 ' + yen(result.wage) + ' · 梦想收入 ' + yen(result.dreamPayout)
        + ' · 还贷 ' + yen(result.repayment) : '当前没有待结算的周收入';
    });
    bindCareer('switch-dream', async () => {
      await rpc('dreamAction', { action: 'switch', trackId: select('dream').value });
      return '梦想赛道已保存';
    });
    bindCareer('custom-dream', async () => {
      await rpc('dreamAction', { action: 'custom', name: requiredText('dream-name', '梦想名称'), weeklyRate: number('dream-rate', '周收入') });
      return '自定义梦想已保存';
    });
    bindCareer('practice', async () => {
      await rpc('dreamAction', { action: 'practice', hours: 2 });
      return '已练习 2 小时';
    });
    bindCareer('attempt', async () => {
      const result = await rpc<{ success: boolean }>('dreamAction', { action: 'attempt', stake: number('stake', '挑战金额') });
      return result.success ? '梦想突破成功' : '本次突破未成功，挑战金额已扣除';
    });
    bindCareer('borrow', async () => {
      await rpc('borrowBank', { amount: number('borrow-amount', '借款金额') });
      return '借款已到账';
    });
    bindCareer('repay', async () => {
      await rpc('repayBank', { amount: number('repay-amount', '还款金额') });
      return '还款已处理';
    });
    input('query').addEventListener('input', () => {
      renderDestination();
      travelHint = undefined;
    }, { signal });
    bindCareer('resolve', async () => {
      const query = requiredText('query', '目的地');
      const place = await rpc<Destination>('resolveDestination', { query });
      if (value('query') === query) renderDestination(place);
      return '目的地已解析';
    }, false);
    bindCareer('start-travel', async () => {
      const query = requiredText('query', '目的地');
      const trip = await rpc<TravelTrip>('startTravel', {
        query, mode: select('travel-mode').value, visitDays: number('visit-days', '停留天数'),
        sceneHintEn: travelHint?.query === query ? travelHint.scene : undefined,
      });
      if (value('query') === query) renderDestination(trip.destination);
      return '已预订 ' + trip.destination.name + ' 往返行程，共 ' + yen(trip.totalFare);
    });

    for (const kind of ['job', 'dream', 'travel'] as const) {
      bindCareer('imagine-' + kind, async () => {
        const suggestion = await rpc<{
          name: string; reason?: string; hourlyRate?: number; weeklyRate?: number;
          query?: string; mode?: TravelTrip['mode']; sceneHintEn?: string;
        }>('imagineSuggestion', { kind });
        if (kind === 'travel') {
          const query = suggestion.query?.trim() || suggestion.name;
          input('query').value = query;
          renderDestination();
          if (suggestion.mode === 'train' || suggestion.mode === 'flight') select('travel-mode').value = suggestion.mode;
          travelHint = suggestion.sceneHintEn ? { query, scene: suggestion.sceneHintEn } : undefined;
          const place = await rpc<Destination>('resolveDestination', { query });
          if (value('query') === query) renderDestination(place);
        } else if (kind === 'job') {
          const name = suggestion.name.trim().slice(0, 60);
          input('job-name').value = name;
          if (Number.isFinite(suggestion.hourlyRate)) {
            input('job-rate').value = Math.min(55, Math.max(18, suggestion.hourlyRate!)).toFixed(2);
          }
          jobHint = suggestion.sceneHintEn ? { name, scene: suggestion.sceneHintEn } : undefined;
        } else {
          input('dream-name').value = suggestion.name.trim().slice(0, 60);
          if (Number.isFinite(suggestion.weeklyRate)) {
            input('dream-rate').value = Math.min(900, Math.max(250, suggestion.weeklyRate!)).toFixed(2);
          }
        }
        return [suggestion.name, suggestion.reason].filter(Boolean).join(' · ');
      }, false);
    }

    type Extras = ReturnType<CityLifeEngine['panelExtras']>;
    let layerMap: any;
    let sdk: Promise<any> | undefined;
    let generation = 0;
    let mapKey = '';
    const layer = q<HTMLSelectElement>('#cl-layer');
    const geo = q('#cl-geo');
    function clearMap() {
      generation++;
      mapKey = '';
      try { layerMap?.clearMap(); } catch {}
      try { layerMap?.destroy(); } catch {}
      layerMap = undefined;
      geo.replaceChildren();
    }
    signal.addEventListener('abort',clearMap,{once:true});
    let previewKey='',previewCode='';
    const showCenter=mountApiCenter(q('#cl-api-center'),a=>rpc('apiCenter',a),refreshState,(key,code)=>{
      previewKey=key==='__CLEAR__'?'':key;
      previewCode=code==='__CLEAR__'?'':code;
      clearMap();
    });
    function loadMap() {
      const host = window as any;
      if (host.AMap?.Map) return Promise.resolve(host.AMap);
      if (!sdk) sdk = new Promise((resolve,reject)=>{
        const script = document.createElement('script');
        if (previewCode) host._AMapSecurityConfig = {securityJsCode:previewCode};
        const timeout = window.setTimeout(fail,8000);
        function fail() {
          clearTimeout(timeout); script.remove(); sdk=undefined; reject(Error('高德加载失败'));
        }
        script.onerror=fail;
        script.onload=()=>{ clearTimeout(timeout); if(host.AMap?.Map) resolve(host.AMap); else fail(); };
        script.src='https://webapi.amap.com/maps?v=2.0&key='+encodeURIComponent(previewKey!);
        document.head.append(script);
      });
      return sdk;
    }
    async function showMap(x:Extras) {
      const mode = layer.selectedIndex;
      const places = x.realPlaces;
      const key = JSON.stringify([mode,places,x.homeRadiusM,previewKey]);
      if (mapKey===key) return;
      clearMap();
      mapKey=key;
      const token=generation;
      const center=places.find(p=>!p.temporary)??places[0];
      const note=q('#cl-geo-note');
      function diagram(msg:string) {
        geo.replaceChildren();
        note.textContent=msg;
        const ring=document.createElement('div');
        ring.className='cl-ring';
        ring.textContent=(center?.name??'添加常居点')+' · '+x.homeRadiusM+' m';
        geo.append(ring);
        places.forEach((p,i)=>{
          const pin=document.createElement('span');
          const dx=(p.lon-center.lon)*111320*Math.cos(center.lat*Math.PI/180);
          const dy=(center.lat-p.lat)*111320;
          const scale=98/Math.max(x.homeRadiusM,Math.hypot(dx,dy));
          pin.className='cl-pin'; pin.title=p.name; pin.textContent=String(i+1);
          pin.style.left='calc(50% + '+dx*scale+'px)';
          pin.style.top='calc(50% + '+dy*scale+'px)';
          ring.append(pin);
        });
      }
      if (!mode || !previewKey || !center) {
        diagram(mode&&!previewKey?'请在 API 中心输入本次预览的高德 JS 凭据，当前显示示意圈':'示意圈 · 圈外地点沿边缘标记');
        return;
      }
      note.textContent='正在加载高德地图…';
      try {
        const A=await loadMap();
        if (token!==generation) return;
        const origin=[center.lon,center.lat];
        layerMap=new A.Map(geo,{center:origin,zoom:Math.max(5,Math.min(18,Math.round(15-Math.log2(x.homeRadiusM/500)))),
          viewMode:mode===2?'3D':'2D',pitch:mode===2?55:0,
          ...(mode===3?{layers:[new A.TileLayer.Satellite(),new A.TileLayer.RoadNet()]}:{})});
        layerMap.add(new A.Circle({center:origin,radius:x.homeRadiusM,strokeColor:'#287fea',fillColor:'#318cf5',fillOpacity:.16}));
        for (const p of places) layerMap.add(new A.Marker({position:[p.lon,p.lat]}));
        note.textContent='常居半径 '+x.homeRadiusM+' m';
      } catch {
        if (token===generation) { clearMap(); diagram('高德不可用，已切回示意圈'); }
      }
    }
    function act(action:string, fields:Record<string,unknown>) {
      return callAction('homeAction',[{action,...fields}],'已更新');
    }
    function button(parent:HTMLElement,title:string,click:()=>unknown) {
      const b=document.createElement('button');
      b.type='button'; b.className='cl-btn'; b.textContent=title; b.onclick=click;
      parent.append(b); return b;
    }
    for(const [id,action] of Object.entries({'cl-place':'place','cl-owner-now':'owner','cl-item':'item','cl-custom':'custom'})){
      const form=q<HTMLFormElement>('#'+id);
      form.addEventListener('submit',async ev=>{
        ev.preventDefault();
        const data=Object.fromEntries(new FormData(form));
        if(await act(action,{...data,lat:Number(data.lat),lon:Number(data.lon),temporary:!!data.temporary})) form.reset();
      },{signal});
    }
    for(const name of ['写代码','剪视频','刚回家','出门上课','有点累','准备睡觉'])
      button(q('#cl-quick'),name,()=>act('owner',{name}));

    function card(parent:HTMLElement,title:string,body:string) {
      const el=document.createElement('article');
      el.className='cl-card';
      const heading=document.createElement('strong'); heading.textContent=title;
      const p=document.createElement('p'); p.textContent=body;
      el.append(heading,p); parent.append(el); return el;
    }
    async function upload(name:string,file:File) {
      try {
        if(file.size>12*1024*1024 || !/^image\/(jpeg|png|webp)$/.test(file.type)) throw Error('请选择 12MB 以内的 JPEG、PNG 或 WebP');
        const src=await createImageBitmap(file);
        const canvas=document.createElement('canvas');
        const scale=Math.min(1,960/Math.max(src.width,src.height));
        canvas.width=Math.max(1,Math.round(src.width*scale)); canvas.height=Math.max(1,Math.round(src.height*scale));
        canvas.getContext('2d')!.drawImage(src,0,0,canvas.width,canvas.height); src.close();
        await act('photo',{name,data:canvas.toDataURL('image/jpeg',.76)});
      } catch(e) { setBanner(String(e),true); }
    }
    let placeKey='';
    function renderPlaces(x:Extras) {
      void showMap(x);
      const box=q('#cl-places');
      q('#cl-geo-log').textContent=x.home.timeline.join('\n')||'暂无地点记录';
      const key=JSON.stringify([x.realPlaces,x.blurPublicCoords]);
      if(key===placeKey) return;
      placeKey=key; box.replaceChildren();
      x.realPlaces.forEach((p,i)=>{
        const {name}=p;
        const digits=x.blurPublicCoords?2:6;
        const el=card(box,(i+1)+' · '+name+' / '+(p.temporary?'临时':'常居'),
          p.lon.toFixed(digits)+', '+p.lat.toFixed(digits)+' · '+p.scenePrompt);
        for(const file of p.photos) {
          const img=document.createElement('img'); img.alt='实景预览'; el.append(img);
          void ctx.invoke<string>('homeAction',[{action:'preview',name,file}]).then(data=>{
            if(data) img.src='data:image/jpeg;base64,'+data;
          }).catch(()=>{img.alt='图片不可用';});
          button(el,'删除照片',async()=>{if(await askPage('删除这张实景？')) void act('removePhoto',{name,file});});
        }
        if(p.photos.length<3){
          const input=document.createElement('input'); input.type='file'; input.accept='image/jpeg,image/png,image/webp';
          input.onchange=()=>{ if(input.files?.[0]) void upload(name,input.files[0]); };
          el.append(input);
        }
        button(el,'编辑',()=>{
          const form=q<HTMLFormElement>('#cl-place');
          for(const k of ['name','lon','lat','scenePrompt'] as const)
            (form.elements.namedItem(k) as HTMLInputElement).value=String(p[k]);
          (form.elements.namedItem('temporary') as HTMLInputElement).checked=p.temporary;
          form.scrollIntoView({block:'nearest'});
        });
        button(el,'移除',async()=>{if(await askPage('同时删除该地点及全部参考图？')) void act('removePlace',{name});});
      });
    }
    function renderCast(p:Extras['presence']){
      q('#cl-now').textContent='👑 主人此刻 · '+(p.ownerLabel||'还没有状态');
      q('#cl-cast').hidden=!p.enabled;
      q('#cl-cast').textContent='投屏 · '+(p.label||'等待报备')+(p.hint?' · 伙伴正在陪伴':'');
    }
    function renderNest(x:Extras,s:StateSnapshot) {
      const h=x.home;
      renderCast(x.presence);
      const box=q('#cl-rooms'); box.replaceChildren();
      card(box,h.lights?'💡 '+h.lights+' 开了灯':'全屋熄灯', '在家 · '+(h.residents.join('、')||'大家都出去了'));
      card(box,'公共区 · 客厅沙发 / 厨房餐桌 / 阳台窗台','我在'+h.corner);
      const room=card(box,'私人卧室 · '+h.door,(h.task||'等待下一件小事')+' '+h.progress+'%');
      for(const [name,title] of Object.entries({open:'敞开',ajar:'虚掩',dnd:'勿扰',sleeping:'睡觉'}))
        button(room,title,()=>act('door',{name})).disabled=h.door===name;
      card(box,'心愿目标',s.dailyLife?.funds?.map(g=>g.label+' · '+(g.name||'待选')+' '+g.saved+'/'+g.price).join('　')||'还在挑选心愿');
      for(const goal of s.dailyLife?.wish_goals??[]) if(goal.status==='active')
        card(box,'客厅心愿 · '+goal.title,'钱包 ¥'+goal.progress+' / 原价 ¥'+goal.target_amount);
      const wardrobe=card(box,'衣柜',s.dailyLife?.wearing||(s.dailyLife?.wardrobe?.length?'请选择今日穿搭':'尚未购入衣物'));
      for(const name of s.dailyLife?.wardrobe??[])button(wardrobe,name,()=>act('wear',{name})).disabled=name===s.dailyLife?.wearing;
      const trait=card(box,'行事特质',s.dailyLife?.trait||'默认');
      for(const name of ['','谨慎','细心','耐心','稳重','机灵','随性','好奇','勇敢'])button(trait,name||'默认',()=>act('trait',{name})).disabled=name===s.dailyLife?.trait;
      const blocks=s.plan?.blocks.filter(b=>b.status!=='cancelled')??[];
      const idx=blocks.findLastIndex(b=>b.poi_id===s.city_map.home_poi_id);
      const from=blocks.slice(0,idx<0?0:idx).reverse().find(b=>b.poi_id!==s.city_map.home_poi_id);
      card(box,'今晚回家顺路',from?from.poi_name+' → '+s.home_poi.name+' · '+from.end_at.slice(11,16)+' 离开':'暂时没有回程安排');
      q('#cl-items').textContent=[...h.items,...x.owned].join('、')||'还没有添置小物';
      q('#cl-nest-log').textContent=h.history.join('\n')||'等待大家回家';
      q('#cl-shop-title').textContent='个人物品 · 可用 ¥'+s.wallet.balance;
      const shop=q('#cl-shop'); shop.replaceChildren();
      for(const g of x.goods){
        const owned=x.owned.includes(g.name);
        button(shop,g.name+(owned?' · 已拥有':' ¥'+g.price),()=>act('buy',{name:g.name})).disabled=owned||s.wallet.balance<g.price;
      }
    }
    let requestId=0;
    async function renderExtra() {
      const id=++requestId;
      if(activeTab!=='real') clearMap();
      if(!state || !['real','nest'].includes(activeTab)) return;
      try {
        const x=await ctx.invoke<Extras>('panelExtras');
        if(signal.aborted || id!==requestId || !state) return;
        if(activeTab==='real') renderPlaces(x); else renderNest(x,state);
      } catch(e) {setBanner(String(e),true);}
    }
    layer.addEventListener('change',()=>void renderExtra(),{signal});

    q<HTMLInputElement>('#cl-pc-power').addEventListener('change', (event) => {
      void sendComputerAction('power', (event.currentTarget as HTMLInputElement).checked);
    }, { signal });
    q<HTMLInputElement>('#cl-pc-auto').addEventListener('change', (event) => {
      void sendComputerAction('auto', (event.currentTarget as HTMLInputElement).checked);
    }, { signal });
    q<HTMLInputElement>('#cl-pc-share').addEventListener('change', (event) => {
      void sendComputerAction('share', (event.currentTarget as HTMLInputElement).checked);
    }, { signal });
    q<HTMLInputElement>('#cl-pc-mood').addEventListener('change', (event) => {
      void sendComputerAction('mood', (event.currentTarget as HTMLInputElement).checked);
    }, { signal });
    q<HTMLSelectElement>('#cl-pc-favorite').addEventListener('change', (event) => {
      void sendComputerAction('favorite', (event.currentTarget as HTMLSelectElement).value);
    }, { signal });
    q<HTMLButtonElement>('#cl-pc-play').addEventListener('click', () => {
      const favorite = q<HTMLSelectElement>('#cl-pc-favorite').value;
      void sendComputerAction('play', favorite);
    }, { signal });
    q<HTMLButtonElement>('#cl-pc-stop').addEventListener('click', () => void sendComputerAction('stop'), { signal });

    type PhoneView=ReturnType<CityLifeEngine['phoneStatus']>;
    let shown:PhoneView|undefined;
    let serial=0;
    let ratedOnly=false,favoritesOnly=false,journalPage=0,journalKey='';
    const journalBtn=(id:string)=>q<HTMLButtonElement>('#pj-'+id);
    const shell=q('#cl-tab-phone .ph-shell');
    const loadPhoneWall=mountWallpaper(ctx,'phone',shell,q('#phone-wall'));
    const loadPcWall=mountWallpaper(ctx,'pc',q('#pc-display'),q('#pc-wall'));
    let openCinema=false;
    const tv=mountTv(ctx,q('#cl-tab-tv'),next=>{state=next as StateSnapshot;renderAll();},()=>{
      tab('phone');
      openCinema=true;
      screen('video');
      q('#pv-lobby').hidden=false;
      q<HTMLSelectElement>('#pv-room').selectedIndex=0;
      q('#cinema').scrollIntoView({block:'nearest'});
    });
    const showMedia=mountMedia(q('#cm-media'),args=>ctx.invoke('cityMedia',[args]),()=>shown?.owner||'');
    const showCast=mountPresence(q('#presence-app'),a=>ctx.invoke('presence',[a]),a=>ctx.invoke('idleCouse',[a]));
    const showVoice=mountVoice(q('#voice-app'),a=>ctx.invoke('voiceHub',[a]),ctx.signal);
    const showGame=mountRealGame(q('#realgame-app'),a=>ctx.invoke('realGame',[a]),ctx.signal,a=>ctx.invoke('voiceHub',[a]));
    const showReader=mountOpenReader(q('#reader-app'),a=>ctx.invoke('openReader',[a]));
    const showCreator=mountCreator(q('#creator-app'),a=>ctx.invoke('creatorStudio',[a]),ctx.signal,a=>rpc('apiCenter',a));
    const showDraw=mountDraw(q('#draw-app'),a=>ctx.invoke('drawStudio',[a]),d=>{
      if(d==='phone')loadPhoneWall();
      if(d==='pc')loadPcWall();
    });
    const phText=q('#ph-text');
    phText.before(fold(phText));
    const refreshStickers=mountStickers(q('#sticker-app'),args=>ctx.invoke('stickers',[args]),()=>phoneCall());
    ctx.signal?.addEventListener('abort',()=>void showMedia('home'));
    const apps:Record<string,[string,string]>={
      realgame:['真实游戏','M3 4h18v14H3zM8 21h8M12 18v3M6 11h5M8.5 8.5v5M15 12h.1M18 10h.1'],
      home:['首页','M3 11 12 3l9 8v10H3ZM10 21v-7h4v7'],
      video:['视频','M3 6h18v15H3ZM8 2l4 4 4-4M9 11v4m6-4v4'],
      read:['阅读','M2 5q5-2 10 0 5-2 10 0v15q-5-2-10 0-5-2-10 0ZM12 5v15'],
      saved:['收藏','M12 2l3 6 7 1-5 5 1 8-6-4-6 4 1-8-5-5 7-1Z'],
      settings:['权限','M7 8a5 5 0 1 1 10 0 5 5 0 0 1-10 0M4 21a8 7 0 0 1 16 0'],
      alerts:['通知','M5 10a7 7 0 0 1 14 0v5l2 3H3l2-3ZM10 21h4'],
      songs:['音乐','M9 18V5l12-3v13M9 18a3 3 0 1 1-3-3h3M21 15a3 3 0 1 1-3-3h3'],
      shelf:['书房','M4 4h4v16H4zM10 4h4v16h-4zM16 5l4-1 3 15-4 1z'],
      presence:['投屏','M3 10V4h18v15h-7M3 14a6 6 0 0 1 6 6M3 10a10 10 0 0 1 10 10M3 18v2h2'],
      voice:['语音','M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3ZM6 11a6 6 0 0 0 12 0M12 17v4M8 21h8'],
      openReader:['开放阅读','M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20M12 2q9 10 0 20'],
      creator:['创作','M3 7h18v13H3zM3 7V4l17-2 1 5M8 4l3 3m3-4 3 4M10 11l5 3-5 3z'],
      draw:['画室','M9 14 19 3q4-2 2 2L11 16M9 14q-5-1-5 4l-2 3q10 1 9-5Z'],
      stickers:['表情包','M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20M7 14q5 7 10 0M8 9h1m6 0h1'],
      chat:['虚拟 QQ','M3 4h18v13H9l-5 4v-4H3ZM8 10h.1M12 10h.1M16 10h.1'],
      notes:['记事本','M5 3h14v18H5ZM9 8h6M9 12h6M9 16h3'],
      journal:['手记','M4 3h16v18H4ZM8 3v18m3-12h6'],
      tv:['客厅电视','M2 4h20v13H2ZM8 21h8'],
      pc:['电脑','M4 4h16v14H4ZM2 21h20'],
      career:['职场','M2 7h20v14H2ZM8 7V3h8v4M2 12h20M12 11v3'],
      economy:['钱包','M3 5h18v15H3ZM14 10h7v5h-7Z'],
      desktop:['桌面','M3 3h7v7H3ZM14 3h7v7h-7ZM3 14h7v7H3ZM14 14h7v7h-7Z'],
      tavern:['迷你酒馆','M4 4h16l-8 10ZM12 14v6M7 20h10M8 9h8M15 7l4-5'],
      trpg:['跑团桌','M12 2l9 5v10l-9 5-9-5V7ZM3 7l9 5 9-5M12 12v10M7 13v.1M16 16v.1M18 12v.1'],
      games:['游戏','M8 6h8q4 0 5 8t-5 3l-2-2h-4l-2 2q-6 5-5-3T8 6ZM6 11h4M8 9v4M16 10h.1M18 12h.1'],
      history:['战绩','M5 20V9M12 20V3M19 20V13'],
      port:['存档','M3 3h15l3 3v15H3ZM7 3v6h9V3M8 21v-7h8v7']
    };
    function makeMenu(sel:string,keys:string[],go:(k:string)=>void){
      for(const key of keys){
        const b=document.createElement('button');b.type='button';b.dataset.open=key;
        const ns = 'http://www.w3.org/2000/svg';
        const icon = document.createElementNS(ns,'svg'), path = document.createElementNS(ns,'path');
        for (const [attr,value] of Object.entries({ 'aria-hidden':'true', viewBox:'0 0 24 24', fill:'none',
          stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round' })) icon.setAttribute(attr,value);
        path.setAttribute('d',apps[key][1]);
        icon.append(path);
        b.append(icon);
        b.append(key==='settings'&&sel==='#ph-dock'?'我':key==='home'&&sel==='#pc-bar'?'手机':apps[key][0]);
        b.onclick=()=>go(key);q(sel).append(b);
      }
    }
    function tab(id:string){q<HTMLButtonElement>('.cl-tab[data-tab="'+id+'"]').click();}
    function screen(key:string){
      if(key==='pc'){tab('computer');return;}
      if(key==='tv'){tab('tv');return;}
      if(['career','economy'].includes(key)){tab(key);return;}
      q(key==='starpost'?'#ph-starpost':'#cl-tab-starpost').append(q('#cl-starpost-board'));
      shell.dataset.screen=key;void showMedia(key);
      if(key==='presence')void showCast();
      void showVoice(key==='voice');
      if(key==='openReader')void showReader();
      if(key==='stickers')void refreshStickers();
      q('#ph-name').textContent=shown?shown.name+'的手机':'虚拟手机';
      shell.querySelectorAll<HTMLElement>('[data-screen]').forEach(n=>n.hidden=!n.dataset.screen!.split(' ').includes(key));
      q('#ph-apps').hidden=key!=='home';
      q('#ph-window').hidden=key==='home';
      q('#ph-window').scrollTop=0;
      q('#ph-dock').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.open===key)));
    }
    function desktop(key:string){
      if(['career','economy'].includes(key)){tab(key);return;}
      if(key==='tv'||key==='home'){tab(key==='tv'?'tv':'phone');return;}
      q('#pc-display').scrollTop=0;
      q('#pc-display').dataset.app=key;
      void showGame(key==='realgame');
      if(key==='draw')void showDraw();
      if(key==='creator')void showCreator();
      refreshPlayApps();
      q('#pc-tiles').hidden=key!=='desktop';
      q('#pc-display').querySelectorAll<HTMLElement>('[data-panel]').forEach(n=>n.hidden=n.dataset.panel!==key);
      q<HTMLDetailsElement>('#pc-port').open=key==='port';
      q('#pc-bar').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.open===key)));
    }
    makeMenu('#ph-apps',['video','read','saved','alerts','chat','notes','journal','stickers','songs','shelf','presence','voice','openReader'],screen);
    makeMenu('#ph-more',['career','economy','tv','pc'],screen);
    makeMenu('#ph-dock',['home','video','read','settings'],screen);
    makeMenu('#pc-tiles',['career','economy','games','realgame','history','port','tv','tavern','trpg','draw','creator'],desktop);
    makeMenu('#pc-bar',['desktop','games','realgame','history','port','tavern','trpg','home'],desktop);
    screen('home');desktop('desktop');
    const memo=q<HTMLTextAreaElement>('#cl-note');
    let thread='';
    const search=q<HTMLInputElement>('#qq-search');
    q('#qq-settings').onclick=()=>{
      const drawer=q('#qq-drawer');
      drawer.hidden=!drawer.hidden;
      q('#qq-settings').setAttribute('aria-expanded',String(!drawer.hidden));
    };
    search.oninput=()=>updateMailbox(shown,false);
    const mailLimit=q<HTMLInputElement>('#cl-mail-limit'),saveLimit=q<HTMLButtonElement>('#cl-mail-save');
    let editingLimit=false;
    mailLimit.oninput=()=>editingLimit=true;
    saveLimit.onclick=async()=>{
      if(!mailLimit.reportValidity())return;
      editingLimit=false;
      await phoneCall('mail_limit',mailLimit.valueAsNumber);
    };
    let mailRenderedThread='',mailRenderedTail='';
    function updateMailbox(p:PhoneView|undefined,switched:boolean){
      const box=p?.pocket;
      if(switched){memo.value=search.value=thread='';mailRenderedThread='';mailRenderedTail='';}
      const prevStream=q('#cl-inbox').querySelector('.qq-stream') as HTMLElement|null;
      const prevScroll=prevStream&&thread?{
        top:prevStream.scrollTop,
        nearBottom:(prevStream.scrollHeight-prevStream.scrollTop-prevStream.clientHeight)<=56,
      }:null;
      for(const id of ['cl-inbox','cl-notes'])q('#'+id).replaceChildren();
      q('#cl-reminders').textContent=box?.unread?'虚拟 QQ · '+box.unread+' 条未读':'暂无未读私信或群聊';
      q('#cl-room-tip').textContent=p?.cinema?'放映室已建立，打开客厅电视查看。':'';
      q('#ph-apps [data-open=alerts]').classList.toggle('lit',!!(box?.unread||p?.cinema));
      q('#cl-mail-state').textContent=!box?.available?'请开启手机、共享城市、社交和自主生活。':box.enabled?'在线伙伴 '+box.peers.length+' 位':'虚拟 QQ 未开启';
      const enabled=q<HTMLInputElement>('#cl-mail-on'),circle=q<HTMLInputElement>('#cl-circle-on');
      if(switched)editingLimit=false;
      if(!editingLimit)mailLimit.value=String(p?.mailDailyLimit??6);
      mailLimit.disabled=saveLimit.disabled=!p?.enabled;
      enabled.checked=!!box?.enabled;circle.checked=!!box?.group;
      enabled.disabled=!box?.available&&!box?.enabled;circle.disabled=!box?.enabled;
      q<HTMLButtonElement>('#cl-note-save').disabled=!p?.enabled||!box||box.notes.length>=50;
      if(!box)return;
      function row(sel:string,title:string,body:string,action:string,run:()=>void){
        const card=document.createElement('article'),head=document.createElement('small'),msg=document.createElement('p');
        head.textContent=title;msg.textContent=body;card.append(head,msg);
        if(action){const b=document.createElement('button');b.type='button';b.textContent=action;b.onclick=run;card.append(b);}
        q(sel).append(card);
      }
      const chats=new Map<string,typeof box.messages>();
      for(const m of box.messages) {
        const key=m.sender===box.self||m.to==='group'?m.to:m.sender;
        if(!chats.has(key))chats.set(key,[]);
        chats.get(key)!.push(m);
      }
      for(const id of box.peers)if(!chats.has(id))chats.set(id,[]);
      const partner=(card:typeof box.plans[number])=>card.from===box.self?card.to:card.from;
      for(const card of box.plans)if(!chats.has(partner(card)))chats.set(partner(card),[]);
      const inbox=q('#cl-inbox');
      const title=(k:string)=>k==='group'?'同城小群':box.names[k]||'同城伙伴';
      if(!chats.has(thread)){thread='';mailRenderedThread='';mailRenderedTail='';}
      search.hidden=!!thread;
      const select=(key:string)=>{thread=key;updateMailbox(p,false);q('#ph-window').scrollTop=0;};
      if(thread) {
        const back=document.createElement('button');
        back.type='button';back.textContent='‹ 返回　'+title(thread);back.onclick=()=>select('');
        inbox.append(back);
        const cards=box.plans.filter(card=>partner(card)===thread);
        if(box.peers.includes(thread)&&!cards.some(card=>card.from===box.self&&card.status!=='fulfilled')){
          const actions=document.createElement('div');
          actions.append('15 分钟后一起去 ');
          for(const kind of ['约饭','约逛街','约玩']){
            const button=document.createElement('button');
            button.type='button';button.textContent=kind;
            button.onclick=()=>void phoneCall('pocket_invite',{to:thread,kind});
            actions.append(button);
          }
          inbox.append(actions);
        }
        const stream=document.createElement('div');
        stream.className='qq-stream';inbox.append(stream);
        const ordered=[...chats.get(thread)!].reverse();
        for(const m of ordered){
          const mine=m.sender===box.self;
          row('#cl-inbox .qq-stream',(mine?'我':title(m.sender))+' · '+new Date(m.at).toLocaleString(),
            m.text,!mine&&!m.read?'标为已读':'',()=>void phoneCall('pocket_read',m.id));
          if(m.attachment){
            const fig=document.createElement('figure'),img=document.createElement('img');
            fig.className='qq-sticker-bubble';img.className='qq-sticker-img';img.alt='[表情]';
            fig.append(img);stream.lastElementChild!.append(fig);
            void ctx.invoke<string>('stickers',[{action:'mail',token:m.attachment}]).then(url=>img.src=url).catch(()=>img.alt='[附件暂不可用]');
          }
          stream.lastElementChild!.classList.toggle('mine',mine);
        }
        for(const card of cards.reverse()){
          const status={pending:'等待回应',accepted:'已接受',fulfilled:'已赴约'}[card.status];
          row('#cl-inbox .qq-stream',card.kind+' · '+new Date(card.start).toLocaleString(),status,
            card.status==='pending'&&card.to===box.self?'接受邀约':'',()=>void phoneCall('pocket_accept',card.id));
          stream.lastElementChild!.classList.toggle('mine',card.from===box.self);
        }
        if(!stream.childElementCount)stream.textContent='还没有聊天记录';
        const tailKey=ordered.length+':'+(ordered[ordered.length-1]?.id??'')+':'+(cards.at(-1)?.id??'');
        const threadChanged=mailRenderedThread!==thread;
        const hasNew=tailKey!==mailRenderedTail;
        mailRenderedThread=thread;mailRenderedTail=tailKey;
        if(threadChanged||(hasNew&&(!prevScroll||prevScroll.nearBottom))){
          stream.scrollTop=stream.scrollHeight;
        }else if(prevScroll){
          stream.scrollTop=prevScroll.top;
        }
      } else {
        mailRenderedThread='';mailRenderedTail='';
        const keyword=search.value.trim().toLowerCase();
        for(const [key,messages] of chats) {
          const match=messages.find(m=>m.text.toLowerCase().includes(keyword));
          if(!match&&!title(key).toLowerCase().includes(keyword))continue;
          const preview=match??messages[0], count=messages.filter(m=>!m.read&&m.sender!==box.self).length;
          const b=document.createElement('button'),name=document.createElement('strong'),avatar=document.createElement('span'),
            body=document.createElement('small'),badge=document.createElement('b');
          b.className='qq-contact';b.type='button';b.onclick=()=>select(key);
          name.textContent=title(key);avatar.textContent=[...title(key)][0];
          const pending=box.plans.find(card=>card.from===key&&card.status==='pending');
          body.textContent=pending?pending.kind+' · 等待回应':preview?.text||'还没有聊天记录';
          badge.textContent=count?String(count):preview?new Date(preview.at).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):'';
          badge.classList.toggle('unread',!!count);
          b.append(avatar,name,body,badge);inbox.append(b);
        }
        if(!inbox.childElementCount)inbox.textContent=keyword?'没有匹配的会话':q('#cl-mail-state').textContent||'还没有聊天记录';
      }
      for(const n of box.notes)row('#cl-notes',new Date(n.at).toLocaleString(),n.text,'删除',async()=>{if(await askPage('删除这条笔记？'))void phoneCall('note_delete',n.id);});
    }
    q('#cl-open-mail').onclick=()=>screen('chat');
    for(const [id,action] of [['cl-mail-on','pocket_on'],['cl-circle-on','pocket_group']]){
      const b=q<HTMLInputElement>('#'+id);
      b.onchange=()=>{const next=b.checked;b.checked=!next;void phoneCall(action,next);};
    }
    q('#cl-note-save').onclick=async()=>{
      const text=memo.value.trim();if(!text)return;
      const count=shown?.pocket?.notes.length??0;
      q<HTMLButtonElement>('#cl-note-save').disabled=true;
      await phoneCall('note_add',text);
      if((shown?.pocket?.notes.length??0)>count&&memo.value.trim()===text)memo.value='';
      q<HTMLButtonElement>('#cl-note-save').disabled=!shown?.enabled||!shown.pocket||shown.pocket.notes.length>=50;
    };
    function showBook(p:PhoneView,reset=false){
      if(reset){ratedOnly=false;favoritesOnly=false;journalPage=0;}
      const locked=!!p.cinema||p.busy||p.trial?.status==='queued';
      q('#pj-tags').textContent=p.learning?(p.interests.filter(x=>x.value>0).slice(0,3).map(x=>x.label).join(' · ')||'等待更多观看'):'未开启';
      q('#pj-preview').textContent=[p.idea,p.verdict].filter(Boolean).join('　');
      const select=q<HTMLSelectElement>('#pj-feed');select.value=p.feed||'search';select.disabled=locked||!p.enabled;
      for(const key of ['learning','ideas','invite'] as const){
        const btn=journalBtn(key);
        btn.disabled=locked||!p.enabled||!p.journal||(key==='ideas'&&!p.learning)||(key==='invite'&&!p.shared&&!p.invite);
        btn.setAttribute('aria-pressed',String(!!p[key]));
        btn.textContent=({learning:'兴趣成长',ideas:'明日灵感',invite:'自主约看'})[key]+(p[key]?' · 开':' · 关');
      }
      const stars=p.entries.filter(x=>x.favorite),rated=p.entries.filter(x=>x.rating);
      const rows=(favoritesOnly?stars:ratedOnly?rated:p.entries.slice()).sort((a,b)=>Number(b.favorite)-Number(a.favorite));
      const pages=Math.max(1,Math.ceil(rows.length/8));
      journalPage=Math.min(pages-1,Math.max(0,journalPage));
      const visible=rows.slice(journalPage*8,journalPage*8+8);
      const signature=JSON.stringify([p.owner,p.online,p.channel.binding,visible,p.entries.length,stars.length,rated.length,p.journal,p.enabled,locked,favoritesOnly,ratedOnly,journalPage]);
      if(signature===journalKey)return;
      journalKey=signature;
      journalBtn('rated').textContent='已评分 · '+rated.length;
      journalBtn('rated').setAttribute('aria-pressed',String(ratedOnly));
      journalBtn('toggle').textContent=p.journal?'暂停记录':'开启记录';
      journalBtn('toggle').disabled=locked||!p.enabled&&!p.journal;
      journalBtn('clear').disabled=locked||!p.entries.length;
      journalBtn('all').textContent='历史 · '+p.entries.length;
      journalBtn('stars').textContent='♥ 收藏 · '+stars.length;
      journalBtn('all').setAttribute('aria-pressed',String(!favoritesOnly&&!ratedOnly));
      journalBtn('stars').setAttribute('aria-pressed',String(favoritesOnly));
      q('#pj-tip').textContent=(p.journal?'记录已开启':'记录已关闭')+' · 实播满 6 秒且正常结束才收录。最多 100 条，优先保留 50 条收藏。';
      q('#pj-nav').hidden=pages===1;
      q('#pj-page').textContent=(journalPage+1)+' / '+pages;
      journalBtn('prev').disabled=!journalPage;
      journalBtn('next').disabled=journalPage===pages-1;
      const list=q('#pj-list');list.replaceChildren();
      if(!rows.length)list.textContent=ratedOnly?'还没有个人评分。':favoritesOnly?'还没有收藏。':'开启后，下一次看过的片段会留在这里。';
      for(const item of visible){
        const {key}=item;
        const owner=p.owner;
        const current=()=>shown?.owner===owner&&shown.entries.some(x=>x.key===key);
        const card=document.createElement('article');list.append(card);
        const line=(tag:string,txt:string,parent:HTMLElement=card)=>{
          const el=document.createElement(tag);el.textContent=txt;parent.append(el);return el;
        };
        const bar=()=>{const row=line('div','');row.className='pj-row';return row;};
        const button=(row:HTMLElement,label:string,fn:()=>void)=>{
          const b=document.createElement('button');b.type='button';b.textContent=label;b.disabled=locked;
          b.onclick=()=>{if(current())fn()};row.append(b);return b;
        };
        const head=bar();
        line('strong',item.title||key.split('?')[0],head);
        const star=button(head,item.favorite?'♥ 已收藏':'♡ 收藏',()=>{
          if(!item.favorite&&stars.length>=50){setBanner('收藏已满，请先取消一个收藏。',true,4000);return;}
          void phoneCall('journal_star',{key});
        });
        star.setAttribute('aria-pressed',String(item.favorite));
        line('small',new Date(item.at).toLocaleString('zh-CN')+' · 第 '+key.split('?p=')[1]+' 集 · '+(item.group?'同看':'独看')+' '+item.seconds.toFixed(1)+' 秒 · 共 '+item.count+' 次');
        if(item.thought){
          line('p',item.thought);
          line('small','最近一次感想 · '+item.source+(item.score?' · 伙伴评分 '+item.score+'/10':''));
        }
        if(item.memo||item.rating)line('p','我的批注'+(item.rating?' · '+item.rating+'/10':'')+(item.memo?'　'+item.memo:''));
        const tools=bar();
        const edit=line('div','');edit.hidden=true;edit.className='pj-editor';
        button(tools,'评分与批注',()=>{edit.hidden=!edit.hidden;if(!edit.hidden)score.focus()});
        button(tools,'填入试播',()=>{
          q<HTMLInputElement>('#pv-auto').checked=false;
          for(const id of ['review','vision','voice'])q<HTMLInputElement>('#pv-'+id).checked=false;
          const field=q<HTMLInputElement>('#pv-input');field.value=key;videoOptions();field.focus();
          field.scrollIntoView({block:'center'});
        }).disabled=locked||!p.enabled;
        button(tools,'公开热评',async()=>{if(await askPage('只读取这条视频的公开热评？会向 B 站提交视频编号。'))void phoneCall('comments',key)}).disabled=locked||!p.online;
        if(!item.group&&p.channel.target)button(tools,'分享给绑定 QQ',async()=>{
          if(await askPage('确认用 '+p.channel.sender+' 私聊 '+p.channel.target+'，只发送 '+key+' 公开链接？'))void phoneCall('share_qq',{key,binding:p.channel.binding});
        }).disabled=locked||!p.online;
        button(tools,'分享草稿',()=>{
          const field=document.createElement('textarea');field.readOnly=true;
          field.value='想一起看看这段视频吗？ https://www.bilibili.com/video/'+key.replace('?','/?');
          field.setAttribute('aria-label','本地草稿，未发送');field.style.width='100%';field.style.boxSizing='border-box';
          card.querySelector('textarea[readonly]')?.remove();card.append(field);field.focus();field.select();
        });
        button(tools,'删除',async()=>{if(await askPage('删除这一条手记和收藏？试播详情和独立记忆保留。'))void phoneCall('journal_delete',{key})});
        const score=document.createElement('select');score.setAttribute('aria-label','我的评分');
        score.add(new Option('未评分',''));for(let i=1;i<=10;i++)score.add(new Option(i+' / 10',String(i)));
        score.value=item.rating?String(item.rating):'';edit.append(score);
        const memo=document.createElement('textarea');memo.maxLength=160;memo.placeholder='只留在这只伙伴的本机手记中';memo.setAttribute('aria-label','我的批注');memo.value=item.memo||'';edit.append(memo);
        button(edit,'保存',()=>{edit.hidden=true;void phoneCall('journal_edit',{key,rating:score.value?Number(score.value):null,memo:memo.value})});
      }
    }
    function movieOptions(key:'learning'|'ideas'|'invite'|'feed',value:boolean|string){
      if(!shown)return;
      const next={learning:!!shown.learning,ideas:!!shown.ideas,invite:!!shown.invite,feed:shown.feed??'search',[key]:value};
      if(!next.learning)next.ideas=false;
      void phoneCall('video_options',next);
    }
    q<HTMLSelectElement>('#pj-feed').onchange=async()=>{
      const el=q<HTMLSelectElement>('#pj-feed');
      if(el.value==='search'||await askPage('允许按兴趣选片时额外读取公开候选？相关推荐会向 B 站提交最近观看的 BV 号，未匹配时回到主题搜索。'))movieOptions('feed',el.value);
      else el.value=shown?.feed??'search';
    };
    for(const key of ['learning','ideas','invite'] as const)journalBtn(key).onclick=async()=>{
      if(!shown)return;
      const msg={learning:'使用本机手记偏好影响选题？不读取个人批注。',ideas:'允许把兴趣灵感放入未来居家空闲段？不触发消费。',invite:'授权每天至多一次在客厅自动发起或接受约看？本机同城可见候选片号、主题和参与名称，房主会联网扣一次额度，按已开权限调用模型。'}[key];
      if(shown[key]||await askPage(msg))movieOptions(key,!shown[key]);
    };
    journalBtn('toggle').onclick=async()=>{
      if(shown?.journal||await askPage('为当前伙伴开启本机观影记录？保存片号、观看信息和已核实来源的感想及评分，不保存原始字幕、图片或音轨。'))void phoneCall(shown?.journal?'journal_off':'journal_on');
    };
    journalBtn('clear').onclick=async()=>{if(await askPage('清空当前伙伴的手记、收藏和评分？试播详情与独立记忆保留，今日额度不变。'))void phoneCall('journal_clear')};
    for(const id of ['all','stars','rated','prev','next'])journalBtn(id).onclick=()=>{
      if(!shown)return;
      if(id==='all'||id==='stars'||id==='rated'){ratedOnly=id==='rated';favoritesOnly=id==='stars';journalPage=0;}else journalPage+=id==='prev'?-1:1;
      showBook(shown);
    };
    function videoOptions(){
      const auto=q<HTMLInputElement>('#pv-auto').checked;
      q('#pv-preference').hidden=!auto;
      q('#pv-input').hidden=auto;
      q('#pv-start').textContent=auto?'授权搜索并试播一次':'授权试播一次';
      const vision=q<HTMLInputElement>('#pv-vision');
      q('#pv-frame').hidden=!q<HTMLInputElement>('#pv-review').checked;
      const voice=q<HTMLInputElement>('#pv-voice');
      q('#pv-voice-wrap').hidden=shown?.profile==='eco'||!shown?.asrOrigin;
      voice.disabled=q('#pv-voice-wrap').hidden||q('#pv-frame').hidden;
      if(voice.disabled)voice.checked=false;
      vision.disabled=!shown?.visionOrigin||q('#pv-frame').hidden;
      if(vision.disabled)vision.checked=false;
      q('#pv-dest').textContent=shown?.visionOrigin?' · '+shown.visionOrigin:' · 未配置视觉服务';
      q('#pv-policy').textContent=!shown?.canReview?'宿主认知模型未连接，观后感不可用。':
        q<HTMLInputElement>('#pv-review').checked?'实播字幕充足时，最多发送 360 字及时间点给宿主认知模型，可能产生费用。撤销不能收回已发送的请求。':'下次试播默认不发送音频和画面。';
    }
    q('#pv-auto').onchange=videoOptions;
    q('#pv-review').onchange=videoOptions;
    const secs=q<HTMLInputElement>('#pv-seconds'),times=q<HTMLInputElement>('#pv-daily');
    for(const key of ['guest','login','personal'])q('#edge-'+key).onclick=()=>void phoneCall('edge_'+key);
    q('#edge-refresh').onclick=()=>void phoneCall();
    q('#pv-set').onclick=async()=>{
      if(secs.reportValidity()&&times.reportValidity()&&await askPage('保存当前伙伴的观看上限？已用次数保留，已有的自主播放授权将按新上限执行。'))
        void phoneCall('video_limits',{seconds:secs.valueAsNumber,daily:times.valueAsNumber});
    };
    q('#pv-reset').onclick=async()=>{if(await askPage('恢复当前档位？视频与网页重新共用额度，单次最多 90 秒。'))void phoneCall('video_limits','preset');};
    function drawPhone(p:PhoneView){
      const field=q<HTMLInputElement>('#pv-input');
      const switched=shown?.owner!==p.owner;
      updateMailbox(p,switched);
      if(switched)field.value='';
      if(switched||shown?.profile!==p.profile||p.trial?.at!==shown?.trial?.at){
        q<HTMLInputElement>('#pv-voice').checked=false;
        q<HTMLInputElement>('#pv-hint').value='';
        q<HTMLInputElement>('#pv-auto').checked=false;
        q<HTMLInputElement>('#pv-review').checked=false;
        q<HTMLInputElement>('#pv-vision').checked=false;
        q<HTMLDetailsElement>('#pv-result').open=false;
      }
      const room=p.cinema;
      const control=(id:string)=>q<HTMLButtonElement>('#pv-'+id);
      if(switched){
        q<HTMLInputElement>('#pv-film').value=q<HTMLInputElement>('#pv-code').value='';
        q('#pv-lobby').hidden=true;
      }
      if(room||openCinema)q('#pv-lobby').hidden=false;
      openCinema=false;
      q('#pv-setup').hidden=!!room;
      const mode=p.playback;
      const tip=mode.lock||mode.message||(!mode.ready?'请先打开独立 Edge 登录，再切换个人模式。':'播放前会核实登录状态。');
      q('#edge-state').textContent=(mode.personal?'当前为个人模式。':'当前为游客模式。')+tip;
      for(const key of ['guest','login','personal']){
        const btn=q<HTMLButtonElement>('#edge-'+key);
        const selected=key===(mode.personal?'personal':'guest');
        btn.disabled=!!mode.lock||selected||(key==='personal'&&!mode.ready);
        btn.title=mode.lock||(selected?'当前播放身份':btn.disabled?'请先打开独立 Edge 登录':'');
        if(key!=='login')btn.setAttribute('aria-pressed',String(selected));
      }
      const locked=!p.enabled||mode.busy||!!room||p.busy||p.trial?.status==='queued'||p.trial?.status==='running';
      const limits=q<HTMLFieldSetElement>('#pv-limits');
      limits.disabled=locked;
      secs.disabled=times.disabled=locked;
      const budgetKey=JSON.stringify([p.owner,p.budget]);
      if(budgetKey!==limits.dataset.key){
        secs.value=String(p.budget.seconds);times.value=String(p.budget.daily);limits.dataset.key=budgetKey;
      }
      q<HTMLButtonElement>('#pv-reset').disabled=!p.budget.custom;
      q('#pv-limit-state').textContent=(p.budget.custom?'自定义':'共用预设')+' · 每次 '+p.budget.seconds+' 秒 · 每天 '+p.budget.daily+' 次';
      for(const key of ['eco','standard','immersive']){
        control(key).disabled=locked;
        control(key).setAttribute('aria-pressed',String(p.profile===key));
      }
      q('#pv-budget').textContent=p.budget.name+' · 今日剩余 '+p.remaining+' / '+p.budget.daily+' 次 · 每条 ≤ '+p.budget.seconds+' 秒 · 最多 '+p.budget.frames+' 帧 · '+(p.budget.rounds?p.budget.rounds+' 轮讨论':'无讨论');
      q('#pv-permissions').hidden=p.profile==='eco';
      for(const key of ['ai','images','audio','talk'] as const){
        const el=q<HTMLInputElement>('#pv-'+key);el.checked=!!p[key];
        el.disabled=locked||!p.canReview||key!=='ai'&&!p.ai||key==='images'&&!p.visionOrigin||key==='audio'&&!p.asrOrigin;
      }
      q('#pv-services').textContent=(p.canReview?'自主与同城放映，按需授权，可能计费。':'宿主认知未就绪。')+
        (p.profile==='standard'?'字幕不足时补读。':'授权后即使有字幕也补读。')+' 视觉 '+(p.visionOrigin||'未配置')+' · 转写 '+(p.asrOrigin||'未配置');
      q('#pv-chat').textContent=room?(p.talk?room.lines:''):p.discussion||'';
      control('watch').disabled=!p.enabled||!!room;
      control('pair').disabled=!p.watch||!!room;
      control('social').disabled=!p.enabled||!p.shared||!!room;
      control('watch').textContent='自主选片 · '+(p.watch?'开':'关');
      control('pair').textContent='连看 · '+(p.pair?'开':'关');
      for(const [id,on] of [['watch',p.watch],['pair',p.pair],['social',!!room]] as const)
        control(id).setAttribute('aria-pressed',String(!!on));
      q('#pv-auto-status').textContent=(p.watch?(p.pair?'空闲时最多连看两条':'每段空闲最多一条')+(p.ai?' · AI 已授权':' · 不调用模型'):'自主视频关闭')+
        (p.recent.length?' · 最近 '+p.recent.join('、'):'');
      q('#pv-people').textContent=room?room.device+' · '+room.key+' · '+(room.playing?room.seconds.toFixed(1)+' 秒':'放映码 '+room.code)+' · '+room.names.join('、'):'';
      q('#pv-last').textContent=p.screenNote||'';
      control('go').hidden=!room?.host||!!room.playing;
      control('go').disabled=!room||room.names.length<2;
      control('leave').hidden=!room;
      const v=p.trial,active=v?.status==='running'||v?.status==='queued';
      const seconds=v?.seconds??0;
      q('#pv-key').textContent=v?.key==='auto'?p.searchTerm:v?v.key.split('?')[0]:'尚未选片';
      q('#pv-clock').textContent=Math.floor(seconds)+'s';
      q('#pv-clock').style.setProperty('--elapsed',Math.min(100,seconds/(room?.secondsLimit??p.budget.seconds)*100)+'%');
      q('#pv-state').textContent=v?.message||'未授权';
      q('#pv-info').textContent=v?(v.title?v.title+' · ':'')+(v.key==='auto'?'':('第 '+v.key.split('?p=')[1]+' 集 · '))+'已核实 '+seconds.toFixed(1)+' 秒'+
        (v.status==='queued'?' · 有效至 '+new Date(v.at+86400000).toLocaleString('zh-CN'):''):'';
      q('#pv-stop').hidden=!active;
      field.disabled=!p.enabled||mode.busy||active||p.busy||!!room;
      q<HTMLButtonElement>('#pv-start').disabled=field.disabled||p.remaining===0;
      q('#ph-video').classList.toggle('pv-off',!p.enabled);
      if(active)field.value='';
      q<HTMLInputElement>('#pv-auto').disabled=field.disabled;
      q<HTMLInputElement>('#pv-review').disabled=field.disabled||!p.canReview;
      if(!p.canReview)q<HTMLInputElement>('#pv-review').checked=false;
      q('#pv-note').textContent=v?.note||'';
      q('#pv-result summary').textContent=v?.visual||v?.spoken?'观后感 · '+(v.visual?v.frameCount+' 帧概括 ':'')+(v.spoken?'语音转写 ':'')+'（可能有误）':'观后感 · 核对字幕';
      const link=q<HTMLButtonElement>('#pv-link');
      link.disabled=!p.canLink||!!v?.linked||!p.enabled||v?.status!=='done';
      link.textContent=v?.linked?(v.note?'联动待核对':'已提交情绪插件'):p.canLink?'记入情绪与记忆 · '+(v?.mood||'平常'):'未连接情绪插件';
      q('#pv-result').hidden=!v?.thought;
      q('#pv-thought').textContent=v?.thought||'';
      q('#pv-proof').replaceChildren(...(v?.evidence??[]).map(item=>{
        const row=document.createElement('blockquote');
        row.textContent=item.at.toFixed(1)+' 秒 · '+item.text;
        return row;
      }));
      if(switched&&shell.dataset.screen==='stickers')void refreshStickers();
      showBook(p,switched);
      shown=p;
      if(switched&&shell.dataset.screen==='presence')void showCast();
      if(switched&&shell.dataset.screen==='openReader')void showReader();
      if(switched)void showMedia(shell.dataset.screen||"home");
      videoOptions();
      const btn=(k:string)=>q<HTMLButtonElement>('#ph-'+k);
      const model=q<HTMLSelectElement>('#ph-model');model.value=p.decisionModel;
      model.options[1].disabled=!p.customReady;model.disabled=p.busy;
      q('#ph-cost').textContent='活动 '+p.spent+'/'+p.budget.daily+' · 网页 '+p.webSpent+'/2 · 手动查询 '+p.lookups+'/6。时间标记、观后感、讨论另计，可能产生费用。';
      q('#ph-brief').textContent=p.continuity||'关闭时不附加交接摘要';
      q('#ph-channel').textContent='角色标识 '+p.owner+' · '+(p.channel.session?'独立登录已配置':'未配置独立登录')+' · '+(p.channel.target?'私聊目标 '+p.channel.target:'未绑定私聊');
      q('#ph-report').textContent=p.channelReport.join('\n');
      if(p.channelReport.length){q('#ph-report').closest('details')?.setAttribute('open','');q('#ph-report').scrollIntoView({block:'nearest'});}
      for(const k of ['login','follow'])btn(k).disabled=!p.channel.session||!p.online||p.busy;
      q('#ph-decisions').textContent=p.decisionSource+' · 今日选择 '+p.decisions+'/2'+(p.choice?' · 意向 '+p.choice:'');
      q('#ph-name').textContent=p.name+'的手机';
      for(const [id,on,locked] of [['power',p.enabled,false],['online',p.online,!p.enabled],['auto',p.auto,!p.online],['handoff',p.handoff,!p.enabled],['leisure',p.leisure,!p.online||!p.leisure&&!p.decisionReady]] as const){
        const input=q<HTMLInputElement>('#ph-'+id);
        input.checked=on;input.disabled=locked;
      }
      function choice(k:string,label:string){
        const b=document.createElement('button');
        b.type='button';b.textContent=label;
        b.setAttribute('aria-pressed',String(k===p.source));
        b.disabled=p.busy;
        b.onclick=()=>void phoneCall('source',k);
        return b;
      }
      q('#ph-sources').replaceChildren(choice('rotate','轮流阅读'),...p.sources.map(s=>choice(s.key,s.title)));
      q('#ph-saved').replaceChildren(...p.saved.map(item=>{
        const card=document.createElement('div'),remove=document.createElement('button');
        remove.type='button';remove.textContent='移除';
        remove.setAttribute('aria-label','移除'+item.title);
        remove.onclick=()=>void phoneCall('remove',item.key);
        card.append(choice(item.key,item.title),remove);
        return card;
      }));
      if(!p.saved.length)q('#ph-saved').textContent='读完喜欢的页面，点「收藏本页」留在这里。';
      btn('read').disabled=!!p.reason;
      btn('clear').disabled=false;
      q('#ph-status').textContent=(p.failed?'上次未取得正文。':'')+(p.reason||'当前可以阅读');
      q('#ph-ring').style.setProperty('--quota',p.remaining*100/p.budget.daily+'%');
      q('#ph-quota').textContent=(p.budget.custom?'视频剩余 ':'今日剩余 ')+p.remaining+' / '+p.budget.daily+' 次';
      const a=p.article;
      q('#ph-article').hidden=!a;
      q('#ph-title').textContent=a?(p.failed?'上次成功阅读 · ':'')+a.title+' · '+new URL(a.url).hostname+' · '+new Date(a.at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
      q('#ph-text').textContent=a?.text||'';
      btn('save').disabled=!a||p.saved.some(s=>s.key===a.key);
      btn('save').textContent=a&&btn('save').disabled?'已收藏':'收藏本页';
    }
    async function phoneCall(action='',value?:unknown){
      if(action&&!shown)return;
      const id=++serial;
      const input={owner:shown?.owner,version:shown?.version,value,
        device:action==='cinema_open'?q<HTMLSelectElement>('#pv-room').value:undefined,
        audio:action.endsWith('_note')&&q<HTMLInputElement>('#pv-voice').checked?shown?.asrOrigin:undefined,
        vision:action.endsWith('_note')&&q<HTMLInputElement>('#pv-vision').checked?shown?.visionOrigin:undefined};
      if(action==='read'){
        q<HTMLButtonElement>('#ph-read').disabled=true;
        q('#ph-status').textContent='正在读取公开网页…';
        setTimeout(()=>{if(serial===id&&activeTab==='phone')void phoneCall();},500);
      }
      try{
        const p=await ctx.invoke<PhoneView>(action?'phoneAction':'phoneStatus',action?[{action,value:input}]:[]);
        if(signal.aborted)return;
        if(id===serial)drawPhone(p);
        else if(action==='read'&&activeTab==='phone')void phoneCall();
      }catch(error){
        if(id!==serial||signal.aborted)return;
        if(action)void phoneCall();
        if(!action){
          q<HTMLFieldSetElement>('#pv-limits').disabled=true;
          updateMailbox(undefined,true);
          shown=undefined;journalKey='';q('#pj-list').replaceChildren();q('#pj-tip').textContent='未读取手记';
          q('#pv-result').hidden=true;
          q('#pv-proof').replaceChildren();
          q('#pv-thought').textContent='';
          q('#pv-note').textContent='';
          q<HTMLInputElement>('#pv-hint').value='';
          q<HTMLInputElement>('#pv-input').value='';
          q('#pv-info').textContent='';
          q('#pv-key').textContent='尚未选片';
          q('#pv-clock').textContent='0s';
          q('#pv-state').textContent='状态未知';
          q('#pv-stop').hidden=true;
          q<HTMLButtonElement>('#pv-start').disabled=true;
          q('#ph-text').textContent='';
          q('#ph-title').textContent='';
          q('#ph-saved').replaceChildren();
          q('#ph-sources').replaceChildren();
          for(const k of ['report','channel','brief','cost','decisions'])q('#ph-'+k).textContent='';
          q('#ph-name').textContent='虚拟手机';
          q('#ph-quota').textContent='状态未知';
          q('#ph-status').textContent='未能读取设备，请刷新';
          q('#ph-article').hidden=true;
          shell.querySelectorAll<HTMLInputElement>('input:not([type=file],[type=search])').forEach(el=>{el.checked=false;el.disabled=true;});
          q<HTMLButtonElement>('#ph-read').disabled=true;
        }
        setBanner(action.startsWith('cinema_')?'放映未完成，请核对放映码、座位、房主额度及居家空闲时段。':'手机操作未完成，请刷新设备状态。',true,4500);
      }
    }
    for(const [id,on,off] of [['power','on','off'],['online','online','offline'],['auto','auto','manual'],['handoff','handoff_on','handoff_off'],['leisure','leisure_on','leisure_off']]){
      const input=q<HTMLInputElement>('#ph-'+id);
      input.addEventListener('change',async()=>{
        const yes=input.checked;
        input.checked=!yes;
        if(yes&&id==='online'&&!await askPage('允许此手机访问五个预设页面，以及你在开放阅读中提交的公开 HTTPS 网址和订阅？站点可见网络出口。自主阅读需另行开启。'))return;
        if(yes&&id==='handoff'&&!await askPage('将当前角色的特质、衣物、心愿和兴趣作为环境背景提供给宿主模型？不复制任何会话原文。'))return;
        if(yes&&id==='leisure'&&!await askPage('允许使用 '+shown?.decisionSource+' 在生成剧本时分析在家活动与时间，并按行事特质、兴趣、心情、活动统计选择已授权的娱乐？选择每天最多两次，剧本标记另计，可能产生费用。'))return;
        if(yes&&id==='auto'&&!await askPage('允许白天在家空闲时自主访问所选网页？与手动阅读共用每天两次额度。'))return;
        void phoneCall(yes?on:off);
      },{signal});
    }
    q('#pv-start').onclick=async()=>{
      const raw=q<HTMLInputElement>('#pv-input').value.trim();
      const match=/^(?:https:\/\/www\.bilibili\.com\/video\/)?(BV[0-9A-Za-z]{10})\/?(?:\?([^#\s]*))?(?:#[^\s]*)?$/.exec(raw);
      const parts=new URLSearchParams(match?.[2]||'').getAll('p');
      const auto=q<HTMLInputElement>('#pv-auto').checked;
      const note=q<HTMLInputElement>('#pv-review').checked;
      if(!auto&&(!match||parts.length>1||parts.length&&!/^[1-9][0-9]{0,3}$/.test(parts[0]))){
        setBanner('请检查 BV 号或标准视频链接及分集编号。',true,4500);return;
      }
      const subject=auto?'按兴趣搜索并选择一条公开视频':match![1]+' 第 '+(parts[0]||'1')+' 集';
      const extra=(note&&q<HTMLInputElement>('#pv-vision').checked?'最多发送 '+shown?.budget.frames+' 帧至 '+shown?.visionOrigin+'。':'')+
        (note&&q<HTMLInputElement>('#pv-voice').checked?'最多发送 7 秒视频音轨至 '+shown?.asrOrigin+'。':'');
      const policy=note?'允许把最多 360 字实播字幕和时间点发送给宿主模型生成观后感，可能产生费用。':'不调用模型。';
      if(await askPage('仅授权 '+subject+' 一次。'+policy+extra+'空闲时可能立即开始。尝试后扣一次额度，失败或撤销不退还。')){
        q<HTMLButtonElement>('#pv-start').disabled=true;
        void phoneCall(auto?(note?'video_interest_note':'video_interest'):(note?'video_note':'video_once'),
          auto?q<HTMLInputElement>('#pv-hint').value:raw);
      }
    };
    for(const [key,minutes] of [['eco',3],['standard',15],['immersive',60]] as const){
      q('#pv-'+key).onclick=async()=>{
        if(!shown||shown.profile===key)return;
        if(await askPage('切换至每天最多 '+minutes+' 分钟？已用额度保留，自主选片、连看、自主约看和持续模型授权关闭，需重新开启。'))void phoneCall('video_profile',{profile:key});
      };
    }
    for(const key of ['ai','images','audio','talk'] as const){
      const el=q<HTMLInputElement>('#pv-'+key);
      el.onchange=async()=>{
        const p=shown;if(!p)return;
        const on=el.checked;el.checked=!on;
        const info={ai:'持续允许自主选题和实播文字观后感，每条最多两次宿主模型请求。',images:'每条最多发送 '+p.budget.frames+' 帧到 '+p.visionOrigin+'，画面概括交给宿主。',audio:'每条最多发送 7 秒视频音轨到 '+p.asrOrigin+'，转写交给宿主。',talk:'与本机同城伙伴共享本场讨论文字，交给各自的宿主模型，最多 '+p.budget.rounds+' 轮。'};
        if(on&&!await askPage(info[key]+'适用于自主视频或同城放映，授权持续至关闭，可能产生费用。'))return;
        const opts={profile:p.profile,ai:p.ai,images:p.images,audio:p.audio,talk:p.talk,
          [key]:key==='images'?(on?p.visionOrigin:undefined):key==='audio'?(on?p.asrOrigin:undefined):on};
        if(!opts.ai){opts.images=opts.audio=undefined;opts.talk=false;}
        void phoneCall('video_profile',opts);
      };
    }
    q('#pv-watch').onclick=async()=>{
      if(shown?.watch||await askPage('持续授权空闲时按兴趣搜索并静音播放 B 站公开视频，每条最多 '+shown?.budget.seconds+' 秒。'+(shown?.budget.custom?'视频每天 ':'每天与网页共享 ')+shown?.budget.daily+' 次，失败计次。'+(shown?.ai?'按已授权项目调用模型。':'不调用模型。')+'新试播会替换试播详情，已收录的手记保留。'))void phoneCall(shown?.watch?'watch_off':'watch_on');
    };
    q('#pv-pair').onclick=async()=>{
      if(shown?.pair||await askPage('允许同一空闲段连续播放两条？第二条也消耗一次额度。'))void phoneCall(shown?.pair?'pair_off':'pair_on');
    };
    q('#pv-social').onclick=()=>{q('#pv-lobby').hidden=!q('#pv-lobby').hidden;};
    q('#pv-open').onclick=async()=>{if(await askPage('向同城入座伙伴共享本次 BV 号、名称和放映进度？'))void phoneCall('cinema_open',q<HTMLInputElement>('#pv-film').value.trim());};
    q('#pv-join').onclick=async()=>{if(await askPage('以当前角色加入这次放映并共享名称？仅房主联网播放。若本机开启讨论，将使用宿主模型参与。'))void phoneCall('cinema_join',q<HTMLInputElement>('#pv-code').value.trim().toLowerCase());};
    q('#pv-go').onclick=async()=>{if(await askPage('立即用房主一次额度静音播放 '+shown?.cinema?.key+'，最多 '+(shown?.cinema?.secondsLimit??shown?.budget.seconds)+' 秒。'+(shown?.ai?'按已授权项目调用模型。':'不调用模型。')+'确认开始？'))void phoneCall('cinema_start',shown?.cinema?.code);};
    q('#pv-leave').onclick=()=>void phoneCall('cinema_leave',shown?.cinema?.code);
    q('#pv-link').onclick=async()=>{
      if(await askPage('将本次感想提交给同一实例的情绪插件？情绪变化最多低档，平常不调轴。清除手机记录不会删除独立记忆。'))void phoneCall('video_remember',shown?.trial?.at);
    };
    q('#pv-forget').onclick=async()=>{if(!(shown?.trial?.linked||shown?.trial?.reviewId)||await askPage('清除手机和手记中对应的本次感想与伙伴评分，保留情绪插件的记忆？'))void phoneCall('video_forget',shown?.trial?.at);};
    q('#pv-stop').onclick=()=>void phoneCall('video_cancel',shown?.trial?.at);
    ctx.interval(()=>{if(activeTab==='phone'&&!document.hidden&&(shown?.trial?.status==='running'||shown?.cinema))void phoneCall();},2000);
    q<HTMLSelectElement>('#ph-model').onchange=async()=>{
      const input=q<HTMLSelectElement>('#ph-model'),v=input.value;input.value=shown?.decisionModel||'host';
      if(await askPage('切换后将关闭 AI 自主娱乐，请核对服务后重新授权。'))void phoneCall('model',v);
    };
    for(const k of ['login','follow'])q('#ph-'+k).onclick=async()=>{if(await askPage('仅本次用绑定的独立会话查询 B 站？'))void phoneCall(k)};
    q('#ph-refresh').onclick=()=>void phoneCall();
    q('#ph-read').onclick=()=>void phoneCall('read');
    q('#ph-save').onclick=()=>void phoneCall('save',shown?.article?.key);
    q('#ph-clear').onclick=async()=>{if(await askPage('清空当前伙伴的网页阅读、观影手记、收藏和试播记录，关闭记录及视频自动授权？今日次数不会重置。书房和同听记录请到书房单独清除。'))void phoneCall('clear');};
    ctx.interval(()=>{if(activeTab==='phone'&&!document.hidden)void phoneCall();},15000);
    ctx.interval(()=>{
      if(activeTab==='nest'&&!document.hidden){
        void ctx.invoke<Extras['presence']>('presence',[{action:'state'}]).then(p=>{
          if(activeTab==='nest'&&!signal.aborted)renderCast(p);
        }).catch(()=>{});
      }
    },3000);

    const nestHost=q('.home-dollhouse-host');
    const back=document.createElement('button');
    back.type='button';
    back.className='home-return-pill';
    back.textContent='🏠 回到小窝';
    back.hidden=true;
    root.append(back);
    let threeD=true, snapshot:unknown;
    function jumpFromNest(target:string,jumpCtx:any) {
      const phone:Record<string,string>={music:'songs',reader:'openReader',starpost:'starpost',voice:'voice',owner_pc:'presence'};
      const pc:Record<string,string>={gallery:'draw',comic:'creator',real_game:'realgame',tavern:'tavern'};
      const tabs:Record<string,string>={map:'map',tv:'tv',entryway_gifts:'economy',owner_schedule:'owner',status:'status',character:'settings'};
      snapshot=jumpCtx.homeSnapshot;
      if (phone[target]) { tab('phone'); screen(phone[target]); }
      else if (pc[target]) { tab('computer'); desktop(pc[target]); }
      else tab(tabs[target] || 'map');
      back.hidden=false;
    }
    const nest=createCoopanionHome3D({
      ctx,hostEl:nestHost,onJump:jumpFromNest,
      weather:()=>state?.weather.condition || '晴',
      art:cid=>{
        const settings=state?.sharedPeers.find(peer=>peer.instanceId===cid) ?? state?.settings;
        if (!settings) return;
        const folders:Record<string,string>={cat:'hajimi',whale:'dafeiyu',star:'gpt',mang:'mang'};
        return {sprite:petArt(settings).sprite,folder:folders[settings.petAvatar]};
      },
      onError:message=>setBanner(message,true,5000),
      onFallback2d:reason=>{
        setNestView(false);
        setBanner('已切换到 2D 卡片视图 · '+reason,true,6000);
      }
    });
    function setNestView(value:boolean) {
      threeD=value;
      q('#cl-home-3d').setAttribute('aria-pressed',String(value));
      q('#cl-home-2d').setAttribute('aria-pressed',String(!value));
      nestHost.hidden=!value;
      q('.home-cards').hidden=value;
      nest.setVisible(activeTab==='nest' && value);
      if (!value) void renderExtra();
    }
    q('#cl-home-3d').onclick=()=>setNestView(true);
    q('#cl-home-2d').onclick=()=>setNestView(false);
    back.onclick=()=>{
      setNestView(true);
      tab('nest');
      nest.restoreSnapshot(snapshot);
      back.hidden=true;
    };
    ctx.interval(()=>{if (threeD && activeTab==='nest' && !document.hidden) void nest.update();},15000);
    signal.addEventListener('abort',()=>{nest.destroy();back.remove();},{once:true});

    // Keep device routing and the top-level groups on the same tab state.
    const groups:Record<string,string[]>={
      城市:['map','real','nest'], 今日:['status','starpost'], 数字世界:['phone','tv','computer','digital5'],
      生活:['economy','career','transports'], 设置:['settings','owner'],
    };
    for(const [name,ids] of Object.entries(groups)) {
      const b=document.createElement('button');
      b.type='button'; b.textContent=name; b.dataset.group=name;
      b.onclick=()=>tab(ids[0]);
      q('.cl-primary').append(b);
    }
    function syncNav() {
      for(const b of q('.cl-primary').querySelectorAll('button')) {
        const ids=groups[b.dataset.group!], active=ids.includes(activeTab);
        b.setAttribute('aria-pressed',String(active));
        for(const id of ids) {
          const child=q<HTMLButtonElement>('.cl-tab[data-tab="'+id+'"]');
          child.hidden=!active;
          child.setAttribute('aria-selected',String(id===activeTab));
          q('#cl-tab-'+id).hidden=id!==activeTab;
        }
      }
    }
    syncNav();
    // Tab switching
    root.querySelectorAll<HTMLButtonElement>('.cl-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.tab || 'map';
        syncNav();
        nest.setVisible(activeTab==='nest' && threeD);
        if(activeTab==='nest') back.hidden=true;
        if(activeTab!=='phone') {
          q('#cl-tab-starpost').append(q('#cl-starpost-board'));
          void showMedia('home');
        }
        if(activeTab==='settings')void showCenter();
        if(activeTab==='tv')tv.open(); else tv.close();
        if(activeTab==='phone'){screen('home');loadPhoneWall();}
        if(activeTab==='computer'){desktop('desktop');loadPcWall();}
        else void showGame(false);
        if(activeTab==='digital5')refreshPlayApps();
        root.querySelectorAll<HTMLButtonElement>('.cl-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        void renderExtra();
        if (activeTab === 'phone') void phoneCall();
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
      const showTransit = camera.zoom >= 1.2;
      const visiblePois = (state?.city_map.pois ?? []).filter(
        (poi) => showTransit || (poi.category !== 'bus_stop' && poi.category !== 'metro'),
      );
      const hit = [...visiblePois].reverse().find((poi) => {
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
          q('#cl-week-card').replaceChildren(...templateNodes(res?.summary?.card_html || ''));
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
    q('#cl-reject-send').addEventListener('click', async () => {
      const field=q<HTMLInputElement>('#cl-reject-input');
      const submit=q<HTMLButtonElement>('#cl-reject-send');
      if(submit.disabled)return;
      submit.disabled=field.disabled=true;
      try{
        if(await callAction('rejectPlan', [{feedback:field.value}], '已重排明日剧本')){
          field.value='';
          q('#cl-reject-box').hidden=true;
          q('#cl-action-msg').textContent=statusMsg='';
        }
      }finally{submit.disabled=field.disabled=false;}
    }, { signal });

    q('#cl-auto-import').addEventListener('click', () => {
      void callAction('autoImport', [{
        address: q<HTMLInputElement>('#cl-import-addr').value,
        radius_km: Number(q<HTMLInputElement>('#cl-import-radius').value),
        amap_web_key: q<HTMLInputElement>('#cl-amap-key').value,
      }], '地图抓图入库成功');
    }, { signal });
    q<HTMLSelectElement>('#cl-set-avatar').addEventListener('change', (event) => {
      petDraft = {
        ...(petDraft ?? state?.settings ?? EMPTY_PET_SETTINGS),
        petAvatar: (event.target as HTMLSelectElement).value as PetAvatarKind,
      };
      renderPetDraft();
    }, { signal });

    const petFileInputs = [
      ['#cl-custom-avatar', 'customAvatarDataUrl'],
      ['#cl-custom-sprite', 'customMapSpriteDataUrl'],
    ] as const;
    for (const [selector, field] of petFileInputs) {
      const input = q<HTMLInputElement>(selector);
      input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        input.value = '';
        importingPetImages.set(field, file);
        try {
          const dataUrl = await importPetImage(file);
          if (signal.aborted || importingPetImages.get(field) !== file) return;
          petDraft = { ...(petDraft ?? state?.settings ?? EMPTY_PET_SETTINGS), [field]: dataUrl };
          renderPetDraft();
        } catch {
          if (!signal.aborted && importingPetImages.get(field) === file) {
            setBanner('无法导入图片，请换一张 PNG、JPEG、WebP 或 GIF 图片。', true, 5000);
          }
        } finally {
          if (importingPetImages.get(field) === file) importingPetImages.delete(field);
        }
      }, { signal });
    }
    q('#cl-clear-custom').addEventListener('click', () => {
      importingPetImages.clear();
      petDraft = { petAvatar: 'custom', customAvatarDataUrl: '', customMapSpriteDataUrl: '' };
      renderPetDraft();
    }, { signal });

    const saveBasic = q<HTMLButtonElement>('#cl-save-basic');
    for (const id of ['#cl-set-shared', '#cl-set-room']) {
      q(id).addEventListener('input', () => { sharedSettingsDirty = true; }, { signal });
    }
    saveBasic.addEventListener('click', async () => {
      if (importingPetImages.size) {
        setBanner('图片正在处理，请稍后保存。', false, 3000);
        return;
      }
      const draft = petDraft;
      const { petAvatar, customAvatarDataUrl, customMapSpriteDataUrl } = draft ?? state?.settings ?? EMPTY_PET_SETTINGS;
      saveBasic.disabled = true;
      try {
        const saved = await callAction('saveSettings', [{
          cityName: q<HTMLInputElement>('#cl-set-city').value,
          characterName: q<HTMLInputElement>('#cl-set-name').value,
          petAvatar,
          customAvatarDataUrl,
          customMapSpriteDataUrl,
          rainToIndoor: q<HTMLInputElement>('#cl-set-rain').checked,
          enableSharedCity: q<HTMLInputElement>('#cl-set-shared').checked,
          sharedRoomId: q<HTMLInputElement>('#cl-set-room').value,
        }], petAvatar === 'custom' && !customAvatarDataUrl ? '设置已保存。导入主图前会显示哈基米。' : '基础形象设置已保存');
        if (saved) {
          sharedSettingsDirty = false;
          if (state) {
            q<HTMLInputElement>('#cl-set-shared').checked = state.settings.enableSharedCity;
            q<HTMLInputElement>('#cl-set-room').value = state.settings.sharedRoomId;
          }
        }
        if (saved && petDraft === draft) {
          petDraft = null;
          renderPetDraft();
        }
      } finally {
        saveBasic.disabled = false;
      }
    }, { signal });
    q('#cl-save-comfy').addEventListener('click', () => {
      const patch: Record<string, unknown> = {
        autoFillImages: q<HTMLInputElement>('#cl-set-autofill').checked,
        enableCompositionDiversity: q<HTMLInputElement>('#cl-set-diversity').checked,
        dailyImageQuota: Number(q<HTMLInputElement>('#cl-set-dailyq').value),
        weeklyComicQuota: Number(q<HTMLInputElement>('#cl-set-weeklyq').value),
        imageWindowStart: q<HTMLInputElement>('#cl-set-wstart').value,
        imageWindowEnd: q<HTMLInputElement>('#cl-set-wend').value,
        comfyRoot: q<HTMLInputElement>('#cl-set-comfyroot').value,
        checkpointName: q<HTMLInputElement>('#cl-set-ckpt').value,
      };
      void callAction('saveSettings', [patch], '生图与配额设置已保存');
    }, { signal });

    q('#cl-festival-add').addEventListener('click',()=>{addFestival();markFestivalDirty();},{signal});
    q('#cl-festival').addEventListener('input',markFestivalDirty,{signal});
    q('#cl-festival').addEventListener('submit',async event=>{
      event.preventDefault();
      const fields=q<HTMLFieldSetElement>('#cl-festival-fields'),result=q('#cl-festival-result');
      if(fields.disabled||!state?.festivals)return;
      const events=Array.from(q('#cl-festival-rows').children,row=>Object.fromEntries(
        Array.from(row.querySelectorAll<HTMLInputElement|HTMLSelectElement>('[name]'),f=>[f.name,f.value.trim()])));
      fields.disabled=true;
      result.textContent='正在保存…';
      try{
        const ok=await callAction('saveFestivals',[{
          enabled:input('festival-enabled').checked,builtins:input('festival-builtins').checked,events,
        }],'节日设置已保存');
        if(ok){
          festivalDirty=false;
          festivalRendered='';
          renderFestivals();
        }
        result.textContent=ok?'已保存，下次生成时生效。':'保存失败，请核对填写内容。';
      }finally{fields.disabled=false;}
    },{signal});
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
    q('#cl-poi-modal').addEventListener('click', (e) => { if (e.target === q('#cl-poi-modal')) q('#cl-poi-modal').hidden = true; }, { signal });
    q('#cl-photo-modal').addEventListener('click', (e) => { if (e.target === q('#cl-photo-modal')) q('#cl-photo-modal').hidden = true; }, { signal });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        q('#cl-poi-modal').hidden = true;
        q('#cl-photo-modal').hidden = true;
      }
    }, { signal });
    q('#cl-poi-save').addEventListener('click', () => {
      const name = q<HTMLInputElement>('#cl-poi-name').value.trim();
      if (!name) {
        setBanner('请先填写地点名称', true, 3600);
        return;
      }
      const pMin = Math.max(0, Number(q<HTMLInputElement>('#cl-poi-pmin').value) || 0);
      const pMax = Math.max(0, Number(q<HTMLInputElement>('#cl-poi-pmax').value) || 0);
      if (pMax < pMin) {
        setBanner('最高消费不能低于最低消费', true, 3600);
        return;
      }
      q('#cl-poi-modal').hidden = true;
      void callAction('upsertPoi', [{
        poi: {
          poi_id: q<HTMLInputElement>('#cl-poi-id').value || undefined,
          name,
          category: q<HTMLSelectElement>('#cl-poi-cat').value,
          norm_x: Number(q<HTMLInputElement>('#cl-poi-x').value),
          norm_y: Number(q<HTMLInputElement>('#cl-poi-y').value),
          services: q<HTMLInputElement>('#cl-poi-srv').value.split(/[,，]/).map((s) => s.trim()).filter(Boolean),
          price_min: pMin,
          price_max: pMax,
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
    ctx.interval(() => {
      if (activeTab === 'computer' && !document.hidden) refreshPlayApps();
    }, 5000);
    ctx.interval(() => {
      if (activeTab === 'map' && !document.hidden && state) drawMap();
    }, 100);
    // 笔记本合盖回来、或标签页切回来时立刻对齐一次，避免看到过期状态。
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void refreshState();
    }, { signal });
  },
};

const bundle: WebUiClientBundle = { panels: { console: consolePanel } };
export default bundle;

import {mountPresence} from './presence_panel.ts';
import {mountVoice} from './voice_panel.ts';
import {mountRealGame} from './real_game_panel.ts';
import {mountOpenReader} from './open_reader_panel.ts';
import {mountCreator} from './creator_panel.ts';
import {mountDraw} from './draw_panel.ts';
import {fold} from './device_ui.ts';
import {mountStickers} from './sticker_panel.ts';
