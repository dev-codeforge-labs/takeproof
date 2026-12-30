import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const RULES_DOC = join(REPO_ROOT, 'docs', 'rules.md');

describe('rules traceability matrix', () => {
  it('each rule names existing tests', () => {
    expect(existsSync(RULES_DOC)).toBe(true);
    const content = readFileSync(RULES_DOC, 'utf8');

    const expectedRules = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10'];
    const rowRe = /^\|\s*(R\d+)\s*\|[^|]+\|\s*([^|]+)\|/gm;
    const foundRules = new Map<string, string>();

    for (const match of content.matchAll(rowRe)) {
      foundRules.set(match[1]!, match[2]!.trim());
    }

    for (const ruleId of expectedRules) {
      const cell = foundRules.get(ruleId);
      expect(cell, `Missing rule ${ruleId} in docs/rules.md`).toBeTruthy();

      const entries = cell!
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean);
      expect(entries.length, `Rule ${ruleId} must name at least one test`).toBeGreaterThanOrEqual(
        1,
      );

      for (const entry of entries) {
        const pair = /^`([^`]+)`\s*›\s*`([^`]+)`$/.exec(entry);
        expect(pair, `Malformed test reference for ${ruleId}: ${entry}`).not.toBeNull();
        const relFile = pair![1]!;
        const testName = pair![2]!;
        const fullPath = join(REPO_ROOT, relFile);
        expect(existsSync(fullPath), `Referenced test file missing: ${relFile}`).toBe(true);
        const testSource = readFileSync(fullPath, 'utf8');
        expect(
          testSource.includes(testName),
          `Test name "${testName}" not found in ${relFile}`,
        ).toBe(true);
      }
    }
  });
});
