import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join, parse, relative, resolve } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  TakeproofError,
  validateSessionInfo,
  type SessionInfo,
} from '@takeproof/contracts';
import { resolveDataLocations, type DataLocations } from '../paths.js';
import { createSystemClock, type Clock } from '../runtime.js';
import { createOsPermissionRestrictor, type PermissionRestrictor } from './permissions.js';

/**
 * Sensitive browser state kept strictly internal to the session module (P3.S1, R6).
 */
export interface StoredSessionState {
  schemaVersion: number;
  storageState: Record<string, unknown>;
  sessionStorage: Record<string, Record<string, string>>;
}

export interface SessionStoreDeps {
  locations?: DataLocations;
  clock?: Clock;
  permissions?: PermissionRestrictor;
}

export interface SaveSessionInput {
  name: string;
  projectPath: string;
  origin: string;
  loginUrl: string;
  confirmUrl: string;
  lifetimeHours: number;
  storageState: Record<string, unknown>;
  sessionStorage: Record<string, Record<string, string>>;
}

function normalizeForCompare(p: string): string {
  const res = resolve(p);
  return process.platform === 'win32' ? res.toLowerCase() : res;
}

export function assertSessionDirOutsideProject(sessionsDir: string, projectPath?: string): void {
  if (!projectPath) return;
  const normSessions = normalizeForCompare(sessionsDir);
  const normProject = normalizeForCompare(projectPath);
  if (normSessions === normProject) {
    throw new TakeproofError('SESSION_LOCATION_FORBIDDEN', { path: sessionsDir });
  }
  const rel = relative(normProject, normSessions);
  if (rel && !rel.startsWith('..') && !parse(rel).root) {
    throw new TakeproofError('SESSION_LOCATION_FORBIDDEN', { path: sessionsDir });
  }
}

export function hashSessionKey(name: string): string {
  return createHash('sha256').update(name.trim()).digest('hex').slice(0, 32);
}

export class SessionStore {
  readonly sessionsDir: string;
  private readonly clock: Clock;
  private readonly permissions: PermissionRestrictor;

  constructor(deps: SessionStoreDeps = {}) {
    const locations = deps.locations ?? resolveDataLocations();
    this.sessionsDir = resolve(locations.dataDir, 'sessions');
    this.clock = deps.clock ?? createSystemClock();
    this.permissions = deps.permissions ?? createOsPermissionRestrictor();
  }

  private metaPath(id: string): string {
    return join(this.sessionsDir, `${id}.meta.json`);
  }

  private statePath(id: string): string {
    return join(this.sessionsDir, `${id}.state.json`);
  }

  private isExpired(info: SessionInfo): boolean {
    const exp = Date.parse(info.expiresAt);
    return !Number.isFinite(exp) || exp <= this.clock.now();
  }

  private deleteById(id: string): void {
    for (const file of [this.metaPath(id), this.statePath(id)]) {
      if (existsSync(file)) {
        try {
          unlinkSync(file);
        } catch {
          // Best-effort cleanup
        }
      }
    }
  }

  /**
   * Removes any expired session metadata and state files from disk (NFR-6).
   */
  purgeExpired(): number {
    if (!existsSync(this.sessionsDir)) return 0;
    let removed = 0;
    for (const entry of readdirSync(this.sessionsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.meta.json')) continue;
      const id = entry.name.slice(0, -'.meta.json'.length);
      const full = join(this.sessionsDir, entry.name);
      try {
        const parsed = JSON.parse(readFileSync(full, 'utf8')) as unknown;
        const validation = validateSessionInfo(parsed);
        if (!validation.ok || !validation.value || this.isExpired(validation.value)) {
          this.deleteById(id);
          removed += 1;
        }
      } catch {
        this.deleteById(id);
        removed += 1;
      }
    }
    return removed;
  }

  async save(input: SaveSessionInput): Promise<SessionInfo> {
    assertSessionDirOutsideProject(this.sessionsDir, input.projectPath);
    this.purgeExpired();

    const id = hashSessionKey(input.name);
    const createdAt = new Date(this.clock.now()).toISOString();
    const expiresAt = new Date(
      this.clock.now() + input.lifetimeHours * 60 * 60 * 1000,
    ).toISOString();

    const hasSessionStorage = Object.values(input.sessionStorage).some(
      (originEntries) => Object.keys(originEntries).length > 0,
    );

    const info: SessionInfo = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id,
      name: input.name,
      projectPath: resolve(input.projectPath),
      origin: input.origin,
      loginUrl: input.loginUrl,
      confirmUrl: input.confirmUrl,
      createdAt,
      expiresAt,
      hasSessionStorage,
    };

    const stateDoc: StoredSessionState = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      storageState: input.storageState,
      sessionStorage: input.sessionStorage,
    };

