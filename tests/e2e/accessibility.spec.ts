import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';

const SECTIONS = [
  'project',
  'session',
  'tests',
  'run',
  'evidence',
  'failures',
  'settings',
] as const;

test('every section has no violations in both themes and works with the keyboard', async ({
  page,
}) => {
  const home = mkdtempSync(join(tmpdir(), 'tp-e2e-a11y-'));
  const srv = await startTakeproofServer({
    port: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
  });

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(srv.tokenizedUrl);
    await expect(page.getByTestId('theme-toggle')).toBeVisible();

    // Keyboard navigation reaches nav links and interactive controls
    await page.keyboard.press('Tab');
    const focusedTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
    expect(['A', 'BUTTON', 'SELECT', 'INPUT']).toContain(focusedTag);

    for (const theme of ['light', 'dark'] as const) {
      const currentTheme = await page.evaluate(
        () => document.documentElement.dataset['theme'] ?? 'light',
      );
      if (currentTheme !== theme) {
        await page.getByTestId('theme-toggle').click();
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

      for (const sec of SECTIONS) {
        await page.getByTestId(`nav-${sec}`).click();
        await expect(page.locator('main')).toBeVisible();
        const scan = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(scan.violations, `WCAG violations in ${theme}/${sec}`).toEqual([]);
      }
    }
  } finally {
    await srv.close();
    rmSync(home, { recursive: true, force: true });
  }
});
