import { appendFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROBE_INSTALLED_SYMBOL = Symbol.for('takeproof.probeInstalled');
const LOCATOR_META_SYMBOL = Symbol.for('takeproof.locatorMeta');

const LOCATOR_CREATORS = [
  'locator',
  'getByRole',
  'getByLabel',
  'getByPlaceholder',
  'getByText',
  'getByTitle',
  'getByTestId',
  'getByAltText',
] as const;

const LOCATOR_CHAINERS = ['first', 'last', 'nth', 'filter', 'and', 'or'] as const;

const LOCATOR_ACTIONS = [
  'click',
  'dblclick',
  'fill',
  'type',
  'press',
  'check',
  'uncheck',
  'selectOption',
  'hover',
  'focus',
  'tap',
] as const;

export interface ProbeInstallOptions {
  mode: 'learn' | 'repair' | 'trial';
  projectRoot: string;
  configPath: string;
  playwrightCorePkgPath?: string;
  probeOutputPath: string;
  trialReplacement?: {
    file: string;
    line: number;
    locatorExpression: string;
    oldSelectorText?: string;
  };
  /** Test that is running in this worker, so that a failure is never given to another test or attempt. */
  currentTest?: () => CurrentTest | undefined;
}

interface CurrentTest {
  testId: string;
  retry: number;
}

export interface ProbeGuardResult {
  installed: boolean;
  reason?: string;
}

interface LocatorMeta {
  file: string;
  line: number;
  column: number;
  selectorText: string;
  page: any;
}

function normalizePosix(p: string): string {
  return p.replace(/\\/g, '/');
}

function appendProbeRecord(outputPath: string, record: Record<string, unknown>): void {
  try {
    mkdirSync(dirname(outputPath), { recursive: true });
    appendFileSync(outputPath, `${JSON.stringify(record)}\n`, 'utf8');
  } catch {
    // Never break target test execution if probe logging fails
  }
}

export function extractCreationPosition(
  stack: string | undefined,
  projectRoot: string,
): { file: string; line: number; column: number } | null {
  if (!stack) return null;
  const normRoot = normalizePosix(resolve(projectRoot));
  const lowerRoot = process.platform === 'win32' ? normRoot.toLowerCase() : normRoot;

  for (const rawLine of stack.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    const match = /(?:\(|^at\s+)((?:file:\/\/\/|[A-Za-z]:[\\/]|\/).+?):(\d+):(\d+)\)?$/.exec(
      trimmed,
    );
    if (!match) continue;
    let filePath = match[1] ?? '';
    if (filePath.startsWith('file://')) {
      try {
        filePath = fileURLToPath(filePath);
      } catch {
        continue;
      }
    }
    const resolved = normalizePosix(resolve(filePath));
    const cmp = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    if (!cmp.startsWith(lowerRoot)) continue;
    if (cmp.includes('/node_modules/') || cmp.includes('/.takeproof-')) continue;
    return {
      file: normalizePosix(relative(projectRoot, resolved)),
      line: Number(match[2]),
      column: Number(match[3]),
    };
  }
  return null;
}

function formatSelectorCall(method: string, args: unknown[]): string {
  const formattedArgs = args
    .map((a) => {
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(', ');
  return `${method}(${formattedArgs})`;
}

/**
 * Evaluates a normalized Playwright locator expression (e.g. `getByRole('button', { name: 'Store' })`)
 * safely on a Page root without using eval/Function on untrusted input.
 */
function resolveNormalizedLocatorOnPage(page: any, expression: string): any | null {
  const trimmed = expression.trim().replace(/^page\./, '');
  // Match simple chained calls: method(arg1, arg2).nth(0) etc.
  const callRe =
    /(locator|getByRole|getByLabel|getByPlaceholder|getByText|getByTitle|getByTestId|getByAltText|first|last|nth)\s*\(([^)]*)\)/g;
  let current: any = page;
  let matchedAny = false;
  for (const m of trimmed.matchAll(callRe)) {
    const method = m[1]!;
    const rawArgs = (m[2] ?? '').trim();
    if (typeof current?.[method] !== 'function') return null;
    if (!rawArgs) {
      current = current[method]();
      matchedAny = true;
      continue;
    }
    // Parse JS object/string/number args safely via JSON-compatible conversion
    try {
      const jsonReady = rawArgs
        .replace(/'((?:\\.|[^'\\])*)'/g, (_all, inner: string) =>
          JSON.stringify(inner.replace(/\\'/g, "'")),
        )
        .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":');
      const parsedArgs = JSON.parse(`[${jsonReady}]`) as unknown[];
      current = current[method](...parsedArgs);
      matchedAny = true;
    } catch {
      return null;
    }
  }
  return matchedAny ? current : null;
}

/**
 * Collects sanitized descriptors of interactive elements across document & open shadow roots.
 * NEVER reads field values or `<input type="password">` elements (SPEC 8.1, R6).
 */
function browserDescribeElements(maxElements: number): unknown[] {
  const INTERACTIVE_TAGS = new Set(['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA']);
  const INTERACTIVE_ROLES = new Set([
    'button',
    'link',
    'textbox',
    'checkbox',
    'radio',
    'combobox',
    'menuitem',
    'tab',
    'switch',
  ]);

  const results: unknown[] = [];

  function inferRole(el: Element): string {
    const explicit = el.getAttribute('role');
    if (explicit) return explicit.trim().toLowerCase();
    const tag = el.tagName.toUpperCase();
    if (tag === 'BUTTON') return 'button';
    if (tag === 'A' && el.hasAttribute('href')) return 'link';
    if (tag === 'SELECT') return 'combobox';
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'button' || type === 'submit' || type === 'reset') return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      return 'textbox';
    }
    return '';
  }

  function findLabelText(el: Element, root: Document | ShadowRoot): string {
    const ariaLabel = el.getAttribute('aria-label');
    if (ariaLabel) return ariaLabel.trim();
    const id = el.getAttribute('id');
    if (id) {
      const lbl = root.querySelector(`label[for="${CSS.escape(id)}"]`);
      if (lbl?.textContent) return lbl.textContent.trim();
    }
    const parentLabel = el.closest('label');
    if (parentLabel?.textContent) return parentLabel.textContent.trim();
    return '';
  }

  function findContainerName(el: Element): string {
    let cur: Element | null = el.parentElement;
    while (cur) {
      const labelledBy = cur.getAttribute('aria-labelledby');
      if (labelledBy) {
        const heading = document.getElementById(labelledBy);
        if (heading?.textContent) return heading.textContent.trim().slice(0, 80);
      }
      const aria = cur.getAttribute('aria-label');
      if (aria) return aria.trim().slice(0, 80);
      const heading = cur.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > legend');
      if (heading?.textContent) return heading.textContent.trim().slice(0, 80);
      cur = cur.parentElement;
    }
    return '';
  }

  function stableClassesOf(el: Element): string[] {
    const cls = el.getAttribute('class') || '';
    return cls
      .split(/\s+/)
      .filter((c) => c.length > 0 && !/[0-9]{4,}|^css-|^sc-|^ng-tns-/.test(c))
      .slice(0, 8);
  }

  function actionableList(el: Element, role: string): string[] {
    const list: string[] = ['click', 'hover', 'focus', 'tap'];
    if (role === 'textbox') list.push('fill', 'type', 'press');
    if (role === 'checkbox' || role === 'radio' || role === 'switch') list.push('check', 'uncheck');
    if (role === 'combobox') list.push('selectOption');
    return list;
  }

  function buildCandidateSelector(el: Element, role: string, name: string, testId: string): string {
    if (testId) return `getByTestId(${JSON.stringify(testId)})`;
    if (role && name)
      return `getByRole(${JSON.stringify(role)}, { name: ${JSON.stringify(name)} })`;
    const id = el.getAttribute('id');
    if (id) return `locator(${JSON.stringify(`#${id}`)})`;
    return '';
  }

  function visitRoot(root: Document | ShadowRoot, inShadowRoot: boolean): void {
    const all = Array.from(root.querySelectorAll('*'));
    for (const el of all) {
      if (results.length >= maxElements) return;

      // Never touch password inputs (SPEC 8.1)
      if (
        el.tagName.toUpperCase() === 'INPUT' &&
        (el.getAttribute('type') || '').toLowerCase() === 'password'
      ) {
        continue;
      }

      const role = inferRole(el);
      const isInteractive =
        INTERACTIVE_TAGS.has(el.tagName.toUpperCase()) || INTERACTIVE_ROLES.has(role);

      if (isInteractive) {
        const style = window.getComputedStyle(el);
        const visible = style.display !== 'none' && style.visibility !== 'hidden';
        if (visible) {
          const label = findLabelText(el, root);
          const placeholder = (el.getAttribute('placeholder') || '').trim();
          const title = (el.getAttribute('title') || '').trim();
          const testId = (el.getAttribute('data-testid') || '').trim();
          const id = (el.getAttribute('id') || '').trim();
          // Never read input `.value`! Only static element textContent for non-inputs.
          const rawText =
            el.tagName.toUpperCase() === 'INPUT' || el.tagName.toUpperCase() === 'TEXTAREA'
              ? ''
              : (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
          const accessibleName = (label || rawText || title || placeholder).slice(0, 80);
          const tag = el.tagName.toLowerCase();

          results.push({
            role,
            accessibleName,
            label,
            placeholder,
            title,
            testId,
            id,
            tag,
            stableClasses: stableClassesOf(el),
            visibleText: rawText,
            container: findContainerName(el),
            positionAmongEquals: 0,
            normalizedLocator: buildCandidateSelector(el, role, accessibleName, testId),
            inShadowRoot,
            actionableFor: actionableList(el, role),
          });
        }
      }

      if ((el as HTMLElement).shadowRoot) {
        visitRoot((el as HTMLElement).shadowRoot!, true);
      }
    }
  }

  visitRoot(document, false);
  return results;
}

