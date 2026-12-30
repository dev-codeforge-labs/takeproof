import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';
import { TakeproofError } from '@takeproof/contracts';

/**
 * Asks one question. Ctrl+C and closing the input cancel the command, instead of leaving it waiting for ever,
 * so that whoever asked can clean up.
 */
export function askInTerminal(
  prompt: string,
  options: { input: Readable; output: Writable; signal?: AbortSignal },
): Promise<string> {
  const { signal } = options;
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new TakeproofError('CANCELLED'));
      return;
    }
    const rl = createInterface({ input: options.input, output: options.output });
    const onAbort = () => rl.close();
    signal?.addEventListener('abort', onAbort, { once: true });
    rl.once('close', () => {
      signal?.removeEventListener('abort', onAbort);
      // Without effect after an answer
      reject(new TakeproofError('CANCELLED'));
    });
    rl.question(prompt, (answer) => {
      resolve(answer);
      rl.close();
    });
  });
}
