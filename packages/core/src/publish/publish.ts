import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { basename, extname, join, parse, relative, resolve } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  TAKEPROOF_VERSION,
  TakeproofError,
  isPublishableOutcome,
  type DiagnosisResult,
  type EvidenceDocument,
  type EvidenceMediaFile,
  type EvidenceWarningCode,
  type ManifestDocument,
  type ManifestTestEntry,
} from '@takeproof/contracts';
import {
  computeTestFolderNames,
  sanitizeTicketFolderName,
  slugifyName,
  withCollisionHash,
} from './naming.js';
import { detectTicketsForTest, fullTitleOf } from './ticket.js';

export const EVIDENCE_MARKER_FILE = 'evidence.json';
export const FAILED_SUBDIR = '_failed';
export const PREVIOUS_SUBDIR = '_previous';

export interface CompressedVideoRef {
  sourcePath: string;
  outputPath: string;
  contentType: string;
  sizeBytes: number;
  warnings: EvidenceWarningCode[];
}

export interface PublishHooks {
  /**
   * Optional test hook invoked at each atomic swap step to verify crash-safety.
   */
  onStep?: (step: 'staged' | 'backup-old' | 'moved-new' | 'cleaned-backup') => void;
}

export interface PublishOptions {
  manifest: ManifestDocument;
  outputDir: string;
  projectRoot: string;
  ticketPattern?: string;
  generatedAt: string;
  compressedVideos?: ReadonlyMap<string, CompressedVideoRef>;
  diagnoses?: ReadonlyMap<string, DiagnosisResult>;
  runId: string;
  hooks?: PublishHooks;
}

export interface PublishedTicketSummary {
  ticket: string;
  ticketDir: string;
  passedCount: number;
  failedCount: number;
  entries: { folder: string; evidence: EvidenceDocument; isFailed: boolean }[];
}

export interface PublishResult {
  outputDir: string;
  tickets: PublishedTicketSummary[];
  warnings: string[];
}

