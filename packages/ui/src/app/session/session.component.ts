import { Component, OnInit, inject, signal } from '@angular/core';
import type { SessionInfo } from '@takeproof/contracts';
import { ApiClient, ApiError } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';

@Component({
  selector: 'tp-session',
  standalone: true,
  template: `
    <section class="screen">
      <h2>{{ lang.t('ui.session.title') }}</h2>

      <div class="alert alert-info" role="note">
        {{ lang.t('ui.session.privacyNotice') }}
      </div>

      @if (!events.activeProject()) {
        <div class="alert alert-warning" role="status">
          {{ lang.t('ui.session.noProject') }}
        </div>
      }

      @if (errorMessage()) {
        <div class="alert alert-danger" role="alert">{{ errorMessage() }}</div>
      }

      @if (statusMessage()) {
        <div class="alert alert-success" role="status">{{ statusMessage() }}</div>
      }

      @if (events.activeLogin(); as activeLogin) {
        <section
          class="card active-login-panel"
          role="region"
          [attr.aria-label]="lang.t('ui.session.newTitle')"
        >
          <h3>{{ lang.t('ui.session.newTitle') }}</h3>
          <p>{{ lang.t('session.loginPrompt', { name: activeLogin.name }) }}</p>
          <p class="muted">{{ activeLogin.loginUrl }}</p>
          <div class="action-row">
            <button
              type="button"
              class="btn btn-primary"
              data-testid="session-confirm-btn"
              [disabled]="busy()"
              (click)="confirmLogin()"
            >
              {{ lang.t('ui.session.confirmSave') }}
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              data-testid="session-cancel-btn"
              [disabled]="busy()"
              (click)="cancelLogin()"
            >
              {{ lang.t('ui.session.cancelLogin') }}
            </button>
          </div>
        </section>
      }

      <form class="card form-stack" (submit)="openLoginWindow($event)">
        <h3>{{ lang.t('ui.session.newTitle') }}</h3>

        <div class="field">
          <label for="session-name-input">{{ lang.t('ui.session.nameLabel') }}</label>
          <input
            id="session-name-input"
            type="text"
            data-testid="session-name-input"
            autocomplete="off"
            [value]="sessionName()"
            (input)="onNameInput($event)"
          />
        </div>

        <div class="field">
          <label for="session-url-input">{{ lang.t('ui.session.urlLabel') }}</label>
          <input
            id="session-url-input"
            type="url"
            data-testid="session-url-input"
            placeholder="https://example.com/login"
            [value]="loginUrl()"
            (input)="onUrlInput($event)"
          />
        </div>

        <div class="field">
          <label for="session-channel-input">{{ lang.t('ui.session.channelLabel') }}</label>
          <input
            id="session-channel-input"
            type="text"
            data-testid="session-channel-input"
            [value]="channel()"
            (input)="onChannelInput($event)"
          />
        </div>

        <div class="action-row">
          <button
            type="submit"
            class="btn btn-primary"
            data-testid="session-open-btn"
            [disabled]="busy() || !events.activeProject()"
          >
            {{ lang.t('ui.session.openWindow') }}
          </button>
        </div>
      </form>

      <section class="card">
        <h3>{{ lang.t('session.listHeader', { count: sessions().length }) }}</h3>
        @if (sessions().length === 0) {
          <p class="muted">{{ lang.t('session.listEmpty') }}</p>
        } @else {
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th scope="col">{{ lang.t('ui.session.nameLabel') }}</th>
                  <th scope="col">{{ lang.t('ui.session.origin') }}</th>
                  <th scope="col">{{ lang.t('ui.session.created') }}</th>
                  <th scope="col">{{ lang.t('ui.session.expires') }}</th>
                  <th scope="col">{{ lang.t('ui.session.check') }}</th>
                  <th scope="col">{{ lang.t('ui.common.delete') }}</th>
                </tr>
              </thead>
              <tbody>
                @for (session of sessions(); track session.id) {
                  <tr>
                    <td>{{ session.name }}</td>
                    <td>{{ session.origin }}</td>
                    <td>{{ lang.formatDate(session.createdAt) }}</td>
                    <td>{{ lang.formatDate(session.expiresAt) }}</td>
                    <td>
                      <div class="inline-cell">
                        <span
                          class="badge"
                          [class.badge-success]="getCheckState(session.name) === 'valid'"
                          [class.badge-danger]="getCheckState(session.name) === 'expired'"
                          data-testid="session-status"
                        >
                          @switch (getCheckState(session.name)) {
                            @case ('valid') {
                              <span aria-hidden="true">✓</span>
                              <span>{{ lang.t('ui.session.statusValid') }}</span>
                            }
                            @case ('expired') {
                              <span aria-hidden="true">✕</span>
                              <span>{{ lang.t('ui.session.statusExpired') }}</span>
                            }
                            @default {
                              <span>{{ lang.t('ui.session.statusUnchecked') }}</span>
                            }
                          }
                        </span>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          data-testid="session-check-btn"
                          [disabled]="busy() || !events.activeProject()"
                          (click)="checkSession(session)"
                        >
                          {{ lang.t('ui.session.check') }}
                        </button>
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        data-testid="session-delete-btn"
                        [disabled]="busy()"
                        (click)="requestDelete(session)"
                      >
                        {{ lang.t('ui.common.delete') }}
                      </button>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>

      @if (pendingDelete(); as toDelete) {
        <div class="dialog-backdrop" role="presentation">
          <div
            class="dialog-box"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-session-dialog-title"
          >
            <h3 id="delete-session-dialog-title">
              {{ lang.t('ui.session.deleteConfirm', { name: toDelete.name }) }}
            </h3>
            <div class="action-row">
              <button
                type="button"
                class="btn btn-danger"
                data-testid="confirm-dialog-accept"
                (click)="confirmDelete()"
              >
                {{ lang.t('ui.common.confirm') }}
              </button>
              <button
                type="button"
                class="btn btn-secondary"
                data-testid="confirm-dialog-cancel"
                (click)="pendingDelete.set(null)"
              >
                {{ lang.t('ui.common.cancel') }}
              </button>
            </div>
          </div>
        </div>
      }
    </section>
  `,
})
export class SessionComponent implements OnInit {
  private readonly api = inject(ApiClient);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly sessions = signal<SessionInfo[]>([]);
  readonly sessionName = signal<string>('');
  readonly loginUrl = signal<string>('');
  readonly channel = signal<string>('');
  readonly busy = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);
  readonly statusMessage = signal<string | null>(null);
  readonly checkStates = signal<Record<string, 'valid' | 'expired'>>({});
  readonly pendingDelete = signal<SessionInfo | null>(null);

  ngOnInit(): void {
    void this.loadSessions();
  }

  onNameInput(event: Event): void {
    this.sessionName.set((event.target as HTMLInputElement).value);
  }

  onUrlInput(event: Event): void {
    this.loginUrl.set((event.target as HTMLInputElement).value);
  }

  onChannelInput(event: Event): void {
    this.channel.set((event.target as HTMLInputElement).value);
  }

  getCheckState(name: string): 'valid' | 'expired' | undefined {
    return this.checkStates()[name];
  }

  async openLoginWindow(event: Event): Promise<void> {
    event.preventDefault();
    this.errorMessage.set(null);
    this.statusMessage.set(null);

    const name = this.sessionName().trim();
    const url = this.loginUrl().trim();
    const channel = this.channel().trim();
    if (!name || !url) {
      this.errorMessage.set(
        this.lang.t('error.INVALID_OPTION', {
          option: !name ? 'name' : 'url',
          reason: 'required',
          reasonCode: 'required',
        }),
      );
      return;
    }

    this.busy.set(true);
    try {
      const res = await this.api.startSessionLogin({
        name,
        url,
        ...(channel ? { channel } : {}),
        ...(this.events.activeProject()?.testsDir
          ? { testsDir: this.events.activeProject()!.testsDir }
          : {}),
      });
      this.events.updateActiveLogin({ name: res.name, loginUrl: res.loginUrl });
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busy.set(false);
    }
  }

  async confirmLogin(): Promise<void> {
    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      const res = await this.api.confirmSessionLogin();
      this.events.updateActiveLogin(null);
      if (res.saved && res.session) {
        this.statusMessage.set(
          this.lang.t('session.saved', { name: res.session.name, origin: res.session.origin }),
        );
        this.sessionName.set('');
        this.loginUrl.set('');
      }
      await this.loadSessions();
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busy.set(false);
    }
  }

  async cancelLogin(): Promise<void> {
    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.cancelSessionLogin();
      this.events.updateActiveLogin(null);
      this.statusMessage.set(this.lang.t('session.cancelled'));
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busy.set(false);
    }
  }

  async checkSession(session: SessionInfo): Promise<void> {
    this.busy.set(true);
    this.errorMessage.set(null);
    this.statusMessage.set(null);
    try {
      const res = await this.api.checkSession(session.name, this.events.activeProject()?.testsDir);
      this.checkStates.update((prev) => ({
        ...prev,
        [session.name]: res.valid ? 'valid' : 'expired',
      }));
      this.statusMessage.set(
        res.valid
          ? this.lang.t('session.valid', {
              name: res.session.name,
              origin: res.session.origin,
              expiresAt: this.lang.formatDate(res.session.expiresAt),
            })
          : this.lang.t('session.expired', {
              name: res.session.name,
              expiresAt: this.lang.formatDate(res.session.expiresAt),
            }),
      );
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'SESSION_EXPIRED') {
        this.checkStates.update((prev) => ({ ...prev, [session.name]: 'expired' }));
      }
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busy.set(false);
    }
  }

  requestDelete(session: SessionInfo): void {
    this.pendingDelete.set(session);
  }

  async confirmDelete(): Promise<void> {
    const target = this.pendingDelete();
    if (!target) return;
    this.pendingDelete.set(null);
    this.busy.set(true);
    this.errorMessage.set(null);
    try {
      await this.api.deleteSession(target.name);
      this.statusMessage.set(this.lang.t('session.deleted', { name: target.name }));
      await this.loadSessions();
    } catch (err: unknown) {
      this.errorMessage.set(
        err instanceof ApiError
          ? err.message
          : this.lang.t('error.INTERNAL_ERROR', { reason: String(err) }),
      );
    } finally {
      this.busy.set(false);
    }
  }

  private async loadSessions(): Promise<void> {
    await this.events.whenReady();
    try {
      const res = await this.api.getSessions();
      this.sessions.set(res.sessions);
    } catch {
      // Handled gracefully when auth not ready yet
    }
  }
}
