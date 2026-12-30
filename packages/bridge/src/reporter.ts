import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

export const EVENT_LINE_PREFIX = 'TAKEPROOF_EVENT:';

interface ReporterOptions {
  manifestPath: string;
  runId: string;
  projectRoot: string;
  configPath: string;
  playwrightVersion: string;
  loginProjects?: string[];
  selectedTestIds?: string[];
}

type TestOutcome = 'passed' | 'passed-on-retry' | 'failed' | 'expected-failure' | 'skipped';

interface ManifestTestEntry {
  id: string;
  title: string;
  titlePath: string[];
  tags: string[];
  projectName: string;
  file: string;
  line: number;
  column: number;
  finalStatus: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
  expectedStatus: 'passed' | 'failed' | 'timedOut' | 'skipped' | 'interrupted';
  outcome: TestOutcome;
  attempts: number;
  durationMs: number;
  assertionCount: number;
  errors: {
    message: string;
    stack?: string;
    location?: { file: string; line: number; column: number };
  }[];
  attachments: {
    name: string;
    contentType: string;
    path?: string;
  }[];
  outputDir: string;
  finalUrl?: string;
  ownContextNoVideo?: boolean;
  isLoginProject?: boolean;
}

function toPosixRelative(root: string, target: string): string {
  return relative(root, target).replace(/\\/g, '/');
}

const EXTENSION_BY_CONTENT_TYPE: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg',
  'video/webm': '.webm',
  'video/mp4': '.mp4',
};

function computeOutcome(expectedStatus: string, finalStatus: string, retry: number): TestOutcome {
  if (expectedStatus === 'skipped' || finalStatus === 'skipped') {
    return 'skipped';
  }
  if (expectedStatus === 'failed') {
    if (finalStatus === 'failed' || finalStatus === 'timedOut') {
      return 'expected-failure';
    }
    return 'failed';
  }
  if (finalStatus === 'passed') {
    return retry > 0 ? 'passed-on-retry' : 'passed';
  }
  return 'failed';
}

export class TakeproofReporter {
  private readonly options: ReporterOptions;
  private readonly loginProjects: Set<string>;
  private readonly entries = new Map<string, ManifestTestEntry>();
  private readonly assertionsByAttempt = new Map<string, number>();
  private eventId = 0;
  private savedBodies = 0;
  private startedAt = '';

  constructor(options: ReporterOptions) {
    this.options = options;
    this.loginProjects = new Set(options.loginProjects ?? []);
  }

  private emit(payload: Record<string, unknown>): void {
    this.eventId += 1;
    const event = {
      id: this.eventId,
      runId: this.options.runId,
      timestamp: new Date().toISOString(),
      ...payload,
    };
    process.stdout.write(`${EVENT_LINE_PREFIX}${JSON.stringify(event)}\n`);
  }

  /**
   * Images and videos attached with `body` exist only in memory, so they are saved in the working folder (FR-3).
   */
  private saveAttachmentBody(att: any): string | undefined {
    const extension = EXTENSION_BY_CONTENT_TYPE[String(att?.contentType ?? '')];
    if (!att?.body || !extension) return undefined;
    const dir = join(dirname(this.options.manifestPath), 'attachment-bodies');
    mkdirSync(dir, { recursive: true });
    this.savedBodies += 1;
    const filePath = join(dir, `${this.savedBodies}${extension}`);
    writeFileSync(filePath, att.body);
    return filePath;
  }

  onError(error: any): void {
    // Errors outside the tests are in no result, and this reporter replaces the one that prints them
    process.stderr.write(`${String(error?.message ?? error?.value ?? error)}\n`);
  }

  printsToStdio(): boolean {
    return true;
  }

  onBegin(_config: any, suite: any): void {
    this.startedAt = new Date().toISOString();
    const totalTests = typeof suite?.allTests === 'function' ? suite.allTests().length : 0;
    this.emit({ type: 'run-started', totalTests });
  }

  onTestBegin(test: any, result: any): void {
    const key = `${test.id}#${result.retry ?? 0}`;
    this.assertionsByAttempt.set(key, 0);
    const projectName = test.parent?.project?.()?.name ?? '';
    this.emit({
      type: 'test-started',
      testId: String(test.id),
      title: String(test.title),
      projectName: String(projectName),
    });
  }

  onStepBegin(test: any, result: any, step: any): void {
    if (step?.category === 'expect') {
      const key = `${test.id}#${result.retry ?? 0}`;
      this.assertionsByAttempt.set(key, (this.assertionsByAttempt.get(key) ?? 0) + 1);
    }
  }

