import { createReadStream, existsSync, readdirSync, statSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import { dirname, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import {
  CURRENT_SCHEMA_VERSION,
  TakeproofError,
  validateSettingsDocument,
  type DiscoveredTest,
  type RecentProject,
  type RunOptions,
  type SessionInfo,
  type TakeproofSettings,
} from '@takeproof/contracts';
import {
  SessionStore,
  checkSession,
  createSystemClock,
  discoverProject,
  discoverProjectBaseUrl,
  findFfmpeg,
  generate,
  listTests,
  resolveDataLocations,
  resolveSettings,
  saveSettingsFile,
  startSessionLogin,
  type ActiveLoginSession,
  type Clock,
  type DataLocations,
  type GenerateFailureItem,
  type GenerateResult,
  type StartSessionLoginOptions,
} from '@takeproof/core';
import { AUTH_COOKIE_NAME, assertValidPort, createServerAuthState } from './auth.js';
import { ServerEventBus } from './events.js';
import { createTicketZipStream, listEvidenceTickets, resolveEvidenceFile } from './evidence.js';
import { loadRecentProjects, recordRecentProject } from './projects.js';
import { createRepairRouteRegistrar } from './repair.js';

export const SERVER_HOST = '127.0.0.1' as const;
const MAX_BODY_BYTES = 1024 * 1024;
const DEFAULT_LOGIN_TIMEOUT_MS = 15 * 60 * 1000;

const APP_CSP =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'";
const SUMMARY_SANDBOX_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; media-src 'self'";

export interface RegisteredRoute {
  method: string;
  url: string;
}

export interface ActiveRunInfo {
  runId: string;
  kind: 'generate' | 'repair';
  status: 'running' | 'finished' | 'cancelled' | 'failed';
  startedAt: string;
  finishedAt?: string;
  testsDir: string;
  outputDir?: string;
  totalTests: number;
  completedTests: number;
  passed: number;
  failed: number;
  skipped: number;
  expectedFailure: number;
  exitCode?: number;
  logs: string[];
}

export interface RepairRouteRegistrar {
  register(params: {
    app: FastifyInstance;
    acquireRunSlot(
      kind: 'repair',
      testsDir: string,
    ): {
      runId: string;
      controller: AbortController;
      finish(status: 'finished' | 'cancelled' | 'failed', exitCode?: number): void;
    };
    eventBus: ServerEventBus;
    locations: DataLocations;
    clock: Clock;
    env: Record<string, string | undefined>;
    getActiveProject(): { testsDir: string; outputDir: string; configPath?: string } | null;
  }): void;
}

export interface StartServerOptions {
  port?: number;
  uiDistDir?: string;
  locations?: DataLocations;
  clock?: Clock;
  env?: Record<string, string | undefined>;
  loginTimeoutMs?: number;
  /**
   * Optional test-only login driver injection for automated E2E/integration testing.
   */
  loginTestDriver?: StartSessionLoginOptions['testDriver'];
  repairRegistrar?: RepairRouteRegistrar;
}

export interface TakeproofServerHandle {
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly baseUrl: string;
  readonly tokenizedUrl: string;
  readonly token: string;
  getRegisteredApiRoutes(): RegisteredRoute[];
  close(): Promise<void>;
}

function normalizeDirKey(p: string): string {
  const r = resolve(p);
  return process.platform === 'win32' ? r.toLowerCase() : r;
}

function getDefaultUiDistDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const packagedUi = resolve(here, '../ui');
  if (existsSync(resolve(packagedUi, 'index.html'))) {
    return packagedUi;
  }
  return resolve(here, '../../ui/dist/takeproof-ui/browser');
}

function listSubfolders(rawPath?: string): {
  currentPath: string;
  parentPath: string | null;
  folders: string[];
} {
  if (!rawPath || rawPath.trim().length === 0) {
    if (process.platform === 'win32') {
      const drives: string[] = [];
      for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
        const root = `${letter}:\\`;
        if (existsSync(root)) drives.push(root);
      }
      return { currentPath: '', parentPath: null, folders: drives };
    }
    rawPath = '/';
  }

  const target = resolve(rawPath);
  if (!existsSync(target) || !statSync(target).isDirectory()) {
    throw new TakeproofError('INVALID_OPTION', {
      option: 'path',
      reason: 'folder does not exist',
      reasonCode: 'folderMissing',
    });
  }

  const parsed = parse(target);
  const parentPath = target === parsed.root ? null : dirname(target);
  const folders: string[] = [];

  try {
    for (const entry of readdirSync(target, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        folders.push(entry.name);
      }
    }
  } catch {
    // Unreadable directory returns empty list
  }
  folders.sort((a, b) => a.localeCompare(b));

  return { currentPath: target, parentPath, folders };
}

