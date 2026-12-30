import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';

export type ButtonState =
  'normal' | 'renamed' | 'duplicated' | 'hidden' | 'disabled' | 'covered' | 'unstable' | 'removed';

export type AuthMode = 'cookie' | 'localStorage' | 'sessionStorage';

export interface DemoAppHandle {
  readonly url: string;
  readonly port: number;
  readonly validToken: string;
  setButtonState(state: ButtonState): void;
  getButtonState(): ButtonState;
  invalidateSessions(): void;
  restoreSessions(): void;
  close(): Promise<void>;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function renderMainPage(buttonState: ButtonState, invoices: string[]): string {
  let actionButtonHtml = '';
  switch (buttonState) {
    case 'normal':
      actionButtonHtml = `<button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>`;
      break;
    case 'renamed':
      actionButtonHtml = `<button id="save-btn-v2" type="button" class="btn primary-action" data-testid="save-invoice">Store invoice</button>`;
      break;
    case 'duplicated':
      actionButtonHtml = `
        <button id="save-btn-1" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>
        <button id="save-btn-2" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>
      `;
      break;
    case 'hidden':
      actionButtonHtml = `<button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice" style="display:none">Save invoice</button>`;
      break;
    case 'disabled':
      actionButtonHtml = `<button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice" disabled>Save invoice</button>`;
      break;
    case 'covered':
      actionButtonHtml = `
        <div class="cover-wrap" style="position:relative;display:inline-block;">
          <button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>
          <div id="blocking-overlay" style="position:absolute;inset:0;background:rgba(0,0,0,0.5);z-index:10;">Loading overlay</div>
        </div>
      `;
      break;
    case 'unstable':
      actionButtonHtml = `
        <style>
          @keyframes jitter {
            0% { transform: translate(0px, 0px); }
            50% { transform: translate(40px, 20px); }
            100% { transform: translate(0px, 0px); }
          }
          #save-btn { animation: jitter 120ms linear infinite; display: inline-block; }
        </style>
        <button id="save-btn" type="button" class="btn primary-action" data-testid="save-invoice">Save invoice</button>
      `;
      break;
    case 'removed':
      actionButtonHtml = `<span id="no-save-notice">Saving disabled</span>`;
      break;
  }

  const listItems = invoices.map((inv) => `<li>${escapeHtml(inv)}</li>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Demo Billing App</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 24px; color: #111; background: #fff; }
    .btn { padding: 8px 16px; border: 1px solid #333; background: #eee; cursor: pointer; }
    .danger { background: #fee; border-color: #900; }
    dialog { padding: 16px; border: 1px solid #444; }
  </style>
</head>
<body>
  <header>
    <h1>Invoices</h1>
    <nav>
      <a href="/">Home</a>
      <a href="/frames">Frames &amp; Shadow</a>
      <a href="/login?mode=cookie">Login (Cookie)</a>
      <a href="/login?mode=localStorage">Login (LocalStorage)</a>
      <a href="/login?mode=sessionStorage">Login (SessionStorage)</a>
    </nav>
  </header>

  <section aria-labelledby="new-invoice-heading">
    <h2 id="new-invoice-heading">New invoice</h2>
    <form id="invoice-form" onsubmit="return false;">
      <label for="customer-input">Customer</label>
      <input id="customer-input" name="customer" type="text" placeholder="Customer name" />
      <label for="secret-pin">Security PIN</label>
      <input id="secret-pin" name="pin" type="password" value="TOP-SECRET-PIN-999" />
      <div class="actions">
        ${actionButtonHtml}
        <button id="delete-btn" type="button" class="btn danger">Delete invoice</button>
        <button id="open-dialog-btn" type="button" class="btn">Open help dialog</button>
      </div>
    </form>
    <p id="status-msg" role="status"></p>
  </section>

  <section aria-labelledby="list-heading">
    <h2 id="list-heading">Existing invoices</h2>
    <ul id="invoice-list">${listItems}</ul>
  </section>

  <dialog id="help-dialog" aria-labelledby="dialog-title">
    <h3 id="dialog-title">Invoice Help</h3>
    <p>Fill in the customer name and click Save invoice.</p>
    <button id="close-dialog-btn" type="button" class="btn">Close dialog</button>
  </dialog>

  <script>
    const list = document.getElementById('invoice-list');
    const status = document.getElementById('status-msg');
    const input = document.getElementById('customer-input');
    const dialog = document.getElementById('help-dialog');

    document.querySelectorAll('[data-testid="save-invoice"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = (input.value || 'Unnamed').trim();
        const li = document.createElement('li');
        li.textContent = name;
        list.appendChild(li);
        status.textContent = 'Saved: ' + name;
      });
    });

    document.getElementById('delete-btn').addEventListener('click', () => {
      status.textContent = 'Deleted';
    });

    document.getElementById('open-dialog-btn').addEventListener('click', () => {
      dialog.showModal();
    });

    document.getElementById('close-dialog-btn').addEventListener('click', () => {
      dialog.close();
    });
  </script>
</body>
</html>`;
}

function renderFramesPage(): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Frames and Shadow</title></head>
<body>
  <h1>Nested components</h1>
  <iframe id="inner-frame" title="Inner frame" src="/frame-content" width="400" height="120"></iframe>
  <div id="shadow-host"></div>
  <script>
    const host = document.getElementById('shadow-host');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = '<h2>Shadow section</h2><button id="shadow-btn" type="button">Shadow action</button>';
  </script>
</body>
</html>`;
}

function renderFrameContent(): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Frame</title></head>
<body>
  <button id="frame-btn" type="button">Frame action</button>
</body>
</html>`;
}

function renderLoginPage(mode: AuthMode, token: string): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Sign in</title></head>
<body>
  <h1>Sign in (${escapeHtml(mode)})</h1>
  <form id="login-form" onsubmit="return false;">
    <label for="user">User</label>
    <input id="user" type="text" value="qa-user" />
    <label for="pass">Password</label>
    <input id="pass" type="password" value="demo-only" />
    <button id="signin-btn" type="button">Sign in</button>
  </form>
  <script>
    const mode = ${JSON.stringify(mode)};
    const token = ${JSON.stringify(token)};
    document.getElementById('signin-btn').addEventListener('click', async () => {
      if (mode === 'cookie') {
        await fetch('/api/login-cookie', { method: 'POST' });
      } else if (mode === 'localStorage') {
        localStorage.setItem('tp_demo_token', token);
      } else if (mode === 'sessionStorage') {
        sessionStorage.setItem('tp_demo_token', token);
      }
      window.location.href = '/dashboard?mode=' + encodeURIComponent(mode);
    });
  </script>
</body>
</html>`;
}

function renderDashboardPage(mode: AuthMode, validToken: string, sessionActive: boolean): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Dashboard</title></head>
<body>
  <main id="app">Checking session...</main>
  <script>
    const mode = ${JSON.stringify(mode)};
    const expected = ${JSON.stringify(validToken)};
    const active = ${JSON.stringify(sessionActive)};

    function hasValidClientToken() {
      if (!active) return false;
      if (mode === 'localStorage') {
        return localStorage.getItem('tp_demo_token') === expected;
      }
      if (mode === 'sessionStorage') {
        return sessionStorage.getItem('tp_demo_token') === expected;
      }
      return true;
    }

    if (!hasValidClientToken()) {
      window.location.replace('/login?mode=' + encodeURIComponent(mode));
    } else {
      const app = document.getElementById('app');
      app.innerHTML = '<h1>Protected Dashboard</h1><p id="welcome">Welcome, authenticated user</p><button id="logout-btn" type="button">Sign out</button>';
      document.getElementById('logout-btn').addEventListener('click', async () => {
        if (mode === 'cookie') {
          await fetch('/api/logout-cookie', { method: 'POST' });
        } else if (mode === 'localStorage') {
          localStorage.removeItem('tp_demo_token');
        } else if (mode === 'sessionStorage') {
          sessionStorage.removeItem('tp_demo_token');
        }
        window.location.href = '/login?mode=' + encodeURIComponent(mode);
      });
    }
  </script>
</body>
</html>`;
}

