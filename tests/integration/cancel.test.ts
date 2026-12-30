import { spawn } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import {
  discoverProject,
  executePlaywrightRun,
  generate,
  isProcessAlive,
  resolveDataLocations,
} from '@takeproof/core';
import { snapshotTree, expectUntouched, useFixture } from '../support/fixtures.js';

describe('cancellation integration', () => {
  it('ends the process tree, removes the temporary file and leaves other processes alone', async () => {
    const fix = await useFixture('basic-esm');
    // Spawn an unrelated node process to prove cancellation never touches it
    const bystander = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], {
      stdio: 'ignore',
    });

    try {
      writeFileSync(
        join(fix.testsDir, 'slow.pw.ts'),
        `import { test } from '@playwright/test';
test('long running test', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(20000);
});
`,
        'utf8',
      );
      const before = snapshotTree(fix.projectDir);
      const controller = new AbortController();
      const discovered = discoverProject(fix.testsDir);

      let caught: unknown;
      try {
        await executePlaywrightRun({
          project: discovered,
          slowMo: 0,
          filter: { grep: 'long running test' },
          locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
          env: { DEMO_APP_URL: fix.demoApp.url },
          signal: controller.signal,
          onEvent: (evt) => {
            if (evt.type === 'test-started') {
              controller.abort();
            }
          },
        });
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(TakeproofError);
      expect((caught as TakeproofError).code).toBe('CANCELLED');
      expectUntouched(fix.projectDir, before);
      expect(bystander.pid !== undefined && isProcessAlive(bystander.pid)).toBe(true);
    } finally {
      try {
        bystander.kill('SIGKILL');
      } catch {
        // Already gone
      }
      await fix.cleanup();
    }
  });

  it.each(['compressing', 'publishing'] as const)(
    'cancelling after the tests, while %s, publishes nothing',
    async (phase) => {
      const fix = await useFixture('basic-esm');
      const controller = new AbortController();
      const outputDir = join(fix.rootDir, 'delivery');
      try {
        await expect(
          generate(
            { testsDir: fix.testsDir, outputDir, ticket: 'TMA-101', slowMo: 0 },
            {
              onEvent: (evt) => {
                if (evt.type === 'phase-changed' && evt.phase === phase) controller.abort();
              },
            },
            {
              locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
              env: { DEMO_APP_URL: fix.demoApp.url },
              signal: controller.signal,
            },
          ),
        ).rejects.toMatchObject({ code: 'CANCELLED' });
        expect(existsSync(outputDir)).toBe(false);
        fix.expectUntouched();
      } finally {
        await fix.cleanup();
      }
    },
  );
});
