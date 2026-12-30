import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { createRequire } from 'node:module';
import { availableParallelism, cpus } from 'node:os';
import { join, posix, resolve, win32 } from 'node:path';
import { DEFAULT_SETTINGS, TakeproofError, type EvidenceWarningCode } from '@takeproof/contracts';
import { createSystemIdGenerator, type IdGenerator } from '../runtime.js';

export const DEFAULT_CRF = DEFAULT_SETTINGS.crf;
export const RETRY_CRFS: readonly number[] = [34, 38];
export const TARGET_VIDEO_FPS = 12;

export type FfmpegSource = 'cli' | 'settings' | 'ffmpeg-static' | 'path';

export interface ResolvedFfmpeg {
  path: string;
  source: FfmpegSource;
}

export interface ProcessRunResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  spawnError?: Error;
}

export type ProcessRunner = (command: string, args: readonly string[]) => Promise<ProcessRunResult>;

export interface VideoFileSystem {
  isFile(filePath: string): boolean;
  fileSize(filePath: string): number;
  mkdir(dirPath: string): void;
  copyFile(srcPath: string, destPath: string): void;
  rename(srcPath: string, destPath: string): void;
  unlinkIfExists(filePath: string): void;
}

export interface FfmpegResolverDeps {
  runProcess?: ProcessRunner;
  fs?: Pick<VideoFileSystem, 'isFile'>;
  platform?: NodeJS.Platform;
}

export interface FindFfmpegOptions {
  cliFfmpegPath?: string;
  settingsFfmpegPath?: string;
  resolveFfmpegStatic?: () => string | undefined;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  runProcess?: ProcessRunner;
  fs?: Pick<VideoFileSystem, 'isFile'>;
  resolver?: FfmpegResolver;
}

export interface FfmpegResolver {
  findFfmpeg(options?: FindFfmpegOptions): Promise<ResolvedFfmpeg | null>;
  supportsH264(binaryPath: string): Promise<boolean>;
  clearCache(): void;
}

export interface CompressVideoOptions {
  inputPath: string;
  targetDir: string;
  baseName?: string;
  crf?: number;
  maxSizeMb?: number;
  cliFfmpegPath?: string;
  settingsFfmpegPath?: string;
  ffmpegPath?: string | null;
  resolver?: FfmpegResolver;
  resolveFfmpegStatic?: () => string | undefined;
  env?: Record<string, string | undefined>;
  platform?: NodeJS.Platform;
  runProcess?: ProcessRunner;
  fs?: VideoFileSystem;
  idGenerator?: IdGenerator;
}

export interface CompressVideoResult {
  outputPath: string;
  fileName: string;
  contentType: 'video/mp4' | 'video/webm';
  sizeBytes: number;
  warnings: EvidenceWarningCode[];
  crfUsed?: number;
  ffmpegPath?: string;
}

export interface BatchVideoItem {
  inputPath: string;
  targetDir: string;
  baseName?: string;
  crf?: number;
  maxSizeMb?: number;
}

export interface CompressVideosBatchOptions extends Omit<
  CompressVideoOptions,
  'inputPath' | 'targetDir' | 'baseName'
> {
  cpuCount?: number;
  concurrency?: number;
  signal?: AbortSignal;
}

/**
 * Returns true when a path appears to belong to Playwright's bundled ffmpeg.
 * Playwright's ffmpeg lacks an H.264 encoder and must never be used (FR-6, D9).
 */
export function isPlaywrightFfmpegPath(candidatePath: string): boolean {
  const normalized = candidatePath.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('ms-playwright')) {
    return true;
  }
  // Avoid false positives when ffmpeg-static lives inside a workspace whose path contains "playwright".
  if (normalized.includes('ffmpeg-static')) {
    return false;
  }
  return normalized.includes('playwright') && normalized.includes('ffmpeg');
}

/**
 * Resolves the optional `ffmpeg-static` binary without failing when it is not installed (D15).
 */
