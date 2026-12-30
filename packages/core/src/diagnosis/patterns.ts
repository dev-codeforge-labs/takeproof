/**
 * All classification, sanitization, selector-extraction, and stack-parsing
 * regular expressions for Playwright failure diagnosis (SPEC FR-10, SPEC §7, P2.S3).
 *
 * Kept in a single module so updates for future Playwright versions stay localized.
 */

const ESC = String.fromCharCode(0x1b);

/**
 * ANSI CSI escape sequences (e.g. colors, cursor movement, line clear).
 */
export const ANSI_ESCAPE_PATTERN = new RegExp(`${ESC}\\[[0-9;?]*[a-zA-Z]`, 'g');

/**
 * C0 control characters (U+0000..U+001F) excluding tab (\t = 0x09) and line feed (\n = 0x0A).
 */
export const C0_CONTROL_CHARS_PATTERN = new RegExp(
  `[${String.fromCharCode(0x00)}-${String.fromCharCode(0x08)}${String.fromCharCode(0x0b)}-${String.fromCharCode(0x1f)}]`,
  'g',
);

// ---------------------------------------------------------------------------
// Anti-spoofing sanitization patterns (strip page-controlled text before matching)
// ---------------------------------------------------------------------------

/**
 * Assertion value header lines such as "Expected:", "Received string:", "Expected pattern:".
 * Group 1 captures the header prefix; Group 2 captures the value payload.
 */
export const ASSERTION_VALUE_LINE_PATTERN =
  /^(\s*(?:Expected|Received)(?:\s+(?:string|substring|pattern|value|array|object|number|element|set|length|count|status|text|title|url))?\s*:)(.*)$/i;

/**
 * Playwright 1.50 unquoted sentinel indicating no element matched an expect(locator) assertion.
 */
export const ELEMENT_NOT_FOUND_SENTINEL_PATTERN = /^\s*<element\(s\) not found>\s*$/i;

/**
 * Unified diff headers produced by expect(...) mismatches (e.g. "- Expected  - 1", "+ Received  + 2").
 */
export const DIFF_HEADER_LINE_PATTERN = /^\s*(?:-\s+Expected|\+\s+Received)\b/;

/**
 * Structural lines that terminate any multi-line Expected/Received value or unified diff block.
 */
export const STRUCTURAL_SECTION_LINE_PATTERN = /^\s*(?:Call log:|Locator:|Timeout:|Error:|at\s+)/;

/**
 * Call log "- unexpected value ..." line containing arbitrary page text.
 */
export const UNEXPECTED_VALUE_LINE_PATTERN = /^(\s*-\s*unexpected value)\b.*$/i;

/**
 * Call log "locator resolved to <tag ...>page text</tag>" line.
 * Preserves "locator resolved to [hidden] <element>" while removing element HTML/text.
 */
export const LOCATOR_RESOLVED_HTML_PATTERN = /(\blocator resolved to(?:\s+hidden)?\s+)<.*$/i;

/**
 * Numbered element preview lines printed under strict mode violations (e.g. "  1) <button>...</button>").
 */
export const STRICT_MODE_ELEMENT_LINE_PATTERN = /^(\s*\d+\)\s+)<.*$/;

/**
 * Element interception line whose DOM preview may contain arbitrary page text:
 * "  - <div ...>page text</div> from <div ...>...</div> subtree intercepts pointer events"
 */
export const INTERCEPTS_POINTER_LINE_PATTERN = /^(\s*-\s*)<.+?\bintercepts pointer events\b(.*)$/i;

/**
 * "Locator: ..." line whose expression may contain user/page text (e.g. getByText('...')).
 */
export const LOCATOR_HEADER_LINE_PATTERN = /^(\s*Locator:\s*)(.+)$/;

/**
 * Call log "- waiting for <locator>" line whose locator text may imitate error messages.
 * Preserves the locator kind marker while stripping arbitrary quoted strings inside it.
 */
