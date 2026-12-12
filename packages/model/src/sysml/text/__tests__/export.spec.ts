import { describe, expect, it } from 'vitest'
import { parseSysml, readSysmlDiagram, readSysmlLayout } from '../index'
import { runDiagramFormatContract } from '../../../diagram/contract'
import { DiagramFormatError, validateDiagram } from '../../../diagram/model'
import { diagramFormats, diagramWriters, getDiagramFormat } from '../../../diagram/format'
import { sysmlFormat } from '../../format'
import { sysmlDrawingOf } from '../../tree'
import type { Diagram, DiagramElement } from '../../../diagram/model'
import type { SysmlElement } from '../../model'

// The SysML v2 text written (SysML 3/10): a drawn model as fresh, idiomatic text with its layout
// at its end; an imported one from its own text, changed only where the model was edited.

runDiagramFormatContract(sysmlFormat)

/** J140's model, drawn: Vehicle with an attribute, a part and a port inside it, Engine, SportsCar specializing Vehicle. */
const DRAWN: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'e1', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] } },
    { id: 'e2', kind: 'box', name: 'fuel', inside: 'e1', sysml: { metaclass: 'PortUsage', type: 'FuelPort' } },
    { id: 'e3', kind: 'box', name: 'engine', inside: 'e1', sysml: { metaclass: 'PartUsage', type: 'Engine', multiplicity: '1' } },
    { id: 'e4', kind: 'box', name: 'Engine', sysml: { metaclass: 'PartDefinition', isAbstract: true, doc: 'What drives it.' } },
    { id: 'e5', kind: 'box', name: 'Sports Car', sysml: { metaclass: 'PartDefinition' } },
  ],
  relationships: [{ from: 'e5', to: 'e1', sysml: { metaclass: 'Specialization' } }],
  layout: {
    boxes: {
      e1: { x: 40, y: 40, width: 220, height: 160 },
      e2: { x: 30, y: 60.5, width: 20, height: 20 },
      e3: { x: 100, y: 100, width: 220, height: 120 },
      e4: { x: 340, y: 40, width: 220, height: 120 },
      e5: { x: 40, y: 280, width: 220, height: 120 },
    },
    lines: [],
  },
}

const LAYOUT_HEAD = `package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }`

const DRAWN_TEXT = `part def Vehicle {
    attribute mass : Real;
    port fuel : FuelPort;
    part engine : Engine[1];
}

abstract part def Engine {
    doc /* What drives it. */
}

part def 'Sports Car' :> Vehicle;

${LAYOUT_HEAD}
    metadata DiagramLayout {
        viewName = "Overview";
        boxes = (
            ("Vehicle", 40, 40, 220, 160),
            ("Engine", 340, 40, 220, 120),
            ("Sports Car", 40, 280, 220, 120)
        );
    }
    metadata DiagramLayout {
        viewName = "Vehicle";
        boxes = (
            ("Vehicle::fuel", 30, 60.5, 20, 20),
            ("Vehicle::engine", 100, 100, 220, 120)
        );
    }
}
`

/** A file of somebody's own: notes, a comment, a calculation the general view does not draw, a dependency. */
const SOURCE = `// Vehicles of our own.
package Vehicles {
    doc /* Cars and what drives them. */
    part def Vehicle {
        attribute mass : Real; // in kg
        attribute speed : Real;
        part engine : Engine[1];
    }

    part def Engine;
    part def SportsCar :> Vehicle {
        calc drive;
    }
    dependency from SportsCar to Engine;
}
`

/** The diagram of the source as the import reads it, for a test to edit as the workspace would. */
const imported = (text = SOURCE): Diagram => sysmlFormat.parse(text)
const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const edit = (diagram: Diagram, name: string, sysml: Partial<SysmlElement>): void => {
  const element = named(diagram, name)
  element.sysml = { ...element.sysml!, ...sysml }
}
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}

