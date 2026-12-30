import { describe, expect, it } from 'vitest';
import type { IdGenerator } from '../runtime.js';
import {
  buildFfmpegArgs,
  compressVideo,
  compressVideosBatch,
  computeCompressionConcurrency,
  createDefaultProcessRunner,
  createFfmpegResolver,
  findFfmpeg,
  isPlaywrightFfmpegPath,
  type ProcessRunner,
  type VideoFileSystem,
} from './index.js';

const H264_ENCODERS_OUTPUT = [
  'Encoders:',
  ' V....D libx264              libx264 H.264 / AVC / MPEG-4 AVC / MPEG-4 part 10 (codec h264)',
  ' V....D libvpx               libvpx VP8 (codec vp8)',
].join('\n');

const NO_H264_ENCODERS_OUTPUT = [
  'Encoders:',
  ' V....D libvpx               libvpx VP8 (codec vp8)',
  ' V....D mpeg4                MPEG-4 part 2',
].join('\n');

function createFakeIdGenerator(): IdGenerator {
  let counter = 0;
  return {
    uuid: () => `00000000-0000-0000-0000-${String(++counter).padStart(12, '0')}`,
    hex: (bytes: number) => String(++counter).padStart(bytes * 2, '0'),
  };
}

function createMemoryFs(initialFiles: Record<string, number>): {
  fs: VideoFileSystem;
  files: Map<string, number>;
  renames: Array<{ from: string; to: string }>;
  unlinks: string[];
} {
  const files = new Map<string, number>(Object.entries(initialFiles));
  const renames: Array<{ from: string; to: string }> = [];
  const unlinks: string[] = [];

  const fs: VideoFileSystem = {
    isFile(filePath: string): boolean {
      return files.has(filePath);
    },
    fileSize(filePath: string): number {
      const size = files.get(filePath);
      if (size === undefined) {
        throw new Error(`ENOENT: ${filePath}`);
      }
      return size;
    },
    mkdir(): void {
      // No-op in memory
    },
    copyFile(srcPath: string, destPath: string): void {
      const size = files.get(srcPath);
      if (size === undefined) {
        throw new Error(`ENOENT: ${srcPath}`);
      }
      files.set(destPath, size);
    },
    rename(srcPath: string, destPath: string): void {
      const size = files.get(srcPath);
      if (size === undefined) {
        throw new Error(`ENOENT: ${srcPath}`);
      }
      files.delete(srcPath);
      files.set(destPath, size);
      renames.push({ from: srcPath, to: destPath });
    },
    unlinkIfExists(filePath: string): void {
      if (files.delete(filePath)) {
        unlinks.push(filePath);
      }
    },
  };

  return { fs, files, renames, unlinks };
}

