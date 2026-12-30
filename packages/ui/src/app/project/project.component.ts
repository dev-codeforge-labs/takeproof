import { Component, OnInit, effect, inject, signal } from '@angular/core';
import type { RecentProject } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import { FolderBrowserComponent } from './folder-browser.component';

@Component({
  selector: 'tp-project',
  standalone: true,
  imports: [FolderBrowserComponent],
  template: `
    <section class="screen">
      <h2>{{ lang.t('ui.project.title') }}</h2>

      @if (events.activeProject(); as active) {
        <div class="card active-project-card" role="status">
          <h3>{{ lang.t('ui.project.active') }}</h3>
          <dl class="meta-grid">
            <dt>{{ lang.t('ui.project.testsFolder') }}</dt>
            <dd>{{ active.testsDir }}</dd>
            <dt>{{ lang.t('ui.project.outputFolder') }}</dt>
            <dd>{{ active.outputDir }}</dd>
            @if (active.baseUrl) {
              <dt>{{ lang.t('ui.session.origin') }}</dt>
              <dd>{{ active.baseUrl }}</dd>
            }
          </dl>
        </div>
      }

      <form class="card form-stack" (submit)="onSubmit($event)">
        <div class="field-with-button">
          <div class="field grow">
            <label for="tests-dir-input">{{ lang.t('ui.project.testsFolder') }}</label>
            <input
              id="tests-dir-input"
              type="text"
              data-testid="tests-dir-input"
              [value]="testsDir()"
              (input)="onTestsDirInput($event)"
            />
          </div>
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="browse-tests-btn"
            (click)="openBrowser('tests')"
          >
            {{ lang.t('ui.project.browse') }}
          </button>
        </div>

        <div class="field-with-button">
          <div class="field grow">
            <label for="output-dir-input">{{ lang.t('ui.project.outputFolder') }}</label>
            <input
              id="output-dir-input"
              type="text"
              data-testid="output-dir-input"
              [value]="outputDir()"
              (input)="onOutputDirInput($event)"
            />
          </div>
          <button
            type="button"
            class="btn btn-secondary"
            data-testid="browse-output-btn"
            (click)="openBrowser('output')"
          >
            {{ lang.t('ui.project.browse') }}
          </button>
        </div>

        @if (errorMessage()) {
          <div class="alert alert-danger" role="alert" data-testid="project-error">
            {{ errorMessage() }}
          </div>
        }

        <div class="action-row">
          <button
            type="submit"
            class="btn btn-primary"
            data-testid="select-project-btn"
            [disabled]="submitting()"
          >
            {{ lang.t('ui.project.select') }}
          </button>
        </div>
      </form>

      @if (browsingTarget(); as target) {
        <tp-folder-browser
          [initialPath]="target === 'tests' ? testsDir() : outputDir()"
          [title]="
            target === 'tests'
              ? lang.t('ui.project.testsFolder')
              : lang.t('ui.project.outputFolder')
          "
          (folderSelected)="onFolderSelected($event)"
          (cancelled)="browsingTarget.set(null)"
        />
      }

      <section class="card" data-testid="recent-projects">
        <h3>{{ lang.t('ui.project.recent') }}</h3>
        @if (events.recentProjects().length === 0) {
          <p class="muted">{{ lang.t('ui.project.noRecent') }}</p>
        } @else {
          <ul class="recent-list" role="list">
            @for (item of events.recentProjects(); track item.testsDir + '::' + item.outputDir) {
              <li class="recent-item">
                <div class="recent-paths">
                  <strong>{{ item.testsDir }}</strong>
                  <span class="muted">{{ item.outputDir }}</span>
                </div>
                <button type="button" class="btn btn-secondary" (click)="useRecent(item)">
                  {{ lang.t('ui.project.select') }}
                </button>
              </li>
            }
          </ul>
        }
      </section>
    </section>
  `,
})
export class ProjectComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly testsDir = signal<string>('');
  readonly outputDir = signal<string>('');
  readonly submitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly browsingTarget = signal<'tests' | 'output' | null>(null);

  constructor() {
    effect(() => {
      const active = this.events.activeProject();
      if (active) {
        if (!this.testsDir()) {
          this.testsDir.set(active.testsDir);
        }
        if (!this.outputDir()) {
          this.outputDir.set(active.outputDir);
        }
      }
    });
  }

  ngOnInit(): void {
    void this.loadProjects();
  }

  onTestsDirInput(event: Event): void {
    this.testsDir.set((event.target as HTMLInputElement).value);
  }

  onOutputDirInput(event: Event): void {
    this.outputDir.set((event.target as HTMLInputElement).value);
  }

  openBrowser(target: 'tests' | 'output'): void {
    this.browsingTarget.set(target);
  }

  onFolderSelected(path: string): void {
    if (this.browsingTarget() === 'tests') {
      this.testsDir.set(path);
    } else if (this.browsingTarget() === 'output') {
      this.outputDir.set(path);
    }
    this.browsingTarget.set(null);
  }

  async onSubmit(event: Event): Promise<void> {
    event.preventDefault();
    await this.selectProject(this.testsDir().trim(), this.outputDir().trim());
  }

  async useRecent(item: RecentProject): Promise<void> {
    this.testsDir.set(item.testsDir);
    this.outputDir.set(item.outputDir);
    await this.selectProject(item.testsDir, item.outputDir, item.configPath);
  }

  private async loadProjects(): Promise<void> {
    await this.events.whenReady();
    try {
      const res = await this.api.getProjects();
      this.events.updateActiveProject(res.activeProject, res.recentProjects);
      if (res.activeProject) {
        if (!this.testsDir()) this.testsDir.set(res.activeProject.testsDir);
        if (!this.outputDir()) this.outputDir.set(res.activeProject.outputDir);
      }
    } catch {
      // Initial auth or server state may still be loading
    }
  }

  private async selectProject(
    testsDir: string,
    outputDir: string,
    configPath?: string,
  ): Promise<void> {
    this.errorMessage.set(null);
    if (!testsDir || !outputDir) {
      this.errorMessage.set(
        this.lang.t('error.INVALID_OPTION', {
          option: !testsDir ? 'testsDir' : 'outputDir',
          reason: 'required',
          reasonCode: 'required',
        }),
      );
      return;
    }

    this.submitting.set(true);
    try {
      const res = await this.api.selectProject(testsDir, outputDir, configPath);
      this.events.updateActiveProject(res.activeProject, res.recentProjects);
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.submitting.set(false);
    }
  }
}
