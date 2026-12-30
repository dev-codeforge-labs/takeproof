import { describe, expect, it } from 'vitest';
import {
  SessionStore,
  checkSession,
  discoverProject,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('sessions of applications that sign in and work at the same path', () => {
  it.each([
    ['a password form at the same address', '/same-address?form=password'],
    ['a form without password and with changing text', '/same-address?form=email'],
    ['routes after the hash', '/hash-routes#/login'],
  ])('%s: valid while signed in and expired afterwards', async (_name, path) => {
    const fix = await useFixture('basic-esm');
    try {
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      });
      const project = discoverProject(fix.testsDir);
      const saveSession = async (name: string, signIn: boolean) => {
        const active = await startSessionLogin({
          project,
          store,
          name,
          url: `${fix.demoApp.url}${path}`,
          testDriver: async ({ evaluateInPage }) => {
            if (signIn) {
              await evaluateInPage(`
                await page.getByRole('button', { name: 'Sign in' }).click();
                await page.locator('#welcome').waitFor({ state: 'visible' });
              `);
            }
            return 'confirm';
          },
        });
        await active.confirm();
      };

      await saveSession('signed-in', true);
      expect((await checkSession({ project, store, name: 'signed-in' })).valid).toBe(true);

      // Confirming without signing in never gives a valid session
      await saveSession('signed-out', false);
      expect((await checkSession({ project, store, name: 'signed-out' })).valid).toBe(false);

      fix.demoApp.invalidateSessions();
      expect((await checkSession({ project, store, name: 'signed-in' })).valid).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });
});
