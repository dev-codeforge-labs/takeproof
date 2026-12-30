import { readdirSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createSystemClock, type Clock } from '../runtime.js';

export const RUN_FOLDER_MARKER = 'bridge-options.json';
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Deletes a folder or file of Takeproof. Windows can keep it in use for a moment after a process ends. */
export function removeWorkingPath(path: string): void {
  try {
    rmSync(path, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch {
    // The next run deletes it when it is 24 hours old
  }
}

/** What proves that an entry belongs to Takeproof (R5), relative to the entry. */
function markerOf(name: string): string | undefined {
  if (name.startsWith('run-')) return RUN_FOLDER_MARKER;
  if (/^(?:repair-)?sess-[0-9a-f]+$/.test(name)) return '.session';
  if (/^(?:learn|repair|trial)-probe-[0-9a-f]+\.jsonl$/.test(name)) return '';
  return undefined;
}

/** Deletes what failed runs and killed processes left more than 24 hours ago (SPEC 5.4). */
export function cleanupStaleWorkingFolders(
  workingBaseDir: string,
  clock: Clock = createSystemClock(),
): void {
  let names: string[];
  try {
    names = readdirSync(workingBaseDir);
  } catch {
    return;
  }
  for (const name of names) {
    const marker = markerOf(name);
    if (marker === undefined) continue;
    const path = join(workingBaseDir, name);
    try {
      if (clock.now() - statSync(join(path, marker)).mtimeMs > MAX_AGE_MS) removeWorkingPath(path);
    } catch {
      // Without its marker, the folder is not ours
    }
  }
}
