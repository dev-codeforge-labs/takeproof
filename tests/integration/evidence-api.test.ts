import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { useFixture } from '../support/fixtures.js';

async function loginCookie(baseUrl: string, token: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  return (res.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
}

describe('evidence API integration', () => {
  it('serves images and byte ranges of videos, refuses outside paths and builds clean ZIP', async () => {
    const fix = await useFixture('outcomes');
    const outputDir = join(fix.rootDir, 'delivery');
    const unregisteredDir = join(fix.rootDir, 'unregistered');
    mkdirSync(unregisteredDir, { recursive: true });
    writeFileSync(join(unregisteredDir, 'secret.txt'), 'nope');

    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    // Generate evidence first (TMA-100 has both passed & _failed)
    await generate(
      { testsDir: fix.testsDir, outputDir, ticket: 'TMA-100', slowMo: 0 },
      {},
      { locations, env: { ...process.env, DEMO_APP_URL: fix.demoApp.url } },
    );

    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });

    try {
      const cookie = await loginCookie(srv.baseUrl, srv.token);

      // Register project + delivery folder
      const regRes = await fetch(`${srv.baseUrl}/api/projects`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ testsDir: fix.testsDir, outputDir }),
      });
      expect(regRes.status).toBe(200);

      // List evidence
      const listRes = await fetch(
        `${srv.baseUrl}/api/evidence?outputDir=${encodeURIComponent(outputDir)}`,
        { headers: { Cookie: cookie } },
      );
      expect(listRes.status).toBe(200);
      const listJson = (await listRes.json()) as {
        tickets: { ticket: string; passedCount: number; failedCount: number }[];
      };
      expect(listJson.tickets.find((t) => t.ticket === 'TMA-100')?.passedCount).toBe(1);
      expect(listJson.tickets.find((t) => t.ticket === 'TMA-100')?.failedCount).toBe(1);

      // Serve image
      const imgRes = await fetch(
        `${srv.baseUrl}/api/evidence/file?outputDir=${encodeURIComponent(outputDir)}&ticket=TMA-100&test=passes-cleanly&file=99-final.png`,
        { headers: { Cookie: cookie } },
      );
      expect(imgRes.status).toBe(200);
      expect(imgRes.headers.get('content-type')).toBe('image/png');
      expect(imgRes.headers.get('x-content-type-options')).toBe('nosniff');

      // Serve byte range of video
      const videoName = existsSync(join(outputDir, 'TMA-100', 'passes-cleanly', 'video.mp4'))
        ? 'video.mp4'
        : 'video.webm';
      const rangeRes = await fetch(
        `${srv.baseUrl}/api/evidence/file?outputDir=${encodeURIComponent(outputDir)}&ticket=TMA-100&test=passes-cleanly&file=${videoName}`,
        { headers: { Cookie: cookie, Range: 'bytes=0-127' } },
      );
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-range')).toMatch(/^bytes 0-127\/\d+$/);
      const rangeBuf = Buffer.from(await rangeRes.arrayBuffer());
      expect(rangeBuf.length).toBe(128);

      // Serve summary.html with sandboxing CSP
      const sumRes = await fetch(
        `${srv.baseUrl}/api/evidence/file?outputDir=${encodeURIComponent(outputDir)}&ticket=TMA-100&file=summary.html`,
        { headers: { Cookie: cookie } },
      );
      expect(sumRes.status).toBe(200);
      expect(sumRes.headers.get('content-security-policy')).toContain('sandbox');

      // Refuse path traversal
      const travRes = await fetch(
        `${srv.baseUrl}/api/evidence/file?outputDir=${encodeURIComponent(outputDir)}&ticket=..&test=passes-cleanly&file=99-final.png`,
        { headers: { Cookie: cookie } },
      );
      expect(travRes.status).toBe(403);

      // Refuse unregistered folder
      const unregRes = await fetch(
        `${srv.baseUrl}/api/evidence?outputDir=${encodeURIComponent(unregisteredDir)}`,
        { headers: { Cookie: cookie } },
      );
      expect(unregRes.status).toBe(403);

      // Refuse arbitrary file not in evidence.json
      writeFileSync(join(outputDir, 'TMA-100', 'passes-cleanly', 'extra.txt'), 'secret');
      const extraRes = await fetch(
        `${srv.baseUrl}/api/evidence/file?outputDir=${encodeURIComponent(outputDir)}&ticket=TMA-100&test=passes-cleanly&file=extra.txt`,
        { headers: { Cookie: cookie } },
      );
      expect(extraRes.status).toBe(403);

      // ZIP contains only passed evidence and summary, NEVER _failed or _previous
      const zipRes = await fetch(
        `${srv.baseUrl}/api/evidence/TMA-100/zip?outputDir=${encodeURIComponent(outputDir)}`,
        { headers: { Cookie: cookie } },
      );
      expect(zipRes.status).toBe(200);
      const zipBuf = Buffer.from(await zipRes.arrayBuffer());
      const zipText = zipBuf.toString('latin1');
      expect(zipText).toContain('summary.html');
      expect(zipText).toContain('passes-cleanly/evidence.json');
      expect(zipText).not.toContain('_failed');
      expect(zipText).not.toContain('_previous');
      expect(zipText).not.toContain('fails-with-assertion');
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });
});
