import { describe, expect, it } from 'vitest'
import { parseSysml, readSysmlDiagram, readSysmlDrawing, readSysmlLayout } from '../index'
import { sysmlFormat } from '../../format'
import { sysmlDiagramOfView } from '../../view'
import { ROOT_VIEW_ID, emptyWorkspace, ensureViewInside, enclosingSwitch, findViewInside, importDiagram, setViewEnclosing, validateWorkspace } from '../../../index'
import { SYSML_ROUND_TRIPS } from '../../testing/sysmlSamples'
import type { Diagram, DiagramElement } from '../../../diagram/model'
import type { SysmlElement } from '../../model'
import type { Workspace } from '../../../index'

// What the diagram draws beyond SysML, kept in the package at the end of the text (SysML 3/10, #95):
// a port listed in the compartment "ports", the colour, shape and icons of a box, the colour and
// line of a line, and the frame of C4's boundary around the boundary (J96). Each comes back.

const imported = (text: string): Diagram => sysmlFormat.parse(text)
const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const edit = (diagram: Diagram, name: string, sysml: Partial<SysmlElement>): void => {
  const element = named(diagram, name)
  element.sysml = { ...element.sysml!, ...sysml }
}

const SOURCE = `package Vehicles {
    part def Vehicle {
        attribute mass : Real;
        port fuel : FuelPort;
    }
    part def Engine;
    dependency from Vehicle to Engine;
}
`

describe('a port of the compartment "ports"', () => {
  const PORTS: Diagram = {
    level: 'context',
    title: 'Overview',
    notation: 'sysmlGeneral',
    elements: [
      {
        id: 'e1',
        kind: 'box',
        name: 'Vehicle',
        sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort' }, { name: 'power', type: 'PowerPort', isConjugated: true, direction: 'in' }] },
      },
    ],
    relationships: [],
  }

  it('is written as a port and comes back as a row of the compartment, not as a port on the border', () => {
    const text = sysmlFormat.serialize(structuredClone(PORTS))
    expect(text).toContain('part def Vehicle {\n    attribute mass : Real;\n    port fuel : FuelPort;\n    in port power : ~PowerPort;\n}')
    expect(parseSysml(text).find('Vehicle::fuel')?.metaclass).toBe('PortUsage')
    expect(sysmlFormat.parse(text)).toEqual(PORTS)
  })

  it('added to an imported box, comes after its ports and back as a row; written again, the same text', () => {
    const diagram = imported(SOURCE)
    edit(diagram, 'Vehicle', { ports: [{ name: 'power', type: 'PowerPort' }] })
    const text = sysmlFormat.serialize(diagram)
    expect(text.startsWith(SOURCE.replace('        port fuel : FuelPort;\n', '        port fuel : FuelPort;\n        port power : PowerPort;\n'))).toBe(true)
    const again = imported(text)
    expect(named(again, 'Vehicle').sysml?.ports).toEqual([{ name: 'power', type: 'PowerPort' }])
    expect(again.elements.map((element) => element.name)).toEqual(['Vehicles', 'Vehicle', 'fuel', 'Engine'])
    expect(sysmlFormat.serialize(again)).toBe(text)
    // Through a workspace too: a row of the compartment, no box.
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
    expect(ws.model.objects.some((object) => object.name === 'power')).toBe(false)
    expect(ws.model.objects.find((object) => object.name === 'Vehicle')!.sysml?.ports).toEqual([{ name: 'power', type: 'PowerPort' }])
  })

  it('edited in place, and taken out', () => {
    const diagram = imported(SOURCE)
    edit(diagram, 'Vehicle', { ports: [{ name: 'power', type: 'PowerPort' }] })
    const again = imported(sysmlFormat.serialize(diagram))
    edit(again, 'Vehicle', { ports: [{ name: 'power', type: 'Socket', multiplicity: '2' }] })
    const renamed = sysmlFormat.serialize(again)
    expect(renamed).toContain('        port power : Socket[2];\n')
    expect(named(imported(renamed), 'Vehicle').sysml?.ports).toEqual([{ name: 'power', type: 'Socket', multiplicity: '2' }])
    edit(again, 'Vehicle', { ports: undefined })
    expect(sysmlFormat.serialize(again)).not.toContain('port power')
  })

  it('taken out, takes its row of the package at the end with it, and the package where nothing else is left in it', () => {
    // A note of its own, which the model does not say: the text is kept, and edited.
    const OURS = `// Ours.\n${SOURCE}`
    const diagram = imported(OURS)
    edit(diagram, 'Vehicle', { ports: [{ name: 'power', type: 'PowerPort' }] })
    const withPort = sysmlFormat.serialize(diagram)
    expect(withPort).toContain('compartment = "ports";')
    const again = imported(withPort)
    edit(again, 'Vehicle', { ports: undefined })
    expect(sysmlFormat.serialize(again)).toBe(OURS)
    // With something else to say, the package stays, without the row.
    const coloured = imported(withPort)
    edit(coloured, 'Vehicle', { ports: undefined })
    named(coloured, 'Engine').fill = 'orange'
    const text = sysmlFormat.serialize(coloured)
    expect(text.startsWith(OURS)).toBe(true)
    const drawing = readSysmlDrawing(parseSysml(text))
    expect(drawing.rows).toBeUndefined()
    expect(drawing.boxes).toEqual([expect.objectContaining({ element: 'Vehicles::Engine', fill: 'orange' })])
    expect(text).not.toContain('DiagramRow')
  })
})

