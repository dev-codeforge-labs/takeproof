import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { discoverProject } from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('discovery integration', () => {
  it('resolves hoisted dependencies in a workspace', async () => {
    const fix = await useFixture('workspace');
    try {
      const discovered = discoverProject(fix.testsDir);
      expect(discovered.configPath).toBe(
        join(fix.projectDir, 'packages', 'e2e', 'playwright.config.ts'),
      );
      // The fixture links to the packages of the repository, and Node.js resolves links to their real path
      expect(discovered.playwrightTestPkgPath).toBe(
        realpathSync(join(fix.projectDir, 'node_modules', '@playwright', 'test', 'package.json')),
      );
      expect(discovered.playwrightVersion).toBe('1.66.1');
      expect(discovered.capabilities.supportsVideoFps).toBe(true);
      expect(discovered.capabilities.supportsLocatorNormalize).toBe(true);
      fix.expectUntouched();
    } finally {
      await fix.cleanup();
    }
  });
});
