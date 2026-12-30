import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('shows cause, line, advice and screenshot, and renders HTML test title as text', async ({
  page,
}) => {
  const fix = await useFixture('basic-esm');
  writeFileSync(
    join(fix.testsDir, 'xss-fail.pw.ts'),
    `import { expect, test } from '@playwright/test';
test('<b>XSS title</b> <img src=x onerror="window.__xss=1">', { tag: ['@TMA-666'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#never-exists')).toBeVisible({ timeout: 300 });
});
`,
    'utf8',
  );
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
    await page.getByTestId('test-ticket-filter').selectOption('TMA-666');
    await page.locator('table.data-table input[type="checkbox"]').first().check();
    await page.getByTestId('start-run-btn').click();

    await expect(page.getByTestId('run-status')).toContainText('Run finished', {
      timeout: 30_000,
    });

    await page.getByTestId('nav-failures').click();
    await expect(page.locator('main')).toContainText('<b>XSS title</b>');
    await expect(page.locator('main')).toContainText('Element not found');
    await expect(page.locator('main')).toContainText('xss-fail.pw.ts');
    await expect(page.locator('main img').first()).toBeVisible();

    const xssExecuted = await page.evaluate(
      () => (window as unknown as { __xss?: number }).__xss === 1,
    );
    expect(xssExecuted).toBe(false);
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
