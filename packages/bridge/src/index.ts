import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const BRIDGE_MARKER_PREFIX = '// takeproof-temp-config';
export const EVENT_LINE_PREFIX = 'TAKEPROOF_EVENT:';

export { transformPlaywrightConfig, unwrapConfigModule } from './config.js';
export type { BridgeTransformOptions } from './config.js';

function resolveBundleFile(fileName: string): string {
  const currentDir = dirname(fileURLToPath(import.meta.url));
  const packagedPath = resolve(currentDir, '../bridge', fileName);
  if (existsSync(packagedPath)) {
    return packagedPath;
  }
  return resolve(currentDir, fileName);
}

export function getBridgeBundlePath(): string {
  return resolveBundleFile('bridge.cjs');
}

export function getReporterBundlePath(): string {
  return resolveBundleFile('reporter.cjs');
}

export function getBaseUrlReporterBundlePath(): string {
  return resolveBundleFile('base-url-reporter.cjs');
}

export function getLoginHelperBundlePath(): string {
  return resolveBundleFile('login-helper.cjs');
}

export function getSessionCheckHelperBundlePath(): string {
  return resolveBundleFile('session-check-helper.cjs');
}
