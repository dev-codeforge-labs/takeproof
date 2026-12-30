import { expect, test } from '@playwright/test';
import { SUPPORTED_LANGUAGES } from '@takeproof/contracts';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SECTIONS = [
  'project',
  'session',
  'tests',
  'run',
  'evidence',
  'failures',
  'settings',
] as const;

test('each language shows every section without missing keys or cut text', async ({ page }) => {
  const home = mkdtempSync(join(tmpdir(), 'tp-e2e-lang-'));
  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
  });

  const externalRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith(srv.baseUrl) && !url.startsWith('data:') && !url.startsWith('blob:')) {
      externalRequests.push(url);
    }
  });

  try {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.goto(srv.tokenizedUrl);
    await expect(page.getByTestId('lang-select')).toBeVisible();

    for (const lang of SUPPORTED_LANGUAGES) {
      await page.getByTestId('lang-select').selectOption(lang);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);

      for (const sec of SECTIONS) {
        await page.getByTestId(`nav-${sec}`).click();
        await expect(page.locator('main')).toBeVisible();
        const bodyText = await page.locator('body').innerText();
        // No untranslated dot-keys like ui.project.title
        expect(bodyText, `missing key in ${lang}/${sec}`).not.toMatch(/\bui\.[a-z]+\.[a-zA-Z]+\b/);
        expect(bodyText, `missing key in ${lang}/${sec}`).not.toMatch(/\berror\.[A-Z_]+\b/);

        // No horizontal overflow at 1024px
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
        );
        expect(overflow, `horizontal overflow in ${lang}/${sec}`).toBe(false);
      }
    }

    expect(externalRequests).toEqual([]);
  } finally {
    await srv.close();
    rmSync(home, { recursive: true, force: true });
  }
});
