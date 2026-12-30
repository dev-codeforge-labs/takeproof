import { DOCUMENT } from '@angular/common';
import { Component, OnDestroy, OnInit, inject, signal } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import type { LanguageCode } from '@takeproof/contracts';
import { ApiClient, ApiError } from './core/api.client';
import { EventsService } from './core/events.service';
import { LanguageService } from './core/language.service';

const THEME_STORAGE_KEY = 'tp_theme';

@Component({
  selector: 'tp-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <a class="skip-link" href="#main-content">{{ lang.t('ui.app.skipToContent') }}</a>

    <header class="app-header">
      <div class="header-inner">
        <h1 class="app-title">{{ lang.t('ui.app.title') }}</h1>

        <div class="header-controls">
          <div class="control-group">
            <label for="lang-select">{{ lang.t('ui.app.languageLabel') }}</label>
            <select
              id="lang-select"
              data-testid="lang-select"
              [value]="lang.currentLang()"
              (change)="onLanguageChange($event)"
            >
              @for (code of lang.supportedLanguages; track code) {
                <option [value]="code">{{ languageLabel(code) }}</option>
              }
            </select>
          </div>

          <button
            type="button"
            class="btn btn-secondary"
            data-testid="theme-toggle"
            [attr.aria-label]="lang.t('ui.app.themeLabel')"
            [attr.aria-pressed]="theme() === 'dark'"
            (click)="toggleTheme()"
          >
            <span aria-hidden="true">{{ theme() === 'dark' ? '☀' : '☾' }}</span>
            <span>{{
              theme() === 'dark' ? lang.t('ui.app.themeLight') : lang.t('ui.app.themeDark')
            }}</span>
          </button>
        </div>
      </div>
    </header>

    <nav class="app-nav" aria-label="Primary">
      <ul class="nav-list" role="list">
        <li>
          <a
            routerLink="/project"
            routerLinkActive="active"
            class="nav-link"
            data-testid="nav-project"
          >
            {{ lang.t('ui.nav.project') }}
          </a>
        </li>
        <li>
          <a
            routerLink="/session"
            routerLinkActive="active"
            class="nav-link"
            data-testid="nav-session"
          >
            {{ lang.t('ui.nav.session') }}
          </a>
        </li>
        <li>
          <a routerLink="/tests" routerLinkActive="active" class="nav-link" data-testid="nav-tests">
            {{ lang.t('ui.nav.tests') }}
          </a>
        </li>
        <li>
          <a routerLink="/run" routerLinkActive="active" class="nav-link" data-testid="nav-run">
            {{ lang.t('ui.nav.run') }}
          </a>
        </li>
        <li>
          <a
            routerLink="/evidence"
            routerLinkActive="active"
            class="nav-link"
            data-testid="nav-evidence"
          >
            {{ lang.t('ui.nav.evidence') }}
          </a>
        </li>
        <li>
          <a
            routerLink="/failures"
            routerLinkActive="active"
            class="nav-link"
            data-testid="nav-failures"
          >
            {{ lang.t('ui.nav.failures') }}
          </a>
        </li>
        <li>
          <a
            routerLink="/settings"
            routerLinkActive="active"
            class="nav-link"
            data-testid="nav-settings"
          >
            {{ lang.t('ui.nav.settings') }}
          </a>
        </li>
      </ul>
    </nav>

    @if (events.showDisconnectBanner()) {
      <div class="banner-wrap">
        <div class="alert alert-danger" role="alert" data-testid="disconnect-banner">
          {{ lang.t('ui.app.serverDisconnected') }}
        </div>
      </div>
    }

    @if (authError()) {
      <div class="banner-wrap">
        <div class="alert alert-warning" role="alert" data-testid="auth-error">
          {{ authError() }}
        </div>
      </div>
    }

    <main id="main-content" class="app-main" tabindex="-1">
      <router-outlet />
    </main>
  `,
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiClient);
  private readonly doc = inject(DOCUMENT);
  readonly events = inject(EventsService);
  readonly lang = inject(LanguageService);

  readonly theme = signal<'light' | 'dark'>('light');
  readonly authError = signal<string | null>(null);

  ngOnInit(): void {
    this.initTheme();
    this.events.setReadyPromise(this.bootstrapSession());
  }

  ngOnDestroy(): void {
    this.events.disconnect();
  }

  onLanguageChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.lang.setLanguage(value);
  }

  languageLabel(code: LanguageCode): string {
    switch (code) {
      case 'en':
        return 'English (EN)';
      case 'es':
        return 'Español (ES)';
      case 'fr':
        return 'Français (FR)';
      case 'de':
        return 'Deutsch (DE)';
      case 'it':
        return 'Italiano (IT)';
      case 'pt':
        return 'Português (PT)';
    }
  }

  toggleTheme(): void {
    const next = this.theme() === 'light' ? 'dark' : 'light';
    this.applyTheme(next, true);
  }

  private initTheme(): void {
    let saved: 'light' | 'dark' = 'light';
    try {
      const raw =
        typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_STORAGE_KEY) : null;
      if (raw === 'dark' || raw === 'light') {
        saved = raw;
      }
    } catch {
      saved = 'light';
    }
    this.applyTheme(saved, false);
  }

  private applyTheme(next: 'light' | 'dark', persist: boolean): void {
    this.theme.set(next);
    if (this.doc?.documentElement) {
      this.doc.documentElement.dataset['theme'] = next;
    }
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(THEME_STORAGE_KEY, next);
        }
      } catch {
        // Ignore storage errors
      }
    }
  }

  private async bootstrapSession(): Promise<void> {
    if (typeof window !== 'undefined' && window.location) {
      const rawHash = window.location.hash;
      if (rawHash && rawHash.length > 1) {
        const token = rawHash.slice(1).trim();
        window.history.replaceState(null, '', window.location.pathname + window.location.search);
        if (token.length > 0) {
          try {
            await this.api.authenticate(token);
          } catch (err: unknown) {
            if (err instanceof ApiError && err.code === 'SERVER_UNAUTHORIZED') {
              this.authError.set(this.lang.t('ui.app.authRequired'));
              return;
            }
          }
        }
      }
    }

    try {
      const state = await this.api.getState();
      this.authError.set(null);
      this.events.applyStateSnapshot(state);
      if (state.settings.lang && !this.lang.hasStoredPreference()) {
        this.lang.setLanguage(state.settings.lang);
      }
      this.events.connect();
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'SERVER_UNAUTHORIZED') {
        this.authError.set(this.lang.t('ui.app.authRequired'));
      }
    }
  }
}
