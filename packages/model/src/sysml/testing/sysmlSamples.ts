import { validateDiagram } from '../../diagram/model'
import { isSysmlToken, parseSysml, readSysmlDiagram, readSysmlLayout, sysmlLayoutMember, SysmlTextEditor, writeSysml, writeSysmlLayout } from '../text'
import type { SysmlMemberDescription, SysmlTextElement, SysmlViewLayout } from '../text'

// SysML v2 texts of our own that the official examples check (SysML 10/10, deploy/sysml-check)
// hands to the pilot implementation of the same release, which must read them without an error
// with its standard library loaded: what our writer, our text editor and the layout annotation
// write is read by other tools too. Our own small models, nothing of the Release repository (#91).
// apps/web `lib/__tests__/sysmlSamples.spec.ts` checks each with our own parser and writes them out
// for the check (DRILLGRAM_SYSML_SAMPLES).

export interface SysmlSample {
  /** A file name without its extension. */
  name: string
  text: string
}

/** J139's model as it is drawn: part def Vehicle with an attribute and a part, Engine, SportsCar specializing Vehicle. */
const GENERAL_VIEW: SysmlMemberDescription[] = [
  {
    kind: 'element',
    metaclass: 'Package',
    name: 'Vehicles',
    members: [
      { kind: 'text', text: 'private import ScalarValues::*;' },
      {
        kind: 'element',
        metaclass: 'PartDefinition',
        name: 'Vehicle',
        members: [
          { kind: 'element', metaclass: 'AttributeUsage', name: 'mass', type: 'Real' },
          { kind: 'element', metaclass: 'PartUsage', name: 'engine', type: 'Engine' },
        ],
      },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Engine' },
      { kind: 'element', metaclass: 'PartDefinition', name: 'SportsCar', specializes: ['Vehicle'] },
    ],
  },
]

const GENERAL_VIEW_LAYOUT: SysmlViewLayout[] = [
  {
    view: 'Overview',
    boxes: [{ element: 'Vehicles', x: 40, y: 40, width: 600, height: 400 }],
  },
  {
    view: 'Vehicles',
    boxes: [
      { element: 'Vehicles::Vehicle', x: 40, y: 40, width: 220, height: 120 },
      { element: 'Vehicles::Engine', x: 320, y: 40, width: 160, height: 80 },
      { element: 'Vehicles::SportsCar', x: 40, y: 240, width: 160, height: 80 },
    ],
  },
  { view: 'Vehicles::Vehicle', boxes: [{ element: 'Vehicles::Vehicle::engine', x: 20, y: 60, width: 160, height: 60 }] },
]

/** Every part of a header the writer writes: short names, quoted names, abstract, directions, conjugated ports, multiplicities, values with units, redefinitions, docs of several lines. */
const FEATURES: SysmlMemberDescription[] = [
  {
    kind: 'element',
    metaclass: 'Package',
    name: 'Car Parts',
    shortName: 'CP',
    doc: 'The parts of a car.\nWritten by drillgram.',
    members: [
      { kind: 'text', text: 'private import ScalarValues::*;' },
      { kind: 'text', text: 'private import ISQ::*;' },
      { kind: 'text', text: 'private import SI::*;' },
      { kind: 'element', metaclass: 'ItemDefinition', name: 'Fuel' },
      { kind: 'element', metaclass: 'AttributeDefinition', name: 'Voltage', specializes: ['Real'] },
      {
        kind: 'element',
        metaclass: 'PortDefinition',
        name: 'FuelPort',
        members: [{ kind: 'element', metaclass: 'ItemUsage', name: 'fuel', direction: 'out', type: 'Fuel' }],
      },
      {
        kind: 'element',
        metaclass: 'PortDefinition',
        name: 'Plug',
        members: [{ kind: 'element', metaclass: 'AttributeUsage', name: 'voltage', direction: 'inout', type: 'Voltage' }],
      },
      {
        kind: 'element',
        metaclass: 'PartDefinition',
        name: 'Vehicle',
        shortName: 'V',
        isAbstract: true,
        doc: 'Anything that moves people.\nA `*` in a doc and a /* too.',
        members: [
          { kind: 'element', metaclass: 'AttributeUsage', name: 'mass', type: 'MassValue', value: '1500 [kg]' },
          { kind: 'element', metaclass: 'AttributeUsage', name: 'seats', type: 'Integer', multiplicity: '1', value: '4' },
          { kind: 'element', metaclass: 'PortUsage', name: 'fuelIn', direction: 'in', type: 'FuelPort', isConjugated: true },
          { kind: 'element', metaclass: 'PortUsage', name: 'charge', type: 'Plug', multiplicity: '0..1' },
          { kind: 'element', metaclass: 'PartUsage', name: 'engine', type: 'Engine', multiplicity: '[0..1]' },
          { kind: 'element', metaclass: 'PartUsage', name: 'wheels', type: "'Front Wheel'", multiplicity: '[2..*]' },
        ],
      },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Engine' },
      { kind: 'element', metaclass: 'PartDefinition', name: 'V8', specializes: ['Engine'] },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Front Wheel' },
      {
        kind: 'element',
        metaclass: 'PartDefinition',
        name: 'Sports Car',
        specializes: ['Vehicle'],
        members: [
          { kind: 'element', metaclass: 'PartUsage', name: 'engine', type: 'V8', redefines: ['Vehicle::engine'] },
          { kind: 'element', metaclass: 'PartUsage', name: 'spare', type: "'Front Wheel'", specializes: ['wheels'] },
        ],
      },
      { kind: 'element', metaclass: 'PartUsage', name: 'myCar', type: "'Sports Car'" },
      { kind: 'element', metaclass: 'Package', name: 'Empty' },
    ],
  },
]

