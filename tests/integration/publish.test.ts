import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, parse } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  TEST_OUTCOMES,
  TakeproofError,
  type EvidenceDocument,
  type ManifestDocument,
  type ManifestTestEntry,
  type TestOutcome,
} from '@takeproof/contracts';
import {
  EVIDENCE_MARKER_FILE,
  FAILED_SUBDIR,
  PREVIOUS_SUBDIR,
  publishEvidence,
} from '../../packages/core/src/publish/publish.js';

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

function makeTestEntry(overrides: Partial<ManifestTestEntry> = {}): ManifestTestEntry {
  return {
    id: 't-1',
    title: 'Invoice creation',
    titlePath: ['invoices.pw.ts', 'Invoice creation'],
    tags: ['@TMA-102'],
    projectName: 'chromium',
    file: 'tests/invoices.pw.ts',
    line: 4,
    column: 1,
    finalStatus: 'passed',
    expectedStatus: 'passed',
    outcome: 'passed',
    attempts: 1,
    durationMs: 250,
    assertionCount: 1,
    errors: [],
    attachments: [],
    outputDir: '',
    ...overrides,
  };
}

function makeManifest(tests: ManifestTestEntry[], projectRoot: string): ManifestDocument {
  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    runId: 'run-1',
    startedAt: '2026-12-27T10:00:00.000Z',
    finishedAt: '2026-12-27T10:00:01.000Z',
    playwrightVersion: '1.66.1',
    projectRoot,
    configPath: join(projectRoot, 'playwright.config.ts'),
    complete: true,
    tests,
  };
}

