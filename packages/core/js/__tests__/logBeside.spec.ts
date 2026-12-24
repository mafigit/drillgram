// apps/web's own spec of the log in TypeScript, every case of it as it is, with the core's histories
// beside the model's (#111): each history that log makes, the core makes too, or the test fails
// (historiesBeside.ts). On the core's own log it runs in workspaceLogReference.spec.ts.
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { loadBuild } from './builds'
import { DIFFERS, besideCore, compared } from './historiesBeside'

vi.mock('@drillgram/model', async (original) => {
  const { changeEntry, commentEntry, moveEntry, replay, restoreEntry } = await import('./historiesBeside')
  return { ...(await original<object>()), changeEntry, commentEntry, moveEntry, replay, restoreEntry }
})

let told: string[] = []
beforeAll(async () => besideCore(await loadBuild()))
beforeEach(() => {
  told = []
  const error = console.error.bind(console)
  vi.spyOn(console, 'error').mockImplementation((...said: unknown[]) => {
    if (String(said[0]).startsWith(DIFFERS)) told.push(String(said[0]))
    else error(...said)
  })
})
afterEach(() => {
  vi.mocked(console.error).mockRestore()
  expect(told, 'the core beside the model made another history').toEqual([])
})
afterAll(() => {
  // Not beside itself: the log does take its functions from here.
  expect(compared()).toBeGreaterThan(100)
  besideCore(undefined)
})

await import('../../../../apps/web/src/lib/__tests__/workspaceLog.spec')
