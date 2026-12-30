import { relative, resolve } from 'node:path';
import { DEFAULT_SETTINGS, type DiscoveredTest, type TestIdentity } from '@takeproof/contracts';

export function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function normalizePosixPath(value: string): string {
  return value.replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Extracts ticket identifiers per FR-5:
 * First checks every match in tags; if none in tags, checks full title.
 */
export function extractTickets(
  tags: readonly string[],
  fullTitle: string,
  ticketPattern: string = DEFAULT_SETTINGS.ticketPattern,
): string[] {
  const regex = new RegExp(ticketPattern, 'g');
  const fromTags = new Set<string>();
  for (const tag of tags) {
    for (const match of tag.matchAll(regex)) {
      if (match[0]) fromTags.add(match[0]);
    }
  }
  if (fromTags.size > 0) {
    return Array.from(fromTags);
  }
  const fromTitle = new Set<string>();
  for (const match of fullTitle.matchAll(regex)) {
    if (match[0]) fromTitle.add(match[0]);
  }
  return Array.from(fromTitle);
}

function identityKey(test: TestIdentity): string {
  return JSON.stringify([test.projectName, normalizePosixPath(test.file), test.titlePath]);
}

export interface TestFilter {
  folder?: string;
  projectRoot?: string;
  grep?: string;
  ticket?: string;
  project?: string;
  selectedTestIds?: readonly string[];
  exactTests?: readonly TestIdentity[];
}

export function filterDiscoveredTests(
  tests: readonly DiscoveredTest[],
  filter: TestFilter,
): DiscoveredTest[] {
  const selectedSet =
    filter.selectedTestIds && filter.selectedTestIds.length > 0
      ? new Set(filter.selectedTestIds)
      : null;

  const exactSet = filter.exactTests ? new Set(filter.exactTests.map(identityKey)) : null;

  let folderPrefix: string | null = null;
  if (filter.folder && filter.projectRoot) {
    const rel = normalizePosixPath(relative(resolve(filter.projectRoot), resolve(filter.folder)));
    if (rel && rel !== '.' && !rel.startsWith('..')) {
      folderPrefix = rel;
    }
  } else if (filter.folder) {
    folderPrefix = normalizePosixPath(filter.folder);
  }

  let grepRegex: RegExp | null = null;
  if (filter.grep) {
    try {
      grepRegex = new RegExp(filter.grep, 'i');
    } catch {
      grepRegex = new RegExp(escapeRegex(filter.grep), 'i');
    }
  }

  return tests.filter((t) => {
    if (selectedSet && !selectedSet.has(t.id)) {
      return false;
    }
    if (exactSet && !exactSet.has(identityKey(t))) {
      return false;
    }
    if (filter.project && t.projectName !== filter.project) {
      return false;
    }
    if (filter.ticket && !t.tickets.includes(filter.ticket)) {
      return false;
    }
    if (folderPrefix) {
      const normalizedFile = normalizePosixPath(t.file);
      if (normalizedFile !== folderPrefix && !normalizedFile.startsWith(`${folderPrefix}/`)) {
        return false;
      }
    }
    if (grepRegex) {
      const hay = `${t.titlePath.join(' ')} ${t.tags.join(' ')}`;
      if (!grepRegex.test(hay)) {
        return false;
      }
    }
    return true;
  });
}

/**
 * Builds a pattern that matches exactly one test in the text Playwright uses for `grep`:
 * project, file, describe titles and title, each one optionally followed by its tags.
 */
export function buildExactTestPattern(params: {
  projectName: string;
  suiteFile: string;
  titlePath: readonly string[];
}): string {
  const file = normalizePosixPath(params.suiteFile).split('/').map(escapeRegex).join('[\\\\/]');
  const tags = '(?: @\\S+)*';
  const titles = params.titlePath.map((title) => ` ${escapeRegex(title)}${tags}`).join('');
  return `^ ?${escapeRegex(params.projectName)} ${file}${tags}${titles}$`;
}

/**
 * Builds the file argument that limits what Playwright loads. On Windows Playwright compares it with the
 * file URL, where spaces and accents are encoded, so those characters match anything. The exact choice of
 * tests is made by `buildExactTestPattern`.
 */
export function buildPathArgForPlaywright(projectRoot: string, filePath: string): string {
  const rel = normalizePosixPath(relative(resolve(projectRoot), resolve(projectRoot, filePath)));
  return rel
    .split(/[^!-~]+|["<>`#?{}%^|]+/)
    .map(escapeRegex)
    .join('.+');
}
