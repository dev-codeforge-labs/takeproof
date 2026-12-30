import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  TakeproofError,
  type ElementDescriptor,
  type ManifestTestEntry,
  type ProposalDocument,
  type RepairReason,
  type TestIdentity,
} from '@takeproof/contracts';
import { diagnoseFailure } from '../diagnosis/index.js';
import { discoverProject, type DiscoveredProject } from '../discovery/index.js';
import { resolveDataLocations, type DataLocations } from '../paths.js';
import { executePlaywrightRun, listPlaywrightTests } from '../run/runner.js';
import { escapeRegex, type TestFilter } from '../run/selection.js';
import { removeWorkingPath } from '../run/working-folders.js';
import {
  createSystemClock,
  createSystemIdGenerator,
  type Clock,
  type IdGenerator,
} from '../runtime.js';
import { checkSession, prepareSessionFilesForRun } from '../session/check.js';
import { SessionStore } from '../session/store.js';
import { resolveSettings } from '../settings/index.js';
import {
  applySafeEditToFile,
  planSafeLocatorEdit,
  restoreFileFromBackup,
  sha256Buffer,
  type AppliedFileEdit,
} from './edit.js';
import { FingerprintStore } from './fingerprints.js';
import {
  detectSharedAssertionUsage,
  findImportingProjectFiles,
  ProposalStore,
} from './proposals.js';
import { rankRepairCandidates, type RankedCandidate } from './ranking.js';

export const TRIAL_CONSECUTIVE_RUNS = 3;

export interface ProbeRecord {
  type: 'locator-created' | 'fingerprint' | 'action-failed' | 'trial-replaced' | 'probe-disabled';
  file?: string;
  line?: number;
  column?: number;
  selectorText?: string;
  action?: string;
  order?: number;
  testId?: string;
  retry?: number;
  element?: ElementDescriptor;
  candidates?: ElementDescriptor[];
  reason?: string;
}

export function readProbeRecords(probeOutputPath: string): ProbeRecord[] {
  if (!existsSync(probeOutputPath)) return [];
  const raw = readFileSync(probeOutputPath, 'utf8');
  const records: ProbeRecord[] = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    try {
      records.push(JSON.parse(trimmed) as ProbeRecord);
    } catch {
      // Ignore partial line
    }
  }
  return records;
}

export interface RepairCandidateOutcome {
  testId: string;
  testTitle: string;
  /** Test of the outcome, because a title can be repeated. */
  test: TestIdentity;
  diagnosisCode: string;
  file?: string;
  line?: number;
  selectorText?: string;
  status:
    | 'proposal-created'
    | 'no-candidates'
    | 'needs-confirmation'
    | 'trial-failed'
    | 'not-editable'
    | 'not-repairable-cause';
  proposal?: ProposalDocument;
  pendingCandidate?: RankedCandidate;
  reason?: string;
  /** The same reason with a code, to show it in any language. */
  explanation?: RepairReason;
}

/** A trial performs the action in the real application, so a permission names one test and one candidate. */
export interface ConfirmedCandidate {
  test: TestIdentity;
  locatorExpression: string;
}

export interface CandidateConfirmation {
  testTitle: string;
  selectorText: string;
  candidate: RankedCandidate;
  explanation: RepairReason;
}

export interface RepairSearchOptions {
  testsDir: string;
  configPath?: string;
  ticket?: string;
  grep?: string;
  project?: string;
  selectedTestIds?: string[];
  sessionName?: string;
  slowMo?: number;
  /** Candidate that a person confirmed. Only its test runs, and no other candidate is tried. */
  confirmed?: ConfirmedCandidate;
  /** Asks a person before trying one doubtful or sensitive candidate. Without it, none is tried (SPEC 8.3). */
  confirmCandidate?: (request: CandidateConfirmation) => Promise<boolean>;
}

export interface RepairRuntimeDeps {
  locations?: DataLocations;
  clock?: Clock;
  idGenerator?: IdGenerator;
  signal?: AbortSignal;
  env?: Record<string, string | undefined>;
}

