import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CityLifeWorld, CITY_LIFE_DEFAULTS } from '../src/index.ts';

test('同一天的同一偶遇合并并在重载后保留', async () => {
  const dataDir = await mkdtemp(join(tmpdir(), 'citylife-memory-'));

  try {
    const createWorld = () => new CityLifeWorld({
      dataDir,
      cfg: { ...CITY_LIFE_DEFAULTS, enabled: true },
      persist() {},
      timezone: 'Asia/Shanghai',
    });

    const world = createWorld();
    const first = '在温暖小窝偶遇了同城的熙多多';
    const second = '在温暖小窝偶遇熙多多';
    const moodBefore = structuredClone(world.engine.getStateSnapshot().mood);

    for (const summary of [first, second, first, second]) {
      world.engine.recordMemory('relation', summary, 'home');
    }

    const verifyEncounter = (currentWorld) => {
      const memories = currentWorld.engine.getStateSnapshot().memories;
      const encounters = memories.filter(
        (memory) => memory.summary === first || memory.summary === second,
      );

      assert.equal(encounters.length, 1);
      assert.equal(encounters[0].occurrences, 4);

      const prompt = currentWorld.envPromptVars()['citylife.memories'];
      const displayed = [first, second].reduce(
        (count, summary) => count + String(prompt).split(summary).length - 1,
        0,
      );
      assert.equal(displayed, 1);
    };

    verifyEncounter(world);
    assert.deepEqual(world.engine.getStateSnapshot().mood, moodBefore);

    const reloaded = createWorld();
    verifyEncounter(reloaded);
    assert.deepEqual(reloaded.engine.getStateSnapshot().mood, moodBefore);

    reloaded.engine.recordMemory('relation', '在温暖小窝偶遇了同城的另一位伙伴', 'home');
    reloaded.engine.recordMemory('relation', '在城市广场偶遇了同城的熙多多', 'square');
    reloaded.engine.recordMemory('relation', '在温暖小窝拜访了同城的熙多多', 'home');

    const memories = reloaded.engine.getStateSnapshot().memories;
    for (const summary of [
      '在温暖小窝偶遇了同城的另一位伙伴',
      '在城市广场偶遇了同城的熙多多',
      '在温暖小窝拜访了同城的熙多多',
    ]) {
      assert.equal(memories.filter((memory) => memory.summary === summary).length, 1);
    }

    verifyEncounter(reloaded);
    assert.deepEqual(reloaded.engine.getStateSnapshot().mood, moodBefore);
  } finally {
    await rm(dataDir, { recursive: true, force: true });
  }
});