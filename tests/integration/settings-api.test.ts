import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDataLocations, resolveSettings } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';

describe('settings API integration', () => {
  it('validates and saves', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-set-api-'));
    const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
    const srv = await startTakeproofServer({ port: 0, locations });

    try {
      const auth = await fetch(`${srv.baseUrl}/api/auth`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: srv.token }),
      });
      const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

      // Invalid setting rejected with 400 + code
      const bad = await fetch(`${srv.baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ crf: 999 }),
      });
      expect(bad.status).toBe(400);
      expect((await bad.json()).code).toBe('INVALID_SETTINGS');

      // Valid setting saved and visible to CLI resolveSettings()
      const good = await fetch(`${srv.baseUrl}/api/settings`, {
        method: 'PUT',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ lang: 'es', crf: 28, port: 4400 }),
      });
      expect(good.status).toBe(200);
      const resolved = resolveSettings({}, locations);
      expect(resolved.lang).toBe('es');
      expect(resolved.crf).toBe(28);
      expect(resolved.port).toBe(4400);
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
