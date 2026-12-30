import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { generate, resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('accepts a proposal and the test passes, with no accept-all button', async ({ page }) => {
  const fix = await useFixture('page-object');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(outDir, { recursive: true });
  const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

  // Learn fingerprint on working app, then rename the button
  await generate(
    { testsDir: fix.testsDir, outputDir: outDir, slowMo: 0, learn: true },
    {},
    { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
  );
  fix.demoApp.setButtonState('renamed');

  const srv = await startTakeproofServer({
    port: 0,
    locations,
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-failures').click();
    await page.getByTestId('start-repair-btn').click();

    await expect(page.getByTestId('apply-proposal-btn').first()).toBeVisible({ timeout: 40_000 });
    // P5.S7 acceptance criterion: never an "accept all" button
    await expect(page.getByRole('button', { name: /accept all|apply all/i })).toHaveCount(0);

    await page.getByTestId('apply-proposal-btn').first().click();
    await expect(page.locator('main')).toContainText('Applied proposal', { timeout: 30_000 });

    const updatedPo = readFileSync(join(fix.projectDir, 'pages', 'invoice.page.ts'), 'utf8');
    expect(updatedPo).not.toContain('#save-btn');
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});

test('rejecting leaves the project untouched', async ({ page }) => {
  const fix = await useFixture('page-object');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(outDir, { recursive: true });
  const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

  await generate(
    { testsDir: fix.testsDir, outputDir: outDir, slowMo: 0, learn: true },
    {},
    { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
  );
  fix.demoApp.setButtonState('renamed');

  const srv = await startTakeproofServer({
    port: 0,
    locations,
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-failures').click();
    await page.getByTestId('start-repair-btn').click();

    await expect(page.getByTestId('discard-proposal-btn').first()).toBeVisible({ timeout: 40_000 });
    await page.getByTestId('discard-proposal-btn').first().click();
    fix.expectUntouched();
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});

test('explains a selector that cannot be edited', async ({ page }) => {
  const varFix = await useFixture('basic-esm');
  const varOut = join(varFix.rootDir, 'delivery-var');
  mkdirSync(varOut, { recursive: true });
  rmSync(join(varFix.testsDir, 'invoices.pw.ts'), { force: true });
  writeFileSync(
    join(varFix.testsDir, 'dynamic.pw.ts'),
    `import { test } from '@playwright/test';
test('dynamic variable selector', async ({ page }) => {
  const btnId = '#save-btn';
  await page.goto('/');
  await page.locator(btnId).click();
});
`,
    'utf8',
  );
  const varLocs = resolveDataLocations({ TAKEPROOF_HOME: varFix.takeproofHome });
  await generate(
    {
      testsDir: varFix.testsDir,
      outputDir: varOut,
      grep: 'dynamic variable selector',
      slowMo: 0,
      learn: true,
    },
    {},
    { locations: varLocs, env: { DEMO_APP_URL: varFix.demoApp.url } },
  );
  varFix.demoApp.setButtonState('renamed');

  const varSrv = await startTakeproofServer({
    port: 0,
    locations: varLocs,
    env: { ...process.env, DEMO_APP_URL: varFix.demoApp.url },
  });
  try {
    await page.goto(varSrv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(varFix.testsDir);
    await page.getByTestId('output-dir-input').fill(varOut);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(varFix.testsDir);

    await page.getByTestId('nav-failures').click();
    const [repRes] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/repairs')),
      page.getByTestId('start-repair-btn').click(),
    ]);
    const repJson = await repRes.json();
    expect(repRes.status(), JSON.stringify(repJson)).toBe(200);
    await expect(
      page.getByTestId('proposal-not-editable').first(),
      JSON.stringify(repJson),
    ).toBeVisible({
      timeout: 15_000,
    });
  } finally {
    await varSrv.close();
    await varFix.cleanup();
  }
});

test('tries a sensitive candidate only after its own confirmation', async ({ page }) => {
  const fix = await useFixture('basic-esm');
  const outDir = join(fix.rootDir, 'delivery');
  mkdirSync(outDir, { recursive: true });
  const file = join(fix.testsDir, 'invoices.pw.ts');
  const body = `import { expect, test } from '@playwright/test';
test('removes an invoice', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Delta invoice' }).click({ timeout: 300 });
  await expect(page.locator('#status-msg')).toHaveText('Deleted');
});
`;
  writeFileSync(file, body, 'utf8');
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
    await page.getByTestId('nav-failures').click();
    await page.getByTestId('start-repair-btn').click();

    const card = page.getByTestId('pending-candidate-card');
    await expect(card).toContainText('Delete invoice', { timeout: 40_000 });
    await expect(card).toContainText('sensitive action');
    await expect(page.getByTestId('proposal-card')).toHaveCount(0);

    await card.getByTestId('confirm-candidate-btn').click();
    await expect(page.getByTestId('proposal-card')).toContainText('Delete invoice', {
      timeout: 40_000,
    });
    await expect(card).toHaveCount(0);
    // Trying it changes no file. Only approving the proposal does
    expect(readFileSync(file, 'utf8')).toBe(body);
    await page.getByTestId('apply-proposal-btn').click();
    await expect(page.locator('main')).toContainText('Applied proposal', { timeout: 30_000 });
    expect(readFileSync(file, 'utf8')).toBe(body.replace('Delta', 'Delete'));
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
