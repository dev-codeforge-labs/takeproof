import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SessionStore,
  discoverProject,
  generate,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import type { AuthMode } from '../support/demo-app.js';
import { startDemoApp } from '../support/demo-app.js';
import { useFixture } from '../support/fixtures.js';

describe('session restore integration', () => {
  it('each storage type starts signed in', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const modes: AuthMode[] = ['cookie', 'localStorage', 'sessionStorage'];

      for (const mode of modes) {
        writeFileSync(
          join(fix.testsDir, `auth-${mode}.pw.ts`),
          `import { expect, test } from '@playwright/test';
test('starts signed in with ${mode}', { tag: ['@TMA-800'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=${mode}');
  await expect(page.locator('#welcome')).toContainText('Welcome, authenticated user');
});
`,
          'utf8',
        );

        const project = discoverProject(fix.testsDir);
        const active = await startSessionLogin({
          project,
          store,
          name: `sess-${mode}`,
          url: `${fix.demoApp.url}/login?mode=${mode}`,
          testDriver: async ({ evaluateInPage }) => {
            await evaluateInPage(`
              await page.getByRole('button', { name: 'Sign in' }).click();
              await page.locator('#welcome').waitFor({ state: 'visible' });
            `);
            return 'confirm';
          },
        });
        await active.confirm();

        const outDir = join(fix.rootDir, `delivery-${mode}`);
        const res = await generate(
          {
            testsDir: fix.testsDir,
            outputDir: outDir,
            grep: `starts signed in with ${mode}`,
            sessionName: `sess-${mode}`,
            slowMo: 0,
          },
          {},
          {
            locations,
            env: { DEMO_APP_URL: fix.demoApp.url },
          },
        );
        expect(res.exitCode, JSON.stringify(res.failures)).toBe(0);
        expect(res.counts.passed).toBe(1);
      }
    } finally {
      await fix.cleanup();
    }
  });

  it('sessionStorage is not written on another origin or after signing out', async () => {
    const fix = await useFixture('basic-esm');
    const otherApp = await startDemoApp();
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      const active = await startSessionLogin({
        project,
        store,
        name: 'ss-strict',
        url: `${fix.demoApp.url}/login?mode=sessionStorage`,
        testDriver: async ({ evaluateInPage }) => {
          await evaluateInPage(`
            await page.getByRole('button', { name: 'Sign in' }).click();
            await page.locator('#welcome').waitFor({ state: 'visible' });
          `);
          return 'confirm';
        },
      });
      await active.confirm();

      writeFileSync(
        join(fix.testsDir, 'ss-rules.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('respects origin and sign-out', { tag: ['@TMA-801'] }, async ({ page }) => {
  // 1. Starts signed in on own origin
  await page.goto('/dashboard?mode=sessionStorage');
  await expect(page.locator('#welcome')).toBeVisible();

  // 2. Visiting another origin must NOT receive sessionStorage
  await page.goto(${JSON.stringify(otherApp.url)});
  const leakedOnOtherOrigin = await page.evaluate(() => sessionStorage.getItem('tp_demo_token'));
  expect(leakedOnOtherOrigin).toBeNull();

  // 3. Returning to own origin and signing out must stay signed out after reload
  await page.goto('/dashboard?mode=sessionStorage');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.waitForURL('**/login?mode=sessionStorage');
  const afterSignout = await page.evaluate(() => sessionStorage.getItem('tp_demo_token'));
  expect(afterSignout).toBeNull();
});
`,
        'utf8',
      );

      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery-ss'),
          grep: 'respects origin and sign-out',
          sessionName: 'ss-strict',
          slowMo: 0,
        },
        {},
        {
          locations,
          env: { DEMO_APP_URL: fix.demoApp.url },
        },
      );
      expect(res.exitCode, JSON.stringify(res.failures)).toBe(0);
    } finally {
      await otherApp.close();
      await fix.cleanup();
    }
  });

  it('without sessionStorage nothing is wrapped', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      // Cookie-only session (hasSessionStorage === false)
      const active = await startSessionLogin({
        project,
        store,
        name: 'cookie-only',
        url: `${fix.demoApp.url}/login?mode=cookie`,
        testDriver: async ({ evaluateInPage }) => {
          await evaluateInPage(`
            await page.getByRole('button', { name: 'Sign in' }).click();
            await page.locator('#welcome').waitFor({ state: 'visible' });
          `);
          return 'confirm';
        },
      });
      await active.confirm();

      writeFileSync(
        join(fix.testsDir, 'unwrap-check.pw.ts'),
        `import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
test('verifies playwright-core is not wrapped', { tag: ['@TMA-802'] }, async ({ page }) => {
  const req = createRequire(import.meta.url);
  const pwCore = req('playwright-core');
  expect(pwCore[Symbol.for('takeproof.sessionWrapInstalled')]).toBeUndefined();
  await page.goto('/dashboard?mode=cookie');
  await expect(page.locator('#welcome')).toBeVisible();
});
`,
        'utf8',
      );

      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery-unwrap'),
          grep: 'verifies playwright-core is not wrapped',
          sessionName: 'cookie-only',
          slowMo: 0,
        },
        {},
        {
          locations,
          env: { DEMO_APP_URL: fix.demoApp.url },
        },
      );
      expect(res.exitCode, JSON.stringify(res.failures)).toBe(0);
      // Verify no private session temp dir lingers
      expect(existsSync(join(locations.workingBaseDir, '.session'))).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });
});
