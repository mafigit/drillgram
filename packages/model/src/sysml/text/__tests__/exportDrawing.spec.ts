import { describe, expect, it } from 'vitest'
import { parseSysml, readSysmlDiagram, readSysmlDrawing } from '../index'
import { sysmlFormat } from '../../format'
import { sysmlDiagramOfView } from '../../view'
import { ROOT_VIEW_ID, emptyWorkspace, importDiagram, validateWorkspace } from '../../../index'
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
