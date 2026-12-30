import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LogServer } from '../../lib/workspaceLog'
import { PartNotLoaded } from '../../lib/partArriving'
import type { HostSharing } from '../shown'
import { hostSharingLater } from '../sharingArriving'

// The one who shares a workspace under a link (J19) while what shares it is still on its way: it comes with the
// first press on "Start sharing". What it does once it is there is sharing.spec.ts.

/** The part, which a test lets come or fail; and what was asked of it. */
const site = vi.hoisted(() => ({ waits: [] as { come: () => void; fail: (why: unknown) => void }[], asked: [] as string[] }))
vi.mock('../../lib/partArriving', async (original) => ({
  ...(await original<object>()),
  part: () => () =>
    new Promise((resolve, reject) => {
      const hostSharing = (_: unknown, state: Pick<HostSharing, 'state'>) => ({
        async start(name: string) {
          site.asked.push(`start ${name}`)
          state.state.value = 'on'
        },
        stop: () => void ((state.state.value = 'off'), site.asked.push('stop')),
        moved: (head: number) => void site.asked.push(`moved ${head}`),
        point: () => void site.asked.push('point'),
      })
      site.waits.push({ come: () => resolve({ hostSharing }), fail: reject })
    }),
}))

let sharing: HostSharing
beforeEach(() => {
  Object.assign(site, { waits: [], asked: [] })
  sharing = hostSharingLater({ server: {} as LogServer, workspace: () => 'Bookshop', pull: () => {} })
})

describe('sharing whose part comes when it is asked for', () => {
  it('asks for it with the first press, is starting at once, and shares when it is there', async () => {
    expect(site.waits).toHaveLength(0)
    const started = sharing.start('Ada')
    expect(sharing.state.value).toBe('starting')
    // A second press while it comes is the same one.
    await sharing.start('Ada')
    expect(site.waits).toHaveLength(1)
    site.waits[0]!.come()
    await started
    expect(sharing.state.value).toBe('on')
    expect(site.asked).toEqual(['start Ada'])
  })

  it('says that it did not come, is off again, and the next press shares', async () => {
    const started = sharing.start('Ada')
    const why = new PartNotLoaded(false)
    site.waits[0]!.fail(why)
    await expect(started).rejects.toBe(why)
    expect(sharing.state.value).toBe('off')
    const again = sharing.start('Ada')
    expect(sharing.state.value).toBe('starting')
    site.waits[1]!.come()
    await again
    expect(sharing.state.value).toBe('on')
  })

  it.each(['come', 'fail'] as const)('shares nothing and says nothing when the workspace is left before that: it does %s', async (does) => {
    const started = sharing.start('Ada')
    sharing.stop()
    expect(sharing.state.value).toBe('off')
    site.waits[0]![does](new PartNotLoaded(false))
    await started
    expect(sharing.state.value).toBe('off')
    expect(site.asked).toEqual([])
  })

  it('shares once when it is started again after a stop, whichever comes first', async () => {
    const first = sharing.start('Ada')
    sharing.stop()
    const second = sharing.start('Ida')
    site.waits[0]!.come()
    await first
    expect(sharing.state.value).toBe('starting')
    site.waits[1]!.come()
    await second
    expect(site.asked).toEqual(['start Ida'])
    expect(sharing.state.value).toBe('on')
  })

  it('passes on what goes on in the workspace once somebody can be there', async () => {
    sharing.moved(1)
    sharing.point({ view: 'landscape', x: 1, y: 1 })
    const started = sharing.start('Ada')
    sharing.moved(2)
    site.waits[0]!.come()
    await started
    sharing.moved(3)
    sharing.point({ view: 'landscape', x: 1, y: 1 })
    sharing.stop()
    expect(site.asked).toEqual(['start Ada', 'moved 3', 'point', 'stop'])
  })
})
