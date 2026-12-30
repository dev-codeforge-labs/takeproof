import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const ngBin = resolve(process.cwd(), 'node_modules/@angular/cli/bin/ng.js');
const uiDir = resolve(process.cwd(), 'packages/ui');
const args = process.argv.slice(2);

const child = spawn(process.execPath, [ngBin, ...args], {
  cwd: uiDir,
  env: { ...process.env, NG_CLI_ANALYTICS: 'false' },
  stdio: 'inherit',
});

child.on('error', (err) => {
  console.error(`Failed to run Angular CLI: ${err.message}`);
  process.exit(1);
});

child.on('close', (code) => {
  process.exit(code ?? 1);
});