describe('publishing integration', () => {
  it('replaces only the tests that were run', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-replace-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });

    try {
      publishEvidence({
        manifest: makeManifest(
          [
            makeTestEntry({ id: 't-1', title: 'Test One', tags: ['@TMA-1'] }),
            makeTestEntry({ id: 't-2', title: 'Test Two', tags: ['@TMA-1'] }),
          ],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });

      // Re-run only Test One
      publishEvidence({
        manifest: makeManifest(
          [makeTestEntry({ id: 't-1', title: 'Test One', tags: ['@TMA-1'], durationMs: 999 })],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T11:00:00.000Z',
        runId: 'r2',
      });

      const doc1 = JSON.parse(
        readFileSync(join(outputDir, 'TMA-1', 'test-one', EVIDENCE_MARKER_FILE), 'utf8'),
      ) as EvidenceDocument;
      const doc2 = JSON.parse(
        readFileSync(join(outputDir, 'TMA-1', 'test-two', EVIDENCE_MARKER_FILE), 'utf8'),
      ) as EvidenceDocument;

      expect(doc1.durationMs).toBe(999);
      expect(doc1.generatedAt).toBe('2026-12-27T11:00:00.000Z');
      expect(doc2.generatedAt).toBe('2026-12-27T10:00:00.000Z');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('never changes a folder without the marker', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-unmarked-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });
    const userFolder = join(outputDir, 'TMA-1', 'invoice-creation');
    mkdirSync(userFolder, { recursive: true });
    writeFileSync(join(userFolder, 'notes.txt'), 'do not touch', 'utf8');

    try {
      const res = publishEvidence({
        manifest: makeManifest(
          [makeTestEntry({ id: 't-1', title: 'Invoice creation', tags: ['@TMA-1'] })],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });

      // Original user folder untouched
      expect(readFileSync(join(userFolder, 'notes.txt'), 'utf8')).toBe('do not touch');
      expect(existsSync(join(userFolder, EVIDENCE_MARKER_FILE))).toBe(false);
      // Published under hash-suffixed folder with warning
      expect(res.warnings.length).toBeGreaterThan(0);
      const entry = res.tickets[0]?.entries[0];
      expect(entry?.folder).toMatch(/^invoice-creation-[0-9a-f]{8}$/);
      expect(entry?.evidence.warnings).toContain('folder-collision-protected');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('an interruption at each step leaves the old or the new evidence, never a mixture', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-atomic-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });

    try {
      publishEvidence({
        manifest: makeManifest(
          [makeTestEntry({ id: 't-1', title: 'Atomic Test', tags: ['@TMA-1'], durationMs: 111 })],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });

      // Interruption at 'staged' leaves old evidence intact
      expect(() =>
        publishEvidence({
          manifest: makeManifest(
            [makeTestEntry({ id: 't-1', title: 'Atomic Test', tags: ['@TMA-1'], durationMs: 222 })],
            projectRoot,
          ),
          outputDir,
          projectRoot,
          generatedAt: '2026-12-27T11:00:00.000Z',
          runId: 'r2',
          hooks: {
            onStep(step) {
              if (step === 'staged') throw new Error('Simulated crash at staged');
            },
          },
        }),
      ).toThrow();

      const afterStagedCrash = JSON.parse(
        readFileSync(join(outputDir, 'TMA-1', 'atomic-test', EVIDENCE_MARKER_FILE), 'utf8'),
      ) as EvidenceDocument;
      expect(afterStagedCrash.durationMs).toBe(111);

      // Interruption at 'moved-new' leaves complete new evidence
      expect(() =>
        publishEvidence({
          manifest: makeManifest(
            [makeTestEntry({ id: 't-1', title: 'Atomic Test', tags: ['@TMA-1'], durationMs: 333 })],
            projectRoot,
          ),
          outputDir,
          projectRoot,
          generatedAt: '2026-12-27T12:00:00.000Z',
          runId: 'r3',
          hooks: {
            onStep(step) {
              if (step === 'moved-new') throw new Error('Simulated crash after move');
            },
          },
        }),
      ).toThrow();

      const afterMoveCrash = JSON.parse(
        readFileSync(join(outputDir, 'TMA-1', 'atomic-test', EVIDENCE_MARKER_FILE), 'utf8'),
      ) as EvidenceDocument;
      expect(afterMoveCrash.durationMs).toBe(333);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a test that now fails moves its evidence to _previous and no failed test appears outside _failed', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-prev-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });

    try {
      // First run: passes
      publishEvidence({
        manifest: makeManifest(
          [
            makeTestEntry({
              id: 't-1',
              title: 'Checkout Flow',
              tags: ['@TMA-5'],
              outcome: 'passed',
            }),
          ],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });
      expect(existsSync(join(outputDir, 'TMA-5', 'checkout-flow', EVIDENCE_MARKER_FILE))).toBe(
        true,
      );

      // Second run: fails -> old evidence moves to _previous, new failure goes to _failed
      publishEvidence({
        manifest: makeManifest(
          [
            makeTestEntry({
              id: 't-1',
              title: 'Checkout Flow',
              tags: ['@TMA-5'],
              outcome: 'failed',
              finalStatus: 'failed',
            }),
          ],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T11:00:00.000Z',
        runId: 'r2',
      });

      expect(existsSync(join(outputDir, 'TMA-5', 'checkout-flow'))).toBe(false);
      expect(
        existsSync(
          join(outputDir, 'TMA-5', PREVIOUS_SUBDIR, 'checkout-flow', EVIDENCE_MARKER_FILE),
        ),
      ).toBe(true);
      expect(
        existsSync(join(outputDir, 'TMA-5', FAILED_SUBDIR, 'checkout-flow', EVIDENCE_MARKER_FILE)),
      ).toBe(true);

      // Prove across every outcome of TEST_OUTCOMES that only passed & passed-on-retry appear outside _failed
      const outcomeEntries = TEST_OUTCOMES.map((outcome: TestOutcome, idx) =>
        makeTestEntry({
          id: `out-${idx}`,
          title: `Outcome ${outcome}`,
          tags: ['@TMA-999'],
          outcome,
          finalStatus:
            outcome === 'failed' ? 'failed' : outcome === 'skipped' ? 'skipped' : 'passed',
        }),
      );
      const allRes = publishEvidence({
        manifest: makeManifest(outcomeEntries, projectRoot),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T12:00:00.000Z',
        runId: 'r3',
      });
      const tmaAll = allRes.tickets.find((t) => t.ticket === 'TMA-999')!;
      const topLevelOutcomes = tmaAll.entries
        .filter((e) => !e.isFailed)
        .map((e) => e.evidence.outcome);
      const failedOutcomes = tmaAll.entries
        .filter((e) => e.isFailed)
        .map((e) => e.evidence.outcome);
      expect(topLevelOutcomes.sort()).toEqual(['passed', 'passed-on-retry']);
      expect(failedOutcomes).toEqual(['failed']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('collects attached images and PNG files of the output folder without duplicates', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-imgs-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    const testOutDir = join(dir, 'pw-out-test');
    mkdirSync(projectRoot, { recursive: true });
    mkdirSync(testOutDir, { recursive: true });

    try {
      const attachedPath = join(testOutDir, 'attached-step.png');
      const writtenPath = join(testOutDir, 'manual-step.png');
      const finalPath = join(testOutDir, 'test-finished-1.png');
      writeFileSync(attachedPath, SAMPLE_PNG);
      writeFileSync(writtenPath, SAMPLE_PNG);
      writeFileSync(finalPath, SAMPLE_PNG);

      const res = publishEvidence({
        manifest: makeManifest(
          [
            makeTestEntry({
              id: 't-img',
              title: 'Image Order',
              tags: ['@TMA-9'],
              outputDir: testOutDir,
              attachments: [
                { name: 'step one', contentType: 'image/png', path: attachedPath },
                { name: 'screenshot', contentType: 'image/png', path: finalPath },
              ],
            }),
          ],
          projectRoot,
        ),
        outputDir,
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });

      const doc = res.tickets[0]?.entries[0]?.evidence;
      expect(doc?.images.map((i) => i.fileName)).toEqual([
        '01-step-one.png',
        '02-manual-step.png',
        '99-final.png',
      ]);
      // Ensure no absolute paths exist inside evidence.json
      const rawJson = readFileSync(
        join(outputDir, 'TMA-9', 'image-order', EVIDENCE_MARKER_FILE),
        'utf8',
      );
      expect(rawJson).not.toContain(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('tests that share a title keep their own evidence when they run separately', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-siblings-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });
    const a = makeTestEntry({ id: 'id-a', title: 'Create invoice', file: 'tests/a.pw.ts' });
    const b = makeTestEntry({ id: 'id-b', title: 'Create invoice', file: 'tests/b.pw.ts' });
    const c = makeTestEntry({ id: 'id-c', title: 'Create invoice!', file: 'tests/c.pw.ts' });
    let runs = 0;
    const publish = (tests: ManifestTestEntry[]) => {
      runs += 1;
      const res = publishEvidence({
        manifest: makeManifest(tests, projectRoot),
        outputDir,
        projectRoot,
        generatedAt: `2026-12-27T10:00:0${runs}.000Z`,
        runId: `r${runs}`,
      });
      return new Map(
        (res.tickets[0]?.entries ?? []).map((e) => [
          `${e.evidence.testId}${e.isFailed ? ':failed' : ''}`,
          e.folder,
        ]),
      );
    };

    try {
      const first = publish([a]);
      expect(first.get('id-a')).toBe('create-invoice');

      // b does not overwrite a, and a keeps its folder
      const second = publish([b]);
      expect(second.size).toBe(2);
      expect(second.get('id-a')).toBe('create-invoice');
      expect(second.get('id-b')).toMatch(/^create-invoice-[0-9a-f]{8}$/);

      // Running all of them together changes no folder and leaves no duplicate
      const third = publish([a, b, c]);
      expect(third.size).toBe(3);
      expect(third.get('id-a')).toBe(second.get('id-a'));
      expect(third.get('id-b')).toBe(second.get('id-b'));
      expect(readdirSync(join(outputDir, 'TMA-102')).length).toBe(3);

      // b fails alone: only its own old evidence stops being current
      const fourth = publish([{ ...b, outcome: 'failed', finalStatus: 'failed' }]);
      expect([...fourth.keys()].sort()).toEqual(['id-a', 'id-b:failed', 'id-c']);
      const previous = join(outputDir, 'TMA-102', PREVIOUS_SUBDIR);
      expect(readdirSync(previous)).toEqual([second.get('id-b')]);

      // b passes again: its failure disappears and the others stay
      const fifth = publish([b]);
      expect([...fifth.keys()].sort()).toEqual(['id-a', 'id-b', 'id-c']);
      expect(fifth.get('id-b')).toBe(second.get('id-b'));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a failure retires the old evidence that several projects published under another name', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-projects-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });
    const a = makeTestEntry({ id: 'id-a', title: 'Home', projectName: 'desktop' });
    const b = makeTestEntry({ id: 'id-b', title: 'Home', projectName: 'mobile' });
    const base = { outputDir, projectRoot, generatedAt: '2026-12-27T10:00:00.000Z' };

    try {
      publishEvidence({ ...base, manifest: makeManifest([a, b], projectRoot), runId: 'r1' });
      const res = publishEvidence({
        ...base,
        manifest: makeManifest([{ ...a, outcome: 'failed', finalStatus: 'failed' }], projectRoot),
        runId: 'r2',
      });
      const entries = res.tickets[0]!.entries;
      expect(entries.filter((e) => !e.isFailed).map((e) => e.evidence.testId)).toEqual(['id-b']);
      expect(entries.filter((e) => e.isFailed).map((e) => e.evidence.testId)).toEqual(['id-a']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('duplicates left by an earlier version are cleaned when their test runs again', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-dups-'));
    const projectRoot = join(dir, 'project');
    const outputDir = join(dir, 'delivery');
    mkdirSync(projectRoot, { recursive: true });
    const a = makeTestEntry({ id: 'id-a', title: 'Create invoice' });
    const base = { outputDir, projectRoot, generatedAt: '2026-12-27T10:00:00.000Z' };

    try {
      publishEvidence({ ...base, manifest: makeManifest([a], projectRoot), runId: 'r1' });
      const ticketDir = join(outputDir, 'TMA-102');
      cpSync(join(ticketDir, 'create-invoice'), join(ticketDir, 'create-invoice-0badc0de'), {
        recursive: true,
      });
      const res = publishEvidence({
        ...base,
        manifest: makeManifest([{ ...a, outcome: 'failed', finalStatus: 'failed' }], projectRoot),
        runId: 'r2',
      });
      expect(res.tickets[0]!.entries.map((e) => e.isFailed)).toEqual([true]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('only the capture Playwright takes at the end is the final one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-final-'));
    const projectRoot = join(dir, 'project');
    const testOutDir = join(dir, 'pw-out-test');
    mkdirSync(projectRoot, { recursive: true });
    mkdirSync(join(testOutDir, 'attachments'), { recursive: true });
    const image = (name: string, file: string) => {
      const path = join(testOutDir, file);
      writeFileSync(path, SAMPLE_PNG);
      return { name, contentType: 'image/png', path };
    };

    try {
      const res = publishEvidence({
        manifest: makeManifest(
          [
            makeTestEntry({
              outputDir: testOutDir,
              attachments: [
                image('screenshot after login', 'attachments/screenshot-after-login-1a2b.png'),
                image('screenshot', 'attachments/screenshot-3c4d.png'),
                image('screenshot', 'test-finished-1.png'),
                image('screenshot', 'test-failed-2.png'),
              ],
            }),
          ],
          projectRoot,
        ),
        outputDir: join(dir, 'delivery'),
        projectRoot,
        generatedAt: '2026-12-27T10:00:00.000Z',
        runId: 'r1',
      });
      expect(res.tickets[0]!.entries[0]!.evidence.images.map((i) => i.fileName)).toEqual([
        '01-screenshot-after-login.png',
        '02-screenshot.png',
        '99-final.png',
        '99-final-2.png',
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses dangerous delivery folders', () => {
    const dir = mkdtempSync(join(tmpdir(), 'tp-pub-danger-'));
    const projectRoot = join(dir, 'nested', 'project');
    mkdirSync(projectRoot, { recursive: true });
    const driveRoot = parse(projectRoot).root;

    try {
      for (const badOutput of [projectRoot, dir, driveRoot]) {
        let caught: unknown;
        try {
          publishEvidence({
            manifest: makeManifest([makeTestEntry()], projectRoot),
            outputDir: badOutput,
            projectRoot,
            generatedAt: '2026-12-27T10:00:00.000Z',
            runId: 'r1',
          });
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(TakeproofError);
        expect((caught as TakeproofError).code).toBe('DANGEROUS_OUTPUT_DIR');
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
