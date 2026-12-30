import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES } from '@takeproof/contracts';
import { generate, resolveDataLocations } from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture, type FixtureContext } from '../support/fixtures.js';

function runGenerate(fix: FixtureContext, extra: { grep?: string } = {}) {
  return generate(
    { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'delivery'), slowMo: 0, ...extra },
    {},
    {
      locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      env: {
        DEMO_APP_URL: fix.demoApp.url,
        LOGIN_STATE_FILE: join(fix.rootDir, 'login-state.json'),
      },
    },
  );
}

describe('a run whose preparation fails is never reported as finished well (SPEC 10)', () => {
  it('a failed login project gives code 1, names the failure and publishes nothing', async () => {
    const fix = await useFixture('login-setup');
    try {
      writeFileSync(
        join(fix.testsDir, 'setup.pw.ts'),
        `import { test } from '@playwright/test';
test('authenticate via login page', async () => {
  throw new Error('login is broken');
});
`,
        'utf8',
      );
      const res = await runGenerate(fix);

      expect(res.exitCode).toBe(EXIT_CODES.FAILURE);
      expect(res.failures.map((f) => f.title)).toEqual(['authenticate via login page']);
      expect(res.failures[0]!.diagnosis.originalMessage).toContain('login is broken');
      // Login projects stay out of the counts and of the delivery folder (FR-17)
      expect(res.counts.total).toBe(0);
      expect(readdirSync(join(fix.rootDir, 'delivery'))).toEqual([]);
    } finally {
      await fix.cleanup();
    }
  });

  it('a login project that passes on a retry is not a failure', async () => {
    const fix = await useFixture('login-setup');
    try {
      const config = join(fix.projectDir, 'playwright.config.ts');
      writeFileSync(
        config,
        `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  retries: 1,
  projects: [
    { name: 'setup', testMatch: /setup\\.pw\\.ts/ },
    { name: 'authenticated', dependencies: ['setup'], testIgnore: /setup\\.pw\\.ts/ },
  ],
});
`,
        'utf8',
      );
      writeFileSync(
        join(fix.testsDir, 'setup.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('flaky login', async ({}, testInfo) => { expect(testInfo.retry).toBe(1); });
`,
        'utf8',
      );
      writeFileSync(
        join(fix.testsDir, 'dashboard.pw.ts'),
        `import { test } from '@playwright/test';
test('plain', { tag: ['@TMA-1'] }, async () => {});
`,
        'utf8',
      );
      const res = await runGenerate(fix);
      expect(res.failures).toEqual([]);
      expect(res.exitCode).toBe(EXIT_CODES.OK);
      expect(res.runnerError).toBeUndefined();
    } finally {
      await fix.cleanup();
    }
  });

  it('a global setup failure is an environment error and not an empty success', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.projectDir, 'global.setup.ts'),
        `export default async () => { throw new Error('database is down'); };\n`,
        'utf8',
      );
      writeFileSync(
        join(fix.projectDir, 'playwright.config.ts'),
        `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  globalSetup: './global.setup.ts',
});
`,
        'utf8',
      );
      await expect(runGenerate(fix)).rejects.toMatchObject({
        code: 'WEBSERVER_OR_SETUP_FAILED',
        params: { reason: expect.stringContaining('database is down') as unknown },
      });
      expect(existsSync(join(fix.rootDir, 'delivery'))).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });

  it('an error outside the tests gives code 1 and is shown in the chosen language', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.projectDir, 'global.teardown.ts'),
        `export default async () => { throw new Error('teardown exploded'); };\n`,
        'utf8',
      );
      writeFileSync(
        join(fix.projectDir, 'playwright.config.ts'),
        `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  globalTeardown: './global.teardown.ts',
});
`,
        'utf8',
      );
      writeFileSync(
        join(fix.testsDir, 'invoices.pw.ts'),
        `import { test } from '@playwright/test';
test('plain', { tag: ['@TMA-1'] }, async () => {});
`,
        'utf8',
      );

      const outputs = await Promise.all(
        (['en', 'es'] as const).map(async (lang) => {
          const out: string[] = [];
          const code = await runCli(
            [
              ...['node', 'takeproof', '--lang', lang, 'generate', '--tests', fix.testsDir],
              ...['--output', join(fix.rootDir, `delivery-${lang}`), '--slow-mo', '0'],
            ],
            {
              io: { stdout: (t: string) => out.push(t), stderr: () => {} },
              env: {
                ...process.env,
                TAKEPROOF_HOME: join(fix.takeproofHome, lang),
                DEMO_APP_URL: fix.demoApp.url,
              },
            },
          );
          return { code, text: out.join('') };
        }),
      );
      for (const { code, text } of outputs) {
        expect(code).toBe(EXIT_CODES.FAILURE);
        expect(text).toContain('teardown exploded');
      }
      expect(outputs[0]!.text).toContain('Playwright reported an error outside the tests');
      expect(outputs[1]!.text).toContain('Playwright comunicó un error ajeno a las pruebas');
    } finally {
      await fix.cleanup();
    }
  });
});
