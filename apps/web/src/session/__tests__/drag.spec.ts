import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace, ensureViewInside, groupCards, openView } from '@drillgram/model'
import type { Point, Workspace, WorkspaceEvent } from '@drillgram/model'
import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import { frameLinesOf } from '../../scene/frameLines'
import { interactionLaidOf, timingLaidOf } from '../../scene/layouts'
import { viewPartsOf } from '../../scene/scene'
import { draggedCards, droppedCards, linedUp, notesAlong, resizing, sameSizes } from '../drag'
import { landingPlace } from '../landing'
import type { LandingContext } from '../landing'

// What a drag shows and what letting go makes (#119, J23, J26, J27, J68, J69, J77, J96).

let engine: LayoutEngine
beforeAll(async () => {
  engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
})

const labelSize = (text: string) => ({ width: text.length * 7, height: 20 })

/** The view as the editor has it, its cards where they stand. */
function dragging(ws: Workspace, viewId = ROOT_VIEW_ID): LandingContext {
  const workspace = openView(ws, viewId)
  const parts = viewPartsOf(workspace, viewId, { reader: { hidden: new Set(), notesHidden: false }, labelSize, routes: new Map(), frameRoutes: new Map(), decisions: new Map(), iconTitle: (name) => name })
  const names = parts.cards.map(({ id, data }) => ({ id, data }))
  return { opened: { workspace, view: parts.view }, lines: parts.lines, frameLines: frameLinesOf(workspace, viewId, names, parts.lines), boundary: parts.frame, enclosure: parts.enclosure, labelSize, engine }
}

/** Some boxes on the Overview, each at its place. */
function boxes(places: Record<string, Point>, notes: readonly string[] = []): Workspace {
  let ws = emptyWorkspace()
  for (const name of Object.keys(places)) ws = addObject(ws, ROOT_VIEW_ID, 'box', name, notes.includes(name) ? { shape: 'stickyNote' } : {})
  return { ...ws, views: ws.views.map((view) => ({ ...view, positions: { ...places } })) }
}
const placesOf = (ws: Workspace, viewId = ROOT_VIEW_ID) => ws.views.find((view) => view.id === viewId)!.positions
const letGo = (ws: Workspace, event?: WorkspaceEvent) => placesOf(event ? applyEvent(ws, event) : ws)

describe('a card dragged by itself', () => {
  it('lands on the grid where there is room, and beside a card it is held over', () => {
    const ws = boxes({ Shop: { x: 0, y: 0 }, Billing: { x: 600, y: 0 } })
    const ctx = dragging(ws)
    expect(draggedCards(ctx, 'Billing', [{ id: 'Billing', at: { x: 613, y: 209 } }])).toEqual({ one: { id: 'Billing', place: { x: 620, y: 200 } } })
    const { one } = draggedCards(ctx, 'Billing', [{ id: 'Billing', at: { x: 20, y: 20 } }])!
    expect(one!.place.x >= 240 || one!.place.y >= 140 || one!.place.x <= -240 || one!.place.y <= -140).toBe(true)
    // Let go there, it is where the preview was, as one change.
    const { event } = droppedCards(ctx, [{ id: 'Billing', at: { x: 20, y: 20 } }])
    expect(event).toEqual({ type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'Billing', to: one!.place }] })
    expect(letGo(ws, event).Billing).toEqual(one!.place)
  })

  it('stays where the hand has it while there is no engine', () => {
    const ctx = { ...dragging(boxes({ Shop: { x: 0, y: 0 } })), engine: undefined }
    expect(landingPlace(ctx, 'Shop', { x: 33.4, y: 0.5 })).toEqual({ x: 33, y: 1 })
  })

  it('finds the place beside another card where a line of the view ends at a port, too', () => {
    let ws = boxes({ Shop: { x: 0, y: 0 }, Billing: { x: 600, y: 0 }, Bank: { x: 1200, y: 0 } })
    ws = applyEvent(ws, { type: 'portAdded', view: ROOT_VIEW_ID, object: 'Shop', name: 'orders', at: { x: 210, y: 50 } } as WorkspaceEvent)
    const port = ws.model.objects.at(-1)!.id
    ws = applyEvent(ws, { type: 'connected', view: ROOT_VIEW_ID, from: port, to: 'Bank', label: 'Pays with' } as WorkspaceEvent)
    const said = vi.spyOn(console, 'warn')
    const at = { x: 20, y: 20 }
    const { x, y } = landingPlace(dragging(ws), 'Billing', at)
    expect(x >= 240 || y >= 140 || x <= -240 || y <= -140).toBe(true)
    // The line keeps the room for its words: it runs from the card the port is on.
    const plain = applyEvent(boxes({ Shop: { x: 0, y: 0 }, Billing: { x: 600, y: 0 }, Bank: { x: 1200, y: 0 } }), { type: 'connected', view: ROOT_VIEW_ID, from: 'Shop', to: 'Bank', label: 'Pays with' } as WorkspaceEvent)
    for (const wanted of [{ x: 260, y: 0 }, { x: 260, y: 100 }]) expect(landingPlace(dragging(ws), 'Bank', wanted)).toEqual(landingPlace(dragging(plain), 'Bank', wanted))
    expect(said).not.toHaveBeenCalled()
  })

  it('does not come into the frame of a group it is not in', () => {
    let ws = boxes({ A: { x: 0, y: 0 }, B: { x: 700, y: 0 }, C: { x: 1400, y: 0 } })
    ws = groupCards(ws, ROOT_VIEW_ID, ['A', 'B'], 'Zone')
    // There is room between the two, in their frame.
    const place = landingPlace(dragging(ws), 'C', { x: 350, y: 0 })
    expect(place.y >= 154 || place.y <= -180).toBe(true)
  })

  it('from outside the frame of the opened box lands clear of that frame, whatever is free in it', () => {
    let ws = boxes({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } })
    ws = ensureViewInside(ws, 'Shop')
    for (const name of ['Web', 'Orders']) ws = addObject(ws, 'inside-Shop', 'box', name)
    ws = applyEvent(ws, { type: 'connected', view: 'inside-Shop', from: 'Web', to: 'Bank', label: 'Pays with' } as WorkspaceEvent)
    ws = openView(ws, 'inside-Shop')
    ws = { ...ws, views: ws.views.map((view) => (view.id === 'inside-Shop' ? { ...view, positions: { Web: { x: 0, y: 0 }, Orders: { x: 800, y: 0 }, Bank: { x: 1600, y: 0 } } } : view)) }
    const place = landingPlace(dragging(ws, 'inside-Shop'), 'Bank', { x: 400, y: 0 })
    expect(place.y >= 160 || place.y + 120 <= -72 || place.x >= 1060 || place.x + 220 <= -40).toBe(true)
  })
})

