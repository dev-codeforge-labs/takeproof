import { createRequire } from 'node:module';

const OBSERVER_SYMBOL = Symbol.for('takeproof.finalUrlObserver');

/** Leaves out the query and anything after the hash that is not a route: they can carry sign-in codes (R6). */
export function withoutSecrets(rawUrl: string): string | undefined {
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    const route = /^#!?\//.test(url.hash) ? url.hash.replace(/\?.*$/, '') : '';
    return `${url.origin}${url.pathname}${route}`;
  } catch {
    return undefined;
  }
}

/**
 * Saves the address of the last page of each test when its context closes.
 * It listens to the notifications that the Playwright runner itself uses, so nothing is wrapped (SPEC 5.2).
 * If a version lacks them, no address is saved.
 */
export function installFinalUrlObserver(params: {
  playwrightCorePkgPath?: string;
  configPath: string;
}): boolean {
  try {
    const projectRequire = createRequire(params.configPath);
    const pwCore: any = params.playwrightCorePkgPath
      ? createRequire(params.playwrightCorePkgPath)(
          params.playwrightCorePkgPath.replace(/package\.json$/, ''),
        )
      : projectRequire('playwright-core');
    const notifications = pwCore?._instrumentation;
    if (typeof notifications?.addListener !== 'function') return false;
    if (pwCore[OBSERVER_SYMBOL]) return true;
    pwCore[OBSERVER_SYMBOL] = true;

    notifications.addListener({
      runBeforeCloseBrowserContext: async (context: any) => {
        try {
          const url = withoutSecrets(String(context.pages().at(-1)?.url() ?? ''));
          if (!url) return;
          projectRequire('@playwright/test')
            .test.info()
            .attachments.push({
              name: '__takeproof_final_url',
              contentType: 'text/plain',
              body: Buffer.from(url),
            });
        } catch {
          // Outside a test, for example in a global setup
        }
      },
    });
    return true;
  } catch {
    return false;
  }
}
