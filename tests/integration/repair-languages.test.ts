import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ProposalStore, generate, resolveDataLocations } from '@takeproof/core';
import { runCli } from '../../packages/cli/src/cli.js';
import { useFixture } from '../support/fixtures.js';

describe('repair in the chosen language (FR-24)', () => {
  it('translates the question, the explanations and the final advice', async () => {
    const fix = await useFixture('basic-esm');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const out: string[] = [];
    const asked: string[] = [];
    const repair = (...args: string[]) =>
      runCli(['node', 'takeproof', '--lang', 'es', 'repair', ...args], {
        io: {
          stdout: (text) => out.push(text),
          stderr: (text) => out.push(text),
          isTTY: true,
          askLine: async (prompt) => {
            asked.push(prompt);
            return 'y';
          },
        },
        env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome, DEMO_APP_URL: fix.demoApp.url },
      });
    try {
      // One file each, because applying a proposal also verifies the other tests of its file
      const bodies = {
        literal: `await page.locator('#save-btn').click({ timeout: 300 });`,
        variable: `const id = '#save-btn'; await page.locator(id).click({ timeout: 300 });`,
        assertion: `await expect(page.locator('#save-btn')).toBeVisible({ timeout: 300 });`,
      };
      for (const [name, body] of Object.entries(bodies)) {
        writeFileSync(
          join(fix.testsDir, `${name}.pw.ts`),
          `import { expect, test } from '@playwright/test';
test('broken ${name}', async ({ page }) => {
  await page.goto('/');
  ${body}
});
`,
          'utf8',
        );
      }
      await generate(
        {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'delivery'),
          grep: 'broken',
          slowMo: 0,
          learn: true,
        },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      fix.demoApp.setButtonState('renamed');

      await repair('--tests', fix.testsDir, '--grep', 'broken');
      const text = out.join('');
      expect(asked).toHaveLength(1);
      expect(asked[0]).toMatch(
        /^¿Aplicar la propuesta prop-\w+ a tests\/literal\.pw\.ts\? \[y\/N\] $/,
      );
      expect(text).toContain('Revise el cambio');
      expect(text).toContain('variables o valores calculados');
      expect(text).toContain('dentro de una aserción');
      expect(text).not.toMatch(/Review the change|cannot be edited|Locator failed|\{\w+\}/);

      // Applying a proposal that cannot be edited, and calling repair without a folder
      const fixed = new ProposalStore(locations).list().find((p) => !p.editable)!;
      out.length = 0;
      await repair('--apply', fixed.id);
      await repair();
      await repair('--list');
      expect(out.join('')).toContain('variables o valores calculados');
      expect(out.join('')).toContain('indique --tests');
      expect(out.join('')).toContain('[Pendiente]');
      expect(out.join('')).not.toMatch(/cannot be edited|pass --tests|\[pending\]/);
    } finally {
      await fix.cleanup();
    }
  });

  it('translates the reason of a setting that is not valid', async () => {
    const fix = await useFixture('basic-esm');
    const err: string[] = [];
    try {
      const generateWith = (...args: string[]) =>
        runCli(
          ['node', 'takeproof', '--lang', 'es', 'generate', '--tests', fix.testsDir, ...args],
          {
            io: { stdout: () => {}, stderr: (text) => err.push(text) },
            env: { ...process.env, TAKEPROOF_HOME: fix.takeproofHome },
          },
        );
      await generateWith('--output', join(fix.rootDir, 'out'), '--slow-mo', '20000');
      await generateWith('--output', join(fix.rootDir, 'out'), '--max-size', 'big');
      expect(err.join('')).toContain('debe ser un número entre 0 y 10000');
      expect(err.join('')).toContain('debe ser un número positivo');
      expect(err.join('')).not.toContain('must be');
    } finally {
      await fix.cleanup();
    }
  });
});
