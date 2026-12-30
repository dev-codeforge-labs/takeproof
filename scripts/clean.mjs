import { rmSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const targets = [
  'packages/contracts/dist',
  'packages/contracts/tsconfig.tsbuildinfo',
  'packages/i18n/dist',
  'packages/i18n/tsconfig.tsbuildinfo',
  'packages/bridge/dist',
  'packages/bridge/tsconfig.tsbuildinfo',
  'packages/core/dist',
  'packages/core/tsconfig.tsbuildinfo',
  'packages/server/dist',
  'packages/server/tsconfig.tsbuildinfo',
  'packages/cli/dist',
  'packages/cli/tsconfig.tsbuildinfo',
  'packages/ui/dist',
  'packages/ui/.angular',
  'dist',
];

for (const rel of targets) {
  const full = resolve(process.cwd(), rel);
  if (existsSync(full)) {
    rmSync(full, { recursive: true, force: true });
  }
}
