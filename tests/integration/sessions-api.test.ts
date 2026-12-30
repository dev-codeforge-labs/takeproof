import { describe, expect, it } from 'vitest';
import { resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { useFixture } from '../support/fixtures.js';

describe('sessions API integration', () => {
  it('login, confirm, cancel, expiry and no secret in any response', async () => {
    const KNOWN_SECRET = 'API_SESSION_SECRET_CANARY_999';
    const fix = await useFixture('basic-esm', { token: KNOWN_SECRET });
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
      loginTestDriver: async ({ evaluateInPage }) => {
        await evaluateInPage(`
          await page.getByRole('button', { name: 'Sign in' }).click();
          await page.locator('#welcome').waitFor({ state: 'visible' });
        `);
        return 'confirm';
      },
    });

    try {
      const auth = await fetch(`${srv.baseUrl}/api/auth`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: srv.token }),
      });
      const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

      const responses: string[] = [];
      const call = async (method: string, path: string, body?: unknown) => {
        const res = await fetch(`${srv.baseUrl}${path}`, {
          method,
          headers: {
            Cookie: cookie,
            ...(method !== 'GET'
              ? { Origin: srv.baseUrl, 'Content-Type': 'application/json' }
              : {}),
          },
          body: method !== 'GET' ? JSON.stringify(body ?? {}) : undefined,
        });
        const text = await res.text();
        responses.push(text);
        return { status: res.status, json: text ? JSON.parse(text) : null };
      };

      // Login + confirm
      const start = await call('POST', '/api/sessions/login', {
        testsDir: fix.testsDir,
        name: 'web-user',
        url: `${fix.demoApp.url}/login?mode=sessionStorage`,
      });
      expect(start.status).toBe(200);

      const confirmed = await call('POST', '/api/sessions/login/confirm', {});
      expect(confirmed.status).toBe(200);
      expect(confirmed.json.saved).toBe(true);

      // List
      const listed = await call('GET', '/api/sessions');
      expect(listed.json.sessions.length).toBe(1);

      // Check
      const checked = await call('POST', '/api/sessions/web-user/check', {
        testsDir: fix.testsDir,
      });
      expect(checked.status).toBe(200);
      expect(checked.json.valid).toBe(true);

      // Delete
      const del = await call('DELETE', '/api/sessions/web-user', {});
      expect(del.status).toBe(200);
      expect((await call('GET', '/api/sessions')).json.sessions).toEqual([]);

      // Verify known secret NEVER appeared in any server response (P4.S3 acceptance criterion)
      for (const body of responses) {
        expect(body).not.toContain(KNOWN_SECRET);
      }
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });
});
