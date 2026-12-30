import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import {
  EVENT_LINE_PREFIX,
  getBaseUrlReporterBundlePath,
  getReporterBundlePath,
  type BridgeTransformOptions,
} from '@takeproof/bridge';
import {
  DEFAULT_SETTINGS,
  TakeproofError,
  validateManifestDocument,
  type DiscoveredTest,
  type ManifestDocument,
  type RunProgressEvent,
} from '@takeproof/contracts';
import type { DiscoveredProject } from '../discovery/index.js';
import { resolveDataLocations, type DataLocations } from '../paths.js';
import { createSystemIdGenerator, type IdGenerator } from '../runtime.js';
import { killProcessTree } from './process-tree.js';
import {
  buildExactTestPattern,
  buildPathArgForPlaywright,
  extractTickets,
  filterDiscoveredTests,
  normalizePosixPath,
  type TestFilter,
} from './selection.js';
import { cleanupStaleTempConfigs, removeTempConfig, writeTempConfig } from './temp-config.js';
import {
  RUN_FOLDER_MARKER,
  cleanupStaleWorkingFolders,
  removeWorkingPath,
} from './working-folders.js';

interface PwJsonListReport {
  config?: { rootDir?: string };
  suites?: PwJsonSuite[];
  errors?: { message?: string }[];
}

interface PwJsonSuite {
  title: string;
  file?: string;
  suites?: PwJsonSuite[];
  specs?: PwJsonSpec[];
}

interface PwJsonSpec {
  id?: string;
  title: string;
  file: string;
  line: number;
  column: number;
  tags?: string[];
  tests: {
    projectName: string;
    projectId?: string;
  }[];
}

function stableTestId(projectName: string, file: string, titlePath: string[]): string {
  return createHash('sha1')
    .update(`${projectName}\0${file}\0${titlePath.join('\0')}`)
    .digest('hex')
    .slice(0, 16);
}

interface ListedTest {
  test: DiscoveredTest;
  exactPattern: string;
}

function flattenSuites(
  suites: readonly PwJsonSuite[],
  // `null` for the first level, whose suites are the files themselves
  parentTitles: readonly string[] | null,
  ticketPattern: string,
  projectRoot: string,
  rootDir: string,
  out: ListedTest[],
): void {
  for (const suite of suites) {
    const nextTitles =
      parentTitles === null ? [] : suite.title ? [...parentTitles, suite.title] : [...parentTitles];
    for (const spec of suite.specs ?? []) {
      const titlePath = [...nextTitles, spec.title];
      const tags = (spec.tags ?? []).map((t) => (t.startsWith('@') ? t : `@${t}`));
      const fullTitle = titlePath.join(' ');
      const tickets = extractTickets(tags, fullTitle, ticketPattern);
      // Playwright reports every file relative to its root folder, also for projects with their own `testDir`
      const normFile = normalizePosixPath(relative(projectRoot, resolve(rootDir, spec.file)));
      for (const testObj of spec.tests) {
        const projectName = testObj.projectName ?? '';
        const id = spec.id
          ? `${projectName}:${spec.id}`
          : stableTestId(projectName, normFile, titlePath);
        out.push({
          test: {
            id,
            title: spec.title,
            titlePath,
            tags,
            tickets,
            projectName,
            file: normFile,
            line: spec.line,
          },
          exactPattern: buildExactTestPattern({ projectName, suiteFile: spec.file, titlePath }),
        });
      }
    }
    if (suite.suites) {
      flattenSuites(suite.suites, nextTitles, ticketPattern, projectRoot, rootDir, out);
    }
  }
}

/** Enough for the stack of an error and the message before it. */
const MAX_TAIL_LENGTH = 4000;

/**
 * Parameters of an error of Playwright: what it printed, without the calls of the stack, or its exit code.
 */
function describeOutput(output: string, exitCode: number): { reason: string; tail: string } {
  const text = stripVTControlCharacters(output)
    .split('\n')
    .filter((line) => !/^\s+at .+:\d+/.test(line))
    .join('\n')
    .trim();
  return { reason: text || `exit code ${exitCode}`, tail: output };
}

export interface ListTestsOptions {
  filter?: TestFilter;
  ticketPattern?: string;
  env?: Record<string, string | undefined>;
}

export async function listPlaywrightTests(
  project: DiscoveredProject,
  options: ListTestsOptions = {},
): Promise<DiscoveredTest[]> {
  return (await listSelection(project, options)).matched.map((entry) => entry.test);
}

/**
 * Lists the tests with a reporter that writes to a file. The standard output is not used for data,
 * because the configuration and the tests of the project can print anything in it.
 */
