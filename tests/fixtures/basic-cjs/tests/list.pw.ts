import { expect, test } from '@playwright/test';

test('lists existing invoices @TMA-201', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#invoice-list li')).toHaveCount(2);
});
