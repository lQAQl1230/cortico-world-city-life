/**
 * 本地跑测试用的解析钩子：把 `cortico/<路径>` 映射到 Coopanion 自带框架源码。
 *
 * 扩展在正式运行时由 Coopanion 注册这个映射；单独 `node --test` 时没有，
 * 因此测试会报 `Cannot find package 'cortico'`。用：
 *   node --import ./scripts/cortico-loader.mjs --test tests/*.test.mjs
 *
 * Coopanion 安装位置默认按 Windows 常见路径探测，也可用 COOPANION_ROOT 指定
 * （指向包含 `build/cortico/src` 的目录）。
 */
import * as module from 'node:module';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const CANDIDATES = [
  process.env.COOPANION_ROOT,
  process.env.COOPANION_ESBUILD && resolve(process.env.COOPANION_ESBUILD, '../../../..'),
  process.env.ProgramFiles && join(process.env.ProgramFiles,'Coopanion','resources','app'),
].filter(Boolean);

const prefix = 'cortico/';
const root = CANDIDATES.find((dir) => existsSync(join(dir, 'build', 'cortico', 'src', 'world.ts')));
if (!root) {
  console.error('找不到 Coopanion 框架源码；请设置 COOPANION_ROOT 指向 resources/app。');
  process.exit(1);
}

const srcDir = resolve(root, 'build', 'cortico', 'src');
// Integration tests may be staged one directory below the paired world.
const peer = 'cortico-world-emotion-memory';
const project = fileURLToPath(new URL('../',import.meta.url));
const emotionRoot = [process.env.CITY_EMOTION_ROOT,resolve(project,'..',peer),resolve(project,'../..',peer)]
  .find(dir=>dir && existsSync(join(dir,'src','engine.ts')));
// Node 22.14 only exposes the asynchronous registration API.
if (module.registerHooks) module.registerHooks({
  resolve(specifier, context, next) {
    if (emotionRoot && ['engine','config'].some(name=>specifier==='../../'+peer+'/src/'+name+'.ts')) {
      return next(pathToFileURL(join(emotionRoot,'src',specifier.split('/').at(-1))).href,context);
    }
    if (specifier.startsWith(prefix)) {
      const rel = specifier.slice(prefix.length);
      return next(pathToFileURL(join(srcDir, rel)).href, context);
    }
    return next(specifier, context);
  },
});
else {
  const source = `
    const base = ${JSON.stringify(pathToFileURL(srcDir + '/').href)};
    const paired = ${JSON.stringify(emotionRoot ? pathToFileURL(join(emotionRoot,'src')+'/').href : '')};
    const peer = ${JSON.stringify(peer)};
    export function resolve(specifier,context,next) {
      if (paired && ['engine','config'].some(name=>specifier==='../../'+peer+'/src/'+name+'.ts')) {
        return next(new URL(specifier.split('/').at(-1),paired).href,context);
      }
      return next(specifier.startsWith('cortico/') ? new URL(specifier.slice(8),base).href : specifier,context);
    }
  `;
  module.register('data:text/javascript,'+encodeURIComponent(source),import.meta.url);
}
