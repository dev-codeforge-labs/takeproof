import { describe, expect, it } from 'vitest';
import { EXIT_CODES, TAKEPROOF_VERSION } from '@takeproof/contracts';
import { runCli } from './cli.js';

function createBufferIO() {
  const out: string[] = [];
  const err: string[] = [];
  return {
    io: {
      stdout: (text: string) => out.push(text),
      stderr: (text: string) => err.push(text),
    },
    getStdout: () => out.join(''),
    getStderr: () => err.join(''),
  };
}

describe('takeproof CLI main', () => {
  it('prints the version', async () => {
    const buf = createBufferIO();
    const code = await runCli(['node', 'takeproof', '--version'], buf.io);
    expect(code).toBe(EXIT_CODES.OK);
    expect(buf.getStdout().trim()).toBe(TAKEPROOF_VERSION);
  });

  it('rejects an unknown command with code 2', async () => {
    const buf = createBufferIO();
    const code = await runCli(['node', 'takeproof', 'nonexistent-subcommand'], buf.io);
    expect(code).toBe(EXIT_CODES.USAGE_OR_ENV);
    expect(buf.getStderr()).toContain('nonexistent-subcommand');
  });
});
