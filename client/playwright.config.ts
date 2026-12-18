import { defineConfig, devices } from '@playwright/test';

declare const process: { env: Record<string, string | undefined> };

const localUrl = 'http://localhost:5173';
const qaUrl = process.env.FLOWOPS_E2E_BASE_URL;

/**
 * Playwright Test Configuration for FlowOps E2E Test Harness
 * Tiêu chuẩn truy vết: FR13-FR17, AT01-AT14 (SCRUM-15)
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 30 * 1000,
  expect: {
    timeout: 5000,
  },
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: [
    ['html', { outputFolder: 'playwright-report', open: 'never' }],
    ['list'],
  ],
  use: {
    baseURL: qaUrl ?? localUrl,
    trace: 'retain-on-failure',
    screenshot: 'on',
    video: process.env.FLOWOPS_E2E_VIDEO === 'off' ? 'off' : 'retain-on-failure',
  },
  outputDir: 'test-results',
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        channel: process.env.FLOWOPS_E2E_BROWSER_CHANNEL || undefined,
        viewport: { width: 1366, height: 768 },
      },
    },
  ],
  webServer: qaUrl ? undefined : {
    command: 'npm run dev',
    url: localUrl,
    reuseExistingServer: true,
    timeout: 120 * 1000,
  },
});
