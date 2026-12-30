import { expect, test } from '@playwright/test';

test('creates an invoice', { tag: ['@TMA-101'] }, async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Customer').fill('Northwind');
  await page.getByRole('button', { name: 'Save invoice' }).click();
  await expect(page.locator('#status-msg')).toContainText('Saved: Northwind');
});

test('opens and closes help dialog', { tag: ['@TMA-102'] }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Open help dialog' }).click();
  await expect(page.locator('#help-dialog')).toBeVisible();
  await page.getByRole('button', { name: 'Close dialog' }).click();
  await expect(page.locator('#help-dialog')).toBeHidden();
});
