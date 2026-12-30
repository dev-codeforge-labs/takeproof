import { spawn, type ChildProcess } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getLoginHelperBundlePath } from '@takeproof/bridge';
import { DEFAULT_SETTINGS, TakeproofError, type SessionInfo } from '@takeproof/contracts';
import type { DiscoveredProject } from '../discovery/index.js';
import { killProcessTree } from '../run/process-tree.js';
import type { SessionStore } from './store.js';

export function validateSessionUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new TakeproofError('SESSION_INVALID_URL', { url: rawUrl });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TakeproofError('SESSION_INVALID_URL', { url: rawUrl });
  }
  return parsed;
}

export interface SessionLoginDriverContext {
  evaluateInPage(script: string): Promise<string>;
}

export interface StartSessionLoginOptions {
  project: DiscoveredProject;
  store: SessionStore;
  name: string;
  url: string;
  channel?: string;
  lifetimeHours?: number;
  /**
   * In-process test driver only (never exposed via CLI options or env vars — P3.S2).
   */
  testDriver?: (ctx: SessionLoginDriverContext) => Promise<'confirm' | 'cancel' | 'close'>;
}

export interface ActiveLoginSession {
  readonly name: string;
  readonly loginUrl: string;
  readonly origin: string;
  confirm(): Promise<SessionInfo | null>;
  cancel(): Promise<void>;
  waitUntilClosed(): Promise<void>;
}

type HelperInboundMsg =
  | { type: 'ready'; url: string }
  | { type: 'closed' }
  | { type: 'cancelled' }
  | { type: 'driver-done'; url: string }
  | { type: 'driver-error'; reason: string }
  | {
      type: 'confirmed';
      confirmUrl: string;
      storageState: Record<string, unknown>;
      sessionStorage: Record<string, Record<string, string>>;
    }
  | { type: 'error'; code: string; reason: string };

/**
 * Sanitizes error details so session state or tokens can never leak into error messages or events (R6, P3.S2).
 */
export function sanitizeLoginErrorReason(raw: string): string {
  const firstLine = raw.split(/\r?\n/, 1)[0] ?? 'Browser failed to launch';
  return firstLine.slice(0, 240);
}