function isMutatingMethod(method: string): boolean {
  const upper = method.toUpperCase();
  return upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE';
}

function sendError(reply: FastifyReply, status: number, err: TakeproofError): FastifyReply {
  return reply.code(status).send(err.toPayload());
}

function mapErrorToStatus(code: string): number {
  switch (code) {
    case 'SERVER_UNAUTHORIZED':
      return 401;
    case 'SERVER_FORBIDDEN_HOST':
    case 'SERVER_FORBIDDEN_ORIGIN':
    case 'EVIDENCE_PATH_FORBIDDEN':
    case 'REPAIR_FILE_FORBIDDEN':
      return 403;
    case 'EVIDENCE_NOT_FOUND':
    case 'SESSION_NOT_FOUND':
    case 'REPAIR_PROPOSAL_NOT_FOUND':
      return 404;
    case 'SERVER_RUN_CONFLICT':
    case 'REPAIR_FILE_CHANGED':
    case 'REPAIR_DIFF_MISMATCH':
      return 409;
    case 'SERVER_BODY_TOO_LARGE':
      return 413;
    case 'SERVER_INVALID_CONTENT_TYPE':
      return 415;
    case 'INTERNAL_ERROR':
    case 'PUBLISH_FAILED':
    case 'RUN_FAILED_INCOMPLETE':
      return 500;
    default:
      return 400;
  }
}

