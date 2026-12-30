import { describe, expect, it } from 'vitest';
import { detectSharedAssertionUsage } from './proposals.js';

describe('repair proposal assertion warning', () => {
  it('warns when an assertion uses the same locator', () => {
    const pageObj = `export class InvoicePage {
  constructor(private readonly page: any) {
    this.saveButton = this.page.locator('#save-btn');
  }
}`;
    const testUsingInAssertion = `import { InvoicePage } from '../pages/invoice.page.js';
test('checks save button', async ({ page }) => {
  const po = new InvoicePage(page);
  await expect(po.saveButton).toBeVisible();
  await po.saveButton.click();
});`;
    const testActionOnly = `import { InvoicePage } from '../pages/invoice.page.js';
test('clicks save button', async ({ page }) => {
  const po = new InvoicePage(page);
  await po.saveButton.click();
  await expect(po.statusMessage).toBeVisible();
});`;

    expect(detectSharedAssertionUsage(pageObj, 3, [testUsingInAssertion])).toBe(true);
    expect(detectSharedAssertionUsage(pageObj, 3, [testActionOnly])).toBe(false);
    expect(
      detectSharedAssertionUsage(`await expect(page.locator('#save-btn')).toBeVisible();`, 1),
    ).toBe(true);
  });
});
