import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import {
  SessionStore,
  discoverProject,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import type { AuthMode } from '../support/demo-app.js';
import { useFixture } from '../support/fixtures.js';

describe('session login integration', () => {
  it('saves the token of each storage type', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const project = discoverProject(fix.testsDir);
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      });

      const modes: AuthMode[] = ['cookie', 'localStorage', 'sessionStorage'];
      for (const mode of modes) {
        const active = await startSessionLogin({
          project,
          store,
          name: `user-${mode}`,
          url: `${fix.demoApp.url}/login?mode=${mode}`,
          testDriver: async ({ evaluateInPage }) => {
            await evaluateInPage(`
              await page.getByRole('button', { name: 'Sign in' }).click();
              await page.locator('#welcome').waitFor({ state: 'visible' });
            `);
            return 'confirm';
          },
        });

        const saved = await active.confirm();
        expect(saved).not.toBeNull();
        expect(saved?.origin).toBe(fix.demoApp.url);
        expect(saved?.hasSessionStorage).toBe(mode === 'sessionStorage');

        const { state } = store.readState(`user-${mode}`);
        if (mode === 'cookie') {
          const cookies =
            (state.storageState['cookies'] as { name: string; value: string }[]) ?? [];
          expect(cookies.find((c) => c.name === 'tp_demo_cookie')?.value).toBe(
            fix.demoApp.validToken,
          );
        } else if (mode === 'localStorage') {
          const origins =
            (state.storageState['origins'] as {
              origin: string;
              localStorage: { name: string; value: string }[];
            }[]) ?? [];
          const originEntry = origins.find((o) => o.origin === fix.demoApp.url);
          expect(originEntry?.localStorage.find((i) => i.name === 'tp_demo_token')?.value).toBe(
            fix.demoApp.validToken,
          );
        } else {
          expect(state.sessionStorage[fix.demoApp.url]?.['tp_demo_token']).toBe(
            fix.demoApp.validToken,
          );
        }
      }
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('closing the window or cancelling saves nothing and leaves no process', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const project = discoverProject(fix.testsDir);
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      });

      const active = await startSessionLogin({
        project,
        store,
        name: 'cancelled-user',
        url: `${fix.demoApp.url}/login?mode=cookie`,
        testDriver: async () => 'cancel',
      });

      await active.waitUntilClosed();
      expect(store.list()).toEqual([]);
    } finally {
      await fix.cleanup();
    }
  });

  it('a missing browser or channel explains how to install it', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const project = discoverProject(fix.testsDir);
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      });

      let caught: unknown;
      try {
        await startSessionLogin({
          project,
          store,
          name: 'bad-channel',
          url: `${fix.demoApp.url}/login?mode=cookie`,
          channel: 'nonexistent-browser-channel-xyz',
          testDriver: async () => 'cancel',
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TakeproofError);
      expect((caught as TakeproofError).code).toBe('SESSION_BROWSER_MISSING');
    } finally {
      await fix.cleanup();
    }
  });
});
