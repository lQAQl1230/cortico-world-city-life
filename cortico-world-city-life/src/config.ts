/**
 * Config schema & defaults for `worlds.city-life`.
 * Kept self-contained and free of any user-specific data or credentials.
 */
import type { ConfigGroup } from 'cortico/core/config-schema.ts';
import type { Language } from 'cortico/core/language.ts';
import type { WorldSection } from 'cortico/world.ts';

export const CITY_LIFE_ID = 'city-life';

export type PetAvatarKind = 'cat' | 'whale' | 'star';

export interface CityLifeConfigSection extends WorldSection {
  cityName: string;
  characterName: string;
  petAvatar: PetAvatarKind;
  rainToIndoor: boolean;
  enableComfy: boolean;
  autoFillImages: boolean;
  imageWindowStart: string;
  imageWindowEnd: string;
  comfyUrl: string;
  checkpointName: string;
  engineUrl: string;
}

/** World defaults strictly leave `enabled: false` per Cortico assembly rules. */
export const CITY_LIFE_DEFAULTS: CityLifeConfigSection = {
  enabled: false,
  cityName: '星月市',
  characterName: '小伴',
  petAvatar: 'cat',
  rainToIndoor: true,
  enableComfy: false,
  autoFillImages: false,
  imageWindowStart: '07:00',
  imageWindowEnd: '22:00',
  comfyUrl: 'http://127.0.0.1:8188',
  checkpointName: '',
  engineUrl: '',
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
          'worlds.city-life.cityName': {
            type: 'string',
            title: isZh ? '默认城市名称' : 'City Name',
          },
          'worlds.city-life.characterName': {
            type: 'string',
            title: isZh ? '伙伴显示名称' : 'Companion Name',
          },
          'worlds.city-life.petAvatar': {
            type: 'string',
            title: isZh ? '地图Q版头像' : 'Map Avatar',
            enum: ['cat', 'whale', 'star'],
          },
          'worlds.city-life.rainToIndoor': {
            type: 'boolean',
            title: isZh ? '雨天自动改室内行程' : 'Move Outdoor Plans Indoors on Rain',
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
          'worlds.city-life.checkpointName': {
            type: 'string',
            title: isZh ? '指定大模型文件名（留空自动探测）' : 'Checkpoint Filename (Auto if Empty)',
          },
        },
      },
    },
  ];
}
