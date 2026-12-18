import { defineConfig } from 'vitest/config'

const shared = { resolve: { conditions: ['source'] } }
export default defineConfig({
  test: {
    projects: [
      { ...shared, test: { name: 'unit', include: ['packages/*/test/**/*.test.{ts,tsx}', 'apps/*/test/**/*.test.ts'], exclude: ['**/*.sitl.test.ts', '**/node_modules/**'] } },
      { ...shared, test: { name: 'sitl', include: ['{packages,apps}/*/test/**/*.sitl.test.ts'], testTimeout: 180_000, hookTimeout: 120_000, fileParallelism: false } },
    ],
  },
})
