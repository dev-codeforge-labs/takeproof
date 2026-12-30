import { Component, OnInit, computed, inject, signal } from '@angular/core';
import type { ProposalDocument, RepairReason, SessionInfo } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import type { FailureItem, RepairOutcomeItem, StartRepairRequest } from '../core/models';
import { DiffViewComponent } from './diff-view.component';

@Component({
  selector: 'tp-failures',
  standalone: true,
  imports: [DiffViewComponent],
  template: `
    <section class="screen">
      <div class="screen-header">
        <h2>{{ lang.t('ui.failures.title') }}</h2>
        <div class="action-row">
          <button
            type="button"
            class="btn btn-primary"
            data-testid="start-repair-btn"
            [disabled]="repairing() || !events.activeProject()"
            (click)="startRepair()"
          >
            {{ lang.t('ui.failures.startRepair') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="refresh-failures-btn"
            [disabled]="loading()"
            (click)="refreshAll()"
          >
            {{ lang.t('ui.evidence.refresh') }}
          </button>
        </div>
      </div>

      <div class="alert alert-info" role="note" data-testid="repair-notice">
        {{ lang.t('cli.repairNotice') }}
      </div>

      <div class="card run-controls">
        <div class="field">
          <label for="repair-session-select">{{ lang.t('ui.tests.sessionSelect') }}</label>
          <select
            id="repair-session-select"
            data-testid="repair-session-select"
            [disabled]="repairing() || busyProposalId() !== null"
            (change)="onSessionChange($event)"
          >
            <option value="" [selected]="!selectedSession()">{{ lang.t('ui.common.none') }}</option>
            @for (session of sessions(); track session.id) {
              <option [value]="session.name" [selected]="session.name === selectedSession()">
                {{ session.name }} ({{ session.origin }})
              </option>
            }
          </select>
        </div>
      </div>

      @if (repairing()) {
        <div class="alert alert-info" role="status">
          {{ lang.t('repair.searching') }}
        </div>
      }

      @if (statusMessage()) {
        <div class="alert alert-success" role="status" data-testid="repair-status">
          {{ statusMessage() }}
        </div>
      }

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert" data-testid="failures-error">
          {{ errorMessage() }}
        </div>
      }

      @if (pendingCandidates().length > 0) {
        <section class="screen" data-testid="pending-candidates-section">
          <h3>
            {{ lang.t('ui.failures.pendingCandidatesTitle') }} ({{ pendingCandidates().length }})
          </h3>
          @for (item of pendingCandidates(); track item) {
            <article class="card proposal-card" data-testid="pending-candidate-card">
              <h4>{{ item.testTitle }}</h4>
              @if (item.file) {
                <p class="muted small">{{ item.file }}:{{ item.line }}</p>
              }
              <p>
                <code class="inline-code">{{ item.selectorText }}</code>
                <span aria-hidden="true"> → </span>
                <code class="inline-code">{{ item.pendingCandidate!.locatorExpression }}</code>
              </p>
              <div class="alert alert-warning" role="note">
                @if (item.explanation) {
                  <p>{{ asSentence(formatReason(item.explanation)) }}</p>
                }
                <p>{{ lang.t('repair.candidateWarning', { count: 3 }) }}</p>
              </div>
              <div class="action-row">
                <button
                  type="button"
                  class="btn btn-secondary"
                  data-testid="confirm-candidate-btn"
                  [disabled]="repairing() || busyProposalId() !== null"
                  (click)="confirmCandidate(item)"
                >
                  {{ lang.t('ui.failures.tryCandidate') }}
                </button>
              </div>
            </article>
          }
        </section>
      }

      <section class="screen" data-testid="proposals-section">
        <h3>{{ lang.t('ui.failures.proposalsTitle') }} ({{ pendingProposals().length }})</h3>

        @if (pendingProposals().length === 0) {
          <div class="card">
            <p class="muted">{{ lang.t('ui.failures.noProposals') }}</p>
          </div>
        } @else {
          @for (p of pendingProposals(); track p.id) {
            <article class="card proposal-card" data-testid="proposal-card">
              <div class="card-header">
                <div>
                  <h4>{{ p.testTitle || p.testId }}</h4>
                  <p class="muted small">
                    {{ p.filePath }}:{{ p.line }} &middot;
                    {{ lang.t('ui.failures.affectedTests', { count: p.affectedTests.length }) }}
                  </p>
                </div>
                <div class="action-row">
                  <span
                    class="badge"
                    [class.badge-success]="p.confidence === 'high'"
                    [class.badge-warning]="p.confidence === 'medium'"
                    [class.badge-danger]="p.confidence === 'low'"
                    data-testid="proposal-confidence"
                  >
                    <span>{{ lang.t('repair.confidence.' + p.confidence) }}</span>
                    <span>({{ p.score }})</span>
                  </span>
                </div>
              </div>

              @if (p.usedInAssertion) {
                <div
                  class="alert alert-warning"
                  role="alert"
                  data-testid="proposal-assertion-warning"
                >
                  <span aria-hidden="true">⚠</span>
                  {{ lang.t('repair.assertionWarning') }}
                </div>
              }

              @if (!p.editable) {
                <div class="alert alert-warning" role="status" data-testid="proposal-not-editable">
                  <strong>{{ lang.t('ui.failures.notEditable') }}</strong>
                  @if (p.nonEditable) {
                    <span> — {{ formatReason(p.nonEditable) }}</span>
                  } @else if (p.nonEditableReason) {
                    <span> — {{ p.nonEditableReason }}</span>
                  }
                </div>
              }

              @if (p.reasons.length > 0) {
                <ul class="reasons-list" role="list">
                  @for (reason of p.reasons; track $index) {
                    <li>{{ formatReason(reason) }}</li>
                  }
                </ul>
              }

              @if (p.diff) {
                <tp-diff-view [diff]="p.diff" />
              }

              @if (p.alternatives.length > 0) {
                <div class="alternatives-block">
                  <h5>{{ lang.t('ui.failures.alternatives') }}</h5>
                  <ul class="alternatives-list" role="list">
                    @for (alt of p.alternatives; track alt.locatorExpression) {
                      <li class="alternative-row">
                        <div class="alternative-info">
                          <code class="inline-code">{{ alt.locatorExpression }}</code>
                          <span class="muted small">
                            {{ lang.t('repair.confidence.' + alt.confidence) }} ({{ alt.score }})
                          </span>
                        </div>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          data-testid="try-candidate-btn"
                          [disabled]="busyProposalId() === p.id"
                          (click)="tryCandidate(p.id, alt.locatorExpression)"
                        >
                          {{ lang.t('ui.failures.tryCandidate') }}
                        </button>
                      </li>
                    }
                  </ul>
                </div>
              }

              @if (trialResults()[p.id]; as trialMsg) {
                <div class="alert alert-info" role="status" data-testid="trial-result">
                  {{ trialMsg }}
                </div>
              }

              <div class="action-row">
                @if (p.editable) {
                  <button
                    type="button"
                    class="btn btn-primary"
                    data-testid="apply-proposal-btn"
                    [disabled]="busyProposalId() === p.id"
                    (click)="applyProposal(p)"
                  >
                    {{ lang.t('ui.failures.applyProposal') }}
                  </button>
                }
                <button
                  type="button"
                  class="btn btn-secondary"
                  data-testid="discard-proposal-btn"
                  [disabled]="busyProposalId() === p.id"
                  (click)="discardProposal(p)"
                >
                  {{ lang.t('ui.failures.discardProposal') }}
                </button>
              </div>
            </article>
          }
        }
      </section>

      @if (loading()) {
        <p class="muted" role="status">{{ lang.t('ui.common.loading') }}</p>
      } @else if (failures().length === 0) {
        <div class="card">
          <p class="muted">{{ lang.t('ui.failures.noFailures') }}</p>
        </div>
      } @else {
        @for (item of failures(); track item.testId) {
          <article class="card failure-card" data-testid="failure-card">
            <div class="card-header">
              <h3>{{ item.title }}</h3>
              <span class="badge badge-danger">
                <span aria-hidden="true">✕</span>
                <span>{{ lang.t('diagnosis.' + item.diagnosis.code + '.title') }}</span>
              </span>
            </div>

            <p class="muted small">
              {{ lang.t('summary.project', { name: item.projectName }) }} &middot;
              {{
                lang.t('summary.sourceLocation', {
                  file: item.diagnosis.file || item.file,
                  line: item.diagnosis.line || item.line,
                })
              }}
            </p>

            <div class="diagnosis-block">
              <p>
                <strong>{{ lang.t('summary.diagnosisTitle') }}:</strong>
                {{ lang.t('diagnosis.' + item.diagnosis.code + '.explanation') }}
              </p>
              <p>
                <strong>{{ lang.t('summary.nextStep') }}:</strong>
                {{ lang.t('diagnosis.' + item.diagnosis.code + '.nextStep') }}
              </p>
            </div>

            @if (item.evidenceRef?.screenshotFile) {
              <figure class="failure-screenshot">
                <img
                  class="gallery-main-img"
                  [src]="screenshotUrl(item)"
                  [alt]="item.title + ' — ' + item.evidenceRef!.screenshotFile"
                  loading="lazy"
                />
              </figure>
            }

            <div class="original-error-block">
              <h4>{{ lang.t('summary.originalError') }}</h4>
              <pre class="log-viewer" data-testid="original-playwright-error">{{
                item.diagnosis.originalMessage
              }}</pre>
            </div>
          </article>
        }
      }
    </section>
  `,
})
export class FailuresComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly outputDir = signal<string | null>(null);
  readonly failures = signal<FailureItem[]>([]);
  readonly proposals = signal<ProposalDocument[]>([]);
  readonly sessions = signal<SessionInfo[]>([]);
  readonly selectedSession = signal<string>('');
  readonly pendingCandidates = signal<RepairOutcomeItem[]>([]);
  readonly loading = signal<boolean>(false);
  readonly repairing = signal<boolean>(false);
  readonly busyProposalId = signal<string | null>(null);
  readonly errorMessage = signal<string | null>(null);
  readonly statusMessage = signal<string | null>(null);
  readonly trialResults = signal<Record<string, string>>({});

  readonly pendingProposals = computed<ProposalDocument[]>(() =>
    this.proposals().filter((p) => p.status === 'pending'),
  );

  ngOnInit(): void {
    void this.events.whenReady().then(() => {
      void this.loadSessions();
      return this.refreshAll();
    });
  }

  onSessionChange(event: Event): void {
    this.selectedSession.set((event.target as HTMLSelectElement).value);
  }

  private async loadSessions(): Promise<void> {
    try {
      const { sessions } = await this.api.getSessions();
      this.sessions.set(sessions);
      // The tests that failed signed in with this session, unless it was deleted since then
      const last = this.events.lastRunSession();
      if (sessions.some((s) => s.name === last)) this.selectedSession.set(last);
    } catch {
      // Without the list, a repair still works for applications that need no session
    }
  }

  private sessionParams(): { sessionName?: string } {
    return this.selectedSession() ? { sessionName: this.selectedSession() } : {};
  }

  async refreshAll(): Promise<void> {
    await Promise.all([this.loadFailures(), this.loadProposals()]);
  }

  async loadFailures(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const res = await this.api.getFailures();
      this.outputDir.set(res.outputDir);
      this.failures.set(res.failures);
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

  async loadProposals(): Promise<void> {
    try {
      const res = await this.api.getProposals();
      this.proposals.set(res.proposals);
    } catch {
      // Repair routes may not be enabled in all server configurations
    }
  }

  startRepair(): Promise<void> {
    return this.searchRepairs({}, () => true);
  }

  /** Tries the one candidate of a card. The others keep waiting for their own confirmation. */
  confirmCandidate(item: RepairOutcomeItem): Promise<void> {
    const { locatorExpression } = item.pendingCandidate!;
    return this.searchRepairs(
      { confirmed: { test: item.test, locatorExpression } },
      (pending) => pending === item,
    );
  }

  private async searchRepairs(
    request: StartRepairRequest,
    isAnswered: (pending: RepairOutcomeItem) => boolean,
  ): Promise<void> {
    this.repairing.set(true);
    this.errorMessage.set(null);
    this.statusMessage.set(null);
    try {
      const testsDir = this.events.activeProject()?.testsDir;
      const res = await this.api.startRepair({
        ...(testsDir ? { testsDir } : {}),
        ...this.sessionParams(),
        ...request,
      });
      this.pendingCandidates.update((previous) => [
        ...previous.filter((pending) => !isAnswered(pending)),
        ...res.outcomes.filter((o) => o.status === 'needs-confirmation' && o.pendingCandidate),
      ]);
      await this.loadProposals();
      const failedTrial = res.outcomes.find((o) => o.status === 'trial-failed' && o.explanation);
      if (res.proposals.length > 0) {
        const first = res.proposals[0]!;
        this.statusMessage.set(
          this.lang.t('repair.proposalCreated', {
            id: first.id,
            file: first.filePath,
            line: first.line,
            confidence: this.lang.t(`repair.confidence.${first.confidence}`),
          }),
        );
      } else if (failedTrial) {
        this.errorMessage.set(
          `${failedTrial.testTitle}: ${this.formatReason(failedTrial.explanation!)}`,
        );
      } else if (this.pendingCandidates().length === 0) {
        this.statusMessage.set(this.lang.t('ui.failures.noProposals'));
      }
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.repairing.set(false);
    }
  }

  async tryCandidate(proposalId: string, locatorExpression: string): Promise<void> {
    this.busyProposalId.set(proposalId);
    this.errorMessage.set(null);
    try {
      const res = await this.api.tryProposalCandidate(proposalId, {
        locatorExpression,
        ...this.sessionParams(),
      });
      const summary = res.passedAll
        ? `${this.lang.t('outcome.passed')} (${res.runsPassed}/3)`
        : `${this.lang.t('outcome.failed')} (${res.runsPassed}/3)`;
      this.trialResults.update((prev) => ({ ...prev, [proposalId]: summary }));
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busyProposalId.set(null);
    }
  }

  async applyProposal(proposal: ProposalDocument): Promise<void> {
    this.busyProposalId.set(proposal.id);
    this.errorMessage.set(null);
    this.statusMessage.set(null);
    try {
      const res = await this.api.applyProposal(
        proposal.id,
        proposal.diffHash,
        this.sessionParams().sessionName,
      );
      this.statusMessage.set(
        this.lang.t('repair.proposalApplied', {
          id: proposal.id,
          file: proposal.filePath,
          count: res.verifiedCount,
        }),
      );
      await this.loadProposals();
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busyProposalId.set(null);
    }
  }

  async discardProposal(proposal: ProposalDocument): Promise<void> {
    this.busyProposalId.set(proposal.id);
    this.errorMessage.set(null);
    this.statusMessage.set(null);
    try {
      await this.api.discardProposal(proposal.id);
      this.statusMessage.set(this.lang.t('repair.proposalDiscarded', { id: proposal.id }));
      await this.loadProposals();
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busyProposalId.set(null);
    }
  }

  formatReason(reason: RepairReason): string {
    return this.lang.t(`reason.${reason.code}`, reason.params);
  }

  /** Reasons are written to follow a colon. */
  asSentence(text: string): string {
    return `${text.charAt(0).toLocaleUpperCase(this.lang.currentLang())}${text.slice(1)}.`;
  }

  screenshotUrl(item: FailureItem): string {
    const ref = item.evidenceRef;
    if (!ref?.screenshotFile) return '';
    return this.api.getEvidenceFileUrl({
      outputDir: this.outputDir() ?? undefined,
      ticket: ref.ticket,
      test: ref.folder,
      file: ref.screenshotFile,
      failed: true,
    });
  }
}
