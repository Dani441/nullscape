// Bundles the server (and the shared package it imports) into a single ESM file.
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
import { buildInfo } from '../../scripts/buildinfo.mjs';

const shared = fileURLToPath(new URL('../shared/src', import.meta.url));

await build({
  entryPoints: [fileURLToPath(new URL('./src/index.ts', import.meta.url))],
  outfile: fileURLToPath(new URL('./dist/server.js', import.meta.url)),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node20',
  sourcemap: true,
  packages: 'external',
  alias: { '@shared': shared },
  define: { __BUILD__: JSON.stringify(buildInfo()) },
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" },
  logLevel: 'info',
});
