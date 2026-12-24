import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, readSysmlDiagram, sysmlLayoutText, SysmlSyntaxError } from '../index'
import { validateDiagram } from '../../../diagram/model'
import type { DiagramElement } from '../../../diagram/model'
import type { SysmlTextDocument, SysmlTextElement } from '../index'

// SysML v2 text read into boxes and lines (SysML 2/10): what the general view draws becomes boxes
// with `sysml` data, what it does not is kept as its text on its owner. Our own small examples.

const VEHICLES = `package Vehicles {
    doc /* Cars and what drives them. */
    import ScalarValues::*;
    abstract part def Vehicle {
        attribute mass : Real;
        in attribute <v> speed : Real[1] = 0;
        port fuel : ~FuelPort;
        part engine : Engine[0..1];
        calc drive;
    }
    part def Engine;
    part def SportsCar :> Vehicle, Base::Thing;
    port def FuelPort;
    item def Fuel;
    part car : SportsCar {
        part :>> engine;
        part spare :> engine;
    }
    dependency Needs from Engine to Fuel;
    dependency from Engine to ISQ::Mass;
}
package Power {
    attribute def Voltage;
}
`

const byName = (elements: DiagramElement[], name: string) => elements.find((element) => element.name === name)!

describe('SysML v2 text read into boxes and lines', () => {
  it('makes a box of each package, definition and usage of the general view, nested in its owner', () => {
    const { diagram } = readSysmlDiagram(VEHICLES)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(diagram.notation).toBe('sysmlGeneral')
    const names = diagram.elements.map((element) => [element.name, element.sysml?.metaclass])
    expect(names).toEqual([
      ['Vehicles', 'Package'],
      ['Vehicle', 'PartDefinition'],
      ['fuel', 'PortUsage'],
      ['engine', 'PartUsage'],
      ['Engine', 'PartDefinition'],
      ['SportsCar', 'PartDefinition'],
      ['FuelPort', 'PortDefinition'],
      ['Fuel', 'ItemDefinition'],
      ['car', 'PartUsage'],
      ['engine', 'PartUsage'],
      ['spare', 'PartUsage'],
      ['Power', 'Package'],
      ['Voltage', 'AttributeDefinition'],
    ])
    const vehicles = byName(diagram.elements, 'Vehicles')
    const vehicle = byName(diagram.elements, 'Vehicle')
    expect(vehicles).toMatchObject({ kind: 'box', shape: 'folder' })
    expect(vehicles.inside).toBeUndefined()
    expect(vehicle.inside).toBe(vehicles.id)
    expect(diagram.elements.filter((element) => element.inside === vehicle.id).map((element) => element.name)).toEqual(['fuel', 'engine'])
  })

  it('reads what a box shows: abstract, its attributes as rows, a usage its type, multiplicity and conjugation, a package its doc', () => {
    const { diagram } = readSysmlDiagram(VEHICLES)
    const vehicle = byName(diagram.elements, 'Vehicle')
    expect(vehicle.sysml).toMatchObject({
      metaclass: 'PartDefinition',
      isAbstract: true,
      attributes: [
        { name: 'mass', type: 'Real' },
        { name: 'speed', shortName: 'v', type: 'Real', multiplicity: '1', direction: 'in' },
      ],
    })
    expect(byName(diagram.elements, 'fuel').sysml).toMatchObject({ metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true })
    expect(diagram.elements.find((element) => element.name === 'engine' && element.inside === vehicle.id)!.sysml).toMatchObject({ type: 'Engine', multiplicity: '0..1' })
    expect(byName(diagram.elements, 'Vehicles').sysml).toMatchObject({ metaclass: 'Package', doc: 'Cars and what drives them.' })
  })

  it('draws specializations, subsettings, redefinitions and dependencies between boxes; a name the file does not have is no line', () => {
    const { diagram } = readSysmlDiagram(VEHICLES)
    const name = (id: string) => {
      const element = diagram.elements.find((one) => one.id === id)!
      const owner = diagram.elements.find((one) => one.id === element.inside)
      return owner?.sysml?.metaclass === 'Package' || owner === undefined ? element.name : `${owner.name}.${element.name}`
    }
    const lines = diagram.relationships.map((r) => [name(r.from), r.sysml?.metaclass, name(r.to), r.label])
    expect(lines).toEqual([
      ['SportsCar', 'Specialization', 'Vehicle', undefined],
      ['car.engine', 'Redefinition', 'Vehicle.engine', undefined],
      ['car.spare', 'Subsetting', 'car.engine', undefined],
      ['Engine', 'Dependency', 'Fuel', 'Needs'],
    ])
    // A typing is the usage's type, said on its card, not a line.
    expect(diagram.relationships.some((r) => r.sysml?.metaclass === 'FeatureTyping')).toBe(false)
  })

  it('keeps what the general view does not draw as its text, untouched, on its owner; at the top on the source', () => {
    const text = `${VEHICLES}// the end
calc def Drive {
    // first
    then calc start;
}
private import Power::*;
`
    const { diagram } = readSysmlDiagram(text)
    expect(byName(diagram.elements, 'Vehicles').sysml?.unmapped).toEqual(['import ScalarValues::*;', 'dependency from Engine to ISQ::Mass;'])
    expect(byName(diagram.elements, 'Vehicle').sysml?.unmapped).toEqual(['calc drive;'])
    expect(byName(diagram.elements, 'Engine').sysml?.unmapped).toBeUndefined()
    expect(diagram.sysmlSource).toEqual({
      id: 's1',
      text,
      unmapped: ['calc def Drive {\n    // first\n    then calc start;\n}', 'private import Power::*;'],
    })
  })

  it('makes a box of an attribute or a port a row cannot say, and keeps a second doc', () => {
    const { diagram } = readSysmlDiagram(`part def Tank {
    doc /* First. */
    doc /* Second. */
    attribute level : Real { attribute unit; }
    attribute :>> capacity;
    port def Inner;
}
`)
    const tank = byName(diagram.elements, 'Tank')
    expect(tank.sysml).toMatchObject({ metaclass: 'PartDefinition', doc: 'First.', unmapped: ['doc /* Second. */'] })
    expect(tank.sysml?.attributes).toBeUndefined()
    expect(diagram.elements.filter((element) => element.inside === tank.id).map((element) => [element.name, element.sysml?.metaclass])).toEqual([
      ['level', 'AttributeUsage'],
      ['capacity', 'AttributeUsage'],
      ['Inner', 'PortDefinition'],
    ])
    expect(byName(diagram.elements, 'level').sysml?.attributes).toEqual([{ name: 'unit' }])
  })

  it('finds each box in its source again: the path of member indexes, and the qualified name where it has one', () => {
    const { diagram } = readSysmlDiagram(VEHICLES)
    const document = parseSysml(diagram.sysmlSource!.text)
    for (const element of diagram.elements) {
      const origin = element.sysml!.origin!
      expect(origin.source).toBe('s1')
      const found = follow(document, origin.path)
      expect(found.effectiveName ?? found.name).toBe(element.name)
      expect(origin.qualifiedName).toBe(found.qualifiedName)
    }
    // An element without a name of its own has no qualified name: its path finds it.
    const redefined = diagram.elements.filter((element) => element.name === 'engine')[1]!
    expect(redefined.sysml!.origin).toEqual({ source: 's1', path: [0, 7, 0] })
  })

  it('takes the places of the layout annotation, each box on the view inside its owner, and leaves the layout out', () => {
    const layout = sysmlLayoutText([
      { view: 'Overview', boxes: [{ element: 'Power', x: 40, y: 40, width: 220, height: 120 }, { element: 'Vehicles', x: 400, y: 40, width: 240, height: 120 }] },
      { view: 'Vehicles', boxes: [{ element: 'Vehicles::Engine', x: 10, y: 20, width: 230, height: 140 }, { element: 'Nowhere::Else', x: 0, y: 0, width: 1, height: 1 }] },
      { view: 'Vehicles::Vehicle', boxes: [{ element: 'Vehicles::Vehicle::engine', x: 80, y: 90, width: 220, height: 120 }] },
    ])
    const { diagram, places } = readSysmlDiagram(`${VEHICLES}${layout}\n`)
    const id = (name: string, inside?: string) => diagram.elements.find((e) => e.name === name && (inside === undefined || e.inside === byName(diagram.elements, inside).id))!.id
    expect(places).toEqual({
      [id('Vehicles')]: { x: 400, y: 40, width: 240, height: 120 },
      [id('Power')]: { x: 40, y: 40, width: 220, height: 120 },
      [id('Engine')]: { x: 10, y: 20, width: 230, height: 140 },
      [id('engine', 'Vehicle')]: { x: 80, y: 90, width: 220, height: 120 },
    })
    expect(diagram.elements.some((element) => element.name === 'DiagramLayouts')).toBe(false)
    expect(diagram.sysmlSource?.unmapped).toBeUndefined()
  })

  it('says where a text does not read, with its line and column, and reads nothing', () => {
    let thrown: unknown
    try {
      readSysmlDiagram('package P {\n    part def A;\n    part x : ;\n}\n')
    } catch (error) {
      thrown = error
    }
    expect(thrown).toBeInstanceOf(SysmlSyntaxError)
    expect(thrown).toMatchObject({ line: 3, column: 14 })
  })

  it('reads a file with nothing the general view draws as no boxes, its text kept', () => {
    const { diagram } = readSysmlDiagram('calc def Drive;\n')
    expect(diagram.elements).toEqual([])
    expect(diagram.sysmlSource).toMatchObject({ unmapped: ['calc def Drive;'] })
  })

  it('tells the lines of headers left out as their name finds nothing, where the text has boxes so named', () => {
    // wheel has Vehicle's Engine by way of Power alone, whose header asks for it: the name finds nothing (KerML 8.2.3.5).
    const ring = `occurrence Vehicle {
    occurrence Engine {
        occurrence 'Front Wheel' :> Vehicle;
    }
}
occurrence wheel :> $::wheel::Power {
    occurrence Power :> Engine::'Front Wheel';
}
`
    const read = readSysmlDiagram(ring)
    expect(read.diagram.relationships).toHaveLength(2)
    expect(read.leftOut).toEqual(["wheel::Power refers to Engine::'Front Wheel', which could not be found; the line was left out."])
    expect(readSysmlDiagram(ring.replace(':> Engine::', ':> Vehicle::Engine::')).leftOut).toEqual([])
    // By a short name, over two lines, from a box named by what it redefines: one line each.
    expect(readSysmlDiagram("part def Car { part def <e> Engine; }\npart def Bus :> e;\npart van { part :>> Car::\n    e::Engine; }").leftOut).toEqual([
      'Bus refers to e, which could not be found; the line was left out.',
      'van::Engine refers to Car:: e::Engine, which could not be found; the line was left out.',
    ])
  })

  it('says nothing of a name that may come from outside the text, though another box is called so', () => {
    expect(readSysmlDiagram(VEHICLES).leftOut).toEqual([])
    for (const text of [
      // The names of the standard library, or one the text has no other box of.
      'part def Part;\npart def Car :> Parts::Part, ISQ::MassValue;\npart def Bus { part engine :>> engine; part :>> wheel; }',
      // Inherited: from what is not in the text, by a part between, and by a type.
      'item def Wire :> Curve { item :>> span; }\nitem def Bridge { item span; }',
      'item def Wire :> Curve;\nitem def Cable :> Wire { item :>> span; }\nitem def Bridge { item span; }',
      'part car : Lib::Car { part inner { part belt :> span; } }\npart bridge { part span; }',
      // Imported into an owner, or by an alias.
      'package Trip { private import Elsewhere::*; part truck :> lorry; }\npackage Yard { part lorry; }',
      'package Trip { alias lorry for Elsewhere::lorry; part truck :> lorry; }\npackage Yard { part lorry; }',
      // Of what was found on the way: the yard has more than the text says.
      'package Yard { public import Elsewhere::*; }\npart truck :> Yard::lorry;\npart depot { part lorry; }',
    ]) expect(readSysmlDiagram(text).leftOut, text).toEqual([])
    // The same without what leads out of the text.
    expect(readSysmlDiagram('item def Wire { item :>> span; }\nitem def Bridge { item span; }').leftOut).toEqual(['Wire::span refers to span, which could not be found; the line was left out.'])
  })

  it('draws the lines to what a perform of no name of its own is called by', () => {
    // `perform Tasks::steer;` is called steer, as what it performs is: the names below it are in the text.
    const text = `package Tasks {
    action steer { action turn; }
    part base { perform Tasks::steer; }
    part car :> base {
        perform action :>> steer { action :>> turn; }
    }
}
`
    const { diagram, leftOut } = readSysmlDiagram(text)
    expect(leftOut).toEqual([])
    const names = new Map(diagram.elements.map((one) => [one.id, one.name]))
    expect(diagram.relationships.map((line) => `${names.get(line.from)} ${line.sysml?.metaclass} ${names.get(line.to)}`)).toEqual(['car Subsetting base', 'steer Redefinition perform action', 'turn Redefinition turn'])
  })

  it('draws a line to the box a name stands for, where it finds what is no box', () => {
    const lines = (text: string) => {
      const { diagram } = readSysmlDiagram(text)
      const names = new Map(diagram.elements.map((one) => [one.id, one.name]))
      return diagram.relationships.map((line) => `${names.get(line.from)} ${line.sysml?.metaclass} ${names.get(line.to)}`).sort()
    }
    // In B `mass` is what B inherits, `require mass;` of A: for the box, the requirement it refers to.
    expect(lines('package P {\n    requirement mass;\n    requirement def A { require mass; }\n    requirement def B :> A { require mass; requirement light :> mass; }\n}\n')).toEqual(['A Require mass', 'B Require mass', 'B Specialization A', 'light Subsetting mass'])
    // By an import that leads back to the statement itself.
    expect(lines('package P {\n    requirement mass;\n    part car {\n        private import Safe::*;\n        requirement Safe { require mass; }\n    }\n}\n')).toEqual(['Safe Require mass'])
    // A connection, a dependency and a succession alike.
    expect(lines('part engine;\npart wheel;\npart car {\n    variant engine;\n    connect engine to wheel;\n    dependency from engine to wheel;\n}\n')).toEqual(['engine ConnectionUsage wheel', 'engine Dependency wheel'])
  })

  it('tells what a header lost, not the names that wait for it: these may be found once it is mended', () => {
    const text = 'part def Car { part def Motor { part rod; } }\npart def Bus :> Motor { part :>> rod; }'
    expect(readSysmlDiagram(text).leftOut).toEqual(['Bus refers to Motor, which could not be found; the line was left out.'])
  })

  it('tells five lines left out, then how many more', () => {
    const cars = (n: number) => `part def Car { part def Engine; }\n${Array.from({ length: n }, (_, at) => `part def E${at + 1} :> Engine;`).join('\n')}`
    const told = (n: number) => `E${n} refers to Engine, which could not be found; the line was left out.`
    expect(readSysmlDiagram(cars(5)).leftOut).toEqual([1, 2, 3, 4, 5].map(told))
    expect(readSysmlDiagram(cars(8)).leftOut).toEqual([...[1, 2, 3, 4, 5].map(told), 'And 3 more.'])
  })

  it('accounts for every element of any text: a box, a row, a doc, a line, or text kept on its owner', () => {
    fc.assert(
      fc.property(model, (text) => {
        const { diagram } = readSysmlDiagram(text)
        expect(() => validateDiagram(diagram)).not.toThrow()
        const document = parseSysml(text)
        const boxes = new Map(diagram.elements.map((element) => [follow(document, element.sysml!.origin!.path), element]))
        for (const element of document.all()) {
          if (boxes.has(element)) continue
          const owner = element.owner === undefined ? undefined : boxes.get(element.owner)
          // Inside text that is kept, it is kept with it.
          if (element.owner !== undefined && owner === undefined) continue
          const kept = owner === undefined ? diagram.sysmlSource?.unmapped : owner.sysml?.unmapped
          const isRow = owner?.sysml?.attributes?.some((row) => row.name === element.name) || owner?.sysml?.ports?.some((row) => row.name === element.name)
          const isDoc = element.metaclass === 'Documentation' && owner?.sysml?.doc === element.annotation?.body.trim()
          const isLine = element.metaclass === 'Dependency' && diagram.relationships.some((r) => r.sysml?.metaclass === 'Dependency')
          expect(kept?.includes(element.text) || isRow || isDoc || isLine, element.text).toBe(true)
        }
      }),
      { numRuns: 200 },
    )
  })
})