/** The same address shows the sign-in form or the application, as many server-rendered sites do. */
function renderSameAddressPage(signedIn: boolean, form: string): string {
  const body = signedIn
    ? '<h1>Invoices</h1><p id="welcome">Welcome</p><button type="button">New invoice</button>'
    : `<h1>Sign in</h1><label>User <input name="user" /></label>
  ${form === 'password' ? '<label>Password <input name="pass" type="password" /></label>' : ''}
  <button type="button" onclick="fetch('/api/login-cookie', { method: 'POST' }).then(() => location.reload())">Sign in</button>`;
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Same address</title></head>
<body>${body}<footer>Generated in ${process.hrtime.bigint()} ns</footer></body>
</html>`;
}

/** One document whose routes are after the hash. The client decides which one is shown. */
function renderHashRoutesPage(signedIn: boolean): string {
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8" /><title>Hash routes</title></head>
<body>
  <main id="app"></main>
  <script>
    let signedIn = ${JSON.stringify(signedIn)};
    const app = document.getElementById('app');
    function render() {
      if (!signedIn && location.hash !== '#/login') { location.hash = '#/login'; return; }
      if (signedIn && location.hash === '#/login') { location.hash = '#/home'; return; }
      app.innerHTML = signedIn
        ? '<p id="welcome">Welcome</p>'
        : '<button id="go" type="button">Sign in</button>';
      document.getElementById('go')?.addEventListener('click', async () => {
        await fetch('/api/login-cookie', { method: 'POST' });
        signedIn = true;
        render();
      });
    }
    window.addEventListener('hashchange', render);
    render();
  </script>
</body>
</html>`;
}

