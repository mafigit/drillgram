import { expect, it, vi } from 'vitest'
import { PartNotLoaded } from '../../lib/partArriving'
import { GuestUnsent } from '../../collab/unsent'
import { openSharedStore } from '../useWorkspaceStore'

// Who opens a link (J19) joins once what joins has come, and not when they left the page before that.

const site = vi.hoisted(() => ({ part: undefined as unknown as Promise<unknown>, joined: [] as unknown[][] }))
vi.mock('../../collab/sharingArriving', () => ({ linkSharing: () => site.part, hostSharingLater: () => {} }))
vi.mock('../../lib/core', async (original) => ({ ...(await original<object>()), coreThere: async () => {} }))

const opening = (left: () => boolean) => openSharedStore('room', 'key', 'Ben', () => {}, () => {}, new GuestUnsent(), left)
const joinSharing = async (...how: unknown[]) => {
  site.joined.push(how.slice(0, 3))
  throw new Error('far enough')
}

it('joins nobody who left while what joins was on its way', async () => {
  let left = false
  let come!: (part: unknown) => void
  site.part = new Promise((resolve) => (come = resolve))
  const opened = opening(() => left)
  left = true
  come({ joinSharing })
  expect(await opened).toBeUndefined()
  expect(site.joined).toEqual([])

  await expect(opening(() => false)).rejects.toThrow('far enough')
  expect(site.joined).toEqual([['room', 'key', 'Ben']])
})

it('says that what joins did not come, and nobody was joined', async () => {
  site.joined = []
  site.part = Promise.reject(new PartNotLoaded(false))
  await expect(opening(() => false)).rejects.toBeInstanceOf(PartNotLoaded)
  expect(site.joined).toEqual([])
})
