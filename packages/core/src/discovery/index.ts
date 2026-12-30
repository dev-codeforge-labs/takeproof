import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname, join, resolve } from 'node:path';
import { TakeproofError } from '@takeproof/contracts';
import { assertSupportedPlaywright, type PlaywrightCapabilities } from './capabilities.js';

export const ALLOWED_CONFIG_EXTENSIONS = ['ts', 'js', 'mts', 'mjs', 'cts', 'cjs'] as const;

export interface DiscoveredProject {
  projectRoot: string;
  configPath: string;
  configExtension: string;
  testsDir: string;
  playwrightTestPkgPath: string;
  playwrightCliPath: string;
  playwrightCorePkgPath: string;
  playwrightVersion: string;
  capabilities: PlaywrightCapabilities;
  isEsmProject: boolean;
}

export function findPlaywrightConfig(startDir: string, explicitConfig?: string): string {
  if (explicitConfig) {
    const resolved = resolve(explicitConfig);
    if (!existsSync(resolved) || !statSync(resolved).isFile()) {
      throw new TakeproofError('CONFIG_NOT_FOUND', { path: resolved });
    }
    return resolved;
  }

  let current = resolve(startDir);
  if (existsSync(current) && statSync(current).isFile()) {
    current = dirname(current);
  }

  while (true) {
    for (const ext of ALLOWED_CONFIG_EXTENSIONS) {
      const candidate = join(current, `playwright.config.${ext}`);
      if (existsSync(candidate) && statSync(candidate).isFile()) {
        return candidate;
      }
    }
    const parent = dirname(current);
    if (parent === current) {
      break;
    }
    current = parent;
  }

  throw new TakeproofError('CONFIG_NOT_FOUND', { path: resolve(startDir) });
}

function detectIsEsmConfig(configPath: string): boolean {
  const ext = extname(configPath).toLowerCase();
  if (ext === '.mjs' || ext === '.mts') return true;
  if (ext === '.cjs' || ext === '.cts') return false;
  let dir = dirname(configPath);
  while (true) {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8')) as { type?: string };
        return pkg.type === 'module';
      } catch {
        return false;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return false;
    dir = parent;
  }
}

export function discoverProject(testsDir: string, explicitConfig?: string): DiscoveredProject {
  const resolvedTestsDir = resolve(testsDir);
  if (!existsSync(resolvedTestsDir)) {
    throw new TakeproofError('CONFIG_NOT_FOUND', { path: resolvedTestsDir });
  }

  const configPath = findPlaywrightConfig(resolvedTestsDir, explicitConfig);
  const projectRoot = dirname(configPath);
  const configExtension = extname(configPath).slice(1).toLowerCase();

  const projectRequire = createRequire(configPath);
  let playwrightTestPkgPath: string;
  try {
    playwrightTestPkgPath = projectRequire.resolve('@playwright/test/package.json');
  } catch {
    throw new TakeproofError('PLAYWRIGHT_NOT_FOUND', { path: projectRoot });
  }

  const pwTestDir = dirname(playwrightTestPkgPath);
  const pwTestPkg = JSON.parse(readFileSync(playwrightTestPkgPath, 'utf8')) as {
    version?: string;
    bin?: string | Record<string, string>;
  };
  const playwrightVersion = pwTestPkg.version ?? '0.0.0';
  const capabilities = assertSupportedPlaywright(playwrightVersion, projectRoot);

  const cliRel =
    typeof pwTestPkg.bin === 'string' ? pwTestPkg.bin : (pwTestPkg.bin?.['playwright'] ?? 'cli.js');
  const playwrightCliPath = resolve(pwTestDir, cliRel);
  if (!existsSync(playwrightCliPath)) {
    throw new TakeproofError('PLAYWRIGHT_NOT_FOUND', { path: playwrightCliPath });
  }

  const pwTestRequire = createRequire(playwrightTestPkgPath);
  let playwrightCorePkgPath: string;
  try {
    playwrightCorePkgPath = pwTestRequire.resolve('playwright-core/package.json');
  } catch {
    try {
      playwrightCorePkgPath = projectRequire.resolve('playwright-core/package.json');
    } catch {
      throw new TakeproofError('PLAYWRIGHT_NOT_FOUND', { path: projectRoot });
    }
  }

  return {
    projectRoot,
    configPath,
    configExtension,
    testsDir: resolvedTestsDir,
    playwrightTestPkgPath,
    playwrightCliPath,
    playwrightCorePkgPath,
    playwrightVersion,
    capabilities,
    isEsmProject: detectIsEsmConfig(configPath),
  };
}
