import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DEFAULT_SETTINGS } from '@takeproof/contracts';
import { API_FETCH, type FetchFn } from './api.client';
import {
  EVENT_SOURCE_FACTORY,
  EventsService,
  SSE_RECONNECT_DELAY_MS,
  type EventSourceLike,
} from './events.service';
import { provideTakeproofTransloco } from './transloco-loader';

class FakeEventSource implements EventSourceLike {
  onopen: ((ev: Event) => void) | null = null;
  onerror: ((ev: Event) => void) | null = null;
  closed = false;
  readonly listeners = new Map<string, ((ev: Event) => void)[]>();

  constructor(readonly url: string) {}

  addEventListener(type: string, listener: (ev: Event) => void): void {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  emit(type: string, data: unknown, lastEventId?: string): void {
    const handlers = this.listeners.get(type) ?? [];
    const ev = new MessageEvent(type, {
      data: JSON.stringify(data),
      lastEventId: lastEventId ?? '',
    });
    for (const h of handlers) {
      h(ev);
    }
  }

  triggerOpen(): void {
    this.onopen?.(new Event('open'));
  }

  triggerError(): void {
    this.onerror?.(new Event('error'));
  }

  close(): void {
    this.closed = true;
  }
}

describe('EventsService', () => {
  it('reconnects and recovers the state', async () => {
    const created: FakeEventSource[] = [];
    const recoveredState = {
      activeProject: {
        testsDir: '/proj/tests',
        outputDir: '/proj/out',
        playwrightVersion: '1.50.0',
      },
      activeRun: {
        runId: 'generate-1',
        kind: 'generate' as const,
        status: 'running' as const,
        startedAt: '2026-01-01T00:00:00.000Z',
        testsDir: '/proj/tests',
        outputDir: '/proj/out',
        totalTests: 3,
        completedTests: 2,
        passed: 2,
        failed: 0,
        skipped: 0,
        expectedFailure: 0,
        logs: ['Running test 2'],
      },
      lastRun: null,
      activeLogin: null,
      settings: { ...DEFAULT_SETTINGS },
      recentProjects: [],
      latestEventId: 7,
    };

    const mockFetch: FetchFn = async () =>
      new Response(JSON.stringify(recoveredState), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        ...provideTakeproofTransloco(),
        { provide: API_FETCH, useValue: mockFetch },
        {
          provide: EVENT_SOURCE_FACTORY,
          useValue: (url: string) => {
            const es = new FakeEventSource(url);
            created.push(es);
            return es;
          },
        },
        { provide: SSE_RECONNECT_DELAY_MS, useValue: 10 },
      ],
    });

    const service = TestBed.inject(EventsService);
    service.connect();
    expect(created.length).toBe(1);
    expect(created[0]!.url).toBe('/api/events');

    created[0]!.triggerOpen();
    expect(service.connected()).toBe(true);
    expect(service.showDisconnectBanner()).toBe(false);

    created[0]!.emit(
      'run-started',
      {
        id: 5,
        type: 'run-started',
        runId: 'generate-1',
        timestamp: '2026-01-01T00:00:00.000Z',
        totalTests: 3,
      },
      '5',
    );
    expect(service.lastEventId()).toBe(5);

    // Simulate disconnect
    created[0]!.triggerError();
    expect(service.connected()).toBe(false);
    expect(service.showDisconnectBanner()).toBe(true);
    expect(created[0]!.closed).toBe(true);

    // Wait for automatic reconnect
    await new Promise((resolve) => setTimeout(resolve, 30));

    expect(created.length).toBeGreaterThanOrEqual(2);
    expect(created[1]!.url).toBe('/api/events?lastEventId=5');

    // Recover full state snapshot after reconnect
    created[1]!.emit('state-snapshot', recoveredState, '7');
    expect(service.connected()).toBe(true);
    expect(service.showDisconnectBanner()).toBe(false);
    expect(service.activeRun()?.completedTests).toBe(2);
    expect(service.activeProject()?.testsDir).toBe('/proj/tests');
    expect(service.lastEventId()).toBe(7);

    service.disconnect();
  });
});