export async function startSessionLogin(
  options: StartSessionLoginOptions,
): Promise<ActiveLoginSession> {
  const parsedUrl = validateSessionUrl(options.url);
  const helperPath = getLoginHelperBundlePath();
  const lifetimeHours = options.lifetimeHours ?? DEFAULT_SETTINGS.sessionLifetimeHours;

  const child: ChildProcess = spawn(process.execPath, [helperPath], {
    cwd: tmpdir(),
    env: {
      ...process.env,
      CHROME_LOG_FILE: join(tmpdir(), 'takeproof-chromium-login.log'),
    },
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });

  const stderrLines: string[] = [];
  child.stderr?.on('data', (c: Buffer) => {
    const text = c.toString('utf8').trim();
    if (text) stderrLines.push(text.slice(0, 200));
  });

  let closed = false;
  let closeResolve!: () => void;
  const closedPromise = new Promise<void>((res) => {
    closeResolve = res;
  });

  child.once('close', () => {
    closed = true;
    closeResolve();
  });

  // Wait for browser window to open and navigate to loginUrl
  await new Promise<void>((resolveReady, rejectReady) => {
    const onMessage = (msg: HelperInboundMsg) => {
      if (msg.type === 'ready') {
        cleanup();
        resolveReady();
      } else if (msg.type === 'error') {
        cleanup();
        rejectReady(
          new TakeproofError(
            msg.code === 'SESSION_BROWSER_MISSING' ? 'SESSION_BROWSER_MISSING' : 'INTERNAL_ERROR',
            { reason: sanitizeLoginErrorReason(msg.reason) },
          ),
        );
      } else if (msg.type === 'closed') {
        cleanup();
        rejectReady(
          new TakeproofError('SESSION_BROWSER_MISSING', {
            reason: 'Browser window closed before login started',
          }),
        );
      }
    };
    const onExit = () => {
      cleanup();
      rejectReady(
        new TakeproofError('SESSION_BROWSER_MISSING', {
          reason: sanitizeLoginErrorReason(stderrLines.join(' ') || 'Login helper exited early'),
        }),
      );
    };
    const cleanup = () => {
      child.off('message', onMessage);
      child.off('close', onExit);
    };
    child.on('message', onMessage);
    child.once('close', onExit);

    child.send({
      type: 'start',
      config: {
        playwrightCorePkgPath: options.project.playwrightCorePkgPath,
        url: parsedUrl.href,
        ...(options.channel ? { channel: options.channel } : {}),
        headless: Boolean(options.testDriver),
        supportsIndexedDb: options.project.capabilities.supportsIndexedDbStorageState,
      },
    });
  });

  const confirm = async (): Promise<SessionInfo | null> => {
    if (closed) return null;
    const result = await new Promise<{
      confirmUrl: string;
      storageState: Record<string, unknown>;
      sessionStorage: Record<string, Record<string, string>>;
    } | null>((resolveConfirm, rejectConfirm) => {
      const onMessage = (msg: HelperInboundMsg) => {
        if (msg.type === 'confirmed') {
          cleanup();
          resolveConfirm({
            confirmUrl: msg.confirmUrl,
            storageState: msg.storageState,
            sessionStorage: msg.sessionStorage,
          });
        } else if (msg.type === 'closed' || msg.type === 'cancelled') {
          cleanup();
          resolveConfirm(null);
        } else if (msg.type === 'error') {
          cleanup();
          rejectConfirm(
            new TakeproofError('INTERNAL_ERROR', {
              reason: sanitizeLoginErrorReason(msg.reason),
            }),
          );
        }
      };
      const onExit = () => {
        cleanup();
        resolveConfirm(null);
      };
      const cleanup = () => {
        child.off('message', onMessage);
        child.off('close', onExit);
      };
      child.on('message', onMessage);
      child.once('close', onExit);
      child.send({ type: 'confirm' });
    });

    await closedPromise;
    if (!result) return null;

    const confirmOrigin = (() => {
      try {
        return new URL(result.confirmUrl).origin;
      } catch {
        return parsedUrl.origin;
      }
    })();

    return options.store.save({
      name: options.name,
      projectPath: options.project.projectRoot,
      origin: confirmOrigin,
      loginUrl: parsedUrl.href,
      confirmUrl: result.confirmUrl || parsedUrl.href,
      lifetimeHours,
      storageState: result.storageState,
      sessionStorage: result.sessionStorage,
    });
  };

  const cancel = async (): Promise<void> => {
    if (closed) return;
    try {
      child.send({ type: 'cancel' });
    } catch {
      // IPC may already be closed
    }
    const timer = setTimeout(() => {
      if (!closed) {
        void killProcessTree(child);
      }
    }, 2000);
    await closedPromise;
    clearTimeout(timer);
  };

  if (options.testDriver) {
    const evaluateInPage = (script: string) =>
      new Promise<string>((resolveEval, rejectEval) => {
        const onMsg = (msg: HelperInboundMsg) => {
          if (msg.type === 'driver-done') {
            child.off('message', onMsg);
            resolveEval(msg.url);
          } else if (msg.type === 'driver-error') {
            child.off('message', onMsg);
            rejectEval(new Error(sanitizeLoginErrorReason(msg.reason)));
          }
        };
        child.on('message', onMsg);
        child.send({ type: 'driver-eval', script });
      });

    const action = await options.testDriver({ evaluateInPage });
    if (action === 'cancel' || action === 'close') {
      await cancel();
    }
  }

  return {
    name: options.name,
    loginUrl: parsedUrl.href,
    origin: parsedUrl.origin,
    confirm,
    cancel,
    waitUntilClosed: () => closedPromise,
  };
}
