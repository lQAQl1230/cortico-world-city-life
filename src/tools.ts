/**
 * Cortico Tool declarations and runtime bindings for `worlds.city-life`.
 */
import type { ToolDef, ToolOutcome } from 'cortico/core/types.ts';
import type { CityLifeEngine, GiftItem, DailyPlan, LifeBlock, WeatherInfo } from './engine.ts';
import type { SharedPeer } from './shared_hub.ts';
import { tripStatus, type TravelTrip } from './career_travel.ts';
import { clean } from './play.ts';

function giftLabel(g: GiftItem) {
  const days = Math.floor((Date.now() - Date.parse(g.bought_at ?? '')) / 86400000);
  return days >= 1 ? `${g.name}（已放 ${days} 天，记得找机会送出）` : g.name;
}

function careerToolHandler(handler: ToolDef['handler']): ToolDef['handler'] {
  return async (args, ctx) => {
    try {
      return await handler(args, ctx);
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), failed: true };
    }
  };
}

const textField = { type:'string' } as const;
const textList = { type:'array', items:textField } as const;
const targets = { type:'array', items:textField, minItems:1, description:'主人用 owner，室友用 citylife_status 中的实例 ID。' } as const;
const campaign = { type:'string', enum:['oneshot','campaign'] };

export const CITY_LIFE_TOOL_DECLS: ReadonlyArray<Omit<ToolDef, 'handler'>> = [
  {
    name:'city_life_send_sticker',tags:['write'],
    description:'适合用表情回应时可自主发送一张库存表情。同轮只尝试一次。mode=free 随想法自由发，prob 按概率尝试，遵循主人设置。默认发到当前聊天。指定 to_cid 则发送到虚拟 QQ 私聊或 group。',
    parameters:{type:'object',properties:{mode:{type:'string',enum:['free','prob']},category:{type:'string'},query:{type:'string'},text:{type:'string'},to_cid:{type:'string'}}},
  },
  {
    name: 'citylife_status',
    tags: ['read', 'snapshot'],
    description: 'Read current city weather, active schedule, next plan, wallet, career, weekly wages, dreams, wishes, pending gifts, loans and local companions.',
    parameters: {
      type: 'object',
      properties: {
        include_tomorrow: { type: 'boolean', description: 'Whether to also summarize tomorrow plan if prepared.' },
      },
    },
  },
  {
    name: 'citylife_plan',
    tags: ['write', 'act'],
    description: 'Generate or refresh today or tomorrow city-life schedule blocks based on weather and city map.',
    parameters: {
      type: 'object',
      properties: {
        day: { type: 'string', enum: ['today', 'tomorrow'], description: 'Target day: today or tomorrow.' },
        with_images: { type: 'boolean', description: 'Whether to prepare ComfyUI scene photos along with the plan.' },
        feedback: { type: 'string', description: 'Optional preference note, e.g. quiet indoor cafe in the afternoon.' },
      },
    },
  },
  {
    name: 'citylife_adjust',
    tags: ['write', 'act'],
    description: 'Go out with the owner now, optionally with other companions.',
    parameters: {
      type: 'object',
      properties: {
        poi_name: { type: 'string', description: 'Any destination, including places outside the city map.' },
        activity: { type: 'string', description: 'Short natural description of the new plan.' },
        companions: { anyOf: [{type:'string'}, {type:'array',items:{type:'string'}}], description: 'Optional companion names or IDs as a list or separated by commas, 、 or spaces.' },
      },
      required: ['poi_name', 'activity'],
    },
  },
  {
    name: 'citylife_wallet',
    tags: ['write', 'act'],
    description: 'Check wallet/gifts, buy a gift at current location, or mark a prepared gift delivered.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['summary', 'buy_gift', 'deliver_gift'], description: 'Operation to perform.' },
        poi_id: { type: 'string', description: 'Shop POI ID when buying a gift.' },
        gift_name: { type: 'string', description: 'Gift name when buying a gift.' },
        price: { type: 'number', minimum: 0, description: 'Estimated cost in RMB when buying.' },
        gift_id: { type: 'string', description: 'Gift ID to mark delivered.' },
      },
      required: ['action'],
    },
  },
  {
    name:'city_life_tavern_author', tags:['write','act'],
    description:'创作迷你酒馆角色卡，传 card_id 仅修订自己的作品。每宠最多 12 张。',
    parameters:{ type:'object', properties:{
      card_id:textField, name:textField, tagline:textField, persona:textField, scenario:textField,
      first_mes:textField, taboos:textList, tags:textList,
    } },
  },
  {
    name:'city_life_tavern_invite', tags:['write','act'],
    description:'以自己的身份邀请主人或室友进酒馆。默认本色出演，mask 可用马甲。',
    parameters:{ type:'object', properties:{
      card_id:{ type:'string', description:'角色卡编号，默认 cyber_bartender' }, to_ids:targets,
      play_mode:{ type:'string', enum:['self','mask'] }, message:textField,
    }, required:['to_ids'] },
  },
  {
    name:'city_life_trpg_author', tags:['write','act'],
    description:'创作跑团模组，需名称、3 至 5 幕及 1 至 16 条线索。传 module_id 仅修订自己的作品。',
    parameters:{ type:'object', properties:{
      module_id:textField, name:textField, ruleset:{ type:'string', enum:['coc','dnd'] }, recommended_mode:campaign,
      tagline:textField, hook:textField, opening:textField, tags:textList,
      acts:{ type:'array', items:{ type:'object', properties:{
        title:textField, scene:textField, suggested_skill:textField, dc_or_mod:{ type:'integer' },
      }, required:['title','scene'] } },
      clues:{ type:'array', items:{ type:'object', properties:{
        clue_id:textField, title:textField, detail:textField, misleading:{ type:'boolean' },
      }, required:['title','detail'] } },
    } },
  },
  {
    name:'city_life_trpg_invite', tags:['write','act'],
    description:'以自己的身份邀请主人或室友跑团，默认 AI 主持短团。',
    parameters:{ type:'object', properties:{
      module_id:{ type:'string', description:'模组编号，默认 power_outage' }, to_ids:targets, campaign_mode:campaign,
      kp_mode:{ type:'string', enum:['ai','owner','pet'] }, kp_id:textField, message:textField,
    }, required:['to_ids'] },
  },
  {
    name:'city_life_update_owner_state', tags:['write','act'],
    description:'依据主人明确告知的近况更新合租屋主人位置或状态，只写简短概况。',
    parameters:{ type:'object', properties:{ location:textField, status:textField } },
  },
  {
    name: 'citylife_memory',
    tags: ['write'],
    description: 'Record a meaningful city-life memory note about a visited spot, outing, or mood.',
    parameters: {
      type: 'object',
      properties: {
        category: { type: 'string', enum: ['location', 'relation', 'mood'], description: 'Memory category.' },
        summary: { type: 'string', description: 'One concise sentence summarizing the memory.' },
        poi_id: { type: 'string', description: 'Optional POI ID related to the memory.' },
      },
      required: ['category', 'summary'],
    },
  },
  {
    name: 'citylife_photo',
    tags: ['read', 'act'],
    description: 'Fetch cached scene image or render via local ComfyUI if policy allows, returning it in the receipt.',
    parameters: {
      type: 'object',
      properties: {
        force_render: { type: 'boolean', description: 'Allow immediate render if missing and permitted.' },
      },
    },
  },
  {
    name: 'citylife_career',
    tags: ['write', 'act'],
    description: 'Read career and dream state, interview for a job, take a gig, practice or attempt a dream.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['summary', 'apply_job', 'gig', 'select_dream', 'practice_dream', 'attempt_dream', 'settle_week'] },
        job_id: { type: 'string', description: 'Job or gig ID from the career summary.' },
        track_id: { type: 'string', description: 'Dream track ID from the career summary.' },
        hours: { type: 'number', description: 'Dream practice hours.' },
        stake: { type: 'number', description: 'Virtual RMB to spend on a breakthrough attempt.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'citylife_bank',
    tags: ['write', 'act'],
    description: 'Read, borrow, or repay a simulated bank loan in virtual RMB.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['summary', 'borrow', 'repay'] },
        amount: { type: 'number', description: 'Virtual RMB to borrow or repay.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'citylife_travel',
    tags: ['write', 'act'],
    description: 'Check simulated trips, resolve a real destination and its weather, or book a virtual round trip.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['summary', 'resolve', 'start'] },
        query: { type: 'string', description: 'Destination city name or preset ID.' },
        mode: { type: 'string', enum: ['train', 'flight'] },
        visit_days: { type: 'integer', minimum: 1, maximum: 3 },
        departure_at: { type: 'string', description: 'Optional future ISO timestamp with timezone offset.' },
      },
      required: ['action'],
    },
  },
];

