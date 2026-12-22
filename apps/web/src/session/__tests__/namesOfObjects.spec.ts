import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'
import { loadLayoutEngine } from 'tidy-layout'
import { CARD, ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { runAgentTool } from '../../lib/agentEditor'
import { parseAgentTool } from '../../lib/agentTools'
import { cardsOfView } from '../../scene/cards'
import { linesOfView } from '../../scene/lines'
import { routeRequestOfView } from '../../scene/routes'
import { sceneOfView } from '../../scene/scene'
import { sessionEditor } from '../editor'
import { memoryStore } from '../memoryStore'
import { fitsAt, placeForSize } from '../places'
import { openSession } from '../session'

// A class may be called `toString`, a container `constructor`: names every object of JavaScript
// has, and an id is made of a name. What the app draws and does of such a card is what it does of
// any other: each is held against its twin, the same but for a name nothing has (as the model's
// namesOfObjects.spec.ts does). `__proto__` is the id only of a card of a file.

const twinOf = (name: string) => `${name.slice(0, -1)}q`
const view = ROOT_VIEW_ID
const labelSize = (text: string) => ({ width: text.length * 7 + 12, height: 22 })
const engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))

/** `Qbox` between two cards, one with a note stuck on it, so that the view has a record of what is stuck. */
const start = ([
  { type: 'objectAdded', view, kind: 'softwareSystem', name: 'Left', at: { x: 0, y: 0 } },
  { type: 'objectAdded', view, kind: 'softwareSystem', name: 'Qbox', at: { x: 320, y: 0 } },
  { type: 'objectAdded', view, kind: 'softwareSystem', name: 'Right', at: { x: 640, y: 0 } },
  { type: 'objectAdded', view, kind: 'softwareSystem', name: 'Note', at: { x: 0, y: 400 }, details: { shape: 'stickyNote' } },
  { type: 'noteAttached', view, note: 'Note', object: 'Right' },
  { type: 'connected', view, from: 'Left', to: 'Right', label: 'Pays' },
  { type: 'connected', view, from: 'Qbox', to: 'Right', label: 'Asks' },
] as WorkspaceEvent[]).reduce(applyEvent, emptyWorkspace())
const named = (ws: Workspace, name: string) => JSON.parse(JSON.stringify(ws).replaceAll('Qbox', name)) as Workspace

async function alike(make: (ws: Workspace, id: string) => unknown): Promise<void> {
  for (const name of Object.getOwnPropertyNames(Object.prototype)) {
    const said = async (id: string) => JSON.stringify([await make(named(start, id), id)], (_, one: unknown) => (typeof one === 'function' ? 'a function' : one instanceof Map ? [...one] : one)).replaceAll(twinOf(name), name)
    expect(await said(name), name).toBe(await said(twinOf(name)))
  }
}

it('a card is drawn as any other: free, where it stands, its lines around the others', async () => {
  const reader = { hidden: new Set<string>(), notesHidden: false }
  await alike((ws) => cardsOfView(ws, view, reader, {}, false))
  // As on a sequence or a timing diagram whose layout does not place it.
  await alike((ws) => cardsOfView(ws, view, reader, { sequence: { Left: { x: 5, y: 5 } }, interaction: {}, timing: {} } as never, false))
  await alike((ws) => routeRequestOfView(ws, view, linesOfView(ws, view, new Set()), { labelSize, textWidth: (text: string) => text.length * 7 } as never))
  await alike((ws) => sceneOfView(ws, view, { reader, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name) => name }))
})

it('a card is in the way as any other, has places free or not, and none on a view it is not on', async () => {
  await alike((workspace, id) => {
    const opened = { workspace, view: workspace.views.find((one) => one.id === view)! }
    const empty = { workspace, view: emptyWorkspace().views[0]! }
    const large = { width: CARD.width + 60, height: CARD.height + 40 }
    return [placeForSize(opened, engine, id, large), placeForSize(empty, engine, id, large), fitsAt(opened, id, large), fitsAt(empty, id, large)]
  })
})

it('an agent arranges, moves, copies and reads it as any other, and is told that it is stuck on nothing', async () => {
  await alike(async (ws, id) => {
    const store = memoryStore(ws)
    const editor = sessionEditor(openSession(store), { cardRoom: () => CARD, labelSize, engine: () => engine })
    const answers: unknown[] = []
    for (const [name, args] of [
      ['detach_note', { note_id: id }],
      ['move_boxes', { moves: [{ box_id: id, x: 20, y: 0 }] }],
      ['move_boxes', { moves: [{ box_id: id, x: 320, y: 200 }] }],
      ['arrange_diagram', {}],
      ['duplicate_boxes', { box_ids: [id] }],
      ['read_diagram', {}],
    ] as const) {
      const answer = await parseAgentTool({ name, args }).then((tool) => runAgentTool(tool, editor, new AbortController().signal)).catch((failure: unknown) => String(failure))
      answers.push(answer)
    }
    return [answers, store.workspace.value]
  })
})