export interface RepairSearchResult {
  projectRoot: string;
  proposals: ProposalDocument[];
  outcomes: RepairCandidateOutcome[];
}

async function prepareOptionalSession(
  project: DiscoveredProject,
  sessionName: string | undefined,
  locations: DataLocations,
  clock: Clock,
  idGen: IdGenerator,
  channel: string | undefined,
) {
  if (!sessionName) {
    return {
      storageStatePath: undefined,
      sessionStoragePath: undefined,
      noDeps: false,
      cleanup: () => {},
    };
  }
  const store = new SessionStore({ locations, clock });
  const checked = await checkSession({ project, store, name: sessionName, channel });
  if (!checked.valid) {
    throw new TakeproofError('SESSION_EXPIRED', {
      name: sessionName,
      expiresAt: checked.info.expiresAt,
    });
  }
  const dir = join(locations.workingBaseDir, `repair-sess-${idGen.hex(6)}`);
  mkdirSync(dir, { recursive: true });
  const prepared = await prepareSessionFilesForRun({
    store,
    name: sessionName,
    workingDir: dir,
  });
  return {
    storageStatePath: prepared.storageStatePath,
    sessionStoragePath: prepared.sessionStoragePath,
    noDeps: true,
    cleanup: () => {
      prepared.cleanup();
      removeWorkingPath(dir);
    },
  };
}

function identityOf(entry: ManifestTestEntry): TestIdentity {
  // The path in the manifest starts with the Playwright project, when it has a name, and the file
  const titlePath = entry.titlePath.slice(entry.projectName ? 2 : 1);
  return { projectName: entry.projectName, file: entry.file, titlePath };
}

/** Finds the project of a proposal with the configuration that was used in the search. */
export function discoverProposalProject(proposal: ProposalDocument): DiscoveredProject {
  return discoverProject(
    proposal.projectRoot,
    proposal.configPath ? resolve(proposal.projectRoot, proposal.configPath) : undefined,
  );
}

/** Selects the test of a proposal, by its title in proposals of older versions. */
export function trialFilterOf(proposal: ProposalDocument): TestFilter {
  return proposal.test
    ? { exactTests: [proposal.test] }
    : { grep: escapeRegex(proposal.testTitle) };
}

export async function runTrialInMemory(params: {
  project: DiscoveredProject;
  filter: TestFilter;
  file: string;
  line: number;
  locatorExpression: string;
  sessionName?: string;
  slowMo?: number;
  deps?: RepairRuntimeDeps;
}): Promise<{ passedAll: boolean; runsPassed: number }> {
  const locations = params.deps?.locations ?? resolveDataLocations(params.deps?.env);
  const clock = params.deps?.clock ?? createSystemClock();
  const idGen = params.deps?.idGenerator ?? createSystemIdGenerator();
  const { channel } = resolveSettings({}, locations);

  const sess = await prepareOptionalSession(
    params.project,
    params.sessionName,
    locations,
    clock,
    idGen,
    channel,
  );

  let runsPassed = 0;
  try {
    for (let attempt = 0; attempt < TRIAL_CONSECUTIVE_RUNS; attempt += 1) {
      const probeOut = join(locations.workingBaseDir, `trial-probe-${idGen.hex(6)}.jsonl`);
      try {
        const res = await executePlaywrightRun({
          project: params.project,
          filter: params.filter,
          slowMo: params.slowMo ?? 0,
          storageStatePath: sess.storageStatePath,
          sessionStoragePath: sess.sessionStoragePath,
          noDeps: sess.noDeps,
          channel,
          probeMode: 'trial',
          probeOutputPath: probeOut,
          trialReplacement: {
            file: params.file,
            line: params.line,
            locatorExpression: params.locatorExpression,
          },
          locations,
          idGenerator: idGen,
          signal: params.deps?.signal,
          env: params.deps?.env,
        });

        // When the login project fails, the test does not run and is not in the manifest
        const visibleTests = res.manifest.tests.filter((t) => !t.isLoginProject);
        const allPassed =
          visibleTests.length > 0 && visibleTests.every((t) => t.outcome === 'passed');

        removeWorkingPath(res.workingDir);

        if (!allPassed) {
          return { passedAll: false, runsPassed };
        }
        runsPassed += 1;
      } finally {
        if (existsSync(probeOut)) {
          try {
            rmSync(probeOut, { force: true });
          } catch {
            // Ignore
          }
        }
      }
    }
    return { passedAll: runsPassed === TRIAL_CONSECUTIVE_RUNS, runsPassed };
  } finally {
    sess.cleanup();
  }
}

