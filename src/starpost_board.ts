/**
 * Private Owner StarPost Listening Board (星邮树洞留言板) for Coopanion.
 * 100% local & private: default silent receipt + gentle amber lamp (0 tokens),
 * opt-in companion listening (max 2 replies), wax-sealed future capsules, and explicit memory opt-in.
 */

export const STARPOST_MOOD_TAGS = ['碎碎念', '有点累', '开心事', '小心愿', '漫画留念', '悄悄话'] as const;

export interface StarpostReply {
  reply_id: string;
  speaker: string;
  speaker_name: string;
  text: string;
  sticker: string;
  at: string;
}

export interface StarpostComicRef {
  comic_id: string;
  title: string;
  file: string;
}

export interface StarpostPost {
  post_id: string;
  content: string;
  mood_tag: string;
  lamp_mode: boolean;
  allow_idle_check?: boolean;
  status_note: string;
  unlock_date: string;
  unsealed: boolean;
  pinned: boolean;
  saved_to_memory: boolean;
  comic_ref?: StarpostComicRef | null;
  replies: StarpostReply[];
  created_at: string;
  updated_at: string;
}

export interface StarpostSerializedPost extends StarpostPost {
  is_sealed: boolean;
  content_hidden: boolean;
}

export function isPostSealed(post: StarpostPost, today: string): boolean {
  const unlock = String(post.unlock_date || '').slice(0, 10);
  if (!unlock || post.unsealed) return false;
  return today < unlock;
}

export function serializeStarpost(post: StarpostPost, today: string): StarpostSerializedPost {
  const sealed = isPostSealed(post, today);
  return {
    ...post,
    is_sealed: sealed,
    content_hidden: sealed,
    content: sealed ? '' : post.content,
  };
}

export function buildFallbackStarpostReply(
  petName: string,
  content: string,
  moodTag: string,
  comicRef?: StarpostComicRef | null,
  priorReply?: StarpostReply | null,
): { text: string; sticker: string } {
  const quote = String(content || '').trim().replace(/\s+/g, ' ').slice(0, 18);
  if (comicRef) {
    const title = comicRef.title || '这组四格';
    if (priorReply) {
      return { text: `我也重新翻了一遍《${title}》，那个小表情太可爱了，已经偷偷收进相框啦~`, sticker: '✨ 听见啦' };
    }
    return { text: `《${title}》暖暖的，把今天的小日子画成四格留下来真好呀。`, sticker: '❤️ 陪着你' };
  }
  if (moodTag === '有点累') {
    return {
      text: `看到你写「${quote}」就想先给你倒杯温水。今晚不用急着想通什么，${petName}在这里亮着小灯陪你缓口气。`,
      sticker: '🍵 倒杯热茶',
    };
  }
  return {
    text: `「${quote}」我都认真读完啦。以后不管大事小事都随时放进信箱，${petName}一直都在这里听你说。`,
    sticker: '🤗 抱抱',
  };
}
