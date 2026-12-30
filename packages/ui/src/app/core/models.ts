import type {
  DiagnosisResult,
  DiscoveredTest,
  EvidenceDocument,
  LanguageCode,
  ProposalDocument,
  RecentProject,
  RepairConfidence,
  RepairReason,
  SessionInfo,
  TakeproofSettings,
  TestIdentity,
  TestOutcome,
} from '@takeproof/contracts';

export interface ActiveProjectInfo {
  testsDir: string;
  outputDir: string;
  configPath?: string;
  playwrightVersion: string;
  baseUrl?: string;
}

export interface ActiveRunInfo {
  runId: string;
  kind: 'generate' | 'repair';
  status: 'running' | 'finished' | 'cancelled' | 'failed';
  startedAt: string;
  finishedAt?: string;
  testsDir: string;
  outputDir?: string;
  totalTests: number;
  completedTests: number;
  passed: number;
  failed: number;
  skipped: number;
  expectedFailure: number;
  exitCode?: number;
  logs: string[];
}

export interface LastRunSummary {
  runId: string;
  exitCode: number;
  outputDir: string;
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
}

export interface ActiveLoginInfo {
  name: string;
  loginUrl: string;
}

export interface ServerStatePayload {
  activeProject: ActiveProjectInfo | null;
  activeRun: ActiveRunInfo | null;
  lastRun: LastRunSummary | null;
  activeLogin: ActiveLoginInfo | null;
  settings: TakeproofSettings;
  recentProjects: RecentProject[];
  latestEventId: number;
}

export interface FolderListResponse {
  currentPath: string;
  parentPath: string | null;
  folders: string[];
}

export interface ProjectsResponse {
  activeProject: ActiveProjectInfo | null;
  recentProjects: RecentProject[];
}

export interface TestsListRequest {
  testsDir?: string;
  configPath?: string;
  ticket?: string;
  grep?: string;
  project?: string;
}

export interface TestsListResponse {
  projectRoot: string;
  configPath: string;
  playwrightVersion: string;
  tests: DiscoveredTest[];
}

export interface StartRunRequest {
  testsDir?: string;
  outputDir?: string;
  configPath?: string;
  ticket?: string;
  grep?: string;
  project?: string;
  selectedTestIds?: string[];
  sessionName?: string;
  learn?: boolean;
  lang?: LanguageCode;
  evidenceLang?: LanguageCode;
}

export interface StartRunResponse {
  runId: string;
  status: 'running';
}

export interface SessionsListResponse {
  sessions: SessionInfo[];
}

export interface StartSessionLoginRequest {
  testsDir?: string;
  configPath?: string;
  name: string;
  url: string;
  channel?: string;
}

export interface StartSessionLoginResponse {
  started: boolean;
  name: string;
  loginUrl: string;
  origin: string;
}

export interface ConfirmSessionLoginResponse {
  saved: boolean;
  session: SessionInfo | null;
}

export interface CheckSessionResponse {
  valid: boolean;
  session: SessionInfo;
}

export interface PublishedEvidenceEntry {
  folder: string;
  evidence: EvidenceDocument;
  isFailed: boolean;
}

export interface PublishedTicketSummary {
  ticket: string;
  ticketDir: string;
  passedCount: number;
  failedCount: number;
  entries: PublishedEvidenceEntry[];
}

export interface EvidenceListResponse {
  outputDir: string | null;
  tickets: PublishedTicketSummary[];
}

export interface FailureEvidenceRef {
  ticket: string;
  folder: string;
  screenshotFile?: string;
}

export interface FailureItem {
  testId: string;
  title: string;
  projectName: string;
  tickets: string[];
  file: string;
  line: number;
  diagnosis: DiagnosisResult;
  evidenceRef: FailureEvidenceRef | null;
}

export interface FailuresListResponse {
  outputDir: string | null;
  failures: FailureItem[];
}

export interface FfmpegStatus {
  available: boolean;
  path?: string;
  source?: string;
}

export interface SettingsResponse {
  settings: TakeproofSettings;
  ffmpeg: FfmpegStatus;
}

export interface RunTestItem {
  testId: string;
  title: string;
  projectName: string;
  status: 'running' | TestOutcome;
  durationMs?: number;
}

export interface StartRepairRequest {
  testsDir?: string;
  grep?: string;
  ticket?: string;
  sessionName?: string;
  confirmed?: { test: TestIdentity; locatorExpression: string };
}

export interface RepairOutcomeItem {
  testId: string;
  testTitle: string;
  test: TestIdentity;
  status: string;
  file?: string;
  line?: number;
  selectorText?: string;
  proposal?: ProposalDocument;
  pendingCandidate?: { locatorExpression: string; confidence: RepairConfidence; score: number };
  explanation?: RepairReason;
}

export interface StartRepairResponse {
  projectRoot: string;
  proposals: ProposalDocument[];
  outcomes: RepairOutcomeItem[];
}

export interface ProposalsListResponse {
  proposals: ProposalDocument[];
}

export interface TryProposalResponse {
  passedAll: boolean;
  runsPassed: number;
}

export interface ApplyProposalResponse {
  proposal: ProposalDocument;
  verifiedCount: number;
}

export interface DiscardProposalResponse {
  discarded: boolean;
  proposal: ProposalDocument;
}
