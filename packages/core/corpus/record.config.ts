// Runs the model's own tests with the recorder (record.setup.ts) in place: `pnpm corpus:record`.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    root: fileURLToPath(new URL('../../model', import.meta.url)),
    include: ['src/**/__tests__/**/*.spec.ts'],
    // They make one small system many times over: the corpus would grow by it, and the starts drawn
    // from the corpus be more alike.
    exclude: ['largeWorkspaces', 'bringTogether', 'bringTogetherAny', 'broughtNotice', 'logFile'].map((name) => `src/diagram/__tests__/${name}.spec.ts`),
    setupFiles: [fileURLToPath(new URL('./record.setup.ts', import.meta.url))],
  },
})
