import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, describeEvent, emptyWorkspace, importDiagram, setViewNotation, sysmlDiagramOfView, sysmlFormat, sysmlViewMetaclassProblem, validateWorkspace } from '../../index'
import { readSysmlDiagram } from '../text/index'
import { sysmlViewChangeProblem } from '../text/viewFiltered'
import type { SysmlViewChange, View, Workspace } from '../../index'

// #103: a view's doc, its aliases and its metaclass (`view` or `view def`) are the view's data, edited
// after it is made as its filters are, and written back into the text where they changed alone.

/** Our own small model: a view with a doc and an alias, a view def that specializes a view def. */
const CAR = `package Car {
    part engine;
    part wheel;
    view def PartsView;
    view parts : PartsView {
        doc /* The parts of the car. */
        alias Eng for Car::engine;
        expose Car::*;
    }
    view def WheelsView :> PartsView {
        filter @SysML::PartUsage;
    }
    view summary : PartsView {
        render asTreeDiagram;
    }
    view plain {
        expose Car::engine;
    }
}
`

function imported(text: string): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  return importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
}

const viewNamed = (ws: Workspace, name: string): View => ws.views.find((view) => view.name === name)!
const exported = (ws: Workspace) => sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
const model = (text: string) => {
  const at = text.indexOf('package DiagramLayouts')
  return at < 0 ? text : `${text.slice(0, at).trimEnd()}\n`
}
const set = (ws: Workspace, name: string, sysml: SysmlViewChange) => applyEvent(ws, { type: 'viewSysmlSet', view: viewNamed(ws, name).id, sysml })

describe('a view’s doc, aliases and metaclass', () => {
  const ws = imported(CAR)

  it('reads a view’s first doc and its aliases as its data, not as text; a view def’s type is what it specializes', () => {
    expect(viewNamed(ws, 'parts').sysml).toMatchObject({ metaclass: 'ViewUsage', type: 'PartsView', doc: 'The parts of the car.', aliases: ['Eng for Car::engine'] })
    expect(viewNamed(ws, 'parts').sysml?.unmapped).toBeUndefined()
    expect(viewNamed(ws, 'WheelsView').sysml).toMatchObject({ metaclass: 'ViewDefinition', type: 'PartsView' })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('writes the text back byte for byte while nothing was edited', () => {
    expect(exported(ws)).toBe(CAR)
  })

  it('writes a doc changed in its place, takes one off, and gives a view one as its first member', () => {
    expect(model(exported(set(ws, 'parts', { doc: 'Every part.' })))).toBe(CAR.replace('The parts of the car.', 'Every part.'))
    expect(model(exported(set(ws, 'parts', { doc: null })))).toBe(CAR.replace('        doc /* The parts of the car. */\n', ''))
    expect(model(exported(set(ws, 'plain', { doc: 'The engine alone.' })))).toBe(CAR.replace('    view plain {\n', '    view plain {\n        doc /* The engine alone. */\n'))
  })

  it('writes an alias added after the doc and the aliases there, and takes out one taken off', () => {
    expect(model(exported(set(ws, 'parts', { aliases: ['Eng for Car::engine', 'Whl for Car::wheel'] })))).toBe(
      CAR.replace('        alias Eng for Car::engine;\n', '        alias Eng for Car::engine;\n        alias Whl for Car::wheel;\n'),
    )
    expect(model(exported(set(ws, 'parts', { aliases: [] })))).toBe(CAR.replace('        alias Eng for Car::engine;\n', ''))
    expect(model(exported(set(ws, 'plain', { aliases: ['Eng for Car::engine'] })))).toBe(CAR.replace('    view plain {\n', '    view plain {\n        alias Eng for Car::engine;\n'))
  })

  it('turns a view into a view def and back: the keyword, and its type written as what it specializes', () => {
    const def = set(ws, 'summary', { metaclass: 'ViewDefinition' })
    expect(viewNamed(def, 'summary').sysml).toMatchObject({ metaclass: 'ViewDefinition', type: 'PartsView' })
    const text = model(exported(def))
    expect(text).toBe(CAR.replace('    view summary : PartsView {\n', '    view def summary :> PartsView {\n'))
    expect(viewNamed(imported(text), 'summary').sysml).toMatchObject({ metaclass: 'ViewDefinition', type: 'PartsView' })
    expect(model(exported(set(ws, 'WheelsView', { metaclass: 'ViewUsage' })))).toBe(CAR.replace('    view def WheelsView :> PartsView {\n', '    view WheelsView : PartsView {\n'))
  })

  it('keeps a view that exposes boxes a view: SysML 2.0 has no expose in a view def, and says so', () => {
    expect(sysmlViewMetaclassProblem(viewNamed(ws, 'parts'), 'ViewDefinition')).toBe('A view def exposes nothing in SysML 2.0: take the boxes off the view "parts" first, or keep it a view')
    expect(sysmlViewMetaclassProblem(viewNamed(ws, 'summary'), 'ViewDefinition')).toBeUndefined()
    expect(sysmlViewMetaclassProblem(viewNamed(ws, 'WheelsView'), 'ViewUsage')).toBeUndefined()
    expect(set(ws, 'parts', { metaclass: 'ViewDefinition' })).toBe(ws)
  })

  it('writes them fresh for a drawn view: a view def with what it specializes, its doc and aliases first', () => {
    let drawn = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    drawn = addObject(drawn, ROOT_VIEW_ID, 'box', 'engine', { sysml: { metaclass: 'PartUsage' } })
    drawn = applyEvent(drawn, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Engines', copy: false, sysml: { metaclass: 'ViewUsage', type: 'PartsView' }, expose: [] })
    drawn = set(drawn, 'Engines', { metaclass: 'ViewDefinition', doc: 'The engines.', aliases: ['E for engine'] })
    expect(model(exported(drawn))).toBe('part engine;\n\nview def Engines :> PartsView {\n    doc /* The engines. */\n    alias E for engine;\n}\n')
  })

  it('says an alias that does not read at its field, and what changed in the history', () => {
    expect(sysmlViewChangeProblem({ aliases: ['Eng for Car::engine', 'part x'] })).toEqual({ field: 'aliases', problem: "The alias 'part x' does not read as SysML writes one after alias: Eng for Car::engine" })
    expect(sysmlViewChangeProblem({ aliases: ['Eng for Car::engine'], doc: 'Any text' })).toBeUndefined()
    expect(describeEvent(ws, { type: 'viewSysmlSet', view: viewNamed(ws, 'parts').id, sysml: { doc: 'x' } })).toBe('Changed the SysML view "parts": its filters, viewpoints, type, rendering, doc, aliases or metaclass')
  })

  it('changes nothing when nothing changed', () => {
    expect(set(ws, 'parts', { doc: 'The parts of the car.', aliases: ['Eng for Car::engine'], metaclass: 'ViewUsage' })).toBe(ws)
  })
})
