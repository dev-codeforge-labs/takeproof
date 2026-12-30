import { Component, computed, inject, input, output } from '@angular/core';
import type { TestOutcome } from '@takeproof/contracts';
import { LanguageService } from '../core/language.service';
import type { ActiveRunInfo, RunTestItem } from '../core/models';

export interface OutcomeBadgeMeta {
  symbol: string;
  labelKey: string;
  cssClass: string;
}

const OUTCOME_META: Record<'running' | TestOutcome, OutcomeBadgeMeta> = {
  running: { symbol: '…', labelKey: 'ui.run.running', cssClass: 'badge-info' },
  passed: { symbol: '✓', labelKey: 'outcome.passed', cssClass: 'badge-success' },
  'passed-on-retry': {
    symbol: '↻',
    labelKey: 'outcome.passed-on-retry',
    cssClass: 'badge-warning',
  },
  failed: { symbol: '✕', labelKey: 'outcome.failed', cssClass: 'badge-danger' },
  'expected-failure': {
    symbol: '⚑',
    labelKey: 'outcome.expected-failure',
    cssClass: 'badge-neutral',
  },
  skipped: { symbol: '⊘', labelKey: 'outcome.skipped', cssClass: 'badge-neutral' },
};

@Component({
  selector: 'tp-run-progress',
  standalone: true,
  template: `
    <div class="run-progress">
      @if (activeRun(); as run) {
        <div class="card">
          <div class="screen-header">
            <div role="status" aria-live="polite" data-testid="run-status">
              <strong>{{ statusLabel(run.status) }}</strong>
              <span class="muted"> ({{ run.runId }})</span>
            </div>
            @if (run.status === 'running') {
              <button
                type="button"
                class="btn btn-danger"
                data-testid="cancel-run-btn"
                [disabled]="cancelling()"
                (click)="cancelRequested.emit()"
              >
                {{ lang.t('ui.run.cancelButton') }}
              </button>
            }
          </div>

          <div class="progress-block">
            <div class="progress-meta">
              <span>{{
                lang.t('ui.run.progressSummary', {
                  done: run.completedTests,
                  total: run.totalTests,
                })
              }}</span>
              <span>{{ percentComplete() }}%</span>
            </div>
            <div
              class="progress-track"
              role="progressbar"
              [attr.aria-valuenow]="run.completedTests"
              aria-valuemin="0"
              [attr.aria-valuemax]="run.totalTests || 1"
            >
              <div class="progress-fill" [style.width.%]="percentComplete()"></div>
            </div>
          </div>

          <div class="outcome-summary" role="list">
            <span class="badge badge-success" role="listitem">
              <span aria-hidden="true">✓</span>
              <span>{{ lang.t('summary.passedCount', { count: run.passed }) }}</span>
            </span>
            <span class="badge badge-danger" role="listitem">
              <span aria-hidden="true">✕</span>
              <span>{{ lang.t('summary.failedCount', { count: run.failed }) }}</span>
            </span>
            <span class="badge badge-neutral" role="listitem">
              <span aria-hidden="true">⊘</span>
              <span>{{ lang.t('summary.skippedCount', { count: run.skipped }) }}</span>
            </span>
            <span class="badge badge-neutral" role="listitem">
              <span aria-hidden="true">⚑</span>
              <span>{{
                lang.t('summary.expectedFailureCount', { count: run.expectedFailure })
              }}</span>
            </span>
          </div>
        </div>
      } @else {
        <div class="card">
          <p class="muted" role="status" data-testid="run-status">{{ lang.t('ui.run.idle') }}</p>
        </div>
      }

      @if (runErrorText()) {
        <div class="alert alert-danger" role="alert">{{ runErrorText() }}</div>
      }

      @if (testItems().length > 0) {
        <section class="card">
          <h3>{{ lang.t('ui.tests.title') }}</h3>
          <ul class="run-tests-list" role="list">
            @for (item of testItems(); track item.testId) {
              <li class="run-test-row" [attr.data-outcome]="item.status">
                <div class="run-test-info">
                  <span class="test-title">{{ item.title }}</span>
                  <span class="muted small">{{ item.projectName }}</span>
                </div>
                <span
                  class="badge"
                  [class]="badgeMeta(item.status).cssClass"
                  [attr.data-testid]="'outcome-badge-' + item.status"
                >
                  <span class="badge-symbol" aria-hidden="true">{{
                    badgeMeta(item.status).symbol
                  }}</span>
                  <span class="badge-text">{{ lang.t(badgeMeta(item.status).labelKey) }}</span>
                </span>
              </li>
            }
          </ul>
        </section>
      }

      <section class="card">
        <h3>{{ lang.t('ui.run.logTitle') }}</h3>
        @if (logs().length === 0) {
          <p class="muted">{{ lang.t('ui.common.none') }}</p>
        } @else {
          <pre class="log-viewer" data-testid="run-log">{{
            logs().join(
              '
'
            )
          }}</pre>
        }
      </section>
    </div>
  `,
})
export class RunProgressComponent {
  readonly lang = inject(LanguageService);

  readonly activeRun = input<ActiveRunInfo | null>(null);
  readonly testItems = input<RunTestItem[]>([]);
  readonly logs = input<string[]>([]);
  readonly cancelling = input<boolean>(false);
  readonly runErrorText = input<string | null>(null);
  readonly cancelRequested = output<void>();

  readonly percentComplete = computed<number>(() => {
    const run = this.activeRun();
    if (!run || run.totalTests <= 0) {
      return run && run.status === 'finished' ? 100 : 0;
    }
    return Math.min(100, Math.round((run.completedTests / run.totalTests) * 100));
  });

  statusLabel(status: ActiveRunInfo['status']): string {
    switch (status) {
      case 'running':
        return this.lang.t('ui.run.running');
      case 'finished':
        return this.lang.t('ui.run.finished');
      case 'cancelled':
        return this.lang.t('ui.run.cancelled');
      case 'failed':
        return this.lang.t('outcome.failed');
    }
  }

  badgeMeta(status: 'running' | TestOutcome): OutcomeBadgeMeta {
    return OUTCOME_META[status];
  }
}
