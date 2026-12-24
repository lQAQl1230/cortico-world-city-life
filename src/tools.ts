/**
 * Cortico Tool declarations and runtime bindings for `worlds.city-life`.
 */
import type { ToolDef, ToolOutcome } from 'cortico/core/types.ts';
import type { CityLifeEngine, DailyPlan, LifeBlock, WeatherInfo } from './engine.ts';
import type { SharedPeer } from './shared_hub.ts';

function careerToolHandler(handler: ToolDef['handler']): ToolDef['handler'] {
  return async (args, ctx) => {
    try {
      return await handler(args, ctx);
    } catch (error) {
      return { text: error instanceof Error ? error.message : String(error), failed: true };
    }
  };
}

export const CITY_LIFE_TOOL_DECLS: ReadonlyArray<Omit<ToolDef, 'handler'>> = [
  {
    name: 'citylife_status',
    tags: ['read', 'snapshot'],
    description: 'Read current city weather, active schedule, next plan, wallet balance, and local companions.',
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
    description: 'Adjust an unfinished upcoming schedule block in today plan when chatting naturally about going somewhere.',
    parameters: {
      type: 'object',
      properties: {
        poi_name: { type: 'string', description: 'Destination name from the city map or neighborhood.' },
        activity: { type: 'string', description: 'Short natural description of the new plan.' },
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

export function bindCityLifeTools(engine: CityLifeEngine): ToolDef[] {
  const byName: Record<string, ToolDef['handler']> = {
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
        case 'summary': return JSON.stringify(engine.bankSummary());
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
        case 'summary': return JSON.stringify(engine.getStateSnapshot().travelTrips);
        default: throw new Error('未知旅行操作');
      }
    }),
    citylife_status: async (args) => {
      await engine.ensureTodayPlan();
      const snap = engine.getStateSnapshot();
      const w = snap.weather as WeatherInfo;
      const cur = snap.active_block as LifeBlock | null;
      const nxt = snap.next_block as LifeBlock | null;
      const wallet = snap.wallet as { balance: number; gifts: Array<{ name: string; delivered: boolean }> };
      const lines = [
        `城市：${w.city} | 天气：${w.condition} ${w.temp_c}°C（${w.temp_min_c}~${w.temp_max_c}°C）`,
        cur ? `当前日程：${cur.start_at.slice(11, 16)}~${cur.end_at.slice(11, 16)} [${cur.poi_name}] ${cur.activity}（${cur.mood}）` : '当前暂无进行中日程',
        nxt ? `下一站：${nxt.start_at.slice(11, 16)} [${nxt.poi_name}] ${nxt.activity}` : '今日后续暂无新日程',
        `钱包余额：¥${wallet.balance.toFixed(2)} | 未送出礼物：${wallet.gifts.filter((g) => !g.delivered).map((g) => g.name).join('、') || '无'}`,
      ];
      if (args.include_tomorrow && snap.tomorrow_plan) {
        const tm = snap.tomorrow_plan as DailyPlan;
        lines.push(`明日剧本（${tm.date}）：${tm.blocks.map((b) => `${b.start_at.slice(11, 16)} ${b.poi_name}`).join(' → ')}`);
      }
      const peers = (snap.sharedPeers as SharedPeer[]).map((peer) => ({
        name: peer.characterName, location: peer.currentPoi.name, activity: peer.currentActivity, online: peer.online,
      }));
      lines.push(`shared_peers: ${JSON.stringify(peers)}`);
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
      await engine.ensureTodayPlan();
      const poi = String(args.poi_name ?? '').trim();
      const act = String(args.activity ?? '').trim();
      const res = engine.adjustTodayFromChat(poi, act);
      return res.ok ? res.message : { text: res.message, failed: true };
    },

    citylife_wallet: async (args) => {
      const snap = engine.getStateSnapshot();
      const wallet = snap.wallet as { balance: number; daily_allowance: number; gifts: Array<{ gift_id: string; name: string; delivered: boolean }> };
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
      const pending = wallet.gifts.filter((g) => !g.delivered).map((g) => `${g.name}(${g.gift_id})`);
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

  return CITY_LIFE_TOOL_DECLS.map((decl) => ({
    ...decl,
    handler: byName[decl.name],
  }));
}
