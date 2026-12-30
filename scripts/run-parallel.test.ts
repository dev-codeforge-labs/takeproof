import { describe, expect, it } from 'vitest';
import { runCommandsInParallel } from './run-parallel.mjs';

describe('run-parallel', () => {
  it('fails when one command fails and shows both outputs', async () => {
    const captured: string[] = [];
    const result = await runCommandsInParallel(
      [
        {
          name: 'first-ok',
          executable: process.execPath,
          args: ['-e', 'console.log("FIRST_OUTPUT_MARKER"); process.exit(0);'],
        },
        {
          name: 'second-fail',
          executable: process.execPath,
          args: ['-e', 'console.error("SECOND_OUTPUT_MARKER"); process.exit(1);'],
        },
      ],
      (text: string) => {
        captured.push(text);
      },
    );

    const combined = captured.join('');
    expect(result.ok).toBe(false);
    expect(combined).toContain('FIRST_OUTPUT_MARKER');
    expect(combined).toContain('SECOND_OUTPUT_MARKER');
  });
});
