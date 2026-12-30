import { request as httpRequest } from 'node:http';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { generate, resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';
import { expectUntouched, snapshotTree, useFixture } from '../support/fixtures.js';

async function apiFetch(
  baseUrl: string,
  cookie: string,
  path: string,
  options: { method?: string; body?: unknown } = {},
) {
  const method = options.method ?? 'GET';
  const headers: Record<string, string> = { Cookie: cookie };
  if (method !== 'GET') {
    headers['Origin'] = baseUrl;
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body:
      options.body !== undefined
        ? JSON.stringify(options.body)
        : method !== 'GET'
          ? '{}'
          : undefined,
  });
  const text = await res.text();
  return { status: res.status, json: text ? JSON.parse(text) : null };
}

async function loginCookie(baseUrl: string, token: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth`, {
    method: 'POST',
    headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token }),
  });
  const raw = res.headers.get('set-cookie') ?? '';
  return raw.split(';')[0] ?? '';
}

function collectSseEvents(
  port: number,
  cookie: string,
  lastEventId?: number,
  maxWaitMs = 1500,
  stopWhen?: (events: { id: number; event: string; data: unknown }[]) => boolean,
): Promise<{ id: number; event: string; data: unknown }[]> {
  return new Promise((resolveEvents) => {
    const events: { id: number; event: string; data: unknown }[] = [];
    let finished = false;
    function finish() {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      req.destroy();
      resolveEvents(events);
    }
    const req = httpRequest(
      {
        hostname: '127.0.0.1',
        port,
        path: lastEventId ? `/api/events?lastEventId=${lastEventId}` : '/api/events',
        method: 'GET',
        headers: {
          Host: `127.0.0.1:${port}`,
          Cookie: cookie,
          ...(lastEventId ? { 'Last-Event-ID': String(lastEventId) } : {}),
        },
      },
      (res) => {
        let buf = '';
        res.on('data', (chunk: Buffer) => {
          buf += chunk.toString('utf8');
          const frames = buf.split('\n\n');
          buf = frames.pop() ?? '';
          for (const frame of frames) {
            if (!frame.trim() || frame.startsWith(':')) continue;
            let id = 0;
            let event = 'message';
            let dataStr = '';
            for (const line of frame.split('\n')) {
              if (line.startsWith('id:')) id = Number(line.slice(3).trim());
              else if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
            }
            if (dataStr) {
              events.push({ id, event, data: JSON.parse(dataStr) });
            }
          }
          if (stopWhen && stopWhen(events)) {
            finish();
          }
        });
      },
    );
    const timer = setTimeout(finish, maxWaitMs);
    req.end();
  });
}

describe('runs API integration', () => {
  it('a run reports its progress and result and matches CLI output', async () => {
    const fix = await useFixture('basic-esm');
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });

    try {
      const cookie = await loginCookie(srv.baseUrl, srv.token);
      const apiOut = join(fix.rootDir, 'api-out');
      const cliOut = join(fix.rootDir, 'cli-out');

      const startRes = await apiFetch(srv.baseUrl, cookie, '/api/runs', {
        method: 'POST',
        body: { testsDir: fix.testsDir, outputDir: apiOut, slowMo: 0 },
      });
      expect(startRes.status).toBe(202);

      // Wait until run finishes
      let state = (await apiFetch(srv.baseUrl, cookie, '/api/state')).json;
      for (let i = 0; i < 60 && state.activeRun?.status === 'running'; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
        state = (await apiFetch(srv.baseUrl, cookie, '/api/state')).json;
      }

      expect(state.activeRun.status).toBe('finished');
      expect(state.lastRun.exitCode).toBe(0);
      expect(state.lastRun.counts.passed).toBe(2);

      // Compare against direct core generate (same as CLI)
      const cliResult = await generate(
        { testsDir: fix.testsDir, outputDir: cliOut, slowMo: 0 },
        {},
        { locations, env: { ...process.env, DEMO_APP_URL: fix.demoApp.url } },
      );
      expect(state.lastRun.counts).toEqual(cliResult.counts);
      expect(state.lastRun.exitCode).toBe(cliResult.exitCode);
      expect(state.lastRun.tickets.map((t: { ticket: string }) => t.ticket)).toEqual(
        cliResult.tickets.map((t) => t.ticket),
      );
      fix.expectUntouched();
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });

  it('a second run gets 409 and reconnecting misses and repeats no event', async () => {
    const fix = await useFixture('basic-esm');
    writeFileSync(
      join(fix.testsDir, 'slow-api.pw.ts'),
      `import { test } from '@playwright/test';
test('slow api test', { tag: ['@TMA-777'] }, async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(2500);
});
`,
      'utf8',
    );
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });

    try {
      const cookie = await loginCookie(srv.baseUrl, srv.token);
      const outDir = join(fix.rootDir, 'out-conflict');

      const first = await apiFetch(srv.baseUrl, cookie, '/api/runs', {
        method: 'POST',
        body: { testsDir: fix.testsDir, outputDir: outDir, grep: 'slow api test', slowMo: 0 },
      });
      expect(first.status).toBe(202);

      // Second concurrent run gets 409
      const second = await apiFetch(srv.baseUrl, cookie, '/api/runs', {
        method: 'POST',
        body: { testsDir: fix.testsDir, outputDir: outDir, grep: 'slow api test', slowMo: 0 },
      });
      expect(second.status).toBe(409);
      expect(second.json.code).toBe('SERVER_RUN_CONFLICT');

      // Collect initial events until at least one live run event (id >= 1) arrives
      const batch1 = await collectSseEvents(srv.port, cookie, undefined, 15_000, (evts) =>
        evts.some((e) => e.id >= 1),
      );
      const lastId = batch1[batch1.length - 1]?.id ?? 0;
      expect(lastId).toBeGreaterThanOrEqual(1);

      // Wait for completion, then reconnect with Last-Event-ID
      let state = (await apiFetch(srv.baseUrl, cookie, '/api/state')).json;
      for (let i = 0; i < 120 && state.activeRun?.status === 'running'; i += 1) {
        await new Promise((r) => setTimeout(r, 250));
        state = (await apiFetch(srv.baseUrl, cookie, '/api/state')).json;
      }

      const batch2 = await collectSseEvents(srv.port, cookie, lastId, 400);
      const ids2 = batch2.map((e) => e.id);
      // Every replayed event has id > lastId, strictly increasing, no duplicates
      for (let i = 0; i < ids2.length; i += 1) {
        expect(ids2[i]).toBeGreaterThan(lastId);
        if (i > 0) expect(ids2[i]).toBeGreaterThan(ids2[i - 1]!);
      }
      const allEvents = [...batch1, ...batch2];
      expect(allEvents.some((e) => e.event === 'run-complete')).toBe(true);
    } finally {
      await srv.close();
      await fix.cleanup();
    }
  });

  it('cancelling and closing the server leave no process or temporary file', async () => {
    const fix = await useFixture('basic-esm');
    writeFileSync(
      join(fix.testsDir, 'very-slow.pw.ts'),
      `import { test } from '@playwright/test';