describe('a card with no place near', () => {
  it('goes back without the whole model gone through at each of the places tried', () => {
    // A card right under the frame is in its way wherever the part goes: every place is tried.
    let ws = boxes({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } })
    ws = ensureViewInside(ws, 'Shop')
    const inside = ws.views.at(-1)!.id
    for (const name of ['Cart', 'Prices']) ws = addObject(ws, inside, 'component', name)
    ws = { ...ws, views: ws.views.map((view) => (view.id === inside ? { ...view, positions: { Cart: { x: 0, y: 0 }, Prices: { x: 400, y: 0 }, Bank: { x: 0, y: 110 } } } : view)) }
    const ctx = dragging(ws, inside)
    const { objects } = ctx.opened.workspace.model
    let asked = 0
    const model = { ...ctx.opened.workspace.model }
    Object.defineProperty(model, 'objects', { enumerable: true, get: () => ((asked += 1), objects) })
    const opened = { ...ctx.opened, workspace: { ...ctx.opened.workspace, model } }
    expect(landingPlace({ ...ctx, opened }, 'Prices', { x: 800, y: 400 })).toEqual({ x: 400, y: 0 })
    expect(asked).toBeLessThan(200)
  })
})

describe('several cards dragged together', () => {
  const zone = () => groupCards(boxes({ A: { x: 0, y: 0 }, B: { x: 0, y: 300 }, C: { x: 700, y: 0 }, D: { x: 700, y: 1200 } }), ROOT_VIEW_ID, ['A', 'B'], 'Zone')

  it('are one change, and each shows where the hand has it', () => {
    const ctx = dragging(boxes({ A: { x: 0, y: 0 }, B: { x: 0, y: 300 }, C: { x: 700, y: 0 } }))
    const held = [
      { id: 'A', at: { x: 40, y: 700 } },
      { id: 'B', at: { x: 40, y: 1000 } },
    ]
    expect(draggedCards(ctx, 'B', held)).toEqual({ several: [{ id: 'A', place: { x: 40, y: 700 } }, { id: 'B', place: { x: 40, y: 1000 } }] })
    expect(droppedCards(ctx, held)).toEqual({ event: { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'A', to: { x: 40, y: 700 } }, { object: 'B', to: { x: 40, y: 1000 } }] } })
  })

  it('stay where they were, and say so, where a frame would run over a card that is not in it', () => {
    // B goes past C, and the frame with it: over C.
    const said = droppedCards(dragging(zone()), [
      { id: 'B', at: { x: 1400, y: 0 } },
      { id: 'D', at: { x: 700, y: 1500 } },
    ])
    expect(said).toEqual({ refused: 'A frame would run over a card that is not in it there, so the cards stay where they were.' })
  })
})

