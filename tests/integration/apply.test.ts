import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import {
  applyRepairProposal,
  generate,
  resolveDataLocations,
  searchRepairs,
} from '@takeproof/core';
import { useFixture } from '../support/fixtures.js';

describe('apply repair integration', () => {
  it('if another affected test fails the file is restored, and an old proposal is refused', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });

    try {
      // Learn fingerprint for original passing test
      await generate(
        { testsDir: fix.testsDir, outputDir: join(fix.rootDir, 'd1'), slowMo: 0, learn: true },
        {},
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );

      // Add a second test importing the same Page Object that fails on purpose
      writeFileSync(
        join(fix.testsDir, 'second.pw.ts'),
        `import { expect, test } from '@playwright/test';
import { InvoicePage } from '../pages/invoice.page.js';
test('second affected test fails', async ({ page }) => {
  const po = new InvoicePage(page);
  await po.open();
  await po.createInvoice('FailCo');
  await expect(po.statusMessage).toHaveText('IMPOSSIBLE_TEXT', { timeout: 300 });
});
`,
        'utf8',
      );

      fix.demoApp.setButtonState('renamed');
      const searchRes = await searchRepairs(
        { testsDir: fix.testsDir, grep: 'creates invoice through page object', slowMo: 0 },
        { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(searchRes.proposals.length).toBe(1);
      const proposal = searchRes.proposals[0]!;
      expect(proposal.affectedTests).toContain('second affected test fails');

      const poPath = join(fix.projectDir, 'pages', 'invoice.page.ts');
      const originalBytes = readFileSync(poPath);

      // Applying must fail verification on the second affected test and restore exact original bytes!
      await expect(
        applyRepairProposal(
          { proposalId: proposal.id, expectedDiffHash: proposal.diffHash, slowMo: 0 },
          { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
        ),
      ).rejects.toMatchObject({ code: 'REPAIR_VERIFICATION_FAILED' });

      expect(readFileSync(poPath).equals(originalBytes)).toBe(true);

      // Modify the file externally -> old proposal is refused with REPAIR_FILE_CHANGED
      writeFileSync(poPath, `${originalBytes.toString('utf8')}\n// edited\n`, 'utf8');
      let staleErr: unknown;
      try {
        await applyRepairProposal(
          { proposalId: proposal.id, expectedDiffHash: proposal.diffHash, slowMo: 0 },
          { locations, env: { DEMO_APP_URL: fix.demoApp.url } },
        );
      } catch (err) {
        staleErr = err;
      }
      expect(staleErr).toBeInstanceOf(TakeproofError);
      expect((staleErr as TakeproofError).code).toBe('REPAIR_FILE_CHANGED');
    } finally {
      await fix.cleanup();
    }
  });

  it('a session or configuration that cannot be used leaves the file as it was', async () => {
    const fix = await useFixture('page-object');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const deps = { locations, env: { DEMO_APP_URL: fix.demoApp.url } };
    // A name that discovery does not find by itself
    const configPath = join(fix.projectDir, 'e2e.config.ts');
    renameSync(join(fix.projectDir, 'playwright.config.ts'), configPath);

    try {
      await generate(
        {
          testsDir: fix.testsDir,
          configPath,
          outputDir: join(fix.rootDir, 'd1'),
          slowMo: 0,
          learn: true,
        },
        {},
        deps,
      );
      fix.demoApp.setButtonState('renamed');
      const { proposals } = await searchRepairs(
        { testsDir: fix.testsDir, configPath, slowMo: 0 },
        deps,
      );
      expect(proposals).toHaveLength(1);
      const proposal = proposals[0]!;
      const approved = {
        proposalId: proposal.id,
        expectedDiffHash: proposal.diffHash,
        slowMo: 0,
      };
      const poPath = join(fix.projectDir, 'pages', 'invoice.page.ts');
      const originalBytes = readFileSync(poPath);

      // The session does not exist: nothing is edited and the proposal stays available
      await expect(
        applyRepairProposal({ ...approved, sessionName: 'missing' }, deps),
      ).rejects.toMatchObject({ code: 'SESSION_NOT_FOUND' });
      expect(readFileSync(poPath).equals(originalBytes)).toBe(true);

      // The configuration is not there: nothing is edited
      renameSync(configPath, `${configPath}.away`);
      await expect(applyRepairProposal(approved, deps)).rejects.toMatchObject({
        code: 'CONFIG_NOT_FOUND',
      });
      expect(readFileSync(poPath).equals(originalBytes)).toBe(true);
      renameSync(`${configPath}.away`, configPath);

      // With the configuration the proposal was made with, it is verified and applied
      const applied = await applyRepairProposal(approved, deps);
      expect(applied.proposal.status).toBe('applied');
      expect(applied.verifiedCount).toBe(1);
      expect(readFileSync(poPath).equals(originalBytes)).toBe(false);
    } finally {
      await fix.cleanup();
    }
  });
});
