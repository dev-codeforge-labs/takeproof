import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import {
  TakeproofError,
  validateProposalDocument,
  type ProposalDocument,
} from '@takeproof/contracts';
import { resolveDataLocations, type DataLocations } from '../paths.js';

export class ProposalStore {
  readonly proposalsDir: string;

  constructor(locations: DataLocations = resolveDataLocations()) {
    this.proposalsDir = join(locations.dataDir, 'proposals');
  }

  private filePath(id: string): string {
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '');
    return join(this.proposalsDir, `${safeId}.json`);
  }

  save(doc: ProposalDocument): ProposalDocument {
    mkdirSync(this.proposalsDir, { recursive: true });
    const target = this.filePath(doc.id);
    const tmp = `${target}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
    renameSync(tmp, target);
    return doc;
  }

  get(id: string): ProposalDocument {
    const target = this.filePath(id);
    if (!existsSync(target)) {
      throw new TakeproofError('REPAIR_PROPOSAL_NOT_FOUND', { id });
    }
    const parsed = JSON.parse(readFileSync(target, 'utf8')) as unknown;
    const validation = validateProposalDocument(parsed, target);
    if (!validation.ok || !validation.value) {
      throw new TakeproofError('INVALID_SCHEMA', { file: target, reason: 'invalid proposal' });
    }
    return validation.value;
  }

  list(projectRoot?: string): ProposalDocument[] {
    if (!existsSync(this.proposalsDir)) return [];
    const results: ProposalDocument[] = [];
    for (const entry of readdirSync(this.proposalsDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const full = join(this.proposalsDir, entry.name);
      try {
        const parsed = JSON.parse(readFileSync(full, 'utf8')) as unknown;
        const validation = validateProposalDocument(parsed, full);
        if (validation.ok && validation.value) {
          if (!projectRoot || validation.value.projectRoot === projectRoot) {
            results.push(validation.value);
          }
        }
      } catch {
        // Skip corrupt proposal file
      }
    }
    return results.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  discard(id: string): ProposalDocument {
    const doc = this.get(id);
    const updated: ProposalDocument = { ...doc, status: 'discarded' };
    this.save(updated);
    return updated;
  }

  remove(id: string): void {
    const target = this.filePath(id);
    if (existsSync(target)) {
      unlinkSync(target);
    }
  }
}

/**
 * Checks whether a locator created on `line` (or the variable/property storing it)
 * is also referenced inside an `expect(...)` assertion in `sourceText` or in any importing test file (SPEC 8.4, P5.S4).
 */
export function detectSharedAssertionUsage(
  sourceText: string,
  line: number,
  relatedSources: readonly string[] = [],
): boolean {
  const lines = sourceText.split(/\r?\n/);
  const targetLine = lines[line - 1] ?? '';

  // Direct expect(page.locator(...))
  if (/\bexpect\s*\(/.test(targetLine)) {
    return true;
  }

  // Variable or class property assigned on this line: e.g. `const btn = page.locator(...)` or `this.saveButton = this.page.locator(...)`
  const varMatch = /\b(?:const|let|var)\s+([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=/.exec(targetLine);
  const propMatch = /\bthis\.([a-zA-Z_$][a-zA-Z0-9_$]*)\s*=/.exec(targetLine);
  const ident = varMatch?.[1] ?? propMatch?.[1];
  if (!ident) return false;

  const expectIdentRe = new RegExp(`\\bexpect\\s*\\([^)]*\\b${ident}\\b`);
  for (const text of [sourceText, ...relatedSources]) {
    if (expectIdentRe.test(text)) {
      return true;
    }
  }
  return false;
}

/**
 * Finds all project source files that directly or indirectly import `targetRelFile` (SPEC 8.4).
 */
export function findImportingProjectFiles(projectRoot: string, targetRelFile: string): string[] {
  const allFiles: string[] = [];
  const walk = (dir: string) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) {
        continue;
      }
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (/\.(ts|js|mts|mjs|cts|cjs)$/i.test(entry.name)) {
        allFiles.push(full);
      }
    }
  };
  walk(projectRoot);

  const normalizeKey = (p: string) =>
    p
      .replace(/\\/g, '/')
      .replace(/\.(ts|js|mts|mjs|cts|cjs)$/i, '')
      .toLowerCase();

  const targetFull = join(projectRoot, targetRelFile);
  const targetKeys = new Set<string>([normalizeKey(targetFull)]);
  const importRe = /(?:from|require\s*\()\s*['"](\.[^'"]+)['"]/g;

  let changed = true;
  while (changed) {
    changed = false;
    for (const file of allFiles) {
      const fileKey = normalizeKey(file);
      if (targetKeys.has(fileKey)) continue;
      const content = readFileSync(file, 'utf8');
      for (const m of content.matchAll(importRe)) {
        const spec = m[1] ?? '';
        const resolved = join(dirname(file), spec);
        if (targetKeys.has(normalizeKey(resolved))) {
          targetKeys.add(fileKey);
          changed = true;
          break;
        }
      }
    }
  }

  return allFiles.filter((f) => targetKeys.has(normalizeKey(f)));
}
