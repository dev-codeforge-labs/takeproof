import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  EXIT_CODES,
  TakeproofError,
  isPublishableOutcome,
  type DiagnosisResult,
  type DiscoveredTest,
  type ExitCode,
  type LanguageCode,
  type ManifestDocument,
  type RunOptions,
  type RunProgressEvent,
} from '@takeproof/contracts';
import { detectLanguage } from '@takeproof/i18n';
import { diagnoseFailure } from './diagnosis/index.js';
import { discoverProject } from './discovery/index.js';
import { resolveDataLocations, type DataLocations } from './paths.js';
import {
  assertSafeDeliveryFolder,
  publishEvidence,
  type CompressedVideoRef,
  type PublishResult,
} from './publish/publish.js';
import { detectTicketsForTest, fullTitleOf } from './publish/ticket.js';
import { FingerprintStore } from './repair/fingerprints.js';
import { readProbeRecords } from './repair/service.js';
import { discoverProjectBaseUrl, executePlaywrightRun, listPlaywrightTests } from './run/runner.js';
import { removeWorkingPath } from './run/working-folders.js';
import {
  createSystemClock,
  createSystemIdGenerator,
  type Clock,
  type IdGenerator,
} from './runtime.js';
import { checkSession, isSameAppAddress, prepareSessionFilesForRun } from './session/check.js';
import { SessionStore } from './session/store.js';
import { resolveSettings } from './settings/index.js';
import { writeTicketSummary } from './summary/index.js';
import { compressVideosBatch, type BatchVideoItem } from './video/index.js';

export interface GenerateCallbacks {
  onEvent?: (event: RunProgressEvent) => void;
  onLog?: (line: string) => void;
}

export interface GenerateRuntimeDeps {
  locations?: DataLocations;
  clock?: Clock;
  idGenerator?: IdGenerator;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  storageStatePath?: string;
  sessionStoragePath?: string;
  sessionOrigin?: string;
  sessionLoginUrl?: string;
  noDeps?: boolean;
  probeMode?: 'off' | 'learn' | 'repair' | 'trial';
  probeOutputPath?: string;
}

export interface GenerateFailureItem {
  testId: string;
  title: string;
  projectName: string;
  tickets: string[];
  file: string;
  line: number;
  diagnosis: DiagnosisResult;
}

export interface GenerateResult {
  schemaVersion: number;
  runId: string;
  exitCode: ExitCode;
  outputDir: string;
  playwrightVersion: string;
  counts: {
    total: number;
    passed: number;
    passedOnRetry: number;
    failed: number;
    skipped: number;
    expectedFailure: number;
    noAssertions: number;
    ownContextNoVideo: number;
  };
  tickets: {
    ticket: string;
    passedCount: number;
    failedCount: number;
    summaryFile: string;
  }[];
  failures: GenerateFailureItem[];
  /** Output of Playwright when it reports an error that belongs to no test. */
  runnerError?: string;
  warnings: string[];
  manifest: ManifestDocument;
}

export async function listTests(
  options: Pick<
    RunOptions,
    'testsDir' | 'configPath' | 'ticket' | 'grep' | 'project' | 'ticketPattern'
  >,
  deps: { locations?: DataLocations; env?: Record<string, string | undefined> } = {},
): Promise<{
  projectRoot: string;
  configPath: string;
  playwrightVersion: string;
  tests: DiscoveredTest[];
}> {
  const locations = deps.locations ?? resolveDataLocations();
  const settings = resolveSettings(
    { ...(options.ticketPattern ? { ticketPattern: options.ticketPattern } : {}) },
    locations,
  );
  const project = discoverProject(options.testsDir, options.configPath);
  const tests = await listPlaywrightTests(project, {
    filter: {
      ...(options.grep ? { grep: options.grep } : {}),
      ...(options.ticket ? { ticket: options.ticket } : {}),
      ...(options.project ? { project: options.project } : {}),
    },
    ticketPattern: settings.ticketPattern,
    env: deps.env,
  });

  return {
    projectRoot: project.projectRoot,
    configPath: project.configPath,
    playwrightVersion: project.playwrightVersion,
    tests,
  };
}

