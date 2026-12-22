// The corpus recorder's hook for the web app's tests (recordWeb.config.ts): every text they import,
// as `readDiagramText` is given it, with the format named (#119), for js/__tests__/imports.spec.ts:
// `imports/<test file>.json`, a list of `[format, text]`, each once.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, vi } from 'vitest'

const out = process.env.DRILLGRAM_CORPUS_OUT
if (!out) throw new Error('recordWeb.setup.ts: DRILLGRAM_CORPUS_OUT names no folder')

const texts = new Map<string, [string, string]>()
const note = (format: string, text: string) => texts.set(`${format} ${text}`, [format, text])

vi.mock(import('../../../apps/web/src/lib/pastedKind'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    readDiagramText: (format: string, text: string) => {
      note(format, text)
      return real.readDiagramText(format, text)
    },
    parseDiagramText: (format: string, text: string) => {
      note(format, text)
      return real.parseDiagramText(format, text)
    },
  }
})

afterAll(() => {
  if (texts.size === 0) return
  mkdirSync(join(out, 'imports'), { recursive: true })
  const name = (expect.getState().testPath ?? 'unknown').split('/src/').at(-1)!.replace(/[^a-zA-Z0-9]+/g, '-')
  writeFileSync(join(out, 'imports', `${name}.json`), JSON.stringify([...texts.values()]))
})
