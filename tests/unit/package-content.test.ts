import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_DIR = join(REPO_ROOT, 'dist');

interface TarEntry {
  name: string;
  content: Buffer;
}

function readTarGz(tgzPath: string): TarEntry[] {
  const tarBuf = gunzipSync(readFileSync(tgzPath));
  const entries: TarEntry[] = [];
  let offset = 0;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    if (header.every((b) => b === 0)) {
      break;
    }

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;
    const rawSize = header.subarray(124, 136).toString('utf8').replace(/\0.*$/, '').trim();
    const size = rawSize ? Number.parseInt(rawSize, 8) : 0;
    const typeFlag = header.subarray(156, 157).toString('utf8');

    offset += 512;
    const content = Buffer.from(tarBuf.subarray(offset, offset + size));
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    if (typeFlag === '0' || typeFlag === '\0' || typeFlag === '') {
      entries.push({ name: fullName, content });
    }
  }

  return entries;
}

describe('packaged tarball content (P6.S3)', () => {
  it('contains only the expected files', () => {
    expect(existsSync(DIST_DIR)).toBe(true);
    const tarballs = readdirSync(DIST_DIR).filter((f) => /^takeproof-.*\.tgz$/.test(f));
    expect(tarballs.length).toBe(1);

    const tgzPath = join(DIST_DIR, tarballs[0]!);
    const entries = readTarGz(tgzPath);
    const names = entries.map((e) => e.name);

    const requiredFiles = [
      'package/package.json',
      'package/bin/takeproof.mjs',
      'package/bridge/bridge.cjs',
      'package/bridge/reporter.cjs',
      'package/bridge/base-url-reporter.cjs',
      'package/bridge/login-helper.cjs',
      'package/bridge/session-check-helper.cjs',
      'package/ui/index.html',
      'package/THIRD-PARTY-NOTICES.md',
      'package/README.md',
      'package/INSTALL.md',
    ];
    for (const req of requiredFiles) {
      expect(names).toContain(req);
    }

    // Must not contain tests, fixtures, specs, scripts, or workspace node_modules
    for (const name of names) {
      expect(name).not.toMatch(/(^|\/)tests\//i);
      expect(name).not.toMatch(/(^|\/)fixtures\//i);
      expect(name).not.toMatch(/\.test\.(ts|js|mjs|cjs)$/i);
      expect(name).not.toMatch(/\.spec\.(ts|js|mjs|cjs)$/i);
      expect(name).not.toMatch(/(^|\/)node_modules\//i);
      expect(name).not.toMatch(/(^|\/)scripts\//i);
      expect(name).not.toMatch(/(^|\/)docs\/specs\//i);
    }

    // Validate package.json has no workspace links or absolute paths
    const pkgEntry = entries.find((e) => e.name === 'package/package.json');
    expect(pkgEntry).toBeDefined();
    const pkgText = pkgEntry!.content.toString('utf8');
    expect(pkgText).not.toContain('workspace:');
    const pkgJson = JSON.parse(pkgText) as {
      name: string;
      bin: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    };
    expect(pkgJson.name).toBe('takeproof');
    expect(pkgJson.bin['takeproof']).toBe('./bin/takeproof.mjs');
    expect(pkgJson.optionalDependencies?.['ffmpeg-static']).toBeDefined();

    // Validate bundled CLI entrypoint starts with node shebang and contains no absolute repo paths
    const cliEntry = entries.find((e) => e.name === 'package/bin/takeproof.mjs');
    expect(cliEntry).toBeDefined();
    const cliText = cliEntry!.content.toString('utf8');
    expect(cliText.startsWith('#!/usr/bin/env node')).toBe(true);

    const normalizedRepoRoot = REPO_ROOT.replace(/\\/g, '/').toLowerCase();
    for (const entry of entries) {
      if (
        entry.name.endsWith('.json') ||
        entry.name.endsWith('.mjs') ||
        entry.name.endsWith('.cjs') ||
        entry.name.endsWith('.md')
      ) {
        const textLower = entry.content.toString('utf8').replace(/\\/g, '/').toLowerCase();
        expect(textLower).not.toContain(normalizedRepoRoot);
      }
    }

    // Validate third-party notices and install guide content
    const noticesText = entries
      .find((e) => e.name === 'package/THIRD-PARTY-NOTICES.md')!
      .content.toString('utf8');
    expect(noticesText).toContain('ffmpeg-static');
    expect(noticesText).toContain('GPL-3.0');

    const installText = entries
      .find((e) => e.name === 'package/INSTALL.md')!
      .content.toString('utf8');
    expect(installText).toMatch(/proxy/i);
    expect(installText).toContain('--omit=optional');
  });
});
