import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['js/**/__tests__/**/*.spec.ts'],
    // The differential check walks a corpus of some 24,000 cases (173 MB of JSON) in one test.
    testTimeout: 120_000,
  },
})
