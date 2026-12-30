import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';
import { ALL_CATALOGUES } from './index.js';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const GLOSSARY_PATH = join(REPO_ROOT, 'docs', 'glossary.md');

const REQUIRED_CONCEPTS = [
  'Evidence',
  'Delivery folder',
  'Session',
  'Fingerprint',
  'Proposal',
  'Diagnosis',
  'Retry',
  'Skipped',
  'Expected failure',
  'Repair',
  'Summary',
  'Settings',
  'Ticket',
] as const;

const CONCEPT_CANONICAL_KEYS: Readonly<Record<(typeof REQUIRED_CONCEPTS)[number], string>> = {
  Evidence: 'ui.nav.evidence',
  'Delivery folder': 'ui.project.outputFolder',
  Session: 'ui.nav.session',
  Fingerprint: 'ui.tests.learnOption',
  Proposal: 'repair.proposalCreated',
  Diagnosis: 'summary.diagnosisTitle',
  Retry: 'outcome.passed-on-retry',
  Skipped: 'outcome.skipped',
  'Expected failure': 'outcome.expected-failure',
  Repair: 'cli.repairNotice',
  Summary: 'summary.title',
  Settings: 'ui.nav.settings',
  Ticket: 'ui.tests.ticketFilter',
};

/**
 * Documented allowlist of non-English catalogue entries intentionally identical to English
 * (product proper noun, exact native cognates, or standard technical loanwords).
 */
const ALLOWED_IDENTICAL_TO_ENGLISH: Readonly<
  Record<Exclude<LanguageCode, 'en'>, ReadonlySet<string>>
> = {
  es: new Set([
    'ui.app.title', // Product proper noun ("Takeproof")
    'ui.tests.ticketFilter', // Standard loanword ("Ticket")
  ]),
  fr: new Set([
    'ui.app.title', // Product proper noun ("Takeproof")
    'ui.failures.alternatives', // Native French word ("Alternatives")
    'ui.nav.session', // Native French word ("Session")
    'ui.nav.tests', // Native French word ("Tests")
    'ui.session.statusValid', // Native French feminine adjective ("Active")
    'ui.session.title', // Native French word ("Sessions")
    'ui.tests.ticketFilter', // Native French word ("Ticket")
    'ui.tests.title', // Native French word ("Tests")
  ]),
  de: new Set([
    'summary.screenshots', // Standard German IT loanword ("Screenshots", golden HTML)
    'summary.totalTests', // Native German word ("Tests: {count}", golden HTML)
    'summary.videos', // Native German word ("Videos", golden HTML)
    'ui.app.title', // Product proper noun ("Takeproof")
    'ui.nav.tests', // Native German word ("Tests")
    'ui.session.origin', // Standard German web-security term ("Origin")
    'ui.tests.ticketFilter', // Native German word ("Ticket")
    'ui.tests.title', // Native German word ("Tests")
  ]),
  it: new Set([
    'ui.app.title', // Product proper noun ("Takeproof")
    'ui.tests.ticketFilter', // Standard Italian loanword ("Ticket")
  ]),
  pt: new Set([
    'ui.app.title', // Product proper noun ("Takeproof")
    'ui.tests.ticketFilter', // Standard Portuguese loanword ("Ticket")
  ]),
};

interface GlossaryEntry {
  concept: string;
  terms: Record<LanguageCode, string[]>;
}

function parseCellTerms(rawCell: string): string[] {
  const trimmed = rawCell.trim();
  const pluralMatch = /^(.+?)\s*\(pl\.\s*(.+?)\)$/.exec(trimmed);
  if (pluralMatch && pluralMatch[1] && pluralMatch[2]) {
    return [pluralMatch[1].trim(), pluralMatch[2].trim()];
  }
  return [trimmed];
}

