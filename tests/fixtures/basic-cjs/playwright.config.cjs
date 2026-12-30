const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests',
  testMatch: /.*\.pw\.ts/,
  use: {
    baseURL: process.env.DEMO_APP_URL || 'http://127.0.0.1:0',
  },
});