/** The element at a path of member indexes, from the top of the file. */
function follow(document: SysmlTextDocument, path: number[]): SysmlTextElement {
  let members = document.elements
  let found: SysmlTextElement | undefined
  for (const index of path) {
    found = members[index]
    members = found!.members
  }
  return found!
}

// Texts of our own grammar: packages, definitions and usages of the general view and of other
// kinds, with bodies, docs, imports and dependencies.
const name = fc.constantFrom('A', 'B', 'Car', 'Engine', 'mass', 'wheel', "'Front Wheel'")
const leaf = fc.oneof(
  fc.tuple(fc.constantFrom('part def', 'port def', 'item def', 'attribute def', 'action def', 'state def'), name).map(([k, n]) => `${k} ${n};`),
  fc.tuple(fc.constantFrom('part', 'port', 'item', 'attribute', 'action'), name, fc.option(name)).map(([k, n, t]) => `${k} ${n}${t ? ` : ${t}` : ''};`),
  fc.tuple(name, name).map(([a, b]) => `part def ${a} :> ${b};`),
  fc.tuple(name, name).map(([a, b]) => `dependency from ${a} to ${b};`),
  name.map((n) => `import ${n}::*;`),
  fc.constant('doc /* A note. */'),
  fc.constant('comment /* Said. */'),
)
const member: fc.Arbitrary<string> = fc.letrec((tie) => ({
  member: fc.oneof(
    { depthSize: 'small' },
    leaf,
    fc.tuple(fc.constantFrom('package', 'part def', 'part', 'action def', 'attribute'), name, fc.array(tie('member') as fc.Arbitrary<string>, { maxLength: 4 })).map(
      ([k, n, inner]) => `${k} ${n} {\n${inner.map((line) => `    ${line.replace(/\n/g, '\n    ')}`).join('\n')}\n}`,
    ),
  ),
})).member as fc.Arbitrary<string>
const model = fc.array(member, { minLength: 1, maxLength: 5 }).map((members) => `${members.join('\n')}\n`)
