import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { askInTerminal } from './ask-line.js';

describe('questions in the terminal', () => {
  it('returns the answer', async () => {
    const input = new PassThrough();
    const answer = askInTerminal('Go? ', { input, output: new PassThrough() });
    input.write('y\n');
    await expect(answer).resolves.toBe('y');
  });

  it('cancels when the person closes the question or the command is cancelled', async () => {
    const input = new PassThrough();
    const closed = askInTerminal('Go? ', { input, output: new PassThrough() });
    input.end();
    await expect(closed).rejects.toMatchObject({ code: 'CANCELLED' });

    const controller = new AbortController();
    const options = { input: new PassThrough(), output: new PassThrough() };
    const aborted = askInTerminal('Go? ', { ...options, signal: controller.signal });
    controller.abort();
    await expect(aborted).rejects.toMatchObject({ code: 'CANCELLED' });
    await expect(
      askInTerminal('Go? ', { ...options, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
  });
});
