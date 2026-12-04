/**
 * 发布前编码自检：所有文本文件必须是干净的 UTF-8，JSON 必须能解析。
 *
 * 背景：Windows 上部分编辑器/打包工具默认按 GBK 读写，中文会被写成
 * 二次编码造成的乱码；装进 Coopanion 后列表里很难看，
 * 而且作者本地往往看不出来。这个脚本把问题挡在发布之前。
 *
 * 用法：node scripts/check-encoding.mjs [目录...]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const targets = process.argv.slice(2).length ? process.argv.slice(2) : [root];

const TEXT_EXT = new Set([
  '.ts', '.js', '.mjs', '.cjs', '.json', '.css', '.html', '.md', '.txt', '.yaml', '.yml',
]);
const SKIP_DIR = new Set(['node_modules', '.git', '.pnpm-store']);

/** 典型的 UTF-8 被按 GBK 解码后再存成 UTF-8 的痕迹。 */
// 用码点写，避免脚本自身被这条规则误判。
const MOJIBAKE = [
  '\u9369\u5ea1\u7af6', // 「城市」被按 GBK 解码后的样子
  '\u9422\u71b8\u693f', // 「生活」
  '\u9286\u612c',       // 「【」开头的常见乱码
];

const problems = [];
let scanned = 0;

function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      walk(full);
      continue;
    }
    if (!TEXT_EXT.has(extname(name).toLowerCase())) continue;
    check(full);
  }
}

function check(file) {
  scanned += 1;
  const raw = readFileSync(file);
  const rel = relative(root, file) || file;

  if (raw.length >= 3 && raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf) {
    problems.push(`${rel}: 带 UTF-8 BOM（JSON 解析会失败，请保存为无 BOM）`);
    return;
  }

  let text;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  } catch {
    problems.push(`${rel}: 不是合法 UTF-8（很可能是 GBK 保存的）`);
    return;
  }

  for (const marker of MOJIBAKE) {
    if (text.includes(marker)) {
      problems.push(`${rel}: 含乱码片段「${marker}」，请用 UTF-8 重新保存`);
      break;
    }
  }

  if (extname(file).toLowerCase() === '.json') {
    try {
      JSON.parse(text);
    } catch (err) {
      problems.push(`${rel}: JSON 解析失败（${err instanceof Error ? err.message : String(err)}）`);
    }
  }
}

for (const target of targets) {
  const st = statSync(target);
  if (st.isDirectory()) walk(target);
  else check(target);
}

if (problems.length) {
  console.error(`编码自检未通过（扫描 ${scanned} 个文件）：`);
  for (const p of problems) console.error(`  ✗ ${p}`);
  process.exit(1);
}

console.log(`编码自检通过：${scanned} 个文本文件均为 UTF-8。`);
