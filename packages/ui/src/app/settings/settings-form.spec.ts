import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS, type TakeproofSettings } from '@takeproof/contracts';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { SettingsFormComponent } from './settings-form.component';

describe('SettingsFormComponent', () => {
  it('validates each field and restores default values', async () => {
    await TestBed.configureTestingModule({
      imports: [SettingsFormComponent],
      providers: [provideZonelessChangeDetection(), ...provideTakeproofTransloco()],
    }).compileComponents();

    const fixture = TestBed.createComponent(SettingsFormComponent);
    const saved: TakeproofSettings[] = [];
    fixture.componentRef.setInput('settings', {
      ...DEFAULT_SETTINGS,
      slowMo: 500,
      crf: 25,
      port: 5000,
      maxSizeMb: 20,
    });
    fixture.componentInstance.saveSettings.subscribe((s) => saved.push(s));
    await fixture.whenStable();

    const el = fixture.nativeElement as HTMLElement;
    const setField = (testId: string, value: string) => {
      const input = el.querySelector(`[data-testid="${testId}"]`) as HTMLInputElement;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };

    // Enter invalid values across all validated fields
    setField('setting-ticket-pattern', '[invalid');
    setField('setting-slow-mo', '-1');
    setField('setting-viewport-width', '50');
    setField('setting-viewport-height', '50');
    setField('setting-crf', '99');
    setField('setting-max-size', '0');
    setField('setting-port', '70000');
    setField('setting-session-lifetime', '0');
    await fixture.whenStable();

    const errors = fixture.componentInstance.errors();
    expect(errors.ticketPattern).toBeTruthy();
    expect(errors.slowMo).toBeTruthy();
    expect(errors.viewportWidth).toBeTruthy();
    expect(errors.viewportHeight).toBeTruthy();
    expect(errors.crf).toBeTruthy();
    expect(errors.maxSizeMb).toBeTruthy();
    expect(errors.port).toBeTruthy();
    expect(errors.sessionLifetimeHours).toBeTruthy();

    const saveBtn = el.querySelector('[data-testid="save-settings-btn"]') as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(true);

    // Restore defaults clears all errors and restores DEFAULT_SETTINGS
    const restoreBtn = el.querySelector(
      '[data-testid="restore-defaults-btn"]',
    ) as HTMLButtonElement;
    restoreBtn.click();
    await fixture.whenStable();

    expect(fixture.componentInstance.isValid()).toBe(true);
    expect(saveBtn.disabled).toBe(false);
    expect(fixture.componentInstance.ticketPattern()).toBe(DEFAULT_SETTINGS.ticketPattern);
    expect(fixture.componentInstance.slowMo()).toBe(String(DEFAULT_SETTINGS.slowMo));
    expect(fixture.componentInstance.viewportWidth()).toBe(String(DEFAULT_SETTINGS.viewportWidth));
    expect(fixture.componentInstance.viewportHeight()).toBe(
      String(DEFAULT_SETTINGS.viewportHeight),
    );
    expect(fixture.componentInstance.crf()).toBe(String(DEFAULT_SETTINGS.crf));
    expect(fixture.componentInstance.port()).toBe(String(DEFAULT_SETTINGS.port));
    expect(fixture.componentInstance.sessionLifetimeHours()).toBe(
      String(DEFAULT_SETTINGS.sessionLifetimeHours),
    );
    expect(fixture.componentInstance.maxSizeMb()).toBe('');

    saveBtn.click();
    await fixture.whenStable();
    expect(saved).toEqual([DEFAULT_SETTINGS]);
  });
});
