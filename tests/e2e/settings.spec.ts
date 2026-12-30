import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { resolveDataLocations, resolveSettings } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';

test('saves, changes the language and warns that the port needs a restart', async ({ page }) => {
  const home = mkdtempSync(join(tmpdir(), 'tp-e2e-settings-'));
  const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
  const srv = await startTakeproofServer({ port: 0, locations });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('nav-settings').click();
    await expect(page.getByTestId('ffmpeg-status')).toBeVisible();

    await page.getByTestId('setting-lang').selectOption('es');
    await page.getByTestId('setting-port').fill('4399');
    await page.getByTestId('setting-crf').fill('28');
    await page.getByTestId('save-settings-btn').click();

    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByTestId('port-restart-notice')).toBeVisible();

    // Setting saved in UI applies to CLI resolveSettings() (P4.S8 acceptance criterion)
    const cliSettings = resolveSettings({}, locations);
    expect(cliSettings.lang).toBe('es');
    expect(cliSettings.port).toBe(4399);
    expect(cliSettings.crf).toBe(28);
  } finally {
    await srv.close();
    rmSync(home, { recursive: true, force: true });
  }
});
