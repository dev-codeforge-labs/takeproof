import { expect, test } from '@playwright/test';

test('runs inside hoisted workspace', { tag: ['@TMA-601'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
});
