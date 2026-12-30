import { Component, computed, effect, inject, input, output, signal } from '@angular/core';
import {
  DEFAULT_SETTINGS,
  SUPPORTED_LANGUAGES,
  type LanguageCode,
  type TakeproofSettings,
} from '@takeproof/contracts';
import { LanguageService } from '../core/language.service';
import type { FfmpegStatus } from '../core/models';

export interface SettingsValidationErrors {
  ticketPattern?: string;
  slowMo?: string;
  viewportWidth?: string;
  viewportHeight?: string;
  crf?: string;
  maxSizeMb?: string;
  port?: string;
  sessionLifetimeHours?: string;
}

@Component({
  selector: 'tp-settings-form',
  standalone: true,
  template: `
    <form class="card form-stack" (submit)="onSubmit($event)" novalidate>
      @if (ffmpeg(); as ff) {
        <div
          class="alert"
          [class.alert-success]="ff.available"
          [class.alert-warning]="!ff.available"
          role="status"
          data-testid="ffmpeg-status"
        >
          {{
            ff.available
              ? lang.t('ui.settings.ffmpegStatusOk', { path: ff.path ?? '' })
              : lang.t('ui.settings.ffmpegStatusMissing')
          }}
        </div>
      }

      <div class="settings-grid">
        <div class="field">
          <label for="setting-lang">{{ lang.t('ui.app.languageLabel') }}</label>
          <select
            id="setting-lang"
            data-testid="setting-lang"
            [value]="langValue()"
            (change)="langValue.set(readValue($event))"
          >
            <option value="">{{ lang.t('ui.common.none') }}</option>
            @for (code of languages; track code) {
              <option [value]="code">{{ code.toUpperCase() }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="setting-evidence-lang">{{ lang.t('ui.settings.evidenceLang') }}</label>
          <select
            id="setting-evidence-lang"
            data-testid="setting-evidence-lang"
            [value]="evidenceLangValue()"
            (change)="evidenceLangValue.set(readValue($event))"
          >
            <option value="">{{ lang.t('ui.common.none') }}</option>
            @for (code of languages; track code) {
              <option [value]="code">{{ code.toUpperCase() }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="setting-ticket-pattern">{{ lang.t('ui.settings.ticketPattern') }}</label>
          <input
            id="setting-ticket-pattern"
            type="text"
            data-testid="setting-ticket-pattern"
            [value]="ticketPattern()"
            [attr.aria-invalid]="errors().ticketPattern ? 'true' : null"
            (input)="ticketPattern.set(readValue($event))"
          />
          @if (errors().ticketPattern) {
            <span class="field-error" role="alert">{{ errors().ticketPattern }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-slow-mo">{{ lang.t('ui.settings.slowMo') }}</label>
          <input
            id="setting-slow-mo"
            type="number"
            data-testid="setting-slow-mo"
            min="0"
            max="10000"
            [value]="slowMo()"
            [attr.aria-invalid]="errors().slowMo ? 'true' : null"
            (input)="slowMo.set(readValue($event))"
          />
          @if (errors().slowMo) {
            <span class="field-error" role="alert">{{ errors().slowMo }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-viewport-width">{{ lang.t('ui.settings.viewportWidth') }}</label>
          <input
            id="setting-viewport-width"
            type="number"
            data-testid="setting-viewport-width"
            min="200"
            max="7680"
            [value]="viewportWidth()"
            [attr.aria-invalid]="errors().viewportWidth ? 'true' : null"
            (input)="viewportWidth.set(readValue($event))"
          />
          @if (errors().viewportWidth) {
            <span class="field-error" role="alert">{{ errors().viewportWidth }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-viewport-height">{{ lang.t('ui.settings.viewportHeight') }}</label>
          <input
            id="setting-viewport-height"
            type="number"
            data-testid="setting-viewport-height"
            min="200"
            max="4320"
            [value]="viewportHeight()"
            [attr.aria-invalid]="errors().viewportHeight ? 'true' : null"
            (input)="viewportHeight.set(readValue($event))"
          />
          @if (errors().viewportHeight) {
            <span class="field-error" role="alert">{{ errors().viewportHeight }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-crf">{{ lang.t('ui.settings.crf') }}</label>
          <input
            id="setting-crf"
            type="number"
            data-testid="setting-crf"
            min="0"
            max="51"
            aria-describedby="setting-crf-help"
            [value]="crf()"
            [attr.aria-invalid]="errors().crf ? 'true' : null"
            (input)="crf.set(readValue($event))"
          />
          <span id="setting-crf-help" class="field-help">{{ lang.t('ui.settings.crfHelp') }}</span>
          @if (errors().crf) {
            <span class="field-error" role="alert">{{ errors().crf }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-max-size">{{ lang.t('ui.settings.maxSizeMb') }}</label>
          <input
            id="setting-max-size"
            type="number"
            data-testid="setting-max-size"
            min="1"
            max="1024"
            step="any"
            aria-describedby="setting-max-size-help"
            [value]="maxSizeMb()"
            [attr.aria-invalid]="errors().maxSizeMb ? 'true' : null"
            (input)="maxSizeMb.set(readValue($event))"
          />
          <span id="setting-max-size-help" class="field-help">{{
            lang.t('ui.settings.maxSizeHelp')
          }}</span>
          @if (errors().maxSizeMb) {
            <span class="field-error" role="alert">{{ errors().maxSizeMb }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-ffmpeg-path">{{ lang.t('ui.settings.ffmpegPath') }}</label>
          <input
            id="setting-ffmpeg-path"
            type="text"
            data-testid="setting-ffmpeg-path"
            [value]="ffmpegPath()"
            (input)="ffmpegPath.set(readValue($event))"
          />
        </div>

        <div class="field">
          <label for="setting-channel">{{ lang.t('ui.settings.channel') }}</label>
          <input
            id="setting-channel"
            type="text"
            data-testid="setting-channel"
            [value]="channel()"
            (input)="channel.set(readValue($event))"
          />
        </div>

        <div class="field">
          <label for="setting-port">{{ lang.t('ui.settings.port') }}</label>
          <input
            id="setting-port"
            type="number"
            data-testid="setting-port"
            min="0"
            max="65535"
            [value]="port()"
            [attr.aria-invalid]="errors().port ? 'true' : null"
            (input)="port.set(readValue($event))"
          />
          @if (errors().port) {
            <span class="field-error" role="alert">{{ errors().port }}</span>
          }
        </div>

        <div class="field">
          <label for="setting-session-lifetime">{{ lang.t('ui.settings.sessionLifetime') }}</label>
          <input
            id="setting-session-lifetime"
            type="number"
            data-testid="setting-session-lifetime"
            min="1"
            max="720"
            step="any"
            [value]="sessionLifetimeHours()"
            [attr.aria-invalid]="errors().sessionLifetimeHours ? 'true' : null"
            (input)="sessionLifetimeHours.set(readValue($event))"
          />
          @if (errors().sessionLifetimeHours) {
            <span class="field-error" role="alert">{{ errors().sessionLifetimeHours }}</span>
          }
        </div>
      </div>

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert">{{ errorMessage() }}</div>
      }

      @if (savedMessage()) {
        <div class="alert alert-success" role="status">{{ savedMessage() }}</div>
      }

      <div class="action-row">
        <button
          type="submit"
          class="btn btn-primary"
          data-testid="save-settings-btn"
          [disabled]="saving() || !isValid()"
        >
          {{ lang.t('ui.common.save') }}
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="restore-defaults-btn"
          [disabled]="saving()"
          (click)="restoreDefaults()"
        >
          {{ lang.t('ui.settings.restoreDefaults') }}
        </button>
      </div>
    </form>
  `,
})
export class SettingsFormComponent {
  readonly lang = inject(LanguageService);
  readonly languages = SUPPORTED_LANGUAGES;

