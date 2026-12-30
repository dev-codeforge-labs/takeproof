import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseScriptCommand } from './run-parallel.mjs';

const scriptNames = process.argv.slice(2);
if (scriptNames.length === 0) {
  console.error('Usage: node scripts/run-seq.mjs <script1> <script2> ...');
  process.exit(2);
}

const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));

for (const name of scriptNames) {
  const raw = pkg.scripts?.[name];
  if (!raw) {
    console.error(`Unknown root script: ${name}`);
    process.exit(2);
  }
  const { executable, args } = parseScriptCommand(raw);
  const code = await new Promise((resolveCode) => {
    const child = spawn(executable, args, {
      cwd: process.cwd(),
      env: process.env,
      stdio: 'inherit',
    });
    child.on('error', (err) => {
      console.error(`Failed to start ${name}: ${err.message}`);
      resolveCode(1);
    });
    child.on('close', (exitCode) => resolveCode(exitCode ?? 1));
  });
  if (code !== 0) {
    process.exit(code);
  }
}
