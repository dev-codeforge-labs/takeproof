import {
  createReadStream,
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from 'node:fs';
import { join, parse, relative, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import * as archiverModule from 'archiver';
import { TakeproofError, type EvidenceDocument } from '@takeproof/contracts';

interface ZipArchiveStream extends Readable {
  append(source: Readable | Buffer, data: { name: string }): this;
  finalize(): Promise<void>;
}

const { ZipArchive } = archiverModule as unknown as {
  ZipArchive: new (options?: { zlib?: { level?: number } }) => ZipArchiveStream;
};
import {
  EVIDENCE_MARKER_FILE,
  FAILED_SUBDIR,
  PREVIOUS_SUBDIR,
  readTicketEvidenceFromDisk,
  withoutFailedMedia,
  type PublishedTicketSummary,
} from '@takeproof/core';

function normalizePathCompare(p: string): string {
  const r = resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

export function isPathInsideRoot(rootDir: string, candidatePath: string): boolean {
  const realRoot = realpathSync(rootDir);
  const realCand = realpathSync(candidatePath);
  const normRoot = normalizePathCompare(realRoot);
  const normCand = normalizePathCompare(realCand);
  if (normRoot === normCand) return true;
  const rel = relative(normRoot, normCand);
  return Boolean(rel && !rel.startsWith('..') && !parse(rel).root);
}

export function assertRegisteredOutputDir(
  outputDir: string,
  registeredDirs: ReadonlySet<string>,
): string {
  const resolved = resolve(outputDir);
  if (!registeredDirs.has(normalizePathCompare(resolved)) || !existsSync(resolved)) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: outputDir });
  }
  return resolved;
}

export function listEvidenceTickets(
  outputDir: string,
  registeredDirs: ReadonlySet<string>,
): PublishedTicketSummary[] {
  const resolved = assertRegisteredOutputDir(outputDir, registeredDirs);
  const summaries: PublishedTicketSummary[] = [];
  const entries = readdirSync(resolved, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const ticketDir = join(resolved, entry.name);
    if (lstatSync(ticketDir).isSymbolicLink()) continue;
    const summary = readTicketEvidenceFromDisk(entry.name, ticketDir);
    if (summary.entries.length > 0 || existsSync(join(ticketDir, 'summary.html'))) {
      summaries.push(summary);
    }
  }
  return summaries;
}

function assertSafeSegment(segment: string, rawLabel: string): void {
  if (
    !segment ||
    segment === '.' ||
    segment === '..' ||
    segment.includes('/') ||
    segment.includes('\\') ||
    segment.includes('\0')
  ) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: rawLabel });
  }
}

export interface ResolvedEvidenceFile {
  fullPath: string;
  contentType: string;
  sizeBytes: number;
  isSummaryHtml: boolean;
}

/**
 * Resolves an evidence media file strictly from `evidence.json` (or `summary.html`),
 * rejecting free paths, traversal, unregistered folders, and escaping symlinks (SPEC 9, P4.S3).
 */
