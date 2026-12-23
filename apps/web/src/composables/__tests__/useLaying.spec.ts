import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, shallowRef, watch } from 'vue'
import type { EffectScope } from 'vue'
import { useLaying } from '../useLaying'
import type { Laying } from '../useLaying'

// The lines of a large diagram are laid off the page's thread, for seconds: the canvas draws the
// last ones meanwhile, and says that it lays them.
describe('useLaying', () => {
  let scope: EffectScope
  beforeEach(() => (scope = effectScope()))
  afterEach(() => {
    scope.stop()
    vi.restoreAllMocks()
  })

  const NONE = ['none']
  function started() {
    const work = shallowRef<Laying<string[]>>()
    const said: boolean[] = []
    const { laid, laying } = scope.run(() => {
      const lines = useLaying(() => work.value, NONE, 'the lines')
      watch(lines.laying, (now) => said.push(now), { flush: 'sync' })
      return lines
    })!
    const change = async (lay?: Laying<string[]>['lay']) => {
      work.value = { lay }
      await nextTick()
    }
    const shown = () => ({ laid: laid.value, laying: laying.value })
    return { change, shown, said }
  }
  /** Work whose lines come when the test says so. */
  function later() {
    let come!: (lines: string[] | undefined) => void
    let fail!: (error: Error) => void
    const lines = new Promise<string[] | undefined>((resolve, reject) => ([come, fail] = [resolve, reject]))
    return { lay: () => lines, come: async (value: string[] | undefined) => (come(value), await nextTick()), fail: async () => (fail(new Error('broken')), await nextTick(), await nextTick()) }
  }

  it('keeps the last lines and says it lays them until the new ones come', async () => {
    const { change, shown } = started()
    expect(shown()).toEqual({ laid: NONE, laying: false })
    const [first, second] = [later(), later()]
    await change(first.lay)
    expect(shown()).toEqual({ laid: NONE, laying: true })
    await first.come(['a'])
    expect(shown()).toEqual({ laid: ['a'], laying: false })
    await change(second.lay)
    expect(shown()).toEqual({ laid: ['a'], laying: true })
    await second.come(['b'])
    expect(shown()).toEqual({ laid: ['b'], laying: false })
  })

  it('takes only the lines for the newest work', async () => {
    const { change, shown } = started()
    const [first, second] = [later(), later()]
    await change(first.lay)
    await change(second.lay)
    await first.come(['a'])
    expect(shown()).toEqual({ laid: NONE, laying: true })
    await second.come(['b'])
    expect(shown()).toEqual({ laid: ['b'], laying: false })
  })

  it('shows lines it has at once, and never says that it lays them', async () => {
    const { change, shown, said } = started()
    await change(() => ['a'])
    expect(shown()).toEqual({ laid: ['a'], laying: false })
    expect(said).toEqual([])
  })

  it('tells work a newer one took over that nobody waits for it', async () => {
    const { change } = started()
    const wanted: (() => boolean)[] = []
    const lay = (still: () => boolean) => (wanted.push(still), later().lay())
    await change(lay)
    expect(wanted.map((still) => still())).toEqual([true])
    await change(lay)
    expect(wanted.map((still) => still())).toEqual([false, true])
    await change(undefined)
    expect(wanted.map((still) => still())).toEqual([false, false])
  })

  it('has no lines where they cannot be laid, and says why', async () => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { change, shown } = started()
    await change(() => ['a'])
    const broken = later()
    await change(broken.lay)
    await broken.fail()
    expect(shown()).toEqual({ laid: NONE, laying: false })
    expect(warned).toHaveBeenCalledOnce()
  })

  it('keeps the lines it has and stops saying so where the newest ask is given up', async () => {
    const { change, shown } = started()
    await change(() => ['a'])
    const givenUp = later()
    await change(givenUp.lay)
    expect(shown().laying).toBe(true)
    await givenUp.come(undefined)
    expect(shown()).toEqual({ laid: ['a'], laying: false })
  })

  it('stops saying so once there is nothing to lay', async () => {
    const { change, shown } = started()
    await change(later().lay)
    await change(undefined)
    expect(shown().laying).toBe(false)
  })
})
