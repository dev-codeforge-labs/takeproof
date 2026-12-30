import { createRequire } from 'node:module';

interface CheckHelperInput {
  playwrightCorePkgPath: string;
  channel?: string;
  confirmUrl: string;
  /** Compare the page with the one a visitor without a session gets. */
  compareSignedOut: boolean;
  storageState: Record<string, unknown>;
  sessionStorage: Record<string, Record<string, string>>;
}

function send(msg: Record<string, unknown>): void {
  if (typeof process.send === 'function') {
    process.send(msg);
  }
}

async function openAndSettle(context: any, url: string): Promise<any> {
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'networkidle', timeout: 15_000 }).catch(async () => {
    await page.waitForLoadState('domcontentloaded').catch(() => {});
  });
  // Allow brief client-side redirect scripts (e.g. localStorage/sessionStorage auth guards) to settle
  await page.waitForTimeout(250);
  return page;
}

/**
 * Describes the visible controls and headings, which do not change between visits as dates or tokens do.
 * Never reads field values, and the result does not leave this process (R6).
 */
async function describePage(page: any): Promise<{ hasPassword: boolean; signature: string }> {
  const content = (await page.evaluate(() => {
    const isVisible = (el: Element) => {
      const style = window.getComputedStyle(el);
      return el.getClientRects().length > 0 && style.visibility !== 'hidden';
    };
    const nodes = Array.from(
      document.querySelectorAll('input, select, textarea, button, a, h1, h2, h3'),
    ).filter(isVisible);
    const parts = nodes.map((el) => {
      const isField = /^(?:INPUT|SELECT|TEXTAREA)$/.test(el.tagName);
      const text = isField ? '' : (el.textContent ?? '').replace(/\s+/g, ' ').trim();
      const attributes = ['type', 'name', 'placeholder', 'aria-label'];
      return [el.tagName, ...attributes.map((a) => el.getAttribute(a) ?? ''), text].join('|');
    });
    const hasPassword = nodes.some(
      (el) => el.tagName === 'INPUT' && el.getAttribute('type')?.toLowerCase() === 'password',
    );
    return { hasPassword, parts };
  })) as { hasPassword: boolean; parts: string[] };
  const { origin, pathname } = new URL(page.url());
  return {
    hasPassword: content.hasPassword,
    signature: [origin + pathname, ...content.parts].join('\n'),
  };
}

process.on('message', async (msg: { type: 'check'; input: CheckHelperInput }) => {
  if (!msg || msg.type !== 'check') return;
  let browser: any = null;
  try {
    const req = createRequire(msg.input.playwrightCorePkgPath);
    const pwCore = req(msg.input.playwrightCorePkgPath.replace(/package\.json$/, '')) as {
      chromium: any;
    };
    browser = await pwCore.chromium.launch({
      headless: true,
      ...(msg.input.channel ? { channel: msg.input.channel } : {}),
    });
    const context = await browser.newContext({
      storageState: msg.input.storageState,
    });

    const hasSessionStorage = Object.values(msg.input.sessionStorage).some(
      (entries) => Object.keys(entries).length > 0,
    );
    if (hasSessionStorage) {
      await context.addInitScript((storageByOrigin: Record<string, Record<string, string>>) => {
        try {
          const entries = storageByOrigin[window.location.origin];
          if (!entries) return;
          const marker = `__tp_ss_restored:${window.location.origin}`;
          if (window.name === marker) return;
          if (window.sessionStorage.length === 0) {
            for (const [k, v] of Object.entries(entries)) {
              window.sessionStorage.setItem(k, v);
            }
          }
          if (!window.name) window.name = marker;
        } catch {
          // Ignore
        }
      }, msg.input.sessionStorage);
    }

    const page = await openAndSettle(context, msg.input.confirmUrl);
    const finalUrl = page.url();
    let looksSignedOut: boolean | undefined;
    if (msg.input.compareSignedOut) {
      const visitor = await openAndSettle(await browser.newContext(), msg.input.confirmUrl);
      const [mine, signedOut] = await Promise.all([describePage(page), describePage(visitor)]);
      looksSignedOut =
        mine.signature === signedOut.signature || (mine.hasPassword && signedOut.hasPassword);
    }
    await browser.close();
    send({ type: 'result', finalUrl, looksSignedOut });
    process.exit(0);
  } catch (err) {
    if (browser) {
      await browser.close().catch(() => {});
    }
    send({
      type: 'error',
      reason: err instanceof Error ? err.message : String(err),
    });
    process.exit(1);
  }
});