export async function startDemoApp(options?: {
  initialButtonState?: ButtonState;
  token?: string;
}): Promise<DemoAppHandle> {
  let buttonState: ButtonState = options?.initialButtonState ?? 'normal';
  const validToken = options?.token ?? 'SECRET_DEMO_SESSION_TOKEN_42';
  let sessionsActive = true;
  const invoices = ['INV-001 Acme Corp', 'INV-002 Globex'];

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
    const path = parsed.pathname;

    if (path === '/api/switch' && req.method === 'POST') {
      const state = parsed.searchParams.get('state') as ButtonState | null;
      if (state) buttonState = state;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ buttonState }));
      return;
    }

    if (path === '/api/login-cookie' && req.method === 'POST') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': `tp_demo_cookie=${encodeURIComponent(validToken)}; Path=/; HttpOnly; SameSite=Lax`,
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (path === '/api/logout-cookie' && req.method === 'POST') {
      res.writeHead(200, {
        'content-type': 'application/json',
        'set-cookie': 'tp_demo_cookie=; Path=/; Max-Age=0',
      });
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (path === '/login') {
      const rawMode = parsed.searchParams.get('mode');
      const mode: AuthMode =
        rawMode === 'localStorage' || rawMode === 'sessionStorage' ? rawMode : 'cookie';
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderLoginPage(mode, validToken));
      return;
    }

    if (path === '/dashboard') {
      const rawMode = parsed.searchParams.get('mode');
      const mode: AuthMode =
        rawMode === 'localStorage' || rawMode === 'sessionStorage' ? rawMode : 'cookie';
      if (mode === 'cookie') {
        const cookies = parseCookies(req.headers.cookie);
        if (!sessionsActive || cookies['tp_demo_cookie'] !== validToken) {
          res.writeHead(302, { location: '/login?mode=cookie' });
          res.end();
          return;
        }
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderDashboardPage(mode, validToken, sessionsActive));
      return;
    }

    if (path === '/same-address' || path === '/hash-routes') {
      const signedIn =
        sessionsActive && parseCookies(req.headers.cookie)['tp_demo_cookie'] === validToken;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(
        path === '/hash-routes'
          ? renderHashRoutesPage(signedIn)
          : renderSameAddressPage(signedIn, parsed.searchParams.get('form') ?? ''),
      );
      return;
    }

    if (path === '/frames') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderFramesPage());
      return;
    }

    if (path === '/frame-content') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderFrameContent());
      return;
    }

    if (path === '/' || path === '/invoices') {
      const queryState = parsed.searchParams.get('button') as ButtonState | null;
      const effectiveState = queryState ?? buttonState;
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end(renderMainPage(effectiveState, invoices));
      return;
    }

    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  });

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', rejectListen);
      resolveListen();
    });
  });

  const addr = server.address() as AddressInfo;
  const url = `http://127.0.0.1:${addr.port}`;

  return {
    url,
    port: addr.port,
    validToken,
    setButtonState(state: ButtonState) {
      buttonState = state;
    },
    getButtonState() {
      return buttonState;
    },
    invalidateSessions() {
      sessionsActive = false;
    },
    restoreSessions() {
      sessionsActive = true;
    },
    async close() {
      await new Promise<void>((resolveClose) => {
        server.close(() => resolveClose());
      });
    },
  };
}
