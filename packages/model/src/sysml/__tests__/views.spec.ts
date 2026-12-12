import { describe, expect, it } from 'vitest'
import {
  ROOT_VIEW_ID,
  addObject,
  applyEvent,
  emptyWorkspace,
  importDiagram,
  leaveOff,
  placeObject,
  renameView,
  setViewNotation,
  sysmlDiagramOfView,
  sysmlFormat,
  sysmlViewNotation,
  sysmlViewProblem,
  tidySysmlView,
  validateWorkspace,
} from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { View, Workspace } from '../../index'

// SysML 8/10 (#100): SysML v2's views are drillgram's views, both ways.

const VEHICLE = `package Vehicle {
    package Logical {
        part def LogicalElement;
        part torqueGenerator : LogicalElement;
        part electricalGenerator : LogicalElement;
    }
    package Physical {
        part def PhysicalElement;
        part engine : PhysicalElement;
        part alternator : PhysicalElement;
    }
    allocation torqueAllocation allocate Logical::torqueGenerator to Physical::engine;
    view logicalView {
        expose Logical::*;
    }
    view allocationView {
        expose Logical::torqueGenerator;
        expose Physical::engine;
        render Views::asInterconnectionDiagram;
    }
}
`

/** The text imported onto the Overview as the app does: the places of its layout, the rest where there is room. */
function imported(text: string, ws: Workspace = emptyWorkspace()): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return importDiagram(ws, ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
}

const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id
const nameOf = (ws: Workspace) => (id: string) => ws.model.objects.find((object) => object.id === id)!.name
const viewNamed = (ws: Workspace, name: string): View => ws.views.find((view) => view.name === name)!
const cards = (ws: Workspace, name: string) => Object.keys(viewNamed(ws, name).positions).map(nameOf(ws))
const exported = (ws: Workspace) => sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
/** The text of an export before the layout's package. */
const model = (text: string) => {
  const at = text.indexOf('package DiagramLayouts')
  return at < 0 ? text : `${text.slice(0, at).trimEnd()}\n`
}
/** What an interconnection view is drawn as: its own notation (SysML 4/10). */
const INTERCONNECTION = 'sysmlInterconnection'

describe('SysML views imported', () => {
  it('makes each view of a box a view of that box, with the boxes it exposes and the lines between them', () => {
    const ws = imported(VEHICLE)
    expect(() => validateWorkspace(ws)).not.toThrow()
    const vehicle = idOf(ws, 'Vehicle')
    const logical = viewNamed(ws, 'logicalView')
    const allocation = viewNamed(ws, 'allocationView')
    expect([logical.scope, allocation.scope]).toEqual([vehicle, vehicle])
    expect(cards(ws, 'logicalView')).toEqual(['LogicalElement', 'torqueGenerator', 'electricalGenerator'])
    expect(cards(ws, 'allocationView')).toEqual(['torqueGenerator', 'engine'])
    expect(allocation.connections.map((id) => ws.model.connections.find((one) => one.id === id)!.sysml?.metaclass)).toEqual(['AllocationUsage'])
    expect(logical.notation).toBe('sysmlGeneral')
    expect(allocation.notation).toBe(INTERCONNECTION)
    expect(allocation.sysml).toMatchObject({ metaclass: 'ViewUsage', render: 'Views::asInterconnectionDiagram', origin: { source: 's1', qualifiedName: 'Vehicle::allocationView' } })
    // The views the file does not define, one per package, are views as before, with no SysML data.
    expect(ws.views.filter((view) => view.sysml !== undefined)).toHaveLength(2)
  })

  it('keeps filters, viewpoints and what else a view says as text, and reads a view def as a view too', () => {
    const ws = imported(`package Parts {
    part def Car;
    part car : Car;
    view def PartsTree {
        filter @SysML::PartUsage;
        render asTreeDiagram;
    }
    view tree : PartsTree {
        doc /* Every part. */
        satisfy requirement structure : Structure;
        expose Parts::**;
        filter @Safety;
    }
}
`)
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(viewNamed(ws, 'tree').sysml).toMatchObject({ metaclass: 'ViewUsage', type: 'PartsTree', filters: ['@Safety'], viewpoints: ['satisfy requirement structure : Structure;'], unmapped: ['doc /* Every part. */'] })
    // `Parts::**`: the package and all in it.
    expect(cards(ws, 'tree')).toEqual(['Parts', 'Car', 'car'])
    expect(viewNamed(ws, 'PartsTree').sysml).toMatchObject({ metaclass: 'ViewDefinition', filters: ['@SysML::PartUsage'], render: 'asTreeDiagram' })
    expect(cards(ws, 'PartsTree')).toEqual([])
  })

  it('maps a rendering, else a standard view definition, to a notation; the general view where none fits', () => {
    expect(sysmlViewNotation({ render: 'asTreeDiagram' })).toBe('sysmlGeneral')
    expect(sysmlViewNotation({ render: 'Views::asInterconnectionDiagram' })).toBe(INTERCONNECTION)
    expect(sysmlViewNotation({ type: 'StandardViewDefinitions::ActionFlowView' })).toBe('sysmlActionFlow')
    expect(sysmlViewNotation({ type: 'stv' })).toBe('sysmlStateTransition')
    expect(sysmlViewNotation({ type: 'SequenceView' })).toBe('sysmlSequence')
    expect(sysmlViewNotation({ type: 'sv' })).toBe('sysmlSequence')
    expect(sysmlViewNotation({ type: 'StandardViewDefinitions::InterconnectionView' })).toBe('sysmlInterconnection')
    expect(sysmlViewNotation({ render: 'asElementTable' })).toBe('sysmlGeneral')
    expect(sysmlViewNotation({})).toBe('sysmlGeneral')
  })
})

