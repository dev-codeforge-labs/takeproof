import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { isPublishableOutcome } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import type { PublishedEvidenceEntry, PublishedTicketSummary } from '../core/models';
import { GalleryComponent, type GalleryImage } from './gallery.component';

@Component({
  selector: 'tp-evidence',
  standalone: true,
  imports: [GalleryComponent],
  template: `
    <section class="screen">
      <div class="screen-header">
        <h2>{{ lang.t('ui.evidence.title') }}</h2>
        <button
          type="button"
          class="btn btn-secondary"
          data-testid="refresh-evidence-btn"
          [disabled]="loading()"
          (click)="loadEvidence()"
        >
          {{ lang.t('ui.evidence.refresh') }}
        </button>
      </div>

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert">{{ errorMessage() }}</div>
      }

      @if (loading()) {
        <p class="muted" role="status">{{ lang.t('ui.common.loading') }}</p>
      } @else if (tickets().length === 0) {
        <div class="card">
          <p class="muted">{{ lang.t('ui.evidence.noEvidence') }}</p>
        </div>
      } @else {
        <div class="card toolbar-row">
          <div class="field grow">
            <label for="evidence-ticket-select">{{ lang.t('ui.tests.ticketFilter') }}</label>
            <select
              id="evidence-ticket-select"
              data-testid="evidence-ticket-select"
              [value]="selectedTicketName()"
              (change)="onTicketChange($event)"
            >
              @for (ticket of tickets(); track ticket.ticket) {
                <option [value]="ticket.ticket">
                  {{ ticket.ticket }} ({{
                    lang.t('summary.passedCount', { count: ticket.passedCount })
                  }}, {{ lang.t('summary.failedCount', { count: ticket.failedCount }) }})
                </option>
              }
            </select>
          </div>

          @if (selectedTicket(); as activeTicket) {
            <a
              class="btn btn-primary"
              data-testid="download-zip-btn"
              [href]="ticketZipUrl(activeTicket.ticket)"
              [attr.download]="activeTicket.ticket + '.zip'"
            >
              {{ lang.t('ui.evidence.downloadZip') }}
            </a>
          }
        </div>

        @if (selectedTicket(); as activeTicket) {
          <section class="evidence-section" data-testid="passed-evidence">
            <h3>{{ lang.t('ui.evidence.passedTab') }} ({{ passedEntries().length }})</h3>
            @if (passedEntries().length === 0) {
              <p class="muted">{{ lang.t('ui.common.none') }}</p>
            } @else {
              @for (entry of passedEntries(); track entry.folder) {
                <article class="card evidence-card">
                  <div class="card-header">
                    <h4>{{ entry.evidence.title }}</h4>
                    <span class="badge badge-success">
                      <span aria-hidden="true">{{
                        entry.evidence.outcome === 'passed-on-retry' ? '↻' : '✓'
                      }}</span>
                      <span>{{ lang.t('outcome.' + entry.evidence.outcome) }}</span>
                    </span>
                  </div>

                  <p class="muted small">
                    {{ lang.t('summary.project', { name: entry.evidence.projectName }) }} &middot;
                    {{ lang.t('summary.attempts', { count: entry.evidence.attempts }) }} &middot;
                    {{ lang.t('summary.assertions', { count: entry.evidence.assertionCount }) }}
                    &middot;
                    {{
                      lang.t('summary.totalSize', {
                        size: lang.formatBytes(entry.evidence.totalBytes),
                      })
                    }}
                  </p>

                  @if (entry.evidence.warnings.length > 0) {
                    <div
                      class="warnings-row"
                      role="list"
                      [attr.aria-label]="lang.t('summary.warnings')"
                    >
                      @for (warning of entry.evidence.warnings; track warning) {
                        <span
                          class="badge badge-warning"
                          role="listitem"
                          [attr.data-warning]="warning"
                        >
                          <span aria-hidden="true">⚠</span>
                          <span>{{ lang.t('warning.' + warning) }}</span>
                        </span>
                      }
                    </div>
                  }

                  @if (entry.evidence.images.length > 0) {
                    <tp-gallery [images]="buildGalleryImages(activeTicket.ticket, entry)" />
                  }

                  @if (entry.evidence.videos.length > 0) {
                    <div class="video-list">
                      @for (video of entry.evidence.videos; track video.fileName) {
                        <figure class="video-item">
                          <video
                            controls
                            preload="metadata"
                            class="evidence-video"
                            [src]="mediaUrl(activeTicket.ticket, entry, video.fileName)"
                          ></video>
                          <figcaption class="muted small">
                            {{ video.fileName }} ({{ lang.formatBytes(video.sizeBytes) }})
                          </figcaption>
                        </figure>
                      }
                    </div>
                  }

                  @if (entry.evidence.images.length === 0 && entry.evidence.videos.length === 0) {
                    <p class="muted">{{ lang.t('summary.noMedia') }}</p>
                  }
                </article>
              }
            }
          </section>

          <section class="evidence-section" data-testid="failed-evidence">
            <h3>{{ lang.t('ui.evidence.failedTab') }} ({{ failedEntries().length }})</h3>
            @if (failedEntries().length === 0) {
              <p class="muted">{{ lang.t('ui.common.none') }}</p>
            } @else {
              @for (entry of failedEntries(); track entry.folder) {
                <article class="card evidence-card evidence-card-failed">
                  <div class="card-header">
                    <h4>{{ entry.evidence.title }}</h4>
                    <span class="badge badge-danger">
                      <span aria-hidden="true">✕</span>
                      <span>{{ lang.t('outcome.' + entry.evidence.outcome) }}</span>
                    </span>
                  </div>

                  <p class="muted small">
                    {{ lang.t('summary.project', { name: entry.evidence.projectName }) }} &middot;
                    {{ lang.t('summary.attempts', { count: entry.evidence.attempts }) }}
                  </p>

                  @if (entry.evidence.warnings.length > 0) {
                    <div
                      class="warnings-row"
                      role="list"
                      [attr.aria-label]="lang.t('summary.warnings')"
                    >
                      @for (warning of entry.evidence.warnings; track warning) {
                        <span
                          class="badge badge-warning"
                          role="listitem"
                          [attr.data-warning]="warning"
                        >
                          <span aria-hidden="true">⚠</span>
                          <span>{{ lang.t('warning.' + warning) }}</span>
                        </span>
                      }
                    </div>
                  }

                  @if (entry.evidence.images.length > 0) {
                    <tp-gallery [images]="buildGalleryImages(activeTicket.ticket, entry)" />
                  }

                  @if (entry.evidence.videos.length > 0) {
                    <div class="video-list">
                      @for (video of entry.evidence.videos; track video.fileName) {
                        <figure class="video-item">
                          <video
                            controls
                            preload="metadata"
                            class="evidence-video"
                            [src]="mediaUrl(activeTicket.ticket, entry, video.fileName)"
                          ></video>
                          <figcaption class="muted small">
                            {{ video.fileName }} ({{ lang.formatBytes(video.sizeBytes) }})
                          </figcaption>
                        </figure>
                      }
                    </div>
                  }
                </article>
              }
            }
          </section>
        }
      }
    </section>
  `,
})
export class EvidenceComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly outputDir = signal<string | null>(null);
  readonly tickets = signal<PublishedTicketSummary[]>([]);
  readonly selectedTicketName = signal<string>('');
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly selectedTicket = computed<PublishedTicketSummary | null>(() => {
    const list = this.tickets();
    if (list.length === 0) return null;
    return list.find((t) => t.ticket === this.selectedTicketName()) ?? list[0] ?? null;
  });

  readonly passedEntries = computed<PublishedEvidenceEntry[]>(() => {
    const ticket = this.selectedTicket();
    if (!ticket) return [];
    return ticket.entries.filter(
      (entry) => !entry.isFailed && isPublishableOutcome(entry.evidence.outcome),
    );
  });

  readonly failedEntries = computed<PublishedEvidenceEntry[]>(() => {
    const ticket = this.selectedTicket();
    if (!ticket) return [];
    return ticket.entries.filter((entry) => entry.isFailed);
  });

  ngOnInit(): void {
    void this.events.whenReady().then(() => this.loadEvidence());
  }

  onTicketChange(event: Event): void {
    this.selectedTicketName.set((event.target as HTMLSelectElement).value);
  }

  async loadEvidence(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const targetDir = this.events.activeProject()?.outputDir ?? this.events.lastRun()?.outputDir;
      const res = await this.api.getEvidence(targetDir);
      this.outputDir.set(res.outputDir);
      this.tickets.set(res.tickets);
      if (res.tickets.length > 0) {
        const stillExists = res.tickets.some((t) => t.ticket === this.selectedTicketName());
        if (!stillExists) {
          this.selectedTicketName.set(res.tickets[0]!.ticket);
        }
      }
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

  ticketZipUrl(ticket: string): string {
    return this.api.getTicketZipUrl(ticket, this.outputDir() ?? undefined);
  }

  mediaUrl(ticket: string, entry: PublishedEvidenceEntry, fileName: string): string {
    return this.api.getEvidenceFileUrl({
      outputDir: this.outputDir() ?? undefined,
      ticket,
      test: entry.folder,
      file: fileName,
      failed: entry.isFailed,
    });
  }

  buildGalleryImages(ticket: string, entry: PublishedEvidenceEntry): GalleryImage[] {
    const total = entry.evidence.images.length;
    return entry.evidence.images.map((img, index) => ({
      src: this.mediaUrl(ticket, entry, img.fileName),
      fileName: img.fileName,
      label: img.label,
      sizeBytes: img.sizeBytes,
      alt: `${entry.evidence.title} — ${img.label ?? img.fileName} (${index + 1}/${total})`,
    }));
  }
}
