import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SUPPORTED_LANGUAGES = ['en', 'es', 'fr', 'de', 'it', 'pt'];
const PLACEHOLDER_REGEX = /\{([a-zA-Z0-9_]+)\}/g;

function extractPlaceholders(text) {
  const found = new Set();
  for (const match of text.matchAll(PLACEHOLDER_REGEX)) {
    if (match[1] !== undefined) {
      found.add(match[1]);
    }
  }
  return [...found].sort();
}

function sameList(a, b) {
  return a.length === b.length && a.every((val, idx) => val === b[idx]);
}

function extractConstStringArray(source, constName) {
  const regex = new RegExp(`export const ${constName}\\s*=\\s*\\[([\\s\\S]*?)\\]\\s*as const`);
  const match = regex.exec(source);
  if (!match || !match[1]) {
    throw new Error(`Could not extract ${constName} from contracts source`);
  }
  const values = [];
  for (const item of match[1].matchAll(/'([^']+)'/g)) {
    if (item[1]) {
      values.push(item[1]);
    }
  }
  return values;
}

function extractUnionStringLiterals(source, typeName) {
  const regex = new RegExp(`export type ${typeName}\\s*=([\\s\\S]*?);`);
  const match = regex.exec(source);
  if (!match || !match[1]) {
    throw new Error(`Could not extract ${typeName} from contracts source`);
  }
  const values = [];
  for (const item of match[1].matchAll(/'([^']+)'/g)) {
    if (item[1]) {
      values.push(item[1]);
    }
  }
  return values;
}

export function checkI18n(rootDir) {
  const errors = [];
  const localesDir = join(rootDir, 'packages', 'i18n', 'locales');
  const contractsErrorsPath = join(rootDir, 'packages', 'contracts', 'src', 'errors.ts');
  const contractsTypesPath = join(rootDir, 'packages', 'contracts', 'src', 'types.ts');

  const catalogues = {};
  for (const lang of SUPPORTED_LANGUAGES) {
    const filePath = join(localesDir, `${lang}.json`);
    if (!existsSync(filePath)) {
      errors.push(`Missing locale file: packages/i18n/locales/${lang}.json`);
      continue;
    }
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        errors.push(`Locale file ${lang}.json must contain a JSON object`);
        continue;
      }
      catalogues[lang] = parsed;
    } catch (err) {
      errors.push(
        `Failed to parse ${lang}.json: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  const reference = catalogues['en'];
  if (!reference) {
    return errors;
  }

  const referenceKeys = Object.keys(reference).sort();
  const referenceKeySet = new Set(referenceKeys);

  for (const key of referenceKeys) {
    const value = reference[key];
    if (typeof value !== 'string' || value.trim().length === 0) {
      errors.push(`Empty or non-string value for key "${key}" in "en" catalogue`);
    }
  }

  for (const lang of SUPPORTED_LANGUAGES) {
    if (lang === 'en' || !catalogues[lang]) {
      continue;
    }
    const catalogue = catalogues[lang];
    const keys = Object.keys(catalogue).sort();
    const keySet = new Set(keys);

    for (const key of referenceKeys) {
      if (!keySet.has(key)) {
        errors.push(`Missing key "${key}" in "${lang}" catalogue`);
        continue;
      }
      const value = catalogue[key];
      if (typeof value !== 'string' || value.trim().length === 0) {
        errors.push(`Empty or non-string value for key "${key}" in "${lang}" catalogue`);
        continue;
      }
      const expectedParams = extractPlaceholders(reference[key]);
      const actualParams = extractPlaceholders(value);
      if (!sameList(expectedParams, actualParams)) {
        errors.push(
          `Placeholder mismatch for key "${key}" in "${lang}": expected [${expectedParams.join(', ')}], found [${actualParams.join(', ')}]`,
        );
      }
    }

    for (const key of keys) {
      if (!referenceKeySet.has(key)) {
        errors.push(`Extra key "${key}" in "${lang}" catalogue`);
      }
    }
  }

  const errorsSource = readFileSync(contractsErrorsPath, 'utf8');
  const typesSource = readFileSync(contractsTypesPath, 'utf8');

  const errorCodes = extractConstStringArray(errorsSource, 'ERROR_CODES');
  const diagnosisCodes = extractConstStringArray(typesSource, 'DIAGNOSIS_CODES');
  const testOutcomes = extractConstStringArray(typesSource, 'TEST_OUTCOMES');
  const warningCodes = extractUnionStringLiterals(typesSource, 'EvidenceWarningCode');

  for (const code of errorCodes) {
    const key = `error.${code}`;
    if (!referenceKeySet.has(key)) {
      errors.push(`Missing error message key "${key}"`);
    }
  }

  for (const code of diagnosisCodes) {
    for (const field of ['title', 'explanation', 'nextStep']) {
      const key = `diagnosis.${code}.${field}`;
      if (!referenceKeySet.has(key)) {
        errors.push(`Missing diagnosis message key "${key}"`);
      }
    }
  }

  for (const outcome of testOutcomes) {
    const key = `outcome.${outcome}`;
    if (!referenceKeySet.has(key)) {
      errors.push(`Missing outcome message key "${key}"`);
    }
  }

  for (const warning of warningCodes) {
    const key = `warning.${warning}`;
    if (!referenceKeySet.has(key)) {
      errors.push(`Missing warning message key "${key}"`);
    }
  }

  return errors;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const errors = checkI18n(process.cwd());
  if (errors.length > 0) {
    console.error('i18n checks failed:');
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log('i18n checks passed.');
}
