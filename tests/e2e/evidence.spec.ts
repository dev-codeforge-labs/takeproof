import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { generate, resolveDataLocations } from '../../packages/core/dist/index.js';
import { startTakeproofServer } from '../../packages/server/dist/index.js';
import { useFixture } from '../support/fixtures.js';

test('views images, plays a video and downloads the ZIP', async ({ page }) => {
  const fix = await useFixture('outcomes');
  const outDir = join(fix.rootDir, 'delivery');
  const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

  await generate(
    { testsDir: fix.testsDir, outputDir: outDir, ticket: 'TMA-100', slowMo: 0 },
    {},
    { locations, env: { ...process.env, DEMO_APP_URL: fix.demoApp.url } },
  );

  const srv = await startTakeproofServer({
    port: 0,
    locations,
    env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
  });

  try {
    await page.goto(srv.tokenizedUrl);
    await page.getByTestId('tests-dir-input').fill(fix.testsDir);
    await page.getByTestId('output-dir-input').fill(outDir);
    await page.getByTestId('select-project-btn').click();
    await expect(page.getByTestId('recent-projects')).toContainText(fix.testsDir);

    await page.getByTestId('nav-evidence').click();
    await expect(page.getByTestId('passed-evidence')).toContainText('passes cleanly');
    await expect(page.getByTestId('passed-evidence')).not.toContainText('fails with assertion');

    // Image visible
    await expect(page.locator('[data-testid="passed-evidence"] img').first()).toBeVisible();

    // Video loads metadata
    const video = page.locator('[data-testid="passed-evidence"] video').first();
    await expect(video).toBeVisible();
    const hasVideoFrames = await video.evaluate(async (el: HTMLVideoElement) => {
      el.muted = true;
      if (el.readyState < 1) {
        await new Promise<void>((res) => {
          el.addEventListener('loadedmetadata', () => res(), { once: true });
          el.load();
        });
      }
      return el.videoWidth > 0;
    });
    expect(hasVideoFrames).toBe(true);

    // Download ZIP and verify it excludes _failed and _previous
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('download-zip-btn').first().click(),
    ]);
    const zipPath = await download.path();
    expect(zipPath).toBeTruthy();
    const zipText = readFileSync(zipPath!, 'latin1');
    expect(zipText).toContain('summary.html');
    expect(zipText).toContain('passes-cleanly/evidence.json');
    expect(zipText).not.toContain('_failed');
    expect(zipText).not.toContain('_previous');
    expect(zipText).not.toContain('fails-with-assertion');
  } finally {
    await srv.close();
    await fix.cleanup();
  }
});
