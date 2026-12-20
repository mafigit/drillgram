// The differential check of the core against the reference (packages/model): on every case of
// the corpus, the core in WebAssembly and `applyEvent` in TypeScript must give the same workspace
// (`canonical`), and both must say alike whether the event changed anything. A case of a kind the
// core does not apply yet is counted, not failed: the ratchet keeps that list.
import { readFile } from 'node:fs/promises'
import { applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { corpusCases } from './corpus'
import { CRAFTED } from './crafted'
import NOT_PORTED from './notPorted.json'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const cases = [
  ...corpusCases().map(({ file, line }) => ({
    file,
    line,
    ...(JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent }),
  })),
  ...CRAFTED.map(({ why, workspace, event }) => ({
    file: `crafted: ${why}`,
    line: JSON.stringify({ workspace, event }),
    workspace,
    event,
  })),
]

describe('the core against the reference, on the corpus', () => {
  it('has a corpus to check against', () => {
    // Recorded by `pnpm corpus:record`, which `pnpm test` runs first.
    expect(cases.length).toBeGreaterThan(10_000)
  })

  it('reads and writes every workspace of the corpus as it is', () => {
    const seen = new Set<string>()
    const wrong: string[] = []
    for (const { file, workspace } of cases) {
      const text = JSON.stringify(workspace)
      if (seen.has(text)) continue
      seen.add(text)
      const back = JSON.parse(core.roundtrip(text)) as unknown
      const differs = firstDifference(workspace, back)
      if (differs && wrong.length < 5) wrong.push(`${file}: ${differs}`)
    }
    expect(wrong).toEqual([])
  })

  it('applies every event it knows as the reference does', () => {
    // A kind the ratchet lists is not ported yet; any other, one the model does not know too, is compared.
    const notPorted = new Set<string>(NOT_PORTED)
    const counts = { compared: 0, unported: 0, odd: 0 }
    const wrong: string[] = []
    for (const { file, line, workspace, event } of cases) {
      if (notPorted.has(event.type)) {
        counts.unported++
        continue
      }
      const answer = core.apply(line)
      if ('unported' in answer) {
        counts.unported++
        continue
      }
      if ('odd' in answer) {
        // Only what the reference refuses too: a case it applies is one to compare.
        counts.odd++
        let refused = false
        try {
          applyEvent(workspace, event)
        } catch {
          refused = true
        }
        if (!refused && wrong.length < 5) wrong.push(`${file}: ${event.type}: the core said ${answer.odd}, the reference applied it`)
        continue
      }
      counts.compared++
      const reference = applyEvent(workspace, event)
      const same = reference === workspace
      if (same !== 'same' in answer) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: the reference ${same ? 'changed nothing' : 'changed it'}, the core ${same ? 'changed it' : 'changed nothing'}`)
        continue
      }
      if ('workspace' in answer && canonical(answer.workspace) !== canonical(reference)) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: ${firstDifference(reference, answer.workspace)}`)
      }
    }
    console.info(`differential: ${counts.compared} compared, ${counts.unported} not ported yet, ${counts.odd} odd`)
    expect(wrong).toEqual([])
    expect(counts.compared).toBeGreaterThan(0)
  })
})