describe('the SysML v2 format', () => {
  it('is read and written, as .sysml', () => {
    expect(diagramFormats).toContain(sysmlFormat)
    expect(diagramWriters).toContain(sysmlFormat)
    expect(getDiagramFormat('sysml')).toBe(sysmlFormat)
    expect(sysmlFormat).toMatchObject({ id: 'sysml', name: 'SysML v2', fileExtension: 'sysml' })
  })

  it('says where a text does not read, with its line', () => {
    let thrown: unknown
    try {
      sysmlFormat.parse('package P {\n    part x : ;\n}\n')
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(DiagramFormatError)
    expect(thrown).toMatchObject({ line: 2, message: expect.stringContaining('Line 2, column 14') })
  })
})

describe('a drawn model written fresh', () => {
  it('is clean SysML v2: nested members, a feature typed, a specialization, the layout of each view at the end', () => {
    expect(sysmlFormat.serialize(structuredClone(DRAWN))).toBe(DRAWN_TEXT)
    expect(() => parseSysml(DRAWN_TEXT)).not.toThrow()
  })

  it('reads back as it was drawn: the same boxes, lines and places, and no copy of a text the model says in full', () => {
    expect(sysmlFormat.parse(DRAWN_TEXT)).toEqual(DRAWN)
  })

  it('writes a line of feature typing as the type, and one of membership as nesting', () => {
    const text = sysmlFormat.serialize({
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'a', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition' } },
        { id: 'b', kind: 'box', name: 'Engine', sysml: { metaclass: 'PartDefinition' } },
        { id: 'c', kind: 'box', name: 'engine', sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [
        { from: 'a', to: 'c', sysml: { metaclass: 'FeatureMembership' } },
        { from: 'c', to: 'b', sysml: { metaclass: 'FeatureTyping' } },
      ],
    })
    expect(text).toBe('part def Vehicle {\n    part engine : Engine;\n}\n\npart def Engine;\n')
  })

  it('names what a header points to as briefly as it is found from there, else by its qualified name', () => {
    const text = sysmlFormat.serialize({
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'p', kind: 'box', name: 'Vehicles', shape: 'folder', sysml: { metaclass: 'Package' } },
        { id: 'v', kind: 'box', name: 'Vehicle', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
        { id: 'q', kind: 'box', name: 'Power', shape: 'folder', sysml: { metaclass: 'Package' } },
        { id: 'b', kind: 'box', name: 'Battery', inside: 'q', sysml: { metaclass: 'PartDefinition' } },
        { id: 'e', kind: 'box', name: 'Electric', inside: 'p', sysml: { metaclass: 'PartDefinition' } },
      ],
      relationships: [
        { from: 'e', to: 'v', sysml: { metaclass: 'Specialization' } },
        { from: 'e', to: 'b', sysml: { metaclass: 'Specialization' } },
        { from: 'b', to: 'v', label: 'Powers', sysml: { metaclass: 'Dependency' } },
      ],
    })
    expect(text).toBe(
      'package Vehicles {\n    part def Vehicle;\n    part def Electric :> Vehicle, Power::Battery;\n}\n\npackage Power {\n    part def Battery;\n}\n\ndependency Powers from Power::Battery to Vehicles::Vehicle;\n',
    )
    const read = sysmlFormat.parse(text)
    expect(read.relationships.map((line) => [read.elements.find((element) => element.id === line.from)!.name, line.sysml?.metaclass])).toEqual([
      ['Electric', 'Specialization'],
      ['Electric', 'Specialization'],
      ['Battery', 'Dependency'],
    ])
  })

  it('keeps what SysML has no word for in the layout package: a C4 kind, a description, a technology, a plain line', () => {
    const diagram: Diagram = {
      level: 'container',
      title: 'Shop',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'api', kind: 'container', name: 'API', technology: 'Go', description: 'Takes orders', sysml: { metaclass: 'PartDefinition' } },
        { id: 'db', kind: 'container', name: 'Database', technology: 'PostgreSQL' },
      ],
      relationships: [{ from: 'api', to: 'db', label: 'Reads from', technology: 'SQL' }],
    }
    const text = sysmlFormat.serialize(structuredClone(diagram))
    expect(text).toContain('part def API;')
    expect(text).toContain('part Database;')
    expect(text).toContain("dependency 'Reads from' from API to Database;")
    expect(text).toContain('metadata DiagramBox {')
    expect(sysmlFormat.parse(text)).toEqual(diagram)
  })
})

