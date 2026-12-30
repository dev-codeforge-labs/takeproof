import { expect, test } from '@playwright/test';

test('renders on mobile viewport', { tag: ['@TMA-401'] }, async ({ page }) => {
  await page.goto('/');
  const size = page.viewportSize();
  expect(size).toEqual({ width: 390, height: 843 });
  await expect(page.getByRole('heading', { name: 'Invoices', exact: true })).toBeVisible();
});
