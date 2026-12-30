import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations, searchRepairs } from '@takeproof/core';
import { expectUntouched, snapshotTree, useFixture } from '../support/fixtures.js';

describe('trial in memory integration', () => {
  it('a renamed button passes 3 runs and the project and delivery folder stay untouched', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const deliveryDir = join(fix.rootDir, 'delivery');
    mkdirSync(deliveryDir, { recursive: true });

    try {
      // Learn fingerprint while button is in normal state
      await generate(
        { testsDir: fix.testsDir, outputDir: deliveryDir, slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      const deliveryBefore = snapshotTree(deliveryDir);

      // Rename button -> old #save-btn breaks
      fix.demoApp.setButtonState('renamed');

      const repairRes = await searchRepairs(
        { testsDir: fix.testsDir, slowMo: 0 },
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );

      expect(repairRes.proposals.length).toBe(1);
      const prop = repairRes.proposals[0]!;
      expect(prop.filePath).toBe('pages/invoice.page.ts');
      expect(prop.line).toBe(10);
      expect(prop.editable).toBe(true);
      expect(prop.confidence).toBe('high');

      // Project AND delivery folder completely untouched (P5.S4 acceptance criterion)
      fix.expectUntouched();
      expectUntouched(deliveryDir, deliveryBefore);
    } finally {
      await fix.cleanup();
    }
  });

  it('the repaired action works but the test fails: no proposal', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd'), slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );

      // Make test assert a wrong status after clicking save
      writeFileSync(
        join(fix.testsDir, 'invoice.pw.ts'),
        `import { expect, test } from '@playwright/test';
import { InvoicePage } from '../pages/invoice.page.js';
test('creates invoice through page object', { tag: ['@TMA-701'] }, async ({ page }) => {
  const invoicePage = new InvoicePage(page);
  await invoicePage.open();
  await invoicePage.createInvoice('Contoso');
  await expect(invoicePage.statusMessage).toContainText('WRONG EXPECTED TEXT', { timeout: 300 });
});
`,
        'utf8',
      );
      fix.demoApp.setButtonState('renamed');

      const repairRes = await searchRepairs(
        { testsDir: fix.testsDir, slowMo: 0 },
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(repairRes.proposals).toEqual([]);
      expect(repairRes.outcomes[0]?.status).toBe('trial-failed');
    } finally {
      await fix.cleanup();
    }
  });

  it('never replaces a locator inside an assertion', async () => {
    const fix = await useFixture('basic-esm');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      writeFileSync(
        join(fix.testsDir, 'assert-only.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('asserts missing element', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#save-btn')).toBeVisible({ timeout: 300 });
});
`,
        'utf8',
      );
      fix.demoApp.setButtonState('renamed');

      const repairRes = await searchRepairs(
        { testsDir: fix.testsDir, grep: 'asserts missing element', slowMo: 0 },
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(repairRes.proposals).toEqual([]);
      expect(repairRes.outcomes[0]?.status).toBe('not-editable');
    } finally {
      await fix.cleanup();
    }
  });

  it('low confidence and risky names are not tried without permission', async () => {
    const fix = await useFixture('basic-esm');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      // Remove save button so only "Delete invoice" button remains (risky name!)
      writeFileSync(
        join(fix.testsDir, 'risky.pw.ts'),
        `import { test } from '@playwright/test';
test('clicks invoice action', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Invoice action' }).click({ timeout: 300 });
});
`,
        'utf8',
      );
      fix.demoApp.setButtonState('removed');

      const repairRes = await searchRepairs(
        { testsDir: fix.testsDir, grep: 'clicks invoice action', slowMo: 0 },
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(repairRes.proposals).toEqual([]);
      expect(['needs-confirmation', 'no-candidates']).toContain(repairRes.outcomes[0]?.status);
    } finally {
      await fix.cleanup();
    }
  });
});
