import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  CURRENT_SCHEMA_VERSION,
  TAKEPROOF_VERSION,
  type EvidenceDocument,
} from '@takeproof/contracts';
import { writeTicketSummary } from '../../packages/core/dist/summary/index.js';

const SAMPLE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function createTinyMp4(outputPath: string): Promise<boolean> {
  return new Promise((resolveDone) => {
    const child = spawn(
      'ffmpeg',
      [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=blue:s=160x120:d=1:r=12',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        outputPath,
      ],
      { stdio: 'ignore' },
    );
    child.on('error', () => resolveDone(false));
    child.on('close', (code) => resolveDone(code === 0));
  });
}

test('opens from disk, plays the video and makes no external request', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tp-sum-e2e-'));
  const ticketDir = join(dir, 'TMA-102');
  const testFolder = join(ticketDir, 'creates-invoice');
  mkdirSync(testFolder, { recursive: true });

  const externalRequests: string[] = [];
  page.on('request', (req) => {
    const url = req.url();
    if (!url.startsWith('file://') && !url.startsWith('data:')) {
      externalRequests.push(url);
    }
  });

  try {
    writeFileSync(join(testFolder, '99-final.png'), SAMPLE_PNG);
    const mp4Path = join(testFolder, 'video.mp4');
    const hasMp4 = await createTinyMp4(mp4Path);

    const doc: EvidenceDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      takeproofVersion: TAKEPROOF_VERSION,
      generatedAt: '2026-12-27T12:00:00.000Z',
      testId: 't-1',
      title: 'Creates invoice',
      titlePath: ['invoices.pw.ts', 'Creates invoice'],
      tags: ['@TMA-102'],
      tickets: ['TMA-102'],
      projectName: 'chromium',
      file: 'tests/invoices.pw.ts',
      line: 4,
      outcome: 'passed',
      attempts: 1,
      durationMs: 1200,
      assertionCount: 1,
      warnings: [],
      images: [
        {
          fileName: '99-final.png',
          contentType: 'image/png',
          sizeBytes: SAMPLE_PNG.length,
          label: 'final',
        },
      ],
      videos: hasMp4 ? [{ fileName: 'video.mp4', contentType: 'video/mp4', sizeBytes: 2048 }] : [],
      totalBytes: SAMPLE_PNG.length + (hasMp4 ? 2048 : 0),
    };

    const summaryPath = writeTicketSummary({
      summary: {
        ticket: 'TMA-102',
        ticketDir,
        passedCount: 1,
        failedCount: 0,
        entries: [{ folder: 'creates-invoice', evidence: doc, isFailed: false }],
      },
      lang: 'en',
      generatedAt: '2026-12-27T12:00:00.000Z',
    });

    await page.goto(pathToFileURL(summaryPath).href);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('TMA-102');
    await expect(page.locator('img')).toBeVisible();

    if (hasMp4) {
      const video = page.locator('video');
      await expect(video).toBeVisible();
      const canPlay = await video.evaluate(async (el: HTMLVideoElement) => {
        el.muted = true;
        if (el.readyState < 1) {
          await new Promise<void>((res) => {
            el.addEventListener('loadedmetadata', () => res(), { once: true });
            el.load();
          });
        }
        return el.videoWidth > 0 && el.duration > 0;
      });
      expect(canPlay).toBe(true);
    }

    expect(externalRequests).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('has no accessibility violations', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'tp-sum-a11y-'));
  const ticketDir = join(dir, 'TMA-102');
  const testFolder = join(ticketDir, 'creates-invoice');
  mkdirSync(testFolder, { recursive: true });

  try {
    writeFileSync(join(testFolder, '99-final.png'), SAMPLE_PNG);
    const doc: EvidenceDocument = {
      schemaVersion: CURRENT_SCHEMA_VERSION,
      takeproofVersion: TAKEPROOF_VERSION,
      generatedAt: '2026-12-27T12:00:00.000Z',
      testId: 't-1',
      title: 'Creates invoice',
      titlePath: ['invoices.pw.ts', 'Creates invoice'],
      tags: ['@TMA-102'],
      tickets: ['TMA-102'],
      projectName: 'chromium',
      file: 'tests/invoices.pw.ts',
      line: 4,
      outcome: 'passed',
      attempts: 1,
      durationMs: 1200,
      assertionCount: 1,
      warnings: ['passed-on-retry'],
      images: [
        {
          fileName: '99-final.png',
          contentType: 'image/png',
          sizeBytes: SAMPLE_PNG.length,
          label: 'final',
        },
      ],
      videos: [],
      totalBytes: SAMPLE_PNG.length,
    };

    const summaryPath = writeTicketSummary({
      summary: {
        ticket: 'TMA-102',
        ticketDir,
        passedCount: 1,
        failedCount: 0,
        entries: [{ folder: 'creates-invoice', evidence: doc, isFailed: false }],
      },
      lang: 'en',
      generatedAt: '2026-12-27T12:00:00.000Z',
    });

    await page.goto(pathToFileURL(summaryPath).href);
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
      .analyze();
    expect(results.violations).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
