/**
 * Generic starter city map, transport modes, and daily owner schedule templates.
 * Free of any private coordinates, API keys, or personal data.
 */

export type PoiCategory =
  | 'home'
  | 'metro'
  | 'bus_stop'
  | 'park'
  | 'mall'
  | 'food_street'
  | 'campus'
  | 'other';

export interface CityPoi {
  poi_id: string;
  name: string;
  category: PoiCategory;
  norm_x: number;
  norm_y: number;
  is_indoor: boolean;
  services: string[];
  price_min: number;
  price_max: number;
  gift_candidates: string[];
}

export interface CityMapData {
  city_name: string;
  center_lat: number;
  center_lon: number;
  home_poi_id: string;
  pois: CityPoi[];
}

export interface TransportMode {
  id: string;
  name: string;
  enabled: boolean;
  speed_kmh: number;
  max_walk_km: number;
  cost: number;
  rain_available: boolean;
}

export interface OwnerSlot {
  start: string;
  end: string;
  status: 'work' | 'free' | 'rest';
  poi_id: string;
}

export interface OwnerSchedule {
  weekday: OwnerSlot[];
  weekend: OwnerSlot[];
  today: OwnerSlot[];
}

export function createDefaultCityMap(cityName = '星月市'): CityMapData {
  return {
    city_name: cityName || '星月市',
    center_lat: 31.2304,
    center_lon: 121.4737,
    home_poi_id: 'home-1',
    pois: [
      {
        poi_id: 'home-1',
        name: '温暖小窝',
        category: 'home',
        norm_x: 500,
        norm_y: 495,
        is_indoor: true,
        services: ['休息', '做饭', '桌面发呆'],
        price_min: 0,
        price_max: 0,
        gift_candidates: ['小夜灯'],
      },
      {
        poi_id: 'metro-1',
        name: '晨曦地铁站',
        category: 'metro',
        norm_x: 410,
        norm_y: 350,
        is_indoor: true,
        services: ['轨交通勤'],
        price_min: 2,
        price_max: 6,
        gift_candidates: [],
      },
      {
        poi_id: 'bus-1',
        name: '林荫公交站',
        category: 'bus_stop',
        norm_x: 590,
        norm_y: 420,
        is_indoor: false,
        services: ['市区公交'],
        price_min: 2,
        price_max: 2,
        gift_candidates: [],
      },
      {
        poi_id: 'park-1',
        name: '南湖公园',
        category: 'park',
        norm_x: 295,
        norm_y: 590,
        is_indoor: false,
        services: ['散步', '晒太阳', '长椅发呆'],
        price_min: 0,
        price_max: 15,
        gift_candidates: ['银杏书签', '拍立得风景片'],
      },
      {
        poi_id: 'mall-1',
        name: '中心生活广场',
        category: 'mall',
        norm_x: 685,
        norm_y: 330,
        is_indoor: true,
        services: ['逛街', '饮品', '文具手账'],
        price_min: 18,
        price_max: 95,
        gift_candidates: ['毛绒挂件', '手账贴纸包', '香薰蜡烛'],
      },
      {
        poi_id: 'food-1',
        name: '晚风小吃街',
        category: 'food_street',
        norm_x: 720,
        norm_y: 660,
        is_indoor: false,
        services: ['糖水', '夜宵', '烤红薯'],
        price_min: 10,
        price_max: 45,
        gift_candidates: ['手作焦糖布丁', '桂花米糕礼盒'],
      },
      {
        poi_id: 'campus-1',
        name: '市民文化学院',
        category: 'campus',
        norm_x: 340,
        norm_y: 255,
        is_indoor: true,
        services: ['自习', '讲座', '图书馆'],
        price_min: 0,
        price_max: 20,
        gift_candidates: ['纪念帆布袋', '城市明信片'],
      },
      {
        poi_id: 'book-1',
        name: '青禾独立书屋',
        category: 'other',
        norm_x: 545,
        norm_y: 645,
        is_indoor: true,
        services: ['阅读', '咖啡', '盖章明信片'],
        price_min: 15,
        price_max: 58,
        gift_candidates: ['手绘书签', '帆布零钱包'],
      },
      {
        poi_id: 'cafe-1',
        name: '云朵角落咖啡店',
        category: 'other',
        norm_x: 390,
        norm_y: 470,
        is_indoor: true,
        services: ['手冲咖啡', '甜品', '安静写日记'],
        price_min: 22,
        price_max: 60,
        gift_candidates: ['挂耳咖啡礼盒', '小熊饼干罐'],
      },
    ],
  };
}

export function createDefaultTransports(): TransportMode[] {
  return [
    { id: 'walk', name: '步行', enabled: true, speed_kmh: 5, max_walk_km: 1.8, cost: 0, rain_available: false },
    { id: 'bike', name: '共享单车', enabled: true, speed_kmh: 14, max_walk_km: 5, cost: 1.5, rain_available: false },
    { id: 'bus', name: '公交车', enabled: true, speed_kmh: 22, max_walk_km: 15, cost: 2, rain_available: true },
    { id: 'metro', name: '地铁', enabled: true, speed_kmh: 38, max_walk_km: 30, cost: 4, rain_available: true },
    { id: 'taxi', name: '打车', enabled: true, speed_kmh: 34, max_walk_km: 50, cost: 16, rain_available: true },
  ];
}

export function createDefaultOwnerSchedule(): OwnerSchedule {
  return {
    weekday: [
      { start: '00:00', end: '07:30', status: 'rest', poi_id: 'home-1' },
      { start: '09:00', end: '18:00', status: 'work', poi_id: '' },
      { start: '19:30', end: '23:00', status: 'free', poi_id: 'home-1' },
      { start: '23:00', end: '24:00', status: 'rest', poi_id: 'home-1' },
    ],
    weekend: [
      { start: '00:00', end: '09:00', status: 'rest', poi_id: 'home-1' },
      { start: '09:00', end: '23:30', status: 'free', poi_id: '' },
      { start: '23:30', end: '24:00', status: 'rest', poi_id: 'home-1' },
    ],
    today: [],
  };
}
