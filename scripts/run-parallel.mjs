import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Splits a simple space-delimited script command from root package.json into executable + args.
 * Root scripts are always authored as `node <script> ...` so no shell is ever needed (NFR-3).
 */
export function parseScriptCommand(commandText) {
  const parts = commandText.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    throw new Error('Empty script command');
  }
  const [bin, ...args] = parts;
  return {
    executable: bin === 'node' ? process.execPath : bin,
    args,
  };
}

/**
 * Runs a list of `{ name, executable, args, cwd }` commands in parallel,
 * buffers each output separately so outputs never interleave, prints each full output,
 * and returns `{ ok, results }`.
 */
export async function runCommandsInParallel(
  commands,
  write = (text) => process.stdout.write(text),
) {
  const promises = commands.map(
    (cmd) =>
      new Promise((resolveResult) => {
        const chunks = [];
        const child = spawn(cmd.executable, cmd.args, {
          cwd: cmd.cwd ?? process.cwd(),
          env: cmd.env ?? process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        child.stdout.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
        child.stderr.on('data', (chunk) => chunks.push(chunk.toString('utf8')));
        child.on('error', (err) => {
          chunks.push(`Failed to start ${cmd.name}: ${err.message}\n`);
          resolveResult({ name: cmd.name, code: 1, output: chunks.join('') });
        });
        child.on('close', (code) => {
          resolveResult({ name: cmd.name, code: code ?? 1, output: chunks.join('') });
        });
      }),
  );

  const results = await Promise.all(promises);
  for (const res of results) {
    write(`\n=== [${res.name}] (exit ${res.code}) ===\n`);
    write(res.output);
    if (!res.output.endsWith('\n')) {
      write('\n');
    }
  }
  return {
    ok: results.every((r) => r.code === 0),
    results,
  };
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const scriptNames = process.argv.slice(2);
  if (scriptNames.length === 0) {
    console.error('Usage: node scripts/run-parallel.mjs <script1> <script2> ...');
    process.exit(2);
  }
  const pkgPath = resolve(process.cwd(), 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const commands = scriptNames.map((name) => {
    const raw = pkg.scripts?.[name];
    if (!raw) {
      throw new Error(`Unknown root script: ${name}`);
    }
    const { executable, args } = parseScriptCommand(raw);
    return { name, executable, args, cwd: process.cwd() };
  });
  const { ok } = await runCommandsInParallel(commands);
  process.exit(ok ? 0 : 1);
}
