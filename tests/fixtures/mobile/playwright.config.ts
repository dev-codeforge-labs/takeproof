import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: /.*\.pw\.ts/,
  use: {
    baseURL: process.env.DEMO_APP_URL ?? 'http://127.0.0.1:0',
  },
  projects: [
    {
      name: 'phone',
      use: {
        isMobile: true,
        hasTouch: true,
        viewport: { width: 390, height: 843 },
      },
    },
  ],
});
