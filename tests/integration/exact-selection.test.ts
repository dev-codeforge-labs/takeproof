import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  discoverProject,
  executePlaywrightRun,
  listTests,
  resolveDataLocations,
  type TestFilter,
} from '@takeproof/core';
import { useFixture, type FixtureContext, type PlaywrightAlias } from '../support/fixtures.js';

const VERSIONS: readonly (PlaywrightAlias | undefined)[] = [
  undefined,
  'playwright-test-156',
  'playwright-test-150',
];

function writeSpec(fix: FixtureContext, file: string, body: string): void {
  const full = join(fix.testsDir, file);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `import { test } from '@playwright/test';\n${body}`, 'utf8');
}

async function run(fix: FixtureContext, filter: TestFilter, folder = fix.testsDir) {
  const res = await executePlaywrightRun({
    project: discoverProject(folder),
    filter,
    slowMo: 0,
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
    env: {
      DEMO_APP_URL: fix.demoApp.url,
      LOGIN_STATE_FILE: join(fix.rootDir, 'login-state.json'),
    },
  });
  return res.manifest.tests
    .map((t) => `${t.projectName}|${t.file}|${t.titlePath.slice(-2).join(' > ')}`)
    .sort();
}

describe('a run executes exactly the selected tests (FR-4)', () => {
  it('a folder runs its own tests and not those of a sibling folder', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeSpec(fix, 'a/one.pw.ts', `test('first', async () => {});\n`);
      writeSpec(fix, 'b/two.pw.ts', `test('second', async () => {});\n`);
      // Same prefix as the chosen folder, but another folder
      writeSpec(fix, 'ab/three.pw.ts', `test('third', async () => {});\n`);

      const ran = await run(fix, {}, join(fix.testsDir, 'a'));
      expect(ran).toHaveLength(1);
      expect(ran[0]).toContain('tests/a/one.pw.ts');
    } finally {
      await fix.cleanup();
    }
  });

  it('a folder works when each Playwright project has its own test folder', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.projectDir, 'playwright.config.ts'),
        `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testMatch: /.*\\.pw\\.ts/,
  projects: [
    { name: 'first', testDir: './tests/a' },
    { name: 'second', testDir: './tests/b' },
  ],
});
`,
        'utf8',
      );
      writeSpec(fix, 'a/one.pw.ts', `test('first', async () => {});\n`);
      writeSpec(fix, 'b/two.pw.ts', `test('second', async () => {});\n`);

      const ran = await run(fix, {}, join(fix.testsDir, 'b'));
      expect(ran).toHaveLength(1);
      expect(ran[0]).toContain('second|tests/b/two.pw.ts');
    } finally {
      await fix.cleanup();
    }
  });

  it('a ticket leaves out tests whose title contains the selected one, in each version', async () => {
    await Promise.all(
      VERSIONS.map(async (playwrightAlias) => {
        const fix = await useFixture('basic-esm', { playwrightAlias });
        try {
          writeSpec(
            fix,
            'invoice (new) + draft.pw.ts',
            `test('saves invoice', { tag: ['@TMA-1', '@smoke'] }, async () => {});
test('saves invoice with discount', { tag: ['@TMA-2'] }, async () => {});
test('quickly saves invoice', { tag: ['@TMA-2'] }, async () => {});
test.describe('module (IVA) [x]', { tag: ['@slow'] }, () => {
  test('saves invoice', { tag: ['@TMA-1'] }, async () => {});
  test('saves invoice ', { tag: ['@TMA-2'] }, async () => {});
});
test.describe('invoice (new) + draft.pw.ts', () => {
  test('named like its file', { tag: ['@TMA-1'] }, async () => {});
});
test.describe('module B', () => {
  test('saves invoice', { tag: ['@TMA-2'] }, async () => {});
});
`,
          );
          writeSpec(
            fix,
            'other.pw.ts',
            `test('saves invoice', { tag: ['@TMA-2'] }, async () => {});\n`,
          );

          const ran = await run(fix, { ticket: 'TMA-1' });
          expect(ran, playwrightAlias).toHaveLength(3);
          expect(ran[0]).toContain('invoice (new) + draft.pw.ts > named like its file');
          expect(ran[1]).toContain('invoice (new) + draft.pw.ts > saves invoice');
          expect(ran[2]).toContain('module (IVA) [x] > saves invoice');
        } finally {
          await fix.cleanup();
        }
      }),
    );
  });

  it('a test chosen in one Playwright project does not run in the others, in each version', async () => {
    await Promise.all(
      VERSIONS.map(async (playwrightAlias) => {
        const fix = await useFixture('multi-project', { playwrightAlias });
        try {
          const listed = await listTests(
            { testsDir: fix.testsDir },
            {
              locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
              env: { DEMO_APP_URL: fix.demoApp.url },
            },
          );
          const chosen = listed.tests.find((t) => t.projectName === 'desktop-b')!;

          const ran = await run(fix, { selectedTestIds: [chosen.id] });
          expect(ran, playwrightAlias).toHaveLength(1);
          expect(ran[0]).toMatch(/^desktop-b\|/);

          const both = await run(fix, { selectedTestIds: listed.tests.map((t) => t.id) });
          expect(both, playwrightAlias).toHaveLength(2);
        } finally {
          await fix.cleanup();
        }
      }),
    );
  });

  it('project and ticket together run only that ticket in that project', async () => {
    const fix = await useFixture('multi-project');
    try {
      writeSpec(fix, 'more.pw.ts', `test('other', { tag: ['@TMA-9'] }, async () => {});\n`);
      const ran = await run(fix, { project: 'desktop-a', ticket: 'TMA-9' });
      expect(ran).toEqual(['desktop-a|tests/more.pw.ts|more.pw.ts > other']);
    } finally {
      await fix.cleanup();
    }
  });

  it('a selected test still runs the whole login project it depends on, and no other one', async () => {
    const fix = await useFixture('login-setup');
    try {
      writeSpec(fix, 'extra.pw.ts', `test('extra', { tag: ['@TMA-9'] }, async () => {});\n`);
      const ran = await run(fix, { ticket: 'TMA-501' });
      expect(ran).toHaveLength(2);
      expect(ran[0]).toContain('views protected dashboard');
      expect(ran[1]).toContain('authenticate via login page');
    } finally {
      await fix.cleanup();
    }
  });

  it('filters the configuration already had are still applied', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeFileSync(
        join(fix.projectDir, 'playwright.config.ts'),
        `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  projects: [{ name: 'app', grep: [/@SMOKE/i, /@nightly/], grepInvert: /@wip/ }],
});
`,
        'utf8',
      );
      writeSpec(
        fix,
        'grep.pw.ts',
        `test('one', { tag: ['@TMA-1', '@smoke'] }, async () => {});
test('two', { tag: ['@TMA-1', '@nightly'] }, async () => {});
test('three', { tag: ['@TMA-1'] }, async () => {});
test('four', { tag: ['@TMA-1', '@smoke', '@wip'] }, async () => {});
test('five', { tag: ['@TMA-2', '@smoke'] }, async () => {});
`,
      );
      const ran = await run(fix, { ticket: 'TMA-1' });
      expect(ran.map((r) => r.split(' > ')[1])).toEqual(['one', 'two']);
    } finally {
      await fix.cleanup();
    }
  });
});
