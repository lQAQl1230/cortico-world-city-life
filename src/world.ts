/**
 * `CityLifeWorld` implementation for Cortico / Coopanion.
 */
import { isAbsolute } from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Language } from 'cortico/core/language.ts';
import type { ToolDef, World, WorldHost, WorldLamp, WorldWebUiDecl } from 'cortico/core/types.ts';
import { CITY_LIFE_ID, cityLifeConfigGroups, isPetImageDataUrl, safeSharedRoomId, type CityLifeConfigSection } from './config.ts';
import type { SharedPeer } from './shared_hub.ts';
import { CityLifeEngine, type LifeBlock, type WeatherInfo } from './engine.ts';
import type { CityPoi, OwnerSchedule, TransportMode } from './presets.ts';
import type { Job, TravelTrip } from './career_travel.ts';
import {probeLink} from './api_probe.ts';
import { bindCityLifeTools } from './tools.ts';
import { foldRelations } from './dedup.ts';

const ENV_PROMPT_PATH = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const PANEL_CONSOLE = 'console';
const CITY_LIFE_BRIDGE = Symbol.for('cortico.worlds.cityLife.v1');

export interface CityLifeWorldOptions {
  dataDir: string;
  timezone: string;
  cfg: CityLifeConfigSection;
  persist: (patch: Partial<CityLifeConfigSection>) => void;
}

export class CityLifeWorld implements World {
  readonly id = CITY_LIFE_ID;
  private readonly engine: CityLifeEngine;
  private timer: NodeJS.Timeout | null = null;
  private comfyOnline: 'online' | 'offline' = 'offline';
  private mounted = false;
  private ticking = false;
  private presenceTimer?:NodeJS.Timeout;
  private readonly nativeBridge = {
    getStateSnapshot: () => this.engine.getStateSnapshot(),
    observeOwnerFromText: (text:string) => this.engine.observeOwnerFromText(text),
  };

  constructor(private readonly opts: CityLifeWorldOptions) {
    this.engine = new CityLifeEngine(opts.dataDir, () => opts.cfg, opts.timezone);
  }

  tools(): ToolDef[] {
    return bindCityLifeTools(this.engine,this.engine.toolPolicy());
  }

  envPromptVars(): Record<string, string> {
    const snap = this.engine.getStateSnapshot();
    const w = snap.weather as WeatherInfo;
    const cur = snap.active_block as LifeBlock | null;
    const nxt = snap.next_block as LifeBlock | null;
    const wallet = snap.wallet as { balance: number; gifts: Array<{ name: string; delivered: boolean }> };
    const career = this.engine.getCareerState();
    const bank = this.engine.bankSummary();
    const mems = foldRelations(snap.memories as Array<{ category: string; summary: string; date: string }>, true).slice(0, 4);
    const peers = (snap.sharedPeers as SharedPeer[]).filter((peer) => peer.online);
    const sleep = snap.sleep_state as { is_sleeping?: boolean; label?: string; wake_at?: string } | undefined;
    const holiday = snap.statutory_holiday as { label?: string } | null | undefined;
    const sleepTag = sleep?.is_sleeping ? `【${sleep.label || '正在睡觉'}，预计 ${sleep.wake_at || '08:00'} 醒来】` : '';
    const hint=this.engine.presenceStatus().hint;
    const holidayTag = holiday?.label ? `（今日 ${holiday.label} 法定放假，不用上班）` : '';
    return {
      'citylife.city': `${w.city}（称呼：${this.opts.cfg.characterName || '小伴'}）`,
      'citylife.weather': `${w.condition} ${w.temp_c}°C（${w.temp_min_c}~${w.temp_max_c}°C）`,
      'citylife.now_block': sleepTag + (cur
        ? `${cur.start_at.slice(11, 16)}~${cur.end_at.slice(11, 16)} @ ${cur.poi_name}：${cur.activity}`
        : '在家休息发呆') + (typeof snap.lifeNote === 'string' && snap.lifeNote ? `；${snap.lifeNote}` : '')+this.engine.stickerHint()+(hint?'\n'+hint:''),
      'citylife.next_block': nxt
        ? `${nxt.start_at.slice(11, 16)} @ ${nxt.poi_name}：${nxt.activity}`
        : '暂无后续安排',
      'citylife.wallet': `余额 ¥${wallet.balance.toFixed(2)}；待送礼物：${wallet.gifts.filter((g) => !g.delivered).map((g) => g.name).join('、') || '无'}`,
      'citylife.career': `${career.job.name}${holidayTag}；梦想：${career.dream.name}（等级 ${career.dreamTier}）；贷款 ¥${bank.debt.toFixed(2)}`,
      'citylife.memories': mems.length ? mems.map((m) => `- [${m.category}] ${m.summary}`).join('\n') : '暂无记录。',
      'citylife.peers': peers.map((peer) =>
        `- ${peer.characterName} @ ${peer.currentPoi.name}：${peer.currentActivity}`,
      ).join('\n') || '暂无其他同城伙伴在线',
    };
  }

