import { existsSync, mkdirSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations } from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture, type FixtureContext } from '../support/fixtures.js';

const HOUR_MS = 60 * 60 * 1000;

function run(
  fix: FixtureContext,
  extra: { learn?: boolean; signal?: AbortSignal; onEvent?: (type: string) => void } = {},
) {
  return generate(
    {
      testsDir: fix.testsDir,
      outputDir: join(fix.rootDir, 'delivery'),
      ticket: 'TMA-102',
      slowMo: 0,
      ...(extra.learn ? { learn: true } : {}),
    },
    {
      onEvent: (evt) => extra.onEvent?.(evt.type === 'phase-changed' ? evt.phase : evt.type),
    },
    {
      locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
      env: { DEMO_APP_URL: fix.demoApp.url },
      signal: extra.signal,
    },
  );
}

function writeConfig(fix: FixtureContext, extraLine: string): void {
  writeFileSync(
    join(fix.projectDir, 'playwright.config.ts'),
    `import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './tests',
  testMatch: /.*\\.pw\\.ts/,
  use: { baseURL: process.env.DEMO_APP_URL },
  ${extraLine}
});
`,
    'utf8',
  );
}

describe('working folders (SPEC 5.4)', () => {
  it.each(['test-started', 'compressing'])(
    'cancelling at "%s" leaves no working file',
    async (moment) => {
      const fix = await useFixture('basic-esm');
      const controller = new AbortController();
      try {
        await expect(
          run(fix, {
            learn: true,
            signal: controller.signal,
            onEvent: (type) => type === moment && controller.abort(),
          }),
        ).rejects.toMatchObject({ code: 'CANCELLED' });
        expect(readdirSync(join(fix.takeproofHome, 'work'))).toEqual([]);
      } finally {
        await fix.cleanup();
      }
    },
  );

  it('a failed run keeps its folder for 24 hours, and only marked folders are deleted', async () => {
    const fix = await useFixture('basic-esm');
    const work = join(fix.takeproofHome, 'work');
    const age = (path: string, hours: number) => {
      const when = new Date(Date.now() - hours * HOUR_MS);
      utimesSync(path, when, when);
    };
    try {
      writeFileSync(
        join(fix.projectDir, 'global.setup.ts'),
        `export default async () => { throw new Error('database is down'); };\n`,
        'utf8',
      );
      writeConfig(fix, `globalSetup: './global.setup.ts',`);
      await expect(run(fix)).rejects.toMatchObject({ code: 'WEBSERVER_OR_SETUP_FAILED' });
      const old = readdirSync(work);
      expect(old).toHaveLength(1);
      await expect(run(fix)).rejects.toMatchObject({ code: 'WEBSERVER_OR_SETUP_FAILED' });
      const recent = readdirSync(work).filter((name) => !old.includes(name));
      expect(recent).toHaveLength(1);

      age(join(work, old[0]!, 'bridge-options.json'), 25);
      age(join(work, recent[0]!, 'bridge-options.json'), 23);
      // Session files of a process that was killed
      mkdirSync(join(work, 'sess-0a1b2c', '.session'), { recursive: true });
      age(join(work, 'sess-0a1b2c', '.session'), 25);
      // A folder with a similar name and without the marker belongs to somebody else (R5)
      mkdirSync(join(work, 'run-notes'));
      age(join(work, 'run-notes'), 25);

      writeConfig(fix, '');
      await run(fix);
      expect(readdirSync(work).sort()).toEqual([recent[0]!, 'run-notes'].sort());
    } finally {
      await fix.cleanup();
    }
  });
});

describe('messages of a run that cannot start', () => {
  it.each(['list', 'generate'])('%s shows the cause and no placeholder', async (command) => {
    const fix = await useFixture('basic-esm');
    const err: string[] = [];
    try {
      writeConfig(fix, `...(() => { throw new Error('config exploded'); })(),`);
      const output = command === 'generate' ? ['--output', join(fix.rootDir, 'delivery')] : [];
      await runCli(
        ['node', 'takeproof', '--lang', 'es', command, '--tests', fix.testsDir, ...output],
        {
          io: { stdout: () => {}, stderr: (text) => err.push(text) },
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
        },
      );
      expect(err.join('')).toContain('config exploded');
      expect(err.join('')).not.toMatch(/\{\w+\}/);
      expect(existsSync(join(fix.rootDir, 'delivery'))).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });
});
