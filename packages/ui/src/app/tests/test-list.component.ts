import { Component, computed, inject, input, output, signal } from '@angular/core';
import type { DiscoveredTest } from '@takeproof/contracts';
import { LanguageService } from '../core/language.service';

const PAGE_SIZE = 100;

@Component({
  selector: 'tp-test-list',
  standalone: true,
  template: `
    <div class="test-list-container">
      <div class="filter-bar">
        <div class="field grow">
          <label for="test-search-input">{{ lang.t('ui.tests.searchLabel') }}</label>
          <input
            id="test-search-input"
            type="search"
            data-testid="test-search-input"
            [value]="search()"
            (input)="onSearchInput($event)"
          />
        </div>

        <div class="field">
          <label for="test-ticket-filter">{{ lang.t('ui.tests.ticketFilter') }}</label>
          <select
            id="test-ticket-filter"
            data-testid="test-ticket-filter"
            [value]="ticketFilter()"
            (change)="onTicketChange($event)"
          >
            <option value="">{{ lang.t('ui.tests.allFilter') }}</option>
            @for (ticket of availableTickets(); track ticket) {
              <option [value]="ticket">{{ ticket }}</option>
            }
          </select>
        </div>

        <div class="field">
          <label for="test-project-filter">{{ lang.t('ui.tests.projectFilter') }}</label>
          <select
            id="test-project-filter"
            data-testid="test-project-filter"
            [value]="projectFilter()"
            (change)="onProjectChange($event)"
          >
            <option value="">{{ lang.t('ui.tests.allFilter') }}</option>
            @for (project of availableProjects(); track project) {
              <option [value]="project">{{ project }}</option>
            }
          </select>
        </div>
      </div>

      <div class="selection-bar">
        <div class="action-row">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-testid="select-visible-btn"
            [disabled]="filteredTests().length === 0"
            (click)="selectVisible()"
          >
            {{ lang.t('ui.tests.selectAll') }}
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            data-testid="clear-selection-btn"
            [disabled]="selectedIds().size === 0"
            (click)="clearSelection()"
          >
            {{ lang.t('ui.tests.clearSelection') }}
          </button>
        </div>

        <div class="selection-summary">
          <span>{{ lang.t('ui.tests.selectedCount', { count: selectedIds().size }) }}</span>
          @if (hiddenSelectedCount() > 0) {
            <span class="badge badge-info" data-testid="hidden-selected-count">
              {{ lang.t('ui.tests.hiddenSelected', { count: hiddenSelectedCount() }) }}
            </span>
          }
        </div>
      </div>

      @if (filteredTests().length === 0) {
        <p class="muted">{{ lang.t('ui.tests.noTests') }}</p>
      } @else {
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th scope="col" class="col-check">
                  <span class="sr-only">{{ lang.t('ui.tests.selectAll') }}</span>
                </th>
                <th scope="col">{{ lang.t('ui.tests.title') }}</th>
                <th scope="col">{{ lang.t('ui.tests.ticketFilter') }}</th>
                <th scope="col">{{ lang.t('ui.tests.projectFilter') }}</th>
              </tr>
            </thead>
            <tbody>
              @for (test of pagedTests(); track test.id) {
                <tr>
                  <td class="col-check">
                    <input
                      type="checkbox"
                      [id]="'test-check-' + test.id"
                      [attr.aria-label]="test.title"
                      [checked]="selectedIds().has(test.id)"
                      (change)="toggleTest(test.id)"
                    />
                  </td>
                  <td>
                    <label [for]="'test-check-' + test.id" class="test-title-label">
                      <span class="test-title">{{ test.title }}</span>
                      <span class="muted small">{{ test.file }}:{{ test.line }}</span>
                    </label>
                  </td>
                  <td>{{ test.tickets.join(', ') || lang.t('ui.common.none') }}</td>
                  <td>{{ test.projectName }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        @if (totalPages() > 1) {
          <div class="pagination-bar" role="navigation" aria-label="Pagination">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="safePage() <= 1"
              (click)="setPage(safePage() - 1)"
            >
              &larr;
            </button>
            <span>{{ safePage() }} / {{ totalPages() }} ({{ filteredTests().length }})</span>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              [disabled]="safePage() >= totalPages()"
              (click)="setPage(safePage() + 1)"
            >
              &rarr;
            </button>
          </div>
        }
      }
    </div>
  `,
})
export class TestListComponent {
  readonly lang = inject(LanguageService);

  readonly tests = input.required<DiscoveredTest[]>();
  readonly selectedIds = input.required<ReadonlySet<string>>();
  readonly selectionChange = output<ReadonlySet<string>>();

  readonly search = signal<string>('');
  readonly ticketFilter = signal<string>('');
  readonly projectFilter = signal<string>('');
  readonly page = signal<number>(1);

  readonly availableTickets = computed<string[]>(() => {
    const set = new Set<string>();
    for (const t of this.tests()) {
      for (const ticket of t.tickets) {
        set.add(ticket);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  });

  readonly availableProjects = computed<string[]>(() => {
    const set = new Set<string>();
    for (const t of this.tests()) {
      if (t.projectName) {
        set.add(t.projectName);
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  });

  readonly filteredTests = computed<DiscoveredTest[]>(() => {
    const q = this.search().trim().toLowerCase();
    const ticket = this.ticketFilter();
    const project = this.projectFilter();
    return this.tests().filter((test) => {
      if (ticket && !test.tickets.includes(ticket)) {
        return false;
      }
      if (project && test.projectName !== project) {
        return false;
      }
      if (q) {
        const haystack = [
          test.title,
          ...test.titlePath,
          test.file,
          test.projectName,
          ...test.tickets,
          ...test.tags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) {
          return false;
        }
      }
      return true;
    });
  });

  readonly totalPages = computed<number>(() =>
    Math.max(1, Math.ceil(this.filteredTests().length / PAGE_SIZE)),
  );

  readonly safePage = computed<number>(() => Math.min(this.page(), this.totalPages()));

  readonly pagedTests = computed<DiscoveredTest[]>(() => {
    const start = (this.safePage() - 1) * PAGE_SIZE;
    return this.filteredTests().slice(start, start + PAGE_SIZE);
  });

  readonly visibleSelectedCount = computed<number>(() => {
    const selected = this.selectedIds();
    let count = 0;
    for (const test of this.filteredTests()) {
      if (selected.has(test.id)) {
        count += 1;
      }
    }
    return count;
  });

  readonly hiddenSelectedCount = computed<number>(() =>
    Math.max(0, this.selectedIds().size - this.visibleSelectedCount()),
  );

  onSearchInput(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  onTicketChange(event: Event): void {
    this.ticketFilter.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
  }

  onProjectChange(event: Event): void {
    this.projectFilter.set((event.target as HTMLSelectElement).value);
    this.page.set(1);
  }

  setPage(next: number): void {
    this.page.set(Math.max(1, Math.min(next, this.totalPages())));
  }

  toggleTest(id: string): void {
    const next = new Set(this.selectedIds());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.selectionChange.emit(next);
  }

  selectVisible(): void {
    const next = new Set(this.selectedIds());
    for (const test of this.filteredTests()) {
      next.add(test.id);
    }
    this.selectionChange.emit(next);
  }

  clearSelection(): void {
    this.selectionChange.emit(new Set());
  }
}