export const CORE_TOOLS = ['citylife_status','citylife_plan','citylife_adjust','citylife_memory','citylife_photo'];
export const TOOL_SWITCHES = {
  enableTavern: ['city_life_tavern_author','city_life_tavern_invite'],
  enableTrpg: ['city_life_trpg_author','city_life_trpg_invite'],
  enableWallet: ['citylife_wallet'], enableCareer: ['citylife_career'],
  enableBank: ['citylife_bank'], enableTravel: ['citylife_travel'],
  enableOwnerObservation: ['city_life_update_owner_state'],
};
export type ToolPolicy = Partial<Record<keyof typeof TOOL_SWITCHES,boolean>> &
  {toolMountMode?:'slim'|'all', stickerAvailable?:boolean};

export function mountedToolNames(policy:ToolPolicy) {
  if (policy.toolMountMode === 'all') return CITY_LIFE_TOOL_DECLS.map(t => t.name);
  const names = [...CORE_TOOLS];
  for (const key of Object.keys(TOOL_SWITCHES) as (keyof typeof TOOL_SWITCHES)[]) {
    if (policy[key] === true) names.push(...TOOL_SWITCHES[key]);
  }
  if (policy.stickerAvailable) names.push('city_life_send_sticker');
  return names;
}

// Direct callers historically use this as a full handler registry. The World supplies its active policy.
export function bindCityLifeTools(engine: CityLifeEngine, policy:ToolPolicy = {toolMountMode:'all'}): ToolDef[] {
  const tableTool = (app: 'tavern'|'trpg', author: boolean) => careerToolHandler(async args => {
    const data = { ...args };
    if (!author) {
      // Invite sender and author are always the current instance, never model-provided IDs.
      delete data.from_id;
      if (app === 'tavern') data.card_id ??= 'cyber_bartender';
      else data.module_id ??= 'power_outage';
    }
    const res = app === 'tavern'
      ? await engine.runTavernAction(author ? 'author_pet_card' : 'create_invite',data)
      : await engine.runTrpgAction(author ? 'author_pet_module' : 'create_invite',data);
    const { card_id,module_id,invite_id } = res.result as Record<string,unknown>;
    const where = author ? undefined : app === 'trpg'
      ? '主人可在面板「虚拟电脑 → 跑团桌」查看并接受邀请'
      : '主人可在面板「虚拟电脑 → 迷你酒馆」查看并接受邀请';
    return JSON.stringify({ ok:true, card_id,module_id,invite_id,where });
  });
  const byName: Record<string, ToolDef['handler']> = {
    city_life_tavern_author: tableTool('tavern',true),
    city_life_tavern_invite: tableTool('tavern',false),
    city_life_trpg_author: tableTool('trpg',true),
    city_life_trpg_invite: tableTool('trpg',false),
    city_life_update_owner_state: careerToolHandler(async args => {
      const name = [clean(args.location ?? '',24),clean(args.status ?? args.state ?? '',24)].filter(Boolean).join(' · ');
      if (!name) throw Error('请填写主人位置或状态');
      engine.homeAction('owner',{ name });
      return '已更新主人近况';
    }),
    citylife_career: careerToolHandler(async (args) => {
      const jobId = String(args.job_id ?? '');
      switch (args.action) {
        case 'apply_job': return JSON.stringify(await engine.applyJob(jobId));
        case 'gig': return JSON.stringify(await engine.runGig(jobId));
        case 'select_dream': return JSON.stringify(await engine.dreamAction({ action: 'select', trackId: String(args.track_id ?? '') }));
        case 'practice_dream': return JSON.stringify(await engine.dreamAction({ action: 'practice', hours: Number(args.hours ?? 2) }));
        case 'attempt_dream': return JSON.stringify(await engine.dreamAction({ action: 'attempt', stake: Number(args.stake) }));
        case 'settle_week': return JSON.stringify(engine.settleWeek()) ?? '';
        case 'summary': return JSON.stringify(engine.getCareerState());
        default: throw new Error('未知职业操作');
      }
    }),
    citylife_bank: careerToolHandler(async (args) => {
      switch (args.action) {
        case 'borrow': return JSON.stringify(await engine.borrowBank(Number(args.amount)));
        case 'repay': return JSON.stringify(await engine.repayBank(Number(args.amount)));
        case 'summary': {
          const bank = engine.bankSummary();
          return JSON.stringify({ ...bank, due_local: bank.dueAt ? engine.formatLocal(bank.dueAt) : undefined });
        }
        default: throw new Error('未知银行操作');
      }
    }),
    citylife_travel: careerToolHandler(async (args) => {
      const query = String(args.query ?? '');
      switch (args.action) {
        case 'resolve': return JSON.stringify(await engine.resolveDestination(query));
        case 'start': return JSON.stringify(await engine.startTravel({
          query, mode: args.mode === 'train' || args.mode === 'flight' ? args.mode : undefined,
          visitDays: args.visit_days === undefined ? undefined : Number(args.visit_days),
          departureAt: typeof args.departure_at === 'string' ? args.departure_at : undefined,
        }));
        case 'summary': {
          const trips = engine.getStateSnapshot().travelTrips as TravelTrip[];
          const now = new Date();
          const active = trips.filter(t => tripStatus(t, now) !== 'completed');
          const selected = active.length ? active : [...trips].sort((a,b) => b.completedAt.localeCompare(a.completedAt)).slice(0,1);
          return JSON.stringify(selected.map(t => ({
            ...t, status: tripStatus(t, now),
            departure_local: engine.formatLocal(t.departureAt), arrival_local: engine.formatLocal(t.arrivalAt),
            return_local: engine.formatLocal(t.returnAt), estimated_end_local: engine.formatLocal(t.completedAt),
          })));
        }
        default: throw new Error('未知旅行操作');
      }
    }),
    citylife_status: async (args) => {
      await engine.ensureTodayPlan();
      const snap = engine.getStateSnapshot();
      const w = snap.weather as WeatherInfo;
      const cur = snap.active_block as LifeBlock | null;
      const nxt = snap.next_block as LifeBlock | null;
      const wallet = snap.wallet as { balance: number; gifts: GiftItem[] };
      const lines = [
        `城市：${w.city} | 天气：${w.condition} ${w.temp_c}°C（${w.temp_min_c}~${w.temp_max_c}°C）`,
        cur ? `当前日程：${cur.start_at.slice(11, 16)}~${cur.end_at.slice(11, 16)} [${cur.poi_name}] ${cur.activity}（${cur.mood}）` : '当前暂无进行中日程',
        nxt ? `下一站：${nxt.start_at.slice(11, 16)} [${nxt.poi_name}] ${nxt.activity}` : '今日后续暂无新日程',
        `钱包余额：¥${wallet.balance.toFixed(2)} | 未送出礼物：${wallet.gifts.filter((g) => !g.delivered).map(giftLabel).join('、') || '无'}`,
      ];
      const career = engine.getCareerState();
      const bank = engine.bankSummary();
      const daily = snap.dailyLife as {
        funds: {name:string; saved:number; price:number}[];
        wish_goals: {title:string; progress:number; target_amount:number; status:string}[];
      };
      const goals = [
        ...daily.funds.filter(g => g.price).map(g => `${g.name} ${g.saved}/${g.price}`),
        ...daily.wish_goals.filter(g => g.status === 'active').map(g => `${g.title} ${g.progress}/${g.target_amount}`),
      ];
      lines.push(
        `长期事项｜职业：${career.job.name} | 本周待结周薪 ¥${career.pendingWeeklyWage}（周日 20:00 自动结算）`,
        `梦想：${career.dream.name} 第 ${career.dreamTier} 档，已练习 ${career.effort} 小时`,
        `愿望进度：${goals.join('、') || '暂无'} | 本周可推进：${bank.debt ? '优先还贷，' : ''}按时上班攒周薪或接兼职`,
      );
      if (bank.debt > 0) {
        const days = Math.max(1, Math.ceil((Date.now() - Date.parse(bank.dueAt)) / 86400000));
        lines.push(`银行贷款：¥${bank.debt}，到期 ${engine.formatLocal(bank.dueAt)}` +
          (bank.overdue ? `【已逾期 ${days} 天，请尽快还款】` : ''));
      }
      lines.push('状态分工：作息睡眠与饱腹由城市生活维护，情绪与精力由情绪记忆维护（通过生活事件联动）');
      if (args.include_tomorrow && snap.tomorrow_plan) {
        const tm = snap.tomorrow_plan as DailyPlan;
        lines.push(`明日剧本（${tm.date}）：${tm.blocks.map((b) => `${b.start_at.slice(11, 16)} ${b.poi_name}`).join(' → ')}`);
      }
      const peers = (snap.sharedPeers as SharedPeer[]).map((peer) => ({
        id: peer.instanceId, name: peer.characterName, location: peer.currentPoi.name, activity: peer.currentActivity, online: peer.online,
      }));
      lines.push((snap.settings as {enableSharedCity:boolean}).enableSharedCity === false
        ? '同城伙伴：未启用（可在插件设置开启「本机多开同城联动」）'
        : `shared_peers: ${JSON.stringify(peers)}`);
      return lines.join('\n');
    },

    citylife_plan: async (args) => {
      const snap = engine.getStateSnapshot();
      const targetDate = args.day === 'tomorrow' ? String(snap.tomorrow_date) : String(snap.date);
      const withImages = typeof args.with_images === 'boolean' ? args.with_images : undefined;
      const feedback = typeof args.feedback === 'string' ? args.feedback : '';
      const plan = await engine.generatePlan(targetDate, { withImages, feedback });
      const lines = [`已生成 ${plan.date} 剧本（${plan.summary}）：`];
      for (const blk of plan.blocks) {
        lines.push(`- ${blk.start_at.slice(11, 16)}~${blk.end_at.slice(11, 16)} [${blk.poi_name}] ${blk.activity}`);
      }
      if (plan.rendered_images) lines.push(`已同时生成 ${plan.rendered_images} 张 ComfyUI 场景配图。`);
      return lines.join('\n');
    },

    citylife_adjust: async (args) => {
      const poi = String(args.poi_name ?? '').trim();
      const act = String(args.activity ?? '').trim();
      const companions = typeof args.companions==='string' || Array.isArray(args.companions) ? args.companions : undefined;
      const res = engine.adjustTodayFromChat(poi, act, {companions});
      return res.ok ? res.message : { text: res.message, failed: true };
    },

    citylife_wallet: async (args) => {
      const snap = engine.getStateSnapshot();
      const wallet = snap.wallet as { balance: number; daily_allowance: number; gifts: GiftItem[] };
      const action = String(args.action ?? 'summary');
      if (action === 'buy_gift') {
        const item = engine.buyGift(String(args.poi_id ?? ''), String(args.gift_name ?? '城市小礼物'), Number(args.price ?? 25));
        const nextBal = (engine.getStateSnapshot().wallet as { balance: number }).balance;
        return `已在行程中买下礼物「${item.name}」（花费 ¥${item.price.toFixed(2)}），现在余额 ¥${nextBal.toFixed(2)}。`;
      }
      if (action === 'deliver_gift') {
        const gid = String(args.gift_id || wallet.gifts.find((g) => !g.delivered)?.gift_id || '');
        if (!gid) return { text: '背包里目前没有待送出的礼物。', failed: true };
        const delivered = engine.deliverGift(gid);
        return `已标记礼物「${delivered.name}」送出。`;
      }
      const pending = wallet.gifts.filter((g) => !g.delivered).map((g) => `${giftLabel(g)}(${g.gift_id})`);
      return `余额 ¥${wallet.balance.toFixed(2)}（每日零花钱 ¥${wallet.daily_allowance.toFixed(2)}），待送礼物：${pending.join('、') || '无'}`;
    },

    citylife_memory: async (args) => {
      const catRaw = String(args.category ?? 'mood');
      const cat = catRaw === 'location' || catRaw === 'relation' ? catRaw : 'mood';
      const summary = String(args.summary ?? '').trim();
      if (!summary) return { text: '记忆摘要不能为空。', failed: true };
      const saved = engine.recordMemory(cat, summary, String(args.poi_id ?? ''));
      return `已记下一条生活记忆（${saved.category}）：${saved.summary}`;
    },

    city_life_send_sticker: async (args,ctx)=>engine.stickerTool(args,ctx?.round,ctx?.role),
    citylife_photo: async (args): Promise<string | ToolOutcome> => {
      const plan = await engine.ensureTodayPlan();
      const snap = engine.getStateSnapshot();
      const cur = snap.active_block as LifeBlock | null;
      if (!cur) return '当前没有可拍照的日程安排。';
      try {
        const res = await engine.ensureBlockPhoto(plan.date, cur.block_id, { force: args.force_render === true });
        if (!res.ok || !res.file) return res.message;
        const media = engine.getMediaBytes(res.file);
        if (!media) return '场景图片已记录但本地读取失败。';
        return {
          text: `已准备好当前地点【${cur.poi_name}】的生活场景照（${cur.activity}）。`,
          blobs: [{
            bytes: media.bytes,
            mime: media.mime,
            name: res.file,
            fallbackText: `City life photo at ${cur.poi_name}: ${cur.activity}`,
          }, ...engine.referencePhoto(cur.poi_name)],
        };
      } catch (err) {
        return `暂时无法生成 ComfyUI 配图（${err instanceof Error ? err.message : String(err)}），请先用文字聊当下的心情。`;
      }
    },
  };

  const names = mountedToolNames(policy);
  return names.map(name => CITY_LIFE_TOOL_DECLS.find(d => d.name === name)!).map((decl) => ({
    ...decl,
    handler: byName[decl.name],
  }));
}
