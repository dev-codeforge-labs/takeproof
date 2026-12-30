import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BRIDGE_MARKER_PREFIX, getBridgeBundlePath } from '@takeproof/bridge';

export const TEMP_CONFIG_PREFIX = '.takeproof-';

export function buildTempConfigPath(originalConfigPath: string, runId: string): string {
  const dir = dirname(originalConfigPath);
  const ext = extname(originalConfigPath);
  return join(dir, `${TEMP_CONFIG_PREFIX}${runId}.config${ext}`);
}

export function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    return code === 'EPERM';
  }
}

export function parseTempConfigMarker(content: string): { pid: number; runId: string } | null {
  const firstLine = content.split(/\r?\n/, 1)[0] ?? '';
  if (!firstLine.startsWith(BRIDGE_MARKER_PREFIX)) {
    return null;
  }
  const pidMatch = /\bpid=(\d+)\b/.exec(firstLine);
  const runMatch = /\brun=([a-zA-Z0-9_-]+)\b/.exec(firstLine);
  if (!pidMatch || !runMatch) {
    return null;
  }
  return {
    pid: Number(pidMatch[1]),
    runId: runMatch[1] ?? '',
  };
}

export function generateTempConfigSource(params: {
  originalConfigPath: string;
  runId: string;
  pid: number;
  isEsm: boolean;
  bridgeBundlePath?: string;
}): string {
  const ext = extname(params.originalConfigPath).toLowerCase();
  const bundlePath = params.bridgeBundlePath ?? getBridgeBundlePath();
  const originalUrl = pathToFileURL(resolve(params.originalConfigPath)).href;
  const bundleUrl = pathToFileURL(resolve(bundlePath)).href;
  const marker = `${BRIDGE_MARKER_PREFIX} pid=${params.pid} run=${params.runId}`;

  const useEsmSyntax =
    ext === '.ts' || ext === '.mts' || ext === '.mjs' || (ext === '.js' && params.isEsm);

  if (useEsmSyntax) {
    return [
      marker,
      `import { createRequire } from 'node:module';`,
      `import * as originalModule from ${JSON.stringify(originalUrl)};`,
      `const require = createRequire(import.meta.url);`,
      `const bridge = require(${JSON.stringify(bundlePath)});`,
      `export default bridge.loadAndTransformConfig(originalModule, ${JSON.stringify(bundleUrl)});`,
      '',
    ].join('\n');
  }

  return [
    marker,
    `const originalModule = require(${JSON.stringify(resolve(params.originalConfigPath))});`,
    `const bridge = require(${JSON.stringify(bundlePath)});`,
    `module.exports = bridge.loadAndTransformConfig(originalModule, ${JSON.stringify(bundleUrl)});`,
    '',
  ].join('\n');
}

export function writeTempConfig(params: {
  originalConfigPath: string;
  runId: string;
  pid?: number;
  isEsm: boolean;
  bridgeBundlePath?: string;
}): string {
  const tempPath = buildTempConfigPath(params.originalConfigPath, params.runId);
  const content = generateTempConfigSource({
    originalConfigPath: params.originalConfigPath,
    runId: params.runId,
    pid: params.pid ?? process.pid,
    isEsm: params.isEsm,
    bridgeBundlePath: params.bridgeBundlePath,
  });
  writeFileSync(tempPath, content, 'utf8');
  return tempPath;
}

export function removeTempConfig(filePath: string): boolean {
  if (!existsSync(filePath)) return false;
  try {
    const content = readFileSync(filePath, 'utf8');
    if (!parseTempConfigMarker(content)) {
      return false;
    }
    unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}

export function cleanupStaleTempConfigs(
  dir: string,
  checkAlive: (pid: number) => boolean = isProcessAlive,
): string[] {
  if (!existsSync(dir)) return [];
  const removed: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.startsWith(TEMP_CONFIG_PREFIX) || !entry.name.includes('.config.')) {
      continue;
    }
    const full = join(dir, entry.name);
    try {
      const content = readFileSync(full, 'utf8');
      const marker = parseTempConfigMarker(content);
      if (!marker) continue;
      if (!checkAlive(marker.pid)) {
        unlinkSync(full);
        removed.push(full);
      }
    } catch {
      // Skip unreadable files
    }
  }
  return removed;
}
