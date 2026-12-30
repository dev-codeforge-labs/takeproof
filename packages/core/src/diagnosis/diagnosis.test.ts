import { describe, expect, it } from 'vitest';
import {
  DIAGNOSIS_CODES,
  SUPPORTED_LANGUAGES,
  type DiagnosisCode,
  type ManifestError,
} from '@takeproof/contracts';
import { createTranslator } from '@takeproof/i18n';
import { describeDiagnosis, diagnoseFailure, stripControlChars } from './index.js';

interface VersionSample {
  readonly code: DiagnosisCode;
  readonly expectedFromAssertion?: boolean;
  readonly expectedSelector?: string;
  readonly finalUrl?: string;
  readonly sessionLoginUrl?: string;
  readonly pw150: ManifestError;
  readonly pw166: ManifestError;
}

const SAMPLES_BY_CODE: readonly VersionSample[] = [
  {
    code: 'session',
    finalUrl: 'http://127.0.0.1:4100/login/?mode=cookie',
    sessionLoginUrl: 'http://127.0.0.1:4100/login?mode=localStorage',
    pw150: {
      message:
        "Error: Timed out 5000ms waiting for expect(locator).toBeVisible()\n\nLocator: locator('#welcome')\nExpected: visible\nReceived: <element(s) not found>\nCall log:\n  - expect.toBeVisible with timeout 5000ms\n  - waiting for locator('#welcome')",
      location: { file: 'tests/dashboard.pw.ts', line: 10, column: 36 },
    },
    pw166: {
      message:
        "Error: expect(locator).toBeVisible() failed\n\nLocator: locator('#welcome')\nExpected: visible\nTimeout: 5000ms\nError: element(s) not found\n\nCall log:\n  - Expect \"toBeVisible\" with timeout 5000ms\n  - waiting for locator('#welcome')",
      location: { file: 'tests/dashboard.pw.ts', line: 10, column: 36 },
    },
  },
  {
    code: 'ambiguous',
    expectedFromAssertion: false,
    expectedSelector: "getByTestId('save-invoice')",
    pw150: {
      message:
        'Error: locator.click: Error: strict mode violation: getByTestId(\'save-invoice\') resolved to 2 elements:\n    1) <button id="save-btn-1" data-testid="save-invoice">Save invoice</button> aka locator(\'#save-btn-1\')\n    2) <button id="save-btn-2" data-testid="save-invoice">Save invoice</button> aka locator(\'#save-btn-2\')\n\nCall log:\n  - waiting for getByTestId(\'save-invoice\')',
      location: { file: 'tests/invoice.pw.ts', line: 14, column: 42 },
    },
    pw166: {
      message:
        'Error: locator.click: Error: strict mode violation: getByTestId(\'save-invoice\') resolved to 2 elements:\n    1) <button id="save-btn-1" type="button" data-testid="save-invoice" class="btn primary-action">Save invoice</button> aka locator(\'#save-btn-1\')\n    2) <button id="save-btn-2" type="button" data-testid="save-invoice" class="btn primary-action">Save invoice</button> aka locator(\'#save-btn-2\')\n\nCall log:\n  - waiting for getByTestId(\'save-invoice\')',
      location: { file: 'tests/invoice.pw.ts', line: 14, column: 42 },
    },
  },
  {
    code: 'covered',
    expectedFromAssertion: false,
    expectedSelector: "locator('#save-btn')",
    pw150: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn" type="button">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is visible, enabled and stable\n      - scrolling into view if needed\n      - done scrolling\n      - <div id="blocking-overlay">Loading overlay</div> intercepts pointer events\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
    pw166: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is visible, enabled and stable\n      - scrolling into view if needed\n      - done scrolling\n      - <div id="blocking-overlay">Loading overlay</div> from <div class="cover-wrap">…</div> subtree intercepts pointer events\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
  },
  {
    code: 'disabled',
    expectedFromAssertion: false,
    expectedSelector: "locator('#save-btn')",
    pw150: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button disabled id="save-btn" type="button">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not enabled\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
    pw166: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button disabled id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not enabled\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
  },
  {
    code: 'not-visible',
    expectedFromAssertion: false,
    expectedSelector: "locator('#save-btn')",
    pw150: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn" style="display:none">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not visible\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
    pw166: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice" style="display:none">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not visible\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
  },
  {
    code: 'unstable',
    expectedFromAssertion: false,
    expectedSelector: "locator('#save-btn')",
    pw150: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not stable\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
    pw166: {
      message:
        'TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for locator(\'#save-btn\')\n    - locator resolved to <button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>\n  - attempting click action\n    2 × waiting for element to be visible, enabled and stable\n      - element is not stable\n    - retrying click action',
      location: { file: 'pages/invoice.page.ts', line: 20, column: 27 },
    },
  },
  {
    code: 'not-found',
    expectedFromAssertion: false,
    expectedSelector: "getByRole('button', { name: 'Save invoice' })",
    pw150: {
      message:
        "TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Save invoice' })",
      location: { file: 'tests/invoice.pw.ts', line: 9, column: 51 },
    },
    pw166: {
      message:
        "TimeoutError: locator.click: Timeout 800ms exceeded.\nCall log:\n  - waiting for getByRole('button', { name: 'Save invoice' })",
      location: { file: 'tests/invoice.pw.ts', line: 9, column: 51 },
    },
  },
  {
    code: 'navigation',
    expectedFromAssertion: false,
    pw150: {
      message:
        'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:59999/\nCall log:\n  - navigating to "http://127.0.0.1:59999/", waiting until "load"',
      location: { file: 'tests/invoices.pw.ts', line: 5, column: 14 },
    },
    pw166: {
      message:
        'Error: page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:59999/\nCall log:\n  - navigating to "http://127.0.0.1:59999/", waiting until "load"',
      location: { file: 'tests/invoices.pw.ts', line: 5, column: 14 },
    },
  },
  {
    code: 'browser',
    expectedFromAssertion: false,
    pw150: {
      message:
        "Error: browserType.launch: Executable doesn't exist at /ms-playwright/chromium-1148/chrome-linux/chrome\nPlease run the following command to download new browsers:\n    npx playwright install",
      location: { file: 'tests/invoices.pw.ts', line: 4, column: 1 },
    },
    pw166: {
      message:
        "Error: locator.click: Target page, context or browser has been closed\nCall log:\n  - waiting for locator('#save-btn')",
      location: { file: 'tests/invoices.pw.ts', line: 12, column: 28 },
    },
  },
  {
    code: 'assertion',
    expectedFromAssertion: true,
    expectedSelector: "locator('#status-msg')",
    pw150: {
      message:
        'Error: Timed out 500ms waiting for expect(locator).toHaveText(expected)\n\nLocator: locator(\'#status-msg\')\nExpected string: "Saved: Contoso"\nReceived string: ""\nCall log:\n  - expect.toHaveText with timeout 500ms\n  - waiting for locator(\'#status-msg\')\n    4 × locator resolved to <p role="status" id="status-msg"></p>\n      - unexpected value ""',
      location: { file: 'tests/outcomes.pw.ts', line: 17, column: 43 },
    },
    pw166: {
      message:
        'Error: expect(locator).toHaveText(expected) failed\n\nLocator: locator(\'#status-msg\')\nExpected: "Saved: Contoso"\nReceived: ""\nTimeout: 500ms\n\nCall log:\n  - Expect "toHaveText" with timeout 500ms\n  - waiting for locator(\'#status-msg\')\n    4 × locator resolved to <p id="status-msg" role="status"></p>\n      - unexpected value ""',
      location: { file: 'tests/outcomes.pw.ts', line: 17, column: 43 },
    },
  },
  {
    code: 'code',
    expectedFromAssertion: false,
    pw150: {
      message: "TypeError: Cannot read properties of undefined (reading 'click')",
      stack:
        "TypeError: Cannot read properties of undefined (reading 'click')\n    at /workspace/project/tests/invoice.pw.ts:18:22\n    at /workspace/project/node_modules/playwright/lib/worker/workerMain.js:322:9",
      location: { file: 'tests/invoice.pw.ts', line: 18, column: 22 },
    },
    pw166: {
      message: 'ReferenceError: missingHelper is not defined',
      stack:
        'ReferenceError: missingHelper is not defined\n    at C:\\work\\project\\tests\\invoice.pw.ts:21:5\n    at C:\\work\\project\\node_modules\\playwright\\lib\\worker\\workerMain.js:345:11',
      location: { file: 'tests/invoice.pw.ts', line: 21, column: 5 },
    },
  },
  {
    code: 'timeout',
    expectedFromAssertion: false,
    pw150: {
      message: 'Test timeout of 30000ms exceeded.',
      location: { file: 'tests/slow.pw.ts', line: 4, column: 1 },
    },
    pw166: {
      message: 'Test timeout of 30000ms exceeded while running "beforeEach" hook.',
      location: { file: 'tests/slow.pw.ts', line: 4, column: 1 },
    },
  },
  {
    code: 'unknown',
    expectedFromAssertion: false,
    pw150: {
      message: 'Error: Custom domain invariant broken in billing service (code 9182)',
      location: { file: 'tests/billing.pw.ts', line: 33, column: 9 },
    },
    pw166: {
      message: 'Error: Unexpected opaque plugin failure without standard Playwright diagnostics',
      location: { file: 'tests/billing.pw.ts', line: 41, column: 5 },
    },
  },
];

