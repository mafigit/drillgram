// apps/web's own specs of working together, every case as it is, on the core (#120): the browsers
// of a room by account (`Mesh`), a session by a link (`HostSession`, `GuestSession`), the room for
// the handshake with the scenarios the server's tests play too (rooms.json), the selections shown
// and the name. Where those files take a function from its module, they are given the core's.
// `frames.spec.ts` and `relay.spec.ts` test parts the core does not give out by themselves: its own
// tests (src/room/way.rs) and room.spec.ts hold those.
import { readFile } from 'node:fs/promises'
import { describe, vi } from 'vitest'
import { Stored } from './sideBySide'

const loaded = async () => (await import('../index')).loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))

vi.mock('../../../../apps/web/src/collab/mesh', async (original) => ({ ...(await original<object>()), Mesh: (await import('./roomClasses')).meshOn(await loaded()) }))
vi.mock('../../../../apps/web/src/collab/session', async (original) => {
  const [{ guestOn, hostOn }, { roomRules }, core] = [await import('./roomClasses'), await import('../room'), await loaded()]
  return { ...(await original<object>()), HostSession: hostOn(core), GuestSession: guestOn(core), tidyName: roomRules(core).tidyName }
})
vi.mock('../../../../apps/web/src/collab/selection', async () => {
  const { roomRules } = await import('../room')
  return { selectionsShown: roomRules(await loaded()).selectionsShown }
})
vi.mock('../../../../apps/web/src/collab/rooms', async (original) => {
  const [{ onClose, onMessage }, core] = [await import('../room'), await loaded()]
  type Heard = Parameters<typeof onMessage>
  type Left = Parameters<typeof onClose>
  return {
    ...(await original<object>()),
    onMessage: (room: Heard[1], seats: Heard[2], from: Heard[3], text: Heard[4], ice: Heard[5]) => onMessage(core, room, seats, from, text, ice),
    onClose: (seats: Left[1], gone: Left[2]) => onClose(core, seats, gone),
  }
})

vi.stubGlobal('localStorage', new Stored())
vi.stubGlobal('window', globalThis)

describe('mesh.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/mesh.spec')))
describe('session.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/session.spec')))
describe('selection.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/selection.spec')))
describe('rooms.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/rooms.spec')))
describe('roomScenarios.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/roomScenarios.spec')))
describe('name.spec.ts', async () => void (await import('../../../../apps/web/src/collab/__tests__/name.spec')))