  async start(host: WorldHost): Promise<void> {
    if (this.mounted) return;
    this.mounted = true;
    this.engine.setPhoneRunning(true);
    this.engine.setCognition(host.cognition ? async (brief) => {
      const result = await host.cognition?.request({ brief, hint: { rounds: 1 } });
      return result && 'text' in result ? result.text : null;
    } : undefined);
    (globalThis as Record<symbol, unknown>)[CITY_LIFE_BRIDGE] = this.nativeBridge;
    const sample=()=>void this.engine.tickPresence().catch(()=>{});
    sample();
    this.presenceTimer=setInterval(sample,30000);
    this.presenceTimer.unref?.();
    void this.runBackground();
    this.timer = setInterval(() => { void this.runBackground(); }, 180_000);
    this.timer.unref?.();
  }

  private async runBackground(): Promise<void> {
    if (!this.mounted || this.ticking) return;
    this.ticking = true;
    try {
      await Promise.allSettled([this.engine.realGame.maybeTriggerIdleAutoplay(), this.engine.backgroundTick(), this.engine.refreshWeather(), this.probeComfy()]);
    } finally {
      this.ticking = false;
    }
  }

  async stop(): Promise<void> {
    this.mounted = false;
    clearInterval(this.presenceTimer);
    this.engine.setPhoneRunning(false);
    this.engine.setCognition();
    await this.engine.stopSidecars();
    const globals = globalThis as Record<symbol, unknown>;
    if (globals[CITY_LIFE_BRIDGE] === this.nativeBridge) delete globals[CITY_LIFE_BRIDGE];
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async probeComfy(): Promise<void> {
    const cfg=this.engine.center.runtime();
    this.comfyOnline=cfg.enableComfy&&(await probeLink(cfg.comfyUrl,'comfy')).ok?'online':'offline';
  }

  webUi(language: Language = 'zh'): WorldWebUiDecl {
    const isZh = language === 'zh' || language === 'zh-Hant';
    const snap = this.engine.getStateSnapshot();
    const w = snap.weather as WeatherInfo;
    const wallet = snap.wallet as { balance: number };
    const lamps: WorldLamp[] = [
      {
        label: isZh ? '城市引擎' : 'City Engine',
        state: this.mounted ? 'online' : 'error',
        hint: this.mounted
          ? `${w.city} · ${w.condition} ${w.temp_c}°C`
          : (isZh
              ? '未激活：到「World 总览」点激活，或把 config.json 里 worlds.city-life.enabled 改为 true 后重启'
              : 'Inactive: activate this World in the World overview (worlds.city-life.enabled)'),
      },
      {
        label: 'ComfyUI',
        state: !this.engine.center.runtime().enableComfy ? 'offline' : this.comfyOnline,
        hint: !this.engine.center.runtime().enableComfy
          ? (isZh ? '已关闭（纯文字模式）' : 'Disabled')
          : this.comfyOnline === 'online'
            ? (isZh ? '已连接本地 ComfyUI' : 'Connected')
            : (isZh ? '开启中，等待本机 8188 启动' : 'Enabled, waiting on local 8188'),
      },
    ];
    return {
      label: isZh ? '城市生活' : 'City Life',
      lamps,
      badges: [
        { label: isZh ? '城市' : 'City', value: w.city, tone: 'plain' },
        { label: isZh ? '钱包' : 'Wallet', value: `¥${wallet.balance.toFixed(0)}`, tone: 'on' },
      ],
      panels: [
        {
          id: PANEL_CONSOLE,
          title: isZh ? '城市生活控制台' : 'City Life Console',
          description: isZh
            ? '城市地图与节日剧本、生活钱包、手机记事本、虚拟 QQ、同城放映、共享片库与主机游戏。'
            : 'Interactive city map, daily plans, wallet, mood links, optional virtual PC and shared-city game invitations.',
          getMethods: ['state'],
        },
      ],
      invoke: (panel, method, args) => this.invoke(panel, method, args),
      config: cityLifeConfigGroups(language),
      promptDocs: existsSync(ENV_PROMPT_PATH)
        ? [
            {
              key: `worlds.${CITY_LIFE_ID}.envPrompt`,
              title: isZh ? '城市生活环境提示词' : 'City Life Environment Prompt',
              description: isZh ? '注入给桌宠的当前城市、天气与行程状态摘要。' : 'Summary of active city, weather, and schedule injected into prompts.',
              path: ENV_PROMPT_PATH,
              role: 'envPrompt',
              vars: [
                { name: 'citylife.city', description: isZh ? '所在城市与称呼' : 'City and companion name' },
                { name: 'citylife.weather', description: isZh ? '当前天气预报' : 'Weather forecast' },
                { name: 'citylife.now_block', description: isZh ? '当前所处地点与活动' : 'Current block' },
                { name: 'citylife.next_block', description: isZh ? '下一站日程' : 'Next block' },
                { name: 'citylife.wallet', description: isZh ? '零花钱余额与礼物' : 'Wallet and gifts' },
                { name: 'citylife.memories', description: isZh ? '近期生活记忆列表' : 'Recent life notes', multiline: true },
                { name: 'citylife.peers', description: isZh ? '在线同城伙伴的位置与活动' : 'Online local companions and their activities', multiline: true },
              ],
            },
          ]
        : [],
    };
  }

  private async invoke(panel: string, method: string, args: unknown[]): Promise<unknown> {
    if (panel !== PANEL_CONSOLE) throw new Error(`未知面板：${panel}`);
    const input = (args[0] ?? {}) as {
      jobId?: string; customJob?: Partial<Job>; amount?: number; action?: string; trackId?: string;
      name?: string; weeklyRate?: number; hours?: number; stake?: number;
      kind?: 'job' | 'dream' | 'travel'; note?: string; force?: boolean; query?: string;
      mode?: TravelTrip['mode']; visitDays?: number; departureAt?: string; companions?: string[];
      allowNegative?: boolean; sceneHintEn?: string;
      value?: unknown;
    };
    switch (method) {
      case 'apiCenter': return this.engine.apiCenter(input);
      case 'panelExtras': return this.engine.panelExtras();
      case 'voice':case 'voiceStt':case 'idleCouse':case 'realGame':case 'voiceHub':{
        const app=this.engine[method==='voice'||method==='voiceStt'?'voiceHub':method];
        if(!this.mounted||input.action!=='state'&&(input as any).owner!==app.owner)throw Error('伙伴已变化，请重新打开应用');
        if(method==='voiceStt')return this.engine.voiceHub.voiceStt(input);
        return app.action(input);
      }
      case 'presence':case 'openReader':case 'drawStudio':case 'creatorStudio':return this.engine.deviceAction(method,input);
      case 'cityMedia':return this.engine.mediaAction(input);
      case 'stickers':return this.engine.stickers(input);
      case 'phoneStatus': return this.engine.phoneStatus();
      case 'phoneAction': return this.engine.phoneAction(String(input.action ?? ''), input.value);
      case 'computerAction': return this.engine.computerAction(String(input.action ?? ''), input.value);
      case 'homeAction': return this.engine.homeAction(String(input.action),input);
      case 'observeOwnerFromText': return this.engine.observeOwnerFromText(String(input.note??''));
      case 'carePartner': {
        await this.engine.livingTick(new Date(), true);
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'getCareerState': return this.engine.getCareerState();
      case 'setJob': return this.engine.setJob(String(input.jobId ?? args[0] ?? ''));
      case 'applyJob': return this.engine.applyJob(input.jobId, input.customJob);
      case 'runGig': return this.engine.runGig(input.jobId, input.customJob);
      case 'settleWeek': return this.engine.settleWeek();
      case 'dreamAction': return this.engine.dreamAction({ ...input, action: input.action ?? 'summary' });
      case 'imagineSuggestion': return this.engine.imagineCareerSuggestion(input.kind ?? 'job', input.note);
      case 'runAutonomyTick': return this.engine.runAutonomousLifeTick();
      case 'triggerUnexpectedEvent':
        await this.engine.ensureTodayPlan();
        return this.engine.triggerUnexpectedEvent(input.force === true);
      case 'borrowBank': return this.engine.borrowBank(Number(input.amount ?? args[0]));
      case 'repayBank': return this.engine.repayBank(Number(input.amount ?? args[0]));
      case 'resolveDestination': return this.engine.resolveDestination(String(input.query ?? args[0] ?? ''));
      case 'startTravel': return this.engine.startTravel({
        query: String(input.query ?? ''), mode: input.mode, visitDays: input.visitDays,
        departureAt: input.departureAt, companions: input.companions,
        allowNegative: input.allowNegative === true, sceneHintEn: input.sceneHintEn,
      });
      case 'state': {
        await this.engine.ensureTodayPlan();
        return this.engine.getStateSnapshot();
      }
      case 'weekSummary': {
        const payload = (args[0] ?? {}) as { week_start?: string };
        return {
          ok: true,
          summary: this.engine.weekSummary(
            typeof payload.week_start === 'string' && payload.week_start ? payload.week_start : undefined,
          ),
        };
      }
      case 'media': {
        const fileName = String(args[0] ?? '');
        const media = this.engine.getMediaBytes(fileName);
        if (!media) throw new Error('场景配图不存在');
        return {
          $binary: {
            mime: media.mime,
            base64: Buffer.from(media.bytes).toString('base64'),
          },
        };
      }
      case 'upsertPoi': {
        const payload = (args[0] ?? {}) as { poi?: Partial<CityPoi>; set_home?: boolean };
        const poi = this.engine.upsertPoi(payload.poi ?? (payload as Partial<CityPoi>), Boolean(payload.set_home));
        return { ok: true, poi, state: this.engine.getStateSnapshot() };
      }
      case 'deletePoi': {
        const poiId = String((args[0] as { poi_id?: string } | string)?.valueOf() ?? '');
        const id = typeof args[0] === 'object' && args[0] !== null ? String((args[0] as { poi_id?: string }).poi_id ?? '') : poiId;
        const deleted = this.engine.deletePoi(id);
        return { ok: true, deleted, state: this.engine.getStateSnapshot() };
      }
      case 'autoImport': {
        const payload = (args[0] ?? {}) as { address?: string; radius_km?: number; amap_web_key?: string };
        await this.engine.autoImportMap(
          String(payload.address ?? ''),
          Number(payload.radius_km ?? 4),
          String(payload.amap_web_key ?? ''),
        );
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'generatePlan': {
        const payload = (args[0] ?? {}) as { date?: string; with_images?: boolean };
        const plan = await this.engine.generatePlan(
          payload.date ? String(payload.date) : undefined,
          { withImages: typeof payload.with_images === 'boolean' ? payload.with_images : undefined },
        );
        return { ok: true, plan, rendered_images: plan.rendered_images ?? 0, state: this.engine.getStateSnapshot() };
      }
      case 'rejectPlan': {
        const payload = (args[0] ?? {}) as { feedback?: string; date?: string };
        const res = await this.engine.rejectPlan(String(payload.feedback ?? ''), payload.date ? String(payload.date) : undefined);
        return { ...res, state: this.engine.getStateSnapshot() };
      }
      case 'ensurePhoto': {
        const payload = (args[0] ?? {}) as { date?: string; block_id?: string; force?: boolean };
        const res = await this.engine.ensureBlockPhoto(
          String(payload.date ?? this.engine.getStateSnapshot().date),
          String(payload.block_id ?? ''),
          { force: payload.force === true },
        );
        return { ...res, state: this.engine.getStateSnapshot() };
      }
      case 'greetPeer': {
        const payload = (args[0] ?? {}) as { targetInstanceId?: unknown; message?: unknown };
        this.engine.greetSharedPeer(
          typeof payload.targetInstanceId === 'string' ? payload.targetInstanceId : undefined,
          typeof payload.message === 'string' ? payload.message : undefined,
        );
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'adoptPeerMap': {
        const payload = (args[0] ?? {}) as { targetInstanceId?: unknown };
        this.engine.adoptSharedPeerMap(String(payload.targetInstanceId ?? ''));
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'saveSettings': {
        const patch = (args[0] ?? {}) as Partial<CityLifeConfigSection> & { prepareImagesWithPlan?: boolean };
        const cfgPatch: Partial<CityLifeConfigSection> = {};
        if (patch.toolMountMode==='slim'||patch.toolMountMode==='all') cfgPatch.toolMountMode=patch.toolMountMode;
        if (typeof patch.cityName === 'string' && patch.cityName.trim()) {
          cfgPatch.cityName = patch.cityName.trim().slice(0, 30);
          this.engine.setCityName(cfgPatch.cityName);
        }
        if (typeof patch.characterName === 'string' && patch.characterName.trim()) cfgPatch.characterName = patch.characterName.trim().slice(0, 24);
        if (patch.petAvatar === 'cat' || patch.petAvatar === 'whale' || patch.petAvatar === 'star' || patch.petAvatar === 'mang' || patch.petAvatar === 'custom') {
          cfgPatch.petAvatar = patch.petAvatar;
        }
        for (const key of ['customAvatarDataUrl', 'customMapSpriteDataUrl'] as const) {
          const value = patch[key];
          if (isPetImageDataUrl(value)) cfgPatch[key] = value;
        }
        if (typeof patch.enableDailyLife === 'boolean') cfgPatch.enableDailyLife = patch.enableDailyLife;
        if (typeof patch.enableHealth === 'boolean') cfgPatch.enableHealth = patch.enableHealth;
        if (typeof patch.enableSocial === 'boolean') cfgPatch.enableSocial = patch.enableSocial;
        if (typeof patch.rainToIndoor === 'boolean') cfgPatch.rainToIndoor = patch.rainToIndoor;
        if (typeof patch.enableSharedCity === 'boolean') cfgPatch.enableSharedCity = patch.enableSharedCity;
        if (typeof patch.sharedRoomId === 'string') cfgPatch.sharedRoomId = safeSharedRoomId(patch.sharedRoomId);
        if (typeof patch.enableComfy === 'boolean') cfgPatch.enableComfy = patch.enableComfy;
        if (typeof patch.autoFillImages === 'boolean') cfgPatch.autoFillImages = patch.autoFillImages;
        if (typeof patch.imageWindowStart === 'string' && /^\d{2}:\d{2}$/.test(patch.imageWindowStart)) cfgPatch.imageWindowStart = patch.imageWindowStart;
        if (typeof patch.imageWindowEnd === 'string' && /^\d{2}:\d{2}$/.test(patch.imageWindowEnd)) cfgPatch.imageWindowEnd = patch.imageWindowEnd;
        if (typeof patch.comfyUrl === 'string') {
          let rawUrl = patch.comfyUrl.trim();
          if (rawUrl && !/^[a-z]+:\/\//i.test(rawUrl)) rawUrl = `http://${rawUrl}`;
          if (rawUrl && !/^https?:\/\//i.test(rawUrl)) throw new Error('ComfyUI 地址必须以 http:// 或 https:// 开头');
          cfgPatch.comfyUrl = rawUrl || 'http://127.0.0.1:8188';
        }
        if(typeof patch.comfyRoot==='string'){
          const folder=patch.comfyRoot.trim();
          if(folder&&!isAbsolute(folder))throw Error('ComfyUI 根目录需为本机绝对路径');
          cfgPatch.comfyRoot=folder;
        }
        if (typeof patch.checkpointName === 'string') cfgPatch.checkpointName = patch.checkpointName.trim();
        if (patch.imageBackend === 'comfy' || patch.imageBackend === 'cloud') cfgPatch.imageBackend = patch.imageBackend;
        if (typeof patch.cloudImageApiBase === 'string') {
          const base = patch.cloudImageApiBase.trim();
          if (base) {
            let parsedBase: URL;
            try {
              parsedBase = new URL(base);
            } catch {
              throw new Error('云端生图 API 地址格式无效');
            }
            if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
              throw new Error('云端生图 API 地址必须以 http:// 或 https:// 开头');
            }
            if (parsedBase.username || parsedBase.password || parsedBase.search) {
              throw new Error('云端生图 API 地址不允许包含凭据或查询参数');
            }
          }
          cfgPatch.cloudImageApiBase = base;
          const prevBase = String(this.opts.cfg.cloudImageApiBase ?? '').trim();
          if (base !== prevBase && !(typeof patch.cloudImageApiKey === 'string' && patch.cloudImageApiKey.trim())) {
            cfgPatch.cloudImageApiKey = '';
          }
        }
        if (typeof patch.cloudImageApiKey === 'string') {
          const k = patch.cloudImageApiKey.trim();
          if (k === '__CLEAR__') cfgPatch.cloudImageApiKey = '';
          else if (k) cfgPatch.cloudImageApiKey = k;
        }
        if (typeof patch.cloudImageModel === 'string' && patch.cloudImageModel.trim()) {
          cfgPatch.cloudImageModel = patch.cloudImageModel.trim().slice(0, 80);
        }
        if (typeof patch.cloudImageSize === 'string' && /^\d{3,4}x\d{3,4}$/i.test(patch.cloudImageSize.trim())) {
          cfgPatch.cloudImageSize = patch.cloudImageSize.trim();
        }
        if (typeof patch.cloudImageUseRef === 'boolean') cfgPatch.cloudImageUseRef = patch.cloudImageUseRef;
        if (typeof patch.dailyImageQuota === 'number' && Number.isFinite(patch.dailyImageQuota)) {
          cfgPatch.dailyImageQuota = Math.max(0, Math.min(6, Math.floor(patch.dailyImageQuota)));
        }
        if (typeof patch.weeklyComicQuota === 'number' && Number.isFinite(patch.weeklyComicQuota)) {
          cfgPatch.weeklyComicQuota = Math.max(0, Math.min(7, Math.floor(patch.weeklyComicQuota)));
        }
        if (typeof patch.enableCompositionDiversity === 'boolean') {
          cfgPatch.enableCompositionDiversity = patch.enableCompositionDiversity;
        }
        if (typeof patch.enableAiAutonomy === 'boolean') cfgPatch.enableAiAutonomy = patch.enableAiAutonomy;
        if (typeof patch.emotionEngineUrl === 'string') {
          const url = patch.emotionEngineUrl.trim();
          if (url && !/^https?:\/\//i.test(url)) throw new Error('情绪引擎地址必须以 http:// 或 https:// 开头');
          cfgPatch.emotionEngineUrl = url;
        }
        if (typeof patch.engineUrl === 'string') cfgPatch.engineUrl = patch.engineUrl.trim();
        if (Object.keys(cfgPatch).length) {
          this.opts.persist(cfgPatch);
          this.engine.center.release(cfgPatch);
        }
        if (typeof patch.prepareImagesWithPlan === 'boolean') this.engine.setPrepareImagesWithPlan(patch.prepareImagesWithPlan);
        this.engine.syncSharedCity();
        await this.probeComfy();
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'saveFestivals': {
        this.engine.saveFestivals(args[0]);
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'saveOwnerSchedule': {
        const payload = (args[0] ?? {}) as { owner_schedule?: OwnerSchedule };
        this.engine.saveOwnerSchedule(payload.owner_schedule ?? (args[0] as OwnerSchedule));
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'updateEconomy': {
        const payload = (args[0] ?? {}) as { daily_allowance?: number; amount?: number };
        this.engine.updateEconomy(payload);
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'deliverGift': {
        const payload = (args[0] ?? {}) as { gift_id?: string };
        this.engine.deliverGift(String(payload.gift_id ?? ''));
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'saveTransports': {
        const payload = (args[0] ?? {}) as { transports?: TransportMode[] };
        this.engine.saveTransports(payload.transports ?? []);
        return { ok: true, state: this.engine.getStateSnapshot() };
      }
      case 'wallpaperAction': {
        const {action,device,data_url} = (args[0]??{}) as Record<string,unknown>;
        return this.engine.wallpaperAction(String(action),device,data_url);
      }
      case 'tvSnapshot': return this.engine.tvSnapshot();
      case 'tvAction': {
        const { action, payload, ...flat } = (args[0]??{}) as Record<string,unknown>;
        const res = this.engine.runTvAction(String(action),(payload??flat) as Record<string,unknown>);
        const snapshot = this.engine.tvSnapshot();
        return { ...res, snapshot, state:{...this.engine.getStateSnapshot(),tv:snapshot} };
      }
      case 'tavernSnapshot':
      case 'trpgSnapshot': {
        const cid = String((args[0] as { cid?:string })?.cid ?? '');
        return method === 'tavernSnapshot' ? this.engine.tavernSnapshot(cid) : this.engine.trpgSnapshot(cid);
      }
      case 'tavernAction':
      case 'trpgAction': {
        const { action, payload, ...flat } = (args[0] ?? {}) as Record<string,unknown>;
        const data = (payload ?? flat) as Record<string,unknown>;
        const tavern = method === 'tavernAction';
        const res = tavern ? await this.engine.runTavernAction(String(action),data)
          : await this.engine.runTrpgAction(String(action),data);
        const snapshot = tavern ? this.engine.tavernSnapshot() : this.engine.trpgSnapshot();
        return { ...res, snapshot, state:{ ...this.engine.getStateSnapshot(), [tavern ? 'tavern' : 'trpg']:snapshot } };
      }
      case 'digitalV5Action': {
        const payload = (args[0] ?? {}) as { action?: string; payload?: Record<string, unknown> };
        const res = await this.engine.runDigitalV5(String(payload.action ?? ''), payload.payload ?? {});
        return { ok: true, ...res, state: this.engine.getStateSnapshot() };
      }
      case 'comicAction': {
        const payload = (args[0] ?? {}) as Record<string, unknown>;
        const res = await this.engine.runComicAction(String(payload.action ?? ''), payload);
        return { ...res, state: this.engine.getStateSnapshot() };
      }
      case 'starpostAction': {
        const payload = (args[0] ?? {}) as Record<string, unknown>;
        const res = await this.engine.runStarpostAction(String(payload.action ?? ''), payload);
        return { ...res, state: this.engine.getStateSnapshot() };
      }
      default:
        throw new Error(`未知接口方法：${method}`);
    }
  }
}
