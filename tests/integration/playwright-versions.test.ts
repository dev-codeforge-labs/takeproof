import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TakeproofError } from '@takeproof/contracts';
import {
  SessionStore,
  applyRepairProposal,
  checkSession,
  discoverProject,
  generate,
  resolveDataLocations,
  searchRepairs,
  startSessionLogin,
} from '@takeproof/core';
import { startDemoApp, type ButtonState } from '../support/demo-app.js';
import {
  FIXTURES_ROOT,
  REPO_ROOT,
  expectUntouched,
  snapshotTree,
  type FixtureName,
} from '../support/fixtures.js';

interface VersionSpec {
  readonly label: '1.50.1' | '1.56.1' | '1.66.1';
  readonly expectVideoFps: boolean;
  readonly expectIndexedDb: boolean;
  readonly expectLocatorNormalize: boolean;
  readonly pwTestSrc: string;
  readonly pwSrc: string;
  readonly pwCoreSrc: string;
}

const VERSIONS: readonly VersionSpec[] = [
  {
    label: '1.50.1',
    expectVideoFps: false,
    expectIndexedDb: false,
    expectLocatorNormalize: false,
    pwTestSrc: join(REPO_ROOT, 'node_modules', 'playwright-test-150'),
    pwSrc: join(REPO_ROOT, 'node_modules', 'playwright-test-150', 'node_modules', 'playwright'),
    pwCoreSrc: join(
      REPO_ROOT,
      'node_modules',
      'playwright-test-150',
      'node_modules',
      'playwright-core',
    ),
  },
  {
    label: '1.56.1',
    expectVideoFps: false,
    expectIndexedDb: true,
    expectLocatorNormalize: false,
    pwTestSrc: join(REPO_ROOT, 'node_modules', 'playwright-test-156'),
    pwSrc: join(REPO_ROOT, 'node_modules', 'playwright-test-156', 'node_modules', 'playwright'),
    pwCoreSrc: join(
      REPO_ROOT,
      'node_modules',
      'playwright-test-156',
      'node_modules',
      'playwright-core',
    ),
  },
  {
    label: '1.66.1',
    expectVideoFps: true,
    expectIndexedDb: true,
    expectLocatorNormalize: true,
    pwTestSrc: join(REPO_ROOT, 'node_modules', '@playwright', 'test'),
    pwSrc: join(REPO_ROOT, 'node_modules', 'playwright'),
    pwCoreSrc: join(REPO_ROOT, 'node_modules', 'playwright-core'),
  },
];

function linkOrCopy(src: string, dest: string): void {
  const linkType = process.platform === 'win32' ? 'junction' : 'dir';
  try {
    symlinkSync(src, dest, linkType);
  } catch {
    cpSync(src, dest, { recursive: true });
  }
}

