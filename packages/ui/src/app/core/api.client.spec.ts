import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_FETCH, ApiClient, ApiError, type FetchFn } from './api.client';
import { LanguageService } from './language.service';
import { provideTakeproofTransloco } from './transloco-loader';

describe('ApiClient', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('translates error codes', async () => {
    const mockFetch: FetchFn = async () =>
      new Response(
        JSON.stringify({
          code: 'DANGEROUS_OUTPUT_DIR',
          params: { path: 'C:\\Windows' },
        }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideTakeproofTransloco(),
        { provide: API_FETCH, useValue: mockFetch },
      ],
    });

    const lang = TestBed.inject(LanguageService);
    const api = TestBed.inject(ApiClient);

    lang.setLanguage('en');
    let caughtEn: unknown = null;
    try {
      await api.selectProject('/tests', 'C:\\Windows');
    } catch (err) {
      caughtEn = err;
    }

    expect(caughtEn).toBeInstanceOf(ApiError);
    const errEn = caughtEn as ApiError;
    expect(errEn.code).toBe('DANGEROUS_OUTPUT_DIR');
    expect(errEn.message).toContain('C:\\Windows');
    expect(errEn.message).not.toBe('error.DANGEROUS_OUTPUT_DIR');

    lang.setLanguage('es');
    let caughtEs: unknown = null;
    try {
      await api.selectProject('/tests', 'C:\\Windows');
    } catch (err) {
      caughtEs = err;
    }

    expect(caughtEs).toBeInstanceOf(ApiError);
    const errEs = caughtEs as ApiError;
    expect(errEs.message).toContain('C:\\Windows');
    expect(errEs.message).not.toBe(errEn.message);
  });
});
