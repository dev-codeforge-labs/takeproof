import { isAbsolute, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DIAGNOSIS_CODES,
  type DiagnosisCode,
  type DiagnosisResult,
  type ManifestError,
} from '@takeproof/contracts';
import type { Translator } from '@takeproof/i18n';
import {
  AMBIGUOUS_PATTERNS,
  ANSI_ESCAPE_PATTERN,
  ASSERTION_PATTERNS,
  ASSERTION_VALUE_LINE_PATTERN,
  BROWSER_PATTERNS,
  C0_CONTROL_CHARS_PATTERN,
  COVERED_PATTERNS,
  DIFF_HEADER_LINE_PATTERN,
  DISABLED_PATTERNS,
  ELEMENT_NOT_FOUND_SENTINEL_PATTERN,
  EXPECTED_HEADER_PATTERN,
  INTERCEPTS_POINTER_LINE_PATTERN,
  JS_CODE_ERROR_PATTERNS,
  LOCATOR_HEADER_LINE_PATTERN,
  LOCATOR_RESOLVED_HTML_PATTERN,
  LOCATOR_RESOLVED_PATTERNS,
  NAVIGATING_TO_LINE_PATTERN,
  NAVIGATION_PATTERNS,
  NON_PROJECT_FRAME_PATTERN,
  NOT_FOUND_EXPLICIT_PATTERNS,
  NOT_VISIBLE_PATTERNS,
  RECEIVED_HEADER_PATTERN,
  SELECTOR_FROM_LOCATOR_HEADER,
  SELECTOR_FROM_STRICT_MODE,
  SELECTOR_FROM_WAITING_FOR,
  STACK_FRAME_BARE_PATTERN,
  STACK_FRAME_WITH_FN_PATTERN,
  STRICT_MODE_ELEMENT_LINE_PATTERN,
  STRICT_MODE_SELECTOR_MASK_PATTERN,
  STRUCTURAL_SECTION_LINE_PATTERN,
  TIMEOUT_PATTERNS,
  UNEXPECTED_VALUE_LINE_PATTERN,
  UNSTABLE_PATTERNS,
  WAITING_FOR_LOCATOR_LINE_PATTERN,
  WAITING_FOR_LOCATOR_PATTERNS,
} from './patterns.js';

export interface DiagnoseFailureInput {
  errors: readonly ManifestError[];
  finalUrl?: string;
  sessionLoginUrl?: string;
  projectRoot?: string;
}

export interface DescribedDiagnosis extends DiagnosisResult {
  title: string;
  explanation: string;
  nextStep: string;
}

interface ExtractedLocation {
  file: string;
  line: number;
  column: number;
}

const SPECIFICITY_RANK: Readonly<Record<DiagnosisCode, number>> = Object.fromEntries(
  DIAGNOSIS_CODES.map((code, index) => [code, index]),
) as Record<DiagnosisCode, number>;

/**
 * Removes ANSI escape sequences and C0 control characters while preserving `\n` and `\t`
 * (SPEC §7).
 */
export function stripControlChars(text: string): string {
  return text.replace(ANSI_ESCAPE_PATTERN, '').replace(C0_CONTROL_CHARS_PATTERN, '');
}

function matchesAny(text: string, patterns: readonly RegExp[]): boolean {
  for (const pattern of patterns) {
    if (pattern.test(text)) {
      return true;
    }
  }
  return false;
}

function normalizeUrlForSessionCompare(rawUrl: string): string | undefined {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    // Applications with routes after the hash have all their pages at the same path
    const route = /^#!?\//.test(parsed.hash)
      ? parsed.hash.replace(/\?.*$/, '').replace(/\/+$/, '')
      : '';
    return `${parsed.origin.toLowerCase()}${pathname}${route}`;
  } catch {
    return undefined;
  }
}

