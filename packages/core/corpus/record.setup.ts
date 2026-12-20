// The corpus recorder's hook (corpus/record.config.ts): every call of `applyEvent` the model's own
// tests make, from a test or through the history, is written down as a case, the workspace and
// the event as they were. The calls the reducer makes of itself inside its module are not.
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import fc from 'fast-check'
import { afterAll, expect, vi } from 'vitest'

// The model's property tests play random input on a seed of their own each run. Recorded so, the
// corpus differed on every run, and the property tests, which take their starts out of it, passed
// on one machine and failed on another (#105). One seed for every property makes it the same
// everywhere; a property that names a seed of its own keeps it.
fc.configureGlobal({ seed: 20261220 })

const out = process.env.DRILLGRAM_CORPUS_OUT
if (!out) throw new Error('record.setup.ts: DRILLGRAM_CORPUS_OUT names no folder')

const seenCases = new Set<string>()
const lines: string[] = []
const hash = (text: string) => createHash('sha1').update(text).digest('hex').slice(0, 16)

function record(ws: unknown, event: unknown): void {
  const workspace = JSON.stringify(ws)
  const change = JSON.stringify(event)
  if (workspace === undefined || change === undefined) return
  const key = hash(workspace) + hash(change)
  if (seenCases.has(key)) return
  seenCases.add(key)

  lines.push(JSON.stringify({ workspace: JSON.parse(workspace), event: JSON.parse(change) }))
}

vi.mock(import('../../model/src/diagram/events'), async (importOriginal) => {
  const real = await importOriginal()
  return {
    ...real,
    applyEvent: (ws: Parameters<typeof real.applyEvent>[0], event: Parameters<typeof real.applyEvent>[1]) => {
      record(ws, event)
      return real.applyEvent(ws, event)
    },
  }
})

afterAll(() => {
  if (lines.length === 0) return
  mkdirSync(out, { recursive: true })
  const file = (expect.getState().testPath ?? 'unknown').split('/src/').at(-1)!.replace(/[^a-zA-Z0-9]+/g, '-')
  appendFileSync(join(out, `${file}.jsonl`), lines.join('\n') + '\n')
  lines.length = 0
})
