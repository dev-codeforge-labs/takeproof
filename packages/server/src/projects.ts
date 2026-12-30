import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import type { RecentProject } from '@takeproof/contracts';
import type { DataLocations } from '@takeproof/core';

const MAX_RECENT_PROJECTS = 15;

export function getRecentProjectsPath(locations: DataLocations): string {
  return join(locations.configDir, 'recent-projects.json');
}

export function loadRecentProjects(locations: DataLocations): RecentProject[] {
  const path = getRecentProjectsPath(locations);
  if (!existsSync(path)) return [];
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as {
      schemaVersion?: number;
      projects?: RecentProject[];
    };
    if (!Array.isArray(parsed.projects)) return [];
    return parsed.projects.filter(
      (p) => typeof p.testsDir === 'string' && typeof p.outputDir === 'string',
    );
  } catch {
    return [];
  }
}

export function recordRecentProject(
  locations: DataLocations,
  project: RecentProject,
): RecentProject[] {
  const existing = loadRecentProjects(locations);
  const normTests = resolve(project.testsDir);
  const normOutput = resolve(project.outputDir);
  const filtered = existing.filter(
    (p) => resolve(p.testsDir) !== normTests || resolve(p.outputDir) !== normOutput,
  );
  const updated = [
    {
      testsDir: normTests,
      outputDir: normOutput,
      ...(project.configPath ? { configPath: resolve(project.configPath) } : {}),
      lastUsedAt: project.lastUsedAt,
    },
    ...filtered,
  ].slice(0, MAX_RECENT_PROJECTS);

  const filePath = getRecentProjectsPath(locations);
  mkdirSync(dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  writeFileSync(
    tmp,
    `${JSON.stringify({ schemaVersion: 1, projects: updated }, null, 2)}\n`,
    'utf8',
  );
  renameSync(tmp, filePath);
  return updated;
}
