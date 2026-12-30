import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  transformPlaywrightConfig,
  unwrapConfigModule,
  type BridgeTransformOptions,
} from './config.js';

const baseOptions: BridgeTransformOptions = {
  workingDir: '/tmp/tp-work-1',
  reporterPath: '/tmp/reporter.cjs',
  manifestPath: '/tmp/tp-work-1/manifest.json',
  runId: 'run-1',
  projectRoot: '/tmp/project',
  configPath: '/tmp/project/playwright.config.ts',
  playwrightVersion: '1.66.1',
  slowMo: 300,
  viewportWidth: 1280,
  viewportHeight: 720,
  supportsVideoFps: true,
};

describe('bridge configuration', () => {
  it('selects no test of the login and teardown projects when they are skipped', () => {
    const original = {
      projects: [
        { name: 'login', teardown: 'logout', grep: /sign in/ },
        { name: 'logout' },
        { name: 'web', dependencies: ['login'] },
      ],
    };
    const matches = (options: Partial<BridgeTransformOptions>) => {
      const result = transformPlaywrightConfig(original, { ...baseOptions, ...options });
      return (result['projects'] as { name: string; grep?: RegExp }[])
        .filter((p) => !p.grep || p.grep.test('any sign in'))
        .map((p) => p.name);
    };

    expect(matches({})).toEqual(['login', 'logout', 'web']);
    expect(matches({ skipLoginProjects: true })).toEqual(['web']);
    expect(matches({ skipLoginProjects: true, selectedTestPatterns: ['sign in'] })).toEqual([
      'web',
    ]);
  });

  it('applies each row of the table in general and in every project', () => {
    const original = {
      timeout: 20_000,
      outputDir: './project-results',
      updateSnapshots: 'missing',
      workers: 4,
      reporter: [['html']],
      use: {
        trace: 'on',
        video: 'off',
        screenshot: 'off',
        viewport: { width: 800, height: 600 },
      },
      projects: [
        {
          name: 'desktop',
          outputDir: './custom-project-out',
          timeout: 15_000,
          use: {
            trace: 'retain-on-failure',
            viewport: { width: 1024, height: 768 },
          },
        },
      ],
    };

    const result = transformPlaywrightConfig(original, {
      ...baseOptions,
      storageStatePath: '/tmp/session-state.json',
    });

    expect(result['outputDir']).toBe('/tmp/tp-work-1');
    expect(result['updateSnapshots']).toBe('none');
    expect(result['workers']).toBe(1);
    expect(result['timeout']).toBe(60_000);
    expect(Array.isArray(result['reporter'])).toBe(true);
    expect((result['reporter'] as unknown[][])[0]?.[0]).toBe('/tmp/reporter.cjs');

    const rootUse = result['use'] as Record<string, unknown>;
    expect(rootUse['video']).toEqual({ mode: 'on', size: { width: 1280, height: 720 }, fps: 12 });
    expect(rootUse['screenshot']).toEqual({ mode: 'on', fullPage: true });
    expect(rootUse['trace']).toBe('off');
    expect(rootUse['viewport']).toEqual({ width: 1280, height: 720 });
    expect(rootUse['launchOptions']).toEqual({ slowMo: 300 });
    expect(rootUse['storageState']).toBe('/tmp/session-state.json');

    const proj = (result['projects'] as Record<string, unknown>[])[0]!;
    expect(proj['outputDir']).toBe('/tmp/tp-work-1');
    expect(proj['timeout']).toBe(45_000);
    const projUse = proj['use'] as Record<string, unknown>;
    expect(projUse['video']).toEqual({ mode: 'on', size: { width: 1280, height: 720 }, fps: 12 });
    expect(projUse['screenshot']).toEqual({ mode: 'on', fullPage: true });
    expect(projUse['trace']).toBe('off');
    expect(projUse['viewport']).toEqual({ width: 1280, height: 720 });
    expect(projUse['launchOptions']).toEqual({ slowMo: 300 });
    expect(projUse['storageState']).toBe('/tmp/session-state.json');
  });

  it('keeps web server, global setup, retries, grep and dependencies', () => {
    const original = {
      webServer: { command: 'node server.js', port: 3000 },
      globalSetup: './global-setup.ts',
      retries: 2,
      grep: /@smoke/,
      projects: [{ name: 'auth-setup' }, { name: 'main', dependencies: ['auth-setup'] }],
    };

    const result = transformPlaywrightConfig(original, baseOptions);
    expect(result['webServer']).toEqual(original.webServer);
    expect(result['globalSetup']).toBe('./global-setup.ts');
    expect(result['retries']).toBe(2);
    expect(result['grep']).toEqual(/@smoke/);
    const projects = result['projects'] as Record<string, unknown>[];
    expect(projects[1]?.['dependencies']).toEqual(['auth-setup']);
  });

  it('a selection replaces the filter of each project except the login ones', () => {
    const patterns = ['^ ?app a\\.ts one$', '^ ?app a\\.ts two$'];
    const result = transformPlaywrightConfig(
      {
        grep: /@smoke/i,
        projects: [
          { name: 'auth' },
          { name: 'app', dependencies: ['auth'], grep: [/@x/, /@y/] },
          { name: 'other' },
        ],
      },
      { ...baseOptions, selectedTestPatterns: patterns },
    );
    // Login projects keep the filter they had, so that signing in always runs whole
    expect(result['grep']).toEqual(/@smoke/i);
    const [auth, app, other] = result['projects'] as Record<string, unknown>[];
    expect(auth?.['grep']).toBeUndefined();
    for (const project of [app, other]) {
      const grep = project?.['grep'] as RegExp;
      expect(grep.test('app a.ts one')).toBe(true);
      expect(grep.test('app a.ts two')).toBe(true);
      expect(grep.test('app a.ts one more')).toBe(false);
      expect(grep.test('APP a.ts one')).toBe(false);
    }

    const single = transformPlaywrightConfig(
      { grep: /@smoke/ },
      { ...baseOptions, selectedTestPatterns: patterns },
    );
    expect((single['grep'] as RegExp).test('app a.ts one')).toBe(true);
    expect((single['grep'] as RegExp).test('app a.ts three @smoke')).toBe(false);
  });

  it('merges launch options', () => {
    const original = {
      use: {
        launchOptions: { headless: true, args: ['--no-sandbox'] },
      },
      projects: [
        {
          name: 'custom',
          use: {
            launchOptions: { devtools: false },
          },
        },
      ],
    };
    const result = transformPlaywrightConfig(original, baseOptions);
    expect((result['use'] as Record<string, unknown>)['launchOptions']).toEqual({
      headless: true,
      args: ['--no-sandbox'],
      slowMo: 300,
    });
    const proj = (result['projects'] as Record<string, unknown>[])[0]!;
    expect((proj['use'] as Record<string, unknown>)['launchOptions']).toEqual({
      headless: true,
      args: ['--no-sandbox'],
      devtools: false,
      slowMo: 300,
    });
  });

  it('mobile projects keep their viewport and the video uses it', () => {
    const original = {
      projects: [
        {
          name: 'iphone',
          use: {
            isMobile: true,
            viewport: { width: 390, height: 844 },
          },
        },
      ],
    };
    const result = transformPlaywrightConfig(original, baseOptions);
    const proj = (result['projects'] as Record<string, unknown>[])[0]!;
    const projUse = proj['use'] as Record<string, unknown>;
    expect(projUse['viewport']).toEqual({ width: 390, height: 844 });
    expect(projUse['video']).toEqual({ mode: 'on', size: { width: 390, height: 844 }, fps: 12 });
  });

  it('login projects have no video or screenshot', () => {
    const original = {
      projects: [
        { name: 'setup-login' },
        { name: 'teardown-cleanup' },
        { name: 'app', dependencies: ['setup-login'], teardown: 'teardown-cleanup' },
      ],
    };
    const result = transformPlaywrightConfig(original, baseOptions);
    const projects = result['projects'] as Record<string, unknown>[];
    expect((projects[0]?.['use'] as Record<string, unknown>)['video']).toBe('off');
    expect((projects[0]?.['use'] as Record<string, unknown>)['screenshot']).toBe('off');
    expect((projects[1]?.['use'] as Record<string, unknown>)['video']).toBe('off');
    expect((projects[1]?.['use'] as Record<string, unknown>)['screenshot']).toBe('off');
    expect((projects[2]?.['use'] as Record<string, unknown>)['video']).toEqual({
      mode: 'on',
      size: { width: 1280, height: 720 },
      fps: 12,
    });
  });

  it('leaves out options the version lacks', () => {
    const result = transformPlaywrightConfig(
      {},
      {
        ...baseOptions,
        playwrightVersion: '1.50.0',
        supportsVideoFps: false,
      },
    );
    const rootUse = result['use'] as Record<string, unknown>;
    expect(rootUse['video']).toEqual({ mode: 'on', size: { width: 1280, height: 720 } });
    expect((rootUse['video'] as Record<string, unknown>)['fps']).toBeUndefined();
  });

  it('does not change the original object', () => {
    const original = {
      timeout: 30_000,
      use: {
        trace: 'on',
        launchOptions: { args: ['--a'] },
      },
      projects: [
        {
          name: 'p1',
          use: { viewport: { width: 800, height: 600 } },
        },
      ],
    };
    const snapshot = JSON.stringify(original);
    transformPlaywrightConfig({ default: { default: original } }, baseOptions);
    expect(JSON.stringify(original)).toBe(snapshot);
    expect(unwrapConfigModule({ default: { default: { workers: 2 } } })).toEqual({ workers: 2 });
  });

  it('bundle has no require of a package outside Node.js', () => {
    const bridgeDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
    const bundlePath = resolve(bridgeDir, 'dist', 'bridge.cjs');
    if (existsSync(bundlePath)) {
      const code = readFileSync(bundlePath, 'utf8');
      const requires = Array.from(code.matchAll(/\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g)).map(
        (m) => m[1] ?? '',
      );
      for (const req of requires) {
        expect(req.startsWith('node:')).toBe(true);
      }
    }
  });

  it('the channel of the settings is only a default for Chromium', () => {
    const channelsOf = (config: Record<string, unknown>) => {
      const result = transformPlaywrightConfig(config, { ...baseOptions, channel: 'chrome' });
      const use = (value: unknown) => (value as { use: Record<string, unknown> }).use['channel'];
      const projects = (result['projects'] ?? []) as unknown[];
      return [use(result), ...projects.map(use)];
    };

    expect(channelsOf({})).toEqual(['chrome']);
    expect(channelsOf({ use: { channel: 'msedge' } })).toEqual(['msedge']);
    expect(channelsOf({ use: { browserName: 'firefox' } })).toEqual([undefined]);
    expect(channelsOf({ use: { launchOptions: { executablePath: '/opt/chrome' } } })).toEqual([
      undefined,
    ]);
    // In the general values it would also reach the projects of other browsers
    expect(
      channelsOf({
        projects: [
          { name: 'login' },
          { name: 'desktop', dependencies: ['login'] },
          { name: 'edge', use: { channel: 'msedge' } },
          { name: 'safari', use: { defaultBrowserType: 'webkit' } },
        ],
      }),
    ).toEqual([undefined, 'chrome', 'chrome', 'msedge', undefined]);
  });
});
