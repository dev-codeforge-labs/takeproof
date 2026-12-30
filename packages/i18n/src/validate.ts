import { SUPPORTED_LANGUAGES } from '@takeproof/contracts';

export interface ValidateCataloguesOptions {
  requiredErrorCodes?: readonly string[];
  requiredDiagnosisCodes?: readonly string[];
  requiredOutcomes?: readonly string[];
  requiredWarnings?: readonly string[];
  usedKeys?: ReadonlySet<string> | readonly string[];
}

const PLACEHOLDER_REGEX = /\{([a-zA-Z0-9_]+)\}/g;

export function extractPlaceholders(text: string): string[] {
  const found = new Set<string>();
  for (const match of text.matchAll(PLACEHOLDER_REGEX)) {
    const name = match[1];
    if (name !== undefined) {
      found.add(name);
    }
  }
  return [...found].sort();
}

function sameStringList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) {
      return false;
    }
  }
  return true;
}

export function validateCatalogues(
  catalogues: Readonly<Record<string, Readonly<Record<string, string>>>>,
  options: ValidateCataloguesOptions = {},
): string[] {
  const errors: string[] = [];

  for (const lang of SUPPORTED_LANGUAGES) {
    if (!Object.prototype.hasOwnProperty.call(catalogues, lang) || !catalogues[lang]) {
      errors.push(`Missing catalogue for language "${lang}"`);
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

  const languageNames = Object.keys(catalogues).sort();
  for (const lang of languageNames) {
    const catalogue = catalogues[lang];
    if (!catalogue || lang === 'en') {
      continue;
    }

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
      const refValue = reference[key];
      if (typeof refValue === 'string') {
        const expectedParams = extractPlaceholders(refValue);
        const actualParams = extractPlaceholders(value);
        if (!sameStringList(expectedParams, actualParams)) {
          errors.push(
            `Placeholder mismatch for key "${key}" in "${lang}": expected [${expectedParams.join(', ')}], found [${actualParams.join(', ')}]`,
          );
        }
      }
    }

    for (const key of keys) {
      if (!referenceKeySet.has(key)) {
        errors.push(`Extra key "${key}" in "${lang}" catalogue`);
      }
    }
  }

  if (options.requiredErrorCodes) {
    for (const code of options.requiredErrorCodes) {
      const key = `error.${code}`;
      if (!referenceKeySet.has(key)) {
        errors.push(`Missing required error message key "${key}"`);
      }
    }
  }

  if (options.requiredDiagnosisCodes) {
    for (const code of options.requiredDiagnosisCodes) {
      for (const field of ['title', 'explanation', 'nextStep'] as const) {
        const key = `diagnosis.${code}.${field}`;
        if (!referenceKeySet.has(key)) {
          errors.push(`Missing required diagnosis key "${key}"`);
        }
      }
    }
  }

  if (options.requiredOutcomes) {
    for (const outcome of options.requiredOutcomes) {
      const key = `outcome.${outcome}`;
      if (!referenceKeySet.has(key)) {
        errors.push(`Missing required outcome key "${key}"`);
      }
    }
  }

  if (options.requiredWarnings) {
    for (const warning of options.requiredWarnings) {
      const key = `warning.${warning}`;
      if (!referenceKeySet.has(key)) {
        errors.push(`Missing required warning key "${key}"`);
      }
    }
  }

  if (options.usedKeys) {
    const usedSet = options.usedKeys instanceof Set ? options.usedKeys : new Set(options.usedKeys);
    for (const key of referenceKeys) {
      if (!usedSet.has(key)) {
        errors.push(`Unused key "${key}" in catalogue`);
      }
    }
  }

  return errors;
}
