import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { useFixture } from '../support/fixtures.js';
import { runBuiltCli } from './helpers.js';

test('the built command creates evidence with one line', async () => {
  const [esmFix, cjsFix] = await Promise.all([useFixture('basic-esm'), useFixture('basic-cjs')]);
  try {
    const esmOut = join(esmFix.rootDir, 'evidence-esm');
    const esmRes = await runBuiltCli(['generate', '--tests', esmFix.testsDir, '--output', esmOut], {
      takeproofHome: esmFix.takeproofHome,
      env: { DEMO_APP_URL: esmFix.demoApp.url },
    });
    expect(esmRes.code, esmRes.stderr).toBe(0);
    expect(existsSync(join(esmOut, 'TMA-101', 'summary.html'))).toBe(true);
    expect(existsSync(join(esmOut, 'TMA-101', 'creates-an-invoice', 'evidence.json'))).toBe(true);
    expect(existsSync(join(esmOut, 'TMA-101', 'creates-an-invoice', 'video.mp4'))).toBe(true);
    esmFix.expectUntouched();

    const cjsOut = join(cjsFix.rootDir, 'evidence-cjs');
    const cjsRes = await runBuiltCli(['generate', '--tests', cjsFix.testsDir, '--output', cjsOut], {
      takeproofHome: cjsFix.takeproofHome,
      env: { DEMO_APP_URL: cjsFix.demoApp.url },
    });
    expect(cjsRes.code, cjsRes.stderr).toBe(0);
    expect(existsSync(join(cjsOut, 'TMA-201', 'summary.html'))).toBe(true);
    cjsFix.expectUntouched();
  } finally {
    await esmFix.cleanup();
    await cjsFix.cleanup();
  }
});
