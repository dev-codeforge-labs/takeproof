import { createHash } from 'node:crypto';

const WINDOWS_RESERVED_NAMES = new Set([
  'con',
  'prn',
  'aux',
  'nul',
  'com1',
  'com2',
  'com3',
  'com4',
  'com5',
  'com6',
  'com7',
  'com8',
  'com9',
  'lpt1',
  'lpt2',
  'lpt3',
  'lpt4',
  'lpt5',
  'lpt6',
  'lpt7',
  'lpt8',
  'lpt9',
]);

export const MAX_FOLDER_NAME_LENGTH = 60;

export function shortHash(input: string): string {
  return createHash('sha1').update(input).digest('hex').slice(0, 8);
}

/**
 * Turns arbitrary text into a safe, lowercase, accent-free slug for folder/file names (SPEC 6, NFR-2).
 */
export function slugifyName(raw: string): string {
  const withoutAccents = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const slug = withoutAccents
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/\.+$/g, '');
  return slug || 'test';
}

export function isWindowsReservedName(name: string): boolean {
  const base = name.split('.')[0]?.toLowerCase() ?? '';
  return WINDOWS_RESERVED_NAMES.has(base);
}

export interface FolderNamingItem {
  testId: string;
  title: string;
  projectName: string;
}

/**
 * Computes deterministic, order-independent folder names per SPEC 6 and NFR-2/NFR-11.
 * - Lowercase, no accents, at most 60 chars.
 * - Adds short hash of testId when: truncated, Windows reserved name, trailing dot/space, or collision.
 * - Includes project name when several Playwright projects are present.
 */
export function computeTestFolderNames(
  items: readonly FolderNamingItem[],
  hasMultipleProjects: boolean,
): Map<string, string> {
  // Compute preliminary base names independent of input ordering
  const candidates = items.map((item) => {
    const rawBase =
      hasMultipleProjects && item.projectName ? `${item.projectName} ${item.title}` : item.title;
    const slug = slugifyName(rawBase);
    const hadTrailingDotOrSpace = /[\s.]+$/.test(rawBase.trimEnd()) || /\.$/.test(rawBase);
    const truncated = slug.length > MAX_FOLDER_NAME_LENGTH;
    const reserved = isWindowsReservedName(slug);
    const hash = shortHash(item.testId);
    const needsHashImmediately = truncated || reserved || hadTrailingDotOrSpace;
    const baseKey = truncated ? slug.slice(0, MAX_FOLDER_NAME_LENGTH) : slug;
    return {
      testId: item.testId,
      slug,
      baseKey,
      hash,
      needsHashImmediately,
    };
  });

  // Count collisions on baseKey across all items (order-independent)
  const counts = new Map<string, number>();
  for (const c of candidates) {
    counts.set(c.baseKey, (counts.get(c.baseKey) ?? 0) + 1);
  }

  const result = new Map<string, string>();
  for (const c of candidates) {
    const collides = (counts.get(c.baseKey) ?? 0) > 1;
    if (c.needsHashImmediately || collides) {
      const prefixMax = MAX_FOLDER_NAME_LENGTH - 1 - c.hash.length;
      const prefix = c.slug.slice(0, prefixMax).replace(/-+$/g, '') || 'test';
      result.set(c.testId, `${prefix}-${c.hash}`);
    } else {
      result.set(c.testId, c.baseKey);
    }
  }
  return result;
}

export function withCollisionHash(baseName: string, testId: string): string {
  const hash = shortHash(testId);
  const prefixMax = MAX_FOLDER_NAME_LENGTH - 1 - hash.length;
  const prefix = baseName.slice(0, prefixMax).replace(/-+$/g, '') || 'test';
  return `${prefix}-${hash}`;
}

export function sanitizeTicketFolderName(ticket: string): string {
  const clean = ticket.replace(/[<>:"/\\|?*]+/g, '_').replace(/[. ]+$/g, '');
  if (!clean || isWindowsReservedName(clean)) {
    return `${clean || 'ticket'}-${shortHash(ticket)}`;
  }
  return clean;
}