async function useVersionedFixture(
  name: FixtureName,
  version: VersionSpec,
  initialButtonState: ButtonState = 'normal',
) {
  const baseTemp = mkdtempSync(join(tmpdir(), `tp-pw-${version.label}-${name}-`));
  const projectDir = join(baseTemp, 'project');
  const takeproofHome = join(baseTemp, 'takeproof-home');
  mkdirSync(takeproofHome, { recursive: true });
  cpSync(join(FIXTURES_ROOT, name), projectDir, { recursive: true });

  const nm = join(projectDir, 'node_modules');
  mkdirSync(join(nm, '@playwright'), { recursive: true });
  linkOrCopy(version.pwTestSrc, join(nm, '@playwright', 'test'));
  linkOrCopy(version.pwSrc, join(nm, 'playwright'));
  linkOrCopy(version.pwCoreSrc, join(nm, 'playwright-core'));

  const demoApp = await startDemoApp({ initialButtonState });
  const testsDir = join(projectDir, 'tests');
  const before = snapshotTree(projectDir);

  return {
    rootDir: baseTemp,
    projectDir,
    testsDir,
    takeproofHome,
    demoApp,
    expectUntouched() {
      expectUntouched(projectDir, before);
    },
    async cleanup() {
      await demoApp.close();
      try {
        rmSync(baseTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        // Ignore transient Windows handle lock on temp dir cleanup
      }
    },
  };
}

describe('Playwright multi-version compatibility (P6.S1)', () => {
  it('generate, diagnosis and sessions work in each version', async () => {
    await Promise.all(
      VERSIONS.map(async (ver) => {
        const basicFix = await useVersionedFixture('basic-esm', ver);
        const loginFix = await useVersionedFixture('login-setup', ver);
        try {
          // 1. Discovery & capability detection
          const discovered = discoverProject(basicFix.testsDir);
          expect(discovered.playwrightVersion).toBe(ver.label);
          expect(discovered.capabilities.supportsVideoFps).toBe(ver.expectVideoFps);
          expect(discovered.capabilities.supportsIndexedDbStorageState).toBe(ver.expectIndexedDb);
          expect(discovered.capabilities.supportsLocatorNormalize).toBe(ver.expectLocatorNormalize);

          const locations = resolveDataLocations({ TAKEPROOF_HOME: basicFix.takeproofHome });

          // 2. Passing generate
          const outPass = join(basicFix.rootDir, 'evidence-pass');
          const passRes = await generate(
            { testsDir: basicFix.testsDir, outputDir: outPass, slowMo: 0 },
            {},
            {
              locations,
              env: {
                ...process.env,
                TAKEPROOF_HOME: basicFix.takeproofHome,
                DEMO_APP_URL: basicFix.demoApp.url,
              },
            },
          );
          expect(
            passRes.exitCode,
            `[${ver.label}] passRes failed: ${JSON.stringify(passRes.failures)}`,
          ).toBe(0);
          expect(existsSync(join(outPass, 'TMA-101', 'summary.html'))).toBe(true);
          expect(existsSync(join(outPass, 'TMA-101', 'creates-an-invoice', 'evidence.json'))).toBe(
            true,
          );
          basicFix.expectUntouched();

          // 3. Failing run + selector diagnosis
          basicFix.demoApp.setButtonState('removed');
          const outFail = join(basicFix.rootDir, 'evidence-fail');
          const failRes = await generate(
            {
              testsDir: basicFix.testsDir,
              outputDir: outFail,
              grep: 'creates an invoice',
              slowMo: 0,
            },
            {},
            {
              locations,
              env: {
                ...process.env,
                TAKEPROOF_HOME: basicFix.takeproofHome,
                DEMO_APP_URL: basicFix.demoApp.url,
              },
            },
          );
          expect(failRes.exitCode).toBe(1);
          expect(failRes.failures.length).toBeGreaterThan(0);
          expect(failRes.failures[0]!.diagnosis.code).toBe('not-found');
          basicFix.expectUntouched();

          // 4. Session login, check, and restore
          const loginLocations = resolveDataLocations({ TAKEPROOF_HOME: loginFix.takeproofHome });
          const loginProject = discoverProject(loginFix.testsDir);
          expect(loginProject.playwrightVersion).toBe(ver.label);

          const store = new SessionStore({ locations: loginLocations });
          const active = await startSessionLogin({
            project: loginProject,
            store,
            name: `pw-${ver.label}`,
            url: `${loginFix.demoApp.url}/login?mode=cookie`,
            testDriver: async ({ evaluateInPage }) => {
              await evaluateInPage(`
                await page.getByRole('button', { name: 'Sign in' }).click();
                await page.locator('#welcome').waitFor({ state: 'visible' });
              `);
              return 'confirm';
            },
          });
          const saved = await active.confirm();
          expect(saved).not.toBeNull();

          const checked = await checkSession({
            project: loginProject,
            store,
            name: `pw-${ver.label}`,
          });
          expect(checked.valid).toBe(true);

          const outSess = join(loginFix.rootDir, 'evidence-session');
          const sessRes = await generate(
            {
              testsDir: loginFix.testsDir,
              outputDir: outSess,
              sessionName: `pw-${ver.label}`,
              slowMo: 0,
            },
            {},
            {
              locations: loginLocations,
              env: {
                ...process.env,
                TAKEPROOF_HOME: loginFix.takeproofHome,
                DEMO_APP_URL: loginFix.demoApp.url,
              },
            },
          );
          expect(
            sessRes.exitCode,
            `[${ver.label}] sessRes failed: ${JSON.stringify(sessRes.failures)}`,
          ).toBe(0);
          // Without the final address, every failure after losing a session would be blamed on it
          expect(sessRes.manifest.tests.map((t) => t.finalUrl)).toEqual([
            `${loginFix.demoApp.url}/dashboard`,
          ]);
          loginFix.expectUntouched();
        } finally {
          await basicFix.cleanup();
          await loginFix.cleanup();
        }
      }),
    );
  }, 180_000);

  it('repair works or explains why it is not available', async () => {
    await Promise.all(
      VERSIONS.map(async (ver) => {
        const fix = await useVersionedFixture('page-object', ver);
        try {
          const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
          const env = {
            ...process.env,
            TAKEPROOF_HOME: fix.takeproofHome,
            DEMO_APP_URL: fix.demoApp.url,
          };

          if (!ver.expectLocatorNormalize) {
            let caught: unknown;
            try {
              await searchRepairs({ testsDir: fix.testsDir }, { locations, env });
            } catch (err) {
              caught = err;
            }
            expect(caught).toBeInstanceOf(TakeproofError);
            expect((caught as TakeproofError).code).toBe('REPAIR_UNSUPPORTED_PLAYWRIGHT');
            fix.expectUntouched();
            return;
          }

          // Playwright 1.66.1: learn -> mutate -> search -> apply -> verify
          const learnOut = join(fix.rootDir, 'evidence-learn');
          const learnRes = await generate(
            { testsDir: fix.testsDir, outputDir: learnOut, learn: true, slowMo: 0 },
            {},
            { locations, env },
          );
          expect(
            learnRes.exitCode,
            `[${ver.label}] learnRes failed: ${JSON.stringify(learnRes.failures)}`,
          ).toBe(0);

          fix.demoApp.setButtonState('renamed');
          const search = await searchRepairs(
            { testsDir: fix.testsDir, slowMo: 0 },
            { locations, env },
          );
          expect(search.proposals.length).toBeGreaterThanOrEqual(1);

          const proposal = search.proposals[0]!;
          const applied = await applyRepairProposal(
            { proposalId: proposal.id, expectedDiffHash: proposal.diffHash, slowMo: 0 },
            { locations, env },
          );
          expect(applied.verifiedCount).toBeGreaterThanOrEqual(1);

          const verifyOut = join(fix.rootDir, 'evidence-repaired');
          const verifyRes = await generate(
            { testsDir: fix.testsDir, outputDir: verifyOut, slowMo: 0 },
            {},
            { locations, env },
          );
          expect(
            verifyRes.exitCode,
            `[${ver.label}] verifyRes failed: ${JSON.stringify(verifyRes.failures)}`,
          ).toBe(0);
        } finally {
          await fix.cleanup();
        }
      }),
    );
  }, 180_000);
});
