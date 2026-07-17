import { defineConfig } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_PERFORMANCE_BASE_URL ?? 'http://127.0.0.1:4174';

export default defineConfig({
  testDir: './tests/performance/browser',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 15 * 60_000,
  expect: { timeout: 10_000 },
  reporter: 'list',
  use: {
    baseURL,
    browserName: 'chromium',
    viewport: { width: 1_440, height: 900 },
    deviceScaleFactor: 1,
    serviceWorkers: 'block',
    trace: 'off',
    launchOptions: { args: ['--enable-precise-memory-info'] },
  },
  webServer: process.env.PLAYWRIGHT_PERFORMANCE_BASE_URL ? undefined : {
    command: 'npm run preview:perf -- --host 127.0.0.1 --port 4174',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
