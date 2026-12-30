import type { Locator, Page } from '@playwright/test';

export class InvoicePage {
  readonly customerInput: Locator;
  readonly saveButton: Locator;
  readonly statusMessage: Locator;

  constructor(private readonly page: Page) {
    this.customerInput = this.page.getByLabel('Customer');
    this.saveButton = this.page.locator('#save-btn');
    this.statusMessage = this.page.locator('#status-msg');
  }

  async open(): Promise<void> {
    await this.page.goto('/');
  }

  async createInvoice(customer: string): Promise<void> {
    await this.customerInput.fill(customer);
    await this.saveButton.click();
  }
}
