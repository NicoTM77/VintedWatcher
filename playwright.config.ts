import { defineConfig, devices } from '@playwright/test'

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'test-results',
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 45_000,
  use: {
    ...devices['Desktop Chrome'],
    locale: 'de-DE',
    actionTimeout: 8_000,
    screenshot: 'only-on-failure',
    // Set to "chrome" to use the installed browser instead of downloading one.
    ...(process.env.E2E_CHANNEL ? { channel: process.env.E2E_CHANNEL } : {}),
  },
})
