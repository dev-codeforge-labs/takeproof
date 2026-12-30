import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const CLI_MAIN = join(REPO_ROOT, 'packages', 'cli', 'dist', 'main.js');
export const UI_DIST_DIR = join(REPO_ROOT, 'packages', 'ui', 'dist', 'takeproof-ui', 'browser');

export interface CliRunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export async function runBuiltCli(
  args: readonly string[],
  options?: {
    cwd?: string;
    env?: Record<string, string | undefined>;
    takeproofHome?: string;
  },
): Promise<CliRunResult> {
  return new Promise((resolveRun) => {
    const out: string[] = [];
    const err: string[] = [];
    const child = spawn(process.execPath, [CLI_MAIN, ...args], {
      cwd: options?.cwd ?? REPO_ROOT,
      env: {
        ...process.env,
        ...(options?.takeproofHome ? { TAKEPROOF_HOME: options.takeproofHome } : {}),
        ...(options?.env ?? {}),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', (c: Buffer) => out.push(c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => err.push(c.toString('utf8')));
    child.on('close', (code) =>
      resolveRun({
        code: code ?? 1,
        stdout: out.join(''),
        stderr: err.join(''),
      }),
    );
  });
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

export async function serveStaticDir(
  dir: string,
): Promise<{ url: string; close(): Promise<void> }> {
  const server = createServer((req, res) => {
    const pathname = new URL(req.url ?? '/', 'http://127.0.0.1').pathname;
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const candidate = resolve(dir, rel);
    const target =
      candidate.startsWith(resolve(dir)) && existsSync(candidate) && statSync(candidate).isFile()
        ? candidate
        : join(dir, 'index.html');
    const ext = extname(target);
    res.writeHead(200, { 'content-type': MIME_TYPES[ext] ?? 'application/octet-stream' });
    res.end(readFileSync(target));
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}`,
    async close() {
      await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
    },
  };
}
