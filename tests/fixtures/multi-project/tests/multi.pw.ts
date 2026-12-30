import { expect, test } from '@playwright/test';

test('shows heading', { tag: ['@TMA-301'] }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
});
