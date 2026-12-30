import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import type { DiscoveredTest, SessionInfo } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import { TestListComponent } from './test-list.component';

@Component({
  selector: 'tp-tests',
  standalone: true,
  imports: [TestListComponent],
  template: `
    <section class="screen">
      <div class="screen-header">
        <h2>{{ lang.t('ui.tests.title') }}</h2>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="reload-tests-btn"
          [disabled]="loading()"
          (click)="loadTests()"
        >
          {{ lang.t('ui.tests.reload') }}
        </button>
      </div>

      @if (targetOrigin()) {
        <div class="alert alert-info" role="note" data-testid="target-app-notice">
          {{ lang.t('ui.tests.targetNotice', { origin: targetOrigin() }) }}
        </div>
      }

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert">{{ errorMessage() }}</div>
      }

      <div class="card run-controls">
        <div class="field">
          <label for="run-session-select">{{ lang.t('ui.tests.sessionSelect') }}</label>
          <select
            id="run-session-select"
            data-testid="run-session-select"
            [value]="selectedSession()"
            (change)="onSessionChange($event)"
          >
            <option value="">{{ lang.t('ui.common.none') }}</option>
            @for (session of sessions(); track session.id) {
              <option [value]="session.name">{{ session.name }} ({{ session.origin }})</option>
            }
          </select>
        </div>

        <div class="checkbox-field">
          <input
            id="run-learn-checkbox"
            type="checkbox"
            data-testid="run-learn-checkbox"
            [checked]="learnMode()"
            (change)="onLearnChange($event)"
          />
          <label for="run-learn-checkbox">{{ lang.t('ui.tests.learnOption') }}</label>
        </div>

        <button
          type="button"
          class="btn btn-primary"
          data-testid="start-run-btn"
          [disabled]="starting() || !events.activeProject()"
          (click)="startRun()"
        >
          {{ lang.t('ui.tests.startRun') }}
        </button>
      </div>

      <div class="card">
        @if (loading()) {
          <p class="muted" role="status">{{ lang.t('ui.common.loading') }}</p>
        } @else {
          <tp-test-list
            [tests]="tests()"
            [selectedIds]="selectedIds()"
            (selectionChange)="selectedIds.set($event)"
          />
        }
      </div>
    </section>
  `,
})
export class TestsComponent implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly router = inject(Router);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly tests = signal<DiscoveredTest[]>([]);
  readonly sessions = signal<SessionInfo[]>([]);
  readonly selectedIds = signal<ReadonlySet<string>>(new Set());
  readonly selectedSession = signal<string>('');
  readonly learnMode = signal<boolean>(false);
  readonly loading = signal<boolean>(false);
  readonly starting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly targetOrigin = computed<string>(() => {
    const active = this.events.activeProject();
    if (!active) return '';
    if (active.baseUrl) return active.baseUrl;
    const chosenSession = this.sessions().find((s) => s.name === this.selectedSession());
    if (chosenSession) return chosenSession.origin;
    return active.testsDir;
  });

  ngOnInit(): void {
    void this.initScreen();
  }

  private async initScreen(): Promise<void> {
    await this.events.whenReady();
    await this.loadSessions();
    if (this.events.activeProject()) {
      await this.loadTests();
    }
  }

  onSessionChange(event: Event): void {
    this.selectedSession.set((event.target as HTMLSelectElement).value);
  }

  onLearnChange(event: Event): void {
    this.learnMode.set((event.target as HTMLInputElement).checked);
  }

  async loadTests(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const res = await this.api.listTests();
      this.tests.set(res.tests);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async startRun(): Promise<void> {
    this.starting.set(true);
    this.errorMessage.set(null);
    try {
      const ids = [...this.selectedIds()];
      await this.api.startRun({
        ...(ids.length > 0 ? { selectedTestIds: ids } : {}),
        ...(this.selectedSession() ? { sessionName: this.selectedSession() } : {}),
        ...(this.learnMode() ? { learn: true } : {}),
        lang: this.lang.currentLang(),
      });
      this.events.lastRunSession.set(this.selectedSession());
      await this.router.navigate(['/run']);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.starting.set(false);
    }
  }

  private async loadSessions(): Promise<void> {
    try {
      const res = await this.api.getSessions();
      this.sessions.set(res.sessions);
    } catch {
      // Ignore if auth is not established yet
    }
  }
}
