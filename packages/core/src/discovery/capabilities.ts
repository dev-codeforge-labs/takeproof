import { TakeproofError } from '@takeproof/contracts';

export interface PlaywrightVersion {
  major: number;
  minor: number;
  patch: number;
  raw: string;
}

export interface PlaywrightCapabilities {
  version: PlaywrightVersion;
  supported: boolean;
  /**
   * `video.fps` option in BrowserContextOptions / PlaywrightTestOptions.
   * Introduced in Playwright 1.59 (verified against installed @playwright/test 1.66.1 types/test.d.ts).
   */
  supportsVideoFps: boolean;
  /**
   * `locator.normalize()` method for generating canonical locators during selector repair.
   * Introduced in Playwright 1.60 (verified against installed playwright-core 1.66.1 types/types.d.ts).
   */
  supportsLocatorNormalize: boolean;
  /**
   * `storageState({ indexedDB: true })` support.
   * Introduced in Playwright 1.51.
   */
  supportsIndexedDbStorageState: boolean;
}

export const MIN_SUPPORTED_PLAYWRIGHT: Readonly<{ major: number; minor: number }> = {
  major: 1,
  minor: 50,
};

export const CAPABILITY_THRESHOLDS = {
  minSupported: { major: 1, minor: 50, source: 'SPEC NFR-4' },
  indexedDbStorageState: { major: 1, minor: 51, source: 'Playwright 1.51 release notes' },
  videoFps: { major: 1, minor: 59, source: 'Playwright 1.59 release notes / test.d.ts' },
  locatorNormalize: {
    major: 1,
    minor: 60,
    source: 'Playwright 1.60 release notes / types.d.ts',
  },
} as const;

export function parsePlaywrightVersion(raw: string, path = '@playwright/test'): PlaywrightVersion {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(raw.trim());
  if (!match) {
    throw new TakeproofError('PLAYWRIGHT_UNSUPPORTED_VERSION', {
      found: raw,
      path,
      expected: `${MIN_SUPPORTED_PLAYWRIGHT.major}.${MIN_SUPPORTED_PLAYWRIGHT.minor}.0`,
    });
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    raw: raw.trim(),
  };
}

export function isAtLeast(
  v: PlaywrightVersion,
  minMajor: number,
  minMinor: number,
  minPatch = 0,
): boolean {
  if (v.major !== minMajor) return v.major > minMajor;
  if (v.minor !== minMinor) return v.minor > minMinor;
  return v.patch >= minPatch;
}

export function getPlaywrightCapabilities(
  rawVersion: string,
  path?: string,
): PlaywrightCapabilities {
  const version = parsePlaywrightVersion(rawVersion, path);
  const supported = isAtLeast(
    version,
    CAPABILITY_THRESHOLDS.minSupported.major,
    CAPABILITY_THRESHOLDS.minSupported.minor,
  );
  return {
    version,
    supported,
    supportsIndexedDbStorageState: isAtLeast(
      version,
      CAPABILITY_THRESHOLDS.indexedDbStorageState.major,
      CAPABILITY_THRESHOLDS.indexedDbStorageState.minor,
    ),
    supportsVideoFps: isAtLeast(
      version,
      CAPABILITY_THRESHOLDS.videoFps.major,
      CAPABILITY_THRESHOLDS.videoFps.minor,
    ),
    supportsLocatorNormalize: isAtLeast(
      version,
      CAPABILITY_THRESHOLDS.locatorNormalize.major,
      CAPABILITY_THRESHOLDS.locatorNormalize.minor,
    ),
  };
}

/** `path` is the project shown in the error. */
export function assertSupportedPlaywright(
  rawVersion: string,
  path = '@playwright/test',
): PlaywrightCapabilities {
  const caps = getPlaywrightCapabilities(rawVersion, path);
  if (!caps.supported) {
    throw new TakeproofError('PLAYWRIGHT_UNSUPPORTED_VERSION', {
      found: rawVersion,
      path,
      expected: `${MIN_SUPPORTED_PLAYWRIGHT.major}.${MIN_SUPPORTED_PLAYWRIGHT.minor}.0`,
    });
  }
  return caps;
}
