import { CURRENT_SCHEMA_VERSION, TakeproofError, type ErrorParams } from './errors.js';
import {
  DIAGNOSIS_CODES,
  SUPPORTED_LANGUAGES,
  TEST_OUTCOMES,
  type DiagnosisCode,
  type EvidenceDocument,
  type FingerprintsDocument,
  type LanguageCode,
  type ManifestDocument,
  type ProposalDocument,
  type SessionInfo,
  type SettingsDocument,
  type TestOutcome,
} from './types.js';

export interface ValidationIssue {
  field: string;
  message: string;
  /** Values that let the interface show the message in any language. */
  params?: ErrorParams;
}

export interface ValidationResult<T> {
  ok: boolean;
  value?: T;
  issues: ValidationIssue[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isBoolean(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function checkSchemaVersion(
  obj: Record<string, unknown>,
  issues: ValidationIssue[],
  file: string,
): boolean {
  if (!isFiniteNumber(obj['schemaVersion'])) {
    issues.push({ field: 'schemaVersion', message: 'must be a number' });
    return false;
  }
  if (obj['schemaVersion'] !== CURRENT_SCHEMA_VERSION) {
    throw new TakeproofError('UNKNOWN_SCHEMA_VERSION', {
      file,
      found: String(obj['schemaVersion']),
      expected: CURRENT_SCHEMA_VERSION,
    });
  }
  return true;
}

export function isLanguageCode(value: unknown): value is LanguageCode {
  return isString(value) && (SUPPORTED_LANGUAGES as readonly string[]).includes(value);
}

export function isTestOutcome(value: unknown): value is TestOutcome {
  return isString(value) && (TEST_OUTCOMES as readonly string[]).includes(value);
}

export function isDiagnosisCode(value: unknown): value is DiagnosisCode {
  return isString(value) && (DIAGNOSIS_CODES as readonly string[]).includes(value);
}

export function validateSettingsDocument(
  input: unknown,
  file = 'settings.json',
): ValidationResult<SettingsDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return {
      ok: false,
      issues: [{ field: '$', message: 'must be an object', params: { reasonCode: 'object' } }],
    };
  }
  checkSchemaVersion(input, issues, file);

  const settings = input['settings'];
  if (!isRecord(settings)) {
    issues.push({
      field: 'settings',
      message: 'must be an object',
      params: { reasonCode: 'object' },
    });
    return { ok: false, issues };
  }

  const allowedKeys = new Set([
    'lang',
    'evidenceLang',
    'ticketPattern',
    'slowMo',
    'viewportWidth',
    'viewportHeight',
    'crf',
    'maxSizeMb',
    'ffmpegPath',
    'channel',
    'port',
    'sessionLifetimeHours',
  ]);
  for (const key of Object.keys(settings)) {
    if (!allowedKeys.has(key)) {
      issues.push({
        field: `settings.${key}`,
        message: 'unknown setting',
        params: { reasonCode: 'unknownSetting' },
      });
    }
  }

  if (settings['lang'] !== undefined && !isLanguageCode(settings['lang'])) {
    issues.push({
      field: 'settings.lang',
      message: 'must be a supported language code',
      params: { reasonCode: 'language' },
    });
  }
  if (settings['evidenceLang'] !== undefined && !isLanguageCode(settings['evidenceLang'])) {
    issues.push({
      field: 'settings.evidenceLang',
      message: 'must be a supported language code',
      params: { reasonCode: 'language' },
    });
  }
  if (settings['ticketPattern'] !== undefined) {
    if (!isNonEmptyString(settings['ticketPattern'])) {
      issues.push({
        field: 'settings.ticketPattern',
        message: 'must be a non-empty string',
        params: { reasonCode: 'nonEmpty' },
      });
    } else {
      try {
        new RegExp(settings['ticketPattern']);
      } catch {
        issues.push({
          field: 'settings.ticketPattern',
          message: 'must be a valid regular expression',
          params: { reasonCode: 'regex' },
        });
      }
    }
  }
  if (
    settings['slowMo'] !== undefined &&
    (!isFiniteNumber(settings['slowMo']) || settings['slowMo'] < 0 || settings['slowMo'] > 10_000)
  ) {
    issues.push({
      field: 'settings.slowMo',
      message: 'must be a number between 0 and 10000',
      params: { reasonCode: 'numberRange', min: 0, max: 10_000 },
    });
  }
  if (
    settings['viewportWidth'] !== undefined &&
    (!isFiniteNumber(settings['viewportWidth']) ||
      !Number.isInteger(settings['viewportWidth']) ||
      settings['viewportWidth'] < 200 ||
      settings['viewportWidth'] > 7680)
  ) {
    issues.push({
      field: 'settings.viewportWidth',
      message: 'must be an integer between 200 and 7680',
      params: { reasonCode: 'integerRange', min: 200, max: 7680 },
    });
  }
  if (
    settings['viewportHeight'] !== undefined &&
    (!isFiniteNumber(settings['viewportHeight']) ||
      !Number.isInteger(settings['viewportHeight']) ||
      settings['viewportHeight'] < 200 ||
      settings['viewportHeight'] > 4320)
  ) {
    issues.push({
      field: 'settings.viewportHeight',
      message: 'must be an integer between 200 and 4320',
      params: { reasonCode: 'integerRange', min: 200, max: 4320 },
    });
  }
  if (
    settings['crf'] !== undefined &&
    (!isFiniteNumber(settings['crf']) ||
      !Number.isInteger(settings['crf']) ||
      settings['crf'] < 0 ||
      settings['crf'] > 51)
  ) {
    issues.push({
      field: 'settings.crf',
      message: 'must be an integer between 0 and 51',
      params: { reasonCode: 'integerRange', min: 0, max: 51 },
    });
  }
  if (
    settings['maxSizeMb'] !== undefined &&
    (!isFiniteNumber(settings['maxSizeMb']) ||
      settings['maxSizeMb'] <= 0 ||
      settings['maxSizeMb'] > 1024)
  ) {
    issues.push({
      field: 'settings.maxSizeMb',
      message: 'must be a positive number up to 1024',
      params: { reasonCode: 'positiveUpTo', max: 1024 },
    });
  }
  if (settings['ffmpegPath'] !== undefined && !isString(settings['ffmpegPath'])) {
    issues.push({
      field: 'settings.ffmpegPath',
      message: 'must be a string',
      params: { reasonCode: 'string' },
    });
  }
  if (settings['channel'] !== undefined && !isString(settings['channel'])) {
    issues.push({
      field: 'settings.channel',
      message: 'must be a string',
      params: { reasonCode: 'string' },
    });
  }
  if (
    settings['port'] !== undefined &&
    (!isFiniteNumber(settings['port']) ||
      !Number.isInteger(settings['port']) ||
      settings['port'] < 0 ||
      settings['port'] > 65535)
  ) {
    issues.push({
      field: 'settings.port',
      message: 'must be an integer between 0 and 65535',
      params: { reasonCode: 'integerRange', min: 0, max: 65535 },
    });
  }
  if (
    settings['sessionLifetimeHours'] !== undefined &&
    (!isFiniteNumber(settings['sessionLifetimeHours']) ||
      settings['sessionLifetimeHours'] <= 0 ||
      settings['sessionLifetimeHours'] > 720)
  ) {
    issues.push({
      field: 'settings.sessionLifetimeHours',
      message: 'must be a number between 0 and 720',
      params: { reasonCode: 'positiveUpTo', max: 720 },
    });
  }

  return issues.length === 0
    ? { ok: true, value: input as unknown as SettingsDocument, issues: [] }
    : { ok: false, issues };
}

export function validateManifestDocument(
  input: unknown,
  file = 'manifest.json',
): ValidationResult<ManifestDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ field: '$', message: 'must be an object' }] };
  }
  checkSchemaVersion(input, issues, file);

  for (const field of [
    'runId',
    'startedAt',
    'finishedAt',
    'playwrightVersion',
    'projectRoot',
    'configPath',
  ]) {
    if (!isNonEmptyString(input[field])) {
      issues.push({ field, message: 'must be a non-empty string' });
    }
  }
  if (!isBoolean(input['complete'])) {
    issues.push({ field: 'complete', message: 'must be a boolean' });
  }
  if (!Array.isArray(input['tests'])) {
    issues.push({ field: 'tests', message: 'must be an array' });
  } else {
    input['tests'].forEach((item, idx) => {
      if (!isRecord(item)) {
        issues.push({ field: `tests[${idx}]`, message: 'must be an object' });
        return;
      }
      if (!isNonEmptyString(item['id']))
        issues.push({ field: `tests[${idx}].id`, message: 'required' });
      if (!isString(item['title']))
        issues.push({ field: `tests[${idx}].title`, message: 'required' });
      if (!Array.isArray(item['titlePath']))
        issues.push({ field: `tests[${idx}].titlePath`, message: 'required array' });
      if (!Array.isArray(item['tags']))
        issues.push({ field: `tests[${idx}].tags`, message: 'required array' });
      if (!isTestOutcome(item['outcome']))
        issues.push({ field: `tests[${idx}].outcome`, message: 'invalid outcome' });
      if (!isFiniteNumber(item['attempts']) || item['attempts'] < 0) {
        issues.push({ field: `tests[${idx}].attempts`, message: 'must be non-negative number' });
      }
      if (!isFiniteNumber(item['durationMs']) || item['durationMs'] < 0) {
        issues.push({ field: `tests[${idx}].durationMs`, message: 'must be non-negative number' });
      }
      if (!isFiniteNumber(item['assertionCount']) || item['assertionCount'] < 0) {
        issues.push({
          field: `tests[${idx}].assertionCount`,
          message: 'must be non-negative number',
        });
      }
    });
  }

  return issues.length === 0
    ? { ok: true, value: input as unknown as ManifestDocument, issues: [] }
    : { ok: false, issues };
}

