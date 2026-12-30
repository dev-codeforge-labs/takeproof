import { basename } from 'node:path';
import { DEFAULT_SETTINGS } from '@takeproof/contracts';

export const NO_TICKET_FOLDER = 'no-ticket';

/**
 * Full title of a test of the manifest: describe titles and title, as in the listing.
 * The path of the manifest also starts with the Playwright project and the file, which are not titles (FR-5).
 */
export function fullTitleOf(test: {
  titlePath: readonly string[];
  projectName: string;
  file: string;
}): string {
  const titles = [...test.titlePath];
  if (test.projectName && titles.length > 1 && titles[0] === test.projectName) titles.shift();
  const nameOf = (path: string) => basename(path.replace(/\\/g, '/'));
  if (titles.length > 1 && nameOf(titles[0]!) === nameOf(test.file)) titles.shift();
  return titles.join(' ');
}

/**
 * Ticket detection following FR-5:
 * Uses every match of `ticketPattern` in the test's tags.
 * If there is none in tags, uses every match in the full title.
 * Without any match, returns `['no-ticket']`.
 */
export function detectTicketsForTest(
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
  if (fromTitle.size > 0) {
    return Array.from(fromTitle);
  }
  return [NO_TICKET_FOLDER];
}