describe('SysML views exported', () => {
  it('writes an imported text back byte for byte while nothing was edited', () => {
    expect(exported(imported(VEHICLE))).toBe(VEHICLE)
  })

  it('exposes a box added to a view, after the view’s other exposes', () => {
    const ws = imported(VEHICLE)
    const added = placeObject(ws, viewNamed(ws, 'allocationView').id, idOf(ws, 'alternator'))
    expect(model(exported(added))).toBe(VEHICLE.replace('        expose Physical::engine;\n', '        expose Physical::engine;\n        expose Physical::alternator;\n'))
  })

  it('takes out an expose whose box left the view; one of many boxes, written as the boxes that stay', () => {
    const ws = imported(VEHICLE)
    const one = leaveOff(ws, viewNamed(ws, 'allocationView').id, [idOf(ws, 'engine')])
    expect(model(exported(one))).toBe(VEHICLE.replace('        expose Physical::engine;\n', ''))
    const many = leaveOff(ws, viewNamed(ws, 'logicalView').id, [idOf(ws, 'electricalGenerator')])
    expect(model(exported(many))).toBe(VEHICLE.replace('        expose Logical::*;\n', '        expose Logical::LogicalElement;\n        expose Logical::torqueGenerator;\n'))
  })

  it('renames a view in the text, and writes its rendering anew when its notation changed', () => {
    const ws = imported(VEHICLE)
    const renamed = renameView(ws, viewNamed(ws, 'logicalView').id, 'logical')
    expect(model(exported(renamed))).toBe(VEHICLE.replace('view logicalView {', 'view logical {'))
    const general = setViewNotation(ws, viewNamed(ws, 'allocationView').id, 'sysmlActionFlow')
    expect(model(exported(general))).toBe(VEHICLE.replace('        render Views::asInterconnectionDiagram;\n', '').replace('view allocationView {', 'view allocationView : StandardViewDefinitions::ActionFlowView {'))
  })

  it('writes a drawn SysML view as a view that exposes its boxes; the views inside boxes stay in the layout only; read back, the same views', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: { metaclass: 'PartDefinition' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Engine', { sysml: { metaclass: 'PartDefinition' } })
    ws = applyEvent(ws, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'engines', copy: false, sysml: { metaclass: 'ViewUsage', render: 'Views::asTreeDiagram' }, expose: ['Engine'] })
    const engines = viewNamed(ws, 'engines')
    expect(Object.keys(engines.positions)).toEqual(['Engine'])
    expect(engines.notation).toBe('sysmlGeneral')
    expect(() => validateWorkspace(ws)).not.toThrow()
    const text = exported(ws)
    expect(model(text)).toBe('part def Vehicle;\n\npart def Engine;\n\nview engines {\n    expose Engine;\n    render Views::asTreeDiagram;\n}\n')
    expect(text).toContain('viewName = "engines";')

    const again = imported(text)
    expect(cards(again, 'engines')).toEqual(['Engine'])
    expect(viewNamed(again, 'engines').positions[idOf(again, 'Engine')]).toEqual(engines.positions.Engine)
  })

  it('writes a view added by hand in a SysML notation as a view too', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Engine', { sysml: { metaclass: 'PartDefinition' } })
    ws = applyEvent(ws, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Parts', copy: true })
    expect(model(exported(ws))).toBe('part def Engine;\n\nview Parts {\n    expose Engine;\n}\n')
  })
})

describe('the form of a SysML view’s data', () => {
  it('keeps what a view has, and says what is wrong in words', () => {
    expect(tidySysmlView({ metaclass: 'ViewUsage', render: ' asTreeDiagram ', filters: ['@A', ' '], viewpoints: [], type: '' })).toEqual({ metaclass: 'ViewUsage', render: 'asTreeDiagram', filters: ['@A'] })
    expect(tidySysmlView({ metaclass: 'PartUsage' })).toBeUndefined()
    expect(sysmlViewProblem({ metaclass: 'ViewUsage', filters: ['@A'] })).toBeUndefined()
    expect(sysmlViewProblem({ metaclass: 'Nothing' })).toBe('its SysML view has an unknown metaclass: Nothing')
    expect(sysmlViewProblem({ metaclass: 'ViewUsage', filters: 'x' })).toBe('its SysML view’s filters are no list of texts')
  })

  it('refuses a workspace whose view has SysML data that is not well formed', () => {
    const ws = emptyWorkspace()
    const broken: Workspace = { ...ws, views: ws.views.map((view) => ({ ...view, sysml: { metaclass: 'Nothing' } as never })) }
    expect(() => validateWorkspace(broken)).toThrow(/unknown metaclass/)
  })
})
