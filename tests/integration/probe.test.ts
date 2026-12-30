import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  discoverProject,
  executePlaywrightRun,
  generate,
  readProbeRecords,
  resolveDataLocations,
} from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('probe integration', () => {
  it('creation line in a test, a Page Object and a chain, in ESM and CommonJS', async () => {
    const [poFix, cjsFix] = await Promise.all([
      useFixture('page-object', { initialButtonState: 'removed' }),
      useFixture('basic-cjs'),
    ]);

    try {
      // 1. Page Object (ESM) — creation line is in pages/invoice.page.ts line 10!
      const poLocations = resolveDataLocations({ TAKEPROOF_HOME: poFix.takeproofHome });
      const poProbeOut = join(poFix.rootDir, 'po-probe.jsonl');
      await executePlaywrightRun({
        project: discoverProject(poFix.testsDir),
        slowMo: 0,
        probeMode: 'repair',
        probeOutputPath: poProbeOut,
        locations: poLocations,
        env: { DEMO_APP_URL: poFix.demoApp.url },
      });

      const poRecords = readProbeRecords(poProbeOut);
      const poFail = poRecords.find((r) => r.type === 'action-failed');
      expect(poFail).toBeDefined();
      expect(poFail?.file).toBe('pages/invoice.page.ts');
      expect(poFail?.line).toBe(10);

      // 2. Chain + CJS test — creation line is first call in the chain
      writeFileSync(
        join(cjsFix.testsDir, 'chain.pw.ts'),
        `import { test } from '@playwright/test';
test('chained click', async ({ page }) => {
  await page.goto('/');
  await page.locator('#invoice-form')
    .locator('#missing-chain-btn')
    .first()
    .click({ timeout: 300 });
});
`,
        'utf8',
      );
      const cjsProbeOut = join(cjsFix.rootDir, 'cjs-probe.jsonl');
      await executePlaywrightRun({
        project: discoverProject(cjsFix.testsDir),
        filter: { grep: 'chained click' },
        slowMo: 0,
        probeMode: 'repair',
        probeOutputPath: cjsProbeOut,
        locations: resolveDataLocations({ TAKEPROOF_HOME: cjsFix.takeproofHome }),
        env: { DEMO_APP_URL: cjsFix.demoApp.url },
      });
      const cjsFail = readProbeRecords(cjsProbeOut).find((r) => r.type === 'action-failed');
      expect(cjsFail).toBeDefined();
      expect(cjsFail?.file).toBe('tests/chain.pw.ts');
      expect(cjsFail?.line).toBe(4);
    } finally {
      await poFix.cleanup();
      await cjsFix.cleanup();
    }
  });

  it('describes elements in frames and open shadow roots and never records field values or password elements', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.testsDir, 'probe-dom.pw.ts'),
        `import { test } from '@playwright/test';
test('inspects frames shadow and privacy', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Customer').fill('PRIVATE_CUSTOMER_VALUE_XYZ');
  await page.locator('#missing-on-home').click({ timeout: 300 });
});
test('inspects frames and shadow page', async ({ page }) => {
  await page.goto('/frames');
  await page.locator('#missing-on-frames').click({ timeout: 300 });
});
`,
        'utf8',
      );

      const probeOut = join(fix.rootDir, 'dom-probe.jsonl');
      await executePlaywrightRun({
        project: discoverProject(fix.testsDir),
        filter: { grep: 'inspects frames' },
        slowMo: 0,
        probeMode: 'repair',
        probeOutputPath: probeOut,
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
        env: { DEMO_APP_URL: fix.demoApp.url },
      });

      const rawText = readFileSync(probeOut, 'utf8');
      // NEVER records field values or password elements (SPEC 8.1)
      expect(rawText).not.toContain('PRIVATE_CUSTOMER_VALUE_XYZ');
      expect(rawText).not.toContain('TOP-SECRET-PIN-999');
      expect(rawText).not.toContain('secret-pin');

      const records = readProbeRecords(probeOut).filter((r) => r.type === 'action-failed');
      const allCandidates = records.flatMap((r) => r.candidates ?? []);
      expect(
        allCandidates.some((c) => c.inShadowRoot && c.accessibleName === 'Shadow action'),
      ).toBe(true);
      expect(
        allCandidates.some(
          (c) => (c.framePath?.length ?? 0) > 0 && c.accessibleName === 'Frame action',
        ),
      ).toBe(true);
    } finally {
      await fix.cleanup();
    }
  });

  it('the results of fixtures are the same with and without the probe, and normal generate does not load the probe', async () => {
    const fix = await useFixture('outcomes');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const project = discoverProject(fix.testsDir);

      const withoutProbe = await executePlaywrightRun({
        project,
        slowMo: 0,
        locations,
        env: { DEMO_APP_URL: fix.demoApp.url },
      });
      const probeOut = join(fix.rootDir, 'outcomes-probe.jsonl');
      const withProbe = await executePlaywrightRun({
        project,
        slowMo: 0,
        probeMode: 'repair',
        probeOutputPath: probeOut,
        locations,
        env: { DEMO_APP_URL: fix.demoApp.url },
      });

      const mapOutcomes = (tests: typeof withoutProbe.manifest.tests) =>
        tests
          .map((t) => ({ title: t.title, outcome: t.outcome }))
          .sort((a, b) => a.title.localeCompare(b.title));
      expect(mapOutcomes(withProbe.manifest.tests)).toEqual(
        mapOutcomes(withoutProbe.manifest.tests),
      );

      // Normal generate does NOT load the probe (P5.S1 acceptance criterion)
      const checkFix = await useFixture('basic-esm');
      try {
        writeFileSync(
          join(checkFix.testsDir, 'no-probe.pw.ts'),
          `import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
test('normal generate has no probe', { tag: ['@TMA-910'] }, async ({ page }) => {
  const req = createRequire(import.meta.url);
  const pwCore = req('playwright-core');
  expect(pwCore[Symbol.for('takeproof.probeInstalled')]).toBeUndefined();
  await page.goto('/');
});
`,
          'utf8',
        );
        const genRes = await generate(
          {
            testsDir: checkFix.testsDir,
            outputDir: join(checkFix.rootDir, 'delivery'),
            grep: 'normal generate has no probe',
            slowMo: 0,
          },
          {},
          {
            locations: resolveDataLocations({ TAKEPROOF_HOME: checkFix.takeproofHome }),
            env: { DEMO_APP_URL: checkFix.demoApp.url },
          },
        );
        expect(genRes.exitCode, JSON.stringify(genRes.failures)).toBe(0);
        expect(existsSync(join(checkFix.takeproofHome, 'data', 'fingerprints'))).toBe(false);
      } finally {
        await checkFix.cleanup();
      }
    } finally {
      await fix.cleanup();
    }
  });
});
