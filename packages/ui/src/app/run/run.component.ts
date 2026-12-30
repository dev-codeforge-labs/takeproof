import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import { RunProgressComponent } from './run-progress.component';

@Component({
  selector: 'tp-run',
  standalone: true,
  imports: [RunProgressComponent],
  template: `
    <section class="screen">
      <h2>{{ lang.t('ui.run.title') }}</h2>

      @if (cancelError()) {
        <div class="alert alert-danger" role="alert">{{ cancelError() }}</div>
      }

      <tp-run-progress
        [activeRun]="events.activeRun()"
        [testItems]="events.runTests()"
        [logs]="events.runLogs()"
        [cancelling]="cancelling()"
        [runErrorText]="translatedRunError()"
        (cancelRequested)="cancelRun()"
      />
    </section>
  `,
})
export class RunComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly cancelling = signal<boolean>(false);
  readonly cancelError = signal<string | null>(null);

  readonly translatedRunError = computed<string | null>(() => {
    const err = this.events.runError();
    if (!err) return null;
    return this.lang.t(`error.${err.code}`, err.params);
  });

  ngOnInit(): void {
    void this.events.whenReady().then(() => this.events.refreshState());
  }

  async cancelRun(): Promise<void> {
    this.cancelling.set(true);
    this.cancelError.set(null);
    try {
      await this.api.cancelRun();
      await this.events.refreshState();
    } catch (err: unknown) {
      this.cancelError.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.cancelling.set(false);
    }
  }
}
