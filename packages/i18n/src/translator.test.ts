import { describe, expect, it } from 'vitest';
import {
  SUPPORTED_LANGUAGES,
  createTranslator,
  detectLanguage,
  interpolate,
  normalizeLanguage,
} from './index.js';

describe('i18n translator', () => {
  it('chooses the language in the order of FR-24', () => {
    expect(
      detectLanguage({
        cliLang: 'fr',
        settingsLang: 'de',
        systemLocale: 'es-ES',
      }),
    ).toBe('fr');

    expect(
      detectLanguage({
        settingsLang: 'de',
        systemLocale: 'es-ES',
      }),
    ).toBe('de');

    expect(
      detectLanguage({
        systemLocale: 'es_ES.UTF-8',
      }),
    ).toBe('es');

    expect(detectLanguage({})).toBe('en');
    expect(detectLanguage({ systemLocale: 'ja-JP' })).toBe('en');

    expect(detectLanguage({ cliLang: 'pt-BR' })).toBe('pt');
    expect(detectLanguage({ settingsLang: 'fr-CA' })).toBe('fr');
    expect(detectLanguage({ systemLocale: 'de-AT' })).toBe('de');
    expect(detectLanguage({ systemLocale: 'it-CH' })).toBe('it');
    expect(detectLanguage({ systemLocale: 'en-GB' })).toBe('en');

    expect(
      detectLanguage({
        cliLang: 'ja-JP',
        settingsLang: 'pt-BR',
        systemLocale: 'de-DE',
      }),
    ).toBe('pt');

    expect(normalizeLanguage('  ES_MX.utf8  ')).toBe('es');
    expect(normalizeLanguage('C')).toBeUndefined();
    expect(normalizeLanguage('')).toBeUndefined();
    expect(normalizeLanguage(undefined)).toBeUndefined();
  });

  it('a parameter that looks like a template stays as text', () => {
    const rendered = interpolate('Value: {first}, Second: {second}', {
      first: '{second}',
      second: 'SENSITIVE',
    });
    expect(rendered).toBe('Value: {second}, Second: SENSITIVE');

    const translator = createTranslator('en');
    const dangerousInput = '{file} ${process.env.SECRET} {{mustache}} <script>alert(1)</script>';
    const message = translator.t('error.INVALID_SETTINGS', {
      field: dangerousInput,
      file: 'settings.json',
      reason: 'contains {field} literally',
    });
    expect(message).toContain(dangerousInput);
    expect(message).toContain('contains {field} literally');

    expect(interpolate('Keep {missing} and {toString}', { other: 'x' })).toBe(
      'Keep {missing} and {toString}',
    );
  });

  it('formats dates, numbers and byte sizes using Intl for every supported language', () => {
    const iso = '2026-12-27T14:30:00.000Z';

    for (const lang of SUPPORTED_LANGUAGES) {
      const tr = createTranslator(lang);
      expect(tr.lang).toBe(lang);

      const formattedDate = tr.formatDate(iso);
      expect(formattedDate).toContain('2026');
      expect(formattedDate).not.toBe(iso);

      expect(tr.formatDate('not-a-date')).toBe('not-a-date');

      const formattedNum = tr.formatNumber(12345.6);
      expect(formattedNum.length).toBeGreaterThan(0);

      const small = tr.formatBytes(512);
      const kilo = tr.formatBytes(1536);
      const mega = tr.formatBytes(2.5 * 1024 * 1024);
      const zero = tr.formatBytes(0);
      const negative = tr.formatBytes(-10);

      expect(small).toContain('512');
      expect(kilo.length).toBeGreaterThan(0);
      expect(mega.length).toBeGreaterThan(0);
      expect(zero).toContain('0');
      expect(negative).toContain('0');
    }
  });
});
