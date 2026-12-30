import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LANG_STORAGE_KEY, LanguageService } from './language.service';
import { provideTakeproofTransloco } from './transloco-loader';

describe('LanguageService', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('changes without reloading and remembers the choice', () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    });

    const service = TestBed.inject(LanguageService);
    service.setLanguage('en');
    expect(service.currentLang()).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(service.t('ui.nav.settings')).toBe('Settings');

    service.setLanguage('de');
    expect(service.currentLang()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
    expect(localStorage.getItem(LANG_STORAGE_KEY)).toBe('de');
    expect(service.t('ui.nav.settings')).not.toBe('Settings');

    // Re-creating the service restores the remembered choice from localStorage
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    });
    const restored = TestBed.inject(LanguageService);
    expect(restored.currentLang()).toBe('de');
    expect(document.documentElement.lang).toBe('de');
  });
});
