import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES, SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

const GOLDEN_JSON = resolve(dirname(fileURLToPath(import.meta.url)), '../golden/cli-generate.json');

function createBufferIO() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
    },
    stdout: () => out.join(''),
    stderr: () => err.join(''),
  };
}

describe('CLI generate integration', () => {
  it('"outcomes" produces exactly the expected tree and code 1', async () => {
    const fix = await useFixture('outcomes');
    const outputDir = join(fix.rootDir, 'delivery');
    const buf = createBufferIO();

    try {
      const code = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--slow-mo',
          '0',
        ],
        {
          io: buf.io,
          env: {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          },
        },
      );

      expect(code, buf.stderr()).toBe(EXIT_CODES.FAILURE);

      // TMA-100: passes cleanly (passed), fails with assertion (_failed), is skipped (no folder)
      expect(existsSync(join(outputDir, 'TMA-100', 'summary.html'))).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-100', 'passes-cleanly', 'evidence.json'))).toBe(true);
      expect(
        existsSync(join(outputDir, 'TMA-100', '_failed', 'fails-with-assertion', 'evidence.json')),
      ).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-100', 'fails-with-assertion'))).toBe(false);
      expect(existsSync(join(outputDir, 'TMA-100', 'is-skipped'))).toBe(false);

      // TMA-101: passes on retry (passed), expected to fail (no folder)
      expect(existsSync(join(outputDir, 'TMA-101', 'passes-on-retry', 'evidence.json'))).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-101', 'expected-to-fail'))).toBe(false);

      // TMA-102: no assertion, own context, attaches image and writes output png
      expect(existsSync(join(outputDir, 'TMA-102', 'no-assertion', 'evidence.json'))).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-102', 'own-context', 'evidence.json'))).toBe(true);
      expect(
        existsSync(
          join(outputDir, 'TMA-102', 'attaches-image-and-writes-output-png', 'evidence.json'),
        ),
      ).toBe(true);

      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('a ticket whose tests pass gives code 0', async () => {
    const fix = await useFixture('basic-esm');
    const outputDir = join(fix.rootDir, 'delivery');
    const buf = createBufferIO();

    try {
      const code = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--ticket',
          'TMA-101',
          '--slow-mo',
          '0',
        ],
        {
          io: buf.io,
          env: {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          },
        },
      );

      expect(code, buf.stderr()).toBe(EXIT_CODES.OK);
      expect(existsSync(join(outputDir, 'TMA-101', 'summary.html'))).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-101', 'creates-an-invoice', 'video.mp4'))).toBe(true);
      expect(existsSync(join(outputDir, 'TMA-102'))).toBe(false);
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });

  it('JSON output matches its golden file', async () => {
    const fix = await useFixture('basic-esm');
    const outputDir = join(fix.rootDir, 'delivery');
    const buf = createBufferIO();

    try {
      const code = await runCli(
        [
          'node',
          'takeproof',
          '--json',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--slow-mo',
          '0',
        ],
        {
          io: buf.io,
          env: {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          },
        },
      );

      expect(code).toBe(EXIT_CODES.OK);
      const parsed = JSON.parse(buf.stdout()) as Record<string, unknown>;
      const normalized = {
        ...parsed,
        outputDir: '<OUTPUT_DIR>',
      };
      const serialized = `${JSON.stringify(normalized, null, 2)}\n`;
      mkdirSync(dirname(GOLDEN_JSON), { recursive: true });
      if (!existsSync(GOLDEN_JSON)) {
        writeFileSync(GOLDEN_JSON, serialized, 'utf8');
      }
      expect(serialized).toBe(readFileSync(GOLDEN_JSON, 'utf8'));
    } finally {
      await fix.cleanup();
    }
  });

  it('no matching test, wrong folder and bad option give code 2 with advice', async () => {
    const fix = await useFixture('basic-esm');
    const outputDir = join(fix.rootDir, 'delivery');

    try {
      // No matching test
      const buf1 = createBufferIO();
      const code1 = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--ticket',
          'NOPE-999',
        ],
        {
          io: buf1.io,
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
        },
      );
      expect(code1).toBe(EXIT_CODES.USAGE_OR_ENV);
      expect(buf1.stderr().length).toBeGreaterThan(10);

      // Wrong folder
      const buf2 = createBufferIO();
      const code2 = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          join(fix.rootDir, 'does-not-exist'),
          '--output',
          outputDir,
        ],
        {
          io: buf2.io,
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
        },
      );
      expect(code2).toBe(EXIT_CODES.USAGE_OR_ENV);
      expect(buf2.stderr()).toContain('--tests');

      // Bad option
      const buf3 = createBufferIO();
      const code3 = await runCli(
        [
          'node',
          'takeproof',
          'generate',
          '--tests',
          fix.testsDir,
          '--output',
          outputDir,
          '--max-size',
          '-5',
        ],
        {
          io: buf3.io,
          env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
        },
      );
      expect(code3).toBe(EXIT_CODES.USAGE_OR_ENV);
      expect(buf3.stderr()).toContain('--max-size');
    } finally {
      await fix.cleanup();
    }
  });

  it('each language changes the console text and not the JSON', async () => {
    const fix = await useFixture('basic-cjs');
    const outputDir = join(fix.rootDir, 'delivery');

    try {
      const consoleOutputs = new Set<string>();
      const jsonOutputs = new Set<string>();

      for (const lang of SUPPORTED_LANGUAGES as readonly LanguageCode[]) {
        const textBuf = createBufferIO();
        const code1 = await runCli(
          [
            'node',
            'takeproof',
            '--lang',
            lang,
            'generate',
            '--tests',
            fix.testsDir,
            '--output',
            outputDir,
            '--slow-mo',
            '0',
          ],
          {
            io: textBuf.io,
            env: {
              ...process.env,
              TAKEPROOF_HOME: fix.takeproofHome,
              DEMO_APP_URL: fix.demoApp.url,
            },
          },
        );
        expect(code1).toBe(EXIT_CODES.OK);
        consoleOutputs.add(textBuf.stdout());

        const jsonBuf = createBufferIO();
        const code2 = await runCli(
          [
            'node',
            'takeproof',
            '--lang',
            lang,
            '--json',
            'generate',
            '--tests',
            fix.testsDir,
            '--output',
            outputDir,
            '--slow-mo',
            '0',
          ],
          {
            io: jsonBuf.io,
            env: {
              ...process.env,
              TAKEPROOF_HOME: fix.takeproofHome,
              DEMO_APP_URL: fix.demoApp.url,
            },
          },
        );
        expect(code2).toBe(EXIT_CODES.OK);
        jsonOutputs.add(jsonBuf.stdout());
      }

      // All 6 languages produce distinct console text, but identical JSON output
      expect(consoleOutputs.size).toBe(6);
      expect(jsonOutputs.size).toBe(1);
    } finally {
      await fix.cleanup();
    }
  });
});
