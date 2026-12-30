import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Valid 1x1 PNG image (blue pixel)
const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

test('passes cleanly', { tag: ['@TMA-100'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
});

test('fails with assertion', { tag: ['@TMA-100'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#status-msg')).toHaveText('This text never appears', {
    timeout: 500,
  });
});

test.skip('is skipped', { tag: ['@TMA-100'] }, async ({ page }) => {
  await page.goto('/');
});

test.describe('flaky retry suite', () => {
  test.describe.configure({ retries: 1 });

  test('passes on retry', { tag: ['@TMA-101'] }, async ({ page }, testInfo) => {
    await page.goto('/');
    if (testInfo.retry === 0) {
      expect(false).toBe(true);
    }
    await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
  });
});

test('expected to fail', { tag: ['@TMA-101'] }, async ({ page }) => {
  test.fail();
  await page.goto('/');
  await expect(page.locator('#status-msg')).toHaveText('Known bug', { timeout: 300 });
});

test('no assertion', { tag: ['@TMA-102'] }, async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Customer').fill('No assert test');
});

test('own context', { tag: ['@TMA-102'] }, async ({ browser }) => {
  const ctx = await browser.newContext();
  const ownPage = await ctx.newPage();
  await ownPage.goto(process.env.DEMO_APP_URL ?? 'http://127.0.0.1:0');
  await expect(ownPage.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
  await ctx.close();
});

test('attaches image and writes output png', { tag: ['@TMA-102'] }, async ({ page }, testInfo) => {
  await page.goto('/');
  await testInfo.attach('01-attached-step', {
    body: SAMPLE_PNG,
    contentType: 'image/png',
  });
  writeFileSync(testInfo.outputPath('02-written-output.png'), SAMPLE_PNG);
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
});
