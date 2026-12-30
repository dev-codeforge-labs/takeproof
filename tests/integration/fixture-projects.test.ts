import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect as pwExpect } from '@playwright/test';
import { describe, expect, it } from 'vitest';
import { startDemoApp, type AuthMode, type ButtonState } from '../support/demo-app.js';
import {
  expectUntouched,
  snapshotTree,
  useFixture,
  type FixtureName,
} from '../support/fixtures.js';

interface PwJsonReport {
  suites: PwSuite[];
}

interface PwSuite {
  title: string;
  suites?: PwSuite[];
  specs?: PwSpec[];
}

interface PwSpec {
  title: string;
  tests: {
    projectName: string;
    status: string;
    results: { status: string; error?: { message?: string } }[];
  }[];
}

function collectTestStatuses(
  suite: PwSuite,
): { title: string; project: string; status: string; error?: string }[] {
  const rows: { title: string; project: string; status: string; error?: string }[] = [];
  for (const spec of suite.specs ?? []) {
    for (const t of spec.tests) {
      const errMsg = t.results
        .map((r) => r.error?.message)
        .filter(Boolean)
        .join(' | ');
      rows.push({
        title: spec.title,
        project: t.projectName,
        status: t.status,
        ...(errMsg ? { error: errMsg } : {}),
      });
    }
  }
  for (const child of suite.suites ?? []) {
    rows.push(...collectTestStatuses(child));
  }
  return rows;
}

