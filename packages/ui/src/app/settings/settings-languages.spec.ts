import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS } from '@takeproof/contracts';
import { API_FETCH, ApiClient } from '../core/api.client';
import { LanguageService } from '../core/language.service';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { SettingsFormComponent } from './settings-form.component';

describe('settings in the chosen language', () => {
  it('translates each validation message', async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsFormComponent],
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    }).compileComponents();
    TestBed.inject(LanguageService).setLanguage('es');
    const fixture = TestBed.createComponent(SettingsFormComponent);
    fixture.componentRef.setInput('settings', {
      ...DEFAULT_SETTINGS,
      ticketPattern: '[',
      slowMo: -1,
      viewportWidth: 1,
      viewportHeight: 1,
      crf: 99,
      maxSizeMb: 2000,
      port: -1,
      sessionLifetimeHours: 0,
    });
    await fixture.whenStable();

    expect(fixture.componentInstance.errors()).toEqual({
      ticketPattern: 'Debe ser una expresión regular válida',
      slowMo: 'Debe ser un número entre 0 y 10000',
      viewportWidth: 'Debe ser un número entero entre 200 y 7680',
      viewportHeight: 'Debe ser un número entero entre 200 y 4320',
      crf: 'Debe ser un número entero entre 0 y 51',
      maxSizeMb: 'Debe ser mayor que 0 y como máximo 1024',
      port: 'Debe ser un número entero entre 0 y 65535',
      sessionLifetimeHours: 'Debe ser mayor que 0 y como máximo 720',
    });
  });

  it('translates the reason that the server gives with a key', async () => {
    const payload = {
      code: 'INVALID_SETTINGS',
      params: {
        ...{ file: 'settings.json', field: 'crf', reason: 'must be an integer' },
        ...{ reasonCode: 'integerRange', min: 0, max: 51 },
      },
    };
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideTakeproofTransloco(),
        {
          provide: API_FETCH,
          useValue: async () => new Response(JSON.stringify(payload), { status: 400 }),
        },
      ],
    });
    TestBed.inject(LanguageService).setLanguage('es');
    await expect(TestBed.inject(ApiClient).getSettings()).rejects.toThrow(
      'debe ser un número entero entre 0 y 51',
    );
  });
});
