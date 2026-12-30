import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  DEFAULT_SETTINGS,
  TakeproofError,
  validateSettingsDocument,
  type SettingsDocument,
  type TakeproofSettings,
} from '@takeproof/contracts';
import { resolveDataLocations, type DataLocations } from '../paths.js';

export function getSettingsFilePath(locations: DataLocations): string {
  return join(locations.configDir, 'settings.json');
}

export function loadSettingsFile(locations: DataLocations): Partial<TakeproofSettings> {
  const filePath = getSettingsFilePath(locations);
  if (!existsSync(filePath)) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(filePath, 'utf8'));
  } catch (err) {
    throw new TakeproofError('INVALID_SETTINGS', {
      file: filePath,
      field: '$',
      reason: err instanceof Error ? err.message : String(err),
    });
  }

  const validation = validateSettingsDocument(parsed, filePath);
  if (!validation.ok || !validation.value) {
    const first = validation.issues[0];
    throw new TakeproofError('INVALID_SETTINGS', {
      file: filePath,
      field: first?.field ?? '$',
      reason: first?.message ?? 'invalid settings',
      ...first?.params,
    });
  }
  return validation.value.settings;
}

export function resolveSettings(
  overrides: Partial<TakeproofSettings> = {},
  locations: DataLocations = resolveDataLocations(),
): TakeproofSettings {
  const filePath = getSettingsFilePath(locations);
  const fromFile = loadSettingsFile(locations);

  const definedOverrides: Partial<TakeproofSettings> = {};
  for (const [k, v] of Object.entries(overrides) as [
    keyof TakeproofSettings,
    TakeproofSettings[keyof TakeproofSettings],
  ][]) {
    if (v !== undefined) {
      (definedOverrides as Record<string, unknown>)[k] = v;
    }
  }

  const overrideValidation = validateSettingsDocument({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    settings: definedOverrides,
  });
  if (!overrideValidation.ok) {
    const first = overrideValidation.issues[0];
    throw new TakeproofError('INVALID_SETTINGS', {
      file: filePath,
      field: first?.field ?? '$',
      reason: first?.message ?? 'invalid override',
      ...first?.params,
    });
  }

  return {
    ...DEFAULT_SETTINGS,
    ...fromFile,
    ...definedOverrides,
  };
}

export function saveSettingsFile(
  settings: Partial<TakeproofSettings>,
  locations: DataLocations = resolveDataLocations(),
): TakeproofSettings {
  const filePath = getSettingsFilePath(locations);
  const doc: SettingsDocument = {
    schemaVersion: CURRENT_SCHEMA_VERSION,
    settings,
  };
  const validation = validateSettingsDocument(doc, filePath);
  if (!validation.ok) {
    const first = validation.issues[0];
    throw new TakeproofError('INVALID_SETTINGS', {
      file: filePath,
      field: first?.field ?? '$',
      reason: first?.message ?? 'invalid settings',
      ...first?.params,
    });
  }
  mkdirSync(dirname(filePath), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  writeFileSync(tempPath, `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  renameSync(tempPath, filePath);
  return resolveSettings({}, locations);
}
