/**
 * Dual-backend image generation (Local ComfyUI + Cloud OpenAI-compatible),
 * per-character daily & weekly comic quotas, 4D anti-homogenization composition,
 * and Four-Panel Memory Comic studio for Coopanion.
 */

export type ImageBackendKind = 'comfy' | 'cloud';
export type ComicLayout = '2x2' | '1x4';
export type ComicMode = 'four_panel' | 'cloud_direct';

export interface Composition4D {
  shot: string;
  angle: string;
  pose: string;
  lighting: string;
  signature: string;
  prompt: string;
}

export interface QuotaEntry {
  token: string;
  source_id: string;
  status: 'reserved' | 'committed';
  ts: number;
  asset_id?: string;
}

export interface ComicPanel {
  panel_index: number;
  beat: string;
  caption: string;
  visual_prompt_en: string;
  shot: string;
  angle: string;
  status: 'pending' | 'rendered' | 'failed';
  image_file: string;
  backend: string;
  error: string;
}

export interface ComicRecord {
  comic_id: string;
  source_type: 'verified_event' | 'custom_note';
  source_event_id: string;
  date: string;
  title: string;
  summary: string;
  poi_name: string;
  mood: string;
  layout: ComicLayout;
  mode: ComicMode;
  backend: ImageBackendKind;
  status: 'draft' | 'partial' | 'rendered' | 'failed';
  quota_charged: boolean;
  panels: ComicPanel[];
  direct_file: string;
  shared: boolean;
  share_targets: string[];
  shared_note?: string;
  created_at: string;
  updated_at: string;
}

export interface ImageStudioState {
  recentCompositions: string[];
  quotaLedger: Record<string, QuotaEntry[]>;
  comics: ComicRecord[];
}

export function createEmptyImageStudioState(): ImageStudioState {
  return { recentCompositions: [], quotaLedger: {}, comics: [] };
}

export function clampQuota(val: unknown, fallback: number, maxVal: number): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(maxVal, Math.floor(n)));
}

export function sanitizeSecretError(msg: unknown, secret = ''): string {
  let text = String(msg ?? '生图失败').trim();
  if (secret) text = text.split(secret).join('[REDACTED]');
  text = text.replace(/(sk-[A-Za-z0-9_\-]{6,}|Bearer\s+\S+)/gi, '[REDACTED]');
  return text.slice(0, 200);
}

const RESERVE_TTL_MS = 600_000;

