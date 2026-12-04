/**
 * 在本地跑单元测试。
 *
 * 测试会 import 扩展源码，而源码用 `cortico/...` 引用 Coopanion 框架；
 * 单独 node --test 找不到这个包，所以这里先定位 Coopanion 安装目录，
 * 用 tsx（Coopanion 自带）加解析钩子再启动测试。
 *
 * Coopanion 位置：COOPANION_ROOT，或常见安装路径自动探测。
 * 找不到时仍会尝试直接跑（纯 JS 环境下可能失败并给出提示）。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const candidates = [
  process.env.COOPANION_ROOT,
  'F:\\Coopanion\\app\\resources\\app',
  'C:\\Program Files\\Coopanion\\resources\\app',
  '/Applications/Coopanion.app/Contents/Resources/app',
].filter(Boolean);

const coopRoot = candidates.find((dir) => existsSync(join(dir, 'build', 'cortico', 'src', 'world.ts')));
const args = [];

if (coopRoot) {
  const tsxLoader = join(coopRoot, 'node_modules', 'tsx', 'dist', 'loader.mjs');
  if (existsSync(tsxLoader)) args.push('--import', pathToFileURL(tsxLoader).href);
  else console.warn('提示：没找到 tsx，TypeScript 语法可能无法加载。');
} else {
  console.warn('提示：没找到 Coopanion；设置 COOPANION_ROOT 后重试可加载框架源码。');
}
args.push('--import', './scripts/cortico-loader.mjs', '--test');

const testsDir = join(root, 'tests');
const testFiles = existsSync(testsDir)
  ? readdirSync(testsDir).filter((name) => name.endsWith('.test.mjs')).map((name) => `tests/${name}`)
  : [];
if (!testFiles.length) {
  console.error('没有找到 tests/*.test.mjs');
  process.exit(1);
}
args.push(...testFiles);

console.log(`> node ${args.join(' ')}`);
const child = spawnSync(process.execPath, args, {
  cwd: resolve(root),
  stdio: 'inherit',
  env: { ...process.env, COOPANION_ROOT: coopRoot ?? process.env.COOPANION_ROOT ?? '' },
});
process.exit(child.status ?? 1);
