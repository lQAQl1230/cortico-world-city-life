/**
 * `CityLifeWorld` implementation for Cortico / Coopanion.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Language } from 'cortico/core/language.ts';
import type { ToolDef, World, WorldHost, WorldLamp, WorldWebUiDecl } from 'cortico/core/types.ts';
import { CITY_LIFE_ID, cityLifeConfigGroups, type CityLifeConfigSection, type PetAvatarKind } from './config.ts';
import { CityLifeEngine, type LifeBlock, type WeatherInfo } from './engine.ts';
import type { CityPoi, OwnerSchedule, TransportMode } from './presets.ts';
import { bindCityLifeTools } from './tools.ts';

const ENV_PROMPT_PATH = fileURLToPath(new URL('./ENV_PROMPT.md', import.meta.url));
const PANEL_CONSOLE = 'console';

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

  constructor(private readonly opts: CityLifeWorldOptions) {
    this.engine = new CityLifeEngine(opts.dataDir, () => opts.cfg, opts.timezone);
  }

  tools(): ToolDef[] {
    return bindCityLifeTools(this.engine);
  }

  envPromptVars(): Record<string, string> {
    const snap = this.engine.getStateSnapshot();
    const w = snap.weather as WeatherInfo;
    const cur = snap.active_block as LifeBlock | null;
    const nxt = snap.next_block as LifeBlock | null;
    const wallet = snap.wallet as { balance: number; gifts: Array<{ name: string; delivered: boolean }> };
    const mems = (snap.memories as Array<{ category: string; summary: string }>).slice(0, 4);
    return {
      'citylife.city': `${w.city}（称呼：${this.opts.cfg.characterName || '小伴'}）`,
      'citylife.weather': `${w.condition} ${w.temp_c}°C（${w.temp_min_c}~${w.temp_max_c}°C）`,
      'citylife.now_block': cur
        ? `${cur.start_at.slice(11, 16)}~${cur.end_at.slice(11, 16)} @ ${cur.poi_name}：${cur.activity}`
        : '在家休息发呆',
      'citylife.next_block': nxt
        ? `${nxt.start_at.slice(11, 16)} @ ${nxt.poi_name}：${nxt.activity}`
        : '暂无后续安排',
      'citylife.wallet': `余额 ¥${wallet.balance.toFixed(2)}；待送礼物：${wallet.gifts.filter((g) => !g.delivered).map((g) => g.name).join('、') || '无'}`,
      'citylife.memories': mems.length ? mems.map((m) => `- [${m.category}] ${m.summary}`).join('\n') : '暂无记录。',
    };
  }

  async start(_host: WorldHost): Promise<void> {
    this.mounted = true;
    void this.engine.ensureTodayPlan().catch(() => {});
    void this.probeComfy().catch(() => {});
    this.timer = setInterval(() => {
      if (!this.mounted) return;
      void this.engine.refreshWeather().catch(() => {});
      void this.probeComfy().catch(() => {});
    }, 180_000);
    this.timer.unref?.();
  }

  async stop(): Promise<void> {
    this.mounted = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private async probeComfy(): Promise<void> {
    if (!this.opts.cfg.enableComfy) {
      this.comfyOnline = 'offline';
      return;
    }
    try {
      const base = (this.opts.cfg.comfyUrl || 'http://127.0.0.1:8188').replace(/\/+$/, '');
      const resp = await fetch(`${base}/system_stats`, { signal: AbortSignal.timeout(2000) });
      this.comfyOnline = resp.ok ? 'online' : 'offline';
    } catch {
      this.comfyOnline = 'offline';
    }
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
        state: !this.opts.cfg.enableComfy ? 'offline' : this.comfyOnline,
        hint: !this.opts.cfg.enableComfy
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
            ? '交互式高德风城市地图、每日/明日剧本卡、时间表、钱包礼物与 ComfyUI 配图开关。'
            : 'Interactive map, daily & tomorrow life scripts, schedule, wallet/gifts, and ComfyUI controls.',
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
              ],
            },
          ]
        : [],
    };
  }

  private async invoke(panel: string, method: string, args: unknown[]): Promise<unknown> {
    if (panel !== PANEL_CONSOLE) throw new Error(`未知面板：${panel}`);
    switch (method) {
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
      case 'saveSettings': {
        const patch = (args[0] ?? {}) as Partial<CityLifeConfigSection> & { prepareImagesWithPlan?: boolean };
        const cfgPatch: Partial<CityLifeConfigSection> = {};
        if (typeof patch.cityName === 'string' && patch.cityName.trim()) cfgPatch.cityName = patch.cityName.trim().slice(0, 30);
        if (typeof patch.characterName === 'string' && patch.characterName.trim()) cfgPatch.characterName = patch.characterName.trim().slice(0, 24);
        if (patch.petAvatar === 'cat' || patch.petAvatar === 'whale' || patch.petAvatar === 'star') cfgPatch.petAvatar = patch.petAvatar as PetAvatarKind;
        if (typeof patch.rainToIndoor === 'boolean') cfgPatch.rainToIndoor = patch.rainToIndoor;
        if (typeof patch.enableComfy === 'boolean') cfgPatch.enableComfy = patch.enableComfy;
        if (typeof patch.autoFillImages === 'boolean') cfgPatch.autoFillImages = patch.autoFillImages;
        if (typeof patch.imageWindowStart === 'string' && /^\d{2}:\d{2}$/.test(patch.imageWindowStart)) cfgPatch.imageWindowStart = patch.imageWindowStart;
        if (typeof patch.imageWindowEnd === 'string' && /^\d{2}:\d{2}$/.test(patch.imageWindowEnd)) cfgPatch.imageWindowEnd = patch.imageWindowEnd;
        if (typeof patch.comfyUrl === 'string') cfgPatch.comfyUrl = patch.comfyUrl.trim();
        if (typeof patch.checkpointName === 'string') cfgPatch.checkpointName = patch.checkpointName.trim();
        if (Object.keys(cfgPatch).length) this.opts.persist(cfgPatch);
        if (typeof patch.prepareImagesWithPlan === 'boolean') this.engine.setPrepareImagesWithPlan(patch.prepareImagesWithPlan);
        await this.probeComfy();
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
      default:
        throw new Error(`未知接口方法：${method}`);
    }
  }
}