    const metaFinal = this.metaPath(id);
    const stateFinal = this.statePath(id);
    const metaTmp = `${metaFinal}.tmp`;
    const stateTmp = `${stateFinal}.tmp`;

    const dirExistedBefore = existsSync(this.sessionsDir);
    try {
      mkdirSync(this.sessionsDir, { recursive: true });
      await this.permissions.restrictDirectory(this.sessionsDir);

      writeFileSync(stateTmp, `${JSON.stringify(stateDoc)}\n`, 'utf8');
      await this.permissions.restrictFile(stateTmp);

      writeFileSync(metaTmp, `${JSON.stringify(info, null, 2)}\n`, 'utf8');
      await this.permissions.restrictFile(metaTmp);

      renameSync(stateTmp, stateFinal);
      renameSync(metaTmp, metaFinal);
      return info;
    } catch (err) {
      // If permissions or writing fail, leave NOTHING on disk (P3.S1)
      for (const f of [metaTmp, stateTmp, metaFinal, stateFinal]) {
        if (existsSync(f)) {
          try {
            unlinkSync(f);
          } catch {
            // Ignore cleanup failure
          }
        }
      }
      if (!dirExistedBefore && existsSync(this.sessionsDir)) {
        try {
          if (readdirSync(this.sessionsDir).length === 0) {
            rmSync(this.sessionsDir, { recursive: true, force: true });
          }
        } catch {
          // Ignore
        }
      }
      throw err;
    }
  }

  /**
   * Lists saved non-expired sessions by reading metadata ONLY; never opens `.state.json` (P3.S1, FR-15).
   */
  list(): SessionInfo[] {
    this.purgeExpired();
    if (!existsSync(this.sessionsDir)) return [];
    const results: SessionInfo[] = [];
    const entries = readdirSync(this.sessionsDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.meta.json')) continue;
      const full = join(this.sessionsDir, entry.name);
      try {
        const parsed = JSON.parse(readFileSync(full, 'utf8')) as unknown;
        const validation = validateSessionInfo(parsed);
        if (validation.ok && validation.value && !this.isExpired(validation.value)) {
          results.push(validation.value);
        }
      } catch {
        // Skip invalid entry
      }
    }
    return results.sort((a, b) => a.name.localeCompare(b.name));
  }

  getInfo(name: string): SessionInfo {
    this.purgeExpired();
    const id = hashSessionKey(name);
    const full = this.metaPath(id);
    if (!existsSync(full)) {
      throw new TakeproofError('SESSION_NOT_FOUND', { name });
    }
    const parsed = JSON.parse(readFileSync(full, 'utf8')) as unknown;
    const validation = validateSessionInfo(parsed, full);
    if (!validation.ok || !validation.value) {
      throw new TakeproofError('INVALID_SCHEMA', {
        file: full,
        reason: 'invalid session metadata',
      });
    }
    if (this.isExpired(validation.value)) {
      this.deleteById(id);
      throw new TakeproofError('SESSION_EXPIRED', {
        name,
        expiresAt: validation.value.expiresAt,
      });
    }
    return validation.value;
  }

  readState(name: string): { info: SessionInfo; state: StoredSessionState } {
    const info = this.getInfo(name);
    const fullState = this.statePath(info.id);
    if (!existsSync(fullState)) {
      throw new TakeproofError('SESSION_NOT_FOUND', { name });
    }
    const state = JSON.parse(readFileSync(fullState, 'utf8')) as StoredSessionState;
    return { info, state };
  }

  delete(name: string): boolean {
    this.purgeExpired();
    const id = hashSessionKey(name);
    const existed = existsSync(this.metaPath(id)) || existsSync(this.statePath(id));
    if (!existed) {
      throw new TakeproofError('SESSION_NOT_FOUND', { name });
    }
    this.deleteById(id);
    return true;
  }
}
