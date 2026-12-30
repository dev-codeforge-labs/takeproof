import { spawn } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST_DIR = join(REPO_ROOT, 'dist');
const STAGE_DIR = join(DIST_DIR, 'package-stage');

const rootPkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
const version = rootPkg.version;

// Ensure bridge and UI builds exist
const bridgeDist = join(REPO_ROOT, 'packages', 'bridge', 'dist');
const uiBrowserDist = join(REPO_ROOT, 'packages', 'ui', 'dist', 'takeproof-ui', 'browser');
for (const reqDir of [bridgeDist, uiBrowserDist]) {
  if (!existsSync(reqDir)) {
    throw new Error(`Required build output missing: ${reqDir}. Run "npm run build" first.`);
  }
}

rmSync(STAGE_DIR, { recursive: true, force: true });
mkdirSync(join(STAGE_DIR, 'bin'), { recursive: true });
mkdirSync(join(STAGE_DIR, 'bridge'), { recursive: true });
mkdirSync(join(STAGE_DIR, 'ui'), { recursive: true });

// 1. Copy zero-dependency CJS bridge bundles
for (const file of readdirSync(bridgeDist)) {
  if (file.endsWith('.cjs')) {
    cpSync(join(bridgeDist, file), join(STAGE_DIR, 'bridge', file));
  }
}

// 2. Copy pre-built Angular UI assets
cpSync(uiBrowserDist, join(STAGE_DIR, 'ui'), { recursive: true });

// 3. Bundle CLI + core + server + contracts + i18n + pure-JS runtime deps into a single ESM entrypoint.
// Only `ffmpeg-static` stays external as an optional dependency so offline/proxy installs work seamlessly.
await build({
  entryPoints: [join(REPO_ROOT, 'packages', 'cli', 'src', 'main.ts')],
  outfile: join(STAGE_DIR, 'bin', 'takeproof.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: false,
  external: ['node:*', 'ffmpeg-static'],
  banner: {
    js: [
      "import { createRequire as __tpCreateRequire } from 'node:module';",
      "import { fileURLToPath as __tpFileURLToPath } from 'node:url';",
      "import { dirname as __tpDirname } from 'node:path';",
      'const require = __tpCreateRequire(import.meta.url);',
      'const __filename = __tpFileURLToPath(import.meta.url);',
      'const __dirname = __tpDirname(__filename);',
    ].join('\n'),
  },
  define: {
    'process.env.TAKEPROOF_PACKAGED': '"1"',
  },
  logLevel: 'warning',
});

// Patch bundled bridge/UI path resolution in takeproof.mjs?
// Instead, make packages/bridge/src/index.ts & packages/server/src/index.ts check packaged sibling folders (`../bridge/`, `../ui/`) automatically!

// 4. Collect third-party notices from installed runtime dependencies
const noticesLines = [
  '# Third-Party Notices',
  '',
  'Takeproof bundles or depends on the following third-party open-source packages:',
  '',
];
for (const dep of [
  '@angular/core',
  '@jsverse/transloco',
  '@fastify/cookie',
  '@fastify/static',
  'archiver',
  'commander',
  'fastify',
  'ffmpeg-static',
  'rxjs',
  'ts-morph',
  'tslib',
]) {
  const pkgPath = join(REPO_ROOT, 'node_modules', ...dep.split('/'), 'package.json');
  if (existsSync(pkgPath)) {
    const info = JSON.parse(readFileSync(pkgPath, 'utf8'));
    noticesLines.push(
      `- **${info.name ?? dep}** (${info.version ?? 'unknown'}) — Licence: ${info.license ?? 'See package'}${info.homepage ? ` — ${info.homepage}` : ''}`,
    );
  }
}
noticesLines.push(
  '',
  '> Note: `ffmpeg-static` is an optional dependency whose downloaded binary is licensed under GPL-3.0-or-later.',
  '',
);
writeFileSync(join(STAGE_DIR, 'THIRD-PARTY-NOTICES.md'), noticesLines.join('\n'), 'utf8');

// 5. Copy README.md and docs/install.md
if (existsSync(join(REPO_ROOT, 'README.md'))) {
  cpSync(join(REPO_ROOT, 'README.md'), join(STAGE_DIR, 'README.md'));
}
if (existsSync(join(REPO_ROOT, 'docs', 'install.md'))) {
  cpSync(join(REPO_ROOT, 'docs', 'install.md'), join(STAGE_DIR, 'INSTALL.md'));
}

// 6. Write standalone package.json (no workspace dependencies, no tests/fixtures, no absolute paths)
const standalonePkg = {
  name: 'takeproof',
  version,
  description:
    'Run Playwright tests to generate ticket-organised evidence, diagnose failures, and repair selectors.',
  type: 'module',
  engines: rootPkg.engines,
  bin: {
    takeproof: './bin/takeproof.mjs',
  },
  files: ['bin/', 'bridge/', 'ui/', 'README.md', 'INSTALL.md', 'THIRD-PARTY-NOTICES.md'],
  optionalDependencies: {
    'ffmpeg-static': '5.3.0',
  },
};
writeFileSync(
  join(STAGE_DIR, 'package.json'),
  `${JSON.stringify(standalonePkg, null, 2)}\n`,
  'utf8',
);

// 7. Create tarball via npm-cli.js directly (NO shell, NFR-3)
function findNpmCliJs() {
  const nodeDir = dirname(process.execPath);
  const candidates = [
    join(nodeDir, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  throw new Error('Could not locate npm-cli.js next to Node.js executable');
}

const npmCli = findNpmCliJs();
const npmCacheDir = join(DIST_DIR, '.npm-pack-cache');
mkdirSync(npmCacheDir, { recursive: true });
let packResult;
try {
  packResult = await new Promise((resolvePack) => {
    const out = [];
    const err = [];
    const child = spawn(
      process.execPath,
      [npmCli, 'pack', '--pack-destination', DIST_DIR, '--cache', npmCacheDir],
      {
        cwd: STAGE_DIR,
        env: {
          ...process.env,
          npm_config_cache: npmCacheDir,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    child.stdout.on('data', (c) => out.push(c.toString('utf8')));
    child.stderr.on('data', (c) => err.push(c.toString('utf8')));
    child.on('close', (code) =>
      resolvePack({ code: code ?? 1, stdout: out.join(''), stderr: err.join('') }),
    );
  });
} finally {
  rmSync(npmCacheDir, { recursive: true, force: true });
}

if (packResult.code !== 0) {
  throw new Error(`npm pack failed: ${packResult.stderr}`);
}

rmSync(STAGE_DIR, { recursive: true, force: true });
const tarballName = packResult.stdout.trim().split(/\r?\n/).pop();
console.log(`Packaged: ${join(DIST_DIR, tarballName ?? `takeproof-${version}.tgz`)}`);
