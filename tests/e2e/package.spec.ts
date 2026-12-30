import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { expect, test } from '@playwright/test';
import { useFixture } from '../support/fixtures.js';
import { REPO_ROOT } from './helpers.js';

function findNpmCliJs(): string {
  const nodeDir = dirname(process.execPath);
  const candidates = [
    join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error('Could not locate npm-cli.js');
}

function findPackagedTarball(): string {
  const distDir = join(REPO_ROOT, 'dist');
  const match = readdirSync(distDir).find((f) => /^takeproof-.*\.tgz$/.test(f));
  if (!match) {
    throw new Error(`No takeproof-*.tgz found in ${distDir}. Run "npm run package" first.`);
  }
  return join(distDir, match);
}

async function execNode(
  args: readonly string[],
  options: { cwd: string; env?: Record<string, string | undefined> },
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolveRun) => {
    const out: string[] = [];
    const err: string[] = [];
    const child = spawn(process.execPath, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.on('data', (c: Buffer) => out.push(c.toString('utf8')));
    child.stderr.on('data', (c: Buffer) => err.push(c.toString('utf8')));
    child.on('close', (code) =>
      resolveRun({ code: code ?? 1, stdout: out.join(''), stderr: err.join('') }),
    );
  });
}

async function installTarballIntoEmptyFolder(omitOptional: boolean): Promise<{
  baseDir: string;
  installDir: string;
  binEntry: string;
}> {
  const baseDir = mkdtempSync(join(tmpdir(), 'tp-pkg-e2e-'));
  const installDir = join(baseDir, 'installed');
  const cacheDir = join(baseDir, 'npm-cache');
  mkdirSync(installDir, { recursive: true });
  mkdirSync(cacheDir, { recursive: true });

  const npmCli = findNpmCliJs();
  const tgz = findPackagedTarball();
  const installArgs = [
    npmCli,
    'install',
    '--prefix',
    installDir,
    '--no-audit',
    '--no-fund',
    '--offline',
    '--cache',
    cacheDir,
    ...(omitOptional ? ['--omit=optional'] : ['--omit=optional']),
    tgz,
  ];
  const res = await execNode(installArgs, {
    cwd: installDir,
    env: { ...process.env, npm_config_cache: cacheDir },
  });
  expect(res.code, `npm install failed:\n${res.stderr}\n${res.stdout}`).toBe(0);

  const binEntry = join(installDir, 'node_modules', 'takeproof', 'bin', 'takeproof.mjs');
  expect(existsSync(binEntry)).toBe(true);
  return { baseDir, installDir, binEntry };
}

test('installs in an empty folder and runs generate and web', async ({ page }) => {
  const installed = await installTarballIntoEmptyFolder(true);
  const fix = await useFixture('basic-esm');

  let webChild: ReturnType<typeof spawn> | null = null;
  try {
    // 1. Run `generate` from the installed package outside the repository
    const outputDir = join(installed.baseDir, 'evidence');
    const genRes = await execNode(
      [installed.binEntry, 'generate', '--tests', fix.testsDir, '--output', outputDir],
      {
        cwd: installed.installDir,
        env: {
          ...process.env,
          TAKEPROOF_HOME: fix.takeproofHome,
          DEMO_APP_URL: fix.demoApp.url,
        },
      },
    );
    expect(genRes.code, genRes.stderr).toBe(0);
    expect(existsSync(join(outputDir, 'TMA-101', 'summary.html'))).toBe(true);
    expect(existsSync(join(outputDir, 'TMA-101', 'creates-an-invoice', 'evidence.json'))).toBe(
      true,
    );
    fix.expectUntouched();

    // 2. Start `web --port 0 --no-open` from the installed package and verify the UI loads
    const tokenizedUrl = await new Promise<string>((resolveUrl, rejectUrl) => {
      const stdoutChunks: string[] = [];
      const stderrChunks: string[] = [];
      const timer = setTimeout(() => {
        rejectUrl(
          new Error(
            `Timed out waiting for takeproof web URL.\nstdout: ${stdoutChunks.join('')}\nstderr: ${stderrChunks.join('')}`,
          ),
        );
      }, 15_000);

      webChild = spawn(process.execPath, [installed.binEntry, 'web', '--port', '0', '--no-open'], {
        cwd: installed.installDir,
        env: {
          ...process.env,
          TAKEPROOF_HOME: fix.takeproofHome,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });

      webChild.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        stdoutChunks.push(text);
        const match = /http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]+/i.exec(stdoutChunks.join(''));
        if (match) {
          clearTimeout(timer);
          resolveUrl(match[0]);
        }
      });
      webChild.stderr?.on('data', (chunk: Buffer) => {
        stderrChunks.push(chunk.toString('utf8'));
      });
      webChild.on('exit', (code) => {
        clearTimeout(timer);
        rejectUrl(
          new Error(
            `takeproof web exited early with code ${code}.\nstderr: ${stderrChunks.join('')}`,
          ),
        );
      });
    });

    await page.goto(tokenizedUrl);
    await expect(page.getByRole('navigation')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId('tests-dir-input')).toBeVisible();
  } finally {
    if (webChild && !webChild.killed) {
      webChild.kill();
    }
    await fix.cleanup();
    rmSync(installed.baseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('installs without ffmpeg-static and delivers WebM with a warning', async () => {
  const installed = await installTarballIntoEmptyFolder(true);
  const fix = await useFixture('basic-esm');

  try {
    expect(existsSync(join(installed.installDir, 'node_modules', 'ffmpeg-static'))).toBe(false);

    const outputDir = join(installed.baseDir, 'evidence-webm');
    const cleanEnv: Record<string, string | undefined> = {
      ...process.env,
      TAKEPROOF_HOME: fix.takeproofHome,
      DEMO_APP_URL: fix.demoApp.url,
      PATH: dirname(process.execPath),
      Path: dirname(process.execPath),
    };

    const genRes = await execNode(
      [installed.binEntry, 'generate', '--tests', fix.testsDir, '--output', outputDir],
      {
        cwd: installed.installDir,
        env: cleanEnv,
      },
    );
    expect(genRes.code, genRes.stderr).toBe(0);

    const testDir = join(outputDir, 'TMA-101', 'creates-an-invoice');
    expect(existsSync(join(testDir, 'video.webm'))).toBe(true);
    expect(existsSync(join(testDir, 'video.mp4'))).toBe(false);

    const evidence = JSON.parse(readFileSync(join(testDir, 'evidence.json'), 'utf8')) as {
      warnings: string[];
    };
    expect(evidence.warnings).toContain('webm-fallback');
    fix.expectUntouched();
  } finally {
    await fix.cleanup();
    rmSync(installed.baseDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});
