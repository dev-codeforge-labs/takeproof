import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES } from '@takeproof/contracts';
import {
  SessionStore,
  discoverProject,
  resolveDataLocations,
  startSessionLogin,
} from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

function createBufferIO(isTTY = false) {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (s: string) => out.push(s),
      stderr: (s: string) => err.push(s),
      isTTY,
    },
    stdout: () => out.join(''),
    stderr: () => err.join(''),
  };
}

describe('CLI session integration', () => {
  it('login, list, check, use and delete', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
      const store = new SessionStore({ locations });
      const project = discoverProject(fix.testsDir);

      // 1. Login (via programmatic driver simulating human sign-in)
      const active = await startSessionLogin({
        project,
        store,
        name: 'qa-admin',
        url: `${fix.demoApp.url}/login?mode=cookie`,
        testDriver: async ({ evaluateInPage }) => {
          await evaluateInPage(`
            await page.getByRole('button', { name: 'Sign in' }).click();
            await page.locator('#welcome').waitFor({ state: 'visible' });
          `);
          return 'confirm';
        },
      });
      await active.confirm();

      // 2. session list (--json) shows only metadata fields
      const listBuf = createBufferIO();
      const listCode = await runCli(['node', 'takeproof', '--json', 'session', 'list'], {
        io: listBuf.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
      });
      expect(listCode).toBe(EXIT_CODES.OK);
      const listed = JSON.parse(listBuf.stdout()) as {
        sessions: Record<string, unknown>[];
      };
      expect(listed.sessions.length).toBe(1);
      expect(Object.keys(listed.sessions[0]!).sort()).toEqual([
        'createdAt',
        'expiresAt',
        'name',
        'origin',
        'projectPath',
      ]);
      expect(listBuf.stdout()).not.toContain(fix.demoApp.validToken);

      // 3. session check
      const checkBuf = createBufferIO();
      const checkCode = await runCli(
        ['node', 'takeproof', 'session', 'check', 'qa-admin', '--tests', fix.testsDir],
        {
          io: checkBuf.io,
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
        },
      );
      expect(checkCode, checkBuf.stderr()).toBe(EXIT_CODES.OK);

      // 4. Use with generate --session
      writeFileSync(
        join(fix.testsDir, 'dash.pw.ts'),
        `import { expect, test } from '@playwright/test';
test('cli session dashboard', { tag: ['@TMA-810'] }, async ({ page }) => {
  await page.goto('/dashboard?mode=cookie');
  await expect(page.locator('#welcome')).toBeVisible();
});
`,
        'utf8',
      );
      const genBuf = createBufferIO();
      const genCode = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          join(fix.rootDir, 'delivery'),
          '--grep',
          'cli session dashboard',
          '--session',
          'qa-admin',
          '--slow-mo',
          '0',
        ],
        {
          io: genBuf.io,
          env: {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          },
        },
      );
      expect(genCode, genBuf.stderr()).toBe(EXIT_CODES.OK);

      // 5. session delete
      const delBuf = createBufferIO();
      const delCode = await runCli(['node', 'takeproof', 'session', 'delete', 'qa-admin'], {
        io: delBuf.io,
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
      });
      expect(delCode).toBe(EXIT_CODES.OK);
      expect(store.list()).toEqual([]);
    } finally {
      await fix.cleanup();
    }
  });

  it('login without an interactive terminal gives code 2', async () => {
    const fix = await useFixture('basic-esm');
    try {
      const buf = createBufferIO(false);
      const code = await runCli(
        [
          'node',
          'takeproof',
          'session',
          'login',
          '--tests',
          fix.testsDir,
          '--name',
          'non-tty',
          '--url',
          `${fix.demoApp.url}/login?mode=cookie`,
        ],
        {
          io: buf.io,
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
        },
      );
      expect(code).toBe(EXIT_CODES.USAGE_OR_ENV);
      expect(buf.stderr().length).toBeGreaterThan(10);
    } finally {
      await fix.cleanup();
    }
  });
});
