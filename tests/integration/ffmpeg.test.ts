import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compressVideo, findFfmpeg } from '../../packages/core/src/video/index.js';

function runBinary(
  binaryPath: string,
  args: readonly string[],
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  return new Promise((resolveRun, rejectRun) => {
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const child = spawn(binaryPath, [...args], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    child.stdout.on('data', (chunk: Buffer) => outChunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => errChunks.push(chunk));
    child.on('error', rejectRun);
    child.on('close', (code) => {
      resolveRun({
        exitCode: code ?? 1,
        stdout: Buffer.concat(outChunks).toString('utf8'),
        stderr: Buffer.concat(errChunks).toString('utf8'),
      });
    });
  });
}

async function requireRealH264Ffmpeg(): Promise<string> {
  const found = await findFfmpeg();
  if (!found) {
    throw new Error(
      'Integration tests require a real H.264-capable ffmpeg (install ffmpeg on PATH or optional dependency ffmpeg-static).',
    );
  }
  return found.path;
}

describe('ffmpeg integration', () => {
  it('the result is H.264, yuv420p and 12 frames per second', async () => {
    const ffmpegPath = await requireRealH264Ffmpeg();
    const tempRoot = mkdtempSync(join(tmpdir(), 'takeproof-ffmpeg-ok-'));

    try {
      const inputWebm = join(tempRoot, 'source.webm');
      const outputDir = join(tempRoot, 'out');

      // Generate a short WebM with odd dimensions (391x241) at 24 fps to verify even-dimension rounding too.
      const gen = await runBinary(ffmpegPath, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=391x241:rate=24',
        '-c:v',
        'libvpx',
        '-b:v',
        '200k',
        inputWebm,
      ]);
      expect(gen.exitCode, `Failed to generate sample WebM: ${gen.stderr}`).toBe(0);

      const compressed = await compressVideo({
        inputPath: inputWebm,
        targetDir: outputDir,
        baseName: 'video',
      });

      expect(compressed.contentType).toBe('video/mp4');
      expect(compressed.fileName).toBe('video.mp4');
      expect(compressed.warnings).toEqual([]);
      expect(existsSync(compressed.outputPath)).toBe(true);
      expect(compressed.sizeBytes).toBeGreaterThan(0);

      // No leftover temporary files in the output folder
      expect(readdirSync(outputDir)).toEqual(['video.mp4']);

      // Inspect the resulting MP4 stream metadata with real ffmpeg
      const probe = await runBinary(ffmpegPath, ['-hide_banner', '-i', compressed.outputPath]);
      const videoStreamLine = probe.stderr
        .split(/\r?\n/)
        .find((line) => /Stream #\d+:\d+.*Video:/i.test(line));

      expect(
        videoStreamLine,
        `No video stream found in ffmpeg output:\n${probe.stderr}`,
      ).toBeDefined();
      expect(videoStreamLine).toMatch(/\bh264\b/i);
      expect(videoStreamLine).toMatch(/\byuv420p\b/i);
      expect(videoStreamLine).toMatch(/\b12\s+fps\b/i);
      // Odd 391x241 rounded down to even 390x240 for yuv420p compatibility
      expect(videoStreamLine).toMatch(/\b390x240\b/);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it('without ffmpeg, or with a damaged video, delivers WebM and warns', async () => {
    const ffmpegPath = await requireRealH264Ffmpeg();
    const tempRoot = mkdtempSync(join(tmpdir(), 'takeproof-ffmpeg-fallback-'));

    try {
      const validWebm = join(tempRoot, 'valid.webm');
      const gen = await runBinary(ffmpegPath, [
        '-y',
        '-f',
        'lavfi',
        '-i',
        'testsrc=duration=1:size=320x240:rate=12',
        '-c:v',
        'libvpx',
        '-b:v',
        '150k',
        validWebm,
      ]);
      expect(gen.exitCode, `Failed to generate sample WebM: ${gen.stderr}`).toBe(0);

      // 1. Without any H.264 ffmpeg available
      const noFfmpegDir = join(tempRoot, 'no-ffmpeg');
      const noFfmpegResult = await compressVideo({
        inputPath: validWebm,
        targetDir: noFfmpegDir,
        baseName: 'video',
        resolveFfmpegStatic: () => undefined,
        env: { PATH: '' },
      });

      expect(noFfmpegResult.contentType).toBe('video/webm');
      expect(noFfmpegResult.fileName).toBe('video.webm');
      expect(noFfmpegResult.warnings).toEqual(['webm-fallback']);
      expect(existsSync(noFfmpegResult.outputPath)).toBe(true);
      expect(readFileSync(noFfmpegResult.outputPath).equals(readFileSync(validWebm))).toBe(true);
      expect(noFfmpegResult.sizeBytes).toBe(readFileSync(validWebm).length);
      expect(readdirSync(noFfmpegDir)).toEqual(['video.webm']);

      // 2. With a damaged input video and real ffmpeg
      const damagedWebm = join(tempRoot, 'damaged.webm');
      const damagedPayload = Buffer.from('not-a-valid-webm-container-payload');
      writeFileSync(damagedWebm, damagedPayload);

      const damagedDir = join(tempRoot, 'damaged-out');
      const damagedResult = await compressVideo({
        inputPath: damagedWebm,
        targetDir: damagedDir,
        baseName: 'video',
      });

      expect(damagedResult.contentType).toBe('video/webm');
      expect(damagedResult.fileName).toBe('video.webm');
      expect(damagedResult.warnings).toEqual(['webm-fallback']);
      expect(existsSync(damagedResult.outputPath)).toBe(true);
      expect(readFileSync(damagedResult.outputPath).equals(damagedPayload)).toBe(true);
      expect(damagedResult.sizeBytes).toBe(damagedPayload.length);
      expect(readdirSync(damagedDir)).toEqual(['video.webm']);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
