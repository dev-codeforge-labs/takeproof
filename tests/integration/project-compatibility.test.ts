import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  discoverProject,
  discoverProjectBaseUrl,
  executePlaywrightRun,
  listPlaywrightTests,
  resolveDataLocations,
} from '@takeproof/core';
import {
  expectUntouched,
  snapshotTree,
  useFixture,
  type PlaywrightAlias,
} from '../support/fixtures.js';

const VERSIONS: readonly (PlaywrightAlias | undefined)[] = [
  undefined,
  'playwright-test-156',
  'playwright-test-150',
];

describe('projects that print, read files or use another Playwright version', () => {
  it('a configuration that prints braces is listed and gives its address, in each version', async () => {
    for (const playwrightAlias of VERSIONS) {
      const fix = await useFixture('basic-esm', { playwrightAlias });
      try {
        const configPath = join(fix.projectDir, 'playwright.config.ts');
        writeFileSync(
          configPath,
          `console.log('[dotenv] tip: override existing env vars with { override: true }');
${readFileSync(configPath, 'utf8')}
process.on('exit', () => console.log('{ "bye": true }'));
`,
          'utf8',
        );
        const before = snapshotTree(fix.projectDir);
        const project = discoverProject(fix.testsDir);
        const env = { DEMO_APP_URL: fix.demoApp.url };
        const listed = await listPlaywrightTests(project, { env });
        expect(listed.length, playwrightAlias).toBe(2);
        expect(await discoverProjectBaseUrl(project, env), playwrightAlias).toBe(fix.demoApp.url);
        expectUntouched(fix.projectDir, before);
      } finally {
        await fix.cleanup();
      }
    }
  });

  it('the address is found in a Playwright project, and is empty when there is none', async () => {
    for (const playwrightAlias of VERSIONS) {
      const fix = await useFixture('basic-esm', { playwrightAlias });
      const configPath = join(fix.projectDir, 'playwright.config.ts');
      const write = (use: string) =>
        writeFileSync(
          configPath,
          `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  projects: [{ name: 'plain' }, { name: 'app'${use} }],
});
`,
          'utf8',
        );
      try {
        write(`, use: { baseURL: 'https://app.example.test/base/' }`);
        const project = discoverProject(fix.testsDir);
        expect(await discoverProjectBaseUrl(project), playwrightAlias).toBe(
          'https://app.example.test/base/',
        );
        write('');
        expect(await discoverProjectBaseUrl(project), playwrightAlias).toBeUndefined();
      } finally {
        await fix.cleanup();
      }
    }
  });

  it('tests read files relative to the project and the browser leaves none in it, in each version', async () => {
    for (const playwrightAlias of VERSIONS) {
      const fix = await useFixture('basic-esm', { playwrightAlias });
      try {
        mkdirSync(join(fix.projectDir, 'data'), { recursive: true });
        writeFileSync(join(fix.projectDir, 'data', 'invoice.json'), '{"total":1}', 'utf8');
        writeFileSync(
          join(fix.testsDir, 'invoices.pw.ts'),
          `import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
test('reads a file', async ({ page }) => {
  expect(JSON.parse(readFileSync('data/invoice.json', 'utf8')).total).toBe(1);
  await page.goto('/');
});
`,
          'utf8',
        );
        const before = snapshotTree(fix.projectDir);
        const res = await executePlaywrightRun({
          project: discoverProject(fix.testsDir),
          slowMo: 0,
          locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
          env: { DEMO_APP_URL: fix.demoApp.url },
        });
        expect(res.manifest.tests[0]?.errors, playwrightAlias).toEqual([]);
        expect(res.manifest.tests[0]?.outcome, playwrightAlias).toBe('passed');
        expectUntouched(fix.projectDir, before);
      } finally {
        await fix.cleanup();
      }
    }
  });
});
