import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { discoverProject, executePlaywrightRun, resolveDataLocations } from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('reporter integration', () => {
  it('the manifest of "outcomes" matches its documented results', async () => {
    const fix = await useFixture('outcomes');
    try {
      const discovered = discoverProject(fix.testsDir);
      const events: string[] = [];
      const res = await executePlaywrightRun({
        project: discovered,
        slowMo: 0,
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
        env: { DEMO_APP_URL: fix.demoApp.url },
        onEvent: (evt) => events.push(evt.type),
      });

      expect(res.manifest.complete).toBe(true);
      expect(events).toContain('run-started');
      expect(events).toContain('run-finished');

      const byTitle = new Map(res.manifest.tests.map((t) => [t.title, t]));
      expect(byTitle.get('passes cleanly')?.outcome).toBe('passed');
      expect(byTitle.get('passes cleanly')?.assertionCount).toBeGreaterThanOrEqual(1);

      expect(byTitle.get('fails with assertion')?.outcome).toBe('failed');
      expect(byTitle.get('is skipped')?.outcome).toBe('skipped');

      expect(byTitle.get('passes on retry')?.outcome).toBe('passed-on-retry');
      expect(byTitle.get('passes on retry')?.attempts).toBe(2);

      expect(byTitle.get('expected to fail')?.outcome).toBe('expected-failure');

      expect(byTitle.get('no assertion')?.outcome).toBe('passed');
      expect(byTitle.get('no assertion')?.assertionCount).toBe(0);

      expect(byTitle.get('own context')?.outcome).toBe('passed');
      expect(byTitle.get('own context')?.ownContextNoVideo).toBe(true);

      const attachedTest = byTitle.get('attaches image and writes output png');
      expect(attachedTest?.outcome).toBe('passed');
      expect(attachedTest?.attachments.some((a) => a.name === '01-attached-step')).toBe(true);

      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('a run that dies halfway gives an error and no manifest', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.projectDir, 'playwright.config.ts'),
        `throw new Error('Fatal globalSetup crash');\n`,
        'utf8',
      );
      const discovered = discoverProject(fix.testsDir);
      await expect(
        executePlaywrightRun({
          project: discovered,
          slowMo: 0,
          locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
          env: { DEMO_APP_URL: fix.demoApp.url },
        }),
      ).rejects.toThrowError(TakeproofError);
    } finally {
      await fix.cleanup();
    }
  });
});
