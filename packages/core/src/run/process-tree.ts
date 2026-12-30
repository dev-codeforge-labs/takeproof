import { spawn, type ChildProcess } from 'node:child_process';

/**
 * Terminates a spawned child process and all of its descendants, without touching any
 * unrelated process (FR-11, NFR-3).
 */
export async function killProcessTree(child: ChildProcess): Promise<void> {
  const pid = child.pid;
  if (!pid) return;

  if (process.platform === 'win32') {
    await new Promise<void>((resolveKill) => {
      const killer = spawn('taskkill', ['/PID', String(pid), '/T', '/F'], {
        stdio: 'ignore',
      });
      killer.on('error', () => {
        try {
          child.kill('SIGKILL');
        } catch {
          // Process already gone
        }
        resolveKill();
      });
      killer.on('close', () => resolveKill());
    });
    return;
  }

  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      return;
    }
  }

  await new Promise<void>((resolveWait) => {
    const timer = setTimeout(() => {
      try {
        process.kill(-pid, 'SIGKILL');
      } catch {
        try {
          child.kill('SIGKILL');
        } catch {
          // Already dead
        }
      }
      resolveWait();
    }, 1500);

    child.once('close', () => {
      clearTimeout(timer);
      resolveWait();
    });
  });
}