export function quotaPeriodKey(dateStr: string, kind: 'daily' | 'comic'): string {
  const clean = String(dateStr || '').slice(0, 10);
  if (kind === 'daily') return `daily:${clean}`;
  const parts = clean.split('-').map(Number);
  const dt = new Date(Date.UTC(parts[0] || 2026, (parts[1] || 1) - 1, parts[2] || 1));
  const dayNum = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((dt.getTime() - yearStart.getTime()) / 86400000) + 1) / 7);
  return `comic:${dt.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function reserveQuota(
  studio: ImageStudioState,
  dateStr: string,
  kind: 'daily' | 'comic',
  limit: number,
  sourceId: string,
): { ok: boolean; token: string; message: string } {
  const key = quotaPeriodKey(dateStr, kind);
  const now = Date.now();
  const list = (studio.quotaLedger[key] ?? []).filter(
    (e) => e.status === 'committed' || (now - e.ts) < RESERVE_TTL_MS,
  );
  studio.quotaLedger[key] = list;
  if (limit <= 0) {
    return { ok: false, token: '', message: kind === 'comic' ? '本周漫画上限已设为 0' : '今日配图上限已设为 0' };
  }
  if (list.length >= limit) {
    return { ok: false, token: '', message: kind === 'comic' ? `本周漫画额度已满（${list.length}/${limit}）` : `今日配图额度已满（${list.length}/${limit}）` };
  }
  const token = `q_${now}_${Math.random().toString(36).slice(2, 8)}`;
  list.push({ token, source_id: sourceId, status: 'reserved', ts: now });
  return { ok: true, token, message: 'ok' };
}

export function commitQuota(studio: ImageStudioState, dateStr: string, kind: 'daily' | 'comic', token: string, assetId = ''): void {
  const key = quotaPeriodKey(dateStr, kind);
  const list = studio.quotaLedger[key] ?? [];
  const found = list.find((e) => e.token === token);
  if (found) {
    found.status = 'committed';
    found.asset_id = assetId;
    found.ts = Date.now();
  } else {
    list.push({ token, source_id: assetId, status: 'committed', ts: Date.now(), asset_id: assetId });
  }
  studio.quotaLedger[key] = list;
}

export function releaseQuota(studio: ImageStudioState, dateStr: string, kind: 'daily' | 'comic', token: string): void {
  const key = quotaPeriodKey(dateStr, kind);
  const list = studio.quotaLedger[key];
  if (!list) return;
  studio.quotaLedger[key] = list.filter((e) => !(e.token === token && e.status === 'reserved'));
}

const SHOTS: Array<[string, string]> = [
  ['close_up', 'close-up portrait framing, expressive face detail'],
  ['medium_shot', 'medium waist-up candid shot, natural depth of field'],
  ['wide_shot', 'wide environmental shot, rich architectural and city depth'],
  ['over_shoulder', 'over-the-shoulder perspective looking into the scene'],
];
const ANGLES: Array<[string, string]> = [
  ['eye_level', 'eye-level candid camera'],
  ['three_quarter', 'three-quarter side angle view'],
  ['slight_low', 'slight low-angle cinematic framing'],
  ['high_angle', 'gentle high-angle tabletop or street view'],
];
const POSES: Array<[string, string]> = [
  ['candid_glance', 'looking slightly off-camera with natural expression'],
  ['in_motion', 'mid-action natural posture, lively candid gesture'],
  ['relaxed_lean', 'resting comfortably near window or table'],
  ['curious_focus', 'focused hands-on interaction with surroundings'],
];
const LIGHTINGS: Array<[string, string]> = [
  ['morning_crisp', 'crisp morning sunlight with soft diagonal shadows'],
  ['warm_afternoon', 'golden afternoon light filtering naturally'],
  ['sunset_amber', 'warm sunset rim light, rich amber highlights'],
  ['cozy_lamp', 'warm indoor ambient lamp glow, gentle bokeh'],
  ['rainy_diffuse', 'cool overcast diffuse daylight, subtle reflections'],
];

export function pickComposition4D(
  studio: ImageStudioState,
  opts: { isIndoor?: boolean; isRain?: boolean; hour?: number; seedHint?: string },
): Composition4D {
  const recent = new Set((studio.recentCompositions ?? []).slice(-12));
  const hour = Number.isFinite(opts.hour) ? Number(opts.hour) : 14;
  const validLights = LIGHTINGS.filter(([k]) => {
    if (opts.isRain && !opts.isIndoor && (k === 'morning_crisp' || k === 'sunset_amber')) return false;
    if (hour >= 19 || hour < 6) return k === 'cozy_lamp' || k === 'rainy_diffuse';
    if (hour < 11 && k === 'sunset_amber') return false;
    return true;
  });
  const lights = validLights.length ? validLights : LIGHTINGS;

  const pool: Composition4D[] = [];
  for (const [s, sp] of SHOTS) {
    for (const [a, ap] of ANGLES) {
      if (s === 'close_up' && a === 'high_angle') continue;
      if (s === 'over_shoulder' && a === 'slight_low') continue;
      for (const [p, pp] of POSES) {
        if (s === 'over_shoulder' && p === 'candid_glance') continue;
        for (const [l, lp] of lights) {
          const signature = `${s}|${a}|${p}|${l}`;
          pool.push({ shot: s, angle: a, pose: p, lighting: l, signature, prompt: [sp, ap, pp, lp].join(', ') });
        }
      }
    }
  }
  const fresh = pool.filter((c) => !recent.has(c.signature));
  const candidates = fresh.length ? fresh : pool;
  let hash = 0;
  const seedStr = `${opts.seedHint || ''}:${studio.recentCompositions.length}`;
  for (let i = 0; i < seedStr.length; i += 1) hash = ((hash * 31) + seedStr.charCodeAt(i)) >>> 0;
  return candidates[hash % candidates.length]!;
}

export function recordComposition4D(studio: ImageStudioState, comp: Composition4D): void {
  const list = studio.recentCompositions ?? [];
  list.push(comp.signature);
  studio.recentCompositions = list.slice(-12);
}

const AVATAR_APPEARANCE: Record<string, string> = {
  cat: 'anime girl with blue-purple gradient long hair, cute cat ears, hair buns, heterochromia red and yellow eyes',
  whale: 'anime girl with deep blue long hair and cyan tips, whale fin hair ornaments, thin round glasses, blue eyes',
  star: 'anime girl with very long lavender-white hair, curved silver dragon horns, purple eyes, white lavender dress',
  mang: 'anime girl with long wavy orange hair, warm amber eyes, sunburst flower hair ornament, cream dress',
  custom: 'expressive anime companion girl in stylish everyday attire',
};

export function detectImageExt(bytes: Uint8Array): '.png' | '.jpg' | '.webp' | '' {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return '.png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
    bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50
  ) return '.webp';
  return '';
}

export function buildCloudNaturalPrompt(opts: {
  avatar: string;
  scene: string;
  outfit?: string;
  weather?: string;
  compositionPrompt?: string;
  isMeetup?: boolean;
  extra?: string;
}): string {
  const stripLora = (s: string) => s.replace(/<lora:[^>]+>/gi, '').replace(/\s+/g, ' ').trim();
  const base = AVATAR_APPEARANCE[opts.avatar] ?? AVATAR_APPEARANCE.custom;
  const subj = opts.isMeetup ? `${base} together with a friend, warm candid interaction` : base;
  return [
    `Vibrant cel-shaded anime daily-life illustration of ${subj}.`,
    opts.outfit ? `Wearing ${stripLora(opts.outfit)}.` : '',
    `Scene: ${stripLora(opts.scene)}.`,
    opts.compositionPrompt ? `Composition: ${opts.compositionPrompt}.` : '',
    opts.weather ? `Weather atmosphere: ${opts.weather}.` : '',
    opts.extra ?? '',
    'Crisp clean lineart, natural expressive colors, strictly no text, no letters, no watermark.',
  ].filter(Boolean).join(' ');
}

export interface CloudImageOptions {
  apiBase: string;
  apiKey: string;
  model: string;
  size: string;
  prompt: string;
  useRef?: boolean;
  refBytes?: Uint8Array | null;
  fetchFn?: typeof fetch;
}

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

function isSafeDownloadUrl(rawUrl: string, apiBase: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.username || u.password) return false;
    const baseUrl = new URL(apiBase);
    if (u.protocol !== 'https:' && !(u.protocol === 'http:' && u.hostname === baseUrl.hostname)) return false;
    const host = u.hostname.toLowerCase();
    if (host === baseUrl.hostname.toLowerCase()) return true;
    if (host === 'localhost' || host === '::1' || host === '[::1]') return false;
    if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return false;
    if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false;
    return true;
  } catch {
    return false;
  }
}

export async function generateCloudImage(
  opts: CloudImageOptions,
): Promise<{ ok: boolean; bytes?: Uint8Array; ext?: '.png' | '.jpg' | '.webp'; model: string; error?: string }> {
  const base = opts.apiBase.trim().replace(/\/+$/, '');
  const key = opts.apiKey.trim();
  const model = opts.model.trim() || 'gpt-image-1';
  const size = opts.size.trim() || '1024x1024';
  const doFetch = opts.fetchFn ?? fetch;

  if (!base || !/^https?:\/\//i.test(base)) {
    return { ok: false, model, error: '云端生图 API 地址无效（须以 http:// 或 https:// 开头）' };
  }
  if (!key) return { ok: false, model, error: '未配置云端生图 API Key' };

  const parseImageResp = async (resp: Response): Promise<{ ok: boolean; bytes?: Uint8Array; ext?: '.png' | '.jpg' | '.webp'; error?: string }> => {
    const rawText = await resp.text();
    if (!resp.ok) return { ok: false, error: sanitizeSecretError(`云端接口返回 ${resp.status}: ${rawText}`, key) };
    let data: { data?: Array<{ b64_json?: string; url?: string }> };
    try {
      data = JSON.parse(rawText);
    } catch {
      return { ok: false, error: '云端生图返回了无效 JSON' };
    }
    const item = data?.data?.[0];
    let bytes: Uint8Array | null = null;
    if (item?.b64_json) {
      bytes = new Uint8Array(Buffer.from(item.b64_json, 'base64'));
    } else if (item?.url) {
      if (!isSafeDownloadUrl(item.url, base)) {
        return { ok: false, error: '云端返回的图片下载地址未通过安全校验（拒绝内网/非授权目标）' };
      }
      const imgResp = await doFetch(item.url, { redirect: 'error', signal: AbortSignal.timeout(30_000) });
      if (!imgResp.ok) return { ok: false, error: `下载云端生图结果失败 (${imgResp.status})` };
      bytes = new Uint8Array(await imgResp.arrayBuffer());
    }
    if (!bytes || !bytes.length) return { ok: false, error: '云端生图未返回有效图片数据' };
    if (bytes.length > MAX_IMAGE_BYTES) return { ok: false, error: '云端返回图片超过 15MB 限制' };
    const ext = detectImageExt(bytes);
    if (!ext) return { ok: false, error: '云端返回内容不是有效的 PNG/JPEG/WebP 图片' };
    return { ok: true, bytes, ext };
  };

  try {
    if (opts.useRef && opts.refBytes && opts.refBytes.length > 0) {
      const form = new FormData();
      form.append('model', model);
      form.append('prompt', opts.prompt);
      form.append('size', size);
      form.append('image', new Blob([new Uint8Array(opts.refBytes)], { type: 'image/png' }), 'reference.png');
      const editResp = await doFetch(`${base}/images/edits`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}` },
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(90_000),
      });
      if (![404, 405, 501].includes(editResp.status)) {
        const parsed = await parseImageResp(editResp);
        return { ...parsed, model };
      }
    }

    const genResp = await doFetch(`${base}/images/generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, prompt: opts.prompt, size, n: 1 }),
      redirect: 'error',
      signal: AbortSignal.timeout(90_000),
    });
    const parsed = await parseImageResp(genResp);
    return { ...parsed, model };
  } catch (err) {
    return { ok: false, model, error: sanitizeSecretError(err instanceof Error ? err.message : err, key) };
  }
}

export function cleanComicPositiveTags(raw: string): string {
  return String(raw || '')
    .replace(/\b(4-?koma|comic|manga|panels?|split[\s_-]?screen|multiple views|no text|no speech bubbles?|no letters|no watermark)\b/gi, '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
}

export function buildDefaultComicPanels(summary: string, poiName: string, sceneHint: string, mood: string): ComicPanel[] {
  const place = String(poiName || '城市一角').replace(/[（(].*?[）)]/g, '').trim().slice(0, 8) || '城市一角';
  const text = `${poiName} ${summary}`;
  const baseEn = cleanComicPositiveTags(sceneHint || 'cozy city daily scene, soft natural daylight');

  let beats: Array<[string, string, string, string, string]>;
  if (/剪辑|上班|办公|写代码|工作/.test(text)) {
    beats = [
      ['起', 'wide_shot', 'eye_level', `${baseEn}, wide shot, sitting in chair, bright energetic smile, raising one hand cheerfully, morning light`, `今天在${place}开工，干劲满满！`],
      ['承', 'medium_shot', 'three_quarter', `${baseEn}, medium shot, leaning forward toward screen, hands on keyboard, focused eyes, coffee cup on desk`, '这段进度怎么越做越长呀…'],
      ['转', 'close_up', 'slight_low', `${baseEn}, close-up portrait, shocked panicked expression, wide eyes, sweatdrop, both hands on cheeks`, '糟了！刚才好像忘了按保存？！'],
      ['合', 'medium_shot', 'eye_level', `${baseEn}, upper body, relieved cheerful smile, stretching arms up, warm golden afternoon light`, '还好有自动保存，松了一口气~'],
    ];
  } else if (/奶茶|咖啡|甜品|猫咖|饮品/.test(text)) {
    beats = [
      ['起', 'wide_shot', 'eye_level', `${baseEn}, wide shot, cozy cafe interior, cheerful smile, looking at menu, warm daylight`, `终于打卡${place}，先点最爱的！`],
      ['承', 'medium_shot', 'three_quarter', `${baseEn}, medium shot, holding iced drink cup with both hands, sparkling eyes`, '哇这杯颜值好高，先拍一张~'],
      ['转', 'close_up', 'slight_low', `${baseEn}, close-up portrait, cute surprised flustered expression, blushing, puffy cheeks`, '哎呀冰块太冰啦，冻到牙齿了！'],
      ['合', 'medium_shot', 'eye_level', `${baseEn}, upper body, gentle relaxed smile, resting chin on hand by window, cozy bokeh`, `慢悠悠喝完，心情${mood || '超开心'}~`],
    ];
  } else {
    beats = [
      ['起', 'wide_shot', 'eye_level', `${baseEn}, wide shot, walking cheerfully, lively happy smile, bright daylight`, `出门来到${place}，天气真好！`],
      ['承', 'medium_shot', 'three_quarter', `${baseEn}, medium shot, three-quarter view, pointing forward excitedly, sparkling eyes`, '咦？前面那个角落看起来好有趣~'],
      ['转', 'close_up', 'slight_low', `${baseEn}, close-up portrait, delighted surprised expression, wide sparkling eyes, hands near chin`, '哇塞，居然遇上这么可爱的小惊喜！'],
      ['合', 'medium_shot', 'eye_level', `${baseEn}, upper body, warm satisfied smile, peace sign, golden hour rim light`, `收进回忆里，今天心情${mood || '超棒'}！`],
    ];
  }
  return beats.map(([beat, shot, angle, promptEn, caption], idx) => ({
    panel_index: idx,
    beat,
    caption: caption.slice(0, 32),
    visual_prompt_en: cleanComicPositiveTags(promptEn),
    shot,
    angle,
    status: 'pending',
    image_file: '',
    backend: '',
    error: '',
  }));
}
