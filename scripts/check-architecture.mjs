import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Allowed internal package dependencies per SPEC 5.1.
 */
export const ALLOWED_PACKAGE_DEPS = {
  contracts: [],
  i18n: ['contracts'],
  bridge: [],
  core: ['contracts', 'i18n', 'bridge'],
  server: ['core', 'contracts', 'i18n'],
  cli: ['contracts', 'i18n', 'bridge', 'core', 'server'],
  ui: ['contracts', 'i18n'],
};

const FORBIDDEN_AI_AND_TELEMETRY = [
  /^openai$/,
  /^@openai\//,
  /^@anthropic-ai\//,
  /^@google\/genai$/,
  /^@google\/generative-ai$/,
  /^langchain/,
  /^@langchain\//,
  /^ai$/,
  /^ollama$/,
  /^@sentry\//,
  /^posthog/,
  /^mixpanel/,
  /^amplitude/,
  /^@amplitude\//,
  /^@opentelemetry\//,
  /^applicationinsights$/,
  /^@segment\//,
  /^analytics-node$/,
  /^telemetry/,
];

/**
 * Only these files may instantiate default system clocks or randomness (composition roots / runtime defaults).
 */
export const CLOCK_RANDOM_ALLOWLIST = new Set([
  'packages/cli/src/main.ts',
  'packages/core/src/runtime.ts',
  'packages/bridge/src/reporter.ts',
  'packages/bridge/src/login.ts',
  'packages/bridge/src/probe/index.ts',
  'packages/bridge/src/probe/trial.ts',
  'packages/server/src/auth.ts',
  'packages/server/src/index.ts',
  'packages/ui/src/app/core/events.service.ts',
]);

function walkFiles(dir, filterFn) {
  if (!existsSync(dir)) return [];
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.angular') {
      continue;
    }
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, filterFn));
    } else if (filterFn(full)) {
      results.push(full);
    }
  }
  return results;
}

function toPosix(p) {
  return p.replace(/\\/g, '/');
}

