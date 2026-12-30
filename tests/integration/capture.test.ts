import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  discoverProject,
  executePlaywrightRun,
  generate,
  resolveDataLocations,
} from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

function readPngDimensions(filePath: string): { width: number; height: number } {
  const buf = readFileSync(filePath);
  // PNG signature is 8 bytes, IHDR chunk length+type is 8 bytes, then width (4) & height (4) BE
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

describe('capture integration', () => {
  it('video and final screenshot exist for each test with a page, at the expected size', async () => {
    const [desktopFix, mobileFix] = await Promise.all([
      useFixture('basic-esm'),
      useFixture('mobile'),
    ]);

    try {
      const desktopRes = await executePlaywrightRun({
        project: discoverProject(desktopFix.testsDir),
        slowMo: 0,
        locations: resolveDataLocations({ TAKEPROOF_HOME: desktopFix.takeproofHome }),
        env: { DEMO_APP_URL: desktopFix.demoApp.url },
      });

      expect(desktopRes.manifest.tests.length).toBe(2);
      for (const testEntry of desktopRes.manifest.tests) {
        const video = testEntry.attachments.find((a) => a.contentType.startsWith('video/'));
        const shot = testEntry.attachments.find((a) => a.contentType === 'image/png');
        expect(video?.path && existsSync(video.path)).toBe(true);
        expect(shot?.path && existsSync(shot.path)).toBe(true);
        if (shot?.path) {
          const dims = readPngDimensions(shot.path);
          expect(dims.width).toBe(1280);
          expect(dims.height).toBeGreaterThanOrEqual(720);
        }
      }
      desktopFix.expectUntouched();

      const mobileRes = await executePlaywrightRun({
        project: discoverProject(mobileFix.testsDir),
        slowMo: 0,
        locations: resolveDataLocations({ TAKEPROOF_HOME: mobileFix.takeproofHome }),
        env: { DEMO_APP_URL: mobileFix.demoApp.url },
      });
      const mobileTest = mobileRes.manifest.tests[0]!;
      const mobileShot = mobileTest.attachments.find((a) => a.contentType === 'image/png');
      const mobileVideo = mobileTest.attachments.find((a) => a.contentType.startsWith('video/'));
      expect(mobileVideo?.path && existsSync(mobileVideo.path)).toBe(true);
      expect(mobileShot?.path && existsSync(mobileShot.path)).toBe(true);
      if (mobileShot?.path) {
        const dims = readPngDimensions(mobileShot.path);
        expect(dims.width).toBe(390);
        expect(dims.height).toBeGreaterThanOrEqual(843);
      }
      mobileFix.expectUntouched();
    } finally {
      await desktopFix.cleanup();
      await mobileFix.cleanup();
    }
  });

  it('publishes images attached from memory, in order, in each version', async () => {
    await Promise.all(
      ([undefined, 'playwright-test-156', 'playwright-test-150'] as const).map(
        async (playwrightAlias) => {
          const fix = await useFixture('basic-esm', { playwrightAlias });
          try {
            writeFileSync(
              join(fix.testsDir, 'invoices.pw.ts'),
              `import { test } from '@playwright/test';
test('attaches', { tag: ['@TMA-1'] }, async ({ page }, testInfo) => {
  await page.setContent('<h1>step</h1>');
  const clip = { x: 0, y: 0, width: 40, height: 30 };
  await testInfo.attach('step one', { body: await page.screenshot({ clip }), contentType: 'image/png' });
  await testInfo.attach('step two', { body: await page.screenshot({ clip, type: 'jpeg' }), contentType: 'image/jpeg' });
  await testInfo.attach('screenshot of step', { body: await page.screenshot({ clip }), contentType: 'image/png' });
  await testInfo.attach('notes', { body: 'internal note', contentType: 'text/plain' });
});
`,
              'utf8',
            );
            const outputDir = join(fix.rootDir, 'delivery');
            const res = await generate(
              { testsDir: fix.testsDir, outputDir, slowMo: 0 },
              {},
              {
                locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
                env: { DEMO_APP_URL: fix.demoApp.url },
              },
            );
            expect(res.exitCode).toBe(0);
            const folder = join(outputDir, 'TMA-1', 'attaches');
            const evidence = JSON.parse(readFileSync(join(folder, 'evidence.json'), 'utf8')) as {
              images: { fileName: string }[];
            };
            expect(
              evidence.images.map((i) => i.fileName),
              playwrightAlias,
            ).toEqual([
              '01-step-one.png',
              '02-step-two.jpg',
              '03-screenshot-of-step.png',
              '99-final.png',
            ]);
            expect(readPngDimensions(join(folder, '01-step-one.png'))).toEqual({
              width: 40,
              height: 30,
            });
            expect(readPngDimensions(join(folder, '99-final.png')).width).toBe(1280);
          } finally {
            await fix.cleanup();
          }
        },
      ),
    );
  });
});
