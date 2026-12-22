import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, expect, vi } from 'vitest'
import { loadSmallCore } from '@drillgram/core'
import { canonical, firstDifference } from '@drillgram/core/canonical'
import { DIFFERS, besideCore } from '../coreBeside'

/**
 * Runs the tests of a file with the core in Rust beside the model (#111): each test fails when
 * the core made another history than the model. Other errors on the console pass through.
 */
export function withCoreBeside(): void {
  let told: string[] = []
  beforeAll(async () => {
    // The tests run in apps/web.
    besideCore({ ...(await loadSmallCore(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))), canonical, firstDifference })
  })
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
  afterAll(() => besideCore(undefined))
}
