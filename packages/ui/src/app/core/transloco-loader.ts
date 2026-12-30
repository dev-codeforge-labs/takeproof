import { EnvironmentProviders, Injectable } from '@angular/core';
import {
  provideTransloco,
  provideTranslocoTranspiler,
  type TranspileParams,
  type Translation,
  type TranslocoLoader,
  type TranslocoTranspiler,
} from '@jsverse/transloco';
import { SUPPORTED_LANGUAGES } from '@takeproof/contracts';
import {
  ALL_CATALOGUES,
  interpolate,
  normalizeLanguage,
  type TranslationParams,
} from '@takeproof/i18n';
import { Observable, of } from 'rxjs';

@Injectable({ providedIn: 'root' })
export class TakeproofTranslocoLoader implements TranslocoLoader {
  getTranslation(lang: string): Observable<Translation> {
    const normalized = normalizeLanguage(lang) ?? 'en';
    return of({ ...ALL_CATALOGUES[normalized] });
  }
}

@Injectable({ providedIn: 'root' })
export class TakeproofTranslocoTranspiler implements TranslocoTranspiler {
  transpile({ value, params }: TranspileParams): unknown {
    if (typeof value !== 'string') {
      return value;
    }
    if (!params) {
      return value;
    }
    const cleanParams: Record<string, string | number | boolean> = {};
    for (const [key, val] of Object.entries(params)) {
      if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
        cleanParams[key] = val;
      } else if (val !== undefined && val !== null) {
        cleanParams[key] = String(val);
      }
    }
    return interpolate(value, cleanParams as TranslationParams);
  }
}

export function provideTakeproofTransloco(): EnvironmentProviders[] {
  return [
    ...provideTransloco({
      config: {
        availableLangs: [...SUPPORTED_LANGUAGES],
        defaultLang: 'en',
        fallbackLang: 'en',
        reRenderOnLangChange: true,
        prodMode: true,
        interpolation: ['{', '}'],
        missingHandler: {
          logMissingKey: false,
          useFallbackTranslation: true,
        },
      },
      loader: TakeproofTranslocoLoader,
    }),
    provideTranslocoTranspiler(TakeproofTranslocoTranspiler),
  ];
}
