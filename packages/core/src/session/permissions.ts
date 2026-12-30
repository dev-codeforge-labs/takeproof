import { spawn } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { userInfo } from 'node:os';
import { TakeproofError } from '@takeproof/contracts';

export interface PermissionRestrictor {
  restrictDirectory(dirPath: string): Promise<void>;
  restrictFile(filePath: string): Promise<void>;
}

async function runIcacls(args: readonly string[]): Promise<{ code: number; stderr: string }> {
  return new Promise((resolveRun) => {
    const errChunks: string[] = [];
    const child = spawn('icacls', [...args], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    child.stderr.on('data', (c: Buffer) => errChunks.push(c.toString('utf8')));
    child.on('error', (err) => resolveRun({ code: 1, stderr: err.message }));
    child.on('close', (code) => resolveRun({ code: code ?? 1, stderr: errChunks.join('') }));
  });
}

function getCurrentWindowsPrincipal(): string {
  const domain = process.env['USERDOMAIN'];
  const user = process.env['USERNAME'] ?? userInfo().username;
  return domain ? `${domain}\\${user}` : user;
}

export function createOsPermissionRestrictor(
  platform: NodeJS.Platform = process.platform,
): PermissionRestrictor {
  return {
    async restrictDirectory(dirPath: string): Promise<void> {
      if (platform === 'win32') {
        const principal = getCurrentWindowsPrincipal();
        const res = await runIcacls([
          dirPath,
          '/inheritance:r',
          '/grant:r',
          `${principal}:(OI)(CI)(F)`,
        ]);
        if (res.code !== 0) {
          throw new TakeproofError('SESSION_PERMISSIONS_FAILED', {
            path: dirPath,
            reason: res.stderr.trim() || `icacls exited with code ${res.code}`,
          });
        }
        return;
      }
      try {
        chmodSync(dirPath, 0o700);
      } catch (err) {
        throw new TakeproofError('SESSION_PERMISSIONS_FAILED', {
          path: dirPath,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    },

    async restrictFile(filePath: string): Promise<void> {
      if (platform === 'win32') {
        const principal = getCurrentWindowsPrincipal();
        const res = await runIcacls([filePath, '/inheritance:r', '/grant:r', `${principal}:(F)`]);
        if (res.code !== 0) {
          throw new TakeproofError('SESSION_PERMISSIONS_FAILED', {
            path: filePath,
            reason: res.stderr.trim() || `icacls exited with code ${res.code}`,
          });
        }
        return;
      }
      try {
        chmodSync(filePath, 0o600);
      } catch (err) {
        throw new TakeproofError('SESSION_PERMISSIONS_FAILED', {
          path: filePath,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    },
  };
}
