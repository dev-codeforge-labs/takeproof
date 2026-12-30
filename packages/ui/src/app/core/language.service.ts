import { DOCUMENT } from '@angular/common';
import { Injectable, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { SUPPORTED_LANGUAGES, type LanguageCode } from '@takeproof/contracts';
import {
  ALL_CATALOGUES,
  createTranslator,
  detectLanguage,
  interpolate,
  normalizeLanguage,
  translateReason,
  type TranslationParams,
} from '@takeproof/i18n';

export const LANG_STORAGE_KEY = 'tp_lang';

@Injectable({ providedIn: 'root' })
export class LanguageService {
  private readonly transloco = inject(TranslocoService);
  private readonly doc = inject(DOCUMENT);

  readonly supportedLanguages = SUPPORTED_LANGUAGES;
  private readonly langSignal = signal<LanguageCode>('en');
  readonly currentLang = this.langSignal.asReadonly();

  constructor() {
    for (const code of SUPPORTED_LANGUAGES) {
      this.transloco.load(code).subscribe();
    }
    const stored = this.readStoredLanguage();
    const browserLocale = typeof navigator !== 'undefined' ? navigator.language : undefined;
    const initial = stored ?? detectLanguage({ systemLocale: browserLocale });
    this.applyLanguage(initial, false);
  }

  hasStoredPreference(): boolean {
    return this.readStoredLanguage() !== undefined;
  }

  setLanguage(lang: string): LanguageCode {
    const normalized = normalizeLanguage(lang) ?? 'en';
    this.applyLanguage(normalized, true);
    return normalized;
  }

  t(key: string, values?: TranslationParams): string {
    const active = this.langSignal();
    const params = translateReason(active, values);
    const translated = this.transloco.translate<string>(key, params ? { ...params } : {}, active);
    if (translated && translated !== key) {
      return translated;
    }
    const fallbackTemplate = ALL_CATALOGUES[active][key] ?? ALL_CATALOGUES.en[key];
    if (fallbackTemplate !== undefined) {
      return interpolate(fallbackTemplate, params);
    }
    return key;
  }

  formatDate(iso: string): string {
    return createTranslator(this.langSignal()).formatDate(iso);
  }

  formatNumber(n: number): string {
    return createTranslator(this.langSignal()).formatNumber(n);
  }

  formatBytes(bytes: number): string {
    return createTranslator(this.langSignal()).formatBytes(bytes);
  }

  private applyLanguage(lang: LanguageCode, persist: boolean): void {
    this.transloco.load(lang).subscribe();
    this.transloco.setActiveLang(lang);
    this.langSignal.set(lang);
    if (this.doc?.documentElement) {
      this.doc.documentElement.lang = lang;
    }
    if (persist) {
      this.writeStoredLanguage(lang);
    }
  }

  private readStoredLanguage(): LanguageCode | undefined {
    try {
      if (typeof localStorage === 'undefined') {
        return undefined;
      }
      const raw = localStorage.getItem(LANG_STORAGE_KEY);
      return normalizeLanguage(raw ?? undefined);
    } catch {
      return undefined;
    }
  }

  private writeStoredLanguage(lang: LanguageCode): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(LANG_STORAGE_KEY, lang);
      }
    } catch {
      // Storage unavailable
    }
  }
}