describe('failure diagnosis', () => {
  it('each code from its samples in both versions', () => {
    // Ensure our sample table covers every single DiagnosisCode in SPEC §7.
    expect(SAMPLES_BY_CODE.map((s) => s.code)).toEqual([...DIAGNOSIS_CODES]);

    for (const sample of SAMPLES_BY_CODE) {
      for (const [versionLabel, err] of [
        ['1.50', sample.pw150],
        ['1.66.1', sample.pw166],
      ] as const) {
        const result = diagnoseFailure({
          errors: [err],
          ...(sample.finalUrl ? { finalUrl: sample.finalUrl } : {}),
          ...(sample.sessionLoginUrl ? { sessionLoginUrl: sample.sessionLoginUrl } : {}),
        });

        expect(result.code, `${sample.code} (Playwright ${versionLabel})`).toBe(sample.code);
        if (sample.expectedFromAssertion !== undefined) {
          expect(
            result.fromAssertion,
            `${sample.code} fromAssertion (Playwright ${versionLabel})`,
          ).toBe(sample.expectedFromAssertion);
        }
        if (sample.expectedSelector !== undefined) {
          expect(result.selector, `${sample.code} selector (Playwright ${versionLabel})`).toBe(
            sample.expectedSelector,
          );
        }
        expect(result.originalMessage).toBe(stripControlChars(err.message));
      }
    }
  });

  it('the most specific code wins', () => {
    // Pairwise verification across the exact SPEC §7 precedence chain:
    // session > ambiguous > covered > disabled > not-visible > unstable >
    // not-found > navigation > browser > assertion > code > timeout > unknown
    const orderedSamples = SAMPLES_BY_CODE.filter((s) => s.code !== 'session');
    for (let i = 0; i < orderedSamples.length - 1; i += 1) {
      const moreSpecific = orderedSamples[i]!;
      const lessSpecific = orderedSamples[i + 1]!;

      // Place the less specific error FIRST to verify ordering does not depend on array position.
      const res = diagnoseFailure({
        errors: [lessSpecific.pw166, moreSpecific.pw166],
      });
      expect(res.code, `${moreSpecific.code} should beat ${lessSpecific.code}`).toBe(
        moreSpecific.code,
      );
    }

    // Session redirect beats even the highest-priority Playwright error (ambiguous).
    const ambiguousSample = SAMPLES_BY_CODE.find((s) => s.code === 'ambiguous')!;
    const sessionRes = diagnoseFailure({
      errors: [ambiguousSample.pw166],
      finalUrl: 'http://127.0.0.1:4100/login?redirect=%2Finvoices',
      sessionLoginUrl: 'http://127.0.0.1:4100/login/',
    });
    expect(sessionRes.code).toBe('session');

    // Within a single combined message, covered beats disabled/not-visible/unstable/not-found/timeout.
    const combinedMessage: ManifestError = {
      message: [
        'TimeoutError: locator.click: Timeout 800ms exceeded.',
        'Call log:',
        "  - waiting for locator('#save-btn')",
        '    - locator resolved to <button id="save-btn">Save</button>',
        '  - attempting click action',
        '    - element is not stable',
        '    - element is not visible',
        '    - element is not enabled',
        '    - <div id="overlay">Modal</div> intercepts pointer events',
      ].join('\n'),
    };
    expect(diagnoseFailure({ errors: [combinedMessage] }).code).toBe('covered');
  });

  it('page text that imitates an error message does not change the code', () => {
    // 1. Assertion failure where Received/Expected values contain high-priority error phrases.
    const spoofedAssertion = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: expect(locator).toHaveText(expected) failed',
            '',
            "Locator: locator('#status-msg')",
            'Expected string: "Element is not visible"',
            'Received string: "strict mode violation: locator(\'#x\') resolved to 2 elements"',
            'Timeout: 500ms',
            '',
            'Call log:',
            '  - Expect "toHaveText" with timeout 500ms',
            "  - waiting for locator('#status-msg')",
            '    4 × locator resolved to <p id="status-msg">strict mode violation: intercepts pointer events</p>',
            '      - unexpected value "strict mode violation: intercepts pointer events"',
          ].join('\n'),
        },
      ],
    });
    expect(spoofedAssertion.code).toBe('assertion');
    expect(spoofedAssertion.fromAssertion).toBe(true);
    expect(spoofedAssertion.selector).toBe("locator('#status-msg')");

    // 2. Unified diff format with spoofed text on diff lines (including a blank line after headers).
    const spoofedDiff = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: expect(received).toBe(expected) // Object.is equality',
            '',
            '- Expected  - 1',
            '+ Received  + 3',
            '',
            '- Element is not enabled',
            '+ strict mode violation',
            '+ element is not stable',
            '+ net::ERR_CONNECTION_REFUSED',
          ].join('\n'),
        },
      ],
    });
    expect(spoofedDiff.code).toBe('assertion');
    expect(spoofedDiff.fromAssertion).toBe(true);

    // 3. Expected pattern and multiline Received value imitating browser/actionability failures.
    const spoofedMultiline = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: Timed out 500ms waiting for expect(locator).toContainText(expected)',
            '',
            "Locator: getByText('Element is not visible')",
            'Expected pattern: /strict mode violation/',
            'Received: "Target page, context or browser has been closed',
            'element is not enabled',
            'intercepts pointer events"',
            'Call log:',
            '  - expect.toContainText with timeout 500ms',
            "  - waiting for getByText('Element is not visible')",
            '    3 × locator resolved to <div>element is not stable</div>',
            '      - unexpected value "element is not stable"',
          ].join('\n'),
        },
      ],
    });
    expect(spoofedMultiline.code).toBe('assertion');
    expect(spoofedMultiline.fromAssertion).toBe(true);

    // 4. Not-found locator whose selector text imitates "Element is not visible".
    const spoofedSelectorNotFound = diagnoseFailure({
      errors: [
        {
          message: [
            'TimeoutError: locator.click: Timeout 800ms exceeded.',
            'Call log:',
            "  - waiting for getByText('Element is not visible')",
          ].join('\n'),
        },
      ],
    });
    expect(spoofedSelectorNotFound.code).toBe('not-found');
    expect(spoofedSelectorNotFound.selector).toBe("getByText('Element is not visible')");

    // 5. Covering overlay whose inner text says "strict mode violation" remains `covered`.
    const spoofedOverlay = diagnoseFailure({
      errors: [
        {
          message: [
            'TimeoutError: locator.click: Timeout 800ms exceeded.',
            'Call log:',
            "  - waiting for locator('#save-btn')",
            '    - locator resolved to <button id="save-btn">Save</button>',
            '  - attempting click action',
            '    - <div id="overlay">strict mode violation</div> intercepts pointer events',
          ].join('\n'),
        },
      ],
    });
    expect(spoofedOverlay.code).toBe('covered');
  });

  it('an unrecognised message is unknown and keeps the original', () => {
    const rawWithAnsi =
      '\u001b[31mCustomFailure:\u001b[0m Opaque subsystem aborted with token \u0007XYZ-42\n\tdetails preserved';
    const res = diagnoseFailure({
      errors: [{ message: rawWithAnsi }],
    });

    expect(res.code).toBe('unknown');
    expect(res.fromAssertion).toBe(false);
    expect(res.originalMessage).toBe(
      'CustomFailure: Opaque subsystem aborted with token XYZ-42\n\tdetails preserved',
    );

    // A JS error without any project stack frame is also unknown (never guessed).
    const externalJsErr = diagnoseFailure({
      errors: [
        {
          message: "TypeError: Cannot read properties of null (reading 'foo')",
          stack:
            "TypeError: Cannot read properties of null (reading 'foo')\n    at /repo/node_modules/some-lib/index.js:12:4\n    at node:internal/timers:512:7",
        },
      ],
      projectRoot: '/repo',
    });
    expect(externalJsErr.code).toBe('unknown');

    // Empty errors array returns unknown.
    expect(diagnoseFailure({ errors: [] })).toEqual({
      code: 'unknown',
      fromAssertion: false,
      originalMessage: '',
    });
  });

  it('distinguishes expect whose locator was never found from assertion mismatch', () => {
    // Playwright 1.50 expect(locator) never found
    const pw150NotFound = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: Timed out 5000ms waiting for expect(locator).toBeVisible()',
            '',
            "Locator: getByTestId('save-invoice')",
            'Expected: visible',
            'Received: <element(s) not found>',
            'Call log:',
            '  - expect.toBeVisible with timeout 5000ms',
            "  - waiting for getByTestId('save-invoice')",
          ].join('\n'),
        },
      ],
    });
    expect(pw150NotFound.code).toBe('not-found');
    expect(pw150NotFound.fromAssertion).toBe(true);
    expect(pw150NotFound.selector).toBe("getByTestId('save-invoice')");

    // Playwright 1.66.1 expect(locator) never found
    const pw166NotFound = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: expect(locator).toBeVisible() failed',
            '',
            "Locator: getByTestId('save-invoice')",
            'Expected: visible',
            'Timeout: 500ms',
            'Error: element(s) not found',
            '',
            'Call log:',
            '  - Expect "toBeVisible" with timeout 500ms',
            "  - waiting for getByTestId('save-invoice')",
          ].join('\n'),
        },
      ],
    });
    expect(pw166NotFound.code).toBe('not-found');
    expect(pw166NotFound.fromAssertion).toBe(true);

    // Playwright 1.66.1 expect(locator).toBeVisible() where element WAS found (hidden) -> assertion
    const hiddenAssertion = diagnoseFailure({
      errors: [
        {
          message: [
            'Error: expect(locator).toBeVisible() failed',
            '',
            "Locator: getByTestId('save-invoice')",
            'Expected: visible',
            'Received: hidden',
            'Timeout: 500ms',
            '',
            'Call log:',
            '  - Expect "toBeVisible" with timeout 500ms',
            "  - waiting for getByTestId('save-invoice')",
            '    4 × locator resolved to <button id="save-btn" style="display:none">Save</button>',
            '      - unexpected value "hidden"',
          ].join('\n'),
        },
      ],
    });
    expect(hiddenAssertion.code).toBe('assertion');
    expect(hiddenAssertion.fromAssertion).toBe(true);
  });

  it('strips ANSI escape sequences and C0 control chars while keeping tabs and newlines', () => {
    const input = `\u001b[1;31mError:\u001b[22m\u001b[39m line1\r\n\tline2\u0000\u0007\u001fend`;
    expect(stripControlChars(input)).toBe('Error: line1\n\tline2end');
  });

  it('extracts location from stack when error.location is absent', () => {
    const res = diagnoseFailure({
      errors: [
        {
          message: 'TypeError: Cannot read properties of undefined',
          stack: [
            'TypeError: Cannot read properties of undefined',
            '    at Helper.run (C:\\work\\proj\\node_modules\\playwright\\index.js:10:2)',
            '    at InvoicePage.createInvoice (C:\\work\\proj\\pages\\invoice.page.ts:20:19)',
            '    at C:\\work\\proj\\tests\\invoice.pw.ts:7:5',
          ].join('\n'),
        },
      ],
      projectRoot: 'C:\\work\\proj',
    });

    expect(res.code).toBe('code');
    expect(res.file).toBe('pages/invoice.page.ts');
    expect(res.line).toBe(20);
    expect(res.column).toBe(19);
  });

  it('describes every diagnosis code in all six languages', () => {
    for (const lang of SUPPORTED_LANGUAGES) {
      const translator = createTranslator(lang);
      for (const code of DIAGNOSIS_CODES) {
        const described = describeDiagnosis(
          {
            code,
            fromAssertion: code === 'assertion',
            originalMessage: 'raw',
          },
          translator,
        );
        expect(described.title.length).toBeGreaterThan(0);
        expect(described.explanation.length).toBeGreaterThan(0);
        expect(described.nextStep.length).toBeGreaterThan(0);
        expect(described.title).not.toContain(`diagnosis.${code}`);
      }
    }
  });
});