/** Every relationship the writer writes as a statement, each between ends it may join. */
const RELATIONSHIPS: SysmlMemberDescription[] = [
  {
    kind: 'element',
    metaclass: 'Package',
    name: 'Fuel System',
    members: [
      { kind: 'text', text: 'private import ScalarValues::*;' },
      { kind: 'element', metaclass: 'ItemDefinition', name: 'Fuel' },
      { kind: 'element', metaclass: 'PortDefinition', name: 'FuelPort', members: [{ kind: 'element', metaclass: 'ItemUsage', name: 'fuel', direction: 'out', type: 'Fuel' }] },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Tank', members: [{ kind: 'element', metaclass: 'PortUsage', name: 'fuelOut', type: 'FuelPort' }] },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Engine', members: [{ kind: 'element', metaclass: 'PortUsage', name: 'fuelIn', type: 'FuelPort', isConjugated: true }] },
      { kind: 'element', metaclass: 'RequirementDefinition', name: 'Range', doc: 'The car goes 500 km on a full tank.' },
      {
        kind: 'element',
        metaclass: 'PartDefinition',
        name: 'Car',
        members: [
          { kind: 'element', metaclass: 'PartUsage', name: 'tank', type: 'Tank' },
          { kind: 'element', metaclass: 'PartUsage', name: 'engine', type: 'Engine' },
          { kind: 'element', metaclass: 'AttributeUsage', name: 'level', type: 'Real' },
          { kind: 'element', metaclass: 'AttributeUsage', name: 'shown', type: 'Real' },
          { kind: 'element', metaclass: 'ActionUsage', name: 'fill' },
          { kind: 'element', metaclass: 'ActionUsage', name: 'drive' },
          { kind: 'relationship', relationship: 'connect', source: 'tank.fuelOut', target: 'engine.fuelIn' },
          { kind: 'relationship', relationship: 'flow', source: 'tank.fuelOut.fuel', target: 'engine.fuelIn.fuel' },
          { kind: 'relationship', relationship: 'bind', source: 'shown', target: 'level' },
          { kind: 'relationship', relationship: 'succession', source: 'fill', target: 'drive' },
        ],
      },
      { kind: 'element', metaclass: 'RequirementUsage', name: 'range', type: 'Range' },
      { kind: 'element', metaclass: 'PartUsage', name: 'car', type: 'Car' },
      { kind: 'relationship', relationship: 'satisfy', source: 'car', target: 'range' },
      { kind: 'relationship', relationship: 'allocate', source: 'car.drive', target: 'car.engine' },
      { kind: 'relationship', relationship: 'dependency', source: 'Car', target: 'Tank' },
    ],
  },
]

/** The layout's corners: names and view names to quote and escape, negative and fractional places, a view of no boxes. */
const ODD_LAYOUT: SysmlViewLayout[] = [
  {
    view: 'The "main" view\\here',
    boxes: [
      { element: "Odd::It's quoted", x: -20.5, y: 0.25, width: 160.125, height: 80 },
      { element: 'Odd::Tab\there', x: 1e6, y: -0, width: 1, height: 1 },
    ],
  },
  { view: 'Empty', boxes: [] },
]

const ODD: SysmlMemberDescription[] = [
  {
    kind: 'element',
    metaclass: 'Package',
    name: 'Odd',
    members: [
      { kind: 'element', metaclass: 'PartDefinition', name: "It's quoted" },
      { kind: 'element', metaclass: 'PartDefinition', name: 'Tab\there' },
    ],
  },
]

/** Our own models written with the model's API (the writer and the layout annotation), as text. */
export function writtenSysmlSamples(): SysmlSample[] {
  const odd = new SysmlTextEditor(parseSysml(writeSysml(ODD)))
  writeSysmlLayout(odd, ODD_LAYOUT)
  return [
    { name: 'written-general-view', text: writeSysml([...GENERAL_VIEW, sysmlLayoutMember(GENERAL_VIEW_LAYOUT)]) },
    { name: 'written-features', text: writeSysml([...FEATURES, sysmlLayoutMember([])]) },
    { name: 'written-relationships', text: writeSysml(RELATIONSHIPS) },
    { name: 'written-odd-layout', text: odd.print() },
  ]
}