export function resolveEvidenceFile(params: {
  outputDir: string;
  ticket: string;
  testFolder?: string;
  fileName: string;
  failed?: boolean;
  registeredDirs: ReadonlySet<string>;
}): ResolvedEvidenceFile {
  const rootDir = assertRegisteredOutputDir(params.outputDir, params.registeredDirs);
  assertSafeSegment(params.ticket, params.ticket);
  assertSafeSegment(params.fileName, params.fileName);

  const ticketDir = join(rootDir, params.ticket);
  if (!existsSync(ticketDir) || !isPathInsideRoot(rootDir, ticketDir)) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: params.ticket });
  }

  if (params.fileName === 'summary.html' && !params.testFolder) {
    const summaryPath = join(ticketDir, 'summary.html');
    if (!existsSync(summaryPath)) {
      throw new TakeproofError('EVIDENCE_NOT_FOUND', { path: params.fileName });
    }
    if (!isPathInsideRoot(rootDir, summaryPath)) {
      throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: params.fileName });
    }
    return {
      fullPath: realpathSync(summaryPath),
      contentType: 'text/html; charset=utf-8',
      sizeBytes: statSync(summaryPath).size,
      isSummaryHtml: true,
    };
  }

  if (!params.testFolder) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: params.fileName });
  }
  assertSafeSegment(params.testFolder, params.testFolder);

  const testDir = params.failed
    ? join(ticketDir, FAILED_SUBDIR, params.testFolder)
    : join(ticketDir, params.testFolder);

  const markerPath = join(testDir, EVIDENCE_MARKER_FILE);
  if (!existsSync(markerPath) || !isPathInsideRoot(rootDir, markerPath)) {
    throw new TakeproofError('EVIDENCE_NOT_FOUND', { path: params.testFolder });
  }

  const evidence = JSON.parse(readFileSync(markerPath, 'utf8')) as EvidenceDocument;
  const mediaEntry =
    evidence.images.find((i) => i.fileName === params.fileName) ??
    evidence.videos.find((v) => v.fileName === params.fileName);

  if (!mediaEntry) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: params.fileName });
  }

  const filePath = join(testDir, mediaEntry.fileName);
  if (!existsSync(filePath)) {
    throw new TakeproofError('EVIDENCE_NOT_FOUND', { path: mediaEntry.fileName });
  }
  if (!isPathInsideRoot(rootDir, filePath)) {
    throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: mediaEntry.fileName });
  }

  return {
    fullPath: realpathSync(filePath),
    contentType: mediaEntry.contentType,
    sizeBytes: statSync(filePath).size,
    isSummaryHtml: false,
  };
}

/**
 * Creates a streaming ZIP archive of a ticket folder containing ONLY passed evidence and summary.html,
 * strictly excluding `_failed` and `_previous` (SPEC 6, P4.S3).
 */
export function createTicketZipStream(params: {
  outputDir: string;
  ticket: string;
  registeredDirs: ReadonlySet<string>;
}): Readable {
  const rootDir = assertRegisteredOutputDir(params.outputDir, params.registeredDirs);
  assertSafeSegment(params.ticket, params.ticket);

  const ticketDir = join(rootDir, params.ticket);
  if (!existsSync(ticketDir) || !isPathInsideRoot(rootDir, ticketDir)) {
    throw new TakeproofError('EVIDENCE_NOT_FOUND', { path: params.ticket });
  }

  const archive = new ZipArchive({ zlib: { level: 6 } });

  const summaryPath = join(ticketDir, 'summary.html');
  if (existsSync(summaryPath) && isPathInsideRoot(rootDir, summaryPath)) {
    const summary = withoutFailedMedia(readFileSync(summaryPath, 'utf8'));
    archive.append(Buffer.from(summary, 'utf8'), { name: 'summary.html' });
  }

  const entries = readdirSync(ticketDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (
      entry.name === FAILED_SUBDIR ||
      entry.name === PREVIOUS_SUBDIR ||
      entry.name.startsWith('.staging-') ||
      entry.name.includes('.replacing-')
    ) {
      continue;
    }
    const testDir = join(ticketDir, entry.name);
    if (!isPathInsideRoot(rootDir, testDir)) continue;
    const markerPath = join(testDir, EVIDENCE_MARKER_FILE);
    if (!existsSync(markerPath) || !isPathInsideRoot(rootDir, markerPath)) continue;

    const evidence = JSON.parse(readFileSync(markerPath, 'utf8')) as EvidenceDocument;
    if (evidence.outcome !== 'passed' && evidence.outcome !== 'passed-on-retry') {
      continue;
    }

    archive.append(createReadStream(markerPath), {
      name: `${entry.name}/${EVIDENCE_MARKER_FILE}`,
    });

    for (const media of [...evidence.images, ...evidence.videos]) {
      const mediaPath = join(testDir, media.fileName);
      if (existsSync(mediaPath) && isPathInsideRoot(rootDir, mediaPath)) {
        archive.append(createReadStream(mediaPath), {
          name: `${entry.name}/${media.fileName}`,
        });
      }
    }
  }

  void archive.finalize();
  return archive;
}
