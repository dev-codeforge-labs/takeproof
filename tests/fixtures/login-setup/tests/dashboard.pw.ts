import { expect, test } from '@playwright/test';

test('views protected dashboard', { tag: ['@TMA-501'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=cookie');
  await expect(page.locator('#welcome')).toContainText('Welcome, authenticated user');
});
