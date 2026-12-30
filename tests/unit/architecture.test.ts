import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkClockAndRandomness,
  checkLockFile,
  checkNoShellProcesses,
  checkPackageDependencies,
} from '../../scripts/check-architecture.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

function createTempTree(): string {
  return mkdtempSync(join(tmpdir(), 'takeproof-arch-test-'));
}

describe('architecture checks', () => {
  it('packages respect the allowed dependencies', () => {
    expect(checkPackageDependencies(REPO_ROOT)).toEqual([]);
  });

  it('a forbidden dependency is detected', () => {
    const dir = createTempTree();
    try {
      for (const name of ['contracts', 'i18n', 'bridge', 'core', 'server', 'cli', 'ui']) {
        mkdirSync(join(dir, 'packages', name, 'src'), { recursive: true });
        writeFileSync(
          join(dir, 'packages', name, 'package.json'),
          JSON.stringify({ name: `@takeproof/${name}`, dependencies: {} }),
        );
      }
      // Forbidden: contracts depending on core, and ui importing server
      writeFileSync(
        join(dir, 'packages', 'contracts', 'package.json'),
        JSON.stringify({
          name: '@takeproof/contracts',
          dependencies: { '@takeproof/core': '0.1.0' },
        }),
      );
      writeFileSync(
        join(dir, 'packages', 'ui', 'src', 'bad.ts'),
        `import { x } from '@takeproof/server';\nexport const y = x;\n`,
      );
      const errors = checkPackageDependencies(dir);
      expect(errors.some((e) => e.includes('packages/contracts'))).toBe(true);
      expect(errors.some((e) => e.includes('@takeproof/server'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('no AI library and no telemetry', () => {
    expect(checkLockFile(REPO_ROOT)).toEqual([]);

    // Also verify negative detection on a sample lockfile
    const dir = createTempTree();
    try {
      writeFileSync(
        join(dir, 'package-lock.json'),
        JSON.stringify({
          packages: {
            'node_modules/openai': { version: '1.0.0' },
            'node_modules/@sentry/node': { version: '1.0.0' },
          },
        }),
      );
      const errors = checkLockFile(dir);
      expect(errors.some((e) => e.includes('openai'))).toBe(true);
      expect(errors.some((e) => e.includes('@sentry/node'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('no process is started through a shell', () => {
    expect(checkNoShellProcesses(REPO_ROOT)).toEqual([]);

    const dir = createTempTree();
    try {
      mkdirSync(join(dir, 'packages', 'core', 'src'), { recursive: true });
      writeFileSync(
        join(dir, 'packages', 'core', 'src', 'bad.ts'),
        `import { exec, execSync, spawn } from 'node:child_process';\nexec('ls');\nexecSync('ls');\nspawn('ls', [], { shell: true });\n`,
      );
      const errors = checkNoShellProcesses(dir);
      expect(errors.length).toBeGreaterThanOrEqual(3);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('clock and randomness are injected', () => {
    expect(checkClockAndRandomness(REPO_ROOT)).toEqual([]);

    const dir = createTempTree();
    try {
      mkdirSync(join(dir, 'packages', 'core', 'src'), { recursive: true });
      writeFileSync(
        join(dir, 'packages', 'core', 'src', 'non-deterministic.ts'),
        `export const t = Date.now();\nexport const r = Math.random();\n`,
      );
      const errors = checkClockAndRandomness(dir);
      expect(errors.some((e) => e.includes('Date.now()'))).toBe(true);
      expect(errors.some((e) => e.includes('Math.random()'))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
