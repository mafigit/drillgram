import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
import { newCardPlace } from '../../components/canvas/cardPlace'
import { triedOn } from '../../lib/tried'
import { linesOfView } from '../../scene/lines'
import { attachedOf, cardsAround, linesAmong } from '../places'
import type { Opened } from '../places'

// Where a card that is dropped lands (#119): what is in its way, and the lines the engine is given
// with it. The engine refuses a line to a card it does not know, and the card then goes back.

/** A pump whose motor and rotor stand in its card, with a port on the motor, between a source and a sink. */
const PUMP = `part def Plant {
    part source {
        out port outlet;
    }
    part pump {
        part motor {
            in port inlet;
            part rotor;
        }
    }
    part sink;
    connect source.outlet to pump.motor.inlet;
    connect pump.motor.rotor to sink;
    connect pump to sink;
}`

let engine: LayoutEngine
beforeAll(async () => {
  const here = dirname(fileURLToPath(new URL(import.meta.url, 'file:')))
  engine = await loadLayoutEngine(readFileSync(resolve(here, '../../../../../packages/layout/pkg/tidy_layout.wasm')))
})

/** The interconnection view inside the plant, every part on it. */
function plant(): { opened: Opened; id: (name: string) => string; name: (id: string) => string } {
  let ws: Workspace = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: 'landscape', diagram: readSysmlDiagram(PUMP).diagram })
  const id = (name: string) => ws.model.objects.find((object) => object.name === name)!.id
  const name = (of: string) => ws.model.objects.find((object) => object.id === of)?.name ?? of
  const view = `inside-${id('Plant')}`
  ws = openView(ws, view)
  for (const part of ['motor', 'rotor']) ws = applyEvent(ws, { type: 'objectPlaced', view, object: id(part) })
  // Opened with them on it, which brings their lines, as the editor does.
  ws = openView(ws, view)
  return { opened: { workspace: ws, view: ws.views.find((one) => one.id === view)! }, id, name }
}

describe('a card dropped on an interconnection view', () => {
  it('has the other cards in its way, not the parts in it nor what it stands in, nor a port', () => {
    const { opened, id, name } = plant()
    const around = (card: string) => cardsAround(opened, id(card)).map((one) => name(one.id)).sort()
    expect(around('pump')).toEqual(['pump', 'sink', 'source'])
    expect(around('motor')).toEqual(['motor', 'sink', 'source'])
    expect(around('sink')).toEqual(['motor', 'pump', 'rotor', 'sink', 'source'])
  })

  it('has its lines run to the cards that are there: a port’s to its box, a part’s to the container dropped', () => {
    const { opened, id, name } = plant()
    const lines = linesOfView(opened.workspace, opened.view.id, new Set())
    const among = (card: string) => {
      const ids = new Set(cardsAround(opened, id(card)).map((one) => one.id))
      return linesAmong(opened, lines, (one) => ids.has(one)).map((line) => `${name(line.from)} ${name(line.to)}`).sort()
    }
    expect(among('pump')).toEqual(['pump sink', 'pump sink', 'source pump'])
    // The motor's own port, and the rotor in it; the pump it stands in is not there.
    expect(among('motor')).toEqual(['motor sink', 'source motor'])
    expect(among('sink')).toEqual(['pump sink', 'rotor sink', 'source motor'])
  })

  it('lands right where it is let go a step aside, and beside a card it is let go on', () => {
    const { opened, id } = plant()
    const [pump, sink] = [id('pump'), id('sink')]
    // The pump with room on every side.
    const at = opened.view.positions[pump]!
    Object.assign(opened.view.positions, { [id('source')]: { x: at.x - 2000, y: at.y }, [sink]: { x: at.x + 2000, y: at.y } })
    const cards = cardsAround(opened, pump)
    const ids = new Set(cards.map((card) => card.id))
    const lines = linesOfView(opened.workspace, opened.view.id, new Set()).map(({ from, to }) => ({ from, to }))
    const drop = (wanted: { x: number; y: number }) => engine.snap({ cards, connections: linesAmong(opened, lines, (one) => ids.has(one)), moving: pump, wanted, cellSize: 20 })
    expect(drop({ x: at.x + 40, y: at.y })).toEqual({ x: Math.round((at.x + 40) / 20) * 20, y: Math.round(at.y / 20) * 20, ring: 0 })
    const [own, other] = [pump, sink].map((card) => cards.find((one) => one.id === card)!) as [(typeof cards)[number], (typeof cards)[number]]
    const beside = drop({ x: other.x, y: other.y })
    expect(beside.x).toBeGreaterThan(at.x + 500)
    const clear = beside.x + own.width <= other.x - 20 || beside.x >= other.x + other.width + 20 || beside.y + own.height <= other.y - 20 || beside.y >= other.y + other.height + 20
    expect(clear).toBe(true)
  })
})

describe('a card named as what every object of JavaScript has, beside a note stuck on another', () => {
  const EVENTS: WorkspaceEvent[] = [
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Here', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', at: { x: 0, y: 400 }, details: { shape: 'stickyNote' } },
    { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Note', object: 'Here' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'constructor', at: { x: 600, y: 0 } },
  ]
  const workspace = EVENTS.reduce(applyEvent, emptyWorkspace())
  const opened: Opened = { workspace, view: workspace.views.find((view) => view.id === ROOT_VIEW_ID)! }

  it('is stuck on nothing: it is in the way of others, and the next card goes beside it', () => {
    expect(Object.keys(opened.view.positions)).toContain('constructor')
    expect(['Here', 'Note', 'constructor'].filter(attachedOf(opened))).toEqual(['Note'])
    expect(cardsAround(opened, 'Here').map(({ id }) => id)).toEqual(['Here', 'constructor'])
    const seen = { selected: [], camera: { x: 100, y: 100, zoom: 0.5 }, room: { width: 1440, height: 850 }, panels: () => [], frames: [] }
    // A card is 220 wide, and the next one goes 100 further.
    const added: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'New' }
    expect(newCardPlace(opened, added, seen, (event, view) => triedOn(workspace, event, view))).toEqual({ at: { x: 920, y: 0 } })
    // One that the log would refuse has no place: the log says so when it is made.
    expect(newCardPlace(opened, added, seen, () => ({ changed: true }))).toEqual({})
  })
})
