import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from '@playwright/test';

const stateFile =
  process.env.LOGIN_STATE_FILE ?? join(tmpdir(), `tp-login-setup-${process.pid}.json`);

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.pw\.ts/,
  use: {
    baseURL: process.env.DEMO_APP_URL ?? 'http://127.0.0.1:0',
  },
  projects: [
    {
      name: 'setup',
      testMatch: /setup\.pw\.ts/,
    },
    {
      name: 'authenticated',
      dependencies: ['setup'],
      testIgnore: /setup\.pw\.ts/,
      use: {
        storageState: process.env.TAKEPROOF_SESSION_ACTIVE ? undefined : stateFile,
      },
    },
  ],
});
