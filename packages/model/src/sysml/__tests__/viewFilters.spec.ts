import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, checkWorkspace, describeEvent, emptyWorkspace, importDiagram, placeObject, setViewNotation, sysmlDiagramOfView, sysmlFormat, validateWorkspace } from '../../index'
import { evaluateSysmlFilter, namesByName, namesIn, parseSysmlFilter } from '../text/filters'
import { sysmlViewChangeProblem, sysmlViewFiltered } from '../text/viewFiltered'
import { parseSysml, readSysmlDiagram } from '../text/index'
import type { View, Workspace } from '../../index'

// SysML 8/10's filters applied: an `expose` with a filter in brackets and a view's `filter`s decide
// which boxes stand on the view. What the app cannot evaluate keeps its boxes, with a hint.

/** Our own small model: parts marked with metadata, three ways. */
const CAR = `package Car {
    private import ScalarValues::*;
    metadata def Hazard {
        attribute critical : Boolean;
        attribute level : Integer = 1;
    }
    metadata def Guarded;
    metadata def Brake :> Hazard;
    part def Seat;
    part seat : Seat {
        @Hazard { critical = true; level = 3; }
    }
    part horn {
        @Hazard { critical = false; }
    }
    part radio;
    part abs {
        @Brake { critical = true; }
    }
    #Guarded part lock;
    part door;
    metadata Guarded about door;
    part lamp {
        @Hazard;
    }
    view hazards {
        expose Car::**[@Hazard];
    }
    view critical {
        expose Car::*;
        filter @Hazard and (as Hazard).critical;
    }
    view calm {
        expose Car::*[not (@Hazard)];
        filter @SysML::PartUsage;
    }
    view guarded {
        expose Car::*;
        filter @Guarded | hastype Brake;
    }
    view high {
        expose Car::*;
        filter Hazard::level >= 2;
    }
    view def HazardView {
        filter @Hazard;
    }
    view typed : HazardView {
        expose Car::*;
        filter istype SysML::PartUsage;
    }
    view unknown {
        expose Car::seat;
        expose Car::radio;
        filter size(horn) > 2;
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
const nameOf = (ws: Workspace) => (id: string) => ws.model.objects.find((object) => object.id === id)!.name
const cards = (ws: Workspace, name: string) => Object.keys(viewNamed(ws, name).positions).map(nameOf(ws))
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((object) => object.name === name)!.id
const exported = (ws: Workspace) => sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
const model = (text: string) => {
  const at = text.indexOf('package DiagramLayouts')
  return at < 0 ? text : `${text.slice(0, at).trimEnd()}\n`
}

describe('the filters of SysML views, applied at the import', () => {
  const ws = imported(CAR)

  it('keeps the workspace well formed', () => {
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('applies a filter in brackets to the names of its expose: a metadata test, and one of a def that specializes it', () => {
    expect(cards(ws, 'hazards')).toEqual(['seat', 'horn', 'abs', 'lamp'])
  })

  it('applies a view’s filter with and, a cast and a feature of the metadata; a filter in brackets with not, and a metaclass test', () => {
    // The lamp's Hazard sets no `critical`, and its def gives none: undecided, so it stays (below).
    expect(cards(ws, 'critical')).toEqual(['seat', 'abs', 'lamp'])
    // `Car::*` brings the part def too: `@SysML::PartUsage` leaves it out.
    expect(cards(ws, 'calm')).toEqual(['radio', 'lock', 'door'])
  })

  it('reads prefix metadata, metadata about an element, or and hastype', () => {
    // `hastype Brake` is abs's own metadata; `@Guarded` the lock's prefix and the door's `about`.
    expect(cards(ws, 'guarded')).toEqual(['abs', 'lock', 'door'])
  })

  it('compares a feature named by its def, with the def’s default where the metadata sets none', () => {
    // seat's level is 3; horn, abs and lamp take the default, 1.
    expect(cards(ws, 'high')).toEqual(['seat'])
  })

  it('applies the filters of the view def a view is typed by, beside its own', () => {
    expect(cards(ws, 'typed')).toEqual(['seat', 'horn', 'abs', 'lamp'])
  })

  it('keeps every box a filter it cannot evaluate covers, and gives a hint on each that says so', () => {
    expect(cards(ws, 'unknown')).toEqual(['seat', 'radio'])
    const [critical, unknown] = [viewNamed(ws, 'critical'), viewNamed(ws, 'unknown')]
    const hints = checkWorkspace(ws).filter((hint) => hint.rule === 'sysml.filter-undecided')
    expect(hints.map((hint) => [hint.view, nameOf(ws)(hint.element.id)])).toEqual([
      [critical.id, 'lamp'],
      [unknown.id, 'seat'],
      [unknown.id, 'radio'],
    ])
    expect(hints[1]!.message).toBe("The filter 'size(horn) > 2' of the view 'unknown' is not evaluated for Part 'seat' ('size(horn)' is not evaluated by the app): it stays on the view")
  })

  it('says why a feature with no value is undecided, and keeps the box', () => {
    const lamp = imported(`package P {
    metadata def Hazard { attribute critical; }
    part lamp { @Hazard; }
    view v {
        expose P::lamp;
        filter (as Hazard).critical;
    }
}
`)
    expect(cards(lamp, 'v')).toEqual(['lamp'])
    expect(checkWorkspace(lamp).filter((hint) => hint.rule === 'sysml.filter-undecided').map((hint) => hint.message)).toEqual([
      "The filter '(as Hazard).critical' of the view 'v' is not evaluated for Part 'lamp' ('critical' has no value): it stays on the view",
    ])
  })

  it('writes the text back byte for byte while nothing was edited', () => {
    expect(exported(ws)).toBe(CAR)
  })

  it('keeps a filtered expose while the boxes it brings stay; a box added gets an expose of its own', () => {
    const added = placeObject(ws, viewNamed(ws, 'hazards').id, idOf(ws, 'radio'))
    expect(model(exported(added))).toBe(CAR.replace('        expose Car::**[@Hazard];\n', '        expose Car::**[@Hazard];\n        expose radio;\n'))
  })

  it('keeps a box added by hand past the view\'s own filters: they go into its other exposes\' brackets, which SysML 2.0 applies to those alone', () => {
    // The radio has no Hazard: the view's own filter would leave it out at the next import.
    const added = placeObject(ws, viewNamed(ws, 'critical').id, idOf(ws, 'radio'))
    const text = exported(added)
    expect(model(text)).toBe(
      CAR.replace(
        '        expose Car::*;\n        filter @Hazard and (as Hazard).critical;\n',
        '        expose Car::*[@Hazard and (as Hazard).critical];\n        expose radio;\n',
      ),
    )
    // Read again: the same boxes, the radio among them.
    expect(cards(imported(text), 'critical').sort()).toEqual([...cards(ws, 'critical'), 'radio'].sort())
  })

  it('keeps a box added by hand past the filters of the view def a view is typed by: an unnamed view inside it exposes it, which takes none of them', () => {
    // `typed : HazardView` takes HazardView's `@Hazard`: the radio has none. SysML 2.0 applies a
    // view's owned and inherited filters to all it exposes, but a view inside a view is a subview
    // (`View::subviews`) typed by `View` alone: its exposes meet no filter of the view def.
    const added = placeObject(ws, viewNamed(ws, 'typed').id, idOf(ws, 'radio'))
    const text = exported(added)
    expect(model(text)).toBe(
      CAR.replace(
        '        expose Car::*;\n        filter istype SysML::PartUsage;\n    }\n',
        '        expose Car::*;\n        filter istype SysML::PartUsage;\n        view {\n            expose radio;\n        }\n    }\n',
      ),
    )
    // Read again: the radio is on the view, and the unnamed view is no view of its own.
    const again = imported(text)
    expect(cards(again, 'typed').sort()).toEqual([...cards(ws, 'typed'), 'radio'].sort())
    expect(again.views.map((view) => view.name)).toEqual(ws.views.map((view) => view.name))
    expect(exported(again)).toBe(text)
  })

  it('takes a box off that an unnamed view inside it exposes: its expose goes, and the unnamed view when it is empty', () => {
    const again = imported(exported(placeObject(ws, viewNamed(ws, 'typed').id, idOf(ws, 'radio'))))
    const off = applyEvent(again, { type: 'cardsRemoved', view: viewNamed(again, 'typed').id, objects: [idOf(again, 'radio')] })
    expect(cards(off, 'typed')).toEqual(cards(ws, 'typed'))
    expect(model(exported(off))).toBe(CAR)
  })

  it('keeps a box added in the same export as a change of the view\'s filters that leave it out', () => {
    const view = viewNamed(ws, 'hazards').id
    const change = { filters: ['(as Hazard).critical'] }
    const filtered = sysmlViewFiltered(ws, view, change)
    const changed = placeObject(applyEvent(ws, { type: 'viewSysmlSet', view, sysml: change, ...(filtered !== undefined && { filtered }) }), view, idOf(ws, 'radio'))
    const text = exported(changed)
    expect(model(text)).toBe(
      CAR.replace('        expose Car::**[@Hazard];\n', '        expose Car::**[@Hazard];\n        filter (as Hazard).critical;\n        view {\n            expose radio;\n        }\n'),
    )
    expect(cards(imported(text), 'hazards').sort()).toEqual([...cards(changed, 'hazards')].sort())
  })

  it('keeps the boxes an unnamed view inside it exposes when the view\'s filters are edited', () => {
    const again = imported(exported(placeObject(ws, viewNamed(ws, 'typed').id, idOf(ws, 'radio'))))
    const view = viewNamed(again, 'typed').id
    const change = { filters: ['@Hazard and (as Hazard).critical'] }
    const filtered = sysmlViewFiltered(again, view, change)
    expect(filtered?.shown.map(nameOf(again)).sort()).toEqual(['abs', 'lamp', 'radio', 'seat'])
  })
})

describe('a filter evaluated on its own', () => {
  const document = parseSysml(CAR)
  const element = (name: string) => document.all().find((one) => one.name === name)!
  const verdict = (filter: string, name: string) => evaluateSysmlFilter(document, parseSysmlFilter(filter)!, element(name), namesByName(document))

  it('reads a filter written in a form, its names found by their last names in the file', () => {
    expect(verdict('@Hazard', 'seat')).toEqual({ kept: true })
    expect(verdict('@Car::Hazard', 'radio')).toEqual({ kept: false })
    expect(verdict('(as Hazard).level == 3 and not @Guarded', 'seat')).toEqual({ kept: true })
    expect(verdict('Hazard::level < 2 xor true', 'horn')).toEqual({ kept: false })
    expect(verdict('@SysML::PartDefinition', 'Seat')).toEqual({ kept: true })
    expect(verdict('hastype SysML::ItemUsage', 'seat')).toEqual({ kept: false })
    expect(verdict('istype SysML::ItemUsage', 'seat')).toEqual({ kept: true })
  })

  it('decides what it can of a filter partly undecided: false and anything is false, true or anything true', () => {
    expect(verdict('@Guarded and size(x) > 1', 'radio')).toEqual({ kept: false })
    expect(verdict('@Hazard or size(x) > 1', 'seat')).toEqual({ kept: true })
    expect(verdict('@Hazard and size(x) > 1', 'seat')).toEqual({ undecided: "'size(x)' is not evaluated by the app" })
    expect(verdict('x istype Hazard', 'seat')).toEqual({ undecided: "'x istype Hazard' tests another operand than the element" })
  })

  it('reads no filter that is no expression', () => {
    expect(parseSysmlFilter('part x;')).toBeUndefined()
    expect(parseSysmlFilter('@Hazard')).toBeDefined()
  })

  it('finds the names of a filter in the text by the references of its element', () => {
    const expose = document.all().find((one) => one.metaclass === 'Expose' && one.import?.filters.length === 1)!
    expect(evaluateSysmlFilter(document, expose.import!.filters[0]!, element('abs'), namesIn(document, expose))).toEqual({ kept: true })
  })
})

describe('a view’s filters and viewpoints edited after it is made', () => {
  /** As the app edits it: what the filters say worked out where the parser is, then the event. */
  const set = (ws: Workspace, name: string, sysml: { filters?: string[]; viewpoints?: string[]; type?: string | null; render?: string | null }) => {
    const view = viewNamed(ws, name).id
    const filtered = sysmlViewFiltered(ws, view, sysml)
    return applyEvent(ws, { type: 'viewSysmlSet', view, sysml, ...(filtered !== undefined && { filtered }) })
  }

  it('applies a filter made narrower: the boxes it leaves out go; written in the text after the exposes', () => {
    const ws = set(imported(CAR), 'hazards', { filters: ['(as Hazard).critical'] })
    expect(() => validateWorkspace(ws)).not.toThrow()
    // The lamp's Hazard says nothing of `critical`: it stays, undecided.
    expect(cards(ws, 'hazards')).toEqual(['seat', 'abs', 'lamp'])
    expect(viewNamed(ws, 'hazards').sysml?.filters).toEqual(['(as Hazard).critical'])
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'sysml.filter-undecided' && hint.view === viewNamed(ws, 'hazards').id).map((hint) => nameOf(ws)(hint.element.id))).toEqual(['lamp'])
    expect(model(exported(ws))).toBe(CAR.replace('        expose Car::**[@Hazard];\n', '        expose Car::**[@Hazard];\n        filter (as Hazard).critical;\n'))
  })

  it('brings back the boxes the old filter left out when it is taken off; the text loses it', () => {
    const ws = set(imported(CAR), 'critical', { filters: [] })
    expect(cards(ws, 'critical')).toEqual(['seat', 'abs', 'lamp', 'Seat', 'horn', 'radio', 'lock', 'door'])
    expect(viewNamed(ws, 'critical').sysml?.filters).toBeUndefined()
    expect(viewNamed(ws, 'critical').sysml?.undecided).toBeUndefined()
    expect(model(exported(ws))).toBe(CAR.replace('        filter @Hazard and (as Hazard).critical;\n', ''))
  })

  it('writes a viewpoint added, and takes out one taken off', () => {
    const satisfied = set(imported(CAR), 'hazards', { viewpoints: ['satisfy requirement safety : SafetyConcern;'] })
    expect(cards(satisfied, 'hazards')).toEqual(['seat', 'horn', 'abs', 'lamp'])
    const written = model(exported(satisfied))
    expect(written).toBe(CAR.replace('        expose Car::**[@Hazard];\n', '        expose Car::**[@Hazard];\n        satisfy requirement safety : SafetyConcern;\n'))
    const again = imported(written)
    expect(viewNamed(again, 'hazards').sysml?.viewpoints).toEqual(['satisfy requirement safety : SafetyConcern;'])
    expect(model(exported(set(again, 'hazards', { viewpoints: [] })))).toBe(CAR)
  })

  it('applies a filter to a drawn view by the metaclass of its boxes, and writes it fresh', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Engine', { sysml: { metaclass: 'PartDefinition' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'engine', { sysml: { metaclass: 'PartUsage', type: 'Engine' } })
    ws = applyEvent(ws, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'defs', copy: true, sysml: { metaclass: 'ViewUsage' }, expose: [] })
    expect(cards(ws, 'defs')).toEqual(['Engine', 'engine'])
    ws = set(ws, 'defs', { filters: ['@SysML::PartDefinition'] })
    expect(cards(ws, 'defs')).toEqual(['Engine'])
    expect(model(exported(ws))).toBe('part def Engine;\n\npart engine : Engine;\n\nview defs {\n    expose Engine;\n    filter @SysML::PartDefinition;\n}\n')
  })

  it('changes the notation with the rendering, and says what it did in the history', () => {
    const before = imported(CAR)
    const ws = set(before, 'hazards', { render: 'Views::asInterconnectionDiagram' })
    expect(viewNamed(ws, 'hazards').notation).toBe('sysmlInterconnection')
    expect(describeEvent(before, { type: 'viewSysmlSet', view: viewNamed(ws, 'hazards').id, sysml: { filters: ['@Hazard'] } })).toBe('Changed the SysML view "hazards": its filters, viewpoints, type, rendering, doc, aliases or metaclass')
  })

  it('changes nothing when nothing changed, and nothing of a view that is no SysML view', () => {
    const ws = imported(CAR)
    expect(set(ws, 'hazards', { filters: [], viewpoints: [] })).toBe(ws)
    expect(set(ws, 'critical', { filters: ['@Hazard and (as Hazard).critical'] })).toBe(ws)
    expect(applyEvent(ws, { type: 'viewSysmlSet', view: ROOT_VIEW_ID, sysml: { filters: ['@Hazard'] } })).toBe(ws)
  })

  it('keeps the cards as they are when the event says nothing of what the filters say', () => {
    const ws = imported(CAR)
    const view = viewNamed(ws, 'hazards').id
    const after = applyEvent(ws, { type: 'viewSysmlSet', view, sysml: { filters: ['@Guarded'] } })
    expect(cards(after, 'hazards')).toEqual(cards(ws, 'hazards'))
    expect(viewNamed(after, 'hazards').sysml?.filters).toEqual(['@Guarded'])
  })

  it('says what of a change does not read, for the field it was typed in', () => {
    expect(sysmlViewChangeProblem({ filters: ['@Hazard', '@@'] })).toEqual({ field: 'filters', problem: "The filter '@@' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory" })
    expect(sysmlViewChangeProblem({ filters: ['@A; part x'] })?.field).toBe('filters')
    expect(sysmlViewChangeProblem({ viewpoints: ['satisfy requirement s : S;', 'part x;'] })).toEqual({ field: 'viewpoints', problem: "The viewpoint 'part x;' does not read as one statement: satisfy requirement s : Structure;" })
    expect(sysmlViewChangeProblem({ filters: ['@Hazard and (as Hazard).critical'], viewpoints: ['satisfy requirement s : S;', 'viewpoint vp : VP;'] })).toBeUndefined()
  })
})