function normalizeForCompare(p: string): string {
  const resolved = resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Refuses dangerous delivery folders: drive root, equal to projectRoot, or containing projectRoot (P2.S2, R4).
 */
export function assertSafeDeliveryFolder(outputDir: string, projectRoot: string): void {
  const resolvedOut = resolve(outputDir);
  const parsed = parse(resolvedOut);
  if (resolvedOut === parsed.root) {
    throw new TakeproofError('DANGEROUS_OUTPUT_DIR', { path: resolvedOut });
  }

  const normOut = normalizeForCompare(resolvedOut);
  const normProj = normalizeForCompare(projectRoot);
  if (normOut === normProj) {
    throw new TakeproofError('DANGEROUS_OUTPUT_DIR', { path: resolvedOut });
  }

  // Output folder contains the target project
  const relProjFromOut = relative(normOut, normProj);
  if (relProjFromOut && !relProjFromOut.startsWith('..') && !parse(relProjFromOut).root) {
    throw new TakeproofError('DANGEROUS_OUTPUT_DIR', { path: resolvedOut });
  }
}

function hasTakeproofMarker(folder: string): boolean {
  if (!existsSync(folder)) return false;
  const stat = lstatSync(folder);
  if (stat.isSymbolicLink() || !stat.isDirectory()) return false;
  return existsSync(join(folder, EVIDENCE_MARKER_FILE));
}

function isSymlink(p: string): boolean {
  try {
    return lstatSync(p).isSymbolicLink();
  } catch {
    return false;
  }
}

/**
 * Atomically exchanges `stagingDir` into `targetDir`, never touching unmarked folders or symlinks (R5).
 */
function atomicReplaceMarkedFolder(
  stagingDir: string,
  targetDir: string,
  runId: string,
  hooks?: PublishHooks,
): void {
  hooks?.onStep?.('staged');

  if (!existsSync(targetDir)) {
    renameSync(stagingDir, targetDir);
    hooks?.onStep?.('moved-new');
    return;
  }

  if (isSymlink(targetDir) || !hasTakeproofMarker(targetDir)) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw new TakeproofError('PUBLISH_FAILED', {
      path: targetDir,
      reason: 'target folder does not carry Takeproof marker',
    });
  }

  const backupDir = `${targetDir}.replacing-${runId}`;
  if (existsSync(backupDir)) {
    rmSync(backupDir, { recursive: true, force: true });
  }

  try {
    renameSync(targetDir, backupDir);
    hooks?.onStep?.('backup-old');
  } catch (err) {
    rmSync(stagingDir, { recursive: true, force: true });
    throw new TakeproofError('PUBLISH_FAILED', {
      path: targetDir,
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    renameSync(stagingDir, targetDir);
    hooks?.onStep?.('moved-new');
  } catch (err) {
    // Restore previous evidence if swap failed
    try {
      renameSync(backupDir, targetDir);
    } catch {
      // Best-effort restore
    }
    rmSync(stagingDir, { recursive: true, force: true });
    throw new TakeproofError('PUBLISH_FAILED', {
      path: targetDir,
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  try {
    rmSync(backupDir, { recursive: true, force: true });
    hooks?.onStep?.('cleaned-backup');
  } catch {
    // Backup removal failure does not invalidate the newly published folder
  }
}

function moveMarkedFolderToPrevious(passedDir: string, previousDir: string, runId: string): void {
  if (!existsSync(passedDir) || isSymlink(passedDir) || !hasTakeproofMarker(passedDir)) {
    return;
  }
  mkdirSync(resolve(previousDir, '..'), { recursive: true });
  if (existsSync(previousDir)) {
    if (isSymlink(previousDir) || !hasTakeproofMarker(previousDir)) {
      return;
    }
    const oldPrev = `${previousDir}.old-${runId}`;
    renameSync(previousDir, oldPrev);
    try {
      renameSync(passedDir, previousDir);
      rmSync(oldPrev, { recursive: true, force: true });
    } catch {
      try {
        renameSync(oldPrev, previousDir);
      } catch {
        // Best-effort restore
      }
    }
  } else {
    renameSync(passedDir, previousDir);
  }
}

/** Name that Playwright gives to the captures it takes by itself at the end of a test. */
const AUTOMATIC_CAPTURE_FILE = /^test-(?:finished|failed)-\d+\.png$/;

interface PublishedFolder {
  section: '' | typeof FAILED_SUBDIR | typeof PREVIOUS_SUBDIR;
  name: string;
  /** Undefined when the marker cannot be read, so that the folder belongs to no known test. */
  testId: string | undefined;
}

function readPublishedFolders(ticketDir: string): PublishedFolder[] {
  const found: PublishedFolder[] = [];
  for (const section of ['', FAILED_SUBDIR, PREVIOUS_SUBDIR] as const) {
    const dir = join(ticketDir, section);
    if (!existsSync(dir)) continue;
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (!item.isDirectory() || isTransientFolder(item.name)) continue;
      const markerPath = join(dir, item.name, EVIDENCE_MARKER_FILE);
      if (!existsSync(markerPath)) continue;
      let testId: string | undefined;
      try {
        testId = (JSON.parse(readFileSync(markerPath, 'utf8')) as EvidenceDocument).testId;
      } catch {
        testId = undefined;
      }
      found.push({ section, name: item.name, testId });
    }
  }
  return found;
}

function isTransientFolder(name: string): boolean {
  return name.startsWith('.staging-') || name.includes('.replacing-') || name.includes('.old-');
}

/**
 * Chooses the folder of a test inside a ticket. A test keeps the folder it already has, and never takes
 * the one of another test, even if that other test is not part of this run (FR-7).
 */
function chooseTestFolder(
  baseName: string,
  testId: string,
  published: readonly PublishedFolder[],
): string {
  const own = published.filter((f) => f.testId === testId);
  const current =
    own.find((f) => f.name === baseName) ??
    own.find((f) => f.section === '') ??
    own.find((f) => f.section === FAILED_SUBDIR) ??
    own[0];
  const name = current?.name ?? baseName;
  const taken = published.some((f) => f.name === name && f.testId !== testId);
  return taken ? withCollisionHash(baseName, testId) : name;
}

function collectImagesAndVideos(
  test: ManifestTestEntry,
  stagingDir: string,
  compressedVideos?: ReadonlyMap<string, CompressedVideoRef>,
): {
  images: EvidenceMediaFile[];
  videos: EvidenceMediaFile[];
  extraWarnings: EvidenceWarningCode[];
} {
  const images: EvidenceMediaFile[] = [];
  const videos: EvidenceMediaFile[] = [];
  const extraWarnings = new Set<EvidenceWarningCode>();
  const copiedSourcePaths = new Set<string>();

  const finalScreenshots: { path: string; contentType: string }[] = [];
  const attachedImages: { path: string; name: string; contentType: string }[] = [];
  const videoAttachments: { path: string; contentType: string }[] = [];

  for (const att of test.attachments) {
    if (!att.path || !existsSync(att.path)) continue;
    const normSrc = normalizeForCompare(att.path);
    if (att.contentType.startsWith('video/')) {
      if (!copiedSourcePaths.has(normSrc)) {
        copiedSourcePaths.add(normSrc);
        videoAttachments.push({ path: att.path, contentType: att.contentType });
      }
    } else if (att.contentType.startsWith('image/')) {
      if (copiedSourcePaths.has(normSrc)) continue;
      copiedSourcePaths.add(normSrc);
      if (att.name === 'screenshot' && AUTOMATIC_CAPTURE_FILE.test(basename(att.path))) {
        finalScreenshots.push({ path: att.path, contentType: att.contentType });
      } else {
        attachedImages.push({ path: att.path, name: att.name, contentType: att.contentType });
      }
    }
  }

  // Also collect PNG files written directly inside test.outputDir (FR-3), avoiding duplicates
  const outputPngs: string[] = [];
  if (test.outputDir && existsSync(test.outputDir)) {
    const entries = readdirSync(test.outputDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    );
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      if (extname(entry.name).toLowerCase() !== '.png') continue;
      const full = join(test.outputDir, entry.name);
      const norm = normalizeForCompare(full);
      if (copiedSourcePaths.has(norm)) continue;
      copiedSourcePaths.add(norm);
      outputPngs.push(full);
    }
  }

  // Write attached images in order: 01-<slug>.png, 02-<slug>.png, ...
  let seq = 1;
  for (const img of attachedImages) {
    const ext = extname(img.path) || (img.contentType === 'image/jpeg' ? '.jpg' : '.png');
    const slug = slugifyName(img.name).slice(0, 40);
    const fileName = `${String(seq).padStart(2, '0')}-${slug}${ext}`;
    const dest = join(stagingDir, fileName);
    copyFileSync(img.path, dest);
    images.push({
      fileName,
      contentType: img.contentType,
      sizeBytes: statSync(dest).size,
      label: img.name,
    });
    seq += 1;
  }

  // Write additional PNG files from test outputDir in sorted order
  for (const pngPath of outputPngs) {
    const base = slugifyName(basename(pngPath, '.png')).slice(0, 40);
    const fileName = `${String(seq).padStart(2, '0')}-${base}.png`;
    const dest = join(stagingDir, fileName);
    copyFileSync(pngPath, dest);
    images.push({
      fileName,
      contentType: 'image/png',
      sizeBytes: statSync(dest).size,
      label: basename(pngPath, '.png'),
    });
    seq += 1;
  }

  // Write final screenshot(s): 99-final.png, 99-final-2.png, ...
  finalScreenshots.forEach((shot, idx) => {
    const ext = extname(shot.path) || '.png';
    const fileName = idx === 0 ? `99-final${ext}` : `99-final-${idx + 1}${ext}`;
    const dest = join(stagingDir, fileName);
    copyFileSync(shot.path, dest);
    images.push({
      fileName,
      contentType: shot.contentType,
      sizeBytes: statSync(dest).size,
      label: 'final',
    });
  });

  // Write video(s): video.mp4 (or video.webm), video-2.mp4 ...
  videoAttachments.forEach((vid, idx) => {
    const compressed = compressedVideos?.get(vid.path);
    const srcPath = compressed ? compressed.outputPath : vid.path;
    const contentType = compressed ? compressed.contentType : vid.contentType;
    const ext = contentType === 'video/mp4' ? '.mp4' : extname(srcPath) || '.webm';
    const fileName = idx === 0 ? `video${ext}` : `video-${idx + 1}${ext}`;
    const dest = join(stagingDir, fileName);
    copyFileSync(srcPath, dest);
    videos.push({
      fileName,
      contentType,
      sizeBytes: statSync(dest).size,
    });
    if (compressed) {
      for (const w of compressed.warnings) {
        extraWarnings.add(w);
      }
    }
  });

  return {
    images,
    videos,
    extraWarnings: Array.from(extraWarnings),
  };
}

export function publishEvidence(options: PublishOptions): PublishResult {
  const resolvedOutput = resolve(options.outputDir);
  assertSafeDeliveryFolder(resolvedOutput, options.projectRoot);
  mkdirSync(resolvedOutput, { recursive: true });

  // Exclude login projects, skipped, and expected-failure from evidence publishing (FR-9, FR-17)
  const relevantTests = options.manifest.tests.filter(
    (t) => !t.isLoginProject && (isPublishableOutcome(t.outcome) || t.outcome === 'failed'),
  );

  const distinctProjects = new Set(
    relevantTests.map((t) => t.projectName).filter((p) => p.length > 0),
  );
  const hasMultipleProjects = distinctProjects.size > 1;

  const folderNames = computeTestFolderNames(
    relevantTests.map((t) => ({
      testId: t.id,
      title: t.title,
      projectName: t.projectName,
    })),
    hasMultipleProjects,
  );

  const touchedTickets = new Set<string>();
  const globalWarnings: string[] = [];
  const publishedByTicket = new Map<string, PublishedFolder[]>();

  for (const test of relevantTests) {
    const tickets = detectTicketsForTest(test.tags, fullTitleOf(test), options.ticketPattern);
    const baseFolderName = folderNames.get(test.id) ?? slugifyName(test.title);
    const isPassed = isPublishableOutcome(test.outcome);

    for (const rawTicket of tickets) {
      const ticketFolder = sanitizeTicketFolderName(rawTicket);
      touchedTickets.add(ticketFolder);

      const ticketDir = join(resolvedOutput, ticketFolder);
      mkdirSync(ticketDir, { recursive: true });

      const targetParent = isPassed ? ticketDir : join(ticketDir, FAILED_SUBDIR);
      mkdirSync(targetParent, { recursive: true });

      let published = publishedByTicket.get(ticketFolder);
      if (!published) {
        published = readPublishedFolders(ticketDir);
        publishedByTicket.set(ticketFolder, published);
      }

      // Check R5: if an unmarked folder exists at target, do NOT touch it; pick hash name + warn
      let chosenFolder = chooseTestFolder(baseFolderName, test.id, published);
      const warnings = new Set<EvidenceWarningCode>();
      if (test.outcome === 'passed-on-retry') warnings.add('passed-on-retry');
      if (isPassed && test.assertionCount === 0) warnings.add('no-assertions');
      if (isPassed && test.ownContextNoVideo) warnings.add('own-context-no-video');

      const candidateTarget = [chosenFolder, baseFolderName]
        .map((name) => join(targetParent, name))
        .find((dir) => existsSync(dir) && !hasTakeproofMarker(dir));
      if (candidateTarget) {
        chosenFolder = withCollisionHash(baseFolderName, test.id);
        warnings.add('folder-collision-protected');
        globalWarnings.push(`Preserved unmarked folder ${candidateTarget}; used ${chosenFolder}`);
      }

      const finalTargetDir = join(targetParent, chosenFolder);
      const stagingDir = join(targetParent, `.staging-${chosenFolder}-${options.runId}`);
      if (existsSync(stagingDir)) {
        rmSync(stagingDir, { recursive: true, force: true });
      }
      mkdirSync(stagingDir, { recursive: true });

      const { images, videos, extraWarnings } = collectImagesAndVideos(
        test,
        stagingDir,
        options.compressedVideos,
      );
      for (const w of extraWarnings) warnings.add(w);

      const totalBytes =
        images.reduce((sum, f) => sum + f.sizeBytes, 0) +
        videos.reduce((sum, f) => sum + f.sizeBytes, 0);

      const diagnosis = !isPassed ? options.diagnoses?.get(test.id) : undefined;

      const evidenceDoc: EvidenceDocument = {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        takeproofVersion: TAKEPROOF_VERSION,
        generatedAt: options.generatedAt,
        testId: test.id,
        title: test.title,
        titlePath: test.titlePath,
        tags: test.tags,
        tickets,
        projectName: test.projectName,
        file: test.file,
        line: test.line,
        outcome: test.outcome,
        attempts: test.attempts,
        durationMs: test.durationMs,
        assertionCount: test.assertionCount,
        warnings: Array.from(warnings),
        images,
        videos,
        ...(diagnosis ? { diagnosis } : {}),
        totalBytes,
      };

      writeFileSync(
        join(stagingDir, EVIDENCE_MARKER_FILE),
        `${JSON.stringify(evidenceDoc, null, 2)}\n`,
        'utf8',
      );

      // Atomic exchange into final location
      atomicReplaceMarkedFolder(stagingDir, finalTargetDir, options.runId, options.hooks);

      // Every other current folder of this test describes an older result, whatever its name is
      const targetSection = isPassed ? '' : FAILED_SUBDIR;
      for (const old of published) {
        if (old.testId !== test.id || old.section === PREVIOUS_SUBDIR) continue;
        if (old.section === targetSection && old.name === chosenFolder) continue;
        const oldDir = join(ticketDir, old.section, old.name);
        if (!isPassed && old.section === '') {
          // D12: evidence of a test that fails now moves to _previous
          moveMarkedFolderToPrevious(
            oldDir,
            join(ticketDir, PREVIOUS_SUBDIR, chosenFolder),
            options.runId,
          );
        } else if (!isSymlink(oldDir) && hasTakeproofMarker(oldDir)) {
          rmSync(oldDir, { recursive: true, force: true });
        }
      }
      publishedByTicket.set(ticketFolder, [
        ...published.filter((f) => f.testId !== test.id || f.section === PREVIOUS_SUBDIR),
        { section: targetSection, name: chosenFolder, testId: test.id },
      ]);
    }
  }

  // Read back published tickets from disk so summaries stay right after partial runs (P2.S4)
  const summaries: PublishedTicketSummary[] = [];
  for (const ticket of Array.from(touchedTickets).sort()) {
    const ticketDir = join(resolvedOutput, ticket);
    summaries.push(readTicketEvidenceFromDisk(ticket, ticketDir));
  }

  return {
    outputDir: resolvedOutput,
    tickets: summaries,
    warnings: globalWarnings,
  };
}

export function readTicketEvidenceFromDisk(
  ticket: string,
  ticketDir: string,
): PublishedTicketSummary {
  const entries: { folder: string; evidence: EvidenceDocument; isFailed: boolean }[] = [];

  if (existsSync(ticketDir)) {
    const readDir = (dir: string, isFailed: boolean) => {
      if (!existsSync(dir)) return;
      const items = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      for (const item of items) {
        if (!item.isDirectory()) continue;
        if (
          item.name === FAILED_SUBDIR ||
          item.name === PREVIOUS_SUBDIR ||
          isTransientFolder(item.name)
        ) {
          continue;
        }
        const markerPath = join(dir, item.name, EVIDENCE_MARKER_FILE);
        if (!existsSync(markerPath)) continue;
        try {
          const doc = JSON.parse(readFileSync(markerPath, 'utf8')) as EvidenceDocument;
          entries.push({ folder: item.name, evidence: doc, isFailed });
        } catch {
          // Ignore unreadable marker
        }
      }
    };

    readDir(ticketDir, false);
    readDir(join(ticketDir, FAILED_SUBDIR), true);
  }

  const passedCount = entries.filter((e) => !e.isFailed).length;
  const failedCount = entries.filter((e) => e.isFailed).length;
  return { ticket, ticketDir, passedCount, failedCount, entries };
}
