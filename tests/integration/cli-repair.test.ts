import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES } from '@takeproof/contracts';
import { generate, resolveDataLocations } from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

function createBufferIO(askResponse?: string, isTTY = false) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (s: string) => out.push(s),
      stderr: (s: string) => err.push(s),
      isTTY,
      ...(askResponse !== undefined ? { askLine: async () => askResponse } : {}),
    },
    stdout: () => out.join(''),
    stderr: () => err.join(''),
  };
}

describe('CLI repair integration', () => {
  it('accepting repairs the Page Object and the tests pass', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd1'), slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      fix.demoApp.setButtonState('renamed');

      const buf = createBufferIO('y', true);
      const code = await runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir], {
        io: buf.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });

      expect(code, buf.stderr()).toBe(EXIT_CODES.OK);
      const poContent = readFileSync(join(fix.projectDir, 'pages', 'invoice.page.ts'), 'utf8');
      expect(poContent).not.toContain('#save-btn');
      expect(buf.stdout()).toContain('Review the change and commit it yourself');

      // Running generate afterwards passes cleanly!
      const afterGen = await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd2'), slowMo: 0 },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(afterGen.exitCode).toBe(EXIT_CODES.OK);
    } finally {
      await fix.cleanup();
    }
  });

  it('rejecting, pressing Enter and having no terminal change nothing', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd1'), slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      fix.demoApp.setButtonState('renamed');

      // 1. Rejecting with 'n'
      const bufNo = createBufferIO('n', true);
      await runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir], {
        io: bufNo.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });
      fix.expectUntouched();

      // 2. Pressing Enter (empty string -> default "no")
      const bufEnter = createBufferIO('', true);
      await runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir], {
        io: bufEnter.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });
      fix.expectUntouched();

      // 3. Non-interactive terminal writes proposals only, edits nothing
      const bufNonTty = createBufferIO(undefined, false);
      await runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir], {
        io: bufNonTty.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('a removed button is reported as a possible real error with code 1', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    try {
      await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd1'), slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      fix.demoApp.setButtonState('removed');

      const buf = createBufferIO(undefined, false);
      const code = await runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir], {
        io: buf.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });
      expect(code).toBe(EXIT_CODES.FAILURE);
      expect(buf.stdout()).toMatch(/real change|defect|No matching element/i);
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });
});