async function runPlainPlaywright(
  projectDir: string,
  configDir: string,
  demoUrl: string,
  extraEnv: Record<string, string> = {},
): Promise<{
  code: number;
  rows: { title: string; project: string; status: string; error?: string }[];
  stderr: string;
  errors: unknown[];
}> {
  const pwCli = join(projectDir, 'node_modules', '@playwright', 'test', 'cli.js');
  const outDir = mkdtempSync(join(tmpdir(), 'tp-pw-out-'));
  try {
    const { code, stdout, stderr } = await new Promise<{
      code: number;
      stdout: string;
      stderr: string;
    }>((resolveRun) => {
      const outChunks: string[] = [];
      const errChunks: string[] = [];
      const child = spawn(
        process.execPath,
        [pwCli, 'test', '--reporter=json', `--output=${outDir}`],
        {
          cwd: configDir,
          env: {
            ...process.env,
            DEMO_APP_URL: demoUrl,
            ...extraEnv,
          },
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      child.stdout.on('data', (c: Buffer) => outChunks.push(c.toString('utf8')));
      child.stderr.on('data', (c: Buffer) => errChunks.push(c.toString('utf8')));
      child.on('close', (exitCode) =>
        resolveRun({
          code: exitCode ?? 1,
          stdout: outChunks.join(''),
          stderr: errChunks.join(''),
        }),
      );
    });
    const report = JSON.parse(stdout) as PwJsonReport & { errors?: unknown[] };
    const rows = report.suites.flatMap((s) => collectTestStatuses(s));
    return { code, rows, stderr, errors: report.errors ?? [] };
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
}

describe('fixture projects and demo application', () => {
  it('every project behaves as documented with plain Playwright', async () => {
    const expectations: {
      name: FixtureName;
      configSubdir?: string;
      expected: { title: string; status: string }[];
    }[] = [
      {
        name: 'basic-esm',
        expected: [
          { title: 'creates an invoice', status: 'expected' },
          { title: 'opens and closes help dialog', status: 'expected' },
        ],
      },
      {
        name: 'basic-cjs',
        expected: [{ title: 'lists existing invoices @TMA-201', status: 'expected' }],
      },
      {
        name: 'multi-project',
        expected: [
          { title: 'shows heading', status: 'expected' },
          { title: 'shows heading', status: 'expected' },
        ],
      },
      {
        name: 'mobile',
        expected: [{ title: 'renders on mobile viewport', status: 'expected' }],
      },
      {
        name: 'login-setup',
        expected: [
          { title: 'authenticate via login page', status: 'expected' },
          { title: 'views protected dashboard', status: 'expected' },
        ],
      },
      {
        name: 'workspace',
        configSubdir: join('packages', 'e2e'),
        expected: [{ title: 'runs inside hoisted workspace', status: 'expected' }],
      },
      {
        name: 'page-object',
        expected: [{ title: 'creates invoice through page object', status: 'expected' }],
      },
      {
        name: 'outcomes',
        expected: [
          { title: 'passes cleanly', status: 'expected' },
          { title: 'fails with assertion', status: 'unexpected' },
          { title: 'is skipped', status: 'skipped' },
          { title: 'passes on retry', status: 'flaky' },
          { title: 'expected to fail', status: 'expected' },
          { title: 'no assertion', status: 'expected' },
          { title: 'own context', status: 'expected' },
          { title: 'attaches image and writes output png', status: 'expected' },
        ],
      },
    ];

    // Run fixtures concurrently in batches of 4 to prove no shared ports or folders
    for (let i = 0; i < expectations.length; i += 4) {
      const batch = expectations.slice(i, i + 4);
      await Promise.all(
        batch.map(async (item) => {
          const fix = await useFixture(item.name);
          const loginStateFile = join(fix.rootDir, 'login-state.json');
          try {
            const configDir = item.configSubdir
              ? join(fix.projectDir, item.configSubdir)
              : fix.projectDir;
            const res = await runPlainPlaywright(fix.projectDir, configDir, fix.demoApp.url, {
              LOGIN_STATE_FILE: loginStateFile,
            });
            const sortRows = (list: { title: string; status: string }[]) =>
              [...list].sort((a, b) => a.title.localeCompare(b.title));
            const actual = sortRows(res.rows.map((r) => ({ title: r.title, status: r.status })));
            const rowErrors = res.rows.filter((r) => r.error).map((r) => `${r.title}: ${r.error}`);
            expect(
              actual,
              `fixture ${item.name} stderr: ${res.stderr} errors: ${JSON.stringify(res.errors)} rowErrors: ${JSON.stringify(rowErrors)}`,
            ).toEqual(sortRows(item.expected));
            fix.expectUntouched();
          } finally {
            await fix.cleanup();
          }
        }),
      );
    }
  });

  it('the switch produces each button state', async () => {
    const app = await startDemoApp();
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const states: ButtonState[] = [
        'normal',
        'renamed',
        'duplicated',
        'hidden',
        'disabled',
        'covered',
        'unstable',
        'removed',
      ];
      for (const state of states) {
        app.setButtonState(state);
        await page.goto(app.url);
        const btn = page.locator('[data-testid="save-invoice"]');
        switch (state) {
          case 'normal':
            await pwExpect(btn).toHaveCount(1);
            await pwExpect(btn).toHaveText('Save invoice');
            await pwExpect(btn).toBeEnabled();
            break;
          case 'renamed':
            await pwExpect(btn).toHaveCount(1);
            await pwExpect(btn).toHaveText('Store invoice');
            break;
          case 'duplicated':
            await pwExpect(btn).toHaveCount(2);
            break;
          case 'hidden':
            await pwExpect(btn).toBeHidden();
            break;
          case 'disabled':
            await pwExpect(btn).toBeDisabled();
            break;
          case 'covered':
            await pwExpect(page.locator('#blocking-overlay')).toBeVisible();
            break;
          case 'unstable':
            await pwExpect(btn).toBeVisible();
            break;
          case 'removed':
            await pwExpect(btn).toHaveCount(0);
            break;
        }
      }
    } finally {
      await browser.close();
      await app.close();
    }
  });

  it('expectUntouched detects an added, changed and removed file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-untouched-'));
    try {
      const fileA = join(dir, 'a.txt');
      const fileB = join(dir, 'b.txt');
      writeFileSync(fileA, 'alpha');
      writeFileSync(fileB, 'beta');
      const snap = snapshotTree(dir);

      expect(() => expectUntouched(dir, snap)).not.toThrow();

      // Added
      const fileC = join(dir, 'c.txt');
      writeFileSync(fileC, 'gamma');
      expect(() => expectUntouched(dir, snap)).toThrow(/Added.*c\.txt/);
      unlinkSync(fileC);

      // Changed
      writeFileSync(fileA, 'alpha-modified');
      expect(() => expectUntouched(dir, snap)).toThrow(/Changed.*a\.txt/);
      writeFileSync(fileA, 'alpha');

      // Removed
      unlinkSync(fileB);
      expect(() => expectUntouched(dir, snap)).toThrow(/Removed.*b\.txt/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('each login keeps its token where it says', async () => {
    const app = await startDemoApp();
    const browser = await chromium.launch();
    try {
      const modes: AuthMode[] = ['cookie', 'localStorage', 'sessionStorage'];
      for (const mode of modes) {
        const context = await browser.newContext();
        const page = await context.newPage();
        await page.goto(`${app.url}/login?mode=${mode}`);
        await page.getByRole('button', { name: 'Sign in' }).click();
        await pwExpect(page.locator('#welcome')).toBeVisible();

        const cookies = await context.cookies();
        const lsToken = await page.evaluate(() => localStorage.getItem('tp_demo_token'));
        const ssToken = await page.evaluate(() => sessionStorage.getItem('tp_demo_token'));

        if (mode === 'cookie') {
          expect(cookies.find((c) => c.name === 'tp_demo_cookie')?.value).toBe(app.validToken);
          expect(lsToken).toBeNull();
          expect(ssToken).toBeNull();
        } else if (mode === 'localStorage') {
          expect(cookies.find((c) => c.name === 'tp_demo_cookie')).toBeUndefined();
          expect(lsToken).toBe(app.validToken);
          expect(ssToken).toBeNull();
        } else {
          expect(cookies.find((c) => c.name === 'tp_demo_cookie')).toBeUndefined();
          expect(lsToken).toBeNull();
          expect(ssToken).toBe(app.validToken);
        }
        await context.close();
      }
    } finally {
      await browser.close();
      await app.close();
    }
  });
});
