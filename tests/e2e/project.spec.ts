import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('selects a project and finds it again among the recent ones', async ({ page }) => {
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

    // Reload keeps recent projects
    await page.reload();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});

test('a folder without a configuration explains what is missing', async ({ page }) => {
  const fix = await useFixture('basic-esm');
  const emptyDir = join(fix.rootDir, 'no-config');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(emptyDir, { recursive: true });
  mkdirSync(outDir, { recursive: true });

  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(emptyDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();

    await expect(page.getByTestId('project-error')).toBeVisible();
    await expect(page.getByTestId('project-error')).toContainText('Playwright');
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