/**
 * Texts read in and written out again. Today each is rewritten with the text editor
 * (`rewrittenSysml`: a layout, a doc, a multiplicity, a member); the export (SysML 3/10, #95) adds
 * its own case: imported, then written by the export, it gives the same text, and the pilot reads
 * that. Extend this list with cases of each new slice.
 */
export const SYSML_ROUND_TRIPS: SysmlSample[] = [
  {
    name: 'round-trip-vehicles',
    text: `package Vehicles {
    doc /* Cars and what drives them. */
    private import ScalarValues::*;
    abstract part def Vehicle {
        attribute mass : Real;
        in attribute <v> speed : Real[1] = 0;
        port fuel : ~FuelPort;
        part engine : Engine[0..1];
        action drive;
    }
    part def Engine;
    part def SportsCar :> Vehicle;
    port def FuelPort;
    item def Fuel;
    part car : SportsCar {
        part :>> engine;
        part spare :> engine;
    }
    dependency Needs from Engine to Fuel;
}
package Power {
    attribute def Voltage :> ScalarValues::Real;
}
`,
  },
  {
    name: 'round-trip-kept-text',
    text: `// Behaviour and requirements are kept as text by the import.
package Mission {
    private import ScalarValues::*;
    requirement def <'R1'> Endurance {
        doc /* Flies long enough. */
        subject drone : Drone;
        attribute minutes : Real;
        require constraint { minutes >= 30 }
    }
    part def Drone {
        attribute battery : Real = 100;
        port control : ControlPort;
        perform action fly;
    }
    port def ControlPort {
        in item command : Command;
    }
    item def Command;
    action def Fly {
        action takeOff;
        then action cruise;
        then action land;
    }
    state def Modes {
        entry; then idle;
        state idle;
        transition first idle accept Command then flying;
        state flying;
    }
    part drone : Drone;
    requirement endurance : Endurance;
    satisfy endurance by drone;
}
`,
  },
  {
    name: 'round-trip-tabs-crlf',
    text: 'package Tabs {\r\n\tpart def Box {\r\n\t\tpart inner : Inner[2];\r\n\t}\r\n\tpart def Inner;\r\n}\r\n',
  },
]

/** A text read in and written out with the text editor: the layout of every named box, a doc on the first definition, a multiplicity on the first part, a member added to the first package. */
export function rewrittenSysml(text: string): string {
  const read = readSysmlDiagram(text)
  validateDiagram(read.diagram)
  const document = parseSysml(text)
  const editor = new SysmlTextEditor(document)
  const all = document.all()
  const definition = all.find((one) => one.category === 'definition')
  if (definition !== undefined) editor.setDoc(definition, 'Rewritten by drillgram.')
  const part = all.find((one) => one.metaclass === 'PartUsage' && one.name !== undefined && one.multiplicity === undefined && hasHeaderType(one))
  if (part !== undefined) editor.setMultiplicity(part, '[1]')
  const container = all.find((one) => one.metaclass === 'Package' && one.body?.children.some((child) => isSysmlToken(child) && child.text === '{'))
  if (container !== undefined) editor.addMember(container, { kind: 'element', metaclass: 'PartDefinition', name: 'Added By Drillgram', doc: 'A member the editor added.' })
  writeSysmlLayout(editor, layoutOf(read.diagram.elements))
  const result = editor.print()
  // What it wrote reads, and its layout reads back.
  readSysmlLayout(parseSysml(result))
  return result
}

function hasHeaderType(element: SysmlTextElement): boolean {
  return element.references.some((reference) => reference.role === 'typing')
}

type ReadElement = ReturnType<typeof readSysmlDiagram>['diagram']['elements'][number]

/** Every box with a qualified name on a grid, on the view of the box it stands in (named by that box's qualified name), the rest on "Overview". */
function layoutOf(elements: ReadElement[]): SysmlViewLayout[] {
  const names = new Map(elements.map((one) => [one.id, one.sysml?.origin?.qualifiedName]))
  const views = new Map<string, SysmlViewLayout>()
  for (const one of elements) {
    const name = names.get(one.id)
    if (name === undefined) continue
    const view = one.inside === undefined ? 'Overview' : names.get(one.inside)
    if (view === undefined) continue
    const layout = views.get(view) ?? { view, boxes: [] }
    views.set(view, layout)
    const at = layout.boxes.length
    layout.boxes.push({ element: name, x: 40 + (at % 4) * 220, y: 40 + Math.floor(at / 4) * 140, width: 180, height: 100 })
  }
  return [...views.values()]
}