function isSessionRedirect(finalUrl?: string, sessionLoginUrl?: string): boolean {
  if (!finalUrl || !sessionLoginUrl) {
    return false;
  }
  const normalizedFinal = normalizeUrlForSessionCompare(finalUrl);
  const normalizedLogin = normalizeUrlForSessionCompare(sessionLoginUrl);
  if (!normalizedFinal || !normalizedLogin) {
    return false;
  }
  return normalizedFinal === normalizedLogin;
}

/**
 * Strips page-controlled and selector-embedded text payloads from a Playwright error message
 * so text rendered by the application under test cannot spoof diagnosis codes.
 */
function sanitizeMessageForClassification(cleanMessage: string): string {
  const lines = cleanMessage.split('\n');
  const out: string[] = [];
  let inAssertionValueBlock = false;
  let inDiffBlock = false;

  for (const rawLine of lines) {
    // Structural headers terminate any preceding Expected/Received or diff payload block.
    if (STRUCTURAL_SECTION_LINE_PATTERN.test(rawLine)) {
      inAssertionValueBlock = false;
      inDiffBlock = false;
    }

    const assertionValueMatch = ASSERTION_VALUE_LINE_PATTERN.exec(rawLine);
    if (assertionValueMatch) {
      inDiffBlock = false;
      const prefix = assertionValueMatch[1] ?? '';
      const payload = assertionValueMatch[2] ?? '';
      if (ELEMENT_NOT_FOUND_SENTINEL_PATTERN.test(payload)) {
        // Preserve Playwright's unquoted `<element(s) not found>` sentinel.
        out.push(`${prefix} <element(s) not found>`);
        inAssertionValueBlock = false;
      } else {
        out.push(prefix);
        inAssertionValueBlock = true;
      }
      continue;
    }

    if (DIFF_HEADER_LINE_PATTERN.test(rawLine)) {
      inAssertionValueBlock = false;
      inDiffBlock = true;
      out.push(rawLine.trimStart().startsWith('-') ? '- Expected' : '+ Received');
      continue;
    }

    if (inAssertionValueBlock || inDiffBlock) {
      out.push('');
      continue;
    }

    let line = rawLine;

    if (LOCATOR_HEADER_LINE_PATTERN.test(line)) {
      line = line.replace(LOCATOR_HEADER_LINE_PATTERN, '$1<locator>');
    } else if (WAITING_FOR_LOCATOR_LINE_PATTERN.test(line)) {
      line = line.replace(WAITING_FOR_LOCATOR_LINE_PATTERN, '$1<locator>)');
    } else if (INTERCEPTS_POINTER_LINE_PATTERN.test(line)) {
      line = line.replace(
        INTERCEPTS_POINTER_LINE_PATTERN,
        '$1<element> intercepts pointer events$2',
      );
    } else if (UNEXPECTED_VALUE_LINE_PATTERN.test(line)) {
      line = line.replace(UNEXPECTED_VALUE_LINE_PATTERN, '$1');
    } else if (LOCATOR_RESOLVED_HTML_PATTERN.test(line)) {
      line = line.replace(LOCATOR_RESOLVED_HTML_PATTERN, '$1<element>');
    } else if (STRICT_MODE_ELEMENT_LINE_PATTERN.test(line)) {
      line = line.replace(STRICT_MODE_ELEMENT_LINE_PATTERN, '$1<element>');
    } else if (NAVIGATING_TO_LINE_PATTERN.test(line)) {
      line = line.replace(NAVIGATING_TO_LINE_PATTERN, '$1"<url>"$2');
    }

    if (STRICT_MODE_SELECTOR_MASK_PATTERN.test(line)) {
      line = line.replace(STRICT_MODE_SELECTOR_MASK_PATTERN, '$1<locator>$2');
    }

    out.push(line);
  }

  return out.join('\n');
}

function extractSelector(cleanMessage: string): string | undefined {
  const fromHeader = SELECTOR_FROM_LOCATOR_HEADER.exec(cleanMessage);
  if (fromHeader?.[1]) {
    return fromHeader[1].trim();
  }

  const fromStrict = SELECTOR_FROM_STRICT_MODE.exec(cleanMessage);
  if (fromStrict?.[1]) {
    return fromStrict[1].trim();
  }

  const fromWaiting = SELECTOR_FROM_WAITING_FOR.exec(cleanMessage);
  if (fromWaiting?.[1]) {
    return fromWaiting[1].trim();
  }

  return undefined;
}

