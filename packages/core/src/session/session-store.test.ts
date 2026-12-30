import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import { resolveDataLocations } from '../paths.js';
import type { PermissionRestrictor } from './permissions.js';
import { SessionStore } from './store.js';

const noopPermissions: PermissionRestrictor = {
  async restrictDirectory() {},
  async restrictFile() {},
};

describe('session store', () => {
  it('listing never opens the content', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sess-list-'));
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
      const clock = { now: () => 1_700_000_000_000, isoNow: () => '2026-12-27T10:00:00.000Z' };
      const store = new SessionStore({ locations, clock, permissions: noopPermissions });

      const saved = await store.save({
        name: 'admin',
        projectPath: join(tmpdir(), 'some-project'),
        origin: 'http://127.0.0.1:3000',
        loginUrl: 'http://127.0.0.1:3000/login',
        confirmUrl: 'http://127.0.0.1:3000/dashboard',
        lifetimeHours: 12,
        storageState: { cookies: [{ name: 'sid', value: 'TOP_SECRET_COOKIE' }], origins: [] },
        sessionStorage: { 'http://127.0.0.1:3000': { tok: 'TOP_SECRET_SS' } },
      });

      // Corrupt the state file to prove list() never opens or parses it
      const stateFile = join(store.sessionsDir, `${saved.id}.state.json`);
      writeFileSync(stateFile, '{{{NOT_VALID_JSON', 'utf8');

      const listed = store.list();
      expect(listed.length).toBe(1);
      expect(listed[0]?.name).toBe('admin');
      expect(JSON.stringify(listed)).not.toContain('TOP_SECRET');
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('expired sessions are deleted and cannot be read', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sess-exp-'));
    try {
      let currentTime = 1_700_000_000_000;
      const clock = {
        now: () => currentTime,
        isoNow: () => new Date(currentTime).toISOString(),
      };
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
        clock,
        permissions: noopPermissions,
      });

      const saved = await store.save({
        name: 'short',
        projectPath: join(tmpdir(), 'proj-a'),
        origin: 'http://127.0.0.1:3000',
        loginUrl: 'http://127.0.0.1:3000/login',
        confirmUrl: 'http://127.0.0.1:3000/dashboard',
        lifetimeHours: 1,
        storageState: { cookies: [], origins: [] },
        sessionStorage: {},
      });

      // Advance 2 hours past expiry
      currentTime += 2 * 60 * 60 * 1000;

      expect(store.list()).toEqual([]);
      expect(existsSync(join(store.sessionsDir, `${saved.id}.meta.json`))).toBe(false);
      expect(existsSync(join(store.sessionsDir, `${saved.id}.state.json`))).toBe(false);
      expect(() => store.readState('short')).toThrowError(TakeproofError);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('a name with path characters stays inside the folder', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sess-trav-'));
    try {
      const clock = { now: () => 1_700_000_000_000, isoNow: () => '2026-12-27T10:00:00.000Z' };
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
        clock,
        permissions: noopPermissions,
      });

      const saved = await store.save({
        name: '../../../etc/passwd\\..\\evil',
        projectPath: join(tmpdir(), 'proj-b'),
        origin: 'http://127.0.0.1:3000',
        loginUrl: 'http://127.0.0.1:3000/login',
        confirmUrl: 'http://127.0.0.1:3000/dashboard',
        lifetimeHours: 12,
        storageState: { cookies: [], origins: [] },
        sessionStorage: {},
      });

      expect(saved.id).toMatch(/^[0-9a-f]{32}$/);
      const files = readdirSync(store.sessionsDir);
      expect(files).toContain(`${saved.id}.meta.json`);
      expect(files).toContain(`${saved.id}.state.json`);
      for (const f of files) {
        expect(resolve(store.sessionsDir, f).startsWith(resolve(store.sessionsDir))).toBe(true);
      }

      // Also refuse storing sessions inside the target project
      const insideProjectStore = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: join(home, 'target-proj', '.tp') }),
        clock,
        permissions: noopPermissions,
      });
      await expect(
        insideProjectStore.save({
          name: 'bad',
          projectPath: join(home, 'target-proj'),
          origin: 'http://127.0.0.1:3000',
          loginUrl: 'http://127.0.0.1:3000/login',
          confirmUrl: 'http://127.0.0.1:3000/dashboard',
          lifetimeHours: 12,
          storageState: { cookies: [], origins: [] },
          sessionStorage: {},
        }),
      ).rejects.toMatchObject({ code: 'SESSION_LOCATION_FORBIDDEN' });
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('if permissions fail nothing remains on disk', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sess-permfail-'));
    try {
      const clock = { now: () => 1_700_000_000_000, isoNow: () => '2026-12-27T10:00:00.000Z' };
      const failingPermissions: PermissionRestrictor = {
        async restrictDirectory() {},
        async restrictFile(filePath: string) {
          throw new TakeproofError('SESSION_PERMISSIONS_FAILED', {
            path: filePath,
            reason: 'simulated ACL failure',
          });
        },
      };
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
        clock,
        permissions: failingPermissions,
      });

      await expect(
        store.save({
          name: 'secure',
          projectPath: join(tmpdir(), 'proj-c'),
          origin: 'http://127.0.0.1:3000',
          loginUrl: 'http://127.0.0.1:3000/login',
          confirmUrl: 'http://127.0.0.1:3000/dashboard',
          lifetimeHours: 12,
          storageState: { cookies: [{ name: 'k', value: 'v' }], origins: [] },
          sessionStorage: {},
        }),
      ).rejects.toMatchObject({ code: 'SESSION_PERMISSIONS_FAILED' });

      expect(existsSync(store.sessionsDir)).toBe(false);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
