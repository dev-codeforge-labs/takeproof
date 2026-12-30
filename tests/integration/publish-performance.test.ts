import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  type ManifestDocument,
  type ManifestTestEntry,
} from '@takeproof/contracts';
import { publishEvidence } from '../../packages/core/src/publish/publish.js';

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

describe('publish performance', () => {
  it('publishes 100 tests in less than 5 seconds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-perf-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    const mediaDir = join(dir, 'media');
    mkdirSync(projectRoot, { recursive: true });
    mkdirSync(mediaDir, { recursive: true });
    const imgPath = join(mediaDir, 'final.png');
    writeFileSync(imgPath, SAMPLE_PNG);

    try {
      const tests: ManifestTestEntry[] = [];
      for (let i = 0; i < 100; i += 1) {
        tests.push({
          id: `perf-${i}`,
          title: `Performance test number ${i}`,
          titlePath: ['perf.pw.ts', `Performance test number ${i}`],
          tags: [`@PERF-${Math.floor(i / 10)}`],
          projectName: 'chromium',
          file: 'tests/perf.pw.ts',
          line: i + 1,
          column: 1,
          finalStatus: 'passed',
          expectedStatus: 'passed',
          outcome: 'passed',
          attempts: 1,
          durationMs: 100,
          assertionCount: 1,
          errors: [],
          attachments: [{ name: 'screenshot', contentType: 'image/png', path: imgPath }],
          outputDir: '',
        });
      }

      const manifest: ManifestDocument = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        runId: 'perf-run',
        startedAt: '2026-12-27T10:00:00.000Z',
        finishedAt: '2026-12-27T10:00:10.000Z',
        playwrightVersion: '1.66.1',
        projectRoot,
        configPath: join(projectRoot, 'playwright.config.ts'),
        complete: true,
        tests,
      };

      const start = performance.now();
      const res = publishEvidence({
        manifest,
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:10.000Z',
        runId: 'perf-run',
      });
      const elapsedMs = performance.now() - start;

      expect(res.tickets.length).toBe(10);
      expect(elapsedMs).toBeLessThan(5000);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
