import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES, TakeproofError } from '@takeproof/contracts';
import {
  SessionStore,
  discoverProject,
  generate,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import { startDemoApp } from '../support/demo-app.js';
import { useFixture } from '../support/fixtures.js';

describe('session check integration', () => {
  it('an expired session gives code 2 before running a test', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      const active = await startSessionLogin({
        project,
        store,
        name: 'expiring-user',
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

      // Invalidate sessions on the server before generate starts
      fix.demoApp.invalidateSessions();

      // Add a test that would throw a marker error if executed
      let caught: unknown;
      try {
        await generate(
          {
            testsDir: fix.testsDir,
            outputDir: join(fix.rootDir, 'delivery-exp'),
            sessionName: 'expiring-user',
            slowMo: 0,
          },
          {},
          {
            locations,
            env: { DEMO_APP_URL: fix.demoApp.url },
          },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TakeproofError);
      expect((caught as TakeproofError).code).toBe('SESSION_EXPIRED');
      expect((caught as TakeproofError).exitCode).toBe(EXIT_CODES.USAGE_OR_ENV);
    } finally {
      await fix.cleanup();
    }
  });

  it('a different origin is refused', async () => {
    const fix = await useFixture('basic-esm');
    const otherApp = await startDemoApp();
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      const active = await startSessionLogin({
        project,
        store,
        name: 'other-origin-user',
        url: `${otherApp.url}/login?mode=cookie`,
        testDriver: async ({ evaluateInPage }) => {
          await evaluateInPage(`
            await page.getByRole('button', { name: 'Sign in' }).click();
            await page.locator('#welcome').waitFor({ state: 'visible' });
          `);
          return 'confirm';
        },
      });
      await active.confirm();

      let caught: unknown;
      try {
        await generate(
          {
            testsDir: fix.testsDir,
            outputDir: join(fix.rootDir, 'delivery-mismatch'),
            sessionName: 'other-origin-user',
            slowMo: 0,
          },
          {},
          {
            locations,
            env: { DEMO_APP_URL: fix.demoApp.url },
          },
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TakeproofError);
      expect((caught as TakeproofError).code).toBe('SESSION_ORIGIN_MISMATCH');
      expect((caught as TakeproofError).exitCode).toBe(EXIT_CODES.USAGE_OR_ENV);
    } finally {
      await otherApp.close();
      await fix.cleanup();
    }
  });

  it('a session lost halfway is diagnosed as session', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      const active = await startSessionLogin({
        project,
        store,
        name: 'midrun-loss',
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
        join(fix.testsDir, 'midrun.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('loses session halfway', { tag: ['@TMA-805'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=cookie');
  await expect(page.locator('#welcome')).toBeVisible();
  // Wait briefly so the test harness invalidates the session on the server
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('#welcome')).toBeVisible({ timeout: 800 });
});
`,
        'utf8',
      );

      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery-midrun'),
          grep: 'loses session halfway',
          sessionName: 'midrun-loss',
          slowMo: 0,
        },
        {
          onEvent: (evt) => {
            if (evt.type === 'test-started') {
              setTimeout(() => fix.demoApp.invalidateSessions(), 250);
            }
          },
        },
        {
          locations,
          env: { DEMO_APP_URL: fix.demoApp.url },
        },
      );

      expect(res.exitCode).toBe(EXIT_CODES.FAILURE);
      expect(res.failures.length).toBe(1);
      expect(res.failures[0]?.diagnosis.code).toBe('session');
    } finally {
      await fix.cleanup();
    }
  });
});