function normalizePosix(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function toProjectRelativeIfValid(rawPath: string, projectRoot?: string): string | undefined {
  let filePath = rawPath.trim();
  if (filePath.length === 0) {
    return undefined;
  }

  if (filePath.startsWith('file://')) {
    try {
      filePath = fileURLToPath(filePath);
    } catch {
      return undefined;
    }
  }

  if (NON_PROJECT_FRAME_PATTERN.test(filePath)) {
    return undefined;
  }

  if (projectRoot) {
    const isWinAbs = /^[a-zA-Z]:[\\/]/.test(filePath);
    if (isAbsolute(filePath) || isWinAbs) {
      const rel = normalizePosix(relative(projectRoot, filePath));
      if (rel.startsWith('..') || isAbsolute(rel) || /^[a-zA-Z]:\//.test(rel)) {
        return undefined;
      }
      if (NON_PROJECT_FRAME_PATTERN.test(rel)) {
        return undefined;
      }
      return rel;
    }
    const rel = normalizePosix(filePath);
    if (rel.startsWith('../') || rel === '..' || NON_PROJECT_FRAME_PATTERN.test(rel)) {
      return undefined;
    }
    return rel;
  }

  return normalizePosix(filePath);
}

function extractLocation(
  error: ManifestError,
  cleanStack: string,
  projectRoot?: string,
): ExtractedLocation | undefined {
  if (error.location && error.location.file.trim().length > 0 && error.location.line > 0) {
    const file = toProjectRelativeIfValid(error.location.file, projectRoot);
    if (file) {
      return {
        file,
        line: error.location.line,
        column: error.location.column,
      };
    }
  }

  if (cleanStack.length > 0) {
    for (const line of cleanStack.split('\n')) {
      const match = STACK_FRAME_WITH_FN_PATTERN.exec(line) ?? STACK_FRAME_BARE_PATTERN.exec(line);
      if (!match) {
        continue;
      }
      const rawFile = match[1];
      const lineNum = Number(match[2]);
      const colNum = Number(match[3]);
      if (!rawFile || !Number.isFinite(lineNum) || lineNum <= 0) {
        continue;
      }
      const file = toProjectRelativeIfValid(rawFile, projectRoot);
      if (file) {
        return {
          file,
          line: lineNum,
          column: Number.isFinite(colNum) ? colNum : 0,
        };
      }
    }
  }

  return undefined;
}

function detectFromAssertion(sanitized: string): boolean {
  if (matchesAny(sanitized, ASSERTION_PATTERNS)) {
    return true;
  }
  return EXPECTED_HEADER_PATTERN.test(sanitized) && RECEIVED_HEADER_PATTERN.test(sanitized);
}

function classifySingleError(error: ManifestError, projectRoot?: string): DiagnosisResult {
  const cleanMessage = stripControlChars(error.message ?? '');
  const cleanStack = error.stack ? stripControlChars(error.stack) : '';
  const sanitized = sanitizeMessageForClassification(cleanMessage);
  const selector = extractSelector(cleanMessage);
  const location = extractLocation(error, cleanStack, projectRoot);
  const fromAssertion = detectFromAssertion(sanitized);

  const locatorResolved = matchesAny(sanitized, LOCATOR_RESOLVED_PATTERNS);
  const waitingForLocator = matchesAny(sanitized, WAITING_FOR_LOCATOR_PATTERNS);
  const explicitNotFound = matchesAny(sanitized, NOT_FOUND_EXPLICIT_PATTERNS);
  const hasBrowserError = matchesAny(sanitized, BROWSER_PATTERNS);
  const hasNavigationError = matchesAny(sanitized, NAVIGATION_PATTERNS);

  let code: DiagnosisCode = 'unknown';

  // Exact specificity order from SPEC §7 (session is handled across the full input):
  // ambiguous -> covered -> disabled -> not-visible -> unstable -> not-found ->
  // navigation -> browser -> assertion -> code -> timeout -> unknown
  if (matchesAny(sanitized, AMBIGUOUS_PATTERNS)) {
    code = 'ambiguous';
  } else if (matchesAny(sanitized, COVERED_PATTERNS)) {
    code = 'covered';
  } else if (matchesAny(sanitized, DISABLED_PATTERNS)) {
    code = 'disabled';
  } else if (matchesAny(sanitized, NOT_VISIBLE_PATTERNS)) {
    code = 'not-visible';
  } else if (matchesAny(sanitized, UNSTABLE_PATTERNS)) {
    code = 'unstable';
  } else if (
    explicitNotFound ||
    (waitingForLocator && !locatorResolved && !hasBrowserError && !hasNavigationError)
  ) {
    code = 'not-found';
  } else if (hasNavigationError) {
    code = 'navigation';
  } else if (hasBrowserError) {
    code = 'browser';
  } else if (fromAssertion) {
    code = 'assertion';
  } else if (matchesAny(sanitized, JS_CODE_ERROR_PATTERNS) && location !== undefined) {
    code = 'code';
  } else if (matchesAny(sanitized, TIMEOUT_PATTERNS)) {
    code = 'timeout';
  }

  return {
    code,
    ...(selector !== undefined ? { selector } : {}),
    ...(location !== undefined
      ? { file: location.file, line: location.line, column: location.column }
      : {}),
    fromAssertion,
    originalMessage: cleanMessage,
  };
}

/**
 * Classifies a Playwright test failure following SPEC FR-10 and SPEC §7.
 * Never guesses: any unrecognised failure is classified as `unknown` with its original message.
 */
export function diagnoseFailure(input: DiagnoseFailureInput): DiagnosisResult {
  const candidates = input.errors.map((err) => classifySingleError(err, input.projectRoot));

  let best: DiagnosisResult | undefined;
  for (const candidate of candidates) {
    if (!best || SPECIFICITY_RANK[candidate.code] < SPECIFICITY_RANK[best.code]) {
      best = candidate;
    }
  }

  // If the winning error lacked file/line/column or selector, fill from another error if available.
  if (best) {
    if (best.file === undefined) {
      const withLoc = candidates.find((c) => c.file !== undefined);
      if (withLoc) {
        best = {
          ...best,
          file: withLoc.file,
          line: withLoc.line,
          column: withLoc.column,
        };
      }
    }
    if (best.selector === undefined) {
      const withSel = candidates.find((c) => c.selector !== undefined);
      if (withSel) {
        best = {
          ...best,
          selector: withSel.selector,
        };
      }
    }
  }

  if (isSessionRedirect(input.finalUrl, input.sessionLoginUrl)) {
    return {
      code: 'session',
      ...(best?.selector !== undefined ? { selector: best.selector } : {}),
      ...(best?.file !== undefined
        ? { file: best.file, line: best.line, column: best.column }
        : {}),
      fromAssertion: best?.fromAssertion ?? false,
      originalMessage: best?.originalMessage ?? '',
    };
  }

  if (best) {
    return best;
  }

  return {
    code: 'unknown',
    fromAssertion: false,
    originalMessage: '',
  };
}

/**
 * Attaches localized title, plain-language explanation, and suggested next step
 * from `@takeproof/i18n` for a `DiagnosisResult` (FR-10, FR-24).
 */
export function describeDiagnosis(
  diagnosis: DiagnosisResult,
  translator: Translator,
): DescribedDiagnosis {
  return {
    ...diagnosis,
    title: translator.t(`diagnosis.${diagnosis.code}.title`),
    explanation: translator.t(`diagnosis.${diagnosis.code}.explanation`),
    nextStep: translator.t(`diagnosis.${diagnosis.code}.nextStep`),
  };
}
