import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SessionStore, resolveDataLocations } from '@takeproof/core';

describe('session permissions integration', () => {
  it('only the current user has access', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sess-acl-'));
    try {
      const store = new SessionStore({
        locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
      });

      const saved = await store.save({
        name: 'acl-check',
        projectPath: join(tmpdir(), 'unrelated-project'),
        origin: 'http://127.0.0.1:3000',
        loginUrl: 'http://127.0.0.1:3000/login',
        confirmUrl: 'http://127.0.0.1:3000/dashboard',
        lifetimeHours: 12,
        storageState: { cookies: [{ name: 'a', value: 'b' }], origins: [] },
        sessionStorage: {},
      });

      const statePath = join(store.sessionsDir, `${saved.id}.state.json`);

      if (process.platform === 'win32') {
        const output = await new Promise<string>((resolveOut) => {
          const chunks: string[] = [];
          const child = spawn('icacls', [statePath], { stdio: ['ignore', 'pipe', 'pipe'] });
          child.stdout.on('data', (c: Buffer) => chunks.push(c.toString('utf8')));
          child.on('close', () => resolveOut(chunks.join('')));
        });
        const user = (process.env['USERNAME'] ?? userInfo().username).toLowerCase();
        const lower = output.toLowerCase();
        expect(lower).toContain(user);
        expect(lower).not.toContain('everyone');
        expect(lower).not.toContain('builtin\\users');
      } else {
        const dirMode = statSync(store.sessionsDir).mode & 0o777;
        const fileMode = statSync(statePath).mode & 0o777;
        expect(dirMode).toBe(0o700);
        expect(fileMode).toBe(0o600);
      }
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
