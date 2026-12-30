import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { ApiClient, ApiError } from '../core/api.client';
import { LanguageService } from '../core/language.service';

@Component({
  selector: 'tp-folder-browser',
  standalone: true,
  template: `
    <section
      class="panel folder-browser"
      [attr.aria-label]="title() || lang.t('ui.project.folderBrowserTitle')"
    >
      <div class="panel-header">
        <h3>{{ title() || lang.t('ui.project.folderBrowserTitle') }}</h3>
        <button type="button" class="btn btn-secondary" (click)="cancelled.emit()">
          {{ lang.t('ui.common.close') }}
        </button>
      </div>

      <form class="inline-form" (submit)="onPathSubmit($event)">
        <div class="field grow">
          <label for="folder-path-input">{{ lang.t('ui.project.pathInput') }}</label>
          <input
            id="folder-path-input"
            type="text"
            data-testid="folder-path-input"
            [value]="typedPath()"
            (input)="onTypedPathInput($event)"
          />
        </div>
        <div class="field-actions">
          <button type="submit" class="btn btn-secondary" data-testid="folder-go-btn">Go</button>
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="folder-up-btn"
            [disabled]="parentPath() === null || loading()"
            (click)="goUp()"
          >
            &uarr; {{ lang.t('ui.project.parentFolder') }}
          </button>
        </div>
      </form>

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert">{{ errorMessage() }}</div>
      }

      @if (loading()) {
        <p class="muted" role="status">{{ lang.t('ui.common.loading') }}</p>
      } @else if (folders().length === 0) {
        <p class="muted">{{ lang.t('ui.project.emptyFolder') }}</p>
      } @else {
        <ul class="folder-list" role="list">
          @for (folder of folders(); track folder) {
            <li>
              <button type="button" class="folder-item" (click)="openSubfolder(folder)">
                <span aria-hidden="true">&#128193;</span>
                <span>{{ folder }}</span>
              </button>
            </li>
          }
        </ul>
      }

      <div class="action-row">
        <button
          type="button"
          class="btn btn-primary"
          data-testid="folder-choose-btn"
          [disabled]="!canChoose()"
          (click)="chooseCurrent()"
        >
          {{ lang.t('ui.project.chooseFolder') }}
        </button>
        <button type="button" class="btn btn-secondary" (click)="cancelled.emit()">
          {{ lang.t('ui.common.cancel') }}
        </button>
      </div>
    </section>
  `,
})
export class FolderBrowserComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly lang = inject(LanguageService);

  readonly initialPath = input<string>('');
  readonly title = input<string>('');
  readonly folderSelected = output<string>();
  readonly cancelled = output<void>();

  readonly currentPath = signal<string>('');
  readonly typedPath = signal<string>('');
  readonly parentPath = signal<string | null>(null);
  readonly folders = signal<string[]>([]);
  readonly loading = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  ngOnInit(): void {
    const start = this.initialPath().trim();
    this.typedPath.set(start);
    void this.navigateTo(start || undefined);
  }

  onTypedPathInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.typedPath.set(target.value);
  }

  onPathSubmit(event: Event): void {
    event.preventDefault();
    const target = this.typedPath().trim();
    void this.navigateTo(target || undefined);
  }

  goUp(): void {
    const parent = this.parentPath();
    if (parent !== null) {
      void this.navigateTo(parent);
    }
  }

  openSubfolder(folder: string): void {
    const nextPath = this.joinPath(this.currentPath(), folder);
    void this.navigateTo(nextPath);
  }

  canChoose(): boolean {
    return this.currentPath().trim().length > 0 || this.typedPath().trim().length > 0;
  }

  chooseCurrent(): void {
    const chosen = this.currentPath().trim() || this.typedPath().trim();
    if (chosen) {
      this.folderSelected.emit(chosen);
    }
  }

  async navigateTo(path?: string): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const res = await this.api.listFolders(path);
      this.currentPath.set(res.currentPath);
      this.typedPath.set(res.currentPath);
      this.parentPath.set(res.parentPath);
      this.folders.set(res.folders);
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

  private joinPath(base: string, segment: string): string {
    if (!base) {
      return segment;
    }
    if (base.endsWith('\\') || base.endsWith('/')) {
      return `${base}${segment}`;
    }
    const sep = base.includes('\\') ? '\\' : '/';
    return `${base}${sep}${segment}`;
  }
}
