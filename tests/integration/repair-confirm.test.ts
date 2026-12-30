import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES } from '@takeproof/contracts';
import { ProposalStore, resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture, type FixtureContext } from '../support/fixtures.js';

/** Only "Delete invoice" resembles the first selector, and all the links match the second one equally. */
const BODIES = {
  risky: `await page.getByRole('button', { name: 'Delta invoice' }).click({ timeout: 300 });
  await expect(page.locator('#status-msg')).toHaveText('Deleted');`,
  doubtful: `await page.getByRole('link').click({ timeout: 300 });`,
};

function writeBroken(fix: FixtureContext, name: keyof typeof BODIES): string {
  const file = join(fix.testsDir, `${name}.pw.ts`);
  writeFileSync(
    file,
    `import { expect, test } from '@playwright/test';
test('broken ${name}', async ({ page }) => {
  await page.goto('/');
  ${BODIES[name]}
  expect(page.url()).toBeTruthy();
});
`,
    'utf8',
  );
  return file;
}

function createRepair(fix: FixtureContext, answers: string[], isTTY = true) {
  const events: string[] = [];
  const asked: string[] = [];
  const repair = (...args: string[]) =>
    runCli(['node', 'takeproof', 'repair', '--tests', fix.testsDir, ...args], {
      io: {
        stdout: (text) => events.push(text),
        stderr: (text) => events.push(text),
        isTTY,
        ...(isTTY
          ? {
              askLine: async (prompt: string) => {
                asked.push(prompt);
                events.push(prompt);
                return answers.shift() ?? '';
              },
            }
          : {}),
      },
      env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
    });
  return { repair, asked, output: () => events.join('') };
}

describe('candidates that need a confirmation (SPEC 8.3)', () => {
  it('the console tries a sensitive candidate only after a yes, and asks again before applying', async () => {
    const fix = await useFixture('basic-esm');
    const store = new ProposalStore(resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }));
    try {
      const file = writeBroken(fix, 'risky');
      const original = readFileSync(file, 'utf8');

      const refused = createRepair(fix, ['']);
      expect(await refused.repair('--grep', 'broken risky')).toBe(EXIT_CODES.FAILURE);
      expect(refused.asked).toHaveLength(1);
      expect(refused.asked[0]).toContain("getByRole('button', { name: 'Delete invoice' })");
      expect(refused.output()).toMatch(/3 times[\s\S]*\[y\/N\]/);
      expect(store.list()).toEqual([]);
      expect(readFileSync(file, 'utf8')).toBe(original);

      const accepted = createRepair(fix, ['y', 'y']);
      expect(await accepted.repair('--grep', 'broken risky'), accepted.output()).toBe(
        EXIT_CODES.OK,
      );
      expect(accepted.asked).toHaveLength(2);
      expect(accepted.asked[1]).toContain('Apply proposal');
      expect(readFileSync(file, 'utf8')).toBe(original.replace('Delta', 'Delete'));
    } finally {
      await fix.cleanup();
    }
  });

  it('the console explains a doubtful candidate, and never asks without a terminal or with JSON', async () => {
    const fix = await useFixture('basic-esm');
    const store = new ProposalStore(resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }));
    try {
      writeBroken(fix, 'doubtful');
      const silent = createRepair(fix, [], false);
      expect(await silent.repair('--grep', 'broken doubtful')).toBe(EXIT_CODES.FAILURE);
      const json = createRepair(fix, ['y', 'y']);
      await json.repair('--grep', 'broken doubtful', '--json');
      expect(json.asked).toEqual([]);
      expect(store.list()).toEqual([]);

      const spanish = createRepair(fix, ['y', 'n']);
      await spanish.repair('--grep', 'broken doubtful', '--lang', 'es');
      expect(spanish.asked).toHaveLength(2);
      expect(spanish.output()).toContain('coincidencia es dudosa');
      expect(spanish.output()).not.toMatch(/\{\w+\}|doubtful match|Low confidence/);
      expect(store.list()).toMatchObject([{ confidence: 'low', status: 'pending' }]);
    } finally {
      await fix.cleanup();
    }
  });

  it('the server tries only the exact candidate and test that the person confirmed', async () => {
    const fix = await useFixture('basic-esm');
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });
    try {
      const file = writeBroken(fix, 'risky');
      const original = readFileSync(file, 'utf8');
      let cookie = '';
      const post = (path: string, body: unknown) =>
        fetch(`${srv.baseUrl}${path}`, {
          method: 'POST',
          headers: { Origin: srv.baseUrl, 'Content-Type': 'application/json', Cookie: cookie },
          body: JSON.stringify(body),
        });
      const auth = await post('/api/auth', { token: srv.token });
      cookie = (auth.headers.get('set-cookie') ?? '').split(';')[0] ?? '';
      const search = async (extra: object) => {
        const res = await post('/api/repairs', { testsDir: fix.testsDir, ...extra });
        expect(res.status).toBe(200);
        return (await res.json()) as {
          proposals: { newExpression: string }[];
          outcomes: {
            status: string;
            test: object;
            pendingCandidate?: { locatorExpression: string };
          }[];
        };
      };

      // Permission for everything at once does not exist
      const first = await search({ grep: 'broken risky', allowManualCandidate: true });
      expect(first.proposals).toEqual([]);
      expect(first.outcomes).toMatchObject([{ status: 'needs-confirmation' }]);
      const { test, pendingCandidate } = first.outcomes[0]!;
      const { locatorExpression } = pendingCandidate!;

      const other = await search({
        confirmed: { test, locatorExpression: "getByRole('button', { name: 'Other' })" },
      });
      expect(other.outcomes).toMatchObject([{ status: 'needs-confirmation' }]);
      expect((await post('/api/repairs', { confirmed: { test: 'x' } })).status).toBe(400);

      const confirmed = await search({ confirmed: { test, locatorExpression } });
      expect(confirmed.outcomes).toMatchObject([{ status: 'proposal-created' }]);
      expect(confirmed.proposals[0]?.newExpression).toContain('Delete invoice');
      expect(readFileSync(file, 'utf8')).toBe(original);
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });
});
