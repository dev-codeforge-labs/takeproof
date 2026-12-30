import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  FingerprintStore,
  SessionStore,
  discoverProject,
  generate,
  listTests,
  resolveDataLocations,
  runTrialInMemory,
  saveSettingsFile,
  startSessionLogin,
} from '@takeproof/core';
import { useFixture, type FixtureContext } from '../support/fixtures.js';

const locationsOf = (fix: FixtureContext) =>
  resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

function writeTests(fix: FixtureContext, name: string, body: string): void {
  writeFileSync(
    join(fix.testsDir, name),
    `import { expect, test } from '@playwright/test';\n${body}`,
    'utf8',
  );
}

async function saveSession(fix: FixtureContext, path: string): Promise<void> {
  const active = await startSessionLogin({
    project: discoverProject(fix.testsDir),
    store: new SessionStore({ locations: locationsOf(fix) }),
    name: 'admin',
    url: `${fix.demoApp.url}${path}`,
    testDriver: async ({ evaluateInPage }) => {
      await evaluateInPage(`
        await page.getByRole('button', { name: 'Sign in' }).click();
        await page.locator('#welcome').waitFor({ state: 'visible' });
      `);
      return 'confirm';
    },
  });
  await active.confirm();
}

describe('details of a run', () => {
  it('--learn gives each fingerprint to its test and leaves out the ones that fail', async () => {
    const fix = await useFixture('basic-esm');
    try {
      writeTests(
        fix,
        'learned.pw.ts',
        `test('opens help', async ({ page }) => {
  await page.goto('/');
  await page.locator('#open-dialog-btn').click();
});
test('fails after saving', async ({ page }) => {
  await page.goto('/');
  await page.locator('#save-btn').click();
  throw new Error('wrong total');
});
test('deletes', async ({ page }) => {
  await page.goto('/');
  await page.locator('#delete-btn').click();
});
`,
      );
      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery'),
          grep: 'opens help|fails after saving|deletes',
          slowMo: 0,
          learn: true,
        },
        {},
        { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      const idOf = (title: string) => res.manifest.tests.find((t) => t.title === title)!.id;
      const { entries } = new FingerprintStore(fix.projectDir, locationsOf(fix)).load();
      const saved = Object.values(entries).map((e) => [e.element.id, e.testId]);
      expect(saved.sort()).toEqual([
        ['delete-btn', idOf('deletes')],
        ['open-dialog-btn', idOf('opens help')],
      ]);
    } finally {
      await fix.cleanup();
    }
  });

  it('list and generate find the same tickets: tags and titles, never the file name (FR-5)', async () => {
    const fix = await useFixture('basic-esm');
    const outputDir = join(fix.rootDir, 'delivery');
    try {
      writeTests(
        fix,
        'TMA-900.pw.ts',
        `test('without code', async () => {});
test.describe('TMA-901 billing', () => { test('with code', async () => { throw new Error('x'); }); });
`,
      );
      const options = { testsDir: fix.testsDir, grep: 'with(?:out)? code' };
      const deps = { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } };
      const listed = await listTests(options, deps);
      expect(listed.tests.map((t) => t.tickets)).toEqual([[], ['TMA-901']]);

      const res = await generate({ ...options, outputDir, slowMo: 0 }, {}, deps);
      expect(readdirSync(outputDir).sort()).toEqual(['TMA-901', 'no-ticket']);
      expect(res.failures.map((f) => f.tickets)).toEqual([['TMA-901']]);
    } finally {
      await fix.cleanup();
    }
  });

  it('uses the browser channel of the settings (FR-12)', async () => {
    const fix = await useFixture('basic-esm');
    try {
      saveSettingsFile({ channel: 'no-such-channel' }, locationsOf(fix));
      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery'),
          ticket: 'TMA-101',
          slowMo: 0,
        },
        {},
        { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(res.failures[0]?.diagnosis.originalMessage).toContain('no-such-channel');
    } finally {
      await fix.cleanup();
    }
  });

  it('only the tests that end on the login page are diagnosed as session (SPEC 7)', async () => {
    const fix = await useFixture('basic-esm');
    try {
      await saveSession(fix, '/login?mode=cookie');
      writeTests(
        fix,
        'lost.pw.ts',
        `test('loses the session', async ({ page }) => {
  await page.goto('/dashboard?mode=cookie');
  await page.waitForTimeout(800);
  await page.reload();
  await expect(page.locator('#welcome')).toBeVisible({ timeout: 800 });
});
test('has a wrong selector', async ({ page }) => {
  await page.goto('/');
  await page.locator('#nothing-here').click({ timeout: 300 });
});
`,
      );
      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery'),
          grep: 'loses the session|has a wrong selector',
          sessionName: 'admin',
          slowMo: 0,
        },
        {
          onEvent: (evt) => {
            if (evt.type === 'test-started' && evt.title === 'loses the session') {
              setTimeout(() => fix.demoApp.invalidateSessions(), 300);
            }
          },
        },
        { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(res.failures.map((f) => [f.title, f.diagnosis.code])).toEqual([
        ['loses the session', 'session'],
        ['has a wrong selector', 'not-found'],
      ]);
      // The query can carry codes of the sign-in, so it is never kept (R6)
      expect(res.manifest.tests.map((t) => t.finalUrl)).toEqual([
        `${fix.demoApp.url}/login`,
        `${fix.demoApp.url}/`,
      ]);
    } finally {
      await fix.cleanup();
    }
  });

  it('a failure at a shared login address is not a lost session while the session is valid', async () => {
    const fix = await useFixture('basic-esm');
    try {
      await saveSession(fix, '/same-address?form=password');
      writeTests(
        fix,
        'shared.pw.ts',
        `test('has a wrong selector', async ({ page }) => {
  await page.goto('/same-address?form=password');
  await expect(page.locator('#welcome')).toBeVisible();
  await page.locator('#nothing-here').click({ timeout: 300 });
});
`,
      );
      const res = await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery'),
          grep: 'has a wrong selector',
          sessionName: 'admin',
          slowMo: 0,
        },
        {},
        { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(res.failures.map((f) => f.diagnosis.code)).toEqual(['not-found']);
    } finally {
      await fix.cleanup();
    }
  });

  it('a trial does not pass when the login project fails and the test never runs', async () => {
    const fix = await useFixture('login-setup');
    try {
      writeTests(
        fix,
        'setup.pw.ts',
        `test('sign in', async () => { throw new Error('login is broken'); });\n`,
      );
      const trial = await runTrialInMemory({
        project: discoverProject(fix.testsDir),
        filter: { grep: 'views protected dashboard' },
        file: 'tests/dashboard.pw.ts',
        line: 4,
        locatorExpression: "locator('#welcome')",
        deps: { locations: locationsOf(fix), env: { DEMO_APP_URL: fix.demoApp.url } },
      });
      expect(trial).toEqual({ passedAll: false, runsPassed: 0 });
    } finally {
      await fix.cleanup();
    }
  });
});
