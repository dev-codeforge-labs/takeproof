import { Injectable, InjectionToken, inject } from '@angular/core';
import type { ErrorParams, TakeproofSettings } from '@takeproof/contracts';
import { LanguageService } from './language.service';
import type {
  ApplyProposalResponse,
  CheckSessionResponse,
  ConfirmSessionLoginResponse,
  DiscardProposalResponse,
  EvidenceListResponse,
  FailuresListResponse,
  FolderListResponse,
  ProjectsResponse,
  ProposalsListResponse,
  ServerStatePayload,
  SessionsListResponse,
  SettingsResponse,
  StartRepairRequest,
  StartRepairResponse,
  StartRunRequest,
  StartRunResponse,
  StartSessionLoginRequest,
  StartSessionLoginResponse,
  TestsListRequest,
  TestsListResponse,
  TryProposalResponse,
} from './models';

export type FetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export const API_FETCH = new InjectionToken<FetchFn>('API_FETCH', {
  providedIn: 'root',
  factory: () => (input, init) => globalThis.fetch(input, init),
});

export class ApiError extends Error {
  readonly code: string;
  readonly params: ErrorParams;
  readonly status: number;

  constructor(code: string, params: ErrorParams, status: number, translatedMessage: string) {
    super(translatedMessage);
    this.name = 'ApiError';
    this.code = code;
    this.params = params;
    this.status = status;
  }
}

function isErrorPayload(value: unknown): value is { code: string; params?: ErrorParams } {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Record<string, unknown>)['code'] === 'string'
  );
}

