import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  validateFingerprintsDocument,
  type ElementDescriptor,
  type ElementFingerprint,
  type FingerprintsDocument,
} from '@takeproof/contracts';
import { resolveDataLocations, type DataLocations } from '../paths.js';

export function buildFingerprintKey(params: {
  testId: string;
  file: string;
  selectorText: string;
  order: number;
}): string {
  // Key intentionally uses selectorText instead of line number so moving lines preserves the fingerprint (P5.S2).
  return createHash('sha256')
    .update(`${params.testId}\0${params.file}\0${params.selectorText}\0${params.order}`)
    .digest('hex')
    .slice(0, 24);
}

export function getFingerprintsFilePath(
  projectRoot: string,
  locations: DataLocations = resolveDataLocations(),
): string {
  const hash = createHash('sha256')
    .update(resolve(projectRoot).toLowerCase())
    .digest('hex')
    .slice(0, 24);
  return join(locations.dataDir, 'fingerprints', `${hash}.json`);
}

function sanitizeElementDescriptor(el: ElementDescriptor): ElementDescriptor {
  return {
    role: String(el.role ?? ''),
    accessibleName: String(el.accessibleName ?? '').slice(0, 80),
    label: String(el.label ?? '').slice(0, 80),
    placeholder: String(el.placeholder ?? '').slice(0, 80),
    title: String(el.title ?? '').slice(0, 80),
    testId: String(el.testId ?? ''),
    id: String(el.id ?? ''),
    tag: String(el.tag ?? ''),
    stableClasses: Array.isArray(el.stableClasses) ? el.stableClasses.map(String) : [],
    visibleText: String(el.visibleText ?? '').slice(0, 80),
    container: String(el.container ?? '').slice(0, 80),
    positionAmongEquals: Number(el.positionAmongEquals ?? 0),
    normalizedLocator: String(el.normalizedLocator ?? ''),
    ...(el.framePath ? { framePath: el.framePath } : {}),
    ...(el.inShadowRoot ? { inShadowRoot: true } : {}),
    ...(el.actionableFor ? { actionableFor: el.actionableFor } : {}),
  };
}

export class FingerprintStore {
  private readonly filePath: string;
  private readonly projectRoot: string;

  constructor(projectRoot: string, locations: DataLocations = resolveDataLocations()) {
    this.projectRoot = resolve(projectRoot);
    this.filePath = getFingerprintsFilePath(this.projectRoot, locations);
  }

  getPath(): string {
    return this.filePath;
  }

  load(): FingerprintsDocument {
    if (!existsSync(this.filePath)) {
      return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        projectRoot: this.projectRoot,
        entries: {},
      };
    }
    const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as unknown;
    const validation = validateFingerprintsDocument(parsed, this.filePath);
    if (!validation.ok || !validation.value) {
      return {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        projectRoot: this.projectRoot,
        entries: {},
      };
    }
    return validation.value;
  }

  save(doc: FingerprintsDocument): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    renameSync(tmp, this.filePath);
  }

  upsertMany(
    records: readonly {
      testId: string;
      file: string;
      line: number;
      selectorText: string;
      action: string;
      order: number;
      element: ElementDescriptor;
    }[],
    updatedAt: string,
  ): FingerprintsDocument {
    const doc = this.load();

    for (const rec of records) {
      const key = buildFingerprintKey(rec);
      // If an older entry exists for the same (testId, file, order) with a DIFFERENT selectorText, replace it
      for (const [existingKey, existing] of Object.entries(doc.entries)) {
        if (
          existingKey !== key &&
          existing.testId === rec.testId &&
          existing.file === rec.file &&
          existing.order === rec.order &&
          existing.selectorText !== rec.selectorText
        ) {
          delete doc.entries[existingKey];
        }
      }

      const entry: ElementFingerprint = {
        key,
        projectRoot: this.projectRoot,
        testId: rec.testId,
        file: rec.file,
        line: rec.line,
        selectorText: rec.selectorText,
        action: rec.action,
        order: rec.order,
        element: sanitizeElementDescriptor(rec.element),
        updatedAt,
      };
      doc.entries[key] = entry;
    }

    this.save(doc);
    return doc;
  }

  findForFailure(params: {
    file: string;
    line: number;
    selectorText?: string;
    testId?: string;
  }): ElementFingerprint | undefined {
    const doc = this.load();
    const values = Object.values(doc.entries);
    // 1. Exact match on file + selectorText (survives line shifts!)
    if (params.selectorText) {
      const bySelector = values.find(
        (e) =>
          e.file === params.file &&
          e.selectorText === params.selectorText &&
          (!params.testId || e.testId === params.testId),
      );
      if (bySelector) return bySelector;
      const anyTestBySelector = values.find(
        (e) => e.file === params.file && e.selectorText === params.selectorText,
      );
      if (anyTestBySelector) return anyTestBySelector;
    }
    // 2. Fallback to file + line
    return values.find((e) => e.file === params.file && e.line === params.line);
  }
}
