import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@takeproof/contracts';
import { runCli } from '../../packages/cli/src/cli.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const usage = readFileSync(join(REPO_ROOT, 'USAGE.md'), 'utf8');

const COMMANDS = [
  'generate',
  'list',
  'session login',
  'session list',
  'session check',
  'session delete',
  'repair',
  'web',
] as const;

async function optionsOf(command: string): Promise<Set<string>> {
  let help = '';
  await runCli(['node', 'takeproof', ...command.split(' ').filter(Boolean), '--help'], {
    stdout: (text) => (help += text),
    stderr: () => {},
  });
  return new Set([...help.matchAll(/^\s+(?:-\w, )?(--[a-z-]+)/gm)].map((m) => m[1]!));
}

describe('USAGE.md', () => {
  it('documents every option, and its examples use only options that exist', async () => {
    const globalOptions = await optionsOf('');
    expect(globalOptions).toContain('--json');
    for (const option of globalOptions) expect(usage).toContain(option);

    const examples = [...usage.matchAll(/```bash\n([\s\S]*?)```/g)].flatMap((m) =>
      m[1]!.trim().split('\n'),
    );
    const checked = new Set<string>();
    for (const command of COMMANDS) {
      const options = await optionsOf(command);
      for (const option of options) expect(usage, `${command} ${option}`).toContain(option);

      for (const example of examples.filter((e) => e.trim().startsWith(`takeproof ${command}`))) {
        checked.add(example);
        for (const [used] of example.matchAll(/(?<=\s)--[a-z-]+/g)) {
          expect(options.has(used) || globalOptions.has(used), example).toBe(true);
        }
      }
    }
    expect(examples.filter((e) => !checked.has(e))).toEqual([]);
  });

  it('has the default settings and no broken link', () => {
    for (const [name, value] of Object.entries(DEFAULT_SETTINGS)) {
      const row = usage.split('\n').find((line) => line.startsWith(`| \`${name}\``));
      expect(row, name).toContain(`\`${String(value)}\``);
    }
    const anchors = [...usage.matchAll(/^#+ (.+)$/gm)].map((m) =>
      m[1]!
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replace(/\s/g, '-'),
    );
    for (const [, target] of usage.matchAll(/\]\(#([^)]+)\)/g)) expect(anchors).toContain(target);
    expect(usage).not.toMatch(/\b(?:correct|guaranteed)\b/i);
  });
});
