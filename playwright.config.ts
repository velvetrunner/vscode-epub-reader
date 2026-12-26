import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  forbidOnly: !!process.env['CI'],
  reporter: process.env['CI'] ? [['list'], ['github']] : 'list',
  use: { actionTimeout: 20_000 },
  projects: [
    { name: 'webview', testMatch: 'webview/**/*.spec.ts' },
    { name: 'desktop', testMatch: 'e2e/desktop.spec.ts', expect: { timeout: 20_000 }, timeout: 120_000, workers: 1 },
    { name: 'web', testMatch: 'e2e/web.spec.ts', expect: { timeout: 20_000 }, timeout: 180_000, workers: 1 },
  ],
});
