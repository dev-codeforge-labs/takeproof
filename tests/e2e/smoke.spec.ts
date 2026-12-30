import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { UI_DIST_DIR, runBuiltCli, serveStaticDir } from './helpers.js';

test('the built page loads without console errors', async ({ page }) => {
  const staticServer = await serveStaticDir(UI_DIST_DIR);
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });

  try {
    await page.goto(staticServer.url);
    await expect(page.getByRole('heading', { name: 'Takeproof' })).toBeVisible();
    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  } finally {
    await staticServer.close();
  }
});

test('the built command prints its help', async () => {
  const home = mkdtempSync(join(tmpdir(), 'tp-e2e-home-'));
  try {
    const res = await runBuiltCli(['--help'], { takeproofHome: home });
    expect(res.code).toBe(0);
    expect(res.stdout).toContain('Usage: takeproof');
    expect(res.stdout).toContain('--version');
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});
