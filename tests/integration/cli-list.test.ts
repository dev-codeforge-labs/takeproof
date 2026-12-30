import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES } from '@takeproof/contracts';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

describe('CLI list integration', () => {
  it('lists without running a test or starting a browser', async () => {
    const fix = await useFixture('basic-esm');
    try {
      // Add a test that throws immediately if executed — listing must still succeed cleanly
      writeFileSync(
        join(fix.testsDir, 'side-effect.pw.ts'),
        `import { test } from '@playwright/test';
test('never executed during list', { tag: ['@TMA-999'] }, async () => {
  throw new Error('Test body should never run during list');
});
`,
        'utf8',
      );

      const out: string[] = [];
      const err: string[] = [];
      const code = await runCli(['node', 'takeproof', '--json', 'list', '--tests', fix.testsDir], {
        io: {
          stdout: (s) => out.push(s),
          stderr: (s) => err.push(s),
        },
        env: {
          ...process.env,
          TAKEPROOF_HOME: fix.takeproofHome,
          DEMO_APP_URL: fix.demoApp.url,
        },
      });

      expect(code, err.join('')).toBe(EXIT_CODES.OK);
      const parsed = JSON.parse(out.join('')) as { tests: { title: string; tickets: string[] }[] };
      expect(parsed.tests.length).toBe(3);
      expect(parsed.tests.some((t) => t.title === 'never executed during list')).toBe(true);
      expect(parsed.tests.find((t) => t.title === 'creates an invoice')?.tickets).toEqual([
        'TMA-101',
      ]);
    } finally {
      await fix.cleanup();
    }
  });
});