describe('video compression plan (P2.S1)', () => {
  it('searches in the order of FR-6 and ignores the ffmpeg of Playwright', async () => {
    // Positive & negative cases for Playwright ffmpeg detection
    expect(
      isPlaywrightFfmpegPath(
        'C:\\Users\\alice\\AppData\\Local\\ms-playwright\\ffmpeg-1011\\ffmpeg-win64.exe',
      ),
    ).toBe(true);
    expect(
      isPlaywrightFfmpegPath('/home/alice/.cache/ms-playwright/ffmpeg-1011/ffmpeg-linux'),
    ).toBe(true);
    expect(isPlaywrightFfmpegPath('/opt/playwright-browsers/ffmpeg-1010/ffmpeg')).toBe(true);
    expect(isPlaywrightFfmpegPath('C:\\Ripeo\\ffmpeg-7.1\\bin\\ffmpeg.exe')).toBe(false);
    expect(isPlaywrightFfmpegPath('/usr/bin/ffmpeg')).toBe(false);
    expect(
      isPlaywrightFfmpegPath('C:\\work\\playwright-demo\\node_modules\\ffmpeg-static\\ffmpeg.exe'),
    ).toBe(false);

    const cliBin = '/custom/cli/ffmpeg';
    const settingsBin = '/custom/settings/ffmpeg';
    const staticBin = '/app/node_modules/ffmpeg-static/ffmpeg';
    const pwBinDir = '/home/user/.cache/ms-playwright/ffmpeg-1011';
    const pwBin = `${pwBinDir}/ffmpeg`;
    const systemDir = '/usr/local/bin';
    const systemBin = `${systemDir}/ffmpeg`;

    const existing = new Set([cliBin, settingsBin, staticBin, pwBin, systemBin]);
    const h264Supported = new Set([cliBin, settingsBin, staticBin, systemBin]);
    const probed: string[] = [];

    const runProcess: ProcessRunner = async (command, args) => {
      expect(args).toEqual(['-hide_banner', '-encoders']);
      probed.push(command);
      return {
        exitCode: 0,
        stdout: h264Supported.has(command) ? H264_ENCODERS_OUTPUT : NO_H264_ENCODERS_OUTPUT,
        stderr: '',
      };
    };

    const fs = { isFile: (p: string) => existing.has(p) };
    const env = { PATH: `${pwBinDir}:${systemDir}` };

    // 1. CLI wins over everything
    const first = await findFfmpeg({
      cliFfmpegPath: cliBin,
      settingsFfmpegPath: settingsBin,
      resolveFfmpegStatic: () => staticBin,
      env,
      platform: 'linux',
      runProcess,
      fs,
    });
    expect(first).toEqual({ path: cliBin, source: 'cli' });

    // 2. When CLI lacks libx264, settings wins
    h264Supported.delete(cliBin);
    probed.length = 0;
    const second = await findFfmpeg({
      cliFfmpegPath: cliBin,
      settingsFfmpegPath: settingsBin,
      resolveFfmpegStatic: () => staticBin,
      env,
      platform: 'linux',
      runProcess,
      fs,
    });
    expect(second).toEqual({ path: settingsBin, source: 'settings' });
    expect(probed).toEqual([cliBin, settingsBin]);

    // 3. When CLI & settings are unavailable, ffmpeg-static wins
    h264Supported.delete(settingsBin);
    probed.length = 0;
    const third = await findFfmpeg({
      cliFfmpegPath: cliBin,
      settingsFfmpegPath: settingsBin,
      resolveFfmpegStatic: () => staticBin,
      env,
      platform: 'linux',
      runProcess,
      fs,
    });
    expect(third).toEqual({ path: staticBin, source: 'ffmpeg-static' });
    expect(probed).toEqual([cliBin, settingsBin, staticBin]);

    // 4. When ffmpeg-static is absent, PATH is scanned and Playwright's ffmpeg is skipped without spawning
    probed.length = 0;
    const fourth = await findFfmpeg({
      cliFfmpegPath: pwBin,
      settingsFfmpegPath: '/missing/ffmpeg',
      resolveFfmpegStatic: () => undefined,
      env,
      platform: 'linux',
      runProcess,
      fs,
    });
    expect(fourth).toEqual({ path: systemBin, source: 'path' });
    expect(probed).toEqual([systemBin]);
    expect(probed).not.toContain(pwBin);

    // 5. Resolver caches encoder checks per binary path within a run
    probed.length = 0;
    const resolver = createFfmpegResolver({ runProcess, fs, platform: 'linux' });
    const cached1 = await resolver.findFfmpeg({
      resolveFfmpegStatic: () => undefined,
      env,
      platform: 'linux',
    });
    const cached2 = await resolver.findFfmpeg({
      resolveFfmpegStatic: () => undefined,
      env,
      platform: 'linux',
    });
    expect(cached1).toEqual({ path: systemBin, source: 'path' });
    expect(cached2).toEqual({ path: systemBin, source: 'path' });
    expect(probed).toEqual([systemBin]);

    // 6. Windows PATH scan looks for ffmpeg.exe and ignores ms-playwright
    const winPwDir = 'C:\\Users\\dev\\AppData\\Local\\ms-playwright\\ffmpeg-1011';
    const winSysDir = 'C:\\Ripeo\\ffmpeg-7.1\\bin';
    const winSysBin = `${winSysDir}\\ffmpeg.exe`;
    const winProbed: string[] = [];
    const winFound = await findFfmpeg({
      resolveFfmpegStatic: () => undefined,
      env: { Path: `"${winPwDir}";"${winSysDir}"` },
      platform: 'win32',
      fs: { isFile: (p) => p === `${winPwDir}\\ffmpeg.exe` || p === winSysBin },
      runProcess: async (command) => {
        winProbed.push(command);
        return { exitCode: 0, stdout: H264_ENCODERS_OUTPUT, stderr: '' };
      },
    });
    expect(winFound).toEqual({ path: winSysBin, source: 'path' });
    expect(winProbed).toEqual([winSysBin]);
  });

  it('raises CRF to 34 and 38 and keeps the smallest result', async () => {
    // Verify exact FR-6 / D10 ffmpeg argument list
    expect(buildFfmpegArgs('/in/raw.webm', '/out/tmp.mp4', 30)).toEqual([
      '-y',
      '-i',
      '/in/raw.webm',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-r',
      '12',
      '-crf',
      '30',
      '-vf',
      'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-movflags',
      '+faststart',
      '-an',
      '/out/tmp.mp4',
    ]);

    const MB = 1024 * 1024;

    // Case 1: CRF 30 > 2 MB, CRF 34 = 2.4 MB (smallest!), CRF 38 = 2.6 MB -> keeps CRF 34 & warns
    {
      const { fs, files, renames } = createMemoryFs({ '/work/raw.webm': 5 * MB });
      const triedCrfs: number[] = [];
      const sizeByCrf: Record<number, number> = {
        30: Math.round(3.5 * MB),
        34: Math.round(2.4 * MB),
        38: Math.round(2.6 * MB),
      };

      const runProcess: ProcessRunner = async (_cmd, args) => {
        const crfIndex = args.indexOf('-crf');
        const crf = Number(args[crfIndex + 1]);
        const outputPath = args[args.length - 1]!;
        triedCrfs.push(crf);
        files.set(outputPath, sizeByCrf[crf]!);
        return { exitCode: 0, stdout: '', stderr: '' };
      };

      const result = await compressVideo({
        inputPath: '/work/raw.webm',
        targetDir: '/out/test-a',
        baseName: 'video',
        crf: 30,
        maxSizeMb: 2,
        ffmpegPath: '/usr/bin/ffmpeg',
        runProcess,
        fs,
        idGenerator: createFakeIdGenerator(),
      });

      expect(triedCrfs).toEqual([30, 34, 38]);
      expect(result.contentType).toBe('video/mp4');
      expect(result.sizeBytes).toBe(Math.round(2.4 * MB));
      expect(result.crfUsed).toBe(34);
      expect(result.warnings).toEqual(['max-size-exceeded']);
      expect(renames).toHaveLength(1);
      expect(renames[0]!.from).toContain('crf34.mp4');
      expect(renames[0]!.to).toBe(result.outputPath);
      // Only the source webm and final mp4 remain; all temp files cleaned up
      expect(Array.from(files.keys()).filter((k) => k.includes('.takeproof-tmp-'))).toEqual([]);
    }

    // Case 2: CRF 30 > 2 MB, CRF 34 = 1.5 MB <= 2 MB -> stops early without trying CRF 38, no warning
    {
      const { fs, files } = createMemoryFs({ '/work/raw.webm': 5 * MB });
      const triedCrfs: number[] = [];
      const runProcess: ProcessRunner = async (_cmd, args) => {
        const crf = Number(args[args.indexOf('-crf') + 1]);
        const outputPath = args[args.length - 1]!;
        triedCrfs.push(crf);
        files.set(outputPath, crf === 30 ? Math.round(3.1 * MB) : Math.round(1.5 * MB));
        return { exitCode: 0, stdout: '', stderr: '' };
      };

      const result = await compressVideo({
        inputPath: '/work/raw.webm',
        targetDir: '/out/test-b',
        maxSizeMb: 2,
        ffmpegPath: '/usr/bin/ffmpeg',
        runProcess,
        fs,
        idGenerator: createFakeIdGenerator(),
      });

      expect(triedCrfs).toEqual([30, 34]);
      expect(result.sizeBytes).toBe(Math.round(1.5 * MB));
      expect(result.crfUsed).toBe(34);
      expect(result.warnings).toEqual([]);
    }

    // Case 3: Initial CRF 34 skips 34 and only retries 38
    {
      const { fs, files } = createMemoryFs({ '/work/raw.webm': 5 * MB });
      const triedCrfs: number[] = [];
      const runProcess: ProcessRunner = async (_cmd, args) => {
        const crf = Number(args[args.indexOf('-crf') + 1]);
        const outputPath = args[args.length - 1]!;
        triedCrfs.push(crf);
        files.set(outputPath, crf === 34 ? Math.round(2.5 * MB) : Math.round(1.8 * MB));
        return { exitCode: 0, stdout: '', stderr: '' };
      };

      const result = await compressVideo({
        inputPath: '/work/raw.webm',
        targetDir: '/out/test-c',
        crf: 34,
        maxSizeMb: 2,
        ffmpegPath: '/usr/bin/ffmpeg',
        runProcess,
        fs,
        idGenerator: createFakeIdGenerator(),
      });

      expect(triedCrfs).toEqual([34, 38]);
      expect(result.sizeBytes).toBe(Math.round(1.8 * MB));
      expect(result.crfUsed).toBe(38);
      expect(result.warnings).toEqual([]);
    }
  });

  it('never exceeds the concurrency of NFR-7', async () => {
    expect(computeCompressionConcurrency(0)).toBe(1);
    expect(computeCompressionConcurrency(1)).toBe(1);
    expect(computeCompressionConcurrency(2)).toBe(1);
    expect(computeCompressionConcurrency(3)).toBe(1);
    expect(computeCompressionConcurrency(4)).toBe(2);
    expect(computeCompressionConcurrency(6)).toBe(3);
    expect(computeCompressionConcurrency(8)).toBe(4);
    expect(computeCompressionConcurrency(16)).toBe(4);
    expect(computeCompressionConcurrency(64)).toBe(4);

    const runWithCpuCount = async (cpuCount: number) => {
      const initialFiles: Record<string, number> = { '/usr/bin/ffmpeg': 100 };
      const items = Array.from({ length: 10 }, (_, idx) => {
        const inputPath = `/work/video-${idx}.webm`;
        initialFiles[inputPath] = 1000 + idx;
        return {
          inputPath,
          targetDir: `/out/test-${idx}`,
          baseName: `video-${idx}`,
        };
      });

      const { fs, files } = createMemoryFs(initialFiles);
      let active = 0;
      let maxActive = 0;
      let encoderChecks = 0;

      const runProcess: ProcessRunner = async (_cmd, args) => {
        if (args.includes('-encoders')) {
          encoderChecks += 1;
          return { exitCode: 0, stdout: H264_ENCODERS_OUTPUT, stderr: '' };
        }

        active += 1;
        if (active > maxActive) {
          maxActive = active;
        }
        // Vary delay inversely with index to verify output order matches input order
        const outputPath = args[args.length - 1]!;
        const inputPath = args[args.indexOf('-i') + 1]!;
        const idxMatch = /video-(\d+)\.webm/.exec(inputPath);
        const idx = idxMatch ? Number(idxMatch[1]) : 0;
        await new Promise((r) => setTimeout(r, 15 - (idx % 5) * 2));
        files.set(outputPath, 500 + idx);
        active -= 1;
        return { exitCode: 0, stdout: '', stderr: '' };
      };

      const results = await compressVideosBatch(items, {
        cpuCount,
        cliFfmpegPath: '/usr/bin/ffmpeg',
        resolveFfmpegStatic: () => undefined,
        env: { PATH: '' },
        runProcess,
        fs,
        idGenerator: createFakeIdGenerator(),
      });

      return { results, maxActive, encoderChecks };
    };

    const sixteenCore = await runWithCpuCount(16);
    expect(sixteenCore.maxActive).toBeLessThanOrEqual(4);
    expect(sixteenCore.maxActive).toBe(4);
    expect(sixteenCore.encoderChecks).toBe(1);
    expect(sixteenCore.results.map((r) => r.sizeBytes)).toEqual(
      Array.from({ length: 10 }, (_, i) => 500 + i),
    );

    const fourCore = await runWithCpuCount(4);
    expect(fourCore.maxActive).toBeLessThanOrEqual(2);
    expect(fourCore.maxActive).toBe(2);
    expect(fourCore.encoderChecks).toBe(1);

    const singleCore = await runWithCpuCount(1);
    expect(singleCore.maxActive).toBe(1);
    expect(singleCore.encoderChecks).toBe(1);
  });

  it('cancelling ends the running conversion and starts no other one', async () => {
    const controller = new AbortController();
    const started = Date.now();
    const running = createDefaultProcessRunner(controller.signal)(process.execPath, [
      '-e',
      'setTimeout(() => {}, 30000)',
    ]);
    setTimeout(() => controller.abort(), 100);
    const result = await running;
    expect(result.exitCode).not.toBe(0);
    expect(Date.now() - started).toBeLessThan(10_000);

    const { fs } = createMemoryFs({ '/in/video-0.webm': 1000, '/in/video-1.webm': 1000 });
    let conversions = 0;
    await expect(
      compressVideosBatch(
        [
          { inputPath: '/in/video-0.webm', targetDir: '/out', baseName: 'v0' },
          { inputPath: '/in/video-1.webm', targetDir: '/out', baseName: 'v1' },
        ],
        {
          ffmpegPath: '/usr/bin/ffmpeg',
          fs,
          signal: controller.signal,
          runProcess: async () => {
            conversions += 1;
            return { exitCode: 1, stdout: '', stderr: '' };
          },
        },
      ),
    ).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(conversions).toBe(0);
  });
});
