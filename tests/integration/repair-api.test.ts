import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations, searchRepairs } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { useFixture } from '../support/fixtures.js';

describe('repair API integration', () => {
  it('refuses a different diff hash and a second process', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    await generate(
      { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd1'), slowMo: 0, learn: true },
      {},
      { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
    );
    fix.demoApp.setButtonState('renamed');

    const found = await searchRepairs(
      { testsDir: fix.testsDir, slowMo: 0 },
      { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
    );
    const proposal = found.proposals[0]!;

    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });

    try {
      const auth = await fetch(`${srv.baseUrl}/api/auth`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: srv.token }),
      });
      const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0] ?? '';

      // 1. Different diffHash is refused with 409 REPAIR_DIFF_MISMATCH
      const badApply = await fetch(`${srv.baseUrl}/api/proposals/${proposal.id}/apply`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ diffHash: 'wrong-hash-value' }),
      });
      expect(badApply.status).toBe(409);
      expect((await badApply.json()).code).toBe('REPAIR_DIFF_MISMATCH');

      // 2. Concurrent run + repair share the single-process lock -> 409 SERVER_RUN_CONFLICT
      writeFileSync(
        join(fix.testsDir, 'slow-lock.pw.ts'),
        `import { test } from '@playwright/test';
test('slow lock test', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(10000);
});
`,
        'utf8',
      );
      const startRun = await fetch(`${srv.baseUrl}/api/runs`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'd2'),
          grep: 'slow lock test',
          slowMo: 0,
        }),
      });
      expect(startRun.status).toBe(202);

      const secondRepair = await fetch(`${srv.baseUrl}/api/repairs`, {
        method: 'POST',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ testsDir: fix.testsDir }),
      });
      expect(secondRepair.status).toBe(409);
      expect((await secondRepair.json()).code).toBe('SERVER_RUN_CONFLICT');

      await fetch(`${srv.baseUrl}/api/runs/current`, {
        method: 'DELETE',
        headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
        body: '{}',
      });
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });
});