export function validateEvidenceDocument(
  input: unknown,
  file = 'evidence.json',
): ValidationResult<EvidenceDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ field: '$', message: 'must be an object' }] };
  }
  checkSchemaVersion(input, issues, file);

  for (const field of [
    'takeproofVersion',
    'generatedAt',
    'testId',
    'title',
    'projectName',
    'file',
  ]) {
    if (!isNonEmptyString(input[field])) {
      issues.push({ field, message: 'must be a non-empty string' });
    }
  }
  if (!isTestOutcome(input['outcome'])) {
    issues.push({ field: 'outcome', message: 'invalid outcome' });
  }
  if (!Array.isArray(input['images']))
    issues.push({ field: 'images', message: 'must be an array' });
  if (!Array.isArray(input['videos']))
    issues.push({ field: 'videos', message: 'must be an array' });
  if (!Array.isArray(input['warnings']))
    issues.push({ field: 'warnings', message: 'must be an array' });
  if (!isFiniteNumber(input['totalBytes']) || input['totalBytes'] < 0) {
    issues.push({ field: 'totalBytes', message: 'must be non-negative number' });
  }
  if (input['diagnosis'] !== undefined) {
    if (!isRecord(input['diagnosis']) || !isDiagnosisCode(input['diagnosis']['code'])) {
      issues.push({ field: 'diagnosis.code', message: 'invalid diagnosis code' });
    }
  }

  return issues.length === 0
    ? { ok: true, value: input as unknown as EvidenceDocument, issues: [] }
    : { ok: false, issues };
}