export function resolveDefaultFfmpegStaticPath(): string | undefined {
  try {
    const req = createRequire(import.meta.url);
    const loaded: unknown = req('ffmpeg-static');
    if (typeof loaded === 'string' && loaded.length > 0) {
      return loaded;
    }
    if (
      loaded !== null &&
      typeof loaded === 'object' &&
      'default' in loaded &&
      typeof (loaded as { default: unknown }).default === 'string'
    ) {
      const value = (loaded as { default: string }).default;
      return value.length > 0 ? value : undefined;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function createDefaultProcessRunner(signal?: AbortSignal): ProcessRunner {
  return (command: string, args: readonly string[]) =>
    new Promise<ProcessRunResult>((resolveRun) => {
      const outChunks: Buffer[] = [];
      const errChunks: Buffer[] = [];
      let settled = false;

      const finish = (result: ProcessRunResult) => {
        if (settled) return;
        settled = true;
        resolveRun(result);
      };

      let child: ReturnType<typeof spawn>;
      try {
        child = spawn(command, [...args], {
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          signal,
        });
      } catch (err) {
        finish({
          exitCode: 1,
          stdout: '',
          stderr: err instanceof Error ? err.message : String(err),
          spawnError: err instanceof Error ? err : new Error(String(err)),
        });
        return;
      }

      child.stdout?.on('data', (chunk: Buffer) => {
        outChunks.push(chunk);
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        errChunks.push(chunk);
      });
      child.on('error', (err) => {
        finish({
          exitCode: 1,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8') || err.message,
          spawnError: err,
        });
      });
      child.on('close', (code) => {
        finish({
          exitCode: code ?? 1,
          stdout: Buffer.concat(outChunks).toString('utf8'),
          stderr: Buffer.concat(errChunks).toString('utf8'),
        });
      });
    });
}

export function createNodeVideoFileSystem(): VideoFileSystem {
  return {
    isFile(filePath: string): boolean {
      try {
        return statSync(filePath).isFile();
      } catch {
        return false;
      }
    },
    fileSize(filePath: string): number {
      return statSync(filePath).size;
    },
    mkdir(dirPath: string): void {
      mkdirSync(dirPath, { recursive: true });
    },
    copyFile(srcPath: string, destPath: string): void {
      copyFileSync(srcPath, destPath);
    },
    rename(srcPath: string, destPath: string): void {
      renameSync(srcPath, destPath);
    },
    unlinkIfExists(filePath: string): void {
      try {
        if (existsSync(filePath)) {
          unlinkSync(filePath);
        }
      } catch {
        // Best-effort cleanup of temporary artifacts
      }
    },
  };
}

function readPathEnv(env: Record<string, string | undefined>, platform: NodeJS.Platform): string {
  if (typeof env['PATH'] === 'string') {
    return env['PATH'];
  }
  if (platform === 'win32') {
    for (const [key, value] of Object.entries(env)) {
      if (key.toLowerCase() === 'path' && typeof value === 'string') {
        return value;
      }
    }
  }
  return '';
}

function collectFfmpegCandidates(
  options: FindFfmpegOptions,
  platform: NodeJS.Platform,
): ResolvedFfmpeg[] {
  const candidates: ResolvedFfmpeg[] = [];

  const cliPath = options.cliFfmpegPath?.trim();
  if (cliPath) {
    candidates.push({ path: cliPath, source: 'cli' });
  }

  const settingsPath = options.settingsFfmpegPath?.trim();
  if (settingsPath) {
    candidates.push({ path: settingsPath, source: 'settings' });
  }

  const resolveStatic = options.resolveFfmpegStatic ?? resolveDefaultFfmpegStaticPath;
  const staticPath = resolveStatic()?.trim();
  if (staticPath) {
    candidates.push({ path: staticPath, source: 'ffmpeg-static' });
  }

  const env = options.env ?? process.env;
  const pathValue = readPathEnv(env, platform);
  if (pathValue) {
    const delimiter = platform === 'win32' ? ';' : ':';
    const binaryName = platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
    const pathLib = platform === 'win32' ? win32 : posix;
    for (const rawEntry of pathValue.split(delimiter)) {
      const dir = rawEntry.trim().replace(/^"(.*)"$/, '$1');
      if (!dir) continue;
      candidates.push({
        path: pathLib.join(dir, binaryName),
        source: 'path',
      });
    }
  }

  return candidates;
}

function hasLibx264Encoder(encodersOutput: string): boolean {
  return /(?:^|\s)libx264(?:\s|$)/m.test(encodersOutput);
}

/**
 * Creates an ffmpeg resolver that caches H.264 encoder checks per binary path within a run.
 */
export function createFfmpegResolver(deps: FfmpegResolverDeps = {}): FfmpegResolver {
  const defaultRunProcess = deps.runProcess ?? createDefaultProcessRunner();
  const defaultFs = deps.fs ?? createNodeVideoFileSystem();
  const defaultPlatform = deps.platform ?? process.platform;
  const encoderCache = new Map<string, boolean>();

  const cacheKey = (binaryPath: string, platform: NodeJS.Platform): string =>
    platform === 'win32' ? binaryPath.toLowerCase() : binaryPath;

  const checkH264 = async (
    binaryPath: string,
    runProcess: ProcessRunner,
    platform: NodeJS.Platform,
  ): Promise<boolean> => {
    if (isPlaywrightFfmpegPath(binaryPath)) {
      return false;
    }
    const key = cacheKey(binaryPath, platform);
    const cached = encoderCache.get(key);
    if (cached !== undefined) {
      return cached;
    }

    const result = await runProcess(binaryPath, ['-hide_banner', '-encoders']);
    const supported = result.exitCode === 0 && hasLibx264Encoder(result.stdout);
    encoderCache.set(key, supported);
    return supported;
  };

  return {
    async supportsH264(binaryPath: string): Promise<boolean> {
      return checkH264(binaryPath, defaultRunProcess, defaultPlatform);
    },

    async findFfmpeg(options: FindFfmpegOptions = {}): Promise<ResolvedFfmpeg | null> {
      const platform = options.platform ?? defaultPlatform;
      const runProcess = options.runProcess ?? defaultRunProcess;
      const fs = options.fs ?? defaultFs;
      const candidates = collectFfmpegCandidates(options, platform);

      for (const candidate of candidates) {
        if (isPlaywrightFfmpegPath(candidate.path)) {
          continue;
        }
        if (!fs.isFile(candidate.path)) {
          continue;
        }
        if (await checkH264(candidate.path, runProcess, platform)) {
          return candidate;
        }
      }

      return null;
    },

    clearCache(): void {
      encoderCache.clear();
    },
  };
}

/**
 * Searches for an H.264-capable ffmpeg binary in FR-6 order:
 * 1. `--ffmpeg` (`cliFfmpegPath`)
 * 2. settings (`settingsFfmpegPath`)
 * 3. optional dependency `ffmpeg-static`
 * 4. `PATH` (skipping Playwright's bundled ffmpeg)
 */
export async function findFfmpeg(options: FindFfmpegOptions = {}): Promise<ResolvedFfmpeg | null> {
  if (options.resolver) {
    return options.resolver.findFfmpeg(options);
  }
  const resolver = createFfmpegResolver({
    runProcess: options.runProcess,
    fs: options.fs,
    platform: options.platform,
  });
  return resolver.findFfmpeg(options);
}

/**
 * Computes the maximum number of concurrent video compressions per NFR-7:
 * at most half of logical processors, clamped between 1 and 4.
 */
export function computeCompressionConcurrency(cpuCount?: number): number {
  const detected =
    cpuCount ??
    (typeof availableParallelism === 'function' ? availableParallelism() : cpus().length);
  if (!Number.isFinite(detected) || detected < 1) {
    return 1;
  }
  return Math.max(1, Math.min(4, Math.floor(detected / 2)));
}

/**
 * Builds the ffmpeg argument list for H.264 / yuv420p / 12 fps / even dimensions / faststart (FR-6, D10).
 */
export function buildFfmpegArgs(inputPath: string, outputPath: string, crf: number): string[] {
  return [
    '-y',
    '-i',
    inputPath,
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(TARGET_VIDEO_FPS),
    '-crf',
    String(crf),
    '-vf',
    'scale=trunc(iw/2)*2:trunc(ih/2)*2',
    '-movflags',
    '+faststart',
    '-an',
    outputPath,
  ];
}

function buildCrfSchedule(initialCrf: number, maxSizeBytes: number | undefined): number[] {
  if (maxSizeBytes === undefined) {
    return [initialCrf];
  }
  return [initialCrf, ...RETRY_CRFS.filter((retryCrf) => retryCrf > initialCrf)];
}

function deliverWebmFallback(
  inputPath: string,
  targetDir: string,
  baseName: string,
  token: string,
  fs: VideoFileSystem,
): CompressVideoResult {
  fs.mkdir(targetDir);
  const fileName = `${baseName}.webm`;
  const finalPath = join(targetDir, fileName);

  if (resolve(inputPath) !== resolve(finalPath)) {
    const tempPath = join(targetDir, `.takeproof-tmp-${baseName}-${token}.webm`);
    try {
      fs.copyFile(inputPath, tempPath);
      fs.rename(tempPath, finalPath);
    } catch (err) {
      fs.unlinkIfExists(tempPath);
      throw err;
    }
  }

  const sizeBytes = fs.fileSize(finalPath);
  return {
    outputPath: finalPath,
    fileName,
    contentType: 'video/webm',
    sizeBytes,
    warnings: ['webm-fallback'],
  };
}

/**
 * Compresses a WebM recording to MP4 using H.264 and atomic temp-file replacement.
 * Retries with CRF 34 and 38 when `--max-size` is exceeded, keeping the smallest output.
 * Falls back to copying the WebM with `'webm-fallback'` if no H.264 ffmpeg is available or conversion fails.
 */
export async function compressVideo(options: CompressVideoOptions): Promise<CompressVideoResult> {
  const fs = options.fs ?? createNodeVideoFileSystem();
  const runProcess = options.runProcess ?? createDefaultProcessRunner();
  const idGen = options.idGenerator ?? createSystemIdGenerator();
  const baseName = options.baseName ?? 'video';
  const initialCrf = options.crf ?? DEFAULT_CRF;
  const maxSizeBytes =
    options.maxSizeMb !== undefined && Number.isFinite(options.maxSizeMb) && options.maxSizeMb > 0
      ? options.maxSizeMb * 1024 * 1024
      : undefined;
  const token = idGen.hex(6);

  let ffmpegPath: string | null;
  if (options.ffmpegPath !== undefined) {
    ffmpegPath =
      options.ffmpegPath && !isPlaywrightFfmpegPath(options.ffmpegPath) ? options.ffmpegPath : null;
  } else {
    const found = await findFfmpeg({
      cliFfmpegPath: options.cliFfmpegPath,
      settingsFfmpegPath: options.settingsFfmpegPath,
      resolveFfmpegStatic: options.resolveFfmpegStatic,
      env: options.env,
      platform: options.platform,
      runProcess,
      fs,
      resolver: options.resolver,
    });
    ffmpegPath = found ? found.path : null;
  }

  if (!ffmpegPath) {
    return deliverWebmFallback(options.inputPath, options.targetDir, baseName, token, fs);
  }

  fs.mkdir(options.targetDir);

  const crfSchedule = buildCrfSchedule(initialCrf, maxSizeBytes);
  let best: { tempPath: string; sizeBytes: number; crf: number } | null = null;

  try {
    for (const crf of crfSchedule) {
      // Keep the .mp4 extension so ffmpeg chooses the MP4 muxer automatically.
      const tempPath = join(options.targetDir, `.takeproof-tmp-${baseName}-${token}-crf${crf}.mp4`);
      const args = buildFfmpegArgs(options.inputPath, tempPath, crf);
      const result = await runProcess(ffmpegPath, args);

      const producedValidFile =
        result.exitCode === 0 && fs.isFile(tempPath) && fs.fileSize(tempPath) > 0;

      if (!producedValidFile) {
        fs.unlinkIfExists(tempPath);
        if (!best) {
          return deliverWebmFallback(options.inputPath, options.targetDir, baseName, token, fs);
        }
        break;
      }

      const sizeBytes = fs.fileSize(tempPath);
      if (!best) {
        best = { tempPath, sizeBytes, crf };
      } else if (sizeBytes < best.sizeBytes) {
        fs.unlinkIfExists(best.tempPath);
        best = { tempPath, sizeBytes, crf };
      } else {
        fs.unlinkIfExists(tempPath);
      }

      if (maxSizeBytes === undefined || best.sizeBytes <= maxSizeBytes) {
        break;
      }
    }

    if (!best) {
      return deliverWebmFallback(options.inputPath, options.targetDir, baseName, token, fs);
    }

    const fileName = `${baseName}.mp4`;
    const finalPath = join(options.targetDir, fileName);
    const winningTemp = best.tempPath;
    const winningCrf = best.crf;
    best = null;

    try {
      fs.rename(winningTemp, finalPath);
    } catch (err) {
      fs.unlinkIfExists(winningTemp);
      throw err;
    }

    const finalSize = fs.fileSize(finalPath);
    const warnings: EvidenceWarningCode[] = [];
    if (maxSizeBytes !== undefined && finalSize > maxSizeBytes) {
      warnings.push('max-size-exceeded');
    }

    return {
      outputPath: finalPath,
      fileName,
      contentType: 'video/mp4',
      sizeBytes: finalSize,
      warnings,
      crfUsed: winningCrf,
      ffmpegPath,
    };
  } finally {
    if (best) {
      fs.unlinkIfExists(best.tempPath);
    }
  }
}

/**
 * Compresses a batch of videos while respecting the NFR-7 concurrency limit
 * and reusing a single ffmpeg encoder check across the run.
 */
export async function compressVideosBatch(
  items: readonly BatchVideoItem[],
  options: CompressVideosBatchOptions = {},
): Promise<CompressVideoResult[]> {
  if (items.length === 0) {
    return [];
  }

  const { signal } = options;
  const fs = options.fs ?? createNodeVideoFileSystem();
  const runProcess = options.runProcess ?? createDefaultProcessRunner(signal);
  const resolver =
    options.resolver ??
    createFfmpegResolver({
      runProcess,
      fs,
      platform: options.platform,
    });

  let resolvedFfmpegPath: string | null;
  if (options.ffmpegPath !== undefined) {
    resolvedFfmpegPath =
      options.ffmpegPath && !isPlaywrightFfmpegPath(options.ffmpegPath) ? options.ffmpegPath : null;
  } else {
    const found = await resolver.findFfmpeg({
      cliFfmpegPath: options.cliFfmpegPath,
      settingsFfmpegPath: options.settingsFfmpegPath,
      resolveFfmpegStatic: options.resolveFfmpegStatic,
      env: options.env,
      platform: options.platform,
      runProcess,
      fs,
    });
    resolvedFfmpegPath = found ? found.path : null;
  }

  const nfrLimit = computeCompressionConcurrency(options.cpuCount);
  const limit =
    options.concurrency !== undefined && Number.isFinite(options.concurrency)
      ? Math.max(1, Math.min(nfrLimit, Math.floor(options.concurrency)))
      : nfrLimit;

  const results = new Array<CompressVideoResult>(items.length);
  let nextIndex = 0;

  const worker = async (): Promise<void> => {
    while (nextIndex < items.length && !signal?.aborted) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      const item = items[currentIndex]!;
      results[currentIndex] = await compressVideo({
        ...options,
        inputPath: item.inputPath,
        targetDir: item.targetDir,
        baseName: item.baseName,
        crf: item.crf ?? options.crf,
        maxSizeMb: item.maxSizeMb ?? options.maxSizeMb,
        ffmpegPath: resolvedFfmpegPath,
        resolver,
        runProcess,
        fs,
      });
    }
  };

  const workerCount = Math.min(limit, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  if (signal?.aborted) {
    throw new TakeproofError('CANCELLED');
  }
  return results;
}
