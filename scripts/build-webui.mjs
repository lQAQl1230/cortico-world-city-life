/**
 * Bundles `src/webui/client.ts` into `dist/webui.js` and `dist/webui.css`.
 * Resolves esbuild from an explicit override, local dependencies, or Coopanion.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const outdir = `${root}dist`;

async function loadEsbuild() {
  const envPath = process.env.COOPANION_ESBUILD?.trim();
  if (envPath) return import(pathToFileURL(resolve(envPath)).href);
  try {
    return await import('esbuild');
  } catch (error) {
    const bundledPath = join(process.env.COOPANION_ROOT || root, 'node_modules/esbuild/lib/main.js');
    if (existsSync(bundledPath)) return import(pathToFileURL(bundledPath).href);
    throw new Error('esbuild not found; install esbuild or set COOPANION_ESBUILD.', { cause: error });
  }
}

const esbuild = await loadEsbuild();
const result = await esbuild.build({
  entryPoints: [{ in: 'client.ts', out: 'webui' }],
  // Load the panel files directly so the resolver does not scan protected
  // parent directories on managed Windows installations.
  plugins: [{
    name: 'city-life-webui',
    setup(build) {
      build.onResolve({ filter: /^client\.ts$/ }, (args) => {
        if (args.kind === 'entry-point') return { path: 'client.ts', namespace: 'city-life-webui' };
      });
      build.onResolve({ filter: /^\.\/style\.css$/, namespace: 'city-life-webui' }, () => ({
        path: 'style.css', namespace: 'city-life-webui',
      }));
      build.onResolve({ filter: /^\.\/[\w-]+\.ts$/, namespace: 'city-life-webui' }, ({ path }) => ({
        path: path.slice(2), namespace: 'city-life-webui',
      }));
      build.onResolve({ filter: /^\.\/assets\/[\w-]+\.png$/, namespace: 'city-life-webui' }, ({ path }) => ({
        path: path.slice(2), namespace: 'city-life-webui',
      }));
      build.onResolve({ filter: /^\.\/home\/[\w.-]+\.js$/, namespace: 'city-life-webui' }, ({ path }) => ({
        path: path.slice(2), namespace: 'city-life-webui',
      }));
      build.onLoad({ filter: /\.png$/, namespace: 'city-life-webui' }, ({ path }) => ({
        contents: readFileSync(join(root, 'src', 'webui', path)),
        loader: 'dataurl',
      }));
      build.onLoad({ filter: /./, namespace: 'city-life-webui' }, ({ path }) => ({
        contents: readFileSync(join(root, 'src', 'webui', path), 'utf8'),
        loader: path.endsWith('.css') ? 'css' : path.endsWith('.js') ? 'js' : 'ts',
      }));
    },
  }],
  outdir,
  write: false,
  bundle: true,
  format: 'esm',
  target: 'es2022',
  platform: 'browser',
  minify: true,
  sourcemap: true,
  metafile: true,
});

rmSync(outdir, { recursive: true, force: true });
mkdirSync(outdir, { recursive: true });
for (const file of result.outputFiles) writeFileSync(file.path, file.text, 'utf8');

for (const [filePath, info] of Object.entries(result.metafile.outputs)) {
  if (filePath.endsWith('.map')) continue;
  console.log(`${filePath.replace(/\\/g, '/')}  ${(info.bytes / 1024).toFixed(1)} KB`);
}