export async function generate(
  options: RunOptions & { outputDir: string },
  callbacks: GenerateCallbacks = {},
  deps: GenerateRuntimeDeps = {},
): Promise<GenerateResult> {
  const locations = deps.locations ?? resolveDataLocations();
  const clock = deps.clock ?? createSystemClock();
  const idGen = deps.idGenerator ?? createSystemIdGenerator();

  const settings = resolveSettings(
    {
      ...(options.lang ? { lang: options.lang } : {}),
      ...(options.evidenceLang ? { evidenceLang: options.evidenceLang } : {}),
      ...(options.ticketPattern ? { ticketPattern: options.ticketPattern } : {}),
      ...(options.slowMo !== undefined ? { slowMo: options.slowMo } : {}),
      ...(options.viewportWidth !== undefined ? { viewportWidth: options.viewportWidth } : {}),
      ...(options.viewportHeight !== undefined ? { viewportHeight: options.viewportHeight } : {}),
      ...(options.crf !== undefined ? { crf: options.crf } : {}),
      ...(options.maxSizeMb !== undefined ? { maxSizeMb: options.maxSizeMb } : {}),
      ...(options.ffmpegPath !== undefined ? { ffmpegPath: options.ffmpegPath } : {}),
      ...(options.channel !== undefined ? { channel: options.channel } : {}),
    },
    locations,
  );

  const uiLang: LanguageCode = detectLanguage({
    cliLang: options.lang,
    settingsLang: settings.lang,
  });
  const evidenceLang: LanguageCode = detectLanguage({
    cliLang: options.evidenceLang,
    settingsLang: settings.evidenceLang ?? uiLang,
  });

  const project = discoverProject(options.testsDir, options.configPath);
  const resolvedOutput = resolve(options.outputDir);
  assertSafeDeliveryFolder(resolvedOutput, project.projectRoot);

  let eventSeq = 100_000;
  const emitPhase = (
    runId: string,
    phase: 'running' | 'compressing' | 'publishing' | 'repairing',
  ) => {
    eventSeq += 1;
    callbacks.onEvent?.({
      id: eventSeq,
      type: 'phase-changed',
      runId,
      timestamp: clock.isoNow(),
      phase,
    });
  };

  let storageStatePath = deps.storageStatePath;
  let sessionStoragePath = deps.sessionStoragePath;
  let sessionOrigin = deps.sessionOrigin;
  let sessionLoginUrl = deps.sessionLoginUrl;
  // When signing in and working share the address, ending there does not mean that the session was lost
  let isLoginAddressShared = false;
  let noDeps = deps.noDeps;
  let preparedSessionCleanup: (() => void) | undefined;
  let activeSessionStore: SessionStore | undefined;
  const sessionTempDir = join(locations.workingBaseDir, `sess-${idGen.hex(6)}`);

  if (options.sessionName && !storageStatePath) {
    activeSessionStore = new SessionStore({ locations, clock });
    const baseUrl = await discoverProjectBaseUrl(project, deps.env);
    let targetOrigin: string | undefined;
    if (baseUrl) {
      try {
        targetOrigin = new URL(baseUrl).origin;
      } catch {
        targetOrigin = undefined;
      }
    }
    const checkRes = await checkSession({
      project,
      store: activeSessionStore,
      name: options.sessionName,
      targetOrigin,
      channel: settings.channel,
    });
    if (!checkRes.valid) {
      throw new TakeproofError('SESSION_EXPIRED', {
        name: options.sessionName,
        expiresAt: checkRes.info.expiresAt,
      });
    }
    mkdirSync(sessionTempDir, { recursive: true });
    const prepared = await prepareSessionFilesForRun({
      store: activeSessionStore,
      name: options.sessionName,
      workingDir: sessionTempDir,
    });
    storageStatePath = prepared.storageStatePath;
    sessionStoragePath = prepared.sessionStoragePath;
    sessionOrigin = prepared.info.origin;
    sessionLoginUrl = prepared.info.loginUrl;
    isLoginAddressShared = isSameAppAddress(prepared.info.loginUrl, prepared.info.confirmUrl);
    noDeps = true;
    preparedSessionCleanup = () => {
      prepared.cleanup();
      removeWorkingPath(sessionTempDir);
    };
  }

  const learnProbePath =
    options.learn && !deps.probeOutputPath
      ? join(locations.workingBaseDir, `learn-probe-${idGen.hex(6)}.jsonl`)
      : deps.probeOutputPath;

  const removeLearnRecords = () => {
    if (learnProbePath && !deps.probeOutputPath) removeWorkingPath(learnProbePath);
  };

  let runResult;
  try {
    runResult = await executePlaywrightRun({
      project,
      filter: {
        ...(options.grep ? { grep: options.grep } : {}),
        ...(options.ticket ? { ticket: options.ticket } : {}),
        ...(options.project ? { project: options.project } : {}),
        ...(options.selectedTestIds ? { selectedTestIds: options.selectedTestIds } : {}),
      },
      ticketPattern: settings.ticketPattern,
      slowMo: settings.slowMo,
      viewportWidth: settings.viewportWidth,
      viewportHeight: settings.viewportHeight,
      workers: options.workers,
      storageStatePath,
      sessionStoragePath,
      sessionOrigin,
      recordFinalUrl: sessionLoginUrl !== undefined,
      channel: settings.channel,
      noDeps,
      probeMode: deps.probeMode ?? (options.learn ? 'learn' : 'off'),
      probeOutputPath: learnProbePath,
      locations,
      idGenerator: idGen,
      signal: deps.signal,
      env: deps.env,
      onEvent: callbacks.onEvent,
      onLog: callbacks.onLog,
    });
  } catch (err) {
    removeLearnRecords();
    throw err;
  } finally {
    preparedSessionCleanup?.();
  }

  const { manifest, workingDir, runId } = runResult;

  // P5.S2: Save fingerprints ONLY when --learn is enabled AND test passed on first attempt!
  if (options.learn && learnProbePath && existsSync(learnProbePath)) {
    try {
      const learnedTests = new Set(
        manifest.tests
          .filter((t) => !t.isLoginProject && t.outcome === 'passed' && t.attempts === 1)
          .map((t) => t.id),
      );
      const records = readProbeRecords(learnProbePath).flatMap((r) =>
        r.type === 'fingerprint' &&
        r.testId &&
        learnedTests.has(r.testId) &&
        r.file &&
        r.selectorText &&
        r.element
          ? [
              {
                testId: r.testId,
                file: r.file,
                line: r.line ?? 1,
                selectorText: r.selectorText,
                action: r.action ?? 'click',
                order: r.order ?? 0,
                element: r.element,
              },
            ]
          : [],
      );
      if (records.length > 0) {
        new FingerprintStore(project.projectRoot, locations).upsertMany(records, clock.isoNow());
      }
    } finally {
      removeLearnRecords();
    }
  }

  // Playwright versions that do not tell where a test ended leave only the state of the session (P3.S3)
  const failedTests = manifest.tests.filter((t) => !t.isLoginProject && t.outcome === 'failed');
  const hasFinalUrls = failedTests.some((t) => t.finalUrl);
  let isSessionLost = false;
  if (
    options.sessionName &&
    activeSessionStore &&
    failedTests.length > 0 &&
    (isLoginAddressShared || !hasFinalUrls)
  ) {
    try {
      const postCheck = await checkSession({
        project,
        store: activeSessionStore,
        name: options.sessionName,
        channel: settings.channel,
      });
      isSessionLost = !postCheck.valid;
    } catch {
      isSessionLost = true;
    }
  }

  // Diagnose failures
  const diagnoses = new Map<string, DiagnosisResult>();
  const failures: GenerateFailureItem[] = [];
  for (const t of manifest.tests) {
    // A failed login project is reported too: the tests that depend on it did not run (SPEC 10)
    if (t.outcome === 'failed') {
      const diag = diagnoseFailure({
        errors: t.errors,
        finalUrl: hasFinalUrls || !isSessionLost ? t.finalUrl : sessionLoginUrl,
        sessionLoginUrl: isLoginAddressShared && !isSessionLost ? undefined : sessionLoginUrl,
        projectRoot: project.projectRoot,
      });
      diagnoses.set(t.id, diag);
      failures.push({
        testId: t.id,
        title: t.title,
        projectName: t.projectName,
        tickets: detectTicketsForTest(t.tags, fullTitleOf(t), settings.ticketPattern),
        file: t.file,
        line: t.line,
        diagnosis: diag,
      });
    }
  }

  // Compress videos of relevant (passed, passed-on-retry, failed) tests
  emitPhase(runId, 'compressing');
  const compressedDir = join(workingDir, 'compressed');
  mkdirSync(compressedDir, { recursive: true });
  const batchItems: BatchVideoItem[] = [];
  const seenVideoPaths = new Set<string>();

  for (const t of manifest.tests) {
    if (t.isLoginProject) continue;
    if (!isPublishableOutcome(t.outcome) && t.outcome !== 'failed') continue;
    for (const att of t.attachments) {
      if (att.contentType.startsWith('video/') && att.path && existsSync(att.path)) {
        if (seenVideoPaths.has(att.path)) continue;
        seenVideoPaths.add(att.path);
        batchItems.push({
          inputPath: att.path,
          targetDir: compressedDir,
          baseName: `vid-${batchItems.length + 1}`,
        });
      }
    }
  }

  // A cancellation leaves nothing behind (FR-11). After another failure the folder lasts 24 hours (SPEC 5.4)
  const cancelIfAsked = () => {
    if (!deps.signal?.aborted) return;
    removeWorkingPath(workingDir);
    throw new TakeproofError('CANCELLED');
  };

  const compressedMap = new Map<string, CompressedVideoRef>();
  if (batchItems.length > 0) {
    const compressedResults = await compressVideosBatch(batchItems, {
      crf: settings.crf,
      maxSizeMb: settings.maxSizeMb,
      cliFfmpegPath: options.ffmpegPath,
      settingsFfmpegPath: settings.ffmpegPath,
      idGenerator: idGen,
      signal: deps.signal,
    }).catch((err: unknown) => {
      cancelIfAsked();
      throw err;
    });
    batchItems.forEach((item, idx) => {
      const res = compressedResults[idx];
      if (res) {
        compressedMap.set(item.inputPath, {
          sourcePath: item.inputPath,
          outputPath: res.outputPath,
          contentType: res.contentType,
          sizeBytes: res.sizeBytes,
          warnings: res.warnings,
        });
      }
    });
  }

  // Publish evidence; if publishing fails, keep workingDir and include its path in the error (P2.S5)
  emitPhase(runId, 'publishing');
  // Publishing is synchronous, so this is the last moment at which a cancellation can arrive (FR-11)
  cancelIfAsked();
  const generatedAt = clock.isoNow();
  let published: PublishResult;
  try {
    published = publishEvidence({
      manifest,
      outputDir: resolvedOutput,
      projectRoot: project.projectRoot,
      ticketPattern: settings.ticketPattern,
      generatedAt,
      compressedVideos: compressedMap,
      diagnoses,
      runId,
    });
  } catch (err) {
    if (err instanceof TakeproofError) {
      throw new TakeproofError(err.code, {
        ...err.params,
        workingDir,
      });
    }
    throw new TakeproofError('PUBLISH_FAILED', {
      path: resolvedOutput,
      workingDir,
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  // Compute per-ticket skipped and expected-failure counts for summaries
  const skippedByTicket = new Map<string, number>();
  const expectedFailByTicket = new Map<string, number>();
  for (const t of manifest.tests) {
    if (t.isLoginProject) continue;
    const tTickets = detectTicketsForTest(t.tags, fullTitleOf(t), settings.ticketPattern);
    for (const tk of tTickets) {
      if (t.outcome === 'skipped') {
        skippedByTicket.set(tk, (skippedByTicket.get(tk) ?? 0) + 1);
      } else if (t.outcome === 'expected-failure') {
        expectedFailByTicket.set(tk, (expectedFailByTicket.get(tk) ?? 0) + 1);
      }
    }
  }

  const ticketOutputs = published.tickets.map((tk) => {
    const summaryFile = writeTicketSummary({
      summary: tk,
      lang: evidenceLang,
      generatedAt,
      skippedCount: skippedByTicket.get(tk.ticket) ?? 0,
      expectedFailureCount: expectedFailByTicket.get(tk.ticket) ?? 0,
    });
    return {
      ticket: tk.ticket,
      passedCount: tk.passedCount,
      failedCount: tk.failedCount,
      summaryFile,
    };
  });

  // Delete working folder after successful publishing (SPEC 5.4)
  removeWorkingPath(workingDir);

  // Compute aggregate counts (excluding login projects)
  const visibleTests = manifest.tests.filter((t) => !t.isLoginProject);
  const counts = {
    total: visibleTests.length,
    passed: visibleTests.filter((t) => t.outcome === 'passed').length,
    passedOnRetry: visibleTests.filter((t) => t.outcome === 'passed-on-retry').length,
    failed: visibleTests.filter((t) => t.outcome === 'failed').length,
    skipped: visibleTests.filter((t) => t.outcome === 'skipped').length,
    expectedFailure: visibleTests.filter((t) => t.outcome === 'expected-failure').length,
    noAssertions: visibleTests.filter(
      (t) => isPublishableOutcome(t.outcome) && t.assertionCount === 0,
    ).length,
    ownContextNoVideo: visibleTests.filter(
      (t) => isPublishableOutcome(t.outcome) && t.ownContextNoVideo,
    ).length,
  };

  // Playwright also fails for reasons that belong to no test, such as a global teardown
  const runnerError =
    runResult.exitCode !== 0 && failures.length === 0
      ? runResult.rawOutputTail || `exit code ${runResult.exitCode}`
      : undefined;
  const exitCode: ExitCode =
    failures.length > 0 || runnerError !== undefined ? EXIT_CODES.FAILURE : EXIT_CODES.OK;

  return {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    runId,
    exitCode,
    outputDir: resolvedOutput,
    playwrightVersion: project.playwrightVersion,
    counts,
    tickets: ticketOutputs,
    failures,
    ...(runnerError !== undefined ? { runnerError } : {}),
    warnings: published.warnings,
    manifest,
  };
}