async function collectCandidatesOnPage(page: any): Promise<any[]> {
  const all: any[] = [];
  const frames: any[] =
    typeof page.frames === 'function' ? page.frames() : [page.mainFrame?.() ?? page];

  for (let i = 0; i < frames.length; i += 1) {
    const frame = frames[i];
    if (!frame || typeof frame.evaluate !== 'function') continue;
    try {
      const items = (await frame.evaluate(browserDescribeElements, 50)) as any[];
      const isMain = frame === page.mainFrame?.();
      for (const item of items) {
        if (!isMain) {
          item.framePath = [frame.name?.() || frame.url?.() || `frame-${i}`];
        }
        // Try Playwright's normalize() for main-frame elements (SPEC 8.1)
        if (isMain && item.id && typeof page.locator === 'function') {
          try {
            const loc = page.locator(`#${item.id}`);
            if (typeof loc.normalize === 'function' && (await loc.count()) === 1) {
              const normalized = await loc.normalize();
              const asStr = String(normalized?.toString?.() ?? '');
              if (asStr && !asStr.includes('Locator@')) {
                item.normalizedLocator = asStr.replace(/^page\./, '');
              }
            }
          } catch {
            // Keep deterministic fallback locator
          }
        }
        all.push(item);
      }
    } catch {
      // Ignore detached or cross-origin frames
    }
  }
  return all;
}

