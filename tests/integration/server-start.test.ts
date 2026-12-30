import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXIT_CODES, TakeproofError } from '@takeproof/contracts';
import { resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';

async function reserveFreePort(): Promise<{ port: number; close(): Promise<void> }> {
  const blocker = createServer();
  await new Promise<void>((res) => blocker.listen(0, '127.0.0.1', () => res()));
  const addr = blocker.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    port,
    close: () => new Promise<void>((res) => blocker.close(() => res())),
  };
}

describe('server start integration', () => {
  it('custom port, port 0, port in use and invalid port', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-srv-start-'));
    const locations = resolveDataLocations({ TAKEPROOF_HOME: home });

    try {
      // Port 0 picks a free port
      const freeSrv = await startTakeproofServer({ port: 0, locations });
      const chosenPort = freeSrv.port;
      expect(chosenPort).toBeGreaterThan(0);
      expect(freeSrv.tokenizedUrl).toBe(`http://127.0.0.1:${chosenPort}/#${freeSrv.token}`);
      await freeSrv.close();

      // Custom port works
      const customSrv = await startTakeproofServer({ port: chosenPort, locations });
      expect(customSrv.port).toBe(chosenPort);
      await customSrv.close();

      // Port in use gives SERVER_PORT_IN_USE (exit code 2) with suggestedPort
      const blocker = await reserveFreePort();
      try {
        let caught: unknown;
        try {
          await startTakeproofServer({ port: blocker.port, locations });
        } catch (err) {
          caught = err;
        }
        expect(caught).toBeInstanceOf(TakeproofError);
        expect((caught as TakeproofError).code).toBe('SERVER_PORT_IN_USE');
        expect((caught as TakeproofError).exitCode).toBe(EXIT_CODES.USAGE_OR_ENV);
        expect((caught as TakeproofError).params['suggestedPort']).toBeDefined();
      } finally {
        await blocker.close();
      }

      // Invalid port gives SERVER_INVALID_PORT (exit code 2)
      let badCaught: unknown;
      try {
        await startTakeproofServer({ port: 99999, locations });
      } catch (err) {
        badCaught = err;
      }
      expect(badCaught).toBeInstanceOf(TakeproofError);
      expect((badCaught as TakeproofError).code).toBe('SERVER_INVALID_PORT');
      expect((badCaught as TakeproofError).exitCode).toBe(EXIT_CODES.USAGE_OR_ENV);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