describe('a sticky note', () => {
  it('sticks on the card under its middle when it is let go, right there on the grid', () => {
    const ctx = dragging(boxes({ Shop: { x: 0, y: 0 }, Idea: { x: 600, y: 0 } }, ['Idea']))
    const at = { x: 7, y: -31 }
    expect(draggedCards(ctx, 'Idea', [{ id: 'Idea', at }])).toEqual({ one: { id: 'Idea', place: { x: 0, y: -40 } }, over: 'Shop' })
    expect(droppedCards(ctx, [{ id: 'Idea', at }])).toEqual({ event: { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Idea', object: 'Shop', to: { x: 0, y: -40 } } })
  })

  it('that is stuck goes along with its card, and stays stuck when it is moved itself', () => {
    let ws = boxes({ Shop: { x: 0, y: 0 }, Idea: { x: 100, y: 50 } }, ['Idea'])
    ws = applyEvent(ws, { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Idea', object: 'Shop' } as WorkspaceEvent)
    const ctx = dragging(ws)
    expect(notesAlong(ctx.opened.view, [{ id: 'Shop', at: { x: 20, y: 40 } }])).toEqual(new Map([['Idea', { x: 120, y: 90 }]]))
    expect(notesAlong(ctx.opened.view, [{ id: 'Shop', at: { x: 20, y: 40 } }, { id: 'Idea', at: { x: 0, y: 0 } }])).toEqual(new Map())
    expect(droppedCards(ctx, [{ id: 'Idea', at: { x: 61, y: 1 } }])).toEqual({ event: { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'Idea', to: { x: 60, y: 0 } }] } })
  })
})

describe('a lifeline', () => {
  /** A sequence or a timing diagram of three lifelines. */
  const drawn = (notation: 'umlSequence' | 'umlTiming') => {
    let ws = boxes({ A: { x: 0, y: 0 }, B: { x: 300, y: 0 }, C: { x: 600, y: 0 } })
    ws = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Talk', notation } as WorkspaceEvent)
    const { id } = ws.views.at(-1)!
    for (const object of ['A', 'B', 'C']) ws = applyEvent(ws, { type: 'objectPlaced', view: id, object } as WorkspaceEvent)
    return { ws, id }
  }

  it('takes the column or the row it is let go nearest to, and shows no place while it is held', () => {
    for (const notation of ['umlSequence', 'umlTiming'] as const) {
      const { ws, id } = drawn(notation)
      const ctx = dragging(ws, id)
      const laid = { interaction: interactionLaidOf(ctx.opened.workspace, id, labelSize), timing: timingLaidOf(ctx.opened.workspace, id, labelSize) }
      const far = [{ id: 'A', at: { x: 5000, y: 5000 } }]
      expect(draggedCards(ctx, 'A', far)).toBeUndefined()
      expect(droppedCards(ctx, far, laid)).toEqual({ event: { type: 'lifelineMoved', view: id, object: 'A', position: 2 } })
      expect(droppedCards(ctx, [{ id: 'A', at: { x: -5000, y: -5000 } }], laid)).toEqual({})
      expect(droppedCards(ctx, [...far, { id: 'B', at: { x: 0, y: 0 } }], laid)).toEqual({})
    }
  })
})

describe('what is shown in line', () => {
  it('is said once for cards dragged together, against those that stay', () => {
    const { view } = dragging(boxes({ A: { x: 0, y: 0 }, B: { x: 300, y: 0 }, C: { x: 600, y: 0 }, D: { x: 0, y: 500 } })).opened
    expect(linedUp(view, [{ id: 'C', place: { x: 600, y: 0 } }])).toEqual({
      guides: [{ upright: false, at: 60, from: 0, to: 820 }],
      gaps: [
        { upright: false, at: 60, from: 220, to: 300 },
        { upright: false, at: 60, from: 520, to: 600 },
      ],
    })
    expect(linedUp(view, [{ id: 'A', place: { x: 0, y: 0 } }, { id: 'D', place: { x: 0, y: 500 } }]).guides).toHaveLength(1)
    expect(linedUp(view, [])).toEqual({ guides: [], gaps: [] })
  })

  it('is a size that has changed since the card was taken hold of, the same as that of a card nearby', () => {
    const { opened } = dragging(boxes({ A: { x: 0, y: 0 }, B: { x: 300, y: 0 }, Idea: { x: 600, y: 0 } }, ['Idea']))
    const box = { x: 0, y: 0, width: 260, height: 120 }
    const pulled = resizing(opened.view, 'A', box)
    expect(pulled).toEqual({ id: 'A', box, width: true, height: false })
    expect(sameSizes(opened, pulled)).toEqual([])
    // Back at the width it had, which is that of B: said. The height was never touched.
    const back = resizing(opened.view, 'A', { ...box, width: 220 }, pulled)
    expect(back.width).toBe(true)
    expect(sameSizes(opened, back)).toHaveLength(2)
    expect(resizing(opened.view, 'B', { ...box, width: 220 }, pulled).width).toBe(false)
    expect(sameSizes(opened, resizing(opened.view, 'Idea', { x: 600, y: 0, width: 220, height: 120 }))).toEqual([])
  })
})
