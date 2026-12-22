// Runs the web app's own tests of what a pasted text is read as (`readDiagramText`) with the
// recorder (recordWeb.setup.ts) in place; the second half of `pnpm corpus:record`. Its other tests
// import a text or two each, written out in their files, which js/__tests__/mermaidTexts.ts reads.
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const at = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export default defineConfig({
  root: at('../../../apps/web'),
  resolve: { alias: { '@': at('../../../apps/web/src') } },
  test: {
    include: ['src/lib/__tests__/pastedKind.spec.ts'],
    setupFiles: [at('./recordWeb.setup.ts')],
  },
})
