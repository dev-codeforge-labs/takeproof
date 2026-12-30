import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.pw\.ts/,
  use: {
    baseURL: process.env.DEMO_APP_URL ?? 'http://127.0.0.1:0',
  },
  projects: [
    { name: 'desktop-a', use: { viewport: { width: 1024, height: 768 } } },
    { name: 'desktop-b', use: { viewport: { width: 1440, height: 900 } } },
  ],
});