export function checkPackageDependencies(rootDir) {
  const errors = [];
  const packagesDir = join(rootDir, 'packages');
  if (!existsSync(packagesDir)) {
    return ['packages/ directory does not exist'];
  }

  for (const [pkgName, allowed] of Object.entries(ALLOWED_PACKAGE_DEPS)) {
    const pkgDir = join(packagesDir, pkgName);
    const pkgJsonPath = join(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) {
      errors.push(`Missing package.json for packages/${pkgName}`);
      continue;
    }
    const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
    const allDeps = {
      ...(pkgJson.dependencies ?? {}),
      ...(pkgJson.optionalDependencies ?? {}),
      ...(pkgJson.peerDependencies ?? {}),
    };

    if (pkgName === 'bridge' && Object.keys(pkgJson.dependencies ?? {}).length > 0) {
      errors.push(
        `packages/bridge must have no runtime dependencies (found: ${Object.keys(pkgJson.dependencies).join(', ')})`,
      );
    }

    for (const dep of Object.keys(allDeps)) {
      if (dep.startsWith('@takeproof/')) {
        const target = dep.slice('@takeproof/'.length);
        if (!allowed.includes(target)) {
          errors.push(`packages/${pkgName} must not depend on ${dep} (SPEC 5.1)`);
        }
      }
      if (dep === '@playwright/test' || dep === 'playwright' || dep === 'playwright-core') {
        errors.push(`packages/${pkgName} must not depend on ${dep} at runtime (FR-1)`);
      }
    }

    const srcFiles = walkFiles(
      join(pkgDir, 'src'),
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.spec.ts'),
    );
    const importRegex = /(?:from|import)\s+['"](@takeproof\/([a-z0-9-]+)(?:\/[^'"]*)?)['"]/g;
    for (const file of srcFiles) {
      const content = readFileSync(file, 'utf8');
      for (const match of content.matchAll(importRegex)) {
        const target = match[2];
        if (target && target !== pkgName && !allowed.includes(target)) {
          errors.push(
            `${toPosix(relative(rootDir, file))} imports forbidden package @takeproof/${target}`,
          );
        }
      }
      if (
        /(?:from|import|require\()\s*['"](@playwright\/test|playwright|playwright-core)['"]/.test(
          content,
        )
      ) {
        errors.push(
          `${toPosix(relative(rootDir, file))} directly imports Playwright (forbidden by FR-1)`,
        );
      }
    }
  }
  return errors;
}

export function checkLockFile(rootDir) {
  const errors = [];
  const lockPath = join(rootDir, 'package-lock.json');
  if (!existsSync(lockPath)) {
    return ['Missing package-lock.json'];
  }
  const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
  const packages = lock.packages ?? {};
  for (const key of Object.keys(packages)) {
    if (!key.startsWith('node_modules/')) continue;
    const segments = key.split('node_modules/');
    const pkgName = segments[segments.length - 1];
    if (!pkgName) continue;
    for (const pattern of FORBIDDEN_AI_AND_TELEMETRY) {
      if (pattern.test(pkgName)) {
        errors.push(`Forbidden AI or telemetry package in lockfile: ${pkgName} (NFR-12)`);
      }
    }
  }
  return errors;
}

export function checkNoShellProcesses(rootDir) {
  const errors = [];
  const files = [
    ...walkFiles(
      join(rootDir, 'packages'),
      (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.spec.ts'),
    ),
    ...walkFiles(
      join(rootDir, 'scripts'),
      (f) => (f.endsWith('.mjs') || f.endsWith('.ts')) && !f.endsWith('.test.ts'),
    ),
  ];

  const shellPatterns = [
    { re: /\bexecSync\s*\(/, label: 'execSync()' },
    { re: /\bexec\s*\(/, label: 'exec()' },
    { re: /\bshell\s*:\s*true\b/, label: 'shell: true' },
  ];

  for (const file of files) {
    const rel = toPosix(relative(rootDir, file));
    if (rel === 'scripts/check-architecture.mjs') continue;
    const content = readFileSync(file, 'utf8');
    // Ignore RegExp.prototype.exec calls like regex.exec(...)
    const cleaned = content.replace(/\.\s*exec\s*\(/g, '.regexExec(');
    for (const { re, label } of shellPatterns) {
      if (re.test(cleaned)) {
        errors.push(`${rel} uses forbidden shell execution construct: ${label} (NFR-3)`);
      }
    }
  }
  return errors;
}

export function checkClockAndRandomness(rootDir) {
  const errors = [];
  const files = walkFiles(
    join(rootDir, 'packages'),
    (f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.endsWith('.spec.ts'),
  );
  const directPatterns = [
    { re: /\bDate\.now\s*\(/, label: 'Date.now()' },
    { re: /\bnew\s+Date\s*\(\s*\)/, label: 'new Date()' },
    { re: /\bMath\.random\s*\(/, label: 'Math.random()' },
    { re: /\brandomBytes\s*\(/, label: 'randomBytes()' },
    { re: /\brandomUUID\s*\(/, label: 'randomUUID()' },
  ];

  for (const file of files) {
    const rel = toPosix(relative(rootDir, file));
    if (CLOCK_RANDOM_ALLOWLIST.has(rel)) continue;
    const content = readFileSync(file, 'utf8');
    for (const { re, label } of directPatterns) {
      if (re.test(content)) {
        errors.push(`${rel} uses non-injected ${label}; inject clock/id provider instead (NFR-11)`);
      }
    }
  }
  return errors;
}

export function runAllArchitectureChecks(rootDir) {
  return [
    ...checkPackageDependencies(rootDir),
    ...checkLockFile(rootDir),
    ...checkNoShellProcesses(rootDir),
    ...checkClockAndRandomness(rootDir),
  ];
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const errors = runAllArchitectureChecks(process.cwd());
  if (errors.length > 0) {
    console.error('Architecture checks failed:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log('Architecture checks passed.');
}
