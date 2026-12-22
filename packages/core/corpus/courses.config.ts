// Writes the course file for the apps without JavaScript: `pnpm courses:write`. The courses' texts are
// Vite's imports (`.md?raw`), so Vitest runs the writer.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { root: fileURLToPath(new URL('.', import.meta.url)), include: ['courses.write.ts'] },
})
