export { createSystemClock, createSystemIdGenerator } from './runtime.js';
export type { Clock, IdGenerator } from './runtime.js';
export { resolveDataLocations } from './paths.js';
export type { DataLocations } from './paths.js';
export {
  getSettingsFilePath,
  loadSettingsFile,
  resolveSettings,
  saveSettingsFile,
} from './settings/index.js';
export {
  CAPABILITY_THRESHOLDS,
  MIN_SUPPORTED_PLAYWRIGHT,
  assertSupportedPlaywright,
  getPlaywrightCapabilities,
  isAtLeast,
  parsePlaywrightVersion,
} from './discovery/capabilities.js';
export type { PlaywrightCapabilities, PlaywrightVersion } from './discovery/capabilities.js';
export {
  ALLOWED_CONFIG_EXTENSIONS,
  discoverProject,
  findPlaywrightConfig,
} from './discovery/index.js';
export type { DiscoveredProject } from './discovery/index.js';
export {
  buildTempConfigPath,
  cleanupStaleTempConfigs,
  generateTempConfigSource,
  isProcessAlive,
  parseTempConfigMarker,
  removeTempConfig,
  writeTempConfig,
} from './run/temp-config.js';
export {
  buildPathArgForPlaywright,
  escapeRegex,
  extractTickets,
  filterDiscoveredTests,
  normalizePosixPath,
} from './run/selection.js';
export type { TestFilter } from './run/selection.js';
export { killProcessTree } from './run/process-tree.js';
export { discoverProjectBaseUrl, executePlaywrightRun, listPlaywrightTests } from './run/runner.js';
export type {
  ExecutePlaywrightRunOptions,
  ExecutedRunResult,
  ListTestsOptions,
} from './run/runner.js';
export { createOsPermissionRestrictor } from './session/permissions.js';
export type { PermissionRestrictor } from './session/permissions.js';
export { SessionStore, assertSessionDirOutsideProject, hashSessionKey } from './session/store.js';
export type { SaveSessionInput, SessionStoreDeps } from './session/store.js';
export {
  sanitizeLoginErrorReason,
  startSessionLogin,
  validateSessionUrl,
} from './session/login.js';
export type {
  ActiveLoginSession,
  SessionLoginDriverContext,
  StartSessionLoginOptions,
} from './session/login.js';
export { checkSession, isSameAppAddress, prepareSessionFilesForRun } from './session/check.js';
export type {
  CheckSessionOptions,
  CheckSessionResult,
  PreparedSessionFiles,
} from './session/check.js';
export {
  DEFAULT_CRF,
  RETRY_CRFS,
  TARGET_VIDEO_FPS,
  buildFfmpegArgs,
  compressVideo,
  compressVideosBatch,
  computeCompressionConcurrency,
  createDefaultProcessRunner,
  createFfmpegResolver,
  createNodeVideoFileSystem,
  findFfmpeg,
  isPlaywrightFfmpegPath,
  resolveDefaultFfmpegStaticPath,
} from './video/index.js';
export type {
  BatchVideoItem,
  CompressVideoOptions,
  CompressVideoResult,
  CompressVideosBatchOptions,
  FfmpegResolver,
  FfmpegResolverDeps,
  FfmpegSource,
  FindFfmpegOptions,
  ProcessRunResult,
  ProcessRunner,
  ResolvedFfmpeg,
  VideoFileSystem,
} from './video/index.js';
export { NO_TICKET_FOLDER, detectTicketsForTest } from './publish/ticket.js';
export {
  MAX_FOLDER_NAME_LENGTH,
  computeTestFolderNames,
  isWindowsReservedName,
  sanitizeTicketFolderName,
  shortHash,
  slugifyName,
  withCollisionHash,
} from './publish/naming.js';
export type { FolderNamingItem } from './publish/naming.js';
export {
  EVIDENCE_MARKER_FILE,
  FAILED_SUBDIR,
  PREVIOUS_SUBDIR,
  assertSafeDeliveryFolder,
  publishEvidence,
  readTicketEvidenceFromDisk,
} from './publish/publish.js';
export type {
  CompressedVideoRef,
  PublishHooks,
  PublishOptions,
  PublishResult,
  PublishedTicketSummary,
} from './publish/publish.js';
export { describeDiagnosis, diagnoseFailure, stripControlChars } from './diagnosis/index.js';
export type { DescribedDiagnosis, DiagnoseFailureInput } from './diagnosis/index.js';
export {
  escapeHtml,
  renderSummaryHtml,
  withoutFailedMedia,
  writeTicketSummary,
} from './summary/index.js';
export type { RenderSummaryOptions } from './summary/index.js';
export { generate, listTests } from './generate.js';
export type {
  GenerateCallbacks,
  GenerateFailureItem,
  GenerateResult,
  GenerateRuntimeDeps,
} from './generate.js';
export {
  FingerprintStore,
  buildFingerprintKey,
  getFingerprintsFilePath,
} from './repair/fingerprints.js';
export {
  HIGH_GAP_THRESHOLD,
  HIGH_SCORE_THRESHOLD,
  MEDIUM_GAP_THRESHOLD,
  MEDIUM_SCORE_THRESHOLD,
  MIN_CANDIDATE_SCORE,
  RANKING_WEIGHTS,
  RISKY_ACTION_WORDS,
  candidateRequiresConfirmation,
  findRiskyWords,
  levenshteinDistance,
  normalizeText,
  parseSelectorHints,
  rankRepairCandidates,
  textSimilarity,
} from './repair/ranking.js';
export type {
  RankedCandidate,
  RankingInput,
  RankingOutput,
  SelectorHints,
} from './repair/ranking.js';
export {
  applySafeEditToFile,
  assertSafeTargetFile,
  buildUnifiedDiff,
  formatStringLiteral,
  planSafeLocatorEdit,
  restoreFileFromBackup,
  sanitizeNormalizedExpression,
  sha256Buffer,
} from './repair/edit.js';
export type { AppliedFileEdit, SafeEditPlan } from './repair/edit.js';
export {
  ProposalStore,
  detectSharedAssertionUsage,
  findImportingProjectFiles,
} from './repair/proposals.js';
export {
  TRIAL_CONSECUTIVE_RUNS,
  applyRepairProposal,
  readProbeRecords,
  discoverProposalProject,
  runTrialInMemory,
  trialFilterOf,
  searchRepairs,
} from './repair/service.js';
export type {
  ApplyProposalOptions,
  CandidateConfirmation,
  ConfirmedCandidate,
  ProbeRecord,
  RepairCandidateOutcome,
  RepairRuntimeDeps,
  RepairSearchOptions,
  RepairSearchResult,
} from './repair/service.js';