const FORBIDDEN_SESSION_INFO_KEYS = new Set([
  'cookies',
  'origins',
  'localStorage',
  'sessionStorage',
  'storageState',
  'token',
  'password',
  'secret',
  'state',
]);

export function validateSessionInfo(
  input: unknown,
  file = 'session',
): ValidationResult<SessionInfo> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ field: '$', message: 'must be an object' }] };
  }
  checkSchemaVersion(input, issues, file);

  for (const key of Object.keys(input)) {
    if (FORBIDDEN_SESSION_INFO_KEYS.has(key)) {
      issues.push({ field: key, message: 'session metadata must not contain session content' });
    }
  }

  for (const field of [
    'id',
    'name',
    'projectPath',
    'origin',
    'loginUrl',
    'confirmUrl',
    'createdAt',
    'expiresAt',
  ]) {
    if (!isNonEmptyString(input[field])) {
      issues.push({ field, message: 'must be a non-empty string' });
    }
  }
  if (!isBoolean(input['hasSessionStorage'])) {
    issues.push({ field: 'hasSessionStorage', message: 'must be a boolean' });
  }

  return issues.length === 0
    ? { ok: true, value: input as unknown as SessionInfo, issues: [] }
    : { ok: false, issues };
}

export function validateFingerprintsDocument(
  input: unknown,
  file = 'fingerprints.json',
): ValidationResult<FingerprintsDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ field: '$', message: 'must be an object' }] };
  }
  checkSchemaVersion(input, issues, file);
  if (!isNonEmptyString(input['projectRoot'])) {
    issues.push({ field: 'projectRoot', message: 'must be a non-empty string' });
  }
  if (!isRecord(input['entries'])) {
    issues.push({ field: 'entries', message: 'must be an object' });
  }
  return issues.length === 0
    ? { ok: true, value: input as unknown as FingerprintsDocument, issues: [] }
    : { ok: false, issues };
}

export function validateProposalDocument(
  input: unknown,
  file = 'proposal',
): ValidationResult<ProposalDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, issues: [{ field: '$', message: 'must be an object' }] };
  }
  checkSchemaVersion(input, issues, file);
  for (const field of [
    'id',
    'createdAt',
    'projectRoot',
    'testId',
    'filePath',
    'fileHash',
    'oldExpression',
    'diffHash',
  ]) {
    if (!isNonEmptyString(input[field])) {
      issues.push({ field, message: 'must be a non-empty string' });
    }
  }
  if (!isFiniteNumber(input['line']) || input['line'] < 1) {
    issues.push({ field: 'line', message: 'must be a positive line number' });
  }
  if (!isFiniteNumber(input['score']) || input['score'] < 0 || input['score'] > 100) {
    issues.push({ field: 'score', message: 'must be between 0 and 100' });
  }
  if (!['high', 'medium', 'low'].includes(String(input['confidence']))) {
    issues.push({ field: 'confidence', message: 'must be high, medium, or low' });
  }
  if (!['pending', 'applied', 'discarded'].includes(String(input['status']))) {
    issues.push({ field: 'status', message: 'must be pending, applied, or discarded' });
  }
  return issues.length === 0
    ? { ok: true, value: input as unknown as ProposalDocument, issues: [] }
    : { ok: false, issues };
}
