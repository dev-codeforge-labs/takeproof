import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  SUPPORTED_LANGUAGES,
  TAKEPROOF_VERSION,
  type EvidenceDocument,
  type LanguageCode,
} from '@takeproof/contracts';
import type { PublishedTicketSummary } from '../publish/publish.js';
import { renderSummaryHtml } from './index.js';

const GOLDEN_DIR = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../tests/golden/summary',
);

const FIXED_DATE = '2026-12-27T12:00:00.000Z';

function buildSampleSummary(): PublishedTicketSummary {
  const passedDoc: EvidenceDocument = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    takeproofVersion: TAKEPROOF_VERSION,
    generatedAt: FIXED_DATE,
    testId: 't-1',
    title: 'Creates invoice',
    titlePath: ['invoices.pw.ts', 'Creates invoice'],
    tags: ['@TMA-102'],
    tickets: ['TMA-102'],
    projectName: 'chromium',
    file: 'tests/invoices.pw.ts',
    line: 4,
    outcome: 'passed-on-retry',
    attempts: 2,
    durationMs: 1450,
    assertionCount: 1,
    warnings: ['passed-on-retry'],
    images: [
      { fileName: '01-step.png', contentType: 'image/png', sizeBytes: 1024, label: 'Step 1' },
      { fileName: '99-final.png', contentType: 'image/png', sizeBytes: 2048, label: 'final' },
    ],
    videos: [{ fileName: 'video.mp4', contentType: 'video/mp4', sizeBytes: 4096 }],
    totalBytes: 7168,
  };

  const failedDoc: EvidenceDocument = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    takeproofVersion: TAKEPROOF_VERSION,
    generatedAt: FIXED_DATE,
    testId: 't-2',
    title: 'Deletes invoice',
    titlePath: ['invoices.pw.ts', 'Deletes invoice'],
    tags: ['@TMA-102'],
    tickets: ['TMA-102'],
    projectName: 'chromium',
    file: 'tests/invoices.pw.ts',
    line: 18,
    outcome: 'failed',
    attempts: 1,
    durationMs: 900,
    assertionCount: 0,
    warnings: [],
    images: [
      { fileName: '99-final.png', contentType: 'image/png', sizeBytes: 1024, label: 'final' },
    ],
    videos: [],
    diagnosis: {
      code: 'not-found',
      selector: "locator('#missing-btn')",
      file: 'tests/invoices.pw.ts',
      line: 20,
      fromAssertion: false,
      originalMessage: "TimeoutError: waiting for locator('#missing-btn')",
    },
    totalBytes: 1024,
  };

  return {
    ticket: 'TMA-102',
    ticketDir: '/ignored-by-renderer/TMA-102',
    passedCount: 1,
    failedCount: 1,
    entries: [
      { folder: 'creates-invoice', evidence: passedDoc, isFailed: false },
      { folder: 'deletes-invoice', evidence: failedDoc, isFailed: true },
    ],
  };
}

describe('evidence summary', () => {
  it('golden file in each language', () => {
    const sample = buildSampleSummary();
    mkdirSync(GOLDEN_DIR, { recursive: true });

    for (const lang of SUPPORTED_LANGUAGES as readonly LanguageCode[]) {
      const html = renderSummaryHtml({
        summary: sample,
        lang,
        generatedAt: FIXED_DATE,
        skippedCount: 1,
        expectedFailureCount: 0,
      });

      // Deterministic across repeated runs
      const htmlAgain = renderSummaryHtml({
        summary: sample,
        lang,
        generatedAt: FIXED_DATE,
        skippedCount: 1,
        expectedFailureCount: 0,
      });
      expect(html).toBe(htmlAgain);

      const goldenPath = join(GOLDEN_DIR, `${lang}.html`);
      if (!existsSync(goldenPath)) {
        writeFileSync(goldenPath, html, 'utf8');
      }
      const expected = readFileSync(goldenPath, 'utf8');
      expect(html).toBe(expected);
    }
  });

  it('escapes titles, errors and file names', () => {
    const xssDoc: EvidenceDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      takeproofVersion: TAKEPROOF_VERSION,
      generatedAt: FIXED_DATE,
      testId: 'xss-1',
      title: '<script>alert("title")</script>',
      titlePath: ['<img src=x onerror=alert(1)>'],
      tags: [],
      tickets: ['TMA-XSS'],
      projectName: '<b>proj</b>',
      file: 'tests/<bad>.pw.ts',
      line: 1,
      outcome: 'failed',
      attempts: 1,
      durationMs: 10,
      assertionCount: 0,
      warnings: [],
      images: [
        {
          fileName: '01-shot.png',
          contentType: 'image/png',
          sizeBytes: 10,
          label: '"><script>alert(2)</script>',
        },
      ],
      videos: [],
      diagnosis: {
        code: 'unknown',
        fromAssertion: false,
        originalMessage: '<svg onload=alert(3)>',
      },
      totalBytes: 10,
    };

    const html = renderSummaryHtml({
      summary: {
        ticket: 'TMA-XSS',
        ticketDir: '/tmp/TMA-XSS',
        passedCount: 0,
        failedCount: 1,
        entries: [{ folder: 'xss', evidence: xssDoc, isFailed: true }],
      },
      lang: 'en',
      generatedAt: FIXED_DATE,
    });

    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<svg onload=');
    expect(html).toContain('&lt;script&gt;alert(&quot;title&quot;)&lt;/script&gt;');
    expect(html).toContain('&lt;svg onload=alert(3)&gt;');
  });

  it('contains no absolute path and no external address', () => {
    const html = renderSummaryHtml({
      summary: buildSampleSummary(),
      lang: 'en',
      generatedAt: FIXED_DATE,
    });

    expect(html).not.toContain('/ignored-by-renderer');
    expect(html).not.toMatch(/https?:\/\//i);
    expect(html).not.toMatch(/[A-Za-z]:\\/);
    expect(html).not.toContain('<script');
  });
});
