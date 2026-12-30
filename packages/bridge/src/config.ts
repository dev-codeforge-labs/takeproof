export interface BridgeTransformOptions {
  workingDir: string;
  reporterPath: string;
  manifestPath: string;
  runId: string;
  projectRoot: string;
  configPath: string;
  playwrightVersion: string;
  playwrightCorePkgPath?: string;
  slowMo: number;
  viewportWidth: number;
  viewportHeight: number;
  workers?: number;
  supportsVideoFps: boolean;
  /** Folder in which Chromium starts, when it must not be the one of the project. */
  browserCwd?: string;
  storageStatePath?: string;
  sessionStoragePath?: string;
  sessionOrigin?: string;
  /** Save the address where each test ends, without its query, to recognise a lost session. */
  recordFinalUrl?: boolean;
  /** Browser channel of the settings, for Chromium projects that choose none (FR-12). */
  channel?: string;
  selectedTestIds?: string[];
  /**
   * Exact patterns of the selected tests, matched against the text Playwright uses for `grep`.
   * They come from a listing that already applied the filters of the original configuration.
   */
  selectedTestPatterns?: string[];
  selectedFiles?: string[];
  extraGrep?: string;
  /** With a session, the projects that others depend on do not run (FR-17). */
  skipLoginProjects?: boolean;
  probeMode?: 'off' | 'learn' | 'repair' | 'trial';
  probeOutputPath?: string;
  trialReplacement?: {
    file: string;
    line: number;
    locatorExpression: string;
    oldSelectorText?: string;
  };
}

const MATCHES_NOTHING = /(?!)/;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Unwraps `export default`, `module.exports`, and nested `{ default: ... }` config exports.
 */
export function unwrapConfigModule(loaded: unknown): Record<string, unknown> {
  let current: unknown = loaded;
  let guard = 0;
  while (isPlainObject(current) && 'default' in current && guard < 5) {
    current = current['default'];
    guard += 1;
  }
  if (!isPlainObject(current)) {
    return {};
  }
  return current;
}

function findLoginProjectNames(projects: unknown): Set<string> {
  const names = new Set<string>();
  if (!Array.isArray(projects)) return names;
  for (const proj of projects) {
    if (!isPlainObject(proj)) continue;
    if (Array.isArray(proj['dependencies'])) {
      for (const dep of proj['dependencies']) {
        if (typeof dep === 'string') names.add(dep);
      }
    }
    if (typeof proj['teardown'] === 'string') {
      names.add(proj['teardown']);
    }
  }
  return names;
}

function mergeLaunchOptions(
  existingLaunchOptions: unknown,
  slowMo: number,
): Record<string, unknown> {
  const base = isPlainObject(existingLaunchOptions) ? { ...existingLaunchOptions } : {};
  return {
    ...base,
    slowMo,
  };
}

/** Gives the channel of the settings, unless the configuration chooses the browser in some way. */
function defaultChannel(
  mergedUse: Record<string, unknown>,
  launchOptions: Record<string, unknown>,
  channel: string | undefined,
): Record<string, unknown> {
  const browser = mergedUse['browserName'] ?? mergedUse['defaultBrowserType'] ?? 'chromium';
  const isChosen =
    mergedUse['channel'] || launchOptions['channel'] || launchOptions['executablePath'];
  return channel && browser === 'chromium' && !isChosen ? { channel } : {};
}

function buildVideoConfig(
  width: number,
  height: number,
  supportsVideoFps: boolean,
): Record<string, unknown> {
  const video: Record<string, unknown> = {
    mode: 'on',
    size: { width, height },
  };
  if (supportsVideoFps) {
    video['fps'] = 12;
  }
  return video;
}

function extractViewport(
  useObj: Record<string, unknown>,
): { width: number; height: number } | null {
  const vp = useObj['viewport'];
  if (isPlainObject(vp) && typeof vp['width'] === 'number' && typeof vp['height'] === 'number') {
    return { width: vp['width'], height: vp['height'] };
  }
  return null;
}

function buildProjectUse(
  rootUse: Record<string, unknown>,
  projUse: Record<string, unknown>,
  options: BridgeTransformOptions,
  isLoginProject: boolean,
): Record<string, unknown> {
  const mergedOriginal: Record<string, unknown> = {
    ...rootUse,
    ...projUse,
  };

  const mergedLaunch = mergeLaunchOptions(
    isPlainObject(projUse['launchOptions'])
      ? {
          ...(isPlainObject(rootUse['launchOptions']) ? rootUse['launchOptions'] : {}),
          ...projUse['launchOptions'],
        }
      : rootUse['launchOptions'],
    options.slowMo,
  );
  const channelUse = defaultChannel(mergedOriginal, mergedLaunch, options.channel);

  if (isLoginProject) {
    return {
      ...projUse,
      ...channelUse,
      video: 'off',
      screenshot: 'off',
      trace: 'off',
      launchOptions: mergedLaunch,
    };
  }

  const isMobile = mergedOriginal['isMobile'] === true;
  const mobileViewport = isMobile ? extractViewport(mergedOriginal) : null;
  const targetWidth = mobileViewport ? mobileViewport.width : options.viewportWidth;
  const targetHeight = mobileViewport ? mobileViewport.height : options.viewportHeight;

  const nextUse: Record<string, unknown> = {
    ...projUse,
    ...channelUse,
    video: buildVideoConfig(targetWidth, targetHeight, options.supportsVideoFps),
    screenshot: { mode: 'on', fullPage: true },
    trace: 'off',
    launchOptions: mergedLaunch,
  };

  if (isMobile) {
    if (mobileViewport) {
      nextUse['viewport'] = { ...mobileViewport };
    }
  } else {
    nextUse['viewport'] = {
      width: options.viewportWidth,
      height: options.viewportHeight,
    };
  }

  if (options.storageStatePath) {
    nextUse['storageState'] = options.storageStatePath;
  }

  // In repair mode, cap actionTimeout below the test timeout so a missing locator throws while the page is still open for DOM inspection (SPEC 8.1).
  if (options.probeMode === 'repair') {
    const existingActionTimeout =
      typeof mergedOriginal['actionTimeout'] === 'number' && mergedOriginal['actionTimeout'] > 0
        ? mergedOriginal['actionTimeout']
        : 3000;
    nextUse['actionTimeout'] = Math.min(existingActionTimeout, 3000);
  }

  return nextUse;
}

