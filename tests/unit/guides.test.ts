import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const GUIDES_DIR = join(REPO_ROOT, 'docs', 'guide');

const EXPECTED_EN_SECTIONS = [
  'Overview',
  'Installation',
  'Generating evidence',
  'Capture limits and honest reporting',
  'Authenticated sessions',
  'Local web interface',
  'Repairing selectors',
  'Languages and settings',
] as const;

const REQUIRED_CLI_COMMANDS = [
  'takeproof list',
  'takeproof generate',
  'takeproof session login',
  'takeproof session list',
  'takeproof session check',
  'takeproof session delete',
  'takeproof web',
  'takeproof repair',
] as const;

const FORBIDDEN_CLAIMS_BY_LANG: Readonly<Record<LanguageCode, readonly RegExp[]>> = {
  en: [/\bcorrect\b/i, /\bguaranteed\b/i],
  es: [/\bcorrect[oa]s?\b/i, /\bgarantizad[oa]s?\b/i],
  fr: [/\bcorrecte?s?\b/i, /\bgarantie?s?\b/i],
  de: [/\bkorrekt\w*\b/i, /\bgarantiert\w*\b/i],
  it: [/\bcorrett[oaie]\b/i, /\bgarantit[oaie]\b/i],
  pt: [/\bcorret[oa]s?\b/i, /\bgarantid[oa]s?\b/i],
};

function extractSectionHeadings(markdown: string): string[] {
  const headings: string[] = [];
  let inFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (line.trim().startsWith('```')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      continue;
    }
    const match = /^##\s+(.+)$/.exec(line);
    if (match && match[1]) {
      headings.push(match[1].trim());
    }
  }

  return headings;
}

function extractBashBlocks(markdown: string): string[] {
  const blocks: string[] = [];
  const regex = /```bash\r?\n([\s\S]*?)```/g;
  for (const match of markdown.matchAll(regex)) {
    if (match[1] !== undefined) {
      blocks.push(match[1].replace(/\r\n/g, '\n').trim());
    }
  }
  return blocks;
}

describe('user guides parity', () => {
  it('the six guides have the same sections and commands', () => {
    const contents = {} as Record<LanguageCode, string>;
    for (const lang of SUPPORTED_LANGUAGES) {
      const guidePath = join(GUIDES_DIR, `${lang}.md`);
      expect(existsSync(guidePath), `Missing user guide: docs/guide/${lang}.md`).toBe(true);
      const text = readFileSync(guidePath, 'utf8');
      expect(text.trim().length, `Empty user guide: docs/guide/${lang}.md`).toBeGreaterThan(0);
      contents[lang] = text;
    }

    const enSections = extractSectionHeadings(contents.en);
    expect(enSections).toEqual([...EXPECTED_EN_SECTIONS]);

    const enBlocks = extractBashBlocks(contents.en);
    expect(enBlocks.length).toBeGreaterThan(0);
    const allEnCommands = enBlocks.join('\n');
    for (const cmd of REQUIRED_CLI_COMMANDS) {
      expect(
        allEnCommands.includes(cmd),
        `English guide is missing CLI command "${cmd}" in bash blocks`,
      ).toBe(true);
    }

    for (const lang of SUPPORTED_LANGUAGES) {
      const text = contents[lang];
      const sections = extractSectionHeadings(text);
      expect(
        sections.length,
        `docs/guide/${lang}.md has ${sections.length} "##" sections, expected ${enSections.length}`,
      ).toBe(enSections.length);

      const blocks = extractBashBlocks(text);
      expect(
        blocks,
        `CLI command blocks in docs/guide/${lang}.md differ from docs/guide/en.md`,
      ).toEqual(enBlocks);

      if (lang !== 'en') {
        expect(text, `docs/guide/${lang}.md must be translated, not identical to en.md`).not.toBe(
          contents.en,
        );
      }

      for (const forbidden of FORBIDDEN_CLAIMS_BY_LANG[lang]) {
        expect(
          text,
          `Forbidden claim matching ${forbidden.toString()} in docs/guide/${lang}.md`,
        ).not.toMatch(forbidden);
      }
    }
  });
});
