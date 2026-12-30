import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startDemoApp, type ButtonState, type DemoAppHandle } from './demo-app.js';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const FIXTURES_ROOT = join(REPO_ROOT, 'tests', 'fixtures');

export type FixtureName =
  | 'basic-esm'
  | 'basic-cjs'
  | 'multi-project'
  | 'mobile'
  | 'login-setup'
  | 'workspace'
  | 'page-object'
  | 'outcomes';

export type TreeSnapshot = Map<string, string>;

export function snapshotTree(rootDir: string): TreeSnapshot {
  const result: TreeSnapshot = new Map();

  function walk(dir: string): void {
    const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (entry.name === 'node_modules') {
        continue;
      }
      const full = join(dir, entry.name);
      const rel = relative(rootDir, full).replace(/\\/g, '/');
      const stat = lstatSync(full);
      if (stat.isSymbolicLink()) {
        result.set(rel, 'SYMLINK');
      } else if (stat.isDirectory()) {
        walk(full);
      } else if (stat.isFile()) {
        const hash = createHash('sha256').update(readFileSync(full)).digest('hex');
        result.set(rel, hash);
      }
    }
  }

  walk(rootDir);
  return result;
}

export interface UntouchedDiff {
  added: string[];
  removed: string[];
  changed: string[];
}

export function diffTree(before: TreeSnapshot, after: TreeSnapshot): UntouchedDiff {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  for (const [path, hash] of after.entries()) {
    const prev = before.get(path);
    if (prev === undefined) {
      added.push(path);
    } else if (prev !== hash) {
      changed.push(path);
    }
  }

  for (const path of before.keys()) {
    if (!after.has(path)) {
      removed.push(path);
    }
  }

  return { added, removed, changed };
}

export function expectUntouched(folder: string, before: TreeSnapshot): void {
  const after = snapshotTree(folder);
  const diff = diffTree(before, after);
  if (diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0) {
    throw new Error(
      `Fixture folder was modified!\nAdded: ${JSON.stringify(diff.added)}\nRemoved: ${JSON.stringify(diff.removed)}\nChanged: ${JSON.stringify(diff.changed)}`,
    );
  }
}

function linkOrCopyDir(src: string, dest: string): void {
  if (!existsSync(src)) return;
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    symlinkSync(src, dest, linkType);
  } catch {
    // Some restricted Windows environments disallow directory junctions/symlinks; copy instead.
    cpSync(src, dest, { recursive: true });
  }
}

export type PlaywrightAlias = 'playwright-test-150' | 'playwright-test-156';

function linkPlaywrightInto(targetDir: string, alias?: PlaywrightAlias): void {
  const nm = join(targetDir, 'node_modules');
  mkdirSync(join(nm, '@playwright'), { recursive: true });

  if (alias) {
    const aliasDir = join(REPO_ROOT, 'node_modules', alias);
    linkOrCopyDir(aliasDir, join(nm, '@playwright', 'test'));
    linkOrCopyDir(join(aliasDir, 'node_modules', 'playwright-core'), join(nm, 'playwright-core'));
    linkOrCopyDir(join(aliasDir, 'node_modules', 'playwright'), join(nm, 'playwright'));
    return;
  }

  linkOrCopyDir(
    join(REPO_ROOT, 'node_modules', '@playwright', 'test'),
    join(nm, '@playwright', 'test'),
  );
  linkOrCopyDir(join(REPO_ROOT, 'node_modules', 'playwright-core'), join(nm, 'playwright-core'));
  linkOrCopyDir(join(REPO_ROOT, 'node_modules', 'playwright'), join(nm, 'playwright'));
}

export interface FixtureContext {
  readonly rootDir: string;
  readonly projectDir: string;
  readonly testsDir: string;
  readonly takeproofHome: string;
  readonly demoApp: DemoAppHandle;
  readonly beforeSnapshot: TreeSnapshot;
  expectUntouched(): void;
  cleanup(): Promise<void>;
}

export async function useFixture(
  name: FixtureName,
  options?: {
    initialButtonState?: ButtonState;
    token?: string;
    tempPrefix?: string;
    playwrightAlias?: PlaywrightAlias;
  },
): Promise<FixtureContext> {
  const srcDir = join(FIXTURES_ROOT, name);
  if (!existsSync(srcDir)) {
    throw new Error(`Unknown fixture: ${name} (${srcDir})`);
  }

  const baseTemp = mkdtempSync(join(tmpdir(), options?.tempPrefix ?? `tp-fix-${name}-`));
  const projectDir = join(baseTemp, 'project');
  const takeproofHome = join(baseTemp, 'takeproof-home');
  mkdirSync(takeproofHome, { recursive: true });
  cpSync(srcDir, projectDir, { recursive: true });

  // Link repository Playwright into the fixture project root (works for hoisted workspace too)
  linkPlaywrightInto(projectDir, options?.playwrightAlias);

  const demoApp = await startDemoApp({
    initialButtonState: options?.initialButtonState,
    token: options?.token,
  });

  const testsDir =
    name === 'workspace' ? join(projectDir, 'packages', 'e2e', 'tests') : join(projectDir, 'tests');
  const beforeSnapshot = snapshotTree(projectDir);

  return {
    rootDir: baseTemp,
    projectDir,
    testsDir,
    takeproofHome,
    demoApp,
    beforeSnapshot,
    expectUntouched() {
      expectUntouched(projectDir, beforeSnapshot);
    },
    async cleanup() {
      await demoApp.close();
      try {
        rmSync(baseTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Ignore transient Windows handle lock on temp dir cleanup
      }
    },
  };
}
