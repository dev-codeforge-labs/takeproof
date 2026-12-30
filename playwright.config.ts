import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  testMatch: /.*\.spec\.ts/,
  timeout: 60_000,
  retries: 0,
  workers: 2,
  use: {
    headless: true,
    viewport: { width: 1280, height: 800 },
  },
});
