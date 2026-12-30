import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SessionStore,
  discoverProject,
  executePlaywrightRun,
  generate,
  listPlaywrightTests,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('login projects integration', () => {
  it('the login project produces no image or video', async () => {
    const fix = await useFixture('login-setup');
    try {
      const discovered = discoverProject(fix.testsDir);
      const res = await executePlaywrightRun({
        project: discovered,
        slowMo: 0,
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
        env: {
          DEMO_APP_URL: fix.demoApp.url,
          LOGIN_STATE_FILE: join(fix.rootDir, 'login-state.json'),
        },
      });

      const setupEntry = res.manifest.tests.find((t) => t.projectName === 'setup');
      const authEntry = res.manifest.tests.find((t) => t.projectName === 'authenticated');

      expect(setupEntry).toBeDefined();
      expect(setupEntry?.isLoginProject).toBe(true);
      expect(setupEntry?.attachments.some((a) => a.contentType.startsWith('video/'))).toBe(false);
      expect(setupEntry?.attachments.some((a) => a.contentType.startsWith('image/'))).toBe(false);

      expect(authEntry?.outcome).toBe('passed');
      expect(authEntry?.attachments.some((a) => a.contentType.startsWith('video/'))).toBe(true);
      expect(authEntry?.attachments.some((a) => a.contentType.startsWith('image/'))).toBe(true);

      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('with a session the login project does not run', async () => {
    const fix = await useFixture('login-setup');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      const active = await startSessionLogin({
        project,
        store,
        name: 'saved-auth',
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

      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery-nodeps'),
          project: 'authenticated',
          sessionName: 'saved-auth',
          slowMo: 0,
        },
        {},
        {
          locations,
          env: {
            DEMO_APP_URL: fix.demoApp.url,
            LOGIN_STATE_FILE: join(fix.rootDir, 'unused-state.json'),
          },
        },
      );

      expect(res.exitCode, JSON.stringify(res.failures)).toBe(0);
      expect(res.manifest.tests.some((t) => t.projectName === 'setup')).toBe(false);
      expect(res.manifest.tests.some((t) => t.projectName === 'authenticated')).toBe(true);
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('with a session and without a project filter the login project does not run either', async () => {
    const fix = await useFixture('login-setup');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const project = discoverProject(fix.testsDir);
      const active = await startSessionLogin({
        project,
        store: new SessionStore({ locations }),
        name: 'saved-auth',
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

      const loginStateFile = join(fix.rootDir, 'unused-state.json');
      const env = { DEMO_APP_URL: fix.demoApp.url, LOGIN_STATE_FILE: loginStateFile };
      const listed = await listPlaywrightTests(project, { env });
      const loginIds = listed.filter((t) => t.projectName === 'setup').map((t) => t.id);
      expect(loginIds).toHaveLength(1);
      const run = (name: string, selectedTestIds?: string[]) =>
        generate(
          {
            testsDir: fix.testsDir,
            outputDir: join(fix.rootDir, name),
            sessionName: 'saved-auth',
            slowMo: 0,
            ...(selectedTestIds ? { selectedTestIds } : {}),
          },
          {},
          { locations, env },
        );

      const selections = { all: undefined, 'each-chosen': listed.map((t) => t.id) };
      for (const [name, ids] of Object.entries(selections)) {
        const res = await run(name, ids);
        expect(res.exitCode, JSON.stringify(res.failures)).toBe(0);
        expect(
          res.manifest.tests.map((t) => t.projectName),
          name,
        ).toEqual(['authenticated']);
      }

      // Choosing only the login leaves nothing to run
      await expect(run('only-login', loginIds)).rejects.toMatchObject({
        code: 'NO_TESTS_MATCHED',
      });
      expect(existsSync(loginStateFile)).toBe(false);
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  }, 120_000);
});
