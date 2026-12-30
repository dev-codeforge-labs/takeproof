import { describe, expect, it } from 'vitest';
import {
  ERROR_CODES,
  ERROR_EXIT_CODES,
  EXIT_CODES,
  TakeproofError,
  getExitCodeForError,
} from './index.js';

describe('error codes', () => {
  it('every error code has an exit code', () => {
    const validExitCodes = new Set<number>(Object.values(EXIT_CODES));
    for (const code of ERROR_CODES) {
      const exitCode = getExitCodeForError(code);
      expect(validExitCodes.has(exitCode)).toBe(true);
      expect(ERROR_EXIT_CODES[code]).toBe(exitCode);

      const err = new TakeproofError(code, { detail: 'x' });
      expect(err.exitCode).toBe(exitCode);
      expect(err.toPayload()).toEqual({ code, params: { detail: 'x' } });
    }
  });
});
