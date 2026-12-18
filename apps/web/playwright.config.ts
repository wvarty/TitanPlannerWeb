import { defineConfig } from '@playwright/test'

export default defineConfig({ testDir: 'tests', outputDir: 'test-results/run', timeout: 60_000, forbidOnly: !!process.env['CI'], reporter: 'list', // the Chrome of this computer, hidden and with a profile of its own
  use: { browserName: 'chromium', channel: 'chrome', actionTimeout: 15_000, viewport: { width: 1440, height: 900 } } })
