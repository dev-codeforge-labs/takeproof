import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SessionInfo } from '@takeproof/contracts';
import { ApiClient } from '../core/api.client';
import { EventsService } from '../core/events.service';
import { LanguageService } from '../core/language.service';
import { provideTakeproofTransloco } from '../core/transloco-loader';
import { SessionComponent } from './session.component';

describe('SessionComponent', () => {
  it('calls a session active or expired only after checking it', async () => {
    const session = {
      id: 's1',
      name: 'admin',
      origin: 'http://127.0.0.1:1',
      createdAt: '2026-12-28T10:00:00.000Z',
      expiresAt: '2026-12-28T22:00:00.000Z',
    } as SessionInfo;
    let valid = true;
    await TestBed.configureTestingModule({
      imports: [SessionComponent],
      providers: [
        provideZonelessChangeDetection(),
        ...provideTakeproofTransloco(),
        {
          provide: ApiClient,
          useValue: {
            getSessions: async () => ({ sessions: [session] }),
            checkSession: async () => ({ valid, session }),
          },
        },
        {
          provide: EventsService,
          useValue: {
            whenReady: async () => {},
            activeProject: () => ({ testsDir: '/tests' }),
            activeLogin: () => null,
          },
        },
      ],
    }).compileComponents();
    TestBed.inject(LanguageService).setLanguage('en');

    const fixture = TestBed.createComponent(SessionComponent);
    await fixture.whenStable();
    // The list arrives after two answers that no pending task announces
    await new Promise((done) => setTimeout(done));
    await fixture.whenStable();
    const badge = () =>
      (fixture.nativeElement as HTMLElement).querySelector('[data-testid="session-status"]')!;

    expect(badge().textContent).toContain('Not checked');
    expect(badge().className).toBe('badge');

    await fixture.componentInstance.checkSession(session);
    await fixture.whenStable();
    expect(badge().textContent).toContain('Active');

    valid = false;
    await fixture.componentInstance.checkSession(session);
    await fixture.whenStable();
    expect(badge().textContent).toContain('Expired');
  });
});
