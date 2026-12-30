import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const stateFile =
  process.env.LOGIN_STATE_FILE ?? join(tmpdir(), `tp-login-setup-${process.pid}.json`);

test('authenticate via login page', async ({ page }) => {
  await page.goto('/login?mode=cookie');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.locator('#welcome')).toBeVisible();
  await page.context().storageState({ path: stateFile });
});
