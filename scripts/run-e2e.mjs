import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';

const e2eDir = resolve(process.cwd(), 'tests/e2e');
const configPath = resolve(process.cwd(), 'playwright.config.ts');

function hasE2eSpecs(dir) {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = resolve(dir, entry.name);
    if (entry.isDirectory()) {
      if (hasE2eSpecs(full)) return true;
    } else if (entry.name.endsWith('.spec.ts')) {
      return true;
    }
  }
  return false;
}

if (!existsSync(configPath) || !hasE2eSpecs(e2eDir)) {
  console.log('No E2E specs present yet; passing cleanly.');
  process.exit(0);
}

const pwCli = resolve(process.cwd(), 'node_modules/@playwright/test/cli.js');
const extraArgs = process.argv.slice(2);
const child = spawn(process.execPath, [pwCli, 'test', '-c', configPath, ...extraArgs], {
  cwd: process.cwd(),
  env: process.env,
  stdio: 'inherit',
});

child.on('error', (err) => {
  console.error(`Failed to start Playwright E2E tests: ${err.message}`);
  process.exit(1);
});

child.on('close', (code) => {
  process.exit(code ?? 1);
});
