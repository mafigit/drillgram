import { defineConfig } from 'vitest/config'
import { techIcons } from '../../apps/web/tech-icons.vite.ts'

export default defineConfig({
  // The session spec runs apps/web's agent tools, which search the app's own icons (`virtual:tech-icons`).
  plugins: [techIcons()],
  test: {
    include: ['js/**/__tests__/**/*.spec.ts'],
    // The differential check walks a corpus of some 24,000 cases (173 MB of JSON) in one test.
    testTimeout: 120_000,
  },
})
