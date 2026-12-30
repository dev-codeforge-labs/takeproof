import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverProject, executePlaywrightRun, resolveDataLocations } from '@takeproof/core';
import { expectUntouched, snapshotTree, useFixture } from '../support/fixtures.js';

describe('hostile paths integration', () => {
  it('works with spaces, accents, parentheses and long paths', async () => {
    const baseFix = await useFixture('basic-esm');
    const longHost = mkdtempSync(join(tmpdir(), 'tp-hostile-'));
    try {
      const nestedDir = join(
        longHost,
        'carpeta con espacios',
        'facturación (v2) [qa]',
        'segmento_largo_uno_1234567890',
        'segmento_largo_dos_1234567890',
        'proyecto_final',
      );
      mkdirSync(nestedDir, { recursive: true });
      cpSync(baseFix.projectDir, nestedDir, { recursive: true });

      const before = snapshotTree(nestedDir);
      const testsDir = join(nestedDir, 'tests');
      const discovered = discoverProject(testsDir);
      const res = await executePlaywrightRun({
        project: discovered,
        slowMo: 0,
        filter: { ticket: 'TMA-101' },
        locations: resolveDataLocations({ TAKEPROOF_HOME: baseFix.takeproofHome }),
        env: { DEMO_APP_URL: baseFix.demoApp.url },
      });

      expect(res.manifest.complete).toBe(true);
      expect(res.manifest.tests.length).toBe(1);
      expect(res.manifest.tests[0]?.title).toBe('creates an invoice');
      expect(res.manifest.tests[0]?.outcome, JSON.stringify(res.manifest.tests[0]?.errors)).toBe(
        'passed',
      );
      expectUntouched(nestedDir, before);
    } finally {
      await baseFix.cleanup();
      rmSync(longHost, { recursive: true, force: true });
    }
  });
});
