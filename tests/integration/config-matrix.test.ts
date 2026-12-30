import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverProject, executePlaywrightRun, resolveDataLocations } from '@takeproof/core';
import { useFixture, type FixtureName } from '../support/fixtures.js';

describe('config matrix integration', () => {
  it('every fixture project runs and stays untouched', async () => {
    const names: FixtureName[] = [
      'basic-esm',
      'basic-cjs',
      'multi-project',
      'mobile',
      'login-setup',
      'workspace',
      'page-object',
    ];

    for (let i = 0; i < names.length; i += 4) {
      const batch = names.slice(i, i + 4);
      await Promise.all(
        batch.map(async (name) => {
          const fix = await useFixture(name);
          try {
            const discovered = discoverProject(fix.testsDir);
            const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
            const res = await executePlaywrightRun({
              project: discovered,
              slowMo: 0,
              locations,
              env: {
                DEMO_APP_URL: fix.demoApp.url,
                LOGIN_STATE_FILE: join(fix.rootDir, 'login-state.json'),
              },
            });
            expect(res.manifest.complete).toBe(true);
            expect(res.manifest.tests.length).toBeGreaterThan(0);
            for (const t of res.manifest.tests) {
              expect(t.outcome).toBe('passed');
            }
            fix.expectUntouched();
          } finally {
            await fix.cleanup();
          }
        }),
      );
    }
  });

  it('missing snapshots are not written', async () => {
    const fix = await useFixture('basic-esm');
    try {
      // Add a test calling toHaveScreenshot() when no baseline snapshot exists
      writeFileSync(
        join(fix.testsDir, 'snap.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('checks missing snapshot', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveScreenshot('missing-baseline.png');
});
`,
        'utf8',
      );
      const before = (await import('../support/fixtures.js')).snapshotTree(fix.projectDir);
      const discovered = discoverProject(fix.testsDir);
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const res = await executePlaywrightRun({
        project: discovered,
        slowMo: 0,
        filter: { grep: 'checks missing snapshot' },
        locations,
        env: { DEMO_APP_URL: fix.demoApp.url },
      });
      expect(res.manifest.tests[0]?.outcome).toBe('failed');
      // updateSnapshots: 'none' guarantees no snapshot PNG was created in projectDir
      (await import('../support/fixtures.js')).expectUntouched(fix.projectDir, before);
    } finally {
      await fix.cleanup();
    }
  });
});