describe('an imported text written back', () => {
  it('is the same text, byte for byte, when nothing was edited', () => {
    const diagram = imported()
    expect(diagram.sysmlSource?.text).toBe(SOURCE)
    expect(sysmlFormat.serialize(diagram)).toBe(SOURCE)
  })

  it('renames an element and every name that points to it, and nothing else', () => {
    const diagram = imported()
    named(diagram, 'Vehicle').name = 'Car'
    expect(changed(SOURCE, sysmlFormat.serialize(diagram))).toEqual([
      '-    part def Vehicle {',
      '-        attribute mass : Real; // in kg',
      '-        attribute speed : Real;',
      '-        part engine : Engine[1];',
      '-    }',
      '-',
      '-    part def Engine;',
      '-    part def SportsCar :> Vehicle {',
      '+    part def Car {',
      '+        attribute mass : Real; // in kg',
      '+        attribute speed : Real;',
      '+        part engine : Engine[1];',
      '+    }',
      '+',
      '+    part def Engine;',
      '+    part def SportsCar :> Car {',
    ])
    const engine = imported()
    named(engine, 'Engine').name = 'Motor'
    const text = sysmlFormat.serialize(engine)
    expect(text).toContain('part engine : Motor[1];')
    expect(text).toContain('part def Motor;')
    expect(text).toContain('dependency from SportsCar to Motor;')
  })

  it('renames an attribute of a compartment: only its line changes, its note stays', () => {
    const diagram = imported()
    edit(diagram, 'Vehicle', { attributes: [{ name: 'weight', type: 'Real' }, { name: 'speed', type: 'Real' }] })
    expect(changed(SOURCE, sysmlFormat.serialize(diagram))).toEqual(['-        attribute mass : Real; // in kg', '+        attribute weight : Real; // in kg'])
  })

  it('adds and takes out an attribute of a compartment', () => {
    const diagram = imported()
    edit(diagram, 'Vehicle', { attributes: [{ name: 'mass', type: 'Real' }, { name: 'speed', type: 'Real' }, { name: 'range', type: 'Real', multiplicity: '1' }] })
    expect(changed(SOURCE, sysmlFormat.serialize(diagram))).toEqual(['+        attribute range : Real[1];'])
    const fewer = imported()
    edit(fewer, 'Vehicle', { attributes: [{ name: 'speed', type: 'Real' }] })
    expect(changed(SOURCE, sysmlFormat.serialize(fewer))).toEqual(['-        attribute mass : Real; // in kg'])
  })

  it('changes a type, a multiplicity, abstract, a direction and a doc in place', () => {
    const diagram = imported()
    edit(diagram, 'engine', { type: 'Motor', multiplicity: '0..1', direction: 'in', isAbstract: true })
    edit(diagram, 'Engine', { doc: 'What drives it.' })
    edit(diagram, 'Vehicles', { doc: undefined })
    expect(changed(SOURCE, sysmlFormat.serialize(diagram))).toEqual([
      '-    doc /* Cars and what drives them. */',
      '-    part def Vehicle {',
      '-        attribute mass : Real; // in kg',
      '-        attribute speed : Real;',
      '-        part engine : Engine[1];',
      '-    }',
      '-',
      '-    part def Engine;',
      '+    part def Vehicle {',
      '+        attribute mass : Real; // in kg',
      '+        attribute speed : Real;',
      '+        in abstract part engine : Motor[0..1];',
      '+    }',
      '+',
      '+    part def Engine {',
      '+        doc /* What drives it. */',
      '+    }',
    ])
  })

  it('adds a drawn box in its owner, or at the end of the file, and takes a deleted one out with its line', () => {
    const diagram = imported()
    diagram.elements.push(
      { id: 'w', kind: 'box', name: 'wheel', inside: named(diagram, 'Vehicle').id, sysml: { metaclass: 'PartUsage', type: 'Wheel', multiplicity: '4' } },
      { id: 'x', kind: 'box', name: 'Wheel', sysml: { metaclass: 'PartDefinition' } },
    )
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        part engine : Engine[1];\n        part wheel : Wheel[4];\n    }')
    expect(text.endsWith('}\n\npart def Wheel;\n')).toBe(true)

    const fewer = imported()
    const engine = named(fewer, 'Engine').id
    fewer.elements = fewer.elements.filter((element) => element.id !== engine)
    fewer.relationships = fewer.relationships.filter((line) => line.from !== engine && line.to !== engine)
    expect(changed(SOURCE, sysmlFormat.serialize(fewer))).toEqual([
      '-    part def Engine;',
      '-    part def SportsCar :> Vehicle {',
      '-        calc drive;',
      '-    }',
      '-    dependency from SportsCar to Engine;',
      '+    part def SportsCar :> Vehicle {',
      '+        calc drive;',
      '+    }',
    ])
  })

  it('moves a box into another owner', () => {
    const diagram = imported()
    named(diagram, 'engine').inside = named(diagram, 'SportsCar').id
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        attribute speed : Real;\n    }')
    expect(text).toContain('    part def SportsCar :> Vehicle {\n        calc drive;\n        part engine : Engine[1];\n    }')
  })

  it('adds and takes out the lines of a header and dependencies', () => {
    const diagram = imported()
    const [vehicle, engine, car] = ['Vehicle', 'Engine', 'SportsCar'].map((name) => named(diagram, name).id)
    diagram.relationships = [
      { from: car!, to: engine!, sysml: { metaclass: 'Specialization' } },
      { from: engine!, to: vehicle!, label: 'Moves', sysml: { metaclass: 'Dependency' } },
    ]
    expect(changed(SOURCE, sysmlFormat.serialize(diagram))).toEqual([
      '-    part def SportsCar :> Vehicle {',
      '-        calc drive;',
      '-    }',
      '-    dependency from SportsCar to Engine;',
      '-}',
      '+    part def SportsCar :> Engine {',
      '+        calc drive;',
      '+    }',
      '+}',
      '+',
      '+dependency Moves from Vehicles::Engine to Vehicles::Vehicle;',
    ])
  })

  it('writes the layout at the end, in place of one the text had; the same layout changes nothing', () => {
    const diagram = imported()
    const id = (name: string) => named(diagram, name).id
    diagram.title = 'Overview'
    diagram.layout = { boxes: { [id('Vehicles')]: { x: 40, y: 40, width: 220, height: 120 }, [id('Engine')]: { x: 300, y: 40, width: 220, height: 120 } }, lines: [] }
    const laidOut = sysmlFormat.serialize(diagram)
    expect(laidOut.startsWith(SOURCE)).toBe(true)
    expect(readSysmlLayout(parseSysml(laidOut))).toEqual([
      { view: 'Overview', boxes: [{ element: 'Vehicles', x: 40, y: 40, width: 220, height: 120 }] },
      { view: 'Vehicles', boxes: [{ element: 'Vehicles::Engine', x: 300, y: 40, width: 220, height: 120 }] },
    ])
    // Read again with its layout and written back: the same text.
    const again = sysmlFormat.parse(laidOut)
    expect(sysmlFormat.serialize(again)).toBe(laidOut)
    // Moved: the layout is written anew in its place, the rest stays.
    again.layout!.boxes[named(again, 'Engine').id] = { x: 500, y: 40, width: 220, height: 120 }
    expect(changed(laidOut, sysmlFormat.serialize(again))).toEqual(['-            ("Vehicles::Engine", 300, 40, 220, 120)', '+            ("Vehicles::Engine", 500, 40, 220, 120)'])
  })

  it('leaves the layout of the text as it was when the places are those it was imported with', () => {
    const diagram = imported()
    diagram.title = 'Overview'
    diagram.layout = { boxes: { [named(diagram, 'Vehicles').id]: { x: 40, y: 40, width: 220, height: 120 } }, lines: [] }
    // What the import placed is what the export would write: the text stays as it was.
    diagram.sysmlSource = { ...diagram.sysmlSource!, layout: sysmlDrawingOf(diagram, true) }
    expect(sysmlFormat.serialize(structuredClone(diagram))).toBe(SOURCE)
    // Renamed only: still as it was, but for the name.
    named(diagram, 'Engine').name = 'Motor'
    expect(sysmlFormat.serialize(structuredClone(diagram))).toBe(SOURCE.replaceAll('Engine', 'Motor'))
    // Moved: the layout is written.
    diagram.layout!.boxes[named(diagram, 'Vehicles').id] = { x: 400, y: 40, width: 220, height: 120 }
    expect(sysmlFormat.serialize(diagram)).toContain('("Vehicles", 400, 40, 220, 120)')
  })

  it('reads its own export back: the same boxes and kept text, valid', () => {
    const diagram = imported()
    named(diagram, 'Vehicle').name = 'Car'
    const read = readSysmlDiagram(sysmlFormat.serialize(diagram)).diagram
    expect(() => validateDiagram(read)).not.toThrow()
    expect(read.elements.map((element) => element.name)).toEqual(diagram.elements.map((element) => element.name))
    expect(named(read, 'SportsCar').sysml?.unmapped).toEqual(['calc drive;'])
  })
})
