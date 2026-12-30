/**
 * Config schema & defaults for `worlds.city-life`.
 * Kept self-contained and free of any user-specific data or credentials.
 */
import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { Language } from 'cortico/core/language.ts';
import type { WorldSection } from 'cortico/world.ts';

export const CITY_LIFE_ID = 'city-life';

export type PetAvatarKind = 'cat' | 'whale' | 'star' | 'mang' | 'custom';

export function safeSharedRoomId(value: unknown): string {
  const room = typeof value === 'string'
    ? value.trim().toLowerCase().replace(/[^\p{L}\p{N}_-]/gu, '').slice(0, 32).replace(/[\uD800-\uDBFF]$/, '')
    : '';
  return !room || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/.test(room) ? 'default' : room;
}

export function isPetImageDataUrl(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 320000 &&
    (value === '' || /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+(?![\s\S])/.test(value));
}

export interface CityLifeConfigSection extends WorldSection {
  toolMountMode?: 'slim' | 'all';
  amapJsKey?: string;
  amapJsSecurityCode?: string;
  baiduAk?: string;
  homeRadiusM?: number;
  blurPublicCoords?: boolean;
  sendDualRealPlacePhoto?: boolean;
  enableDailyLife: boolean;
  enableHealth: boolean;
  enableSocial: boolean;
  cityName: string;
  enableSharedCity: boolean;
  sharedRoomId: string;
  characterName: string;
  petAvatar: PetAvatarKind;
  customAvatarDataUrl: string;
  customMapSpriteDataUrl: string;
  rainToIndoor: boolean;
  enableComfy: boolean;
  autoFillImages: boolean;
  imageWindowStart: string;
  imageWindowEnd: string;
  comfyUrl: string;
  comfyRoot?: string;
  checkpointName: string;
  imageBackend: 'comfy' | 'cloud';
  cloudImageApiBase: string;
  cloudImageApiKey: string;
  cloudImageModel: string;
  cloudImageSize: string;
  cloudImageUseRef: boolean;
  dailyImageQuota: number;
  weeklyComicQuota: number;
  enableCompositionDiversity: boolean;
  engineUrl: string;
  enableAiAutonomy: boolean;
  emotionEngineUrl: string;
}

/** World defaults strictly leave `enabled: false` per Cortico assembly rules. */
export const CITY_LIFE_DEFAULTS: CityLifeConfigSection = {
  enabled: false,
  toolMountMode: 'slim',
  amapJsKey: "",
  amapJsSecurityCode: "",
  baiduAk: "",
  homeRadiusM: 500,
  blurPublicCoords: true,
  sendDualRealPlacePhoto: true,
  enableDailyLife: true,
  enableHealth: false,
  enableSocial: false,
  cityName: '星月市',
  enableSharedCity: true,
  sharedRoomId: 'default',
  characterName: '小伴',
  petAvatar: 'cat',
  customAvatarDataUrl: '',
  customMapSpriteDataUrl: '',
  rainToIndoor: true,
  enableComfy: false,
  autoFillImages: false,
  imageWindowStart: '07:00',
  imageWindowEnd: '22:00',
  comfyUrl: 'http://127.0.0.1:8188',
  comfyRoot: '',
  checkpointName: '',
  imageBackend: 'comfy',
  cloudImageApiBase: '',
  cloudImageApiKey: '',
  cloudImageModel: 'gpt-image-1',
  cloudImageSize: '1024x1024',
  cloudImageUseRef: false,
  dailyImageQuota: 2,
  weeklyComicQuota: 2,
  enableCompositionDiversity: true,
  engineUrl: '',
  enableAiAutonomy: true,
  emotionEngineUrl: '',
};

