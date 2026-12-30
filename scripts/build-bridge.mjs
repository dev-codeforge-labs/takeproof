import { build } from 'esbuild';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const bridgeDir = resolve(process.cwd(), 'packages/bridge');
const outDir = resolve(bridgeDir, 'dist');
if (!existsSync(outDir)) {
  mkdirSync(outDir, { recursive: true });
}

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  sourcemap: false,
  external: ['node:*'],
  logLevel: 'warning',
};

await Promise.all([
  build({
    ...common,
    entryPoints: [resolve(bridgeDir, 'src/bundle-entry.ts')],
    outfile: resolve(outDir, 'bridge.cjs'),
  }),
  build({
    ...common,
    entryPoints: [resolve(bridgeDir, 'src/reporter.ts')],
    outfile: resolve(outDir, 'reporter.cjs'),
  }),
  build({
    ...common,
    entryPoints: [resolve(bridgeDir, 'src/base-url-reporter.ts')],
    outfile: resolve(outDir, 'base-url-reporter.cjs'),
  }),
  build({
    ...common,
    entryPoints: [resolve(bridgeDir, 'src/login-helper.ts')],
    outfile: resolve(outDir, 'login-helper.cjs'),
  }),
  build({
    ...common,
    entryPoints: [resolve(bridgeDir, 'src/session-check-helper.ts')],
    outfile: resolve(outDir, 'session-check-helper.cjs'),
  }),
]);
