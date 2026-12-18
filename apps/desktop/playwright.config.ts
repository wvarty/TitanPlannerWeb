import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results/run',
  // each test starts an app of its own; one at a time, for the screen's sake
  workers: 1,
  timeout: 30_000,
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
})