@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly fetchFn = inject(API_FETCH);
  private readonly lang = inject(LanguageService);

  authenticate(token: string): Promise<{ authenticated: boolean }> {
    return this.request<{ authenticated: boolean }>('POST', '/api/auth', { token });
  }

  getState(): Promise<ServerStatePayload> {
    return this.request<ServerStatePayload>('GET', '/api/state');
  }

  listFolders(path?: string): Promise<FolderListResponse> {
    const query = path ? `?path=${encodeURIComponent(path)}` : '';
    return this.request<FolderListResponse>('GET', `/api/folders${query}`);
  }

  getProjects(): Promise<ProjectsResponse> {
    return this.request<ProjectsResponse>('GET', '/api/projects');
  }

  selectProject(
    testsDir: string,
    outputDir: string,
    configPath?: string,
  ): Promise<ProjectsResponse> {
    const body: Record<string, string> = { testsDir, outputDir };
    if (configPath) {
      body['configPath'] = configPath;
    }
    return this.request<ProjectsResponse>('POST', '/api/projects', body);
  }

  listTests(req: TestsListRequest = {}): Promise<TestsListResponse> {
    return this.request<TestsListResponse>('POST', '/api/tests', req);
  }

  startRun(req: StartRunRequest = {}): Promise<StartRunResponse> {
    return this.request<StartRunResponse>('POST', '/api/runs', req);
  }

  cancelRun(): Promise<{ cancelled: boolean }> {
    return this.request<{ cancelled: boolean }>('DELETE', '/api/runs/current', {});
  }

  getSessions(): Promise<SessionsListResponse> {
    return this.request<SessionsListResponse>('GET', '/api/sessions');
  }

  startSessionLogin(req: StartSessionLoginRequest): Promise<StartSessionLoginResponse> {
    return this.request<StartSessionLoginResponse>('POST', '/api/sessions/login', req);
  }

  confirmSessionLogin(): Promise<ConfirmSessionLoginResponse> {
    return this.request<ConfirmSessionLoginResponse>('POST', '/api/sessions/login/confirm', {});
  }

  cancelSessionLogin(): Promise<{ cancelled: boolean }> {
    return this.request<{ cancelled: boolean }>('DELETE', '/api/sessions/login', {});
  }

  checkSession(name: string, testsDir?: string): Promise<CheckSessionResponse> {
    const body: Record<string, string> = {};
    if (testsDir) {
      body['testsDir'] = testsDir;
    }
    return this.request<CheckSessionResponse>(
      'POST',
      `/api/sessions/${encodeURIComponent(name)}/check`,
      body,
    );
  }

  deleteSession(name: string): Promise<{ deleted: boolean; name: string }> {
    return this.request<{ deleted: boolean; name: string }>(
      'DELETE',
      `/api/sessions/${encodeURIComponent(name)}`,
      {},
    );
  }

  getEvidence(outputDir?: string): Promise<EvidenceListResponse> {
    const query = outputDir ? `?outputDir=${encodeURIComponent(outputDir)}` : '';
    return this.request<EvidenceListResponse>('GET', `/api/evidence${query}`);
  }

  getFailures(): Promise<FailuresListResponse> {
    return this.request<FailuresListResponse>('GET', '/api/failures');
  }

  startRepair(req: StartRepairRequest = {}): Promise<StartRepairResponse> {
    return this.request<StartRepairResponse>('POST', '/api/repairs', req);
  }

  getProposals(): Promise<ProposalsListResponse> {
    return this.request<ProposalsListResponse>('GET', '/api/proposals');
  }

  tryProposalCandidate(
    id: string,
    body: { locatorExpression?: string; sessionName?: string } = {},
  ): Promise<TryProposalResponse> {
    return this.request<TryProposalResponse>(
      'POST',
      `/api/proposals/${encodeURIComponent(id)}/try`,
      body,
    );
  }

  applyProposal(
    id: string,
    diffHash: string,
    sessionName?: string,
  ): Promise<ApplyProposalResponse> {
    return this.request<ApplyProposalResponse>(
      'POST',
      `/api/proposals/${encodeURIComponent(id)}/apply`,
      { diffHash, ...(sessionName ? { sessionName } : {}) },
    );
  }

  discardProposal(id: string): Promise<DiscardProposalResponse> {
    return this.request<DiscardProposalResponse>(
      'DELETE',
      `/api/proposals/${encodeURIComponent(id)}`,
      {},
    );
  }

  getSettings(): Promise<SettingsResponse> {
    return this.request<SettingsResponse>('GET', '/api/settings');
  }

  saveSettings(settings: Partial<TakeproofSettings>): Promise<SettingsResponse> {
    return this.request<SettingsResponse>('PUT', '/api/settings', settings);
  }

  getEvidenceFileUrl(params: {
    outputDir?: string;
    ticket: string;
    test?: string;
    file: string;
    failed?: boolean;
  }): string {
    const search = new URLSearchParams();
    if (params.outputDir) {
      search.set('outputDir', params.outputDir);
    }
    search.set('ticket', params.ticket);
    if (params.test) {
      search.set('test', params.test);
    }
    search.set('file', params.file);
    if (params.failed) {
      search.set('failed', '1');
    }
    return `/api/evidence/file?${search.toString()}`;
  }

  getTicketZipUrl(ticket: string, outputDir?: string): string {
    const query = outputDir ? `?outputDir=${encodeURIComponent(outputDir)}` : '';
    return `/api/evidence/${encodeURIComponent(ticket)}/zip${query}`;
  }

  private async request<T>(method: string, url: string, body?: unknown): Promise<T> {
    const init: RequestInit = {
      method,
      credentials: 'same-origin',
    };
    const upper = method.toUpperCase();
    if (upper === 'POST' || upper === 'PUT' || upper === 'PATCH' || upper === 'DELETE') {
      init.headers = { 'Content-Type': 'application/json' };
      init.body = JSON.stringify(body ?? {});
    }

    const response = await this.fetchFn(url, init);
    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text) as unknown;
      } catch {
        parsed = null;
      }
    }

    if (!response.ok) {
      if (isErrorPayload(parsed)) {
        const params = parsed.params ?? {};
        const translated = this.lang.t(`error.${parsed.code}`, params);
        throw new ApiError(parsed.code, params, response.status, translated);
      }
      const fallbackParams: ErrorParams = {
        reason: response.statusText || `HTTP ${response.status}`,
      };
      const translated = this.lang.t('error.INTERNAL_ERROR', fallbackParams);
      throw new ApiError('INTERNAL_ERROR', fallbackParams, response.status, translated);
    }

    return parsed as T;
  }
}
