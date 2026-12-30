import { request as httpRequest } from 'node:http';
import { networkInterfaces } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveDataLocations } from '@takeproof/core';
import { startTakeproofServer } from '@takeproof/server';

function rawHttpCall(params: {
  host?: string;
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}> {
  return new Promise((resolveCall, rejectCall) => {
    const reqHeaders: Record<string, string> = { ...(params.headers ?? {}) };
    if (params.body !== undefined && !reqHeaders['Content-Length']) {
      reqHeaders['Content-Length'] = String(Buffer.byteLength(params.body, 'utf8'));
    }
    const req = httpRequest(
      {
        hostname: params.host ?? '127.0.0.1',
        port: params.port,
        method: params.method,
        path: params.path,
        headers: reqHeaders,
      },
      (res) => {
        const chunks: string[] = [];
        res.on('data', (c: Buffer) => chunks.push(c.toString('utf8')));
        res.on('end', () =>
          resolveCall({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: chunks.join(''),
          }),
        );
      },
    );
    req.on('error', rejectCall);
    if (params.body !== undefined) {
      req.write(params.body);
    }
    req.end();
  });
}

async function authenticate(port: number, token: string): Promise<string> {
  const res = await rawHttpCall({
    port,
    method: 'POST',
    path: '/api/auth',
    headers: {
      Host: `127.0.0.1:${port}`,
      Origin: `http://127.0.0.1:${port}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ token }),
  });
  expect(res.status).toBe(200);
  const setCookie = res.headers['set-cookie'];
  const raw = Array.isArray(setCookie) ? setCookie[0] : setCookie;
  expect(raw).toContain('HttpOnly');
  expect(raw).toContain('SameSite=Strict');
  return (raw ?? '').split(';')[0] ?? '';
}

describe('server security integration', () => {
  it('rejects a different host, a missing cookie, another origin and another content type', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sec-'));
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });
    try {
      const cookie = await authenticate(srv.port, srv.token);

      // Different Host
      const badHost = await rawHttpCall({
        port: srv.port,
        method: 'GET',
        path: '/api/state',
        headers: { Host: 'evil.example.com:4300', Cookie: cookie },
      });
      expect(badHost.status).toBe(403);
      expect(JSON.parse(badHost.body).code).toBe('SERVER_FORBIDDEN_HOST');

      // Missing cookie
      const noCookie = await rawHttpCall({
        port: srv.port,
        method: 'GET',
        path: '/api/state',
        headers: { Host: `127.0.0.1:${srv.port}` },
      });
      expect(noCookie.status).toBe(401);
      expect(JSON.parse(noCookie.body).code).toBe('SERVER_UNAUTHORIZED');

      // Another Origin on mutating route
      const badOrigin = await rawHttpCall({
        port: srv.port,
        method: 'PUT',
        path: '/api/settings',
        headers: {
          Host: `127.0.0.1:${srv.port}`,
          Origin: 'https://evil.example.com',
          'Content-Type': 'application/json',
          Cookie: cookie,
        },
        body: JSON.stringify({ slowMo: 100 }),
      });
      expect(badOrigin.status).toBe(403);
      expect(JSON.parse(badOrigin.body).code).toBe('SERVER_FORBIDDEN_ORIGIN');

      // Wrong Content-Type on mutating route
      const badCt = await rawHttpCall({
        port: srv.port,
        method: 'PUT',
        path: '/api/settings',
        headers: {
          Host: `127.0.0.1:${srv.port}`,
          Origin: `http://127.0.0.1:${srv.port}`,
          'Content-Type': 'text/plain',
          Cookie: cookie,
        },
        body: '{}',
      });
      expect(badCt.status).toBe(415);
      expect(JSON.parse(badCt.body).code).toBe('SERVER_INVALID_CONTENT_TYPE');
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('every registered route is protected', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sec-routes-'));
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });
    try {
      const routes = srv.getRegisteredApiRoutes();
      expect(routes.length).toBeGreaterThan(10);

      for (const route of routes) {
        if (route.url === '/api/auth' && route.method === 'POST') continue;
        const concretePath = route.url.replace(/:([a-zA-Z0-9_]+)/g, 'sample');
        const headers: Record<string, string> = {
          Host: `127.0.0.1:${srv.port}`,
        };
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method)) {
          headers['Origin'] = `http://127.0.0.1:${srv.port}`;
          headers['Content-Type'] = 'application/json';
        }
        const res = await rawHttpCall({
          port: srv.port,
          method: route.method,
          path: concretePath,
          headers,
          body: ['POST', 'PUT', 'PATCH', 'DELETE'].includes(route.method) ? '{}' : undefined,
        });
        expect(res.status, `${route.method} ${route.url} must require auth`).toBe(401);
      }
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('a token works once', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sec-once-'));
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });
    try {
      await authenticate(srv.port, srv.token);
      const second = await rawHttpCall({
        port: srv.port,
        method: 'POST',
        path: '/api/auth',
        headers: {
          Host: `127.0.0.1:${srv.port}`,
          Origin: `http://127.0.0.1:${srv.port}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ token: srv.token }),
      });
      expect(second.status).toBe(401);
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('is not reachable through another network address of the computer', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sec-bind-'));
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });
    try {
      expect(srv.host).toBe('127.0.0.1');
      const ifaces = networkInterfaces();
      const nonLoopbackIpv4 = Object.values(ifaces)
        .flat()
        .find((i) => i && i.family === 'IPv4' && !i.internal)?.address;

      if (nonLoopbackIpv4) {
        await expect(
          rawHttpCall({
            host: nonLoopbackIpv4,
            port: srv.port,
            method: 'GET',
            path: '/api/state',
            headers: { Host: `127.0.0.1:${srv.port}` },
          }),
        ).rejects.toThrow();
      }
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('sends the security headers and no CORS headers', async () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-sec-hdrs-'));
    const srv = await startTakeproofServer({
      port: 0,
      locations: resolveDataLocations({ TAKEPROOF_HOME: home }),
    });
    try {
      const cookie = await authenticate(srv.port, srv.token);
      const res = await rawHttpCall({
        port: srv.port,
        method: 'GET',
        path: '/api/state',
        headers: { Host: `127.0.0.1:${srv.port}`, Cookie: cookie },
      });
      expect(res.status).toBe(200);
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(String(res.headers['content-security-policy'])).toContain("script-src 'self'");
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    } finally {
      await srv.close();
      rmSync(home, { recursive: true, force: true });
    }
  });
});
