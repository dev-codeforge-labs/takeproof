import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  TakeproofError,
  validateEvidenceDocument,
  validateFingerprintsDocument,
  validateManifestDocument,
  validateProposalDocument,
  validateSessionInfo,
  validateSettingsDocument,
} from './index.js';

describe('contract schemas', () => {
  it('accepts valid samples and rejects each invalid field', () => {
    const validSettings = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      settings: {
        lang: 'es',
        evidenceLang: 'en',
        ticketPattern: '[A-Z]+-\\d+',
        slowMo: 300,
        viewportWidth: 1280,
        viewportHeight: 720,
        crf: 30,
        maxSizeMb: 10,
        port: 4300,
        sessionLifetimeHours: 12,
      },
    };
    expect(validateSettingsDocument(validSettings).ok).toBe(true);

    expect(
      validateSettingsDocument({ schemaVersion: 1, settings: { lang: 'xx' } }).issues[0]?.field,
    ).toBe('settings.lang');
    expect(
      validateSettingsDocument({ schemaVersion: 1, settings: { crf: 99 } }).issues[0]?.field,
    ).toBe('settings.crf');
    expect(
      validateSettingsDocument({ schemaVersion: 1, settings: { port: 70000 } }).issues[0]?.field,
    ).toBe('settings.port');
    expect(
      validateSettingsDocument({ schemaVersion: 1, settings: { ticketPattern: '[invalid' } })
        .issues[0]?.field,
    ).toBe('settings.ticketPattern');
    expect(
      validateSettingsDocument({ schemaVersion: 1, settings: { extraUnknown: 1 } }).issues[0]
        ?.field,
    ).toBe('settings.extraUnknown');

    const validManifest = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      runId: 'run-1',
      startedAt: '2026-12-27T10:00:00.000Z',
      finishedAt: '2026-12-27T10:00:05.000Z',
      playwrightVersion: '1.66.1',
      projectRoot: '/tmp/proj',
      configPath: '/tmp/proj/playwright.config.ts',
      complete: true,
      tests: [
        {
          id: 't1',
          title: 'creates invoice',
          titlePath: ['invoices.pw.ts', 'creates invoice'],
          tags: ['@TMA-1'],
          projectName: 'chromium',
          file: 'tests/invoices.pw.ts',
          line: 4,
          column: 1,
          finalStatus: 'passed',
          expectedStatus: 'passed',
          outcome: 'passed',
          attempts: 1,
          durationMs: 120,
          assertionCount: 1,
          errors: [],
          attachments: [],
          outputDir: '/tmp/work/t1',
        },
      ],
    };
    expect(validateManifestDocument(validManifest).ok).toBe(true);
    expect(validateManifestDocument({ ...validManifest, complete: 'yes' }).ok).toBe(false);

    const validEvidence = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      takeproofVersion: '0.1.0',
      generatedAt: '2026-12-27T10:00:05.000Z',
      testId: 't1',
      title: 'creates invoice',
      titlePath: ['invoices.pw.ts', 'creates invoice'],
      tags: ['@TMA-1'],
      tickets: ['TMA-1'],
      projectName: 'chromium',
      file: 'tests/invoices.pw.ts',
      line: 4,
      outcome: 'passed',
      attempts: 1,
      durationMs: 120,
      assertionCount: 1,
      warnings: [],
      images: [],
      videos: [],
      totalBytes: 0,
    };
    expect(validateEvidenceDocument(validEvidence).ok).toBe(true);
    expect(validateEvidenceDocument({ ...validEvidence, outcome: 'bogus' }).ok).toBe(false);

    const validSession = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      id: 'sess-1',
      name: 'admin',
      projectPath: '/tmp/proj',
      origin: 'http://127.0.0.1:3000',
      loginUrl: 'http://127.0.0.1:3000/login',
      confirmUrl: 'http://127.0.0.1:3000/dashboard',
      createdAt: '2026-12-27T10:00:00.000Z',
      expiresAt: '2026-12-27T22:00:00.000Z',
      hasSessionStorage: true,
    };
    expect(validateSessionInfo(validSession).ok).toBe(true);
    expect(validateSessionInfo({ ...validSession, cookies: [] }).ok).toBe(false);
    expect(validateSessionInfo({ ...validSession, sessionStorage: {} }).ok).toBe(false);

    expect(
      validateFingerprintsDocument({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        projectRoot: '/tmp/proj',
        entries: {},
      }).ok,
    ).toBe(true);

    expect(
      validateProposalDocument({
        schemaVersion: CURRENT_SCHEMA_VERSION,
        id: 'prop-1',
        createdAt: '2026-12-27T10:00:00.000Z',
        projectRoot: '/tmp/proj',
        testId: 't1',
        testTitle: 'creates invoice',
        filePath: 'pages/invoice.page.ts',
        fileHash: 'abc',
        line: 10,
        column: 5,
        oldExpression: "this.page.locator('#save-btn')",
        newExpression: "this.page.getByRole('button', { name: 'Store invoice' })",
        diff: '- old\n+ new',
        diffHash: 'def',
        confidence: 'high',
        score: 92,
        reasons: [],
        alternatives: [],
        affectedTests: ['t1'],
        usedInAssertion: false,
        requiresConfirmation: false,
        editable: true,
        status: 'pending',
      }).ok,
    ).toBe(true);
  });

  it('rejects an unknown schema version', () => {
    expect(() => validateSettingsDocument({ schemaVersion: 99, settings: {} })).toThrowError(
      TakeproofError,
    );
    try {
      validateManifestDocument({ schemaVersion: 2 });
    } catch (err) {
      expect(err).toBeInstanceOf(TakeproofError);
      expect((err as TakeproofError).code).toBe('UNKNOWN_SCHEMA_VERSION');
    }
    expect(() => validateEvidenceDocument({ schemaVersion: 0 })).toThrowError(TakeproofError);
    expect(() => validateSessionInfo({ schemaVersion: 42 })).toThrowError(TakeproofError);
  });
});
