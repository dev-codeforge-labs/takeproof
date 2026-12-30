import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FingerprintStore, generate, resolveDataLocations } from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('learn fingerprints integration', () => {
  it('saves only tests that pass at the first attempt, contains no field value, and is kept outside the project', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    try {
      // 1. Without --learn, no fingerprint is written (P5.S2 acceptance criterion)
      await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'out-no-learn'),
          slowMo: 0,
        },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      const fpStore = new FingerprintStore(fix.projectDir, locations);
      expect(existsSync(fpStore.getPath())).toBe(false);

      // 2. With --learn, fingerprints are saved outside the project and contain NO field values
      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'out-learn'),
          slowMo: 0,
          learn: true,
        },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(res.exitCode).toBe(0);
      expect(existsSync(fpStore.getPath())).toBe(true);
      expect(fpStore.getPath().startsWith(fix.projectDir)).toBe(false);

      const raw = readFileSync(fpStore.getPath(), 'utf8');
      expect(raw).toContain('save-invoice');
      expect(raw).not.toContain('Contoso');
      expect(raw).not.toContain('TOP-SECRET-PIN-999');

      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('does not save fingerprints for tests that fail or only pass on retry', async () => {
    const fix = await useFixture('outcomes');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    try {
      await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'out-retry'),
          grep: 'passes on retry|fails with assertion',
          slowMo: 0,
          learn: true,
        },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      const fpStore = new FingerprintStore(fix.projectDir, locations);
      expect(existsSync(fpStore.getPath())).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });
});