export const WAITING_FOR_LOCATOR_LINE_PATTERN =
  /^(\s*-\s*waiting for\s+(?:locator\(|getBy(?:Role|Text|Label|Placeholder|AltText|Title|TestId)\(|frameLocator\(|selector\s+|internal:)).*$/;

/**
 * Call log "- navigating to \"...\"" line whose URL query/fragment may imitate error text.
 */
export const NAVIGATING_TO_LINE_PATTERN = /^(\s*-\s*navigating to\s+)"[^"]*"(.*)$/i;

/**
 * Strict mode violation header line: strips the selector expression between
 * "strict mode violation:" and "resolved to N elements" so text inside getByText(...) cannot spoof.
 */
export const STRICT_MODE_SELECTOR_MASK_PATTERN =
  /(\bstrict mode violation:\s*).+?(\s+resolved to \d+ elements?)/i;

// ---------------------------------------------------------------------------
// Classification patterns (evaluated in SPEC §7 specificity order)
// ---------------------------------------------------------------------------

/**
 * `ambiguous` — Playwright strict mode violation (multiple elements matched).
 */
export const AMBIGUOUS_PATTERNS: readonly RegExp[] = [/\bstrict mode violation\b/i];

/**
 * `covered` — another element intercepted pointer events.
 */
export const COVERED_PATTERNS: readonly RegExp[] = [/\bintercepts pointer events\b/i];

/**
 * `disabled` — target element exists but is disabled / not enabled.
 */
export const DISABLED_PATTERNS: readonly RegExp[] = [
  /\belement is not enabled\b/i,
  /^\s*-\s*element is disabled\b/im,
];

/**
 * `not-visible` — target element exists in the DOM but is hidden or not visible.
 */
export const NOT_VISIBLE_PATTERNS: readonly RegExp[] = [
  /\belement is not visible\b/i,
  /\blocator resolved to hidden\b/i,
  /\belement is outside of the viewport\b/i,
];

/**
 * `unstable` — target element kept moving / did not stabilize.
 */
export const UNSTABLE_PATTERNS: readonly RegExp[] = [/\belement is not stable\b/i];

/**
 * `not-found` — waiting for a locator/selector that never resolved, or explicit element(s) not found.
 */
export const NOT_FOUND_EXPLICIT_PATTERNS: readonly RegExp[] = [/\belement\(s\) not found\b/i];

export const WAITING_FOR_LOCATOR_PATTERNS: readonly RegExp[] = [
  /^\s*-\s*waiting for\s+(?:locator\(|getBy(?:Role|Text|Label|Placeholder|AltText|Title|TestId)\(|frameLocator\(|selector\s+|internal:)/im,
];

/**
 * Indicates that Playwright resolved the locator to at least one element (or an explicit count).
 */
export const LOCATOR_RESOLVED_PATTERNS: readonly RegExp[] = [/\blocator resolved to\b/i];

/**
 * `navigation` — page failed to load (`page.goto`, `net::`, Firefox `NS_ERROR_`, etc.).
 */
export const NAVIGATION_PATTERNS: readonly RegExp[] = [
  /\bnet::ERR_[A-Z0-9_]+\b/,
  /\bNS_ERROR_[A-Z0-9_]+\b/,
  /\b(?:page|frame)\.(?:goto|reload|waitForNavigation|waitForURL)\s*:/i,
  /\bcannot navigate to invalid url\b/i,
  /^\s*-\s*navigating to\b/im,
];

/**
 * `browser` — browser binary missing, launch failure, crash, or closed target/context/browser.
 */
export const BROWSER_PATTERNS: readonly RegExp[] = [
  /\bexecutable (?:doesn't|does not) exist\b/i,
  /\bbrowserType\.launch(?:PersistentContext)?\s*:/i,
  /\btarget (?:page, context or browser has been )?closed\b/i,
  /\b(?:browser|context|page) has been closed\b/i,
  /\bpage crashed\b/i,
  /\bdownload new browsers\b/i,
  /\bdistribution ['"][^'"]+['"] is not found\b/i,
];

/**
 * Detects whether a failure originated from an `expect(...)` assertion (Playwright 1.50 & 1.66.1).
 */
export const ASSERTION_PATTERNS: readonly RegExp[] = [
  /\bexpect(?:\.(?:soft|poll))?\s*\(/i,
  /^\s*-\s*Expect\s+"[^"]+"/im,
  /^\s*-\s*expect\.[a-zA-Z0-9_]+\s+with timeout\b/im,
  /\bAssertionError\b/,
];

/**
 * Fallback assertion markers when sanitized message contains both Expected and Received headers.
 */
export const EXPECTED_HEADER_PATTERN = /^\s*Expected(?:\s+[a-zA-Z]+)?\s*:/im;
export const RECEIVED_HEADER_PATTERN = /^\s*Received(?:\s+[a-zA-Z]+)?\s*:/im;

/**
 * `code` — JavaScript runtime error (requires a stack frame inside the target project).
 */
export const JS_CODE_ERROR_PATTERNS: readonly RegExp[] = [
  /\b(?:TypeError|ReferenceError|SyntaxError|RangeError|URIError|EvalError)\s*:/,
];

/**
 * `timeout` — test or generic wait timed out without a more specific cause.
 */
export const TIMEOUT_PATTERNS: readonly RegExp[] = [
  /\btest timeout of \d+ms exceeded\b/i,
  /\b(?:beforeAll|afterAll|beforeEach|afterEach|worker teardown) timeout of \d+ms exceeded\b/i,
  /\bTimeoutError\b/,
  /\btimeout \d+ms exceeded\b/i,
  /\btimed out \d+ms waiting for\b/i,
];

// ---------------------------------------------------------------------------
// Selector extraction patterns (run on control-char-cleaned original message)
// ---------------------------------------------------------------------------

/**
 * Extracts selector from `Locator: <expr>`.
 */
export const SELECTOR_FROM_LOCATOR_HEADER = /^\s*Locator:\s*(.+?)\s*$/m;

/**
 * Extracts selector from `strict mode violation: <expr> resolved to N elements`.
 */
export const SELECTOR_FROM_STRICT_MODE =
  /\bstrict mode violation:\s*(.+?)\s+resolved to \d+ elements?\b/i;

/**
 * Extracts selector from call log `- waiting for <expr>[ to be <state>]`.
 */
export const SELECTOR_FROM_WAITING_FOR =
  /^\s*-\s*waiting for\s+((?:locator\(|getBy(?:Role|Text|Label|Placeholder|AltText|Title|TestId)\(|frameLocator\(|selector\s+|internal:).+?)(?:\s+to be\s+(?:visible|hidden|attached|detached|enabled|disabled|editable))?\s*$/m;

// ---------------------------------------------------------------------------
// Stack frame extraction patterns
// ---------------------------------------------------------------------------

/**
 * Matches V8 stack frame with function name: `    at fn (file:line:col)`.
 */
export const STACK_FRAME_WITH_FN_PATTERN = /^\s*at\s+.+?\s+\((.+):(\d+):(\d+)\)\s*$/;

/**
 * Matches bare V8 stack frame: `    at file:line:col`.
 */
export const STACK_FRAME_BARE_PATTERN = /^\s*at\s+(.+):(\d+):(\d+)\s*$/;

/**
 * Matches paths belonging to Node internals or installed packages (not target project test code).
 */
export const NON_PROJECT_FRAME_PATTERN =
  /(?:^|[/\\])node_modules(?:[/\\]|$)|^node:|^internal[/\\]|^<anonymous>$/i;
