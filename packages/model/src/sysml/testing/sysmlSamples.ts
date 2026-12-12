import { validateDiagram } from '../../diagram/model'
import { sysmlFormat } from '../format'
import { isSysmlToken, parseSysml, readSysmlDiagram, readSysmlLayout, sysmlLayoutMember, SysmlTextEditor, writeSysml, writeSysmlLayout } from '../text'
import type { Diagram, DrawnBox } from '../../diagram/model'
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
 * Texts read in and written out again: rewritten with the text editor (`rewrittenSysml`: a layout, a
 * doc, a multiplicity, a member), and by the export (SysML 3/10, `exportedSysml`): unedited it gives
 * the same text, edited the pilot reads it. Extend this list with cases of each new slice.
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
    // SysML 5/10: requirements with ids, text, a subject and constraints, nested; satisfy, verify,
    // derivation and refinement, which the import reads as lines.
    name: 'round-trip-requirements',
    text: `package MassRequirements {
    private import ScalarValues::*;
    private import RequirementDerivation::*;
    private import ModelingMetadata::*;
    part def Vehicle {
        attribute mass : Real;
    }
    part def Engine;
    part vehicle : Vehicle {
        part engine : Engine;
    }
    constraint def Positive {
        doc /* A number above nought. */
        in x : Real;
        x > 0
    }
    requirement def <'R0'> MassLimit {
        doc /* The mass shall be at most the limit. */
        subject v : Vehicle;
        attribute limit : Real;
        require constraint { v.mass <= limit }
        assume constraint { limit > 0 }
    }
    requirement <'R1'> massLimit : MassLimit {
        doc /* The vehicle shall weigh at most 2000 kg. */
        requirement <'R1.1'> fuelLimit {
            doc /* The fuel shall weigh at most 60 kg. */
        }
    }
    requirement <'R2'> power {
        doc /* The engine shall deliver 100 kW. */
    }
    satisfy massLimit by vehicle;
    satisfy power by vehicle.engine;
    #derivation connection {
        end #original ::> massLimit;
        end #derive ::> power;
    }
    #refinement dependency from power to massLimit;
    part massTest {
        verification {
            objective {
                verify massLimit;
            }
        }
    }
}
`,
  },
  {
    // SysML 7/10: use cases with a subject, actors, an objective and includes; an analysis with its
    // result; verification cases whose objective verifies a requirement; messages between the parts
    // of an occurrence, in their order, one to an event occurrence.
    name: 'round-trip-cases',
    text: `package Driving {
    private import ScalarValues::*;
    part def Vehicle {
        attribute mass : Real;
    }
    part def Driver;
    item def StartCmd;
    item def Ready;
    requirement <'R1'> massLimit {
        doc /* The vehicle shall weigh at most 2000 kg. */
        subject v : Vehicle;
    }
    use case def 'Drive Vehicle' {
        doc /* Driving it somewhere. */
        subject vehicle : Vehicle;
        actor driver : Driver;
        actor passengers : Driver[0..4];
        objective {
            doc /* Get the driver where they want to go. */
        }
        include use case 'start engine' : 'Start Engine';
    }
    use case def 'Start Engine' {
        subject vehicle : Vehicle;
    }
    use case drive : 'Drive Vehicle';
    analysis def FuelEconomy {
        subject v : Vehicle;
        objective {
            doc /* Know how far it goes. */
        }
        return economy : Real;
    }
    verification def MassTest {
        subject v : Vehicle;
        objective {
            doc /* Weigh it. */
            verify massLimit;
        }
    }
    verification massCheck : MassTest;
    occurrence def StartUp {
        part driver : Driver {
            event occurrence turnKey;
        }
        part car : Vehicle;
        message start of StartCmd from driver.turnKey to car;
        then message ready of Ready from car to driver;
    }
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

/**
 * A diagram drawn in the app, as the export writes it fresh (SysML 3/10, J141): J139's model with
 * the places of its views, and what SysML has no word for, kept in the package at the end: a C4
 * container that is a part def too, a box with no SysML data, a plain line with a technology.
 */
const DRAWN: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'vehicle', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'ScalarValues::Real' }] } },
    { id: 'engine', kind: 'box', name: 'engine', inside: 'vehicle', sysml: { metaclass: 'PartUsage', type: 'Engine', multiplicity: '1' } },
    { id: 'fuel', kind: 'box', name: 'fuel', inside: 'vehicle', sysml: { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true } },
    { id: 'Engine', kind: 'container', name: 'Engine', technology: 'Rust', description: 'Turns fuel into motion', sysml: { metaclass: 'PartDefinition', isAbstract: true, doc: 'What drives it.' } },
    { id: 'FuelPort', kind: 'box', name: 'FuelPort', sysml: { metaclass: 'PortDefinition' } },
    { id: 'sports', kind: 'box', name: 'Sports Car', sysml: { metaclass: 'PartDefinition' } },
    { id: 'driver', kind: 'person', name: 'Driver', description: 'Drives it' },
  ],
  relationships: [
    { from: 'sports', to: 'vehicle', sysml: { metaclass: 'Specialization' } },
    { from: 'Engine', to: 'FuelPort', label: 'Needs', sysml: { metaclass: 'Dependency' } },
    { from: 'driver', to: 'sports', label: 'Drives', technology: 'Pedals' },
  ],
  layout: {
    boxes: {
      vehicle: { x: 40, y: 40, width: 220, height: 160 },
      engine: { x: 60, y: 60, width: 220, height: 120 },
      fuel: { x: -10, y: 90, width: 20, height: 20 },
      Engine: { x: 340, y: 40, width: 220, height: 120 },
      FuelPort: { x: 640, y: 40, width: 220, height: 120 },
      sports: { x: 40, y: 280, width: 220, height: 120 },
      driver: { x: -260.5, y: 280, width: 160, height: 120 },
    },
    lines: [],
  },
}

/**
 * Requirements drawn in the app (SysML 5/10), as the export writes them fresh: a requirement with its
 * id, text, subject and constraints, one nested in it, a constraint def, and a satisfy, a verify, a
 * derivation and a refinement, with the library's names qualified.
 */
const DRAWN_REQUIREMENTS: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'specs', kind: 'box', name: 'Specs', shape: 'folder', sysml: { metaclass: 'Package' } },
    { id: 'Vehicle', kind: 'box', name: 'Vehicle', inside: 'specs', sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'ScalarValues::Real' }] } },
    { id: 'vehicle', kind: 'box', name: 'vehicle', inside: 'specs', sysml: { metaclass: 'PartUsage', type: 'Vehicle' } },
    { id: 'massLimit', kind: 'box', name: 'massLimit', inside: 'specs', sysml: { metaclass: 'RequirementUsage', shortName: 'R1', doc: 'The vehicle shall weigh at most 2000 kg.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'v.mass <= 2000' }] } },
    { id: 'fuelLimit', kind: 'box', name: 'fuelLimit', inside: 'massLimit', sysml: { metaclass: 'RequirementUsage', shortName: 'R1.1', doc: 'The fuel shall weigh at most 60 kg.' } },
    { id: 'Positive', kind: 'box', name: 'Positive', inside: 'specs', sysml: { metaclass: 'ConstraintDefinition', expression: 'true' } },
    { id: 'massTest', kind: 'box', name: 'massTest', sysml: { metaclass: 'PartUsage' } },
  ],
  relationships: [
    { from: 'vehicle', to: 'massLimit', sysml: { metaclass: 'Satisfy' } },
    { from: 'massTest', to: 'massLimit', sysml: { metaclass: 'Verify' } },
    { from: 'fuelLimit', to: 'massLimit', sysml: { metaclass: 'Derivation' } },
    { from: 'fuelLimit', to: 'massLimit', sysml: { metaclass: 'Refinement' } },
  ],
}

/**
 * Cases and a sequence drawn in the app (SysML 7/10), as the export writes them fresh: a use case
 * with its subject, objective, an actor and an include; a verification case verifying a
 * requirement; an analysis; two parts and the messages between them on a sequence view.
 */
const DRAWN_CASES: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'Vehicle', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition' } },
    { id: 'Driver', kind: 'box', name: 'Driver', sysml: { metaclass: 'PartDefinition' } },
    { id: 'Ping', kind: 'box', name: 'Ping', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'drive', kind: 'box', name: 'Drive Vehicle', sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.' } },
    { id: 'driver', kind: 'box', name: 'driver', inside: 'drive', sysml: { metaclass: 'ActorUsage', type: 'Driver' } },
    { id: 'start', kind: 'box', name: 'Start Engine', sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' } } },
    { id: 'massLimit', kind: 'box', name: 'massLimit', sysml: { metaclass: 'RequirementUsage', shortName: 'R1', doc: 'At most 2000 kg.' } },
    { id: 'test', kind: 'box', name: 'Mass Test', sysml: { metaclass: 'VerificationCaseDefinition', subject: { name: 'v', type: 'Vehicle' }, objective: 'Weigh it.' } },
    { id: 'economy', kind: 'box', name: 'economy', sysml: { metaclass: 'AnalysisCaseUsage', objective: 'Know how far it goes.' } },
    { id: 'a', kind: 'box', name: 'a', sysml: { metaclass: 'PartUsage', type: 'Driver' } },
    { id: 'b', kind: 'box', name: 'b', sysml: { metaclass: 'PartUsage', type: 'Vehicle' } },
  ],
  relationships: [
    { from: 'drive', to: 'start', label: 'start', sysml: { metaclass: 'Include' } },
    { from: 'test', to: 'massLimit', sysml: { metaclass: 'Verify' } },
  ],
  referred: {
    i1: {
      name: 'Ping pong',
      notation: 'sysmlSequence',
      boxes: [
        { id: 'a', kind: 'box', name: 'a' },
        { id: 'b', kind: 'box', name: 'b' },
      ],
      interaction: {
        lifelines: [{ object: 'a' }, { object: 'b' }],
        fragments: [
          { id: 'm1', kind: 'async', from: 'a', to: 'b', text: 'ping of Ping' },
          { id: 'm2', kind: 'async', from: 'b', to: 'a', text: 'pong' },
        ],
      },
    },
  },
}

/**
 * Cases imported and written by the export after edits (SysML 7/10): an objective and a subject
 * changed, a verify drawn from a verification case usage, an include drawn, a message added and
 * the messages turned round.
 */
export function editedCases(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const [drive, start, check, requirement] = ['Drive Vehicle', 'Start Engine', 'massCheck', 'massLimit'].map(named)
  drive!.sysml = { ...drive!.sysml!, objective: 'Arrive.', subject: { name: 'car', type: 'Vehicle' } }
  diagram.relationships.push({ from: check!.id, to: requirement!.id, sysml: { metaclass: 'Verify' } }, { from: named('drive').id, to: start!.id, sysml: { metaclass: 'Include' } })
  const sequence = Object.values(diagram.referred ?? {})[0]!.interaction
  const [driver, car] = sequence.lifelines.map((one) => one.object)
  sequence.fragments.reverse()
  sequence.fragments.push({ id: 'm9', kind: 'async', from: driver!, to: car!, text: 'stop of StartCmd' })
  return sysmlFormat.serialize(diagram)
}

/** What the export writes (SysML 3/10, #95) for the pilot to read: the drawn diagrams fresh, and each round trip imported and edited. */
export function exportedSysmlSamples(): SysmlSample[] {
  const requirements = SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-requirements')!.text
  return [
    { name: 'exported-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN)) },
    { name: 'exported-requirements-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_REQUIREMENTS)) },
    { name: 'round-trip-requirements-edited', text: editedRequirements(requirements) },
    { name: 'exported-cases-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_CASES)) },
    { name: 'round-trip-cases-edited', text: editedCases(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-cases')!.text) },
    ...SYSML_ROUND_TRIPS.map((one) => ({ name: `${one.name}-exported`, text: exportedSysml(one.text) })),
  ]
}

/**
 * Requirements imported and written by the export after edits (SysML 5/10): a subject, a constraint
 * and an expression changed, and a satisfy, a verify, a derivation and a refinement drawn anew.
 */
export function editedRequirements(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const [limit, positive, power, fuel, engine, test] = ['MassLimit', 'Positive', 'power', 'fuelLimit', 'engine', 'massTest'].map(named)
  limit!.sysml = { ...limit!.sysml!, subject: { name: 'car', type: 'Vehicle' }, require: [{ expression: 'car.mass <= limit' }] }
  positive!.sysml = { ...positive!.sysml!, expression: 'x >= 1' }
  diagram.relationships.push(
    { from: engine!.id, to: fuel!.id, sysml: { metaclass: 'Satisfy' } },
    { from: test!.id, to: power!.id, sysml: { metaclass: 'Verify' } },
    { from: fuel!.id, to: power!.id, sysml: { metaclass: 'Derivation' } },
    { from: fuel!.id, to: power!.id, sysml: { metaclass: 'Refinement' } },
  )
  return sysmlFormat.serialize(diagram)
}

/**
 * A text imported and written by the export after edits, as a workspace makes them: its first
 * definition renamed (the names that point to it follow), a part def added in its first package that
 * specializes it and depends on the second box, and every box placed on a grid.
 */
export function exportedSysml(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const definition = diagram.elements.find((one) => one.sysml?.metaclass === 'PartDefinition')
  if (definition !== undefined) definition.name = `Renamed ${definition.name}`
  const container = diagram.elements.find((one) => one.sysml?.metaclass === 'Package')
  const other = diagram.elements.find((one) => one !== definition && one !== container)
  diagram.elements.push({ id: 'added', kind: 'box', name: 'Added By Export', ...(container !== undefined && { inside: container.id }), sysml: { metaclass: 'PartDefinition', doc: 'A box the export added.' } })
  if (definition !== undefined) diagram.relationships.push({ from: 'added', to: definition.id, sysml: { metaclass: 'Specialization' } })
  if (other !== undefined) diagram.relationships.push({ from: 'added', to: other.id, label: 'Uses', sysml: { metaclass: 'Dependency' } })
  const boxes: Record<string, DrawnBox> = {}
  diagram.elements.forEach((one, at) => (boxes[one.id] = { x: 40 + (at % 4) * 260, y: 40 + Math.floor(at / 4) * 160, width: 220, height: 120 }))
  diagram.title = 'Overview'
  diagram.layout = { boxes, lines: [] }
  return sysmlFormat.serialize(diagram)
}
