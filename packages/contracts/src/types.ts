export const SUPPORTED_LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt'] as const;
export type LanguageCode = (typeof SUPPORTED_LANGUAGES)[number];

export const TEST_OUTCOMES = [
  'passed',
  'passed-on-retry',
  'failed',
  'expected-failure',
  'skipped',
] as const;

export type TestOutcome = (typeof TEST_OUTCOMES)[number];

/**
 * Only passed and passed-on-retry tests produce publishable evidence (SPEC 2 R2, FR-9, P1.S1).
 */
export function isPublishableOutcome(outcome: TestOutcome): boolean {
  return outcome === 'passed' || outcome === 'passed-on-retry';
}

export const DIAGNOSIS_CODES = [
  'session',
  'ambiguous',
  'covered',
  'disabled',
  'not-visible',
  'unstable',
  'not-found',
  'navigation',
  'browser',
  'assertion',
  'code',
  'timeout',
  'unknown',
] as const;

export type DiagnosisCode = (typeof DIAGNOSIS_CODES)[number];

export interface DiagnosisResult {
  code: DiagnosisCode;
  selector?: string;
  file?: string;
  line?: number;
  column?: number;
  fromAssertion: boolean;
  originalMessage: string;
}

export interface ManifestAttachment {
  name: string;
  contentType: string;
  path?: string;
}

export interface ManifestError {
  message: string;
  stack?: string;
  location?: {
    file: string;
    line: number;
    column: number;
  };
}

export interface ManifestTestEntry {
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
  errors: ManifestError[];
  attachments: ManifestAttachment[];
  outputDir: string;
  finalUrl?: string;
  ownContextNoVideo?: boolean;
  isLoginProject?: boolean;
}

export interface ManifestDocument {
  schemaVersion: number;
  runId: string;
  startedAt: string;
  finishedAt: string;
  playwrightVersion: string;
  projectRoot: string;
  configPath: string;
  complete: boolean;
  tests: ManifestTestEntry[];
}

export type EvidenceWarningCode =
  | 'passed-on-retry'
  | 'no-assertions'
  | 'own-context-no-video'
  | 'webm-fallback'
  | 'max-size-exceeded'
  | 'folder-collision-protected';

export interface EvidenceMediaFile {
  fileName: string;
  contentType: string;
  sizeBytes: number;
  label?: string;
}

export interface EvidenceDocument {
  schemaVersion: number;
  takeproofVersion: string;
  generatedAt: string;
  testId: string;
  title: string;
  titlePath: string[];
  tags: string[];
  tickets: string[];
  projectName: string;
  file: string;
  line: number;
  outcome: TestOutcome;
  attempts: number;
  durationMs: number;
  assertionCount: number;
  warnings: EvidenceWarningCode[];
  images: EvidenceMediaFile[];
  videos: EvidenceMediaFile[];
  diagnosis?: DiagnosisResult;
  totalBytes: number;
}

/**
 * Session metadata stored separately from sensitive state (FR-15, NFR-6, R6).
 * Intentionally has NO field for cookies, localStorage, IndexedDB, or sessionStorage.
 */
export interface SessionInfo {
  schemaVersion: number;
  id: string;
  name: string;
  projectPath: string;
  origin: string;
  loginUrl: string;
  confirmUrl: string;
  createdAt: string;
  expiresAt: string;
  hasSessionStorage: boolean;
}

export interface TakeproofSettings {
  lang?: LanguageCode;
  evidenceLang?: LanguageCode;
  ticketPattern: string;
  slowMo: number;
  viewportWidth: number;
  viewportHeight: number;
  crf: number;
  maxSizeMb?: number;
  ffmpegPath?: string;
  channel?: string;
  port: number;
  sessionLifetimeHours: number;
}

export interface SettingsDocument {
  schemaVersion: number;
  settings: Partial<TakeproofSettings>;
}

export const DEFAULT_SETTINGS: TakeproofSettings = {
  ticketPattern: '[A-Z][A-Z0-9]+-\\d+',
  slowMo: 300,
  viewportWidth: 1280,
  viewportHeight: 720,
  crf: 30,
  port: 4300,
  sessionLifetimeHours: 12,
};