async function describeSingleLocatorElement(locator: any): Promise<any | null> {
  try {
    if ((await locator.count()) !== 1) return null;
    const desc = await locator.evaluate((el: Element) => {
      if (
        el.tagName.toUpperCase() === 'INPUT' &&
        (el.getAttribute('type') || '').toLowerCase() === 'password'
      ) {
        return null;
      }
      const tag = el.tagName.toLowerCase();
      const explicitRole = el.getAttribute('role');
      const role =
        explicitRole ||
        (tag === 'button'
          ? 'button'
          : tag === 'a'
            ? 'link'
            : tag === 'select'
              ? 'combobox'
              : tag === 'input' || tag === 'textarea'
                ? 'textbox'
                : '');
      const aria = (el.getAttribute('aria-label') || '').trim();
      const id = (el.getAttribute('id') || '').trim();
      const lbl = id
        ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim() || ''
        : '';
      const placeholder = (el.getAttribute('placeholder') || '').trim();
      const title = (el.getAttribute('title') || '').trim();
      const testId = (el.getAttribute('data-testid') || '').trim();
      const visibleText =
        tag === 'input' || tag === 'textarea'
          ? ''
          : (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80);
      const accessibleName = (aria || lbl || visibleText || title || placeholder).slice(0, 80);
      const cls = (el.getAttribute('class') || '')
        .split(/\s+/)
        .filter((c) => c.length > 0 && !/[0-9]{4,}|^css-|^sc-/.test(c))
        .slice(0, 8);

      let container = '';
      let cur: Element | null = el.parentElement;
      while (cur) {
        const lb = cur.getAttribute('aria-labelledby');
        if (lb) {
          const h = document.getElementById(lb);
          if (h?.textContent) {
            container = h.textContent.trim().slice(0, 80);
            break;
          }
        }
        const h = cur.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > legend');
        if (h?.textContent) {
          container = h.textContent.trim().slice(0, 80);
          break;
        }
        cur = cur.parentElement;
      }

      return {
        role,
        accessibleName,
        label: aria || lbl,
        placeholder,
        title,
        testId,
        id,
        tag,
        stableClasses: cls,
        visibleText,
        container,
        positionAmongEquals: 0,
        normalizedLocator: '',
      };
    });
    if (!desc) return null;
    try {
      if (typeof locator.normalize === 'function') {
        const normalized = await locator.normalize();
        const str = String(normalized?.toString?.() ?? '');
        if (str && !str.includes('Locator@')) {
          desc.normalizedLocator = str.replace(/^page\./, '');
        }
      }
    } catch {
      // Optional
    }
    return desc;
  } catch {
    return null;
  }
}