async function runListing(
  project: DiscoveredProject,
  options: {
    reporter: string;
    outputVariable: string;
    projectName?: string;
    env?: Record<string, string | undefined>;
  },
): Promise<{ code: number; stdout: string; stderr: string; output: string | undefined }> {
  const args = [
    project.playwrightCliPath,
    'test',
    '--list',
    '-c',
    project.configPath,
    `--reporter=${options.reporter}`,
  ];
  if (options.projectName) {
    args.push('--project', options.projectName);
  }

  const outputDir = mkdtempSync(join(tmpdir(), 'takeproof-list-'));
  const outputFile = join(outputDir, 'output');
  try {
    const result = await new Promise<{ code: number; stdout: string; stderr: string }>(
      (resolveRun, rejectRun) => {
        const outChunks: string[] = [];
        const errChunks: string[] = [];
        const child = spawn(process.execPath, args, {
          cwd: project.projectRoot,
          env: { ...process.env, ...(options.env ?? {}), [options.outputVariable]: outputFile },
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        child.stdout.on('data', (c: Buffer) => outChunks.push(c.toString('utf8')));
        child.stderr.on('data', (c: Buffer) => errChunks.push(c.toString('utf8')));
        child.on('error', rejectRun);
        child.on('close', (exitCode) =>
          resolveRun({
            code: exitCode ?? 1,
            stdout: outChunks.join(''),
            stderr: errChunks.join(''),
          }),
        );
      },
    );
    return {
      ...result,
      output: existsSync(outputFile) ? readFileSync(outputFile, 'utf8') : undefined,
    };
  } finally {
    rmSync(outputDir, { recursive: true, force: true });
  }
}

async function listSelection(
  project: DiscoveredProject,
  options: ListTestsOptions,
): Promise<{ matched: ListedTest[]; isPartial: boolean }> {
  const { code, stdout, stderr, output } = await runListing(project, {
    reporter: 'json',
    outputVariable: 'PLAYWRIGHT_JSON_OUTPUT_FILE',
    projectName: options.filter?.project,
    env: options.env,
  });

  let report: PwJsonListReport;
  try {
    report = JSON.parse(output ?? '') as PwJsonListReport;
  } catch {
    if (code !== 0) {
      const { reason, tail } = describeOutput(
        stderr.trim().slice(-MAX_TAIL_LENGTH) || stdout.trim().slice(-MAX_TAIL_LENGTH),
        code,
      );
      throw new TakeproofError('RUN_FAILED_INCOMPLETE', { reason, tail });
    }
    return { matched: [], isPartial: false };
  }

  if (report.errors && report.errors.length > 0 && (!report.suites || report.suites.length === 0)) {
    const messages = report.errors.map((e) => e.message ?? '').join('\n');
    const { reason, tail } = describeOutput(messages.slice(-MAX_TAIL_LENGTH), code);
    throw new TakeproofError('RUN_FAILED_INCOMPLETE', { reason, tail });
  }

  const rootDir = report.config?.rootDir ?? project.projectRoot;

  const allTests: ListedTest[] = [];
  flattenSuites(
    report.suites ?? [],
    null,
    options.ticketPattern ?? DEFAULT_SETTINGS.ticketPattern,
    project.projectRoot,
    rootDir,
    allTests,
  );

  // Also infer folder filter from project.testsDir if it is a strict subfolder of projectRoot
  const effectiveFilter: TestFilter = {
    projectRoot: project.projectRoot,
    ...(options.filter ?? {}),
  };
  if (!effectiveFilter.folder) {
    const relTests = normalizePosixPath(relative(project.projectRoot, project.testsDir));
    if (relTests && relTests !== '.' && !relTests.startsWith('..')) {
      effectiveFilter.folder = project.testsDir;
    }
  }

  const kept = new Set(
    filterDiscoveredTests(
      allTests.map((entry) => entry.test),
      effectiveFilter,
    ),
  );
  const matched = allTests.filter((entry) => kept.has(entry.test));
  return { matched, isPartial: matched.length < allTests.length };
}

export async function discoverProjectBaseUrl(
  project: DiscoveredProject,
  env?: Record<string, string | undefined>,
): Promise<string | undefined> {
  try {
    const { output } = await runListing(project, {
      reporter: getBaseUrlReporterBundlePath(),
      outputVariable: 'TAKEPROOF_BASE_URL_FILE',
      env,
    });
    return output || undefined;
  } catch {
    return undefined;
  }
}

export interface ExecutePlaywrightRunOptions {
  project: DiscoveredProject;
  filter?: TestFilter;
  ticketPattern?: string;
  slowMo?: number;
  viewportWidth?: number;
  viewportHeight?: number;
  workers?: number;
  storageStatePath?: string;
  sessionStoragePath?: string;
  sessionOrigin?: string;
  recordFinalUrl?: boolean;
  channel?: string;
  noDeps?: boolean;
  probeMode?: 'off' | 'learn' | 'repair' | 'trial';
  probeOutputPath?: string;
  trialReplacement?: BridgeTransformOptions['trialReplacement'];
  locations?: DataLocations;
  idGenerator?: IdGenerator;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
  onEvent?: (event: RunProgressEvent) => void;
  onLog?: (line: string) => void;
}

export interface ExecutedRunResult {
  runId: string;
  workingDir: string;
  manifestPath: string;
  manifest: ManifestDocument;
  exitCode: number;
  rawOutputTail: string;
}

export async function executePlaywrightRun(
  options: ExecutePlaywrightRunOptions,
): Promise<ExecutedRunResult> {
  const { project } = options;
  const locations = options.locations ?? resolveDataLocations();
  const idGen = options.idGenerator ?? createSystemIdGenerator();
  const runId = idGen.hex(8);

  cleanupStaleTempConfigs(project.projectRoot);
  cleanupStaleWorkingFolders(locations.workingBaseDir);

  // Discover & filter tests first so selection never widens original config filters (FR-4)
  const { matched, isPartial } = await listSelection(project, {
    filter: options.filter,
    ticketPattern: options.ticketPattern,
    env: options.env,
  });

  if (matched.length === 0) {
    throw new TakeproofError('NO_TESTS_MATCHED', { path: project.testsDir });
  }

  const workingDir = resolve(locations.workingBaseDir, `run-${runId}`);
  const playwrightOutputDir = join(workingDir, 'pw-output');
  mkdirSync(playwrightOutputDir, { recursive: true });
  const manifestPath = join(workingDir, 'manifest.json');
  const optionsPath = join(workingDir, RUN_FOLDER_MARKER);

  // Any difference between the listing and the selection narrows the run, whatever filter caused it
  const selectedTestPatterns = isPartial ? matched.map((entry) => entry.exactPattern) : undefined;
  const selectedFiles = Array.from(new Set(matched.map((entry) => entry.test.file)));
  const selectedProjects = Array.from(
    new Set(matched.map((entry) => entry.test.projectName).filter((name) => name.length > 0)),
  );

  const bridgeOptions: BridgeTransformOptions = {
    workingDir: playwrightOutputDir,
    reporterPath: getReporterBundlePath(),
    manifestPath,
    runId,
    projectRoot: project.projectRoot,
    configPath: project.configPath,
    playwrightVersion: project.playwrightVersion,
    playwrightCorePkgPath: project.playwrightCorePkgPath,
    slowMo: options.slowMo ?? DEFAULT_SETTINGS.slowMo,
    viewportWidth: options.viewportWidth ?? DEFAULT_SETTINGS.viewportWidth,
    viewportHeight: options.viewportHeight ?? DEFAULT_SETTINGS.viewportHeight,
    ...(options.workers !== undefined ? { workers: options.workers } : {}),
    supportsVideoFps: project.capabilities.supportsVideoFps,
    // Older Chromium headless_shell.exe on Windows writes debug.log to its folder unconditionally (R3)
    ...(process.platform === 'win32' && !project.capabilities.supportsVideoFps
      ? { browserCwd: workingDir }
      : {}),
    ...(options.storageStatePath ? { storageStatePath: options.storageStatePath } : {}),
    ...(options.sessionStoragePath ? { sessionStoragePath: options.sessionStoragePath } : {}),
    ...(options.sessionOrigin ? { sessionOrigin: options.sessionOrigin } : {}),
    ...(options.recordFinalUrl ? { recordFinalUrl: true } : {}),
    ...(options.channel ? { channel: options.channel } : {}),
    ...(options.filter?.selectedTestIds
      ? { selectedTestIds: [...options.filter.selectedTestIds] }
      : {}),
    ...(selectedTestPatterns ? { selectedTestPatterns } : {}),
    ...(options.noDeps ? { skipLoginProjects: true } : {}),
    ...(options.probeMode ? { probeMode: options.probeMode } : {}),
    ...(options.probeOutputPath ? { probeOutputPath: options.probeOutputPath } : {}),
    ...(options.trialReplacement ? { trialReplacement: options.trialReplacement } : {}),
  };

  writeFileSync(optionsPath, JSON.stringify(bridgeOptions, null, 2), 'utf8');

  const tempConfigPath = writeTempConfig({
    originalConfigPath: project.configPath,
    runId,
    isEsm: project.isEsmProject,
  });

  const pwArgs = [project.playwrightCliPath, 'test'];
  // Files go first: `--project` accepts several values and would take them as project names
  if (isPartial && selectedFiles.length <= 20) {
    for (const file of selectedFiles) {
      pwArgs.push(buildPathArgForPlaywright(project.projectRoot, file));
    }
  }
  pwArgs.push('-c', tempConfigPath);
  if (isPartial) {
    // Projects without selected tests are left out, except those that a selected one depends on
    for (const name of selectedProjects) {
      pwArgs.push('--project', name);
    }
  } else if (options.filter?.project) {
    pwArgs.push('--project', options.filter.project);
  }
  if (options.noDeps) {
    pwArgs.push('--no-deps');
  }

  const tailLines: string[] = [];
  const pushTail = (line: string) => {
    tailLines.push(line);
    if (tailLines.length > 40) tailLines.shift();
  };

  let cancelled = false;

  try {
    if (options.signal?.aborted) {
      cancelled = true;
      throw new TakeproofError('CANCELLED');
    }

    const exitCode = await new Promise<number>((resolveRun, rejectRun) => {
      const child = spawn(process.execPath, pwArgs, {
        cwd: project.projectRoot,
        detached: process.platform !== 'win32',
        env: {
          ...process.env,
          ...(options.env ?? {}),
          CHROME_LOG_FILE: join(workingDir, 'chromium.log'),
          TAKEPROOF_OPTIONS: optionsPath,
          ...(options.storageStatePath ? { TAKEPROOF_SESSION_ACTIVE: '1' } : {}),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const onAbort = () => {
        cancelled = true;
        void killProcessTree(child);
      };
      options.signal?.addEventListener('abort', onAbort, { once: true });

      let stdoutBuffer = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdoutBuffer += chunk.toString('utf8');
        let idx = stdoutBuffer.indexOf('\n');
        while (idx !== -1) {
          const line = stdoutBuffer.slice(0, idx).replace(/\r$/, '');
          stdoutBuffer = stdoutBuffer.slice(idx + 1);
          if (line.startsWith(EVENT_LINE_PREFIX)) {
            try {
              const evt = JSON.parse(line.slice(EVENT_LINE_PREFIX.length)) as RunProgressEvent;
              options.onEvent?.(evt);
            } catch {
              // Ignore malformed event line
            }
          } else if (line.trim().length > 0) {
            pushTail(line);
            options.onLog?.(line);
          }
          idx = stdoutBuffer.indexOf('\n');
        }
      });

      let stderrBuffer = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderrBuffer += chunk.toString('utf8');
        let idx = stderrBuffer.indexOf('\n');
        while (idx !== -1) {
          const line = stderrBuffer.slice(0, idx).replace(/\r$/, '');
          stderrBuffer = stderrBuffer.slice(idx + 1);
          if (line.trim().length > 0) {
            pushTail(line);
            options.onLog?.(line);
          }
          idx = stderrBuffer.indexOf('\n');
        }
      });

      child.on('error', (err) => {
        options.signal?.removeEventListener('abort', onAbort);
        rejectRun(err);
      });

      child.on('close', (code) => {
        options.signal?.removeEventListener('abort', onAbort);
        if (stdoutBuffer.trim().length > 0 && !stdoutBuffer.startsWith(EVENT_LINE_PREFIX)) {
          pushTail(stdoutBuffer.trim());
        }
        if (stderrBuffer.trim().length > 0) {
          pushTail(stderrBuffer.trim());
        }
        resolveRun(code ?? 1);
      });
    });

    if (cancelled) {
      throw new TakeproofError('CANCELLED');
    }

    const { reason, tail } = describeOutput(tailLines.join('\n'), exitCode);
    if (!existsSync(manifestPath)) {
      if (/webServer|globalSetup|globalTeardown|EADDRINUSE/i.test(tail)) {
        throw new TakeproofError('WEBSERVER_OR_SETUP_FAILED', { reason, tail });
      }
      throw new TakeproofError('RUN_FAILED_INCOMPLETE', { reason, tail });
    }

    const rawManifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as unknown;
    const validation = validateManifestDocument(rawManifest, manifestPath);
    if (!validation.ok || !validation.value || !validation.value.complete) {
      throw new TakeproofError('RUN_FAILED_INCOMPLETE', { reason, tail });
    }

    // Only login projects were selected, and with a session they do not run (FR-17)
    if (options.noDeps && validation.value.tests.length === 0 && /No tests found/.test(tail)) {
      removeWorkingPath(workingDir);
      throw new TakeproofError('NO_TESTS_MATCHED', { path: project.testsDir });
    }

    // Playwright still ends the report when the web server or the global setup fails
    if (exitCode !== 0 && validation.value.tests.length === 0) {
      throw new TakeproofError('WEBSERVER_OR_SETUP_FAILED', { reason, tail });
    }

    return {
      runId,
      workingDir,
      manifestPath,
      manifest: validation.value,
      exitCode,
      rawOutputTail: tail,
    };
  } catch (err) {
    // A failed run keeps its folder for 24 hours, but a cancelled one leaves nothing (SPEC 5.4, FR-11)
    if (cancelled) removeWorkingPath(workingDir);
    throw err;
  } finally {
    removeTempConfig(tempConfigPath);
  }
}
