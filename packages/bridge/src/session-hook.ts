import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const SESSION_WRAP_SYMBOL = Symbol.for('takeproof.sessionWrapInstalled');

/**
 * Installs a lightweight wrap on the target project's `playwright-core` browser types
 * ONLY when sessionStorage needs restoration (P3.S3, SPEC 5.2, D9).
 * Restores sessionStorage ONLY on matching origins and ONLY once per tab (when empty),
 * so signing out inside a test is respected.
 */
export function installSessionStorageHook(params: {
  playwrightCorePkgPath?: string;
  configPath: string;
  sessionStoragePath: string;
}): boolean {
  const data = JSON.parse(readFileSync(params.sessionStoragePath, 'utf8')) as Record<
    string,
    Record<string, string>
  >;

  const hasAnyEntries = Object.values(data).some((entries) => Object.keys(entries).length > 0);
  if (!hasAnyEntries) {
    return false;
  }

  let pwCore: any;
  try {
    const req = createRequire(params.playwrightCorePkgPath ?? params.configPath);
    pwCore = params.playwrightCorePkgPath
      ? req(params.playwrightCorePkgPath.replace(/package\.json$/, ''))
      : req('playwright-core');
  } catch {
    return false;
  }

  if (!pwCore || pwCore[SESSION_WRAP_SYMBOL]) {
    return true;
  }
  pwCore[SESSION_WRAP_SYMBOL] = true;

  const initFn = (storageByOrigin: Record<string, Record<string, string>>) => {
    try {
      const origin = window.location.origin;
      const entries = storageByOrigin[origin];
      if (!entries) return;
      const markerPrefix = `__tp_ss_restored:${origin}`;
      if (window.name === markerPrefix) {
        return;
      }
      if (window.sessionStorage.length === 0) {
        for (const [k, v] of Object.entries(entries)) {
          window.sessionStorage.setItem(k, v);
        }
      }
      if (!window.name) {
        window.name = markerPrefix;
      }
    } catch {
      // Ignore restricted origins
    }
  };

  for (const browserName of ['chromium', 'firefox', 'webkit']) {
    const browserType = pwCore[browserName];
    if (!browserType || typeof browserType.launch !== 'function') continue;

    const origLaunch = browserType.launch.bind(browserType);
    browserType.launch = async (...args: any[]) => {
      const browser = await origLaunch(...args);
      if (browser && typeof browser.newContext === 'function') {
        const origNewContext = browser.newContext.bind(browser);
        browser.newContext = async (...ctxArgs: any[]) => {
          const context = await origNewContext(...ctxArgs);
          if (context && typeof context.addInitScript === 'function') {
            await context.addInitScript(initFn, data);
          }
          return context;
        };
      }
      return browser;
    };
  }

  return true;
}
