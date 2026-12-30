import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { ALLOWED_CONFIG_EXTENSIONS, discoverProject, findPlaywrightConfig } from './index.js';

describe('project discovery', () => {
  it('finds each allowed extension and the nearest configuration wins', () => {
    for (const ext of ALLOWED_CONFIG_EXTENSIONS) {
      const root = mkdtempSync(join(tmpdir(), `tp-disc-${ext}-`));
      try {
        const testsDir = join(root, 'nested', 'tests');
        mkdirSync(testsDir, { recursive: true });
        const configPath = join(root, `playwright.config.${ext}`);
        writeFileSync(configPath, 'export default {};\n', 'utf8');
        expect(findPlaywrightConfig(testsDir)).toBe(configPath);
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
    }

    const root = mkdtempSync(join(tmpdir(), 'tp-disc-nearest-'));
    try {
      const outer = join(root, 'playwright.config.ts');
      const innerDir = join(root, 'sub');
      const inner = join(innerDir, 'playwright.config.mjs');
      const testsDir = join(innerDir, 'tests');
      mkdirSync(testsDir, { recursive: true });
      writeFileSync(outer, 'export default {};\n');
      writeFileSync(inner, 'export default {};\n');
      expect(findPlaywrightConfig(testsDir)).toBe(inner);
      expect(findPlaywrightConfig(testsDir, outer)).toBe(outer);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('explains a missing configuration, dependency and unsupported version', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'tp-disc-empty-'));
    try {
      expect(() => discoverProject(emptyDir)).toThrowError(TakeproofError);
      try {
        discoverProject(emptyDir);
      } catch (err) {
        expect((err as TakeproofError).code).toBe('CONFIG_NOT_FOUND');
      }

      // Config present, @playwright/test missing
      writeFileSync(join(emptyDir, 'playwright.config.ts'), 'export default {};\n');
      try {
        discoverProject(emptyDir);
        expect.unreachable();
      } catch (err) {
        expect((err as TakeproofError).code).toBe('PLAYWRIGHT_NOT_FOUND');
      }

      // Unsupported version 1.49.0
      const pwDir = join(emptyDir, 'node_modules', '@playwright', 'test');
      mkdirSync(pwDir, { recursive: true });
      writeFileSync(
        join(pwDir, 'package.json'),
        JSON.stringify({ name: '@playwright/test', version: '1.49.0', bin: 'cli.js' }),
      );
      writeFileSync(join(pwDir, 'cli.js'), '');
      try {
        discoverProject(emptyDir);
        expect.unreachable();
      } catch (err) {
        expect((err as TakeproofError).code).toBe('PLAYWRIGHT_UNSUPPORTED_VERSION');
      }
    } finally {
      rmSync(emptyDir, { recursive: true, force: true });
    }
  });
});
