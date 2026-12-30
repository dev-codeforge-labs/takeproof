import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { DiagnosisCode } from '@takeproof/contracts';
import { discoverProject, executePlaywrightRun, resolveDataLocations } from '@takeproof/core';
import { diagnoseFailure } from '../../packages/core/src/diagnosis/index.js';
import { expectUntouched, snapshotTree, useFixture } from '../support/fixtures.js';

describe('diagnosis real Playwright integration', () => {
  it('each state of the demo button gives its code, file and line', async () => {
    const fix = await useFixture('page-object');
    try {
      // Write a dedicated test file with known line numbers covering every demo button
      // failure state plus assertion mismatch, expect-not-found, and JS code error.
      const testLines = [
        "import { expect, test } from '@playwright/test';",
        '',
        "test('diag-removed', async ({ page }) => {",
        "  await page.goto('/?button=removed');",
        "  await page.getByTestId('save-invoice').click({ timeout: 600 });",
        '});',
        '',
        "test('diag-duplicated', async ({ page }) => {",
        "  await page.goto('/?button=duplicated');",
        "  await page.getByTestId('save-invoice').click({ timeout: 600 });",
        '});',
        '',
        "test('diag-hidden', async ({ page }) => {",
        "  await page.goto('/?button=hidden');",
        "  await page.getByTestId('save-invoice').click({ timeout: 600 });",
        '});',
        '',
        "test('diag-disabled', async ({ page }) => {",
        "  await page.goto('/?button=disabled');",
        "  await page.getByTestId('save-invoice').click({ timeout: 600 });",
        '});',
        '',
        "test('diag-covered', async ({ page }) => {",
        "  await page.goto('/?button=covered');",
        "  await page.getByTestId('save-invoice').click({ timeout: 600 });",
        '});',
        '',
        "test('diag-unstable', async ({ page }) => {",
        "  await page.goto('/?button=unstable');",
        "  await page.getByTestId('save-invoice').click({ timeout: 800 });",
        '});',
        '',
        "test('diag-assertion', async ({ page }) => {",
        "  await page.goto('/?button=normal');",
        "  await expect(page.locator('#status-msg')).toContainText('Never matches', { timeout: 500 });",
        '});',
        '',
        "test('diag-expect-not-found', async ({ page }) => {",
        "  await page.goto('/?button=removed');",
        "  await expect(page.getByTestId('save-invoice')).toBeVisible({ timeout: 500 });",
        '});',
        '',
        "test('diag-code', async ({ page }) => {",
        "  await page.goto('/?button=normal');",
        '  const broken: { run(): void } | undefined = undefined;',
        '  (broken as unknown as { run(): void }).run();',
        '});',
      ];

      const testFileName = 'diagnosis-states.pw.ts';
      writeFileSync(join(fix.testsDir, testFileName), `${testLines.join('\n')}\n`, 'utf8');

      const beforeRun = snapshotTree(fix.projectDir);
      const discovered = discoverProject(fix.testsDir);

      const res = await executePlaywrightRun({
        project: discovered,
        filter: { grep: 'diag-' },
        slowMo: 0,
        locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
        env: { DEMO_APP_URL: fix.demoApp.url },
      });

      expect(res.manifest.complete).toBe(true);
      expectUntouched(fix.projectDir, beforeRun);

      const byTitle = new Map(res.manifest.tests.map((t) => [t.title, t]));

      const expectations: readonly {
        title: string;
        code: DiagnosisCode;
        line: number;
        fromAssertion: boolean;
        expectSelector: boolean;
      }[] = [
        {
          title: 'diag-removed',
          code: 'not-found',
          line: 5,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-duplicated',
          code: 'ambiguous',
          line: 10,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-hidden',
          code: 'not-visible',
          line: 15,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-disabled',
          code: 'disabled',
          line: 20,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-covered',
          code: 'covered',
          line: 25,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-unstable',
          code: 'unstable',
          line: 30,
          fromAssertion: false,
          expectSelector: true,
        },
        {
          title: 'diag-assertion',
          code: 'assertion',
          line: 35,
          fromAssertion: true,
          expectSelector: true,
        },
        {
          title: 'diag-expect-not-found',
          code: 'not-found',
          line: 40,
          fromAssertion: true,
          expectSelector: true,
        },
        {
          title: 'diag-code',
          code: 'code',
          line: 46,
          fromAssertion: false,
          expectSelector: false,
        },
      ];

      for (const exp of expectations) {
        const entry = byTitle.get(exp.title);
        expect(entry, `Missing manifest entry for ${exp.title}`).toBeDefined();
        expect(entry!.outcome, `${exp.title} should fail`).toBe('failed');
        expect(entry!.errors.length, `${exp.title} should have errors`).toBeGreaterThan(0);

        const diagnosis = diagnoseFailure({
          errors: entry!.errors,
          projectRoot: res.manifest.projectRoot,
        });

        expect(
          diagnosis.code,
          `${exp.title} diagnosis code (message: ${diagnosis.originalMessage})`,
        ).toBe(exp.code);
        expect(diagnosis.file, `${exp.title} file`).toBe(`tests/${testFileName}`);
        expect(diagnosis.line, `${exp.title} line`).toBe(exp.line);
        expect(diagnosis.fromAssertion, `${exp.title} fromAssertion`).toBe(exp.fromAssertion);
        if (exp.expectSelector) {
          expect(diagnosis.selector, `${exp.title} selector`).toBeTruthy();
        }
        expect(diagnosis.originalMessage.length).toBeGreaterThan(0);
        expect(diagnosis.originalMessage).not.toContain(String.fromCharCode(0x1b));
      }
    } finally {
      await fix.cleanup();
    }
  });
});
