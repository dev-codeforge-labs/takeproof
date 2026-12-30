import { Injectable, InjectionToken, OnDestroy, computed, inject, signal } from '@angular/core';
import {
  DEFAULT_SETTINGS,
  type ErrorParams,
  type RecentProject,
  type RunProgressEvent,
  type TakeproofSettings,
} from '@takeproof/contracts';
import { ApiClient } from './api.client';
import type {
  ActiveLoginInfo,
  ActiveProjectInfo,
  ActiveRunInfo,
  LastRunSummary,
  RunTestItem,
  ServerStatePayload,
} from './models';

export interface EventSourceLike {
  onopen: ((ev: Event) => void) | null;
  onerror: ((ev: Event) => void) | null;
  addEventListener(type: string, listener: (ev: Event) => void): void;
  close(): void;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

export const EVENT_SOURCE_FACTORY = new InjectionToken<EventSourceFactory>('EVENT_SOURCE_FACTORY', {
  providedIn: 'root',
  factory: () => (url: string) => new EventSource(url),
});

export const SSE_RECONNECT_DELAY_MS = new InjectionToken<number>('SSE_RECONNECT_DELAY_MS', {
  providedIn: 'root',
  factory: () => 1500,
});

interface RunCompleteEventPayload {
  runId: string;
  exitCode: number;
  counts: LastRunSummary['counts'];
  tickets: LastRunSummary['tickets'];
}

interface LogEventPayload {
  runId: string;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  message: string;
}

interface RunCancelledPayload {
  runId: string;
  timestamp: string;
}

interface RunErrorPayload {
  runId: string;
  timestamp: string;
  code: string;
  params: ErrorParams;
}

const MAX_LOG_LINES = 500;
const MAX_RUN_EVENTS = 500;

@Injectable({ providedIn: 'root' })
export class EventsService implements OnDestroy {
  private readonly api = inject(ApiClient);
  private readonly eventSourceFactory = inject(EVENT_SOURCE_FACTORY);
  private readonly reconnectDelayMs = inject(SSE_RECONNECT_DELAY_MS);

  private source: EventSourceLike | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private manuallyDisconnected = false;
  private seenEventIds = new Set<number>();
  private readyPromise: Promise<void> = Promise.resolve();

  setReadyPromise(promise: Promise<void>): void {
    this.readyPromise = promise;
  }

  whenReady(): Promise<void> {
    return this.readyPromise;
  }

  readonly state = signal<ServerStatePayload | null>(null);
  readonly activeProject = computed<ActiveProjectInfo | null>(
    () => this.state()?.activeProject ?? null,
  );
  readonly activeRun = signal<ActiveRunInfo | null>(null);
  readonly lastRun = signal<LastRunSummary | null>(null);
  readonly activeLogin = signal<ActiveLoginInfo | null>(null);
  readonly recentProjects = signal<RecentProject[]>([]);
  readonly settings = signal<TakeproofSettings>({ ...DEFAULT_SETTINGS });
  readonly connected = signal<boolean>(false);
  readonly showDisconnectBanner = signal<boolean>(false);
  readonly lastEventId = signal<number>(0);

  /** Session of the last run started from this window, which a repair needs too. */
  readonly lastRunSession = signal<string>('');

  readonly runEvents = signal<RunProgressEvent[]>([]);
  readonly runLogs = signal<string[]>([]);
  readonly runTests = signal<RunTestItem[]>([]);
  readonly runPhase = signal<'running' | 'compressing' | 'publishing' | 'repairing' | null>(null);
  readonly runError = signal<{ code: string; params: ErrorParams } | null>(null);

  applyStateSnapshot(payload: ServerStatePayload): void {
    this.state.set(payload);
    this.activeRun.set(payload.activeRun);
    this.lastRun.set(payload.lastRun);
    this.activeLogin.set(payload.activeLogin);
    this.recentProjects.set(payload.recentProjects);
    this.settings.set(payload.settings);
    if (payload.activeRun) {
      this.runLogs.set([...payload.activeRun.logs]);
    }
    if (Number.isFinite(payload.latestEventId) && payload.latestEventId > this.lastEventId()) {
      this.lastEventId.set(payload.latestEventId);
    }
  }

  updateActiveProject(project: ActiveProjectInfo | null, recent?: RecentProject[]): void {
    const prev = this.state();
    const nextRecent = recent ?? this.recentProjects();
    this.recentProjects.set(nextRecent);
    if (prev) {
      this.state.set({
        ...prev,
        activeProject: project,
        recentProjects: nextRecent,
      });
    } else {
      this.state.set({
        activeProject: project,
        activeRun: this.activeRun(),
        lastRun: this.lastRun(),
        activeLogin: this.activeLogin(),
        settings: this.settings(),
        recentProjects: nextRecent,
        latestEventId: this.lastEventId(),
      });
    }
  }

  updateSettings(nextSettings: TakeproofSettings): void {
    this.settings.set(nextSettings);
    const prev = this.state();
    if (prev) {
      this.state.set({ ...prev, settings: nextSettings });
    }
  }