  readonly settings = input.required<TakeproofSettings>();
  readonly ffmpeg = input<FfmpegStatus | null>(null);
  readonly saving = input<boolean>(false);
  readonly savedMessage = input<string | null>(null);
  readonly errorMessage = input<string | null>(null);
  readonly saveSettings = output<TakeproofSettings>();

  readonly langValue = signal<string>('');
  readonly evidenceLangValue = signal<string>('');
  readonly ticketPattern = signal<string>(DEFAULT_SETTINGS.ticketPattern);
  readonly slowMo = signal<string>(String(DEFAULT_SETTINGS.slowMo));
  readonly viewportWidth = signal<string>(String(DEFAULT_SETTINGS.viewportWidth));
  readonly viewportHeight = signal<string>(String(DEFAULT_SETTINGS.viewportHeight));
  readonly crf = signal<string>(String(DEFAULT_SETTINGS.crf));
  readonly maxSizeMb = signal<string>('');
  readonly ffmpegPath = signal<string>('');
  readonly channel = signal<string>('');
  readonly port = signal<string>(String(DEFAULT_SETTINGS.port));
  readonly sessionLifetimeHours = signal<string>(String(DEFAULT_SETTINGS.sessionLifetimeHours));

  constructor() {
    effect(() => {
      this.applySettings(this.settings());
    });
  }

