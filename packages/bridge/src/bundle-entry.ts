import { readFileSync } from 'node:fs';
import { installBrowserWorkingFolder } from './browser-cwd.js';
import { transformPlaywrightConfig, type BridgeTransformOptions } from './config.js';
import { installFinalUrlObserver } from './final-url.js';
import { installProbe } from './probe/index.js';
import { installSessionStorageHook } from './session-hook.js';

export const BRIDGE_MARKER_PREFIX = '// takeproof-temp-config';

export function loadAndTransformConfig(
  originalModule: unknown,
  _bundleUrl?: string,
): Record<string, unknown> {
  const optionsPath = process.env['TAKEPROOF_OPTIONS'];
  if (!optionsPath) {
    throw new Error('TAKEPROOF_OPTIONS environment variable is not set');
  }
  const options = JSON.parse(readFileSync(optionsPath, 'utf8')) as BridgeTransformOptions;

  if (options.browserCwd) {
    installBrowserWorkingFolder(options.browserCwd);
  }

  if (options.recordFinalUrl) {
    installFinalUrlObserver({
      playwrightCorePkgPath: options.playwrightCorePkgPath,
      configPath: options.configPath,
    });
  }

  // Wrap playwright-core ONLY when sessionStorage restoration is needed (SPEC 5.2, P3.S3).
  if (options.sessionStoragePath) {
    installSessionStorageHook({
      playwrightCorePkgPath: options.playwrightCorePkgPath,
      configPath: options.configPath,
      sessionStoragePath: options.sessionStoragePath,
    });
  }

  // Install probe ONLY when explicitly in learn, repair, or trial mode — NEVER during normal generate (SPEC 5.2, P5.S1).
  if (options.probeMode && options.probeMode !== 'off' && options.probeOutputPath) {
    installProbe({
      mode: options.probeMode,
      projectRoot: options.projectRoot,
      configPath: options.configPath,
      playwrightCorePkgPath: options.playwrightCorePkgPath,
      probeOutputPath: options.probeOutputPath,
      trialReplacement: options.trialReplacement,
    });
  }

  return transformPlaywrightConfig(originalModule, options);
}

export { transformPlaywrightConfig };