  onTestEnd(test: any, result: any): void {
    const retry = typeof result.retry === 'number' ? result.retry : 0;
    const key = `${test.id}#${retry}`;
    const assertionCount = this.assertionsByAttempt.get(key) ?? 0;

    const projectName = String(test.parent?.project?.()?.name ?? '');
    const isLoginProject = this.loginProjects.has(projectName);
    const expectedStatus = String(
      test.expectedStatus ?? 'passed',
    ) as ManifestTestEntry['expectedStatus'];
    const finalStatus = String(result.status ?? 'failed') as ManifestTestEntry['finalStatus'];
    const outcome = computeOutcome(expectedStatus, finalStatus, retry);

    const rawTitlePath: string[] =
      typeof test.titlePath === 'function'
        ? test.titlePath().filter(Boolean)
        : [String(test.title)];
    const tags: string[] = Array.isArray(test.tags) ? test.tags.map(String) : [];
    const file = test.location?.file
      ? toPosixRelative(this.options.projectRoot, String(test.location.file))
      : '';
    const line = typeof test.location?.line === 'number' ? test.location.line : 0;
    const column = typeof test.location?.column === 'number' ? test.location.column : 0;

    const errors = (Array.isArray(result.errors) ? result.errors : []).map((err: any) => ({
      message: String(err?.message ?? err?.value ?? ''),
      ...(err?.stack ? { stack: String(err.stack) } : {}),
      ...(err?.location
        ? {
            location: {
              file: toPosixRelative(this.options.projectRoot, String(err.location.file ?? '')),
              line: Number(err.location.line ?? 0),
              column: Number(err.location.column ?? 0),
            },
          }
        : {}),
    }));

    const attachments = (Array.isArray(result.attachments) ? result.attachments : []).map(
      (att: any) => {
        // Login projects are never photographed (FR-17)
        const path = att?.path ?? (isLoginProject ? undefined : this.saveAttachmentBody(att));
        return {
          name: String(att?.name ?? ''),
          contentType: String(att?.contentType ?? 'application/octet-stream'),
          ...(path ? { path: String(path) } : {}),
        };
      },
    );

    // Check optional final URL attachment produced by session monitor / bridge
    let finalUrl: string | undefined;
    const urlAtt = attachments.find((a: { name: string }) => a.name === '__takeproof_final_url');
    if (urlAtt) {
      const rawAtt = (result.attachments as any[]).findLast(
        (a: any) => a?.name === '__takeproof_final_url',
      );
      if (rawAtt?.body) {
        finalUrl = Buffer.from(rawAtt.body).toString('utf8').trim();
      }
    }

    const visibleAttachments = attachments.filter(
      (a: { name: string }) => !a.name.startsWith('__takeproof_'),
    );

    const hasVideo = visibleAttachments.some((a: { contentType: string }) =>
      a.contentType.startsWith('video/'),
    );
    const ownContextNoVideo =
      !isLoginProject && (outcome === 'passed' || outcome === 'passed-on-retry') && !hasVideo;

    const entry: ManifestTestEntry = {
      id: String(test.id),
      title: String(test.title),
      titlePath: rawTitlePath,
      tags,
      projectName,
      file,
      line,
      column,
      finalStatus,
      expectedStatus,
      outcome,
      attempts: retry + 1,
      durationMs: typeof result.duration === 'number' ? result.duration : 0,
      assertionCount,
      errors,
      attachments: visibleAttachments,
      outputDir: String(result.outputDir ?? ''),
      ...(finalUrl ? { finalUrl } : {}),
      ...(ownContextNoVideo ? { ownContextNoVideo: true } : {}),
      ...(isLoginProject ? { isLoginProject: true } : {}),
    };

    this.entries.set(entry.id, entry);

    // Only emit test-finished for final attempt (or non-retrying outcome)
    const maxRetries = typeof test.retries === 'number' ? test.retries : 0;
    const willRetry = finalStatus !== 'passed' && finalStatus !== 'skipped' && retry < maxRetries;
    if (!willRetry) {
      this.emit({
        type: 'test-finished',
        testId: entry.id,
        title: entry.title,
        projectName: entry.projectName,
        outcome: entry.outcome,
        durationMs: entry.durationMs,
      });
    }
  }

  onEnd(result: any): void {
    const finishedAt = new Date().toISOString();
    const tests = Array.from(this.entries.values());
    const complete = result?.status !== 'interrupted';

    const manifest = {
      schemaVersion: 1,
      runId: this.options.runId,
      startedAt: this.startedAt || finishedAt,
      finishedAt,
      playwrightVersion: this.options.playwrightVersion,
      projectRoot: this.options.projectRoot,
      configPath: this.options.configPath,
      complete,
      tests,
    };

    mkdirSync(dirname(this.options.manifestPath), { recursive: true });
    const tempPath = `${this.options.manifestPath}.tmp`;
    writeFileSync(tempPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
    renameSync(tempPath, this.options.manifestPath);

    let passed = 0;
    let failed = 0;
    let skipped = 0;
    let expectedFailure = 0;
    for (const t of tests) {
      if (t.outcome === 'passed' || t.outcome === 'passed-on-retry') passed += 1;
      else if (t.outcome === 'failed') failed += 1;
      else if (t.outcome === 'skipped') skipped += 1;
      else if (t.outcome === 'expected-failure') expectedFailure += 1;
    }

    this.emit({
      type: 'run-finished',
      exitCode: failed > 0 ? 1 : 0,
      passed,
      failed,
      skipped,
      expectedFailure,
    });
  }
}

export default TakeproofReporter;
