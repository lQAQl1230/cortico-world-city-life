/**
 * Bundles `src/webui/client.ts` into `dist/webui.js` and `dist/webui.css`.
 * Resolves `esbuild` from local dependencies or `COOPANION_ESBUILD`.
 */
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL('../', import.meta.url));
const outdir = `${root}dist`;

function loadEsbuild() {
  try {
    return require('esbuild');
  } catch {
    const envPath = process.env.COOPANION_ESBUILD?.trim();
    if (envPath && existsSync(envPath)) return require(envPath);
    throw new Error('esbuild not found; install esbuild or set COOPANION_ESBUILD.');
  }
}

const esbuild = loadEsbuild();
rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });

const result = await esbuild.build({
  entryPoints: [{ in: `${root}src/webui/client.ts`, out: 'webui' }],
  outdir,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  metafile: true,
});

for (const [filePath, info] of Object.entries(result.metafile.outputs)) {
  if (filePath.endsWith('.map')) continue;
  console.log(`${filePath.replace(/\\/g, '/')}  ${(info.bytes / 1024).toFixed(1)} KB`);
}