export async function searchRepairs(
  options: RepairSearchOptions,
  deps: RepairRuntimeDeps = {},
): Promise<RepairSearchResult> {
  const locations = deps.locations ?? resolveDataLocations(deps.env);
  const clock = deps.clock ?? createSystemClock();
  const idGen = deps.idGenerator ?? createSystemIdGenerator();
  const settings = resolveSettings({}, locations);

  const project = discoverProject(options.testsDir, options.configPath);
  if (!project.capabilities.supportsLocatorNormalize) {
    throw new TakeproofError('REPAIR_UNSUPPORTED_PLAYWRIGHT', {
      found: project.playwrightVersion,
      expected: '1.60.0',
    });
  }

  const sess = await prepareOptionalSession(
    project,
    options.sessionName,
    locations,
    clock,
    idGen,
    settings.channel,
  );
  const probeOut = join(locations.workingBaseDir, `repair-probe-${idGen.hex(6)}.jsonl`);
  mkdirSync(locations.workingBaseDir, { recursive: true });

  const proposals: ProposalDocument[] = [];
  const outcomes: RepairCandidateOutcome[] = [];

  try {
    const probeRun = await executePlaywrightRun({
      project,
      filter: {
        ...(options.ticket ? { ticket: options.ticket } : {}),
        ...(options.grep ? { grep: options.grep } : {}),
        ...(options.project ? { project: options.project } : {}),
        ...(options.selectedTestIds ? { selectedTestIds: options.selectedTestIds } : {}),
        ...(options.confirmed ? { exactTests: [options.confirmed.test] } : {}),
      },
      ticketPattern: settings.ticketPattern,
      slowMo: options.slowMo ?? 0,
      storageStatePath: sess.storageStatePath,
      sessionStoragePath: sess.sessionStoragePath,
      noDeps: sess.noDeps,
      channel: settings.channel,
      probeMode: 'repair',
      probeOutputPath: probeOut,
      locations,
      idGenerator: idGen,
      signal: deps.signal,
      env: deps.env,
    });

    // The session is not needed any more, and a question can wait for a long time (R6)
    sess.cleanup();

    const probeRecords = readProbeRecords(probeOut);
    const failedActionRecords = probeRecords.filter((r) => r.type === 'action-failed');
    const fpStore = new FingerprintStore(project.projectRoot, locations);
    const propStore = new ProposalStore(locations);

    removeWorkingPath(probeRun.workingDir);

    for (const testEntry of probeRun.manifest.tests) {
      if (testEntry.isLoginProject || testEntry.outcome !== 'failed') continue;
      const diag = diagnoseFailure({
        errors: testEntry.errors,
        projectRoot: project.projectRoot,
      });

      if (diag.code !== 'not-found' && diag.code !== 'ambiguous') {
        outcomes.push({
          testId: testEntry.id,
          testTitle: testEntry.title,
          test: identityOf(testEntry),
          diagnosisCode: diag.code,
          status: 'not-repairable-cause',
        });
        continue;
      }

      // A locator used ONLY inside an assertion gets an explanation and NO editable proposal (FR-28, P5.S4)
      if (diag.fromAssertion) {
        outcomes.push({
          testId: testEntry.id,
          testTitle: testEntry.title,
          test: identityOf(testEntry),
          diagnosisCode: diag.code,
          file: diag.file,
          line: diag.line,
          selectorText: diag.selector,
          status: 'not-editable',
          reason:
            'Locator failed inside an expect() assertion; assertions are never repaired automatically (SPEC R8).',
          explanation: { code: 'edit.assertion', params: {} },
        });
        continue;
      }

      // The manifest describes the last attempt, and its last failed action is the one that ended it
      const actionRec = failedActionRecords.findLast(
        (r) => r.testId === testEntry.id && r.retry === testEntry.attempts - 1,
      );
      if (!actionRec || !actionRec.file || !actionRec.line) {
        outcomes.push({
          testId: testEntry.id,
          testTitle: testEntry.title,
          test: identityOf(testEntry),
          diagnosisCode: diag.code,
          status: 'no-candidates',
          reason: 'No failed locator action was captured by the probe.',
        });
        continue;
      }

      const fingerprint = fpStore.findForFailure({
        file: actionRec.file,
        line: actionRec.line,
        selectorText: actionRec.selectorText,
        testId: testEntry.id,
      });

      const ranked = rankRepairCandidates({
        candidates: actionRec.candidates ?? [],
        failedSelector: actionRec.selectorText ?? diag.selector ?? '',
        action: actionRec.action,
        fingerprint,
      });

      if (!ranked.best) {
        outcomes.push({
          testId: testEntry.id,
          testTitle: testEntry.title,
          test: identityOf(testEntry),
          diagnosisCode: diag.code,
          file: actionRec.file,
          line: actionRec.line,
          selectorText: actionRec.selectorText,
          status: 'no-candidates',
          reason: 'No matching element found; this may be a real defect in the application.',
        });
        continue;
      }

      const best = ranked.best;

      // Check editability before running trials against the real app (FR-28: variable/template/frame selectors get an explanation and no editable proposal)
      const fullFilePath = resolve(project.projectRoot, actionRec.file);
      const rawBytes = readFileSync(fullFilePath);
      const sourceText = rawBytes.toString('utf8');
      const fileHash = sha256Buffer(rawBytes);

      const editPlan = planSafeLocatorEdit({
        sourceText,
        filePath: actionRec.file,
        line: actionRec.line,
        column: actionRec.column,
        newNormalizedLocator: best.locatorExpression,
      });

      // Without a possible edit there is no trial, so there is nothing to confirm
      if (editPlan.editable && !best.eligibleForAutoTrial) {
        const explanation: RepairReason = best.requiresConfirmation
          ? {
              code: 'confirm.sensitive',
              params: { name: best.element.accessibleName || best.element.visibleText },
            }
          : { code: 'confirm.doubtful', params: {} };
        const isConfirmed = options.confirmed
          ? options.confirmed.locatorExpression === best.locatorExpression
          : ((await options.confirmCandidate?.({
              testTitle: testEntry.title,
              selectorText: actionRec.selectorText ?? '',
              candidate: best,
              explanation,
            })) ?? false);
        if (!isConfirmed) {
          outcomes.push({
            testId: testEntry.id,
            testTitle: testEntry.title,
            test: identityOf(testEntry),
            diagnosisCode: diag.code,
            file: actionRec.file,
            line: actionRec.line,
            selectorText: actionRec.selectorText,
            status: 'needs-confirmation',
            pendingCandidate: best,
            reason: best.requiresConfirmation
              ? 'Candidate name suggests a sensitive action and requires explicit confirmation.'
              : 'Low confidence candidate requires explicit selection before trying.',
            explanation,
          });
          continue;
        }
      }

      if (editPlan.editable) {
        // Run 3 consecutive in-memory trial runs (FR-27, P5.S4)
        const trial = await runTrialInMemory({
          project,
          filter: { exactTests: [identityOf(testEntry)] },
          file: actionRec.file,
          line: actionRec.line,
          locatorExpression: best.locatorExpression,
          sessionName: options.sessionName,
          slowMo: options.slowMo ?? 0,
          deps,
        });

        if (!trial.passedAll) {
          outcomes.push({
            testId: testEntry.id,
            testTitle: testEntry.title,
            test: identityOf(testEntry),
            diagnosisCode: diag.code,
            file: actionRec.file,
            line: actionRec.line,
            selectorText: actionRec.selectorText,
            status: 'trial-failed',
            reason: `In-memory trial passed ${trial.runsPassed}/${TRIAL_CONSECUTIVE_RUNS} consecutive runs.`,
            explanation: {
              code: 'trialFailed',
              params: { passed: trial.runsPassed, total: TRIAL_CONSECUTIVE_RUNS },
            },
          });
          continue;
        }
      }

      const importingFiles = findImportingProjectFiles(project.projectRoot, actionRec.file);
      const relatedSources = importingFiles
        .filter((f) => resolve(f) !== fullFilePath)
        .map((f) => readFileSync(f, 'utf8'));
      const usedInAssertion = detectSharedAssertionUsage(
        sourceText,
        actionRec.line,
        relatedSources,
      );

      // Discover affected test titles from importing files
      const listed = await listPlaywrightTests(project, {
        ticketPattern: settings.ticketPattern,
        env: deps.env,
      });
      const importingRelSet = new Set(
        importingFiles.map((f) => relative(project.projectRoot, f).replace(/\\/g, '/')),
      );
      const affectedTests = Array.from(
        new Set(
          listed.filter((t) => importingRelSet.has(t.file.replace(/\\/g, '/'))).map((t) => t.title),
        ),
      );
      if (!affectedTests.includes(testEntry.title)) {
        affectedTests.push(testEntry.title);
      }

      const proposalId = `prop-${idGen.hex(6)}`;
      const proposal: ProposalDocument = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        id: proposalId,
        createdAt: clock.isoNow(),
        projectRoot: project.projectRoot,
        configPath: relative(project.projectRoot, project.configPath).replace(/\\/g, '/'),
        testId: testEntry.id,
        testTitle: testEntry.title,
        test: identityOf(testEntry),
        filePath: actionRec.file,
        fileHash,
        line: editPlan.line,
        column: editPlan.column,
        oldExpression: editPlan.oldExpression ?? actionRec.selectorText ?? '',
        newExpression: editPlan.newExpression ?? best.locatorExpression,
        diff: editPlan.diff ?? '',
        diffHash: editPlan.diffHash ?? sha256Buffer(editPlan.reason ?? proposalId),
        confidence: best.confidence,
        score: best.score,
        reasons: best.reasons,
        alternatives: ranked.alternatives,
        affectedTests,
        usedInAssertion,
        requiresConfirmation: best.requiresConfirmation,
        editable: editPlan.editable,
        ...(editPlan.reason ? { nonEditableReason: editPlan.reason } : {}),
        ...(editPlan.explanation ? { nonEditable: editPlan.explanation } : {}),
        status: 'pending',
      };

      propStore.save(proposal);
      proposals.push(proposal);
      outcomes.push({
        testId: testEntry.id,
        testTitle: testEntry.title,
        test: identityOf(testEntry),
        diagnosisCode: diag.code,
        file: actionRec.file,
        line: actionRec.line,
        selectorText: actionRec.selectorText,
        status: editPlan.editable ? 'proposal-created' : 'not-editable',
        proposal,
        ...(editPlan.reason ? { reason: editPlan.reason } : {}),
        ...(editPlan.explanation ? { explanation: editPlan.explanation } : {}),
      });
    }

    return {
      projectRoot: project.projectRoot,
      proposals,
      outcomes,
    };
  } finally {
    sess.cleanup();
    if (existsSync(probeOut)) {
      try {
        rmSync(probeOut, { force: true });
      } catch {
        // Ignore
      }
    }
  }
}

