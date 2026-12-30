import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getSessionCheckHelperBundlePath } from '@takeproof/bridge';
import { TakeproofError, type SessionInfo } from '@takeproof/contracts';
import type { DiscoveredProject } from '../discovery/index.js';
import { removeWorkingPath } from '../run/working-folders.js';
import { createOsPermissionRestrictor, type PermissionRestrictor } from './permissions.js';
import type { SessionStore } from './store.js';

function normalizeOriginAndPath(
  rawUrl: string,
): { origin: string; pathname: string; route: string } | null {
  try {
    const u = new URL(rawUrl);
    return {
      origin: u.origin.toLowerCase(),
      pathname: u.pathname.replace(/\/+$/, '') || '/',
      // Applications with routes after the hash have all their pages at the same path
      route: /^#!?\//.test(u.hash) ? u.hash.replace(/\?.*$/, '').replace(/\/+$/, '') : '',
    };
  } catch {
    return null;
  }
}

/** Compares origin, path and route after the hash. The query is ignored. */
export function isSameAppAddress(urlA: string, urlB: string): boolean {
  const a = normalizeOriginAndPath(urlA);
  const b = normalizeOriginAndPath(urlB);
  return (
    a !== null &&
    b !== null &&
    a.origin === b.origin &&
    a.pathname === b.pathname &&
    a.route === b.route
  );
}

export interface CheckSessionOptions {
  project: DiscoveredProject;
  store: SessionStore;
  name: string;
  targetOrigin?: string;
  /** Browser channel of the settings. */
  channel?: string;
}

export interface CheckSessionResult {
  valid: boolean;
  info: SessionInfo;
  finalUrl?: string;
}

export async function checkSession(options: CheckSessionOptions): Promise<CheckSessionResult> {
  const { info, state } = options.store.readState(options.name);

  if (options.targetOrigin) {
    const targetNorm = normalizeOriginAndPath(options.targetOrigin);
    const sessionNorm = normalizeOriginAndPath(info.origin);
    if (!targetNorm || !sessionNorm || targetNorm.origin !== sessionNorm.origin) {
      throw new TakeproofError('SESSION_ORIGIN_MISMATCH', {
        name: info.name,
        sessionOrigin: info.origin,
        origin: options.targetOrigin,
      });
    }
  }

  const helperPath = getSessionCheckHelperBundlePath();
  // When signing in and working share the address, only the content tells them apart
  const compareSignedOut = isSameAppAddress(info.confirmUrl, info.loginUrl);
  type Outcome = { ok: boolean; finalUrl?: string; looksSignedOut?: boolean; reason?: string };
  const outcome = await new Promise<Outcome>((resolveCheck) => {
    const child = spawn(process.execPath, [helperPath], {
      cwd: tmpdir(),
      env: {
        ...process.env,
        CHROME_LOG_FILE: join(tmpdir(), 'takeproof-chromium-check.log'),
      },
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });

    let settled = false;
    const done = (res: Outcome) => {
      if (settled) return;
      settled = true;
      resolveCheck(res);
    };

    child.on('message', (msg: { type: string } & Omit<Outcome, 'ok'>) => {
      if (msg.type === 'result') {
        done({ ok: true, finalUrl: msg.finalUrl, looksSignedOut: msg.looksSignedOut });
      } else if (msg.type === 'error') {
        done({ ok: false, reason: msg.reason });
      }
    });

    child.once('close', () => {
      done({ ok: false, reason: 'Session check process ended without a result' });
    });

    child.send({
      type: 'check',
      input: {
        playwrightCorePkgPath: options.project.playwrightCorePkgPath,
        ...(options.channel ? { channel: options.channel } : {}),
        confirmUrl: info.confirmUrl,
        compareSignedOut,
        storageState: state.storageState,
        sessionStorage: state.sessionStorage,
      },
    });
  });

  if (!outcome.ok || !outcome.finalUrl) {
    return { valid: false, info };
  }

  const valid =
    isSameAppAddress(outcome.finalUrl, info.confirmUrl) &&
    (!compareSignedOut || outcome.looksSignedOut === false);
  return {
    valid,
    info,
    finalUrl: outcome.finalUrl,
  };
}

export interface PreparedSessionFiles {
  info: SessionInfo;
  storageStatePath: string;
  sessionStoragePath?: string;
  cleanup(): void;
}

/**
 * Materializes private, user-only temporary files for a Playwright run and guarantees removal (P3.S3, R6).
 */
export async function prepareSessionFilesForRun(params: {
  store: SessionStore;
  name: string;
  workingDir: string;
  permissions?: PermissionRestrictor;
}): Promise<PreparedSessionFiles> {
  const { info, state } = params.store.readState(params.name);
  const permissions = params.permissions ?? createOsPermissionRestrictor();
  const privateDir = join(params.workingDir, '.session');
  const storageStatePath = join(privateDir, 'storage-state.json');
  let sessionStoragePath: string | undefined;
  try {
    mkdirSync(privateDir, { recursive: true });
    await permissions.restrictDirectory(privateDir);
    writeFileSync(storageStatePath, JSON.stringify(state.storageState), 'utf8');
    await permissions.restrictFile(storageStatePath);

    const hasSessionStorage = Object.values(state.sessionStorage).some(
      (entries) => Object.keys(entries).length > 0,
    );
    if (hasSessionStorage) {
      sessionStoragePath = join(privateDir, 'session-storage.json');
      writeFileSync(sessionStoragePath, JSON.stringify(state.sessionStorage), 'utf8');
      await permissions.restrictFile(sessionStoragePath);
    }
  } catch (err) {
    // The caller gets no `cleanup`, and a session is never left behind (R6)
    removeWorkingPath(params.workingDir);
    throw err;
  }

  const cleanup = () => {
    for (const f of [storageStatePath, sessionStoragePath]) {
      if (f && existsSync(f)) {
        try {
          unlinkSync(f);
        } catch {
          // Best-effort cleanup
        }
      }
    }
  };

  return {
    info,
    storageStatePath,
    ...(sessionStoragePath ? { sessionStoragePath } : {}),
    cleanup,
  };
}
