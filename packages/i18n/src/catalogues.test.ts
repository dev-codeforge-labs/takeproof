import { describe, expect, it } from 'vitest';
import {
  DIAGNOSIS_CODES,
  ERROR_CODES,
  SUPPORTED_LANGUAGES,
  TEST_OUTCOMES,
  type EvidenceWarningCode,
  type LanguageCode,
} from '@takeproof/contracts';
import { ALL_CATALOGUES, extractPlaceholders, validateCatalogues } from './index.js';

const EVIDENCE_WARNING_CODES: readonly EvidenceWarningCode[] = [
  'passed-on-retry',
  'no-assertions',
  'own-context-no-video',
  'webm-fallback',
  'max-size-exceeded',
  'folder-collision-protected',
];

const FORBIDDEN_CLAIMS_BY_LANG: Readonly<Record<LanguageCode, readonly RegExp[]>> = {
  en: [/\bcorrect\b/i, /\bguaranteed\b/i],
  es: [/\bcorrect[oa]s?\b/i, /\bgarantizad[oa]s?\b/i],
  fr: [/\bcorrecte?s?\b/i, /\bgarantie?s?\b/i],
  de: [/\bkorrekt\w*\b/i, /\bgarantiert\w*\b/i],
  it: [/\bcorrett[oaie]\b/i, /\bgarantit[oaie]\b/i],
  pt: [/\bcorret[oa]s?\b/i, /\bgarantid[oa]s?\b/i],
};

function makeValidSample(): Record<LanguageCode, Record<string, string>> {
  return {
    en: {
      'sample.greeting': 'Hello {name}',
      'sample.count': 'Tests: {count}',
    },
    es: {
      'sample.greeting': 'Hola {name}',
      'sample.count': 'Pruebas: {count}',
    },
    fr: {
      'sample.greeting': 'Bonjour {name}',
      'sample.count': 'Tests : {count}',
    },
    de: {
      'sample.greeting': 'Hallo {name}',
      'sample.count': 'Tests: {count}',
    },
    it: {
      'sample.greeting': 'Ciao {name}',
      'sample.count': 'Test: {count}',
    },
    pt: {
      'sample.greeting': 'Olá {name}',
      'sample.count': 'Testes: {count}',
    },
  };
}

describe('i18n catalogues', () => {
  it('the six catalogues have the same keys and parameters', () => {
    expect(Object.keys(ALL_CATALOGUES).sort()).toEqual([...SUPPORTED_LANGUAGES].sort());
    expect(validateCatalogues(ALL_CATALOGUES)).toEqual([]);

    const enKeys = Object.keys(ALL_CATALOGUES.en).sort();
    expect(enKeys.length).toBeGreaterThan(0);

    for (const lang of SUPPORTED_LANGUAGES) {
      const catalogue = ALL_CATALOGUES[lang];
      expect(Object.keys(catalogue).sort()).toEqual(enKeys);
      for (const key of enKeys) {
        const enValue = ALL_CATALOGUES.en[key]!;
        const value = catalogue[key]!;
        expect(value.trim().length).toBeGreaterThan(0);
        expect(extractPlaceholders(value)).toEqual(extractPlaceholders(enValue));

        for (const forbidden of FORBIDDEN_CLAIMS_BY_LANG[lang]) {
          expect(value, `Forbidden wording in ${lang}:${key}`).not.toMatch(forbidden);
        }
      }
    }
  });

  it('a missing key, an unused key and a different parameter are detected', () => {
    const valid = makeValidSample();
    expect(
      validateCatalogues(valid, {
        usedKeys: ['sample.greeting', 'sample.count'],
      }),
    ).toEqual([]);

    const missingKeySample = makeValidSample();
    delete missingKeySample.es['sample.count'];
    const missingErrors = validateCatalogues(missingKeySample);
    expect(missingErrors.some((msg) => msg.includes('Missing key "sample.count" in "es"'))).toBe(
      true,
    );

    const extraKeySample = makeValidSample();
    extraKeySample.fr['sample.extra'] = 'Extra';
    const extraErrors = validateCatalogues(extraKeySample);
    expect(extraErrors.some((msg) => msg.includes('Extra key "sample.extra" in "fr"'))).toBe(true);

    const unusedErrors = validateCatalogues(makeValidSample(), {
      usedKeys: ['sample.greeting'],
    });
    expect(unusedErrors.some((msg) => msg.includes('Unused key "sample.count"'))).toBe(true);

    const differentParamSample = makeValidSample();
    differentParamSample.de['sample.greeting'] = 'Hallo {user}';
    const paramErrors = validateCatalogues(differentParamSample);
    expect(
      paramErrors.some(
        (msg) =>
          msg.includes('Placeholder mismatch for key "sample.greeting" in "de"') &&
          msg.includes('[name]') &&
          msg.includes('[user]'),
      ),
    ).toBe(true);

    const emptyValueSample = makeValidSample();
    emptyValueSample.it['sample.count'] = '   ';
    const emptyErrors = validateCatalogues(emptyValueSample);
    expect(
      emptyErrors.some((msg) => msg.includes('Empty or non-string value for key "sample.count"')),
    ).toBe(true);
  });

  it('every error and diagnosis code has a message', () => {
    const errors = validateCatalogues(ALL_CATALOGUES, {
      requiredErrorCodes: ERROR_CODES,
      requiredDiagnosisCodes: DIAGNOSIS_CODES,
      requiredOutcomes: TEST_OUTCOMES,
      requiredWarnings: EVIDENCE_WARNING_CODES,
    });
    expect(errors).toEqual([]);

    for (const lang of SUPPORTED_LANGUAGES) {
      const catalogue = ALL_CATALOGUES[lang];
      for (const code of ERROR_CODES) {
        expect(catalogue[`error.${code}`]?.trim().length).toBeGreaterThan(0);
      }
      for (const code of DIAGNOSIS_CODES) {
        expect(catalogue[`diagnosis.${code}.title`]?.trim().length).toBeGreaterThan(0);
        expect(catalogue[`diagnosis.${code}.explanation`]?.trim().length).toBeGreaterThan(0);
        expect(catalogue[`diagnosis.${code}.nextStep`]?.trim().length).toBeGreaterThan(0);
      }
      for (const outcome of TEST_OUTCOMES) {
        expect(catalogue[`outcome.${outcome}`]?.trim().length).toBeGreaterThan(0);
      }
      for (const warning of EVIDENCE_WARNING_CODES) {
        expect(catalogue[`warning.${warning}`]?.trim().length).toBeGreaterThan(0);
      }
    }

    const missingContractCodes = validateCatalogues(makeValidSample(), {
      requiredErrorCodes: ['UNKNOWN_COMMAND'],
      requiredDiagnosisCodes: ['not-found'],
    });
    expect(missingContractCodes.some((msg) => msg.includes('error.UNKNOWN_COMMAND'))).toBe(true);
    expect(missingContractCodes.some((msg) => msg.includes('diagnosis.not-found.title'))).toBe(
      true,
    );
    expect(
      missingContractCodes.some((msg) => msg.includes('diagnosis.not-found.explanation')),
    ).toBe(true);
    expect(missingContractCodes.some((msg) => msg.includes('diagnosis.not-found.nextStep'))).toBe(
      true,
    );
  });
});