describe('a row added to an element written with `;` and taken out again', () => {
  it('gives the `;` back: the text as it was', () => {
    const OURS = `// Ours.\n${SOURCE}`
    const diagram = imported(OURS)
    edit(diagram, 'Engine', { ports: [{ name: 'shaft' }] })
    const withPort = sysmlFormat.serialize(diagram)
    expect(withPort).toContain('    part def Engine {\n        port shaft;\n    }\n')
    const again = imported(withPort)
    edit(again, 'Engine', { ports: undefined })
    expect(sysmlFormat.serialize(again)).toBe(OURS)
  })
})

describe('the package at the end, where nothing in it changed', () => {
  it('stays as written while a box of no name is in the text: it is not taken for a box renamed', () => {
    const NAMELESS = `// Ours.
package P {
    action def Drive {
        action;
    }
    part def Engine;
}
`
    const coloured = imported(NAMELESS)
    named(coloured, 'Engine').fill = 'orange'
    // Its package written by hand: a tab on the last line, which a package written anew would not have.
    const text = `${sysmlFormat.serialize(coloured)}\t\n`
    const diagram = imported(text)
    edit(diagram, 'Engine', { doc: 'Runs.' })
    expect(sysmlFormat.serialize(diagram)).toBe(text.replace('    part def Engine;\n', '    part def Engine {\n        doc /* Runs. */\n    }\n'))
  })
})

describe('a package that lost its folder', () => {
  it('drawn, comes back without one', () => {
    const PLAIN: Diagram = {
      level: 'context',
      title: 'Overview',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'p', kind: 'box', name: 'Vehicles', sysml: { metaclass: 'Package' } },
        // A package drawn as the app draws one, a folder: nothing to say, and the id the reading gives it.
        { id: 'e2', kind: 'box', name: 'Power', shape: 'folder', sysml: { metaclass: 'Package' } },
      ],
      relationships: [],
    }
    const text = sysmlFormat.serialize(structuredClone(PLAIN))
    expect(text).toContain('        element = "Vehicles";\n        id = "p";\n        kind = "box";\n        shape = "none";\n')
    expect(readSysmlDrawing(parseSysml(text)).boxes?.map((box) => box.element)).toEqual(['Vehicles'])
    expect(sysmlFormat.parse(text)).toEqual(PLAIN)
  })

  it('imported, comes back without one, and through a workspace', () => {
    const OURS = `// Ours.\n${SOURCE}`
    const diagram = imported(OURS)
    expect(named(diagram, 'Vehicles').shape).toBe('folder')
    delete named(diagram, 'Vehicles').shape
    const text = sysmlFormat.serialize(diagram)
    expect(text.startsWith(OURS)).toBe(true)
    expect(named(imported(text), 'Vehicles').shape).toBeUndefined()
    expect(sysmlFormat.serialize(imported(text))).toBe(text)
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
    expect(ws.model.objects.find((object) => object.name === 'Vehicles')!.shape).toBeUndefined()
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))).toContain('shape = "none";')
  })
})

