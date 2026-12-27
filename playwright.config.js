const { defineConfig } = require('@playwright/test');

module.exports = defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  use: {
    baseURL: 'http://127.0.0.1:3000',
    trace: 'retain-on-failure',
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === 'darwin' ? 'chrome' : undefined),
  },
  webServer: { command: 'NODE_ENV=test npm start', url: 'http://127.0.0.1:3000/api/health', reuseExistingServer: !process.env.CI }
});