export function cityLifeConfigGroups(language: Language = 'zh'): ConfigGroup[] {
  const isZh = language === 'zh' || language === 'zh-Hant';
  return [
    {
      id: 'world:city-life:basic',
      owner: `world:${CITY_LIFE_ID}`,
      schema: {
        type: 'object',
        title: isZh ? '城市生活基础设置' : 'City Life Basics',
        description: isZh
          ? '设定所在城市、桌宠称呼、雨天改排与默认头像外观。'
          : 'Configure city name, pet display name, avatar style, and weather rules.',
        properties: {
          'worlds.city-life.toolMountMode': { type: 'string', title: isZh ? '工具挂载模式' : 'Tool mount mode', enum: ['slim','all'] },
          'worlds.city-life.amapJsKey': { type: 'string', title: isZh ? '高德 JS Key' : 'amapJsKey' },
          'worlds.city-life.amapJsSecurityCode': { type: 'string', title: isZh ? '高德安全码' : 'amapJsSecurityCode' },
          'worlds.city-life.baiduAk': { type: 'string', title: isZh ? '百度 AK' : 'baiduAk' },
          'worlds.city-life.homeRadiusM': { type: 'number', title: isZh ? '常居半径（米）' : 'homeRadiusM' },
          'worlds.city-life.blurPublicCoords': { type: 'boolean', title: isZh ? '公开坐标模糊化' : 'blurPublicCoords' },
          'worlds.city-life.sendDualRealPlacePhoto': { type: 'boolean', title: isZh ? '同时发送同名地点实景图' : 'sendDualRealPlacePhoto' },
          'worlds.city-life.cityName': {
            type: 'string',
            title: isZh ? '默认城市名称' : 'City Name',
          },
          'worlds.city-life.enableDailyLife': {
            type: 'boolean',
            title: isZh ? '启用日常生活' : 'Enable Daily Life',
            default: true,
          },
          'worlds.city-life.enableHealth': {
            type: 'boolean',
            title: isZh ? '启用健康功能' : 'Enable Health',
            default: false,
          },
          'worlds.city-life.enableSocial': {
            type: 'boolean',
            title: isZh ? '启用社交功能' : 'Enable Social',
            default: false,
          },
          'worlds.city-life.enableSharedCity': {
            type: 'boolean',
            title: isZh ? '启用本机多开同城联动' : 'Enable Local Shared City',
            default: true,
          },
          'worlds.city-life.sharedRoomId': {
            type: 'string',
            title: isZh ? '同城共享房间名（多开填同一名称即同城）' : 'Shared City Room Name',
            default: 'default',
          },
          'worlds.city-life.characterName': {
            type: 'string',
            title: isZh ? '伙伴显示名称' : 'Companion Name',
          },
          'worlds.city-life.petAvatar': {
            type: 'string',
            title: isZh ? '地图Q版头像' : 'Map Avatar',
            enum: ['cat', 'whale', 'star', 'mang', 'custom'],
          },
          'worlds.city-life.customAvatarDataUrl': {
            type: 'string',
            title: isZh ? '自定义头像' : 'Custom Avatar',
            description: isZh ? '在城市生活面板导入头像图片。' : 'Import an avatar in the City Life panel.',
            default: '',
          },
          'worlds.city-life.customMapSpriteDataUrl': {
            type: 'string',
            title: isZh ? '自定义地图立绘（选填）' : 'Custom Map Sprite (Optional)',
            description: isZh ? '在城市生活面板导入地图立绘。' : 'Import a map sprite in the City Life panel.',
            default: '',
          },
          'worlds.city-life.rainToIndoor': {
            type: 'boolean',
            title: isZh ? '雨天自动改室内行程' : 'Move Outdoor Plans Indoors on Rain',
          },
          'worlds.city-life.enableAiAutonomy': {
            type: 'boolean',
            title: isZh ? '启用自主生活决策' : 'Enable Autonomous Life Decisions',
          },
          'worlds.city-life.emotionEngineUrl': {
            type: 'string',
            title: isZh ? '情绪引擎地址（选填）' : 'Emotion Engine URL (Optional)',
            description: isZh ? '本地情绪记忆会自动连接。' : 'Local Emotion Memory connects automatically.',
          },
          'worlds.city-life.engineUrl': {
            type: 'string',
            title: isZh ? '外部共享引擎地址（选填）' : 'External Engine URL (Optional)',
            description: isZh
              ? '留空即独立运行；如需联动已有外部服务可填写如 http://127.0.0.1:8765。'
              : 'Leave empty for standalone mode, or set e.g. http://127.0.0.1:8765.',
          },
        },
      },
    },
    {
      id: 'world:city-life:comfy',
      owner: `world:${CITY_LIFE_ID}`,
      schema: {
        type: 'object',
        title: isZh ? 'ComfyUI 场景配图（按需自选）' : 'ComfyUI Scene Rendering (Optional)',
        description: isZh
          ? '默认关闭；没有安装 ComfyUI 时无需开启，不影响文字生活与交互地图使用。'
          : 'Disabled by default; leave off if local ComfyUI is not used.',
        properties: {
          'worlds.city-life.enableComfy': {
            type: 'boolean',
            title: isZh ? '启用 ComfyUI 场景配图调用' : 'Enable ComfyUI Scene Rendering',
          },
          'worlds.city-life.autoFillImages': {
            type: 'boolean',
            title: isZh ? '允许白天缺图时立刻补画' : 'Auto-render Missing Photos During Daytime',
          },
          'worlds.city-life.imageWindowStart': {
            type: 'string',
            title: isZh ? '生图时段开始（HH:MM）' : 'Render Window Start (HH:MM)',
          },
          'worlds.city-life.imageWindowEnd': {
            type: 'string',
            title: isZh ? '生图时段结束（HH:MM）' : 'Render Window End (HH:MM)',
          },
          'worlds.city-life.comfyUrl': {
            type: 'string',
            title: isZh ? 'ComfyUI 地址' : 'ComfyUI URL',
          },
          'worlds.city-life.comfyRoot': {
            type:'string',title:isZh?'ComfyUI 根目录（可选，离线发现 LoRA）':'ComfyUI root for optional offline LoRA discovery',
          },
          'worlds.city-life.checkpointName': {
            type: 'string',
            title: isZh ? '指定大模型文件名（留空自动探测）' : 'Checkpoint Filename (Auto if Empty)',
          },
          'worlds.city-life.imageBackend': {
            type: 'string',
            title: isZh ? '生图后端（本地 ComfyUI / 云端 OpenAI 兼容）' : 'Image Backend',
            enum: ['comfy', 'cloud'],
          },
          'worlds.city-life.cloudImageApiBase': {
            type: 'string',
            title: isZh ? '云端生图 API Base（如 https://api.openai.com/v1）' : 'Cloud Image API Base',
          },
          'worlds.city-life.cloudImageApiKey': {
            type: 'string',
            title: isZh ? '云端生图 API Key（仅本地保存，不回传面板）' : 'Cloud Image API Key',
          },
          'worlds.city-life.cloudImageModel': {
            type: 'string',
            title: isZh ? '云端生图模型名（如 gpt-image-1）' : 'Cloud Image Model',
          },
          'worlds.city-life.cloudImageSize': {
            type: 'string',
            title: isZh ? '云端生图尺寸（如 1024x1024）' : 'Cloud Image Size',
          },
          'worlds.city-life.cloudImageUseRef': {
            type: 'boolean',
            title: isZh ? '允许向云端上传参考图（默认关闭）' : 'Upload Reference Image to Cloud (Opt-in)',
          },
          'worlds.city-life.dailyImageQuota': {
            type: 'number',
            title: isZh ? '每日日常配图上限（0 不限）' : 'Daily Image Quota (0 unlimited)',
          },
          'worlds.city-life.weeklyComicQuota': {
            type: 'number',
            title: isZh ? '每周四格漫画上限（0–7 篇）' : 'Weekly Comic Quota (0-7)',
          },
          'worlds.city-life.enableCompositionDiversity': {
            type: 'boolean',
            title: isZh ? '启用四维防同质化构图' : 'Enable 4D Composition Diversity',
          },
        },
      },
    },
  ];
}