describe('the colour, shape and icons of a box, the colour and line of a line', () => {
  const STYLED: Diagram = {
    level: 'context',
    title: 'Overview',
    notation: 'sysmlGeneral',
    elements: [
      { id: 'a', kind: 'box', name: 'Vehicle', fill: 'blue', icons: ['postgresql'], sysml: { metaclass: 'PartDefinition' } },
      { id: 'b', kind: 'box', name: 'Engine', shape: 'cylinder', sysml: { metaclass: 'PartDefinition' } },
      { id: 'c', kind: 'container', name: 'Store', fill: 'green', shape: 'cylinder' },
      // A box of nothing beyond SysML has the id the reading gives it.
      { id: 'e4', kind: 'box', name: 'SportsCar', sysml: { metaclass: 'PartDefinition' } },
    ],
    relationships: [
      { from: 'e4', to: 'a', colour: 'red', line: 'dashed', sysml: { metaclass: 'Specialization' } },
      { from: 'a', to: 'b', label: 'Needs', colour: 'teal', sysml: { metaclass: 'Dependency' } },
      { from: 'a', to: 'c', label: 'Writes', colour: 'blue', line: 'dotted' },
    ],
  }

  it('are kept in the package at the end and come back', () => {
    const text = sysmlFormat.serialize(structuredClone(STYLED))
    expect(text).toContain('part def SportsCar :> Vehicle;')
    expect(text).toContain('        fill = "blue";')
    expect(text).toContain('        icons = "postgresql";')
    expect(text).toContain('        shape = "cylinder";')
    expect(text).toContain('        colour = "red";')
    expect(text).toContain('        style = "dashed";')
    expect(sysmlFormat.parse(text)).toEqual(STYLED)
  })

  it('given to an imported text, change only its package at the end; unedited, the text stays as it was', () => {
    const diagram = imported(SOURCE)
    named(diagram, 'Engine').fill = 'orange'
    diagram.relationships[0]!.colour = 'purple'
    const text = sysmlFormat.serialize(diagram)
    expect(text.startsWith(SOURCE)).toBe(true)
    const drawing = readSysmlDrawing(parseSysml(text))
    expect(drawing.boxes).toEqual([expect.objectContaining({ element: 'Vehicles::Engine', fill: 'orange' })])
    expect(drawing.lines).toEqual([expect.objectContaining({ source: 'Vehicles::Vehicle', target: 'Vehicles::Engine', metaclass: 'Dependency', colour: 'purple' })])
    const again = imported(text)
    expect(named(again, 'Engine').fill).toBe('orange')
    expect(again.relationships[0]).toMatchObject({ colour: 'purple', sysml: { metaclass: 'Dependency' } })
    expect(sysmlFormat.serialize(again)).toBe(text)
  })

  it('go from a view of the workspace into the text, and from the text into a workspace', () => {
    const read = readSysmlDiagram(SOURCE)
    let ws: Workspace = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram)
    const engine = ws.model.objects.find((object) => object.name === 'Engine')!.id
    ws = {
      ...ws,
      model: {
        objects: ws.model.objects.map((object) => (object.id === engine ? { ...object, fill: 'pink' as const, icons: ['rust'] } : object)),
        connections: ws.model.connections.map((connection) => ({ ...connection, colour: 'green' as const, line: 'dashed' as const })),
      },
    }
    const text = sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
    const back = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
    expect(() => validateWorkspace(back)).not.toThrow()
    expect(back.model.objects.find((object) => object.name === 'Engine')).toMatchObject({ fill: 'pink', icons: ['rust'] })
    expect(back.model.connections[0]).toMatchObject({ colour: 'green', line: 'dashed', sysml: { metaclass: 'Dependency' } })
  })
})

describe('the frame of C4 boundary around the boundary (J96)', () => {
  const ENCLOSED: Diagram = {
    level: 'component',
    title: 'Backend',
    elements: [
      { id: 'web', kind: 'container', name: 'Web App' },
      { id: 'signin', kind: 'component', name: 'Sign-in API' },
      { id: 'fleet', kind: 'softwareSystem', name: 'Fleet Registry', external: true },
    ],
    relationships: [
      { from: 'web', to: 'signin', label: 'Makes API calls to' },
      { from: 'signin', to: 'fleet', label: 'Gets bikes from' },
    ],
    boundary: { id: 'backend', kind: 'container', name: 'Backend', members: ['signin'] },
    enclosing: { id: 'ride', kind: 'softwareSystem', name: 'Ride Platform', members: ['web'] },
  }

  it('is a part around the boundary and its siblings, and comes back as the frame around', () => {
    const text = sysmlFormat.serialize(structuredClone(ENCLOSED))
    expect(text).toContain("part 'Ride Platform' {\n    part 'Web App';\n    part Backend {\n        part 'Sign-in API';\n    }\n}")
    expect(text).toContain('        role = "enclosing";')
    expect(sysmlFormat.parse(text)).toEqual(ENCLOSED)
  })
})

describe('the colour of the lines and boxes of cases, allocations and views (SysML 7/10 and 8/10)', () => {
  const sample = (name: string) => SYSML_ROUND_TRIPS.find((one) => one.name === name)!.text

  it('keeps the colour and line of an allocation and an include, and the colour of a use case', () => {
    for (const [name, metaclass, box] of [['round-trip-allocations-and-views', 'AllocationUsage', 'engine'], ['round-trip-cases', 'Include', 'Drive Vehicle']] as const) {
      const text = sample(name)
      const diagram = imported(text)
      const line = diagram.relationships.find((one) => one.sysml?.metaclass === metaclass)!
      line.colour = 'red'
      line.line = 'dotted'
      named(diagram, box).fill = 'yellow'
      const out = sysmlFormat.serialize(diagram)
      expect(out.startsWith(text.trimEnd()), name).toBe(true)
      const again = imported(out)
      expect(again.relationships.find((one) => one.sysml?.metaclass === metaclass && one.from === line.from && one.to === line.to), name).toMatchObject({ colour: 'red', line: 'dotted' })
      expect(named(again, box).fill, name).toBe('yellow')
      expect(sysmlFormat.serialize(again), name).toBe(out)
    }
  })
})

