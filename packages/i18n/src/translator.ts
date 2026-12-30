import { SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';
import { ALL_CATALOGUES } from './catalogues.js';

export type TranslationParams = Readonly<Record<string, string | number | boolean>>;

export interface DetectLanguageOptions {
  cliLang?: string;
  settingsLang?: string;
  systemLocale?: string;
}

export interface Translator {
  readonly lang: LanguageCode;
  t(key: string, params?: TranslationParams): string;
  formatDate(iso: string, timeZone?: string): string;
  formatNumber(n: number): string;
  formatBytes(bytes: number): string;
}

const SUPPORTED_SET: ReadonlySet<string> = new Set(SUPPORTED_LANGUAGES);

const INTL_LOCALES: Readonly<Record<LanguageCode, string>> = {
  en: 'en',
  es: 'es',
  fr: 'fr',
  de: 'de',
  it: 'it',
  pt: 'pt-PT',
};

const PLACEHOLDER_REGEX = /\{([a-zA-Z0-9_]+)\}/g;

/**
 * Maps full locale strings (e.g. "pt-BR", "es_ES.UTF-8", "fr-CA") to a supported base language.
 */
export function normalizeLanguage(input: string | undefined): LanguageCode | undefined {
  if (!input) {
    return undefined;
  }
  const trimmed = input.trim().toLowerCase();
  if (trimmed.length === 0) {
    return undefined;
  }
  const withoutEncoding = trimmed.split(/[.@]/)[0] ?? '';
  const base = withoutEncoding.split(/[-_]/)[0] ?? '';
  if (SUPPORTED_SET.has(base)) {
    return base as LanguageCode;
  }
  return undefined;
}

/**
 * Chooses the active language following FR-24 precedence:
 * CLI flag -> settings -> operating system / browser locale -> English.
 */
export function detectLanguage(options: DetectLanguageOptions = {}): LanguageCode {
  return (
    normalizeLanguage(options.cliLang) ??
    normalizeLanguage(options.settingsLang) ??
    normalizeLanguage(options.systemLocale) ??
    'en'
  );
}

/**
 * Single-pass placeholder interpolation so substituted values are never
 * re-parsed as templates or interpreted as HTML.
 */
export function interpolate(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(PLACEHOLDER_REGEX, (match, name: string) => {
    if (Object.prototype.hasOwnProperty.call(params, name)) {
      const value = params[name];
      return value === undefined ? match : String(value);
    }
    return match;
  });
}

/**
 * Replaces the English `reason` of an error with its translation when `reasonCode` names one.
 * The code always stays under `reason.`, so that a value from outside never picks another message.
 */
export function translateReason(
  lang: LanguageCode,
  params?: TranslationParams,
): TranslationParams | undefined {
  const code = params?.['reasonCode'];
  if (typeof code !== 'string') {
    return params;
  }
  const key = `reason.${code}`;
  const template = lookupTemplate(lang, key);
  return template === key ? params : { ...params, reason: interpolate(template, params) };
}

function lookupTemplate(lang: LanguageCode, key: string): string {
  const active = ALL_CATALOGUES[lang];
  if (Object.prototype.hasOwnProperty.call(active, key)) {
    const val = active[key];
    if (val !== undefined) {
      return val;
    }
  }
  const fallback = ALL_CATALOGUES.en;
  if (Object.prototype.hasOwnProperty.call(fallback, key)) {
    const val = fallback[key];
    if (val !== undefined) {
      return val;
    }
  }
  return key;
}

const BYTE_UNITS: readonly {
  readonly unit: 'byte' | 'kilobyte' | 'megabyte' | 'gigabyte';
  readonly factor: number;
}[] = [
  { unit: 'byte', factor: 1 },
  { unit: 'kilobyte', factor: 1024 },
  { unit: 'megabyte', factor: 1024 * 1024 },
  { unit: 'gigabyte', factor: 1024 * 1024 * 1024 },
];

export function createTranslator(lang: LanguageCode): Translator {
  const intlLocale = INTL_LOCALES[lang];
  const numberFormatter = new Intl.NumberFormat(intlLocale);

  return {
    lang,

    t(key: string, params?: TranslationParams): string {
      const template = lookupTemplate(lang, key);
      return interpolate(template, translateReason(lang, params));
    },

    formatDate(iso: string, timeZone = 'UTC'): string {
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) {
        return iso;
      }
      return new Intl.DateTimeFormat(intlLocale, {
        dateStyle: 'medium',
        timeStyle: 'short',
        timeZone,
      }).format(parsed);
    },

    formatNumber(n: number): string {
      return numberFormatter.format(n);
    },

    formatBytes(bytes: number): string {
      const safeBytes = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
      let chosen = BYTE_UNITS[0]!;
      for (const candidate of BYTE_UNITS) {
        if (safeBytes >= candidate.factor) {
          chosen = candidate;
        }
      }
      const scaled = safeBytes / chosen.factor;
      const maximumFractionDigits = chosen.unit === 'byte' ? 0 : 1;
      return new Intl.NumberFormat(intlLocale, {
        style: 'unit',
        unit: chosen.unit,
        unitDisplay: 'short',
        maximumFractionDigits,
      }).format(scaled);
    },
  };
}
