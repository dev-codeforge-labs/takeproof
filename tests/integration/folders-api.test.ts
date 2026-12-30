import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';

describe('folders API integration', () => {
  it('returns folder names and never files or content', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-folders-'));
    const home = join(dir, 'home');
    const sample = join(dir, 'sample');
    mkdirSync(join(sample, 'alpha'), { recursive: true });
    mkdirSync(join(sample, 'beta'), { recursive: true });
    writeFileSync(join(sample, 'secret-file.txt'), 'SENSITIVE_FILE_CONTENT_123', 'utf8');

    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });

    try {
      const auth = await fetch(`${srv.baseUrl}/api/auth`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: srv.token }),
      });
      const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

      const res = await fetch(`${srv.baseUrl}/api/folders?path=${encodeURIComponent(sample)}`, {
        headers: { Cookie: cookie },
      });
      expect(res.status).toBe(200);
      const text = await res.text();
      const json = JSON.parse(text) as { folders: string[]; currentPath: string };
      expect(json.folders).toEqual(['alpha', 'beta']);
      expect(text).not.toContain('secret-file.txt');
      expect(text).not.toContain('SENSITIVE_FILE_CONTENT_123');
    } finally {
      await srv.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