  readonly errors = computed<SettingsValidationErrors>(() => {
    const issues: SettingsValidationErrors = {};

    const pattern = this.ticketPattern().trim();
    if (!pattern) {
      issues.ticketPattern = this.reason('nonEmpty');
    } else {
      try {
        new RegExp(pattern);
      } catch {
        issues.ticketPattern = this.reason('regex');
      }
    }

    const slowMoNum = Number(this.slowMo());
    if (
      this.slowMo().trim() === '' ||
      !Number.isFinite(slowMoNum) ||
      slowMoNum < 0 ||
      slowMoNum > 10000
    ) {
      issues.slowMo = this.reason('numberRange', { min: 0, max: 10_000 });
    }

    const vw = Number(this.viewportWidth());
    if (this.viewportWidth().trim() === '' || !Number.isInteger(vw) || vw < 200 || vw > 7680) {
      issues.viewportWidth = this.reason('integerRange', { min: 200, max: 7680 });
    }

    const vh = Number(this.viewportHeight());
    if (this.viewportHeight().trim() === '' || !Number.isInteger(vh) || vh < 200 || vh > 4320) {
      issues.viewportHeight = this.reason('integerRange', { min: 200, max: 4320 });
    }

    const crfNum = Number(this.crf());
    if (this.crf().trim() === '' || !Number.isInteger(crfNum) || crfNum < 0 || crfNum > 51) {
      issues.crf = this.reason('integerRange', { min: 0, max: 51 });
    }

    const maxSizeStr = this.maxSizeMb().trim();
    if (maxSizeStr !== '') {
      const maxNum = Number(maxSizeStr);
      if (!Number.isFinite(maxNum) || maxNum <= 0 || maxNum > 1024) {
        issues.maxSizeMb = this.reason('positiveUpTo', { max: 1024 });
      }
    }

    const portNum = Number(this.port());
    if (this.port().trim() === '' || !Number.isInteger(portNum) || portNum < 0 || portNum > 65535) {
      issues.port = this.reason('integerRange', { min: 0, max: 65535 });
    }

    const lifeNum = Number(this.sessionLifetimeHours());
    if (
      this.sessionLifetimeHours().trim() === '' ||
      !Number.isFinite(lifeNum) ||
      lifeNum <= 0 ||
      lifeNum > 720
    ) {
      issues.sessionLifetimeHours = this.reason('positiveUpTo', { max: 720 });
    }

    return issues;
  });

  readonly isValid = computed<boolean>(() => Object.keys(this.errors()).length === 0);

  /** The same reason that an error shows after a colon, here as a sentence of its own. */
  private reason(code: string, params?: Record<string, number>): string {
    const text = this.lang.t(`reason.${code}`, params);
    return text.charAt(0).toLocaleUpperCase(this.lang.currentLang()) + text.slice(1);
  }

  readValue(event: Event): string {
    return (event.target as HTMLInputElement | HTMLSelectElement).value;
  }

  restoreDefaults(): void {
    this.applySettings({ ...DEFAULT_SETTINGS });
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (!this.isValid()) {
      return;
    }

    const next: TakeproofSettings = {
      ticketPattern: this.ticketPattern().trim(),
      slowMo: Number(this.slowMo()),
      viewportWidth: Number(this.viewportWidth()),
      viewportHeight: Number(this.viewportHeight()),
      crf: Number(this.crf()),
      port: Number(this.port()),
      sessionLifetimeHours: Number(this.sessionLifetimeHours()),
    };

    const langVal = this.langValue().trim();
    if (langVal) {
      next.lang = langVal as LanguageCode;
    }
    const evLangVal = this.evidenceLangValue().trim();
    if (evLangVal) {
      next.evidenceLang = evLangVal as LanguageCode;
    }
    const maxSizeVal = this.maxSizeMb().trim();
    if (maxSizeVal !== '') {
      next.maxSizeMb = Number(maxSizeVal);
    }
    const ffVal = this.ffmpegPath().trim();
    if (ffVal) {
      next.ffmpegPath = ffVal;
    }
    const chVal = this.channel().trim();
    if (chVal) {
      next.channel = chVal;
    }

    this.saveSettings.emit(next);
  }

  private applySettings(s: TakeproofSettings): void {
    this.langValue.set(s.lang ?? '');
    this.evidenceLangValue.set(s.evidenceLang ?? '');
    this.ticketPattern.set(s.ticketPattern);
    this.slowMo.set(String(s.slowMo));
    this.viewportWidth.set(String(s.viewportWidth));
    this.viewportHeight.set(String(s.viewportHeight));
    this.crf.set(String(s.crf));
    this.maxSizeMb.set(s.maxSizeMb !== undefined ? String(s.maxSizeMb) : '');
    this.ffmpegPath.set(s.ffmpegPath ?? '');
    this.channel.set(s.channel ?? '');
    this.port.set(String(s.port));
    this.sessionLifetimeHours.set(String(s.sessionLifetimeHours));
  }
}