export async function startTakeproofServer(
  options: StartServerOptions = {},
): Promise<TakeproofServerHandle> {
  const locations = options.locations ?? resolveDataLocations(options.env);
  const clock = options.clock ?? createSystemClock();
  const env = options.env ?? process.env;
  const loginTimeoutMs = options.loginTimeoutMs ?? DEFAULT_LOGIN_TIMEOUT_MS;

  const settings = resolveSettings({}, locations);
  const requestedPort = options.port !== undefined ? options.port : settings.port;
  assertValidPort(requestedPort);

  const app = Fastify({
    logger: false,
    bodyLimit: MAX_BODY_BYTES,
  });

  await app.register(fastifyCookie);

  const registeredRoutes: RegisteredRoute[] = [];
  app.addHook('onRoute', (routeOptions) => {
    const methods = Array.isArray(routeOptions.method)
      ? routeOptions.method
      : [routeOptions.method];
    for (const m of methods) {
      if (routeOptions.url.startsWith('/api/')) {
        registeredRoutes.push({ method: String(m).toUpperCase(), url: routeOptions.url });
      }
    }
  });

  // Security headers on every response; never send CORS headers (SPEC 9)
  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'no-referrer');
    if (!reply.getHeader('Content-Security-Policy')) {
      reply.header('Content-Security-Policy', APP_CSP);
    }
    reply.removeHeader('Access-Control-Allow-Origin');
    reply.removeHeader('Access-Control-Allow-Credentials');
    return payload;
  });

  let authState: ReturnType<typeof createServerAuthState> | null = null;
  const eventBus = new ServerEventBus();
  const activeSseConnections = new Set<{ raw: ServerResponse; cleanup(): void }>();
  const registeredOutputDirs = new Set<string>();
  const registerOutputDir = (dir: string) => {
    registeredOutputDirs.add(normalizeDirKey(dir));
  };

  let activeProject: {
    testsDir: string;
    outputDir: string;
    configPath?: string;
    playwrightVersion: string;
    baseUrl?: string;
  } | null = null;

  let activeRun: ActiveRunInfo | null = null;
  let activeRunController: AbortController | null = null;
  let activeRunPromise: Promise<void> | null = null;
  let lastRunResult: GenerateResult | null = null;
  let lastFailures: GenerateFailureItem[] = [];
  let cachedTests: DiscoveredTest[] = [];

  let activeLogin: {
    session: ActiveLoginSession;
    timer: NodeJS.Timeout;
  } | null = null;

  const clearActiveLogin = () => {
    if (activeLogin) {
      clearTimeout(activeLogin.timer);
      activeLogin = null;
    }
  };

  // Default-deny security guard for ALL routes (SPEC 9, P4.S1)
  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    if (!authState) return;
    if (!authState.isHostAllowed(req.headers.host)) {
      return sendError(
        reply,
        403,
        new TakeproofError('SERVER_FORBIDDEN_HOST', { host: String(req.headers.host ?? '') }),
      );
    }

    const pathOnly = req.url.split('?')[0] ?? req.url;
    if (!pathOnly.startsWith('/api/')) {
      return;
    }

    if (isMutatingMethod(req.method)) {
      if (!authState.isOriginAllowed(req.headers.origin)) {
        return sendError(
          reply,
          403,
          new TakeproofError('SERVER_FORBIDDEN_ORIGIN', {
            origin: String(req.headers.origin ?? ''),
          }),
        );
      }
      const ct = String(req.headers['content-type'] ?? '').toLowerCase();
      if (!ct.startsWith('application/json')) {
        return sendError(reply, 415, new TakeproofError('SERVER_INVALID_CONTENT_TYPE'));
      }
    }

    if (pathOnly === '/api/auth' && req.method === 'POST') {
      return;
    }

    const cookieVal = req.cookies[AUTH_COOKIE_NAME];
    if (!authState.isCookieValid(cookieVal)) {
      return sendError(reply, 401, new TakeproofError('SERVER_UNAUTHORIZED'));
    }
  });

  app.setErrorHandler((err: unknown, _req, reply) => {
    if (err instanceof TakeproofError) {
      return sendError(reply, mapErrorToStatus(err.code), err);
    }
    const fastifyErr = err as { statusCode?: number; code?: string; message?: string };
    if (fastifyErr.code === 'FST_ERR_CTP_BODY_TOO_LARGE' || fastifyErr.statusCode === 413) {
      return sendError(
        reply,
        413,
        new TakeproofError('SERVER_BODY_TOO_LARGE', { maxBytes: MAX_BODY_BYTES }),
      );
    }
    if (fastifyErr.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE' || fastifyErr.statusCode === 415) {
      return sendError(reply, 415, new TakeproofError('SERVER_INVALID_CONTENT_TYPE'));
    }
    if (fastifyErr.statusCode === 400) {
      return sendError(
        reply,
        400,
        new TakeproofError('INVALID_OPTION', {
          option: 'body',
          reason: fastifyErr.message ?? 'invalid JSON body',
        }),
      );
    }
    return sendError(
      reply,
      500,
      new TakeproofError('INTERNAL_ERROR', {
        reason: err instanceof Error ? err.message : String(err),
      }),
    );
  });

  const buildStatePayload = () => {
    const currentSettings = resolveSettings({}, locations);
    const recentProjects: RecentProject[] = loadRecentProjects(locations);
    return {
      activeProject,
      activeRun,
      lastRun: lastRunResult
        ? {
            runId: lastRunResult.runId,
            exitCode: lastRunResult.exitCode,
            outputDir: lastRunResult.outputDir,
            counts: lastRunResult.counts,
            tickets: lastRunResult.tickets,
          }
        : null,
      activeLogin: activeLogin
        ? { name: activeLogin.session.name, loginUrl: activeLogin.session.loginUrl }
        : null,
      settings: currentSettings,
      recentProjects,
      latestEventId: eventBus.getLatestId(),
    };
  };

  // --- Auth route ---
  app.post('/api/auth', async (req, reply) => {
    if (!authState) {
      return sendError(reply, 500, new TakeproofError('INTERNAL_ERROR', { reason: 'not ready' }));
    }
    const body = (req.body ?? {}) as { token?: unknown };
    if (typeof body.token !== 'string' || !authState.consumeInitialToken(body.token)) {
      return sendError(reply, 401, new TakeproofError('SERVER_UNAUTHORIZED'));
    }
    reply.setCookie(AUTH_COOKIE_NAME, authState.cookieSecret, {
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
    });
    return { authenticated: true };
  });

  // --- State route ---
  app.get('/api/state', async () => buildStatePayload());

  // --- Folders & Projects ---
  app.get('/api/folders', async (req) => {
    const query = req.query as { path?: string };
    return listSubfolders(query.path);
  });

  app.get('/api/projects', async () => {
    return {
      activeProject,
      recentProjects: loadRecentProjects(locations),
    };
  });

  app.post('/api/projects', async (req) => {
    const body = (req.body ?? {}) as {
      testsDir?: unknown;
      outputDir?: unknown;
      configPath?: unknown;
    };
    if (typeof body.testsDir !== 'string' || !body.testsDir.trim()) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'testsDir',
        reason: 'testsDir is required',
        reasonCode: 'selectProject',
      });
    }
    if (typeof body.outputDir !== 'string' || !body.outputDir.trim()) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'outputDir',
        reason: 'outputDir is required',
        reasonCode: 'required',
      });
    }
    const configPath =
      typeof body.configPath === 'string' && body.configPath.trim()
        ? body.configPath.trim()
        : undefined;

    const discovered = discoverProject(body.testsDir, configPath);
    const resolvedOut = resolve(body.outputDir);
    registerOutputDir(resolvedOut);
    const baseUrl = await discoverProjectBaseUrl(discovered, env);

    activeProject = {
      testsDir: discovered.testsDir,
      outputDir: resolvedOut,
      configPath: discovered.configPath,
      playwrightVersion: discovered.playwrightVersion,
      ...(baseUrl ? { baseUrl } : {}),
    };

    const recent = recordRecentProject(locations, {
      testsDir: discovered.testsDir,
      outputDir: resolvedOut,
      configPath: discovered.configPath,
      lastUsedAt: clock.isoNow(),
    });

    return { activeProject, recentProjects: recent };
  });

  // --- Tests listing ---
  app.post('/api/tests', async (req) => {
    const body = (req.body ?? {}) as {
      testsDir?: unknown;
      configPath?: unknown;
      ticket?: unknown;
      grep?: unknown;
      project?: unknown;
    };
    const testsDir =
      typeof body.testsDir === 'string' && body.testsDir.trim()
        ? body.testsDir.trim()
        : activeProject?.testsDir;
    if (!testsDir) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'testsDir',
        reason: 'Select a project or pass testsDir',
      });
    }
    const listed = await listTests(
      {
        testsDir,
        ...(typeof body.configPath === 'string' && body.configPath.trim()
          ? { configPath: body.configPath.trim() }
          : activeProject?.configPath
            ? { configPath: activeProject.configPath }
            : {}),
        ...(typeof body.ticket === 'string' && body.ticket.trim()
          ? { ticket: body.ticket.trim() }
          : {}),
        ...(typeof body.grep === 'string' && body.grep.trim() ? { grep: body.grep.trim() } : {}),
        ...(typeof body.project === 'string' && body.project.trim()
          ? { project: body.project.trim() }
          : {}),
      },
      { locations, env },
    );
    cachedTests = listed.tests;
    return listed;
  });

  const acquireRunSlot = (kind: 'generate' | 'repair', testsDir: string, outputDir?: string) => {
    if (activeRun && activeRun.status === 'running') {
      throw new TakeproofError('SERVER_RUN_CONFLICT');
    }
    const runId = `${kind}-${clock.now()}`;
    const controller = new AbortController();
    activeRunController = controller;
    activeRun = {
      runId,
      kind,
      status: 'running',
      startedAt: clock.isoNow(),
      testsDir,
      ...(outputDir ? { outputDir } : {}),
      totalTests: 0,
      completedTests: 0,
      passed: 0,
      failed: 0,
      skipped: 0,
      expectedFailure: 0,
      logs: [],
    };
    return {
      runId,
      controller,
      finish(status: 'finished' | 'cancelled' | 'failed', exitCode?: number) {
        if (activeRun && activeRun.runId === runId) {
          activeRun.status = status;
          activeRun.finishedAt = clock.isoNow();
          if (exitCode !== undefined) activeRun.exitCode = exitCode;
        }
        if (activeRunController === controller) {
          activeRunController = null;
        }
      },
    };
  };

  // --- Runs ---
  app.post('/api/runs', async (req, reply) => {
    const body = (req.body ?? {}) as Partial<RunOptions> & { outputDir?: string };
    const testsDir = body.testsDir ?? activeProject?.testsDir;
    const outputDir = body.outputDir ?? activeProject?.outputDir;
    if (!testsDir || !outputDir) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'testsDir',
        reason: 'testsDir and outputDir are required',
      });
    }

    const resolvedOut = resolve(outputDir);
    registerOutputDir(resolvedOut);
    const slot = acquireRunSlot('generate', testsDir, resolvedOut);

    activeRunPromise = (async () => {
      try {
        const result = await generate(
          {
            testsDir,
            outputDir: resolvedOut,
            ...(body.configPath ? { configPath: body.configPath } : {}),
            ...(body.ticket ? { ticket: body.ticket } : {}),
            ...(body.grep ? { grep: body.grep } : {}),
            ...(body.project ? { project: body.project } : {}),
            ...(body.selectedTestIds ? { selectedTestIds: body.selectedTestIds } : {}),
            ...(body.sessionName ? { sessionName: body.sessionName } : {}),
            ...(body.maxSizeMb !== undefined ? { maxSizeMb: body.maxSizeMb } : {}),
            ...(body.ffmpegPath ? { ffmpegPath: body.ffmpegPath } : {}),
            ...(body.slowMo !== undefined ? { slowMo: body.slowMo } : {}),
            ...(body.workers !== undefined ? { workers: body.workers } : {}),
            ...(body.learn ? { learn: true } : {}),
            ...(body.lang ? { lang: body.lang } : {}),
            ...(body.evidenceLang ? { evidenceLang: body.evidenceLang } : {}),
          },
          {
            onEvent: (evt) => {
              if (activeRun && activeRun.runId === slot.runId) {
                if (evt.type === 'run-started') {
                  activeRun.totalTests = evt.totalTests;
                } else if (evt.type === 'test-finished') {
                  activeRun.completedTests += 1;
                  if (evt.outcome === 'passed' || evt.outcome === 'passed-on-retry') {
                    activeRun.passed += 1;
                  } else if (evt.outcome === 'failed') {
                    activeRun.failed += 1;
                  } else if (evt.outcome === 'skipped') {
                    activeRun.skipped += 1;
                  } else if (evt.outcome === 'expected-failure') {
                    activeRun.expectedFailure += 1;
                  }
                }
              }
              eventBus.publishProgress(evt);
            },
            onLog: (line) => {
              if (activeRun && activeRun.runId === slot.runId) {
                activeRun.logs.push(line);
                if (activeRun.logs.length > 500) activeRun.logs.shift();
              }
              eventBus.publish('log', {
                runId: slot.runId,
                timestamp: clock.isoNow(),
                level: 'info',
                message: line,
              });
            },
          },
          {
            locations,
            clock,
            signal: slot.controller.signal,
            env,
          },
        );
        lastRunResult = result;
        lastFailures = result.failures;
        slot.finish('finished', result.exitCode);
        eventBus.publish('run-complete', {
          runId: slot.runId,
          exitCode: result.exitCode,
          counts: result.counts,
          tickets: result.tickets,
        });
      } catch (err) {
        if (err instanceof TakeproofError && err.code === 'CANCELLED') {
          slot.finish('cancelled', err.exitCode);
          eventBus.publish('run-cancelled', { runId: slot.runId, timestamp: clock.isoNow() });
        } else if (err instanceof TakeproofError) {
          slot.finish('failed', err.exitCode);
          eventBus.publish('run-error', {
            runId: slot.runId,
            timestamp: clock.isoNow(),
            code: err.code,
            params: err.params,
          });
        } else {
          slot.finish('failed', 3);
          eventBus.publish('run-error', {
            runId: slot.runId,
            timestamp: clock.isoNow(),
            code: 'INTERNAL_ERROR',
            params: { reason: err instanceof Error ? err.message : String(err) },
          });
        }
      }
    })();

    return reply.code(202).send({ runId: slot.runId, status: 'running' });
  });

  app.delete('/api/runs/current', async () => {
    if (!activeRun || activeRun.status !== 'running' || !activeRunController) {
      return { cancelled: false };
    }
    activeRunController.abort();
    if (activeRunPromise) {
      await activeRunPromise;
    }
    return { cancelled: true };
  });

  // --- SSE Events ---
  app.get('/api/events', async (req, reply) => {
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': APP_CSP,
    });

    const query = req.query as { lastEventId?: string };
    const headerLastId = req.headers['last-event-id'];
    const rawLast =
      typeof headerLastId === 'string'
        ? headerLastId
        : typeof query.lastEventId === 'string'
          ? query.lastEventId
          : '';
    const lastId = rawLast ? Number(rawLast) : 0;

    const writeSse = (id: number, event: string, data: unknown) => {
      raw.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    if (Number.isFinite(lastId) && lastId > 0) {
      const missed = eventBus.getEventsSince(lastId);
      if (missed === null) {
        writeSse(eventBus.getLatestId(), 'state-snapshot', buildStatePayload());
      } else {
        for (const envItem of missed) {
          writeSse(envItem.id, envItem.event, envItem.data);
        }
      }
    } else {
      writeSse(eventBus.getLatestId(), 'state-snapshot', buildStatePayload());
    }

    const unsubscribe = eventBus.subscribe((envItem) => {
      writeSse(envItem.id, envItem.event, envItem.data);
    });

    const heartbeat = setInterval(() => {
      raw.write(': keepalive\n\n');
    }, 15_000);

    const conn = {
      raw,
      cleanup: () => {
        clearInterval(heartbeat);
        unsubscribe();
        activeSseConnections.delete(conn);
      },
    };
    activeSseConnections.add(conn);

    req.raw.on('close', () => {
      conn.cleanup();
    });
  });

  // --- Sessions ---
  app.get('/api/sessions', async () => {
    const store = new SessionStore({ locations, clock });
    const sessions: SessionInfo[] = store.list();
    return { sessions };
  });

  app.post('/api/sessions/login', async (req) => {
    const body = (req.body ?? {}) as {
      testsDir?: unknown;
      configPath?: unknown;
      name?: unknown;
      url?: unknown;
      channel?: unknown;
    };
    const testsDir =
      typeof body.testsDir === 'string' && body.testsDir.trim()
        ? body.testsDir.trim()
        : activeProject?.testsDir;
    if (!testsDir) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'testsDir',
        reason: 'Select a project first',
        reasonCode: 'selectProject',
      });
    }
    if (typeof body.name !== 'string' || !body.name.trim()) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'name',
        reason: 'name is required',
        reasonCode: 'required',
      });
    }
    if (typeof body.url !== 'string' || !body.url.trim()) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'url',
        reason: 'url is required',
        reasonCode: 'required',
      });
    }

    if (activeLogin) {
      await activeLogin.session.cancel();
      clearActiveLogin();
    }

    const currentSettings = resolveSettings({}, locations);
    const project = discoverProject(
      testsDir,
      typeof body.configPath === 'string' && body.configPath.trim()
        ? body.configPath.trim()
        : activeProject?.configPath,
    );
    const store = new SessionStore({ locations, clock });
    const session = await startSessionLogin({
      project,
      store,
      name: body.name.trim(),
      url: body.url.trim(),
      channel:
        typeof body.channel === 'string' && body.channel.trim()
          ? body.channel.trim()
          : currentSettings.channel,
      lifetimeHours: currentSettings.sessionLifetimeHours,
      testDriver: options.loginTestDriver,
    });

    const timer = setTimeout(() => {
      if (activeLogin?.session === session) {
        void session.cancel();
        clearActiveLogin();
      }
    }, loginTimeoutMs);

    activeLogin = { session, timer };
    void session.waitUntilClosed().then(() => {
      if (activeLogin?.session === session) {
        clearActiveLogin();
      }
    });

    return {
      started: true,
      name: session.name,
      loginUrl: session.loginUrl,
      origin: session.origin,
    };
  });

  app.post('/api/sessions/login/confirm', async () => {
    if (!activeLogin) {
      return { saved: false, session: null };
    }
    const current = activeLogin;
    clearActiveLogin();
    const saved = await current.session.confirm();
    return { saved: Boolean(saved), session: saved };
  });

  app.delete('/api/sessions/login', async () => {
    if (!activeLogin) {
      return { cancelled: false };
    }
    const current = activeLogin;
    clearActiveLogin();
    await current.session.cancel();
    return { cancelled: true };
  });

  app.post('/api/sessions/:name/check', async (req) => {
    const params = req.params as { name: string };
    const body = (req.body ?? {}) as { testsDir?: unknown; configPath?: unknown };
    const testsDir =
      typeof body.testsDir === 'string' && body.testsDir.trim()
        ? body.testsDir.trim()
        : activeProject?.testsDir;
    if (!testsDir) {
      throw new TakeproofError('INVALID_OPTION', {
        option: 'testsDir',
        reason: 'testsDir is required',
        reasonCode: 'selectProject',
      });
    }
    const project = discoverProject(
      testsDir,
      typeof body.configPath === 'string' && body.configPath.trim()
        ? body.configPath.trim()
        : activeProject?.configPath,
    );
    const store = new SessionStore({ locations, clock });
    const checked = await checkSession({
      project,
      store,
      name: params.name,
      channel: resolveSettings({}, locations).channel,
    });
    return {
      valid: checked.valid,
      session: checked.info,
    };
  });

  app.delete('/api/sessions/:name', async (req) => {
    const params = req.params as { name: string };
    const store = new SessionStore({ locations, clock });
    store.delete(params.name);
    return { deleted: true, name: params.name };
  });

  // --- Evidence ---
  app.get('/api/evidence', async (req) => {
    const query = req.query as { outputDir?: string };
    const targetDir = query.outputDir ?? activeProject?.outputDir;
    if (!targetDir) {
      return { outputDir: null, tickets: [] };
    }
    const tickets = listEvidenceTickets(targetDir, registeredOutputDirs);
    return { outputDir: resolve(targetDir), tickets };
  });

  app.get('/api/evidence/file', async (req, reply) => {
    const query = req.query as {
      outputDir?: string;
      ticket?: string;
      test?: string;
      file?: string;
      failed?: string;
    };
    const targetDir = query.outputDir ?? activeProject?.outputDir;
    if (!targetDir || !query.ticket || !query.file) {
      throw new TakeproofError('EVIDENCE_PATH_FORBIDDEN', { path: String(query.file ?? '') });
    }

    const resolved = resolveEvidenceFile({
      outputDir: targetDir,
      ticket: query.ticket,
      testFolder: query.test,
      fileName: query.file,
      failed: query.failed === '1' || query.failed === 'true',
      registeredDirs: registeredOutputDirs,
    });

    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Accept-Ranges', 'bytes');
    if (resolved.isSummaryHtml) {
      reply.header('Content-Security-Policy', SUMMARY_SANDBOX_CSP);
    }

    const rangeHeader = req.headers.range;
    if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader)) {
      const [startStr, endStr] = rangeHeader.replace(/^bytes=/i, '').split('-');
      const start = startStr ? Number(startStr) : 0;
      const end = endStr
        ? Math.min(Number(endStr), resolved.sizeBytes - 1)
        : resolved.sizeBytes - 1;
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        start > end ||
        start >= resolved.sizeBytes
      ) {
        return reply.code(416).header('Content-Range', `bytes */${resolved.sizeBytes}`).send();
      }
      reply
        .code(206)
        .header('Content-Type', resolved.contentType)
        .header('Content-Range', `bytes ${start}-${end}/${resolved.sizeBytes}`)
        .header('Content-Length', String(end - start + 1));
      return reply.send(createReadStream(resolved.fullPath, { start, end }));
    }

    reply
      .header('Content-Type', resolved.contentType)
      .header('Content-Length', String(resolved.sizeBytes));
    return reply.send(createReadStream(resolved.fullPath));
  });

  app.get('/api/evidence/:ticket/zip', async (req, reply) => {
    const params = req.params as { ticket: string };
    const query = req.query as { outputDir?: string };
    const targetDir = query.outputDir ?? activeProject?.outputDir;
    if (!targetDir) {
      throw new TakeproofError('EVIDENCE_NOT_FOUND', { path: params.ticket });
    }
    const archive = createTicketZipStream({
      outputDir: targetDir,
      ticket: params.ticket,
      registeredDirs: registeredOutputDirs,
    });
    reply
      .header('Content-Type', 'application/zip')
      .header('Content-Disposition', `attachment; filename="${params.ticket}.zip"`);
    return reply.send(archive);
  });

  // --- Failures ---
  app.get('/api/failures', async () => {
    const outputDir = lastRunResult?.outputDir ?? activeProject?.outputDir ?? null;
    // Attach relative screenshot references from published _failed evidence when available
    const tickets =
      outputDir && registeredOutputDirs.has(normalizeDirKey(outputDir))
        ? listEvidenceTickets(outputDir, registeredOutputDirs)
        : [];
    const failedByTestId = new Map<
      string,
      { ticket: string; folder: string; screenshotFile?: string }
    >();
    for (const tk of tickets) {
      for (const entry of tk.entries) {
        if (entry.isFailed) {
          failedByTestId.set(entry.evidence.testId, {
            ticket: tk.ticket,
            folder: entry.folder,
            screenshotFile: entry.evidence.images[entry.evidence.images.length - 1]?.fileName,
          });
        }
      }
    }

    return {
      outputDir,
      failures: lastFailures.map((f) => ({
        ...f,
        evidenceRef: failedByTestId.get(f.testId) ?? null,
      })),
    };
  });

  // --- Settings ---
  app.get('/api/settings', async () => {
    const current = resolveSettings({}, locations);
    const ffmpeg = await findFfmpeg({ settingsFfmpegPath: current.ffmpegPath });
    return {
      settings: current,
      ffmpeg: ffmpeg
        ? { available: true, path: ffmpeg.path, source: ffmpeg.source }
        : { available: false },
    };
  });

  app.put('/api/settings', async (req) => {
    const body = (req.body ?? {}) as Partial<TakeproofSettings>;
    const validation = validateSettingsDocument({
      schemaVersion: CURRENT_SCHEMA_VERSION,
      settings: body,
    });
    if (!validation.ok) {
      const first = validation.issues[0];
      throw new TakeproofError('INVALID_SETTINGS', {
        file: 'settings.json',
        field: first?.field ?? '$',
        reason: first?.message ?? 'invalid settings',
        ...first?.params,
      });
    }
    const saved = saveSettingsFile(body, locations);
    const ffmpeg = await findFfmpeg({ settingsFfmpegPath: saved.ffmpegPath });
    return {
      settings: saved,
      ffmpeg: ffmpeg
        ? { available: true, path: ffmpeg.path, source: ffmpeg.source }
        : { available: false },
    };
  });

  // P5.S7 repair routes (registered by default, sharing the single-run lock and security hook)
  const repairRegistrar = options.repairRegistrar ?? createRepairRouteRegistrar();
  repairRegistrar.register({
    app,
    acquireRunSlot: (kind, testsDir) => acquireRunSlot(kind, testsDir),
    eventBus,
    locations,
    clock,
    env,
    getActiveProject: () => activeProject,
  });

  // Static built Angular UI (never throws if dir not yet built during unit/backend tests)
  const uiDir = options.uiDistDir ?? getDefaultUiDistDir();
  if (existsSync(uiDir)) {
    await app.register(fastifyStatic, {
      root: uiDir,
      prefix: '/',
      index: ['index.html'],
    });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) {
        return sendError(reply, 404, new TakeproofError('EVIDENCE_NOT_FOUND', { path: req.url }));
      }
      return reply.sendFile('index.html');
    });
  }

  try {
    await app.listen({ host: SERVER_HOST, port: requestedPort });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EADDRINUSE') {
      const suggestedPort = requestedPort > 0 && requestedPort < 65535 ? requestedPort + 1 : 4301;
      throw new TakeproofError('SERVER_PORT_IN_USE', {
        port: requestedPort,
        suggestedPort,
      });
    }
    throw err;
  }

  const address = app.server.address();
  const actualPort = typeof address === 'object' && address ? address.port : requestedPort;
  authState = createServerAuthState(actualPort);

  const baseUrl = `http://${SERVER_HOST}:${actualPort}`;
  const tokenizedUrl = `${baseUrl}/#${authState.initialToken}`;

  // Suppress unused variable warning for cachedTests (used for state inspection if needed)
  void cachedTests;

  return {
    host: SERVER_HOST,
    port: actualPort,
    baseUrl,
    tokenizedUrl,
    token: authState.initialToken,
    getRegisteredApiRoutes() {
      return [...registeredRoutes];
    },
    async close() {
      if (activeRunController) {
        activeRunController.abort();
      }
      if (activeRunPromise) {
        await activeRunPromise.catch(() => {});
      }
      if (activeLogin) {
        const current = activeLogin;
        clearActiveLogin();
        await current.session.cancel().catch(() => {});
      }
      for (const conn of Array.from(activeSseConnections)) {
        conn.cleanup();
        try {
          conn.raw.end();
        } catch {
          // Ignore closed stream
        }
      }
      app.server.closeAllConnections?.();
      await app.close();
    },
  };
}

export { AUTH_COOKIE_NAME } from './auth.js';
export { ServerEventBus } from './events.js';
