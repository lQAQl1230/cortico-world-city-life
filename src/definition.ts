/**
 * `WorldDefinition` & self-description (`describe`) for `cortico-world-city-life`.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeTools, type WorldDefinition, type WorldDescribe } from 'cortico/world.ts';
import { CITY_LIFE_DEFAULTS, CITY_LIFE_ID, type CityLifeConfigSection } from './config.ts';
import { CITY_LIFE_TOOL_DECLS } from './tools.ts';
import { CityLifeWorld } from './world.ts';

const DESCRIBE: WorldDescribe = {
  tools: describeTools(CITY_LIFE_TOOL_DECLS, {
    city_life_tavern_author: { zh:'创作或修订自己的迷你酒馆角色卡。', en:'Create or revise your own tavern character cards.' },
    city_life_tavern_invite: { zh:'邀请主人或室友到迷你酒馆。', en:'Invite the owner or roommates to the tavern.' },
    city_life_trpg_author: { zh:'创作或修订自己的跑团模组。', en:'Create or revise your own tabletop adventures.' },
    city_life_trpg_invite: { zh:'邀请主人或室友参加跑团。', en:'Invite the owner or roommates to a tabletop adventure.' },
    city_life_update_owner_state: { zh:'记录主人告知的位置或状态。', en:'Record the location or status shared by the owner.' },
    citylife_status: {
      zh: '查看桌宠当前所在城市、天气、此时此刻行程、下一站安排、零花钱余额及同城伙伴。',
      en: 'Reads the current city, weather, active life block, next plan, wallet balance, and local companions.',
    },
    citylife_plan: {
      zh: '生成或刷新今日/明日的城市生活剧本，可按需勾选同时准备 ComfyUI 配图。',
      en: 'Generates or refreshes today or tomorrow city-life plans, optionally rendering ComfyUI scene images.',
    },
    citylife_adjust: {
      zh: '和主人约好出门时立即同步任意目的地和活动，可用 companions 指定同行伙伴。',
      en: 'Start an outing with the owner at any destination, optionally listing companions.',
    },
    citylife_wallet: {
      zh: '查看零花钱与礼物背包，购买地点小礼物或标记送出礼物。',
      en: 'Inspects pocket money and gift backpack, buys gifts at POIs, or marks gifts delivered.',
    },
    citylife_memory: {
      zh: '记录一条关于去过地点、同城互动或心情随笔的长期记忆。',
      en: 'Records a concise city-life memory note about a location, relation, or mood.',
    },
    city_life_send_sticker: {
      zh: '按主人设置自由发或按概率发，向当前聊天或虚拟 QQ 发送库存表情，同轮只尝试一次。',
      en: 'Send a saved sticker to chat or virtual QQ, freely or by probability as configured. One attempt per turn.',
    },
    citylife_photo: {
      zh: '获取当前生活场景缓存图，或在开关允许时调用本地 ComfyUI 生成一张照片发出。',
      en: 'Returns a cached or freshly rendered ComfyUI scene photo for the active schedule block.',
    },
    citylife_career: {
      zh: '查看职业与梦想，参加面试、做兼职或练习梦想。',
      en: 'Reads career and dreams, applies for jobs, takes gigs, and practices dreams.',
    },
    citylife_bank: {
      zh: '查看虚拟贷款，办理借款或还款。',
      en: 'Reads, borrows, or repays simulated bank loans.',
    },
    citylife_travel: {
      zh: '查看旅行、查询目的地或预订往返行程。',
      en: 'Checks trips, resolves destinations, or books round trips.',
    },
  }),
  events: [],
};

export const CITY_LIFE: WorldDefinition<CityLifeConfigSection> = {
  id: CITY_LIFE_ID,
  label: '城市生活',
  defaults: () => ({ ...CITY_LIFE_DEFAULTS }),
  /** 激活前先确认数据目录可写、配置合理；失败时把原因直接给到操作者。 */
  preflight: (ctx) => {
    try {
      mkdirSync(ctx.dataDir, { recursive: true });
      const probe = join(ctx.dataDir, '.city-life-write-test');
      writeFileSync(probe, 'ok', 'utf8');
      rmSync(probe, { force: true });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      throw new Error(`城市生活数据目录不可写：${ctx.dataDir}（${detail}）`);
    }
    if (!String(ctx.cfg.cityName ?? '').trim()) throw new Error('城市名称不能为空');
    if (ctx.cfg.enableComfy && ctx.cfg.imageBackend !== 'cloud' && !/^https?:\/\//i.test(String(ctx.cfg.comfyUrl ?? ''))) {
      throw new Error('ComfyUI 地址必须以 http:// 或 https:// 开头');
    }
    if (ctx.cfg.enableComfy && ctx.cfg.imageBackend === 'cloud' && String(ctx.cfg.cloudImageApiBase ?? '').trim() && !/^https?:\/\//i.test(String(ctx.cfg.cloudImageApiBase ?? '').trim())) {
      throw new Error('云端生图 API 地址必须以 http:// 或 https:// 开头');
    }
  },
  create: (ctx) => new CityLifeWorld({
    dataDir: ctx.dataDir,
    timezone: ctx.timezone,
    cfg: ctx.cfg,
    persist: (patch) => ctx.persist(patch),
  }),
  describe: DESCRIBE,
};