describe('the switch of a view inside a box, "Draw … around it" (J96)', () => {
  const NESTED = `package Vehicles {
    part def Vehicle {
        part engine : Engine;
    }
    part def Engine;
}
`
  const inside = (ws: Workspace, name: string) => findViewInside(ws, ws.model.objects.find((object) => object.name === name)!.id)!

  it('is kept in the layout of that view and read back: the box around follows it', () => {
    let ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(NESTED).diagram)
    // Vehicles is a plain box: not drawn around Vehicle's view unless switched on.
    expect(enclosingSwitch(ws, inside(ws, 'Vehicle').id)?.shown).toBe(false)
    ws = setViewEnclosing(ws, inside(ws, 'Vehicle').id, true)
    const text = sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
    expect(text.startsWith(NESTED)).toBe(true)
    expect(text).toContain('        attribute enclosing : ScalarValues::Boolean[0..1];\n')
    expect(text).toMatch(/viewName = "Vehicles::Vehicle";\n {8}boxes = \(\n[^)]*\)\n {8}\);\n {8}enclosing = true;\n/)
    expect(readSysmlLayout(parseSysml(text)).find((view) => view.view === 'Vehicles::Vehicle')?.enclosing).toBe(true)

    const back = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
    expect(() => validateWorkspace(back)).not.toThrow()
    expect(inside(back, 'Vehicle').enclosing).toBe(true)
    expect(enclosingSwitch(back, inside(back, 'Vehicle').id)?.shown).toBe(true)
    expect(inside(back, 'Vehicles').enclosing).toBeUndefined()
    // Exported unedited: the same text.
    expect(sysmlFormat.serialize(sysmlDiagramOfView(back, ROOT_VIEW_ID))).toBe(text)
    // Switched back to what its kind says: the switch goes from the text again.
    const off = setViewEnclosing(back, inside(back, 'Vehicle').id, undefined)
    expect(sysmlFormat.serialize(sysmlDiagramOfView(off, ROOT_VIEW_ID))).not.toContain('enclosing')
  })

  it('switched off where its kind would draw it, on a view of no cards, is kept too', () => {
    let ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(NESTED).diagram)
    // engine's view, inside Vehicle: as a C4 container, Vehicle would be drawn around it.
    ws = { ...ws, model: { ...ws.model, objects: ws.model.objects.map((object) => (object.name === 'Vehicle' ? { ...object, kind: 'container' as const } : object)) } }
    ws = ensureViewInside(ws, ws.model.objects.find((object) => object.name === 'engine')!.id)
    expect(enclosingSwitch(ws, inside(ws, 'engine').id)?.shown).toBe(true)
    ws = setViewEnclosing(ws, inside(ws, 'engine').id, false)
    const text = sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
    expect(text).toMatch(/viewName = "Vehicles::Vehicle::engine";\n {8}boxes = \(\);\n {8}enclosing = false;\n/)
    const back = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, readSysmlDiagram(text).diagram)
    expect(inside(back, 'engine').enclosing).toBe(false)
    expect(enclosingSwitch(back, inside(back, 'engine').id)?.shown).toBe(false)
    expect(sysmlFormat.serialize(sysmlDiagramOfView(back, ROOT_VIEW_ID))).toBe(text)
  })

  it("goes through the format as the box's `viewEnclosing`", () => {
    const SWITCHED: Diagram = {
      level: 'context',
      title: 'Overview',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'p', kind: 'box', name: 'Vehicles', shape: 'folder', sysml: { metaclass: 'Package' } },
        { id: 'v', kind: 'box', name: 'Vehicle', inside: 'p', viewEnclosing: true, sysml: { metaclass: 'PartDefinition' } },
      ],
      relationships: [],
    }
    const text = sysmlFormat.serialize(structuredClone(SWITCHED))
    expect(text).toContain('        viewName = "Vehicles::Vehicle";\n        boxes = ();\n        enclosing = true;\n')
    const back = sysmlFormat.parse(text)
    expect(back.elements.find((element) => element.name === 'Vehicle')?.viewEnclosing).toBe(true)
    expect(sysmlFormat.serialize(back)).toBe(text)
  })
})
