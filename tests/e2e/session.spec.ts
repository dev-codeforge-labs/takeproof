import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('signs in, confirms, checks and deletes', async ({ page }) => {
  const fix = await useFixture('basic-esm');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(outDir, { recursive: true });

  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    loginTestDriver: async ({ evaluateInPage }) => {
      await evaluateInPage(`
        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.locator('#welcome').waitFor({ state: 'visible' });
      `);
      return 'confirm';
    },
  });

  try {
    await page.goto(srv.tokenizedUrl);

    // Ensure no password field exists anywhere on the session screen (P4.S5 acceptance criterion)
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-session').click();
    await expect(page.locator('input[type="password"]')).toHaveCount(0);

    await page.getByTestId('session-name-input').fill('e2e-admin');
    await page.getByTestId('session-url-input').fill(`${fix.demoApp.url}/login?mode=cookie`);
    await page.getByTestId('session-open-btn').click();

    await expect(page.getByTestId('session-confirm-btn')).toBeVisible();
    await page.getByTestId('session-confirm-btn').click();

    await expect(page.locator('main')).toContainText('e2e-admin');

    // Check session
    await page.getByTestId('session-check-btn').first().click();
    await expect(page.getByTestId('session-status').first()).toContainText('Active');

    // Delete session with confirmation dialog
    await page.getByTestId('session-delete-btn').first().click();
    await expect(page.getByTestId('confirm-dialog-accept')).toBeVisible();
    await page.getByTestId('confirm-dialog-accept').click();

    await expect(page.locator('main')).toContainText('No saved sessions');
    await expect(page.locator('table')).toHaveCount(0);
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
