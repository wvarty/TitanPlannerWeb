import { defineConfig } from '@playwright/test'

// the Chrome of this computer, hidden and with a profile of its own; TGCS_CHROME is its program where it isn't in the usual place
const chrome = process.env['TGCS_CHROME']
export default defineConfig({
  testDir: 'tests', outputDir: 'test-results/run', timeout: 60_000, forbidOnly: !!process.env['CI'], reporter: 'list',
  use: { browserName: 'chromium', ...(chrome ? { launchOptions: { executablePath: chrome } } : { channel: 'chrome' }), actionTimeout: 15_000, viewport: { width: 1440, height: 900 } },
})
