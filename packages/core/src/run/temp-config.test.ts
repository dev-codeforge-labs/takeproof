import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanupStaleTempConfigs, removeTempConfig, writeTempConfig } from './temp-config.js';

describe('temporary configuration cleanup', () => {
  it('keeps files without the marker or of a live process', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-temp-cfg-'));
    try {
      const origConfig = join(dir, 'playwright.config.ts');
      writeFileSync(origConfig, 'export default {};\n');

      const unmarked = join(dir, '.takeproof-unmarked.config.ts');
      writeFileSync(unmarked, '// some user file\nexport default {};\n');

      const liveFile = writeTempConfig({
        originalConfigPath: origConfig,
        runId: 'live1',
        pid: 11111,
        isEsm: true,
      });

      const deadFile = writeTempConfig({
        originalConfigPath: origConfig,
        runId: 'dead1',
        pid: 22222,
        isEsm: true,
      });

      const removed = cleanupStaleTempConfigs(dir, (pid) => pid === 11111);
      expect(removed).toEqual([deadFile]);
      expect(existsSync(deadFile)).toBe(false);
      expect(existsSync(liveFile)).toBe(true);
      expect(existsSync(unmarked)).toBe(true);

      // removeTempConfig refuses unmarked file
      expect(removeTempConfig(unmarked)).toBe(false);
      expect(existsSync(unmarked)).toBe(true);

      // removeTempConfig removes marked file
      expect(removeTempConfig(liveFile)).toBe(true);
      expect(existsSync(liveFile)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
