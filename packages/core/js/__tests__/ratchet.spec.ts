// The ratchet of the port: the kinds of event the reference knows and the core does not apply yet
// are listed in notPorted.json, and that list may only shrink. A kind ported must leave it; a new
// kind of the reference must be ported or put on it, never left out of both.
import { readFile } from 'node:fs/promises'
import { beforeAll, expect, it } from 'vitest'
import { EVENT_KINDS } from '../eventKinds'
import { loadCore } from '../index'
import type { Core } from '../index'
import notPorted from './notPorted.json'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

it('lists exactly the kinds of event the core does not apply yet', () => {
  const ported = new Set(core.ported())
  const missing = Object.keys(EVENT_KINDS)
    .filter((kind) => !ported.has(kind))
    .sort()
  expect([...notPorted].sort()).toEqual(missing)
})

it('ports no kind the reference does not know', () => {
  expect(core.ported().filter((kind) => !(kind in EVENT_KINDS))).toEqual([])
})