/** Parameters with which an error shows its reason in any language. */
function reasonParams(reason: RepairReason | undefined): RepairReason['params'] {
  return reason ? { ...reason.params, reasonCode: reason.code } : {};
}

export interface ApplyProposalOptions {
  proposalId: string;
  expectedDiffHash?: string;
  sessionName?: string;
  slowMo?: number;
}

export async function applyRepairProposal(
  options: ApplyProposalOptions,
  deps: RepairRuntimeDeps = {},
): Promise<{ proposal: ProposalDocument; verifiedCount: number }> {
  const locations = deps.locations ?? resolveDataLocations(deps.env);
  const clock = deps.clock ?? createSystemClock();
  const idGen = deps.idGenerator ?? createSystemIdGenerator();
  const propStore = new ProposalStore(locations);

  const proposal = propStore.get(options.proposalId);
  if (proposal.status !== 'pending') {
    throw new TakeproofError('REPAIR_PROPOSAL_NOT_FOUND', { id: options.proposalId });
  }
  if (!proposal.editable) {
    throw new TakeproofError('REPAIR_NOT_EDITABLE', {
      id: proposal.id,
      file: proposal.filePath,
      reason: proposal.nonEditableReason ?? 'not editable',
      ...reasonParams(proposal.nonEditable),
    });
  }
  if (options.expectedDiffHash && options.expectedDiffHash !== proposal.diffHash) {
    throw new TakeproofError('REPAIR_DIFF_MISMATCH', { id: proposal.id });
  }

  const fullFile = resolve(proposal.projectRoot, proposal.filePath);
  const rawBytes = readFileSync(fullFile);
  if (sha256Buffer(rawBytes) !== proposal.fileHash) {
    throw new TakeproofError('REPAIR_FILE_CHANGED', {
      id: proposal.id,
      file: proposal.filePath,
    });
  }

  const plan = planSafeLocatorEdit({
    sourceText: rawBytes.toString('utf8'),
    filePath: proposal.filePath,
    line: proposal.line,
    column: proposal.column,
    newNormalizedLocator: proposal.newExpression.replace(/^(?:this\.)?page\./, ''),
  });
  if (!plan.editable || !plan.updatedContent) {
    throw new TakeproofError('REPAIR_NOT_EDITABLE', {
      id: proposal.id,
      file: proposal.filePath,
      reason: plan.reason ?? 'could not regenerate edit',
      ...reasonParams(plan.explanation),
    });
  }

  // Everything that verification needs is prepared before the file changes, so that a failure leaves it as it was
  const project = discoverProposalProject(proposal);
  const { channel } = resolveSettings({}, locations);
  const sess = await prepareOptionalSession(
    project,
    options.sessionName,
    locations,
    clock,
    idGen,
    channel,
  );

  let applied: AppliedFileEdit;
  try {
    applied = applySafeEditToFile({
      projectRoot: proposal.projectRoot,
      filePath: proposal.filePath,
      proposalId: proposal.id,
      expectedFileHash: proposal.fileHash,
      updatedContent: plan.updatedContent,
      locations,
    });
  } catch (err) {
    sess.cleanup();
    throw err;
  }

  // Run EVERY affected test to verify; if any fails, restore original file bytes immediately (FR-29)
  try {
    const affectedTitles =
      proposal.affectedTests.length > 0 ? proposal.affectedTests : [proposal.testTitle];
    const affectedPattern = affectedTitles.map(escapeRegex).join('|');

    const verifyRun = await executePlaywrightRun({
      project,
      filter: { grep: affectedPattern },
      slowMo: options.slowMo ?? 0,
      storageStatePath: sess.storageStatePath,
      sessionStoragePath: sess.sessionStoragePath,
      noDeps: sess.noDeps,
      channel,
      locations,
      idGenerator: idGen,
      signal: deps.signal,
      env: deps.env,
    });

    removeWorkingPath(verifyRun.workingDir);

    const visibleTests = verifyRun.manifest.tests.filter((t) => !t.isLoginProject);
    const allPassed = visibleTests.length > 0 && visibleTests.every((t) => t.outcome === 'passed');

    if (!allPassed) {
      restoreFileFromBackup(applied.backupPath, applied.targetPath);
      throw new TakeproofError('REPAIR_VERIFICATION_FAILED', {
        id: proposal.id,
        file: proposal.filePath,
      });
    }

    const updated: ProposalDocument = { ...proposal, status: 'applied' };
    propStore.save(updated);
    return { proposal: updated, verifiedCount: visibleTests.length };
  } catch (err) {
    if (err instanceof TakeproofError && err.code === 'REPAIR_VERIFICATION_FAILED') {
      throw err;
    }
    restoreFileFromBackup(applied.backupPath, applied.targetPath);
    throw new TakeproofError('REPAIR_VERIFICATION_FAILED', {
      id: proposal.id,
      file: proposal.filePath,
    });
  } finally {
    sess.cleanup();
  }
}
