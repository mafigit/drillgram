import { describe, expect, it } from 'vitest'
import {
  ROOT_VIEW_ID,
  addObject,
  connect,
  editObject,
  emptyWorkspace,
  ensureViewInside,
  findViewInside,
  importDiagram,
  renameObject,
  setViewNotation,
  sysmlDiagramOfView,
  sysmlFormat,
  validateWorkspace,
} from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { Workspace } from '../../index'

// The open view written as SysML v2 (SysML 3/10, J142): the boxes on it and all that is inside
// them, nested; each box where its view draws it; an imported text from its own text.

const SOURCE = `// Vehicles of our own.
package Vehicles {
    part def Vehicle {
        attribute mass : Real; // in kg
        part engine : Engine;
    }
    part def Engine;
    part def SportsCar :> Vehicle;
}
`

/** The text imported onto the Overview as the app does: the places of its layout, the rest where there is room. */
function imported(text: string): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
}

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id

describe('the open view as SysML v2', () => {
  it('writes an imported text back byte for byte while nothing was edited or moved, a layout it had kept too', () => {
    const ws = imported(SOURCE)
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))).toBe(SOURCE)

    // Moved: the layout of every view comes at its end, and reads back to the same places.
    const vehicles = idOf(ws, 'Vehicles')
    const moved: Workspace = { ...ws, views: ws.views.map((view) => (view.id === ROOT_VIEW_ID ? { ...view, positions: { ...view.positions, [vehicles]: { x: 300, y: 200 } } } : view)) }
    const laidOut = sysmlFormat.serialize(sysmlDiagramOfView(moved, ROOT_VIEW_ID))
    expect(laidOut.startsWith(SOURCE)).toBe(true)
    expect(laidOut).toContain('("Vehicles", 300, 200, ')
    expect(laidOut).toContain('viewName = "Vehicles";')

    const again = imported(laidOut)
    expect(sysmlFormat.serialize(sysmlDiagramOfView(again, ROOT_VIEW_ID))).toBe(laidOut)
    expect(findViewInside(again, idOf(again, 'Vehicles'))!.positions).toEqual(findViewInside(moved, vehicles)!.positions)
  })

  it('changes only what was edited: a renamed attribute its line, a renamed box its name and the names that point to it', () => {
    const ws = imported(SOURCE)
    const vehicle = idOf(ws, 'Vehicle')
    const object = ws.model.objects.find((one) => one.id === vehicle)!
    const renamedRow = editObject(ws, vehicle, 'Vehicle', { sysml: { ...object.sysml!, attributes: [{ name: 'weight', type: 'Real' }] } })
    expect(sysmlFormat.serialize(sysmlDiagramOfView(renamedRow, ROOT_VIEW_ID))).toBe(SOURCE.replace('attribute mass', 'attribute weight'))

    const renamed = renameObject(ws, vehicle, 'Car')
    expect(sysmlFormat.serialize(sysmlDiagramOfView(renamed, ROOT_VIEW_ID))).toBe(SOURCE.replace('part def Vehicle', 'part def Car').replace(':> Vehicle', ':> Car'))
  })

  it('writes a drawn view and what is inside its boxes; imported into another workspace: the same boxes, lines and places', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Engine', { sysml: { metaclass: 'PartDefinition' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'SportsCar', { sysml: { metaclass: 'PartDefinition' } })
    ws = connect(ws, ROOT_VIEW_ID, 'SportsCar', 'Vehicle', undefined, undefined, { metaclass: 'Specialization' })
    ws = ensureViewInside(ws, 'Vehicle')
    const inside = findViewInside(ws, 'Vehicle')!
    ws = addObject(ws, inside.id, 'box', 'engine', { sysml: { metaclass: 'PartUsage', type: 'Engine' } })

    const text = sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
    expect(text.startsWith('part def Vehicle {\n    attribute mass : Real;\n    part engine : Engine;\n}\n\npart def Engine;\n\npart def SportsCar :> Vehicle;\n\npackage DiagramLayouts {')).toBe(true)

    const again = imported(text)
    const names = (one: Workspace) => one.model.objects.map((object) => [object.name, object.sysml?.metaclass, one.model.objects.find((o) => o.id === object.parent)?.name]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))
    expect(names(again)).toEqual(names(ws))
    expect(again.model.connections.map((c) => [c.from, c.to, c.sysml])).toEqual([[idOf(again, 'SportsCar'), idOf(again, 'Vehicle'), { metaclass: 'Specialization' }]])
    const places = (one: Workspace, viewId: string) => Object.fromEntries(Object.entries(one.views.find((view) => view.id === viewId)!.positions).map(([id, at]) => [one.model.objects.find((o) => o.id === id)!.name, at]))
    expect(places(again, ROOT_VIEW_ID)).toEqual(places(ws, ROOT_VIEW_ID))
    expect(places(again, findViewInside(again, idOf(again, 'Vehicle'))!.id)).toEqual(places(ws, inside.id))
    // Written again from there: the same text.
    expect(sysmlFormat.serialize(sysmlDiagramOfView(again, ROOT_VIEW_ID))).toBe(text)
  })
})
