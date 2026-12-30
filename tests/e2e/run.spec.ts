import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('runs a ticket and shows its result', async ({ page }) => {
  const fix = await useFixture('basic-esm');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(outDir, { recursive: true });

  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-tests').click();
    await page.getByTestId('reload-tests-btn').click();
    await expect(page.locator('main')).toContainText('creates an invoice');

    // Filter to TMA-101 and select it
    await page.getByTestId('test-ticket-filter').selectOption('TMA-101');
    await page.locator('table.data-table input[type="checkbox"]').first().check();
    await page.getByTestId('start-run-btn').click();

    await expect(page).toHaveURL(/\/run$/);
    await expect(page.getByTestId('run-status')).toContainText('Run finished', {
      timeout: 30_000,
    });
    expect(existsSync(join(outDir, 'TMA-101', 'creates-an-invoice', 'evidence.json'))).toBe(true);
    expect(existsSync(join(outDir, 'TMA-102'))).toBe(false);
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});

test('reloading halfway recovers the run and cancelling publishes nothing', async ({ page }) => {
  const fix = await useFixture('basic-esm');
  writeFileSync(
    join(fix.testsDir, 'long.pw.ts'),
    `import { test } from '@playwright/test';
test('long e2e run', { tag: ['@TMA-555'] }, async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(15000);
});
`,
    'utf8',
  );
  const outDir = join(fix.rootDir, 'delivery-cancel');
  mkdirSync(outDir, { recursive: true });

  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-tests').click();
    await page.getByTestId('reload-tests-btn').click();
    await page.getByTestId('test-search-input').fill('long e2e run');
    await page.locator('table.data-table input[type="checkbox"]').first().check();
    await page.getByTestId('start-run-btn').click();

    await expect(page.getByTestId('cancel-run-btn')).toBeVisible();
    // Reload mid-run and verify state recovers
    await page.reload();
    await expect(page.getByTestId('cancel-run-btn')).toBeVisible({ timeout: 10_000 });

    // Cancel and verify nothing was published
    await page.getByTestId('cancel-run-btn').click();
    await expect(page.getByTestId('run-status')).toContainText('Run cancelled', {
      timeout: 15_000,
    });
    expect(existsSync(join(outDir, 'TMA-555'))).toBe(false);
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
