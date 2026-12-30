import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { formatStringLiteral, planSafeLocatorEdit } from './edit.js';

const GOLDEN_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../tests/golden/repair',
);

describe('safe AST locator editing', () => {
  it('golden diffs for a test, a Page Object, a chain, JavaScript and TypeScript', () => {
    mkdirSync(GOLDEN_DIR, { recursive: true });

    const cases = [
      {
        name: 'test-ts',
        filePath: 'tests/invoice.pw.ts',
        line: 4,
        source: `import { test } from '@playwright/test';\n\ntest('creates invoice', async ({ page }) => {\n  await page.locator('#save-btn').click();\n});\n`,
        replacement: "getByRole('button', { name: 'Store invoice' })",
      },
      {
        name: 'page-object-ts',
        filePath: 'pages/invoice.page.ts',
        line: 5,
        source: `export class InvoicePage {\n  constructor(private readonly page: any) {\n    this.customer = this.page.getByLabel('Customer');\n    // Save button\n    this.saveButton = this.page.locator('#save-btn');\n  }\n}\n`,
        replacement: "getByRole('button', { name: 'Store invoice' })",
      },
      {
        name: 'chain-ts',
        filePath: 'tests/chain.pw.ts',
        line: 2,
        source: `async function run(page: any) {\n  await page.locator('.toolbar').locator('#save-btn').first().click();\n}\n`,
        replacement: "getByRole('button', { name: 'Store invoice' })",
      },
      {
        name: 'test-js',
        filePath: 'tests/invoice.pw.js',
        line: 2,
        source: `async function run(page) {\n  await page.locator("#save-btn").click();\n}\n`,
        replacement: "getByRole('button', { name: 'Store invoice' })",
      },
    ];

    for (const c of cases) {
      const plan = planSafeLocatorEdit({
        sourceText: c.source,
        filePath: c.filePath,
        line: c.line,
        newNormalizedLocator: c.replacement,
      });
      expect(plan.editable, c.name).toBe(true);
      expect(plan.diff).toBeTruthy();

      const goldenPath = join(GOLDEN_DIR, `${c.name}.diff`);
      if (!existsSync(goldenPath)) {
        writeFileSync(goldenPath, plan.diff!, 'utf8');
      }
      expect(plan.diff).toBe(readFileSync(goldenPath, 'utf8'));
    }
  });

  it('refuses variables, templates, frames and other roots, with a reason', () => {
    // Variable selector
    const varPlan = planSafeLocatorEdit({
      sourceText: `const sel = '#save';\nawait page.locator(sel).click();\n`,
      filePath: 'tests/a.pw.ts',
      line: 2,
      newNormalizedLocator: "getByRole('button', { name: 'Save' })",
    });
    expect(varPlan.editable).toBe(false);
    expect(varPlan.reason).toMatch(/variable/i);

    // Template with interpolation
    const tplPlan = planSafeLocatorEdit({
      sourceText: "const id = '1';\nawait page.locator(`#save-${id}`).click();\n",
      filePath: 'tests/a.pw.ts',
      line: 2,
      newNormalizedLocator: "getByRole('button', { name: 'Save' })",
    });
    expect(tplPlan.editable).toBe(false);
    expect(tplPlan.reason).toMatch(/template/i);

    // Frame locator
    const framePlan = planSafeLocatorEdit({
      sourceText: `await page.frameLocator('#f').locator('#btn').click();\n`,
      filePath: 'tests/a.pw.ts',
      line: 1,
      newNormalizedLocator: "getByRole('button', { name: 'Save' })",
    });
    expect(framePlan.editable).toBe(false);
    expect(framePlan.reason).toMatch(/frame/i);

    // Non-page variable root
    const otherRoot = planSafeLocatorEdit({
      sourceText: `await panel.locator('#btn').click();\n`,
      filePath: 'tests/a.pw.ts',
      line: 1,
      newNormalizedLocator: "getByRole('button', { name: 'Save' })",
    });
    expect(otherRoot.editable).toBe(false);
    expect(otherRoot.reason).toMatch(/root/i);
  });

  it('refuses an assertion', () => {
    const plan = planSafeLocatorEdit({
      sourceText: `await expect(page.locator('#status')).toBeVisible();\n`,
      filePath: 'tests/a.pw.ts',
      line: 1,
      newNormalizedLocator: "getByText('Saved')",
    });
    expect(plan.editable).toBe(false);
    expect(plan.reason).toMatch(/assertion|expect/i);
  });

  it('a name with quotes, line breaks or code is written as a literal', () => {
    const hostileName = `Save's "new"\nline; process.exit(1)`;
    const expr = `getByRole('button', { name: ${formatStringLiteral(hostileName, "'")} })`;
    const plan = planSafeLocatorEdit({
      sourceText: `await page.locator('#save').click();\n`,
      filePath: 'tests/a.pw.ts',
      line: 1,
      newNormalizedLocator: expr,
    });
    expect(plan.editable).toBe(true);
    expect(plan.updatedContent).toContain(`\\nline; process.exit(1)`);
    expect(plan.updatedContent).not.toContain('\nline; process.exit(1)');
  });

  it('keeps line endings, BOM and format', () => {
    // UTF-8 BOM + CRLF + NO trailing newline
    const source = `\uFEFFconst a = 1;\r\n  await page.locator("#save-btn").click();`;
    const plan = planSafeLocatorEdit({
      sourceText: source,
      filePath: 'tests/a.pw.ts',
      line: 2,
      newNormalizedLocator: "getByRole('button', { name: 'Store' })",
    });
    expect(plan.editable).toBe(true);
    expect(plan.updatedContent?.startsWith('\uFEFF')).toBe(true);
    expect(plan.updatedContent).toContain('\r\n');
    expect(plan.updatedContent?.endsWith('\n')).toBe(false);
    expect(plan.updatedContent).toContain(
      `  await page.getByRole("button", { name: "Store" }).click();`,
    );
  });
});