  updateActiveLogin(login: ActiveLoginInfo | null): void {
    this.activeLogin.set(login);
    const prev = this.state();
    if (prev) {
      this.state.set({ ...prev, activeLogin: login });
    }
  }

  async refreshState(): Promise<ServerStatePayload | null> {
    try {
      const payload = await this.api.getState();
      this.applyStateSnapshot(payload);
      return payload;
    } catch {
      return null;
    }
  }

  connect(): void {
    if (typeof EventSource === 'undefined' && this.eventSourceFactory === null) {
      return;
    }
    this.manuallyDisconnected = false;
    this.clearReconnectTimer();
    this.closeSource();

    const lastId = this.lastEventId();
    const url = lastId > 0 ? `/api/events?lastEventId=${lastId}` : '/api/events';

    let es: EventSourceLike;
    try {
      es = this.eventSourceFactory(url);
    } catch {
      this.connected.set(false);
      this.showDisconnectBanner.set(true);
      this.scheduleReconnect();
      return;
    }
    this.source = es;

    es.onopen = () => {
      this.connected.set(true);
      this.showDisconnectBanner.set(false);
    };

    es.onerror = () => {
      this.connected.set(false);
      this.showDisconnectBanner.set(true);
      this.closeSource();
      if (!this.manuallyDisconnected) {
        this.scheduleReconnect();
      }
    };

    es.addEventListener('state-snapshot', (ev) => {
      const msg = ev as MessageEvent<string>;
      this.recordEventId(msg.lastEventId);
      const data = this.parseJson<ServerStatePayload>(msg.data);
      if (data) {
        this.connected.set(true);
        this.showDisconnectBanner.set(false);
        this.applyStateSnapshot(data);
      }
    });

    es.addEventListener('run-started', (ev) => {
      this.handleProgressEvent(ev as MessageEvent<string>);
    });
    es.addEventListener('test-started', (ev) => {
      this.handleProgressEvent(ev as MessageEvent<string>);
    });
    es.addEventListener('test-finished', (ev) => {
      this.handleProgressEvent(ev as MessageEvent<string>);
    });
    es.addEventListener('phase-changed', (ev) => {
      this.handleProgressEvent(ev as MessageEvent<string>);
    });
    es.addEventListener('run-finished', (ev) => {
      this.handleProgressEvent(ev as MessageEvent<string>);
    });

    es.addEventListener('log', (ev) => {
      const msg = ev as MessageEvent<string>;
      if (!this.acceptEventId(msg.lastEventId)) return;
      const data = this.parseJson<LogEventPayload>(msg.data);
      if (!data || typeof data.message !== 'string') return;
      this.connected.set(true);
      this.showDisconnectBanner.set(false);
      this.runLogs.update((prev) => {
        const next = [...prev, data.message];
        return next.length > MAX_LOG_LINES ? next.slice(next.length - MAX_LOG_LINES) : next;
      });
    });

    es.addEventListener('run-complete', (ev) => {
      const msg = ev as MessageEvent<string>;
      if (!this.acceptEventId(msg.lastEventId)) return;
      const data = this.parseJson<RunCompleteEventPayload>(msg.data);
      if (!data) return;
      this.connected.set(true);
      this.showDisconnectBanner.set(false);
      this.activeRun.update((prev) =>
        prev
          ? {
              ...prev,
              status: 'finished',
              exitCode: data.exitCode,
              finishedAt: new Date().toISOString(),
            }
          : prev,
      );
      this.runPhase.set(null);
      void this.refreshState();
    });

    es.addEventListener('run-cancelled', (ev) => {
      const msg = ev as MessageEvent<string>;
      if (!this.acceptEventId(msg.lastEventId)) return;
      const data = this.parseJson<RunCancelledPayload>(msg.data);
      this.connected.set(true);
      this.showDisconnectBanner.set(false);
      this.activeRun.update((prev) =>
        prev
          ? {
              ...prev,
              status: 'cancelled',
              finishedAt: data?.timestamp ?? new Date().toISOString(),
            }
          : prev,
      );
      this.runPhase.set(null);
    });

    es.addEventListener('run-error', (ev) => {
      const msg = ev as MessageEvent<string>;
      if (!this.acceptEventId(msg.lastEventId)) return;
      const data = this.parseJson<RunErrorPayload>(msg.data);
      this.connected.set(true);
      this.showDisconnectBanner.set(false);
      if (data) {
        this.runError.set({ code: data.code, params: data.params ?? {} });
      }
      this.activeRun.update((prev) =>
        prev
          ? {
              ...prev,
              status: 'failed',
              finishedAt: data?.timestamp ?? new Date().toISOString(),
            }
          : prev,
      );
      this.runPhase.set(null);
    });
  }

  disconnect(): void {
    this.manuallyDisconnected = true;
    this.clearReconnectTimer();
    this.closeSource();
    this.connected.set(false);
  }

  ngOnDestroy(): void {
    this.disconnect();
  }