function scaleTimeout(originalTimeout: unknown, slowMo: number): number | undefined {
  if (slowMo <= 0) {
    return typeof originalTimeout === 'number' ? originalTimeout : undefined;
  }
  const base = typeof originalTimeout === 'number' ? originalTimeout : 30_000;
  return base * 3;
}

function combineGrepWithFilter(originalGrep: unknown, filterPattern: RegExp): RegExp {
  const filterSrc = filterPattern.source;
  const filterFlags = filterPattern.flags.includes('i') ? 'is' : 's';
  if (originalGrep instanceof RegExp) {
    const flags = originalGrep.flags.includes('i') || filterFlags.includes('i') ? 'is' : 's';
    return new RegExp(`^(?=.*(?:${originalGrep.source}))(?=.*(?:${filterSrc}))`, flags);
  }
  if (Array.isArray(originalGrep)) {
    const parts = originalGrep
      .filter((item): item is RegExp => item instanceof RegExp)
      .map((r) => `(?:${r.source})`);
    if (parts.length > 0) {
      return new RegExp(`^(?=.*(?:${parts.join('|')}))(?=.*(?:${filterSrc}))`, filterFlags);
    }
  }
  return filterPattern;
}

/**
 * Pure transformation of a Playwright config following SPEC 5.2.
 * Never mutates the original object or any nested project/use object.
 */
export function transformPlaywrightConfig(
  rawOriginal: unknown,
  options: BridgeTransformOptions,
): Record<string, unknown> {
  const original = unwrapConfigModule(rawOriginal);
  const originalUse = isPlainObject(original['use']) ? original['use'] : {};
  const loginProjects = findLoginProjectNames(original['projects']);

  const hasProjects = Array.isArray(original['projects']) && original['projects'].length > 0;

  // With projects, each one gets the channel below, because the general one would reach every browser
  const rootOptions = hasProjects ? { ...options, channel: undefined } : options;
  const rootUse = buildProjectUse({}, originalUse, rootOptions, false);

  const reporterConfig: unknown[] = [
    [
      options.reporterPath,
      {
        manifestPath: options.manifestPath,
        runId: options.runId,
        projectRoot: options.projectRoot,
        configPath: options.configPath,
        playwrightVersion: options.playwrightVersion,
        loginProjects: Array.from(loginProjects),
        selectedTestIds: options.selectedTestIds,
      },
    ],
  ];

  const transformed: Record<string, unknown> = {
    ...original,
    outputDir: options.workingDir,
    reporter: reporterConfig,
    updateSnapshots: 'none',
    workers: options.workers ?? 1,
    use: rootUse,
  };

  const selection =
    options.selectedTestPatterns && options.selectedTestPatterns.length > 0
      ? new RegExp(options.selectedTestPatterns.map((p) => `(?:${p})`).join('|'))
      : undefined;

  if (selection) {
    // With projects, each one gets the selection below, because login projects must run whole.
    if (!hasProjects) transformed['grep'] = selection;
  } else if (options.extraGrep) {
    transformed['grep'] = combineGrepWithFilter(original['grep'], new RegExp(options.extraGrep));
  }

  const scaledRootTimeout = scaleTimeout(original['timeout'], options.slowMo);
  if (scaledRootTimeout !== undefined) {
    transformed['timeout'] = scaledRootTimeout;
  }

  if (Array.isArray(original['projects'])) {
    transformed['projects'] = original['projects'].map((proj) => {
      if (!isPlainObject(proj)) return proj;
      const projName = typeof proj['name'] === 'string' ? proj['name'] : '';
      const isLogin = loginProjects.has(projName);
      const projUse = isPlainObject(proj['use']) ? proj['use'] : {};

      const nextProj: Record<string, unknown> = {
        ...proj,
        outputDir: options.workingDir,
        use: buildProjectUse(originalUse, projUse, options, isLogin),
      };

      if (typeof proj['timeout'] === 'number') {
        const scaled = scaleTimeout(proj['timeout'], options.slowMo);
        if (scaled !== undefined) {
          nextProj['timeout'] = scaled;
        }
      }

      if (selection) {
        if (!isLogin) nextProj['grep'] = selection;
      } else if (transformed['grep'] instanceof RegExp && proj['grep'] instanceof RegExp) {
        nextProj['grep'] = combineGrepWithFilter(proj['grep'], transformed['grep']);
      }

      // `--no-deps` does not leave these projects out: without a project filter they still run on their own
      if (isLogin && options.skipLoginProjects) nextProj['grep'] = MATCHES_NOTHING;

      return nextProj;
    });
  }

  return transformed;
}
