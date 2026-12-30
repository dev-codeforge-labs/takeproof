import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AppComponent } from './app.component';
import { routes } from './app.routes';
import { API_FETCH, type FetchFn } from './core/api.client';
import { EVENT_SOURCE_FACTORY, type EventSourceLike } from './core/events.service';
import { provideTakeproofTransloco } from './core/transloco-loader';

function createMockFetch(): FetchFn {
  return async () =>
    new Response(
      JSON.stringify({
        activeProject: null,
        activeRun: null,
        lastRun: null,
        activeLogin: null,
        settings: {
          ticketPattern: '[A-Z][A-Z0-9]+-\\d+',
          slowMo: 300,
          viewportWidth: 1280,
          viewportHeight: 720,
          crf: 30,
          port: 4300,
          sessionLifetimeHours: 12,
        },
        recentProjects: [],
        latestEventId: 0,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
}

function createNoopEventSource(): EventSourceLike {
  return {
    onopen: null,
    onerror: null,
    addEventListener: () => {},
    close: () => {},
  };
}

describe('AppComponent', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter(routes),
        ...provideTakeproofTransloco(),
        { provide: API_FETCH, useValue: createMockFetch() },
        { provide: EVENT_SOURCE_FACTORY, useValue: () => createNoopEventSource() },
      ],
    }).compileComponents();
  });

  it('renders the title', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Takeproof');
    expect(compiled.querySelector('[data-testid="nav-project"]')).toBeTruthy();
    expect(compiled.querySelector('[data-testid="nav-settings"]')).toBeTruthy();
    expect(compiled.querySelector('input[type="password"]')).toBeNull();
  });

  it('toggles light and dark theme on document root', async () => {
    const fixture = TestBed.createComponent(AppComponent);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    const toggle = compiled.querySelector('[data-testid="theme-toggle"]') as HTMLButtonElement;
    expect(document.documentElement.dataset['theme']).toBe('light');
    toggle.click();
    await fixture.whenStable();
    expect(document.documentElement.dataset['theme']).toBe('dark');
  });
});