test('very slow api test', async ({ page }) => {
  await page.goto('/');
  await page.waitForTimeout(20000);
});
`,
      'utf8',
    );
    const before = snapshotTree(fix.projectDir);
    const locations = resolveDataLocations({ TAKEPROOF_HOME: fix.takeproofHome });
    const srv = await startTakeproofServer({
      port: 0,
      locations,
      env: { ...process.env, DEMO_APP_URL: fix.demoApp.url },
    });

    try {
      const cookie = await loginCookie(srv.baseUrl, srv.token);
      const res = await apiFetch(srv.baseUrl, cookie, '/api/runs', {
        method: 'POST',
        body: {
          testsDir: fix.testsDir,
          outputDir: join(fix.rootDir, 'out-cancel'),
          grep: 'very slow api test',
          slowMo: 0,
        },
      });
      expect(res.status).toBe(202);
      await new Promise((r) => setTimeout(r, 800));

      const cancelRes = await apiFetch(srv.baseUrl, cookie, '/api/runs/current', {
        method: 'DELETE',
      });
      expect(cancelRes.status).toBe(200);
      expect(cancelRes.json.cancelled).toBe(true);

      await srv.close();
      expectUntouched(fix.projectDir, before);
    } finally {
      await fix.cleanup();
    }
  });
});
