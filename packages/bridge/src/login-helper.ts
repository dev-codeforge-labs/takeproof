import { createRequire } from 'node:module';

interface LoginHelperArgs {
  playwrightCorePkgPath: string;
  url: string;
  channel?: string;
  headless?: boolean;
  supportsIndexedDb?: boolean;
}

type ParentMessage =
  | { type: 'start'; config: LoginHelperArgs }
  | { type: 'confirm' }
  | { type: 'cancel' }
  | { type: 'driver-eval'; script: string };

function send(msg: Record<string, unknown>): void {
  if (typeof process.send === 'function') {
    process.send(msg);
  }
}

let browser: any = null;
let context: any = null;
let mainPage: any = null;
let supportsIndexedDb = true;
let finished = false;

async function cleanupAndExit(code: number): Promise<void> {
  if (finished) return;
  finished = true;
  try {
    if (browser) {
      await browser.close();
    }
  } catch {
    // Already closed
  }
  process.exit(code);
}

process.on('message', async (msg: ParentMessage) => {
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'start') {
    try {
      supportsIndexedDb = msg.config.supportsIndexedDb !== false;
      const req = createRequire(msg.config.playwrightCorePkgPath);
      const pwCore = req(msg.config.playwrightCorePkgPath.replace(/package\.json$/, '')) as {
        chromium: any;
      };

      const launchOptions: Record<string, unknown> = {
        headless: msg.config.headless === true,
      };
      if (msg.config.channel) {
        launchOptions['channel'] = msg.config.channel;
      }

      browser = await pwCore.chromium.launch(launchOptions);
      context = await browser.newContext({
        // Never record screenshots, video, or traces during login (P3.S2)
      });
      mainPage = await context.newPage();

      browser.on('disconnected', () => {
        if (!finished) {
          send({ type: 'closed' });
          void cleanupAndExit(0);
        }
      });

      mainPage.on('close', () => {
        if (!finished && context && context.pages().length === 0) {
          send({ type: 'closed' });
          void cleanupAndExit(0);
        }
      });

      await mainPage.goto(msg.config.url, { waitUntil: 'domcontentloaded' });
      send({ type: 'ready', url: mainPage.url() });
    } catch (err) {
      send({
        type: 'error',
        code: 'SESSION_BROWSER_MISSING',
        reason: err instanceof Error ? err.message : String(err),
      });
      await cleanupAndExit(1);
    }
    return;
  }

  if (msg.type === 'driver-eval') {
    // Only reachable over private parent IPC channel from in-process test driver
    try {
      if (!mainPage) throw new Error('Page not open');
      const fn = new Function('page', `return (async () => { ${msg.script} })();`);
      await fn(mainPage);
      send({ type: 'driver-done', url: mainPage.url() });
    } catch (err) {
      send({
        type: 'driver-error',
        reason: err instanceof Error ? err.message : String(err),
      });
    }
    return;
  }

  if (msg.type === 'confirm') {
    try {
      if (!context || !mainPage) {
        send({ type: 'closed' });
        await cleanupAndExit(0);
        return;
      }

      const storageState = supportsIndexedDb
        ? await context.storageState({ indexedDB: true })
        : await context.storageState();

      const sessionStorageByOrigin: Record<string, Record<string, string>> = {};
      const pages: any[] = context.pages();
      for (const p of pages) {
        try {
          if (p.isClosed()) continue;
          const result = (await p.evaluate(() => {
            const origin = window.location.origin;
            const data: Record<string, string> = {};
            for (let i = 0; i < window.sessionStorage.length; i += 1) {
              const k = window.sessionStorage.key(i);
              if (k !== null) {
                const v = window.sessionStorage.getItem(k);
                if (v !== null) data[k] = v;
              }
            }
            return { origin, data };
          })) as { origin: string; data: Record<string, string> };

          if (result.origin && result.origin !== 'null' && Object.keys(result.data).length > 0) {
            sessionStorageByOrigin[result.origin] = {
              ...(sessionStorageByOrigin[result.origin] ?? {}),
              ...result.data,
            };
          }
        } catch {
          // Ignore cross-origin or closed pages
        }
      }

      const activePage = pages.find((p) => !p.isClosed()) ?? mainPage;
      const confirmUrl = activePage && !activePage.isClosed() ? activePage.url() : '';

      send({
        type: 'confirmed',
        confirmUrl,
        storageState,
        sessionStorage: sessionStorageByOrigin,
      });
      await cleanupAndExit(0);
    } catch (err) {
      send({
        type: 'error',
        code: 'INTERNAL_ERROR',
        reason: err instanceof Error ? err.message : String(err),
      });
      await cleanupAndExit(1);
    }
    return;
  }

  if (msg.type === 'cancel') {
    send({ type: 'cancelled' });
    await cleanupAndExit(0);
  }
});
