import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, cardSize, emptyWorkspace, findViewInside, importDiagram, setViewNotation, validateWorkspace } from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { View, Workspace } from '../../index'

// A part drawn inside its owner's card on one interconnection view (SysML 4/10's gaps): where a
// view shows a part and a part of it, the owner is a container around what of it the view shows,
// as SysML's interconnection view draws it, laid out as on the view inside the owner.

const RIG = `part def Rig {
    part tank {
        out port fuelOut;
    }
    part powertrain {
        in port fuelIn;
        part engine {
            in port inlet;
        }
        part gearbox;
    }
    connect tank.fuelOut to powertrain.engine.inlet;
}
`

/** The text imported onto a view as the app does it. */
function imported(text: string, notation?: 'sysmlInterconnection'): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  const start = notation === undefined ? emptyWorkspace() : setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, notation)
  return applyEvent(start, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: pick(true), inside: pick(false) } as never)
}

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id
const box = (view: View, id: string) => ({ ...view.positions[id]!, ...cardSize(view, id) })
const within = (inner: { x: number; y: number; width: number; height: number }, outer: { x: number; y: number; width: number; height: number }) =>
  inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height

describe('a part inside its owner on one interconnection view', () => {
  it('is drawn in its owner\'s card when the view shows both: the owner a container around it, laid out as inside the owner', () => {
    let ws = imported(RIG, 'sysmlInterconnection')
    const rig = findViewInside(ws, idOf(ws, 'Rig'))!.id
    const inner = findViewInside(ws, idOf(ws, 'powertrain'))
    // The engine put on the Rig's view, where the powertrain is.
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'engine') })
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'gearbox') })
    expect(() => validateWorkspace(ws)).not.toThrow()
    const view = ws.views.find((one) => one.id === rig)!
    const [power, engine, gearbox, inlet, fuelIn] = ['powertrain', 'engine', 'gearbox', 'inlet', 'fuelIn'].map((name) => box(view, idOf(ws, name)))
    expect(within(engine!, power!)).toBe(true)
    expect(within(gearbox!, power!)).toBe(true)
    // The engine's port comes with it, on its border, inside the container too.
    expect(within(inlet!, power!)).toBe(true)
    // As they stand inside the powertrain: the gearbox where it is from the engine there.
    const there = (name: string) => inner === undefined ? undefined : findViewInside(ws, idOf(ws, 'powertrain'))!.positions[idOf(ws, name)]
    if (there('engine') !== undefined && there('gearbox') !== undefined) {
      expect(gearbox!.x - engine!.x).toBe(there('gearbox')!.x - there('engine')!.x)
      expect(gearbox!.y - engine!.y).toBe(there('gearbox')!.y - there('engine')!.y)
    }
    // The powertrain's own port stays on its border, grown.
    const onBorder = Math.abs(fuelIn!.x + fuelIn!.width / 2 - power!.x) < 1 || Math.abs(fuelIn!.x + fuelIn!.width / 2 - (power!.x + power!.width)) < 1 || Math.abs(fuelIn!.y + fuelIn!.height / 2 - power!.y) < 1 || Math.abs(fuelIn!.y + fuelIn!.height / 2 - (power!.y + power!.height)) < 1
    expect(onBorder).toBe(true)
    // The line to the engine's port runs to it now, not to the powertrain's card.
    expect(view.connections).toHaveLength(1)
  })

  it('puts what the container grew over below it, with its ports', () => {
    // The parts stacked: the powertrain over the wheels, which it grows over when its engine and gearbox come.
    let ws = imported(RIG.replace('    connect tank', '    part wheels {\n        port hub;\n    }\n    connect tank'), 'sysmlInterconnection')
    const rig = findViewInside(ws, idOf(ws, 'Rig'))!.id
    const power = box(ws.views.find((one) => one.id === rig)!, idOf(ws, 'powertrain'))
    ws = applyEvent(ws, { type: 'objectsMoved', view: rig, moves: [{ object: idOf(ws, 'wheels'), to: { x: power.x, y: power.y + power.height + 40 } }] })
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'engine') })
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'gearbox') })
    const view = ws.views.find((one) => one.id === rig)!
    const [container, wheels, hub] = ['powertrain', 'wheels', 'hub'].map((name) => box(view, idOf(ws, name)))
    expect(wheels!.y).toBeGreaterThanOrEqual(container!.y + container!.height + 40)
    // Its port went with it: on its border still.
    expect(hub!.y + hub!.height / 2).toBeGreaterThanOrEqual(wheels!.y - 1)
    expect(hub!.y + hub!.height / 2).toBeLessThanOrEqual(wheels!.y + wheels!.height + 1)
  })

  it('moves what is inside the container with it, and grows the container around a part moved in it', () => {
    let ws = imported(RIG, 'sysmlInterconnection')
    const rig = findViewInside(ws, idOf(ws, 'Rig'))!.id
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'engine') })
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'gearbox') })
    const before = ws.views.find((one) => one.id === rig)!
    const [power, engine] = [box(before, idOf(ws, 'powertrain')), box(before, idOf(ws, 'engine'))]
    ws = applyEvent(ws, { type: 'objectsMoved', view: rig, moves: [{ object: idOf(ws, 'powertrain'), to: { x: power.x + 300, y: power.y + 40 } }] })
    const moved = ws.views.find((one) => one.id === rig)!
    expect(box(moved, idOf(ws, 'engine'))).toMatchObject({ x: engine.x + 300, y: engine.y + 40 })
    expect(box(moved, idOf(ws, 'powertrain'))).toMatchObject({ x: power.x + 300, y: power.y + 40, width: power.width, height: power.height })
    expect(box(moved, idOf(ws, 'gearbox'))).toMatchObject({ x: box(before, idOf(ws, 'gearbox')).x + 300 })
    // The engine moved down in it, the gearbox staying: the container grows to hold it.
    const at = box(moved, idOf(ws, 'engine'))
    ws = applyEvent(ws, { type: 'objectsMoved', view: rig, moves: [{ object: idOf(ws, 'engine'), to: { x: at.x, y: at.y + 400 } }] })
    const grown = ws.views.find((one) => one.id === rig)!
    expect(within(box(grown, idOf(ws, 'engine')), box(grown, idOf(ws, 'powertrain')))).toBe(true)
    expect(box(grown, idOf(ws, 'powertrain')).height).toBeGreaterThanOrEqual(power.height + 400)
  })

  it('leaves a general view as it is: there the part is a card beside its owner', () => {
    let ws = imported(RIG)
    const rig = findViewInside(ws, idOf(ws, 'Rig'))!.id
    const power = box(ws.views.find((one) => one.id === rig)!, idOf(ws, 'powertrain'))
    ws = applyEvent(ws, { type: 'objectPlaced', view: rig, object: idOf(ws, 'engine') })
    expect(box(ws.views.find((one) => one.id === rig)!, idOf(ws, 'powertrain'))).toEqual(power)
  })
})