function parseGlossary(markdown: string): GlossaryEntry[] {
  const entries: GlossaryEntry[] = [];
  const lines = markdown.split(/\r?\n/);
  let inTable = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!inTable) {
      if (/^\|\s*Concept\s*\|/.test(trimmed)) {
        inTable = true;
      }
      continue;
    }
    if (!trimmed.startsWith('|')) {
      break;
    }
    const cells = trimmed
      .slice(1, -1)
      .split('|')
      .map((cell) => cell.trim());
    if (cells.length !== 7 || cells[0]!.startsWith('---')) {
      continue;
    }
    entries.push({
      concept: cells[0]!,
      terms: {
        en: parseCellTerms(cells[1]!),
        es: parseCellTerms(cells[2]!),
        fr: parseCellTerms(cells[3]!),
        de: parseCellTerms(cells[4]!),
        it: parseCellTerms(cells[5]!),
        pt: parseCellTerms(cells[6]!),
      },
    });
  }

  return entries;
}

describe('i18n glossary and non-English uniqueness', () => {
  it('catalogues use the agreed terms', () => {
    expect(existsSync(GLOSSARY_PATH), `Missing glossary at ${GLOSSARY_PATH}`).toBe(true);
    const glossaryText = readFileSync(GLOSSARY_PATH, 'utf8');
    const entries = parseGlossary(glossaryText);
    const byConcept = new Map(entries.map((entry) => [entry.concept, entry]));

    for (const concept of REQUIRED_CONCEPTS) {
      const entry = byConcept.get(concept);
      expect(entry, `Missing glossary concept "${concept}" in docs/glossary.md`).toBeDefined();

      const canonicalKey = CONCEPT_CANONICAL_KEYS[concept];
      for (const lang of SUPPORTED_LANGUAGES) {
        const catalogue = ALL_CATALOGUES[lang];
        const acceptedForms = entry!.terms[lang].map((term) => term.toLocaleLowerCase(lang));
        expect(
          acceptedForms.length,
          `Empty glossary cell for ${concept} (${lang})`,
        ).toBeGreaterThan(0);

        const canonicalValue = (catalogue[canonicalKey] ?? '').toLocaleLowerCase(lang);
        const canonicalMatches = acceptedForms.some((form) => canonicalValue.includes(form));
        expect(
          canonicalMatches,
          `Catalogue ${lang}:${canonicalKey} ("${catalogue[canonicalKey]}") does not use agreed term [${entry!.terms[lang].join(' / ')}] for "${concept}"`,
        ).toBe(true);

        const anyValueMatches = Object.values(catalogue).some((value) => {
          const lower = value.toLocaleLowerCase(lang);
          return acceptedForms.some((form) => lower.includes(form));
        });
        expect(
          anyValueMatches,
          `Agreed term [${entry!.terms[lang].join(' / ')}] for "${concept}" was not found in ${lang}.json`,
        ).toBe(true);
      }
    }

    const enCatalogue = ALL_CATALOGUES.en;
    const enKeys = Object.keys(enCatalogue).sort();

    for (const lang of SUPPORTED_LANGUAGES) {
      if (lang === 'en') {
        continue;
      }
      const allowed = ALLOWED_IDENTICAL_TO_ENGLISH[lang];
      const catalogue = ALL_CATALOGUES[lang];
      const identicalKeys: string[] = [];

      for (const key of enKeys) {
        if (catalogue[key] === enCatalogue[key]) {
          identicalKeys.push(key);
          expect(
            allowed.has(key),
            `Unexpected untranslated entry identical to English in ${lang}.json: "${key}" = ${JSON.stringify(catalogue[key])}`,
          ).toBe(true);
        }
      }

      for (const allowedKey of allowed) {
        expect(
          identicalKeys.includes(allowedKey),
          `Stale allowlist entry in ALLOWED_IDENTICAL_TO_ENGLISH.${lang}: "${allowedKey}" is not identical to English`,
        ).toBe(true);
      }
    }
  });
});
