// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { onClose, onMessage, roomOf } from '../rooms'
import type { Effect, IceServer, Seat } from '../rooms'

// The rooms of shared sessions (J19) are this file's in the Worker and the dev server, and the
// server's own in the app with a server (apps/server, internal/rooms): one app works with both,
// so both must do the same. The scenarios are the ones the server's tests play through its
// WebSockets (apps/server/internal/api/testdata/rooms.json); here they are played on rooms.ts
// with sockets in memory, as `signal.vite.ts` and the Worker keep them. Here a socket's id is
// its name, and nothing is heard that the scenario does not say.

type Event = Record<string, unknown> | { text: string } | 'closed'
type Step =
  | { open: string }
  | { say: string; message?: unknown; text?: string }
  | { leave: string }
  | { hear: Record<string, Event[]> }
type Scenarios = { secret: string; ice: IceServer[]; scenarios: { name: string; steps: Step[] }[] }

const file = JSON.parse(readFileSync(new URL('../../../../server/internal/api/testdata/rooms.json', import.meta.url), 'utf8')) as Scenarios

/** A room with sockets in memory: what each was told, in order, and whether it was closed. */
function meetingPoint(room: string) {
  const seats = new Map<string, Seat>()
  const heard = new Map<string, Event[]>()
  const tell = (id: string, event: Event) => heard.get(id)?.push(event)

  function apply(effects: Effect[]) {
    for (const effect of effects) {
      const id = effect.do === 'send' ? effect.to : effect.id
      const seat = seats.get(id)
      if (!seat) continue
      if (effect.do === 'send') tell(id, JSON.parse(JSON.stringify(effect.message)) as Event)
      else if (effect.do === 'seat') seats.set(id, { ...seat, role: effect.role })
      else {
        tell(id, 'closed')
        left(id)
      }
    }
  }
  function left(id: string) {
    const gone = seats.get(id)
    if (!gone) return
    seats.delete(id)
    apply(onClose([...seats.values()], gone))
  }
  return {
    heard,
    open(id: string) {
      seats.set(id, { id })
      heard.set(id, [])
    },
    async say(id: string, text: string) {
      // The Worker answers "ping" by itself, as the dev server does.
      if (text === 'ping') return tell(id, { text: 'pong' })
      const from = seats.get(id)
      if (from) apply(await onMessage(room, [...seats.values()], from, text, async () => file.ice))
    },
    left,
  }
}

describe('a room of the meeting point', () => {
  it.each(file.scenarios.map((scenario) => [scenario.name, scenario] as const))('plays as on the server: %s', async (_, { steps }) => {
    const room = await roomOf(file.secret)
    const point = meetingPoint(room)
    const fill = (value: unknown): unknown =>
      JSON.parse(JSON.stringify(value), (_key, found: unknown) =>
        found === '$secret' ? file.secret : found === '$room' ? room : found === '$ice' ? file.ice : typeof found === 'string' && found.startsWith('$') ? found.slice(1) : found,
      )
    for (const step of steps) {
      if ('open' in step) point.open(step.open)
      else if ('say' in step) await point.say(step.say, step.text ?? JSON.stringify(fill(step.message)))
      else if ('leave' in step) point.left(step.leave)
      else {
        // Each socket was told what the scenario says, and nothing else.
        const told = Object.fromEntries([...point.heard].map(([id, events]) => [id, events.splice(0)]))
        const want = Object.fromEntries([...point.heard.keys()].map((id) => [id, fill(step.hear[id] ?? [])]))
        expect(told).toEqual(want)
      }
    }
  })
})
