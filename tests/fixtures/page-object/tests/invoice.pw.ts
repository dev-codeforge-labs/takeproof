import { expect, test } from '@playwright/test';
import { InvoicePage } from '../pages/invoice.page.js';

test('creates invoice through page object', { tag: ['@TMA-701'] }, async ({ page }) => {
  const invoicePage = new InvoicePage(page);
  await invoicePage.open();
  await invoicePage.createInvoice('Contoso');
  await expect(invoicePage.statusMessage).toContainText('Saved: Contoso');
});
