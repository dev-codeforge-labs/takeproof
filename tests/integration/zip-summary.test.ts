import { join } from 'node:path';
import { inflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations } from '@takeproof/core';
import { createTicketZipStream } from '../../packages/server/src/evidence.js';
import { useFixture } from '../support/fixtures.js';

/** Reads the first file of a ZIP, which is the summary. */
function readFirstEntry(zip: Buffer): { name: string; text: string } {
  const nameLength = zip.readUInt16LE(26);
  const start = 30 + nameLength + zip.readUInt16LE(28);
  return {
    name: zip.toString('utf8', 30, 30 + nameLength),
    text: inflateRawSync(zip.subarray(start)).toString('utf8'),
  };
}

describe('summary inside the ZIP', () => {
  it('has no link to the failed media that the ZIP leaves out, and says so', async () => {
    const fix = await useFixture('outcomes');
    const outputDir = join(fix.rootDir, 'delivery');
    try {
      await generate(
        { testsDir: fix.testsDir, outputDir, ticket: 'TMA-100', slowMo: 0, evidenceLang: 'es' },
        {},
        {
          locations: resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome }),
          env: { DEMO_APP_URL: fix.demoApp.url },
        },
      );
      const chunks: Buffer[] = [];
      const key = process.platform === 'win32' ? outputDir.toLowerCase() : outputDir;
      const zip = createTicketZipStream({
        outputDir,
        ticket: 'TMA-100',
        registeredDirs: new Set([key]),
      });
      for await (const chunk of zip) chunks.push(chunk as Buffer);
      const { name, text } = readFirstEntry(Buffer.concat(chunks));

      expect(name).toBe('summary.html');
      expect(text).not.toContain('_failed/');
      expect(text).toContain('passes-cleanly/99-final.png');
      // The failure is still reported, with its diagnosis (R2, FR-9)
      expect(text).toContain('fails with assertion');
      expect(text).toContain('This text never appears');
      expect(text).toContain('no se incluyen en este archivo ZIP');
    } finally {
      await fix.cleanup();
    }
  });
});
