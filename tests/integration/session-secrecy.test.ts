import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  SessionStore,
  discoverProject,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

function collectAllTextFiles(dir: string): { path: string; content: string }[] {
  if (!existsSync(dir)) return [];
  const files: { path: string; content: string }[] = [];
  const walk = (d: string) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(json|html|txt|log|ts|js|cjs|mjs)$/i.test(entry.name)) {
        files.push({ path: full, content: readFileSync(full, 'utf8') });
      }
    }
  };
  walk(dir);
  return files;
}

describe('session secrecy integration', () => {
  it('a known token appears in no output, manifest, evidence or temporary file', async () => {
    const KNOWN_SECRET = 'ULTRA_SECRET_CANARY_TOKEN_987654321';
    const fix = await useFixture('basic-esm', { token: KNOWN_SECRET });
    const outputDir = join(fix.rootDir, 'delivery');

    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      // Save sessionStorage session containing KNOWN_SECRET
      const active = await startSessionLogin({
        project,
        store,
        name: 'canary-user',
        url: `${fix.demoApp.url}/login?mode=sessionStorage`,
        testDriver: async ({ evaluateInPage }) => {
          await evaluateInPage(`
            await page.getByRole('button', { name: 'Sign in' }).click();
            await page.locator('#welcome').waitFor({ state: 'visible' });
          `);
          return 'confirm';
        },
      });
      await active.confirm();

      // Add one passing and one failing test
      writeFileSync(
        join(fix.testsDir, 'secrecy.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('passes with secret session', { tag: ['@TMA-900'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=sessionStorage');
  await expect(page.locator('#welcome')).toBeVisible();
});
test('fails with secret session', { tag: ['@TMA-900'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=sessionStorage');
  await expect(page.locator('#does-not-exist')).toBeVisible({ timeout: 300 });
});
`,
        'utf8',
      );

      const out: string[] = [];
      const err: string[] = [];
      await runCli(
        [
          'node',
          'takeproof',
          '--verbose',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--ticket',
          'TMA-900',
          '--session',
          'canary-user',
          '--slow-mo',
          '0',
        ],
        {
          io: {
            stdout: (s) => out.push(s),
            stderr: (s) => err.push(s),
          },
          env: {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          },
        },
      );

      const stdoutText = out.join('');
      const stderrText = err.join('');
      expect(stdoutText).not.toContain(KNOWN_SECRET);
      expect(stderrText).not.toContain(KNOWN_SECRET);

      // Check every text file in delivery folder and working folder (private temp files must also be gone!)
      for (const file of [
        ...collectAllTextFiles(outputDir),
        ...collectAllTextFiles(locations.workingBaseDir),
      ]) {
        expect(file.content, `secret leaked in ${file.path}`).not.toContain(KNOWN_SECRET);
      }

      // Check session list output never leaks the token either
      const listOut: string[] = [];
      await runCli(['node', 'takeproof', 'session', 'list'], {
        io: { stdout: (s) => listOut.push(s), stderr: () => {} },
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
      });
      expect(listOut.join('')).not.toContain(KNOWN_SECRET);
    } finally {
      await fix.cleanup();
    }
  });
});
