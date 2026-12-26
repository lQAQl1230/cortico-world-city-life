import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CITY_LIFE_DEFAULTS } from '../src/config.ts';
import { CityLifeEngine } from '../src/engine.ts';

test('Private StarPost listening board: silent default, max 2 listeners, wax-sealed capsule, explicit memory, and restart persistence', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'coop-starpost-'));
  try {
    const cfg = { ...CITY_LIFE_DEFAULTS, enabled: true, characterName: '芒' };
    const eng = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });

    // 1. Default silent post with warm lamp on '有点累'
    const res = await eng.runStarpostAction('post', { content: '今天加班到好晚，眼睛发酸', mood_tag: '有点累' });
    assert.equal(res.ok, true);
    const pid = res.post.post_id;
    assert.equal(res.post.lamp_mode, true);
    assert.equal(res.post.replies.length, 0);
    assert.equal(res.post.saved_to_memory, false);

    // 2. Invite up to 2 distinct listeners; duplicate & 3rd rejected
    const r1 = await eng.runStarpostAction('invite_reply', { post_id: pid, speaker_id: 'self', speaker_name: '芒' });
    assert.equal(r1.post.replies.length, 1);
    await assert.rejects(() => eng.runStarpostAction('invite_reply', { post_id: pid, speaker_id: 'self', speaker_name: '芒' }));
    const r2 = await eng.runStarpostAction('invite_reply', { post_id: pid, speaker_id: 'peer_lan', speaker_name: '澜' });
    assert.equal(r2.post.replies.length, 2);
    await assert.rejects(() => eng.runStarpostAction('invite_reply', { post_id: pid, speaker_id: 'peer_gpt', speaker_name: '龙娘' }));

    // 3. Explicit save_memory + owner follow-up + pin
    const mRes = await eng.runStarpostAction('save_memory', { post_id: pid });
    assert.equal(mRes.post.saved_to_memory, true);
    await eng.runStarpostAction('owner_reply', { post_id: pid, text: '好暖呀谢谢你们' });
    await eng.runStarpostAction('pin', { post_id: pid });

    // 4. Wax-sealed future capsule hides content before unlock_date
    const cap = await eng.runStarpostAction('post', { content: '明年去海边看日出', mood_tag: '小心愿', unlock_date: '2099-01-01' });
    assert.equal(cap.post.is_sealed, true);
    assert.equal(cap.post.content, '');
    await assert.rejects(() => eng.runStarpostAction('unseal', { post_id: cap.post.post_id }));

    // 5. Restart persistence + idle autonomous single-line check (awake daytime, capped 1/day)
    const eng2 = new CityLifeEngine(dir, () => cfg, 'Asia/Shanghai', { sharedHubDir: join(dir, 'hub') });
    const snap = eng2.getStateSnapshot();
    assert.equal(snap.starpost_board.posts.length, 2);
    assert.equal(snap.starpost_board.posts[0].pinned, true);

    await eng2.runStarpostAction('post', { content: '晒了会儿太阳很舒服', mood_tag: '开心事', allow_idle_check: true });
    const nextDay = new Date(snap.date + 'T14:30:00+08:00');
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    assert.equal(eng2.checkStarpostOnIdle(nextDay), true);
    assert.equal(eng2.checkStarpostOnIdle(nextDay), false); // Capped 1/day
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
