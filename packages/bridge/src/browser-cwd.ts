import { ChildProcess } from 'node:child_process';
import { basename } from 'node:path';

const CHROMIUM_EXECUTABLE = /^(?:chrome|chromium|msedge|(?:chrome-)?headless[-_]shell)(?:\.exe)?$/i;

/**
 * Starts Chromium in the working folder while the tests keep the folder of the project.
 * Older versions of Chromium for Windows write `debug.log` in their current folder (R3).
 * The prototype is changed because Playwright keeps its own reference to `spawn`.
 */
export function installBrowserWorkingFolder(folder: string): void {
  const proto = ChildProcess.prototype as unknown as {
    spawn?: (options: { file?: string; cwd?: string }) => unknown;
  };
  const original = proto.spawn;
  if (typeof original !== 'function') return;
  proto.spawn = function (this: unknown, options) {
    const isChromium = CHROMIUM_EXECUTABLE.test(basename(options?.file ?? ''));
    return original.call(this, isChromium && !options.cwd ? { ...options, cwd: folder } : options);
  };
}