export interface RunOptions {
  testsDir: string;
  outputDir?: string;
  configPath?: string;
  ticket?: string;
  grep?: string;
  project?: string;
  selectedTestIds?: string[];
  sessionName?: string;
  maxSizeMb?: number;
  ffmpegPath?: string;
  slowMo?: number;
  workers?: number;
  learn?: boolean;
  lang?: LanguageCode;
  evidenceLang?: LanguageCode;
  ticketPattern?: string;
  viewportWidth?: number;
  viewportHeight?: number;
  crf?: number;
  channel?: string;
  json?: boolean;
  verbose?: boolean;
}

export interface DiscoveredTest {
  id: string;
  title: string;
  titlePath: string[];
  tags: string[];
  tickets: string[];
  projectName: string;
  file: string;
  line: number;
}

export interface RecentProject {
  testsDir: string;
  outputDir: string;
  configPath?: string;
  lastUsedAt: string;
}

export type RunProgressEvent =
  | {
      id: number;
      type: 'run-started';
      runId: string;
      timestamp: string;
      totalTests: number;
    }
  | {
      id: number;
      type: 'test-started';
      runId: string;
      timestamp: string;
      testId: string;
      title: string;
      projectName: string;
    }
  | {
      id: number;
      type: 'test-finished';
      runId: string;
      timestamp: string;
      testId: string;
      title: string;
      projectName: string;
      outcome: TestOutcome;
      durationMs: number;
    }
  | {
      id: number;
      type: 'phase-changed';
      runId: string;
      timestamp: string;
      phase: 'running' | 'compressing' | 'publishing' | 'repairing';
    }
  | {
      id: number;
      type: 'log';
      runId: string;
      timestamp: string;
      level: 'info' | 'warn' | 'error';
      message: string;
    }
  | {
      id: number;
      type: 'run-finished';
      runId: string;
      timestamp: string;
      exitCode: number;
      passed: number;
      failed: number;
      skipped: number;
      expectedFailure: number;
    }
  | {
      id: number;
      type: 'run-cancelled';
      runId: string;
      timestamp: string;
    }
  | {
      id: number;
      type: 'run-error';
      runId: string;
      timestamp: string;
      code: string;
      params: Record<string, string | number | boolean>;
    };

export interface ElementDescriptor {
  role: string;
  accessibleName: string;
  label: string;
  placeholder: string;
  title: string;
  testId: string;
  id: string;
  tag: string;
  stableClasses: string[];
  visibleText: string;
  container: string;
  positionAmongEquals: number;
  normalizedLocator: string;
  framePath?: string[];
  inShadowRoot?: boolean;
  actionableFor?: string[];
}

export interface ElementFingerprint {
  key: string;
  projectRoot: string;
  testId: string;
  file: string;
  line: number;
  selectorText: string;
  action: string;
  order: number;
  element: ElementDescriptor;
  updatedAt: string;
}

export interface FingerprintsDocument {
  schemaVersion: number;
  projectRoot: string;
  entries: Record<string, ElementFingerprint>;
}

export type RepairConfidence = 'high' | 'medium' | 'low';

export interface RepairReason {
  code: string;
  params: Record<string, string | number | boolean>;
}

export interface RepairAlternative {
  locatorExpression: string;
  score: number;
  confidence: RepairConfidence;
  reasons: RepairReason[];
  requiresConfirmation: boolean;
}

/** Identifies one test in both the listing and the manifest. `titlePath` has describe titles and title only. */
export interface TestIdentity {
  projectName: string;
  file: string;
  titlePath: readonly string[];
}

export interface ProposalDocument {
  schemaVersion: number;
  id: string;
  createdAt: string;
  projectRoot: string;
  /** Playwright configuration of the search, relative to `projectRoot`. Proposals of older versions lack it. */
  configPath?: string;
  testId: string;
  testTitle: string;
  /** Test to try, because a title can be repeated. Proposals of older versions lack it. */
  test?: TestIdentity;
  filePath: string;
  fileHash: string;
  line: number;
  column: number;
  oldExpression: string;
  newExpression: string;
  diff: string;
  diffHash: string;
  confidence: RepairConfidence;
  score: number;
  reasons: RepairReason[];
  alternatives: RepairAlternative[];
  affectedTests: string[];
  usedInAssertion: boolean;
  requiresConfirmation: boolean;
  editable: boolean;
  nonEditableReason?: string;
  /** The same reason with a code, to show it in any language. Proposals of older versions lack it. */
  nonEditable?: RepairReason;
  status: 'pending' | 'applied' | 'discarded';
}
