import { Component, OnInit, inject, signal } from '@angular/core';
import { DEFAULT_SETTINGS, type TakeproofSettings } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import type { FfmpegStatus } from '../core/models';
import { SettingsFormComponent } from './settings-form.component';

@Component({
  selector: 'tp-settings',
  standalone: true,
  imports: [SettingsFormComponent],
  template: `
    <section class="screen">
      <h2>{{ lang.t('ui.settings.title') }}</h2>

      @if (portChanged()) {
        <div class="alert alert-warning" role="status" data-testid="port-restart-notice">
          {{ lang.t('ui.settings.portRestartNotice') }}
        </div>
      }

      <tp-settings-form
        [settings]="currentSettings()"
        [ffmpeg]="ffmpegStatus()"
        [saving]="saving()"
        [savedMessage]="savedMessage()"
        [errorMessage]="errorMessage()"
        (saveSettings)="onSave($event)"
      />
    </section>
  `,
})
export class SettingsComponent implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly currentSettings = signal<TakeproofSettings>({ ...DEFAULT_SETTINGS });
  readonly ffmpegStatus = signal<FfmpegStatus | null>(null);
  readonly saving = signal<boolean>(false);
  readonly savedMessage = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly portChanged = signal<boolean>(false);

  private initialPort: number | null = null;

  ngOnInit(): void {
    void this.events.whenReady().then(() => this.loadSettings());
  }

  async onSave(nextSettings: TakeproofSettings): Promise<void> {
    this.saving.set(true);
    this.savedMessage.set(null);
    this.errorMessage.set(null);

    try {
      const res = await this.api.saveSettings(nextSettings);
      this.currentSettings.set(res.settings);
      this.ffmpegStatus.set(res.ffmpeg);
      this.events.updateSettings(res.settings);

      if (res.settings.lang) {
        this.lang.setLanguage(res.settings.lang);
      }

      if (this.initialPort !== null && res.settings.port !== this.initialPort) {
        this.portChanged.set(true);
      }
      this.savedMessage.set(this.lang.t('ui.settings.saved'));
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.saving.set(false);
    }
  }

  private async loadSettings(): Promise<void> {
    try {
      const res = await this.api.getSettings();
      this.currentSettings.set(res.settings);
      this.ffmpegStatus.set(res.ffmpeg);
      this.events.updateSettings(res.settings);
      if (this.initialPort === null) {
        this.initialPort = res.settings.port;
      }
    } catch {
      this.currentSettings.set(this.events.settings());
      if (this.initialPort === null) {
        this.initialPort = this.events.settings().port;
      }
    }
  }
}
