import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isPetImageDataUrl, type PetAvatarKind } from './config.ts';
import type { CityPoi } from './presets.ts';
import type { LifeBlock } from './engine.ts';

export type SharedPoi = Pick<CityPoi, 'poi_id' | 'name' | 'category' | 'norm_x' | 'norm_y' | 'is_indoor'>;
type SharedBlock = Pick<LifeBlock, 'block_id' | 'start_at' | 'end_at' | 'poi_name' | 'is_indoor' | 'block_kind' | 'companions' | 'is_owner_outing'>;

export interface SharedFeedItem {
  id: string;
  at: string;
  authorId: string;
  authorName: string;
  text: string;
  kind: 'status' | 'meetup' | 'greet';
}

export interface SharedSnapshot {
  instanceId: string;
  characterName: string;
  cityName: string;
  petAvatar: PetAvatarKind;
  customAvatarDataUrl: string;
  customMapSpriteDataUrl: string;
  updatedAt: string;
  currentPoi: SharedPoi;
  currentActivity: string;
  mood: string;
  activeBlock?: SharedBlock;
  upcomingBlocks: SharedBlock[];
  cityPois?: CityPoi[];
  feed: SharedFeedItem[];
}

export type SharedPeer = SharedSnapshot & { online: boolean };

function validPoi(poi: SharedPoi | undefined): boolean {
  return !!poi && typeof poi.poi_id === 'string' && typeof poi.name === 'string'
    && typeof poi.category === 'string' && typeof poi.is_indoor === 'boolean'
    && Number.isFinite(poi.norm_x) && Number.isFinite(poi.norm_y);
}

function validCityPoi(poi: CityPoi): boolean {
  return validPoi(poi) && Array.isArray(poi.services) && poi.services.every((value) => typeof value === 'string')
    && Array.isArray(poi.gift_candidates) && poi.gift_candidates.every((value) => typeof value === 'string')
    && Number.isFinite(poi.price_min) && Number.isFinite(poi.price_max);
}

export class SharedCityHub {
  readonly instanceId: string;

  constructor(private readonly root: string, dataDir: string) {
    const path = resolve(dataDir);
    const identity = process.platform === 'win32' ? path.toLowerCase() : path;
    this.instanceId = 'inst-' + createHash('sha1').update(identity).digest('hex').slice(0, 12);
  }

  private peersDir(room: string): string {
    return join(this.root, room, 'peers');
  }

  withdraw(room: string): void {
    try {
      rmSync(join(this.peersDir(room), this.instanceId + '.json'), { force: true });
    } catch {
      // An inaccessible snapshot will age out on its own.
    }
  }

  publish(room: string, snapshot: SharedSnapshot): void {
    const dir = this.peersDir(room);
    const path = join(dir, this.instanceId + '.json');
    const temporary = path + '.' + randomUUID() + '.tmp';
    try {
      mkdirSync(dir, { recursive: true });
      writeFileSync(temporary, JSON.stringify(snapshot), { encoding: 'utf8', flag: 'wx' });
      renameSync(temporary, path);
    } catch {
      try { rmSync(temporary, { force: true }); } catch { /* Ignore failed cleanup. */ }
    }
  }

  read(room: string, now: Date): SharedPeer[] {
    const dir = this.peersDir(room);
    const peers: SharedPeer[] = [];
    try {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (!entry.isFile() || !/^inst-[a-f0-9]{12}\.json$/.test(entry.name)) continue;
        if (entry.name === this.instanceId + '.json') continue;
        try {
          const peer = JSON.parse(readFileSync(join(dir, entry.name), 'utf8')) as SharedSnapshot;
          const age = now.getTime() - Date.parse(peer.updatedAt);
          if (entry.name !== peer.instanceId + '.json' || !Number.isFinite(age) || age < 0 || age > 86_400_000
            || typeof peer.characterName !== 'string' || typeof peer.cityName !== 'string'
            || typeof peer.currentActivity !== 'string' || !validPoi(peer.currentPoi)) continue;
          peers.push({
            ...peer,
            customAvatarDataUrl: isPetImageDataUrl(peer.customAvatarDataUrl) ? peer.customAvatarDataUrl : '',
            customMapSpriteDataUrl: isPetImageDataUrl(peer.customMapSpriteDataUrl) ? peer.customMapSpriteDataUrl : '',
            cityPois: Array.isArray(peer.cityPois) ? peer.cityPois.filter(validCityPoi) : undefined,
            feed: Array.isArray(peer.feed) ? peer.feed.filter((item) =>
              item && item.authorId === peer.instanceId && typeof item.id === 'string'
              && typeof item.text === 'string' && Number.isFinite(Date.parse(item.at))
              && ['status', 'greet', 'meetup'].includes(item.kind),
            ).slice(0, 15).map((item) => ({ ...item, authorName: peer.characterName })) : [],
            online: age <= 600_000,
          });
        } catch {
          // A single malformed or disappearing peer must not affect the room.
        }
      }
    } catch {
      // The room may not exist yet or the shared directory may be unavailable.
    }
    return peers.sort((a, b) => Number(b.online) - Number(a.online) || b.updatedAt.localeCompare(a.updatedAt));
  }
}