export function validatePlaywrightCoreForProbe(pwCore: unknown): ProbeGuardResult {
  if (!pwCore || typeof pwCore !== 'object') {
    return { installed: false, reason: 'playwright-core module is not an object' };
  }
  const obj = pwCore as Record<string, unknown>;
  const chromium = obj['chromium'] as Record<string, unknown> | undefined;
  if (!chromium || typeof chromium['launch'] !== 'function') {
    return { installed: false, reason: 'playwright-core.chromium.launch is missing' };
  }
  return { installed: true };
}

export function installProbeOnPlaywrightCore(
  pwCore: any,
  options: ProbeInstallOptions,
): ProbeGuardResult {
  const check = validatePlaywrightCoreForProbe(pwCore);
  if (!check.installed) {
    appendProbeRecord(options.probeOutputPath, {
      type: 'probe-disabled',
      reason: check.reason,
    });
    return check;
  }

  if (pwCore[PROBE_INSTALLED_SYMBOL]) {
    return { installed: true };
  }
  pwCore[PROBE_INSTALLED_SYMBOL] = true;

  let actionCounter = 0;
  // The replacement of a trial is created in the line it replaces, so it must not be wrapped again
  let creatingReplacement = false;

  function wrapLocator(locator: any, meta: LocatorMeta): any {
    if (!locator || typeof locator !== 'object') return locator;
    if (locator[LOCATOR_META_SYMBOL]) return locator;
    locator[LOCATOR_META_SYMBOL] = meta;

    // Chain methods inherit the FIRST creation position (P5.S1: "A chain counts from its first call")
    for (const method of [...LOCATOR_CREATORS, ...LOCATOR_CHAINERS]) {
      if (typeof locator[method] !== 'function') continue;
      const orig = locator[method].bind(locator);
      locator[method] = (...args: any[]) => {
        const child = orig(...args);
        const chainedSelector = `${meta.selectorText}.${formatSelectorCall(method, args)}`;
        return wrapLocator(child, {
          ...meta,
          selectorText: chainedSelector,
        });
      };
    }

    // Wrap actions
    for (const action of LOCATOR_ACTIONS) {
      if (typeof locator[action] !== 'function') continue;
      const origAction = locator[action].bind(locator);
      locator[action] = async (...args: any[]) => {
        const order = actionCounter;
        actionCounter += 1;
        // Read before the action, because Playwright forgets the test when it runs out of time
        const currentTest = options.currentTest?.();

        // Trial mode: replace ONLY at matching creation position during actions (NEVER assertions — R8, P5.S4)
        if (
          options.mode === 'trial' &&
          options.trialReplacement &&
          normalizePosix(meta.file) === normalizePosix(options.trialReplacement.file) &&
          meta.line === options.trialReplacement.line
        ) {
          let replacement: any;
          creatingReplacement = true;
          try {
            replacement = resolveNormalizedLocatorOnPage(
              meta.page,
              options.trialReplacement.locatorExpression,
            );
          } finally {
            creatingReplacement = false;
          }
          if (!replacement) {
            throw new Error(
              `Takeproof trial could not build replacement locator: ${options.trialReplacement.locatorExpression}`,
            );
          }
          const matchCount = await replacement.count();
          if (matchCount !== 1) {
            throw new Error(
              `Takeproof trial candidate stopped being unique (matched ${matchCount} elements)`,
            );
          }
          appendProbeRecord(options.probeOutputPath, {
            type: 'trial-replaced',
            file: meta.file,
            line: meta.line,
            action,
          });
          return replacement[action](...args);
        }

        // Learn mode: describe element BEFORE the action (P5.S2)
        if (options.mode === 'learn') {
          const element = await describeSingleLocatorElement(locator);
          if (element) {
            appendProbeRecord(options.probeOutputPath, {
              type: 'fingerprint',
              file: meta.file,
              line: meta.line,
              column: meta.column,
              selectorText: meta.selectorText,
              action,
              order,
              ...(currentTest ?? {}),
              element,
            });
          }
        }

        try {
          return await origAction(...args);
        } catch (origErr) {
          if (options.mode === 'repair') {
            const candidates = await collectCandidatesOnPage(meta.page);
            appendProbeRecord(options.probeOutputPath, {
              type: 'action-failed',
              file: meta.file,
              line: meta.line,
              column: meta.column,
              selectorText: meta.selectorText,
              action,
              order,
              ...(currentTest ?? {}),
              candidates,
            });
          }
          // Return the EXACT original error object unchanged (SPEC 8.1, P5.S1)
          throw origErr;
        }
      };
    }

    return locator;
  }

  function wrapPage(page: any): void {
    if (!page || page.__tpProbeWrapped) return;
    page.__tpProbeWrapped = true;

    for (const method of LOCATOR_CREATORS) {
      if (typeof page[method] !== 'function') continue;
      const orig = page[method].bind(page);
      page[method] = (...args: any[]) => {
        if (creatingReplacement) return orig(...args);
        const pos = extractCreationPosition(new Error().stack, options.projectRoot);
        const selectorText = formatSelectorCall(method, args);
        const locator = orig(...args);
        if (pos) {
          appendProbeRecord(options.probeOutputPath, {
            type: 'locator-created',
            file: pos.file,
            line: pos.line,
            column: pos.column,
            selectorText,
          });
          return wrapLocator(locator, {
            file: pos.file,
            line: pos.line,
            column: pos.column,
            selectorText,
            page,
          });
        }
        return locator;
      };
    }
  }

  function wrapContext(context: any): void {
    if (!context || context.__tpProbeWrapped) return;
    context.__tpProbeWrapped = true;
    if (typeof context.on === 'function') {
      context.on('page', (p: any) => wrapPage(p));
    }
    if (typeof context.newPage === 'function') {
      const origNewPage = context.newPage.bind(context);
      context.newPage = async (...args: any[]) => {
        const p = await origNewPage(...args);
        wrapPage(p);
        return p;
      };
    }
    if (typeof context.pages === 'function') {
      for (const p of context.pages()) {
        wrapPage(p);
      }
    }
  }

  function wrapBrowser(browser: any): any {
    if (!browser || browser.__tpProbeWrapped) return browser;
    browser.__tpProbeWrapped = true;
    for (const ctxMethod of ['newContext', '_newContextForReuse', '_innerNewContext']) {
      if (typeof browser[ctxMethod] !== 'function') continue;
      const origFn = browser[ctxMethod].bind(browser);
      browser[ctxMethod] = async (...ctxArgs: any[]) => {
        const ctx = await origFn(...ctxArgs);
        if (ctx && typeof ctx === 'object') {
          wrapContext(ctx);
        }
        return ctx;
      };
    }
    return browser;
  }

  const btProto = Object.getPrototypeOf(pwCore.chromium);
  if (btProto && typeof btProto.launch === 'function' && !btProto[PROBE_INSTALLED_SYMBOL]) {
    btProto[PROBE_INSTALLED_SYMBOL] = true;
    const origProtoLaunch = btProto.launch;
    btProto.launch = async function (this: any, ...args: any[]) {
      const browser = await origProtoLaunch.apply(this, args);
      return wrapBrowser(browser);
    };
  }

  for (const browserName of ['chromium', 'firefox', 'webkit']) {
    const browserType = pwCore[browserName];
    if (!browserType || typeof browserType.launch !== 'function') continue;
    if (btProto && browserType.launch === btProto.launch) continue;
    const origLaunch = browserType.launch.bind(browserType);
    browserType.launch = async (...args: any[]) => {
      const browser = await origLaunch(...args);
      return wrapBrowser(browser);
    };
  }

  return { installed: true };
}

export function installProbe(options: ProbeInstallOptions): ProbeGuardResult {
  let pwCore: unknown;
  try {
    const req = createRequire(options.playwrightCorePkgPath ?? options.configPath);
    pwCore = options.playwrightCorePkgPath
      ? req(options.playwrightCorePkgPath.replace(/package\.json$/, ''))
      : req('playwright-core');
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    appendProbeRecord(options.probeOutputPath, { type: 'probe-disabled', reason });
    return { installed: false, reason };
  }
  return installProbeOnPlaywrightCore(pwCore, {
    ...options,
    currentTest: options.currentTest ?? (() => readCurrentTest(options.configPath)),
  });
}

function readCurrentTest(configPath: string): CurrentTest | undefined {
  try {
    const info = createRequire(configPath)('@playwright/test').test.info();
    return { testId: String(info.testId), retry: Number(info.retry) };
  } catch {
    // Outside a test, for example in a global setup
    return undefined;
  }
}