  private handleProgressEvent(msg: MessageEvent<string>): void {
    if (!this.acceptEventId(msg.lastEventId)) return;
    const evt = this.parseJson<RunProgressEvent>(msg.data);
    if (!evt) return;
    this.connected.set(true);
    this.showDisconnectBanner.set(false);

    this.runEvents.update((prev) => {
      const next = [...prev, evt];
      return next.length > MAX_RUN_EVENTS ? next.slice(next.length - MAX_RUN_EVENTS) : next;
    });

    switch (evt.type) {
      case 'run-started': {
        this.runError.set(null);
        this.runTests.set([]);
        this.runLogs.set([]);
        this.runPhase.set('running');
        const currentProject = this.activeProject();
        this.activeRun.set({
          runId: evt.runId,
          kind: 'generate',
          status: 'running',
          startedAt: evt.timestamp,
          testsDir: currentProject?.testsDir ?? '',
          ...(currentProject?.outputDir ? { outputDir: currentProject.outputDir } : {}),
          totalTests: evt.totalTests,
          completedTests: 0,
          passed: 0,
          failed: 0,
          skipped: 0,
          expectedFailure: 0,
          logs: [],
        });
        break;
      }
      case 'test-started': {
        this.runTests.update((prev) => {
          const exists = prev.some((t) => t.testId === evt.testId);
          if (exists) {
            return prev.map((t) =>
              t.testId === evt.testId ? { ...t, status: 'running' as const } : t,
            );
          }
          return [
            ...prev,
            {
              testId: evt.testId,
              title: evt.title,
              projectName: evt.projectName,
              status: 'running' as const,
            },
          ];
        });
        break;
      }
      case 'test-finished': {
        this.runTests.update((prev) => {
          const exists = prev.some((t) => t.testId === evt.testId);
          const item: RunTestItem = {
            testId: evt.testId,
            title: evt.title,
            projectName: evt.projectName,
            status: evt.outcome,
            durationMs: evt.durationMs,
          };
          if (exists) {
            return prev.map((t) => (t.testId === evt.testId ? item : t));
          }
          return [...prev, item];
        });
        this.activeRun.update((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            completedTests: prev.completedTests + 1,
            passed:
              evt.outcome === 'passed' || evt.outcome === 'passed-on-retry'
                ? prev.passed + 1
                : prev.passed,
            failed: evt.outcome === 'failed' ? prev.failed + 1 : prev.failed,
            skipped: evt.outcome === 'skipped' ? prev.skipped + 1 : prev.skipped,
            expectedFailure:
              evt.outcome === 'expected-failure' ? prev.expectedFailure + 1 : prev.expectedFailure,
          };
        });
        break;
      }
      case 'phase-changed': {
        this.runPhase.set(evt.phase);
        break;
      }
      case 'run-finished': {
        // Playwright finished executing tests; compression, publishing, and diagnosis continue until `run-complete`.
        this.activeRun.update((prev) =>
          prev
            ? {
                ...prev,
                passed: evt.passed,
                failed: evt.failed,
                skipped: evt.skipped,
                expectedFailure: evt.expectedFailure,
              }
            : prev,
        );
        break;
      }
      case 'log': {
        this.runLogs.update((prev) => {
          const next = [...prev, evt.message];
          return next.length > MAX_LOG_LINES ? next.slice(next.length - MAX_LOG_LINES) : next;
        });
        break;
      }
      case 'run-cancelled': {
        this.activeRun.update((prev) =>
          prev ? { ...prev, status: 'cancelled', finishedAt: evt.timestamp } : prev,
        );
        this.runPhase.set(null);
        break;
      }
      case 'run-error': {
        this.runError.set({ code: evt.code, params: evt.params });
        this.activeRun.update((prev) =>
          prev ? { ...prev, status: 'failed', finishedAt: evt.timestamp } : prev,
        );
        this.runPhase.set(null);
        break;
      }
    }
  }

  private acceptEventId(rawId: string | undefined): boolean {
    if (!rawId) return true;
    const numeric = Number(rawId);
    if (!Number.isFinite(numeric) || numeric <= 0) return true;
    if (this.seenEventIds.has(numeric)) {
      return false;
    }
    this.seenEventIds.add(numeric);
    if (this.seenEventIds.size > 2000) {
      const oldest = this.seenEventIds.values().next().value;
      if (oldest !== undefined) {
        this.seenEventIds.delete(oldest);
      }
    }
    if (numeric > this.lastEventId()) {
      this.lastEventId.set(numeric);
    }
    return true;
  }

  private recordEventId(rawId: string | undefined): void {
    if (!rawId) return;
    const numeric = Number(rawId);
    if (Number.isFinite(numeric) && numeric > this.lastEventId()) {
      this.lastEventId.set(numeric);
    }
  }

  private parseJson<T>(raw: string): T | null {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private scheduleReconnect(): void {
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyDisconnected) {
        void this.refreshState();
        this.connect();
      }
    }, this.reconnectDelayMs);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private closeSource(): void {
    if (this.source) {
      this.source.close();
      this.source = null;
    }
  }
}
