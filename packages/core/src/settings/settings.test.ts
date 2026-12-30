import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, TakeproofError } from '@takeproof/contracts';
import { resolveDataLocations } from '../paths.js';
import { getSettingsFilePath, resolveSettings, saveSettingsFile } from './index.js';

describe('settings loading', () => {
  it('command options win over the settings file', () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-settings-'));
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
      saveSettingsFile({ lang: 'es', slowMo: 500, crf: 28, port: 4500 }, locations);

      const resolved = resolveSettings({ slowMo: 100, port: 5000 }, locations);
      expect(resolved.lang).toBe('es');
      expect(resolved.crf).toBe(28);
      expect(resolved.slowMo).toBe(100);
      expect(resolved.port).toBe(5000);
      expect(resolved.ticketPattern).toBe(DEFAULT_SETTINGS.ticketPattern);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });

  it('an invalid setting names the field and the file', () => {
    const home = mkdtempSync(join(tmpdir(), 'tp-settings-bad-'));
    try {
      const locations = resolveDataLocations({ TAKEPROOF_HOME: home });
      const filePath = getSettingsFilePath(locations);
      mkdirSync(locations.configDir, { recursive: true });
      writeFileSync(filePath, JSON.stringify({ schemaVersion: 1, settings: { crf: 120 } }), 'utf8');

      let caught: TakeproofError | undefined;
      try {
        resolveSettings({}, locations);
      } catch (err) {
        caught = err as TakeproofError;
      }

      expect(caught).toBeInstanceOf(TakeproofError);
      expect(caught?.code).toBe('INVALID_SETTINGS');
      expect(caught?.params['field']).toBe('settings.crf');
      expect(caught?.params['file']).toBe(filePath);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});
