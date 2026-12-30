import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyRepairProposal, resolveDataLocations, searchRepairs } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { useFixture, type FixtureContext } from '../support/fixtures.js';

async function useSpec(source: string, configExtra = '', configName = 'playwright.config.ts') {
  const fix = await useFixture('basic-esm');
  writeFileSync(join(fix.testsDir, 'invoices.pw.ts'), source, 'utf8');
  writeFileSync(
    join(fix.projectDir, configName),
    `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  timeout: 8000,
  ${configExtra}
});
`,
    'utf8',
  );
  return fix;
}

function depsOf(fix: FixtureContext) {
  return {
    locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
    env: { DEMO_APP_URL: fix.demoApp.url },
  };
}

describe('repair of tests written in common ways', () => {
  it('a locator created and used in the same line is tried, proposed and applied', async () => {
    const fix = await useSpec(
      `import { test } from '@playwright/test';
test('saves', async ({ page }) => {
  await page.setContent('<button>Save invoices</button>');
  await page.getByRole('button', { name: 'Save invoice', exact: true }).click();
});
`,
      'use: { actionTimeout: 1500 },',
    );
    try {
      const deps = depsOf(fix);
      const res = await searchRepairs({ testsDir: fix.testsDir, slowMo: 0 }, deps);
      expect(res.outcomes.map((o) => o.status)).toEqual(['proposal-created']);

      const proposal = res.proposals[0]!;
      await applyRepairProposal(
        { proposalId: proposal.id, expectedDiffHash: proposal.diffHash, slowMo: 0 },
        deps,
      );
      const repaired = readFileSync(join(fix.testsDir, 'invoices.pw.ts'), 'utf8');
      expect(repaired).toContain("page.getByRole('button', { name: 'Save invoices' }).click();");
    } finally {
      await fix.cleanup();
    }
  });

  it('a title with special characters is tried alone, without the tests that contain it', async () => {
    const fix = await useSpec(
      `import { test } from '@playwright/test';
test.describe('invoices | all', () => {
  test('saves (IVA) [a+b]?', { tag: '@TMA-1' }, async ({ page }) => {
    await page.setContent('<button>Save invoices</button>');
    const save = page.getByRole('button', { name: 'Save invoice', exact: true });
    await save.click();
  });
  test('saves (IVA) [a+b]? and fails for another reason', async () => {
    throw new Error('unrelated');
  });
});
`,
      "use: { actionTimeout: 1500 }, projects: [{ name: 'web (new)' }],",
      'e2e.config.ts',
    );
    try {
      const res = await searchRepairs(
        { testsDir: fix.testsDir, configPath: join(fix.projectDir, 'e2e.config.ts'), slowMo: 0 },
        depsOf(fix),
      );
      expect(res.outcomes.map((o) => [o.testTitle, o.status])).toEqual([
        ['saves (IVA) [a+b]?', 'proposal-created'],
        ['saves (IVA) [a+b]? and fails for another reason', 'not-repairable-cause'],
      ]);

      // The web interface tries the same test again
      const deps = depsOf(fix);
      const srv = await startTakeproofServer({ port: 0, ...deps });
      try {
        const post = (path: string, body: object, cookie = '') =>
          fetch(`${srv.baseUrl}${path}`, {
            method: 'POST',
            headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
            body: JSON.stringify(body),
          });
        const auth = await post('/api/auth', { token: srv.token });
        const cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0];
        const tried = await post(`/api/proposals/${res.proposals[0]!.id}/try`, {}, cookie);
        expect(await tried.json()).toEqual({ passedAll: true, runsPassed: 3 });
      } finally {
        await srv.close();
      }
    } finally {
      await fix.cleanup();
    }
  });

  it('with retries each test gets its own failure, and not one the test ignored', async () => {
    const fix = await useSpec(
      `import { test } from '@playwright/test';
test('first', async ({ page }) => {
  await page.setContent('<button>Save invoices</button>');
  const banner = page.getByRole('button', { name: 'Save cookies', exact: true });
  await banner.click({ timeout: 300 }).catch(() => {});
  const save = page.getByRole('button', { name: 'Save invoice', exact: true });
  await save.click({ timeout: 1500 });
});
// Its action has no limit of its own, so it ends when the whole test runs out of time
test('second', async ({ page }) => {
  await page.setContent('<button>Print reports</button>');
  const print = page.getByRole('button', { name: 'Print report', exact: true });
  await print.click();
});
`,
      'retries: 1,',
    );
    try {
      const res = await searchRepairs({ testsDir: fix.testsDir, slowMo: 0 }, depsOf(fix));
      expect(res.outcomes.map((o) => [o.testTitle, o.line, o.status])).toEqual([
        ['first', 6, 'proposal-created'],
        ['second', 12, 'proposal-created'],
      ]);
      expect(res.proposals.map((p) => p.newExpression)).toEqual([
        "page.getByRole('button', { name: 'Save invoices' })",
        "page.getByRole('button', { name: 'Print reports' })",
      ]);
    } finally {
      await fix.cleanup();
    }
  });
});
