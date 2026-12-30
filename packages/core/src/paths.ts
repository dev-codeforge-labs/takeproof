import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

export interface DataLocations {
  configDir: string;
  dataDir: string;
  workingBaseDir: string;
}

export function resolveDataLocations(
  env: Readonly<Record<string, string | undefined>> = process.env,
  platform: NodeJS.Platform = process.platform,
): DataLocations {
  const override = env['TAKEPROOF_HOME'];
  if (override && override.trim().length > 0) {
    return {
      configDir: join(override, 'config'),
      dataDir: join(override, 'data'),
      workingBaseDir: join(override, 'work'),
    };
  }

  if (platform === 'win32') {
    const appData = env['APPDATA'] ?? join(homedir(), 'AppData', 'Roaming');
    const localAppData = env['LOCALAPPDATA'] ?? join(homedir(), 'AppData', 'Local');
    return {
      configDir: join(appData, 'Takeproof'),
      dataDir: join(localAppData, 'Takeproof'),
      workingBaseDir: join(tmpdir(), 'takeproof-work'),
    };
  }

  if (platform === 'darwin') {
    const base = join(homedir(), 'Library', 'Application Support', 'Takeproof');
    return {
      configDir: base,
      dataDir: base,
      workingBaseDir: join(tmpdir(), 'takeproof-work'),
    };
  }

  const xdgConfig = env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config');
  const xdgData = env['XDG_DATA_HOME'] ?? join(homedir(), '.local', 'share');
  return {
    configDir: join(xdgConfig, 'takeproof'),
    dataDir: join(xdgData, 'takeproof'),
    workingBaseDir: join(tmpdir(), 'takeproof-work'),
  };
}
