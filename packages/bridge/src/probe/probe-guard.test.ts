import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { installProbeOnPlaywrightCore, validatePlaywrightCoreForProbe } from './index.js';

describe('probe guard', () => {
  it('an unexpected Playwright turns the probe off', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-probe-guard-'));
    const out = join(dir, 'probe.jsonl');
    try {
      expect(validatePlaywrightCoreForProbe(null).installed).toBe(false);
      expect(validatePlaywrightCoreForProbe({}).installed).toBe(false);
      expect(validatePlaywrightCoreForProbe({ chromium: {} }).installed).toBe(false);

      const res = installProbeOnPlaywrightCore(
        { chromium: { unexpectedApi: true } },
        {
          mode: 'repair',
          projectRoot: dir,
          configPath: join(dir, 'playwright.config.ts'),
          probeOutputPath: out,
        },
      );

      expect(res.installed).toBe(false);
      expect(res.reason).toContain('launch');
      const logged = readFileSync(out, 'utf8');
      expect(logged).toContain('probe-disabled');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
