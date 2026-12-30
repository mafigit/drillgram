// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { BrowserContext, TestInfo } from '@playwright/test'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepWhatWasSaid, noteWhatIsSaid, silentOnPurpose } from '../../e2e/support/said'

// What a journey keeps of what its browsers said to each other (e2e/support/said.ts): of one that failed,
// and of one that passed though a direct way brought nothing (J19), whose cause is not known yet.

const SILENT = 'The direct connection to the one who shares opened, and no answer came over it within 3 seconds. Trying the meeting point instead.'
/** By account (J134) the web says it in other words (src/collab/mesh.ts). */
const SILENT_BY_ACCOUNT = 'The direct connection to somebody in this workspace opened, and nothing came over it within 3 seconds. Going through the server instead.'

let folder: string
let journey: TestInfo
let log: ReturnType<typeof vi.spyOn>
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'said-'))
  journey = { title: 'J19 Two people', status: 'passed', expectedStatus: 'passed', annotations: [], attachments: [], outputPath: (name: string) => join(folder, name) } as never
  log = vi.spyOn(console, 'log').mockImplementation(() => {})
})
afterEach(async () => {
  log.mockRestore()
  await rm(folder, { recursive: true })
})

/** A browser of the journey: one page, whose notes are what `says` stands at. */
async function browser(who: string) {
  const heard: ((message: { type: () => string; text: () => string }) => void)[] = []
  const it = {
    says: `${who} at first`,
    warns: (text: string) => heard.forEach((hears) => hears({ type: () => 'warning', text: () => text })),
    context: { addInitScript: async () => {}, on: (_: string, hears: never) => heard.push(hears), pages: () => [{ evaluate: async () => it.says }] } as unknown as BrowserContext,
  }
  await noteWhatIsSaid(it.context, who, journey)
  return it
}
const kept = () => Promise.all(journey.attachments.map(async ({ name, path }) => [name, (await readFile(path!, 'utf8')).trim()]))

describe('what the browsers of a journey said', () => {
  it('is not kept of one that passed', async () => {
    const ada = await browser('first')
    ada.warns('The library of icons did not load: …')
    await keepWhatWasSaid(ada.context, 'first', journey)
    expect([journey.attachments, journey.annotations, log.mock.calls]).toEqual([[], [], []])
  })

  it('is kept of one that failed, as its pages stand at the end', async () => {
    const ada = await browser('first')
    ada.says = 'at the end'
    journey.status = 'failed'
    await keepWhatWasSaid(ada.context, 'first', journey)
    expect(await kept()).toEqual([['said-first', 'at the end']])
    expect(journey.annotations).toEqual([])
  })

  it.each([['with a link', SILENT], ['by account', SILENT_BY_ACCOUNT]])('is kept of every browser as it stood when a direct way was silent, %s, though the journey passed, and the report and the log say so', async (_, silent) => {
    const [ada, ben] = [await browser('first'), await browser('other-1')]
    ben.warns(silent)
    await Promise.resolve()
    ada.says = ben.says = 'long after'
    await keepWhatWasSaid(ben.context, 'other-1', journey)
    await keepWhatWasSaid(ada.context, 'first', journey)
    expect(await kept()).toEqual([
      ['silent-way-1-first', 'first at first'],
      ['silent-way-1-other-1', 'other-1 at first'],
    ])
    expect(journey.annotations).toEqual([{ type: 'silent way', description: `other-1: ${silent}` }])
    // The files of a journey that passed go with CI's container: its log stays.
    const said = log.mock.calls.flat().join('\n')
    for (const part of ['J19 Two people', silent, 'first at first', 'other-1 at first']) expect(said).toContain(part)
  })

  it('is not kept where the journey makes the way silent itself', async () => {
    const ben = await browser('other-1')
    silentOnPurpose(journey)
    ben.warns(SILENT)
    await keepWhatWasSaid(ben.context, 'other-1', journey)
    expect([journey.attachments, journey.annotations, log.mock.calls]).toEqual([[], [], []])
  })
})
