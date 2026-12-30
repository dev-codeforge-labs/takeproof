import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { resolveDataLocations } from '@takeproof/core';
import {
  applySafeEditToFile,
  planSafeLocatorEdit,
  restoreFileFromBackup,
  sha256Buffer,
} from '../../packages/core/src/repair/edit.js';

describe('safe file editing integration', () => {
  it('refuses a changed file, a link that leaves the project and node_modules', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-edit-files-'));
    const projectRoot = join(dir, 'project');
    const outsideFile = join(dir, 'outside.ts');
    const home = join(dir, 'home');
    mkdirSync(join(projectRoot, 'tests'), { recursive: true });
    mkdirSync(join(projectRoot, 'node_modules', 'pkg'), { recursive: true });

    const testFile = join(projectRoot, 'tests', 'a.pw.ts');
    const nmFile = join(projectRoot, 'node_modules', 'pkg', 'index.ts');
    const initialContent = `await page.locator('#save').click();\n`;
    writeFileSync(testFile, initialContent, 'utf8');
    writeFileSync(nmFile, initialContent, 'utf8');
    writeFileSync(outsideFile, initialContent, 'utf8');

    const locations = resolveDataLocations({ TAKEPROOF_HOME: home });

    try {
      // Refuses changed file hash
      const staleHash = sha256Buffer('different content');
      expect(() =>
        applySafeEditToFile({
          projectRoot,
          filePath: 'tests/a.pw.ts',
          proposalId: 'p1',
          expectedFileHash: staleHash,
          updatedContent: 'changed',
          locations,
        }),
      ).toThrowError(TakeproofError);

      // Refuses node_modules
      expect(() =>
        applySafeEditToFile({
          projectRoot,
          filePath: 'node_modules/pkg/index.ts',
          proposalId: 'p2',
          expectedFileHash: sha256Buffer(initialContent),
          updatedContent: 'changed',
          locations,
        }),
      ).toThrowError(TakeproofError);

      // Refuses path outside project
      expect(() =>
        applySafeEditToFile({
          projectRoot,
          filePath: '../outside.ts',
          proposalId: 'p3',
          expectedFileHash: sha256Buffer(initialContent),
          updatedContent: 'changed',
          locations,
        }),
      ).toThrowError(TakeproofError);

      // Symlink leaving project (if platform permits creating file symlinks)
      const linkPath = join(projectRoot, 'tests', 'link.pw.ts');
      let linkCreated = false;
      try {
        symlinkSync(outsideFile, linkPath);
        linkCreated = true;
      } catch {
        // Windows without Developer Mode may disallow file symlinks
      }
      if (linkCreated) {
        expect(() =>
          applySafeEditToFile({
            projectRoot,
            filePath: 'tests/link.pw.ts',
            proposalId: 'p4',
            expectedFileHash: sha256Buffer(initialContent),
            updatedContent: 'changed',
            locations,
          }),
        ).toThrowError(TakeproofError);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('restoring gives the original bytes', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-edit-restore-'));
    const projectRoot = join(dir, 'project');
    const home = join(dir, 'home');
    mkdirSync(join(projectRoot, 'tests'), { recursive: true });
    const testFile = join(projectRoot, 'tests', 'b.pw.ts');
    const original = Buffer.from(`\uFEFFawait page.locator('#save').click();\r\n`, 'utf8');
    writeFileSync(testFile, original);

    const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
    try {
      const plan = planSafeLocatorEdit({
        sourceText: original.toString('utf8'),
        filePath: 'tests/b.pw.ts',
        line: 1,
        newNormalizedLocator: "getByRole('button', { name: 'Store' })",
      });
      expect(plan.editable).toBe(true);

      const applied = applySafeEditToFile({
        projectRoot,
        filePath: 'tests/b.pw.ts',
        proposalId: 'p-restore',
        expectedFileHash: sha256Buffer(original),
        updatedContent: plan.updatedContent!,
        locations,
      });

      expect(readFileSync(testFile).equals(original)).toBe(false);

      restoreFileFromBackup(applied.backupPath, applied.targetPath);
      expect(readFileSync(testFile).equals(original)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
