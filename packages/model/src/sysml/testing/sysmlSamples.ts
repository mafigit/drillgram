import { validateDiagram } from '../../diagram/model'
import { applyEvent } from '../../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace, importDiagram, placeObject } from '../../diagram/workspace'
import { sysmlFormat } from '../format'
import { sysmlDiagramOfView } from '../view'
import { sysmlViewFiltered } from '../text/viewFiltered'
import { isSysmlToken, parseSysml, readSysmlDiagram, readSysmlLayout, sysmlLayoutMember, SysmlTextEditor, writeSysml, writeSysmlLayout } from '../text'
import type { Diagram, DiagramElement, DrawnBox } from '../../diagram/model'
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

/** J140's model as it is drawn: part def Vehicle with an attribute and a part, Engine, SportsCar specializing Vehicle. */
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
/**
 * A vehicle of our own (SysML 4/10, J143): a tank, a powertrain with an engine and a transmission,
 * and wheels, their ports connected across two levels of nesting, fuel flowing from the tank to the
 * engine; an interface typed by an interface def, a binding of a port to the port it delegates to.
 */
export const SYSML_INTERCONNECTION = `package VehicleModel {
    item def Fuel;
    port def FuelPort {
        out item fuel : Fuel;
    }
    port def TorquePort;
    interface def FuelLine {
        end port supply : FuelPort;
        end port demand : ~FuelPort;
    }
    part def Vehicle {
        part tank {
            out port fuelOut : FuelPort;
        }
        part powertrain {
            in port fuelIn : ~FuelPort;
            part engine {
                in port fuelIn : ~FuelPort;
                out port torqueOut : TorquePort;
            }
            part transmission {
                in port torqueIn : ~TorquePort;
                out port torqueOut : TorquePort;
            }
            bind fuelIn = engine.fuelIn;
            connect engine.torqueOut to transmission.torqueIn;
        }
        part wheels[4] {
            in port torqueIn : ~TorquePort;
        }
        interface : FuelLine connect tank.fuelOut to powertrain.fuelIn;
        connect powertrain.transmission.torqueOut to wheels.torqueIn;
        flow of Fuel from tank.fuelOut to powertrain.engine.fuelIn;
    }
}
`

/**
 * A cruise control of our own (#103): a message of no ends whose lifelines' event occurrences say
 * where it starts and ends, one between event occurrences of parts nested in another, a payload with
 * a multiplicity, a succession between them; an event occurrence of a part nested in a lifeline.
 */
export const SYSML_SEQUENCE_GAPS = `package Cruising {
    item def SetSpeed;
    item def Fuel;
    item def Publish;
    occurrence def Cruise {
        part driver {
            event setSpeed.sourceEvent;
            event publish.sourceEvent;
            part hand {
                event occurrence wave;
            }
        }
        part vehicle {
            part controller {
                event setSpeed.targetEvent;
                event occurrence fuelSent;
            }
            part engine {
                event occurrence fuelled;
            }
            event publish.targetEvent;
        }
        message setSpeed of SetSpeed;
        message fuel of Fuel from vehicle.controller.fuelSent to vehicle.engine.fuelled;
        message publish of Publish[1];
        first setSpeed then fuel;
    }
}
`

/**
 * Requirements and cases of our own (#103): a concern def, a concern, a viewpoint def and a viewpoint
 * (a subject first, which the pilot wants before a stakeholder, a parameter too), each with its
 * stakeholders, concerns and frames as rows; a concern in a requirement, a row of it; a require with
 * a multiplicity and an assume that names a requirement (lines), an assume with metadata (a row as
 * written).
 */
export const SYSML_REQUIREMENT_GAPS = `package Concerns {
    part def System;
    part def Engineer;
    concern def <'C1'> Modularity {
        doc /* Parts can be swapped. */
        subject s : System;
        stakeholder se : Engineer;
    }
    concern modularity : Modularity {
        subject s : System;
        stakeholder buyer : Engineer;
    }
    concern def Cost;
    viewpoint def StructureViewpoint {
        subject s : System;
        stakeholder se : Engineer;
        frame modularity;
        frame concern cost : Cost {
            doc /* Cheap. */
        }
    }
    viewpoint structure : StructureViewpoint {
        frame modularity;
    }
    requirement def Quiet {
        concern noise : Cost;
    }
    metadata def Goal;
    requirement cheap;
    requirement def Swappable {
        require modularity [0..*];
        assume cheap;
        assume #Goal constraint quiet;
    }
}
`

/**
 * A rig of our own (SysML 4/10's gaps closed): a tank, an engine and a cooler joined by connections
 * of three ends, one typed by a connection def of three ends, an interface of three ports; a
 * connection that carries a flow of fuel to the engine and a message back; an interface between parts
 * of the package whose flow names its ends after it, as the Release writes one.
 */
export const SYSML_INTERCONNECTION_GAPS = `package Plant {
    item def Fuel;
    item def Ping;
    port def FuelPort {
        out item fuel : Fuel;
    }
    connection def Circuit {
        end part source;
        end part sink;
        end part spill;
    }
    part def Rig {
        part tank {
            out port fuelOut : FuelPort;
        }
        part engine {
            in port fuelIn : ~FuelPort;
        }
        part cooler {
            port coolant;
        }
        connection circuit : Circuit connect (tank, engine, cooler);
        interface (tank.fuelOut, engine.fuelIn, cooler.coolant);
        connection feed connect tank.fuelOut to engine.fuelIn {
            flow of Fuel from source.fuel to target.fuel;
            message of Ping from target to source;
        }
    }
    part pump {
        out port outlet : FuelPort;
    }
    part burner {
        in port inlet : ~FuelPort;
    }
    interface hose connect pump.outlet to burner.inlet {
        flow of Fuel from hose.source.fuel to hose.target.fuel;
    }
}
`

/**
 * Connections of three ends with names, multiplicities and bodies (#103): the ends named and one
 * counted, fuel and a ping carried between two of them, by their names; an interface between ports
 * in a package, whose flow names its ends after its own name.
 */
export const SYSML_INTERCONNECTION_NAMED = `package Plant {
    item def Fuel;
    item def Ping;
    part def Rig {
        part tank {
            out port fuelOut;
        }
        part engine {
            in port fuelIn;
        }
        part cooler {
            port coolant;
        }
        connection circuit[1] connect ([1] supply ::> tank.fuelOut, demand ::> engine.fuelIn, cooler.coolant) {
            flow of Fuel from supply.self to demand.self;
            flow of Ping from demand.self to supply.self;
        }
    }
    port def FuelPort;
    part pump {
        port outlet : FuelPort;
    }
    part burner {
        port inlet : FuelPort;
    }
    part fan {
        port intake : FuelPort;
    }
    interface bus connect (feeder ::> pump.outlet, user ::> burner.inlet, fan.intake) {
        flow of Fuel from bus.feeder.self to bus.user.self;
    }
}
`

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
    text: `// Requirements are kept as text by the import; behaviour is boxes and lines since SysML 6/10.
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
  // SysML 6/10: an action flow with parameters, a fork and a join, a decision with an else, a send, an
  // accept and a perform; a state machine with its start, a state's entry, do and exit, a parallel state, transitions with a
  // trigger, a guard and an effect.
  {
    name: 'round-trip-behaviour',
    text: `package Vehicle {
    private import ScalarValues::*;
    item def Fuel;
    item def Torque;
    item def StartSignal;
    item def OffSignal;
    part def Driver;
    action def ProvidePower {
        in item fuel : Fuel;
        out item torque : Torque;
        in ref driver : Driver;
        first start;
        then fork splitPower;
            then generateTorque;
            then cool;
        action generateTorque;
        action cool;
        first generateTorque then joinPower;
        first cool then joinPower;
        join joinPower;
        then decide check;
            if true then report;
            else done;
        action report;
        then send new StartSignal() to driver;
        then accept off : OffSignal;
        then perform generateTorque;
        then done;
    }
    state def VehicleStates {
        entry; then Off;
        state Off;
        state Starting {
            entry action ignite;
            do action crank;
            exit action stop;
        }
        state On parallel {
            state engine;
            state lights;
        }
            accept OffSignal then Off;
        attribute fuelOk : Boolean;
        transition first Off accept StartSignal then Starting;
        transition toOn first Starting if fuelOk do action report then On;
    }
}
`,
  },
  // SysML 6/10's last gaps (#98): parameters as pins with a flow of items between them, a decision of
  // no name with an else, and a state machine whose entry action says more than `entry;`, then its
  // initial transition.
  {
    name: 'round-trip-behaviour-gaps',
    text: `package Brewing {
    private import ScalarValues::*;
    item def Water;
    action def Brew {
        in item water : Water;
        out item coffee : Water;
        first start then heat;
        action heat {
            in item cold : Water;
            out item hot : Water;
        }
        then decide;
            if true then pour;
            else done;
        action pour {
            in item hot : Water;
        }
        flow of Water from heat.hot to pour.hot;
    }
    state def Kettle {
        attribute warm : Boolean;
        entry action fill {
            doc /* Water in. */
        } then Cold;
        state Cold;
        state Hot;
        state Idle;
        transition first Cold if warm then Hot;
    }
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
    // SysML 7/10: use cases with a subject, actors, an objective (a frame with a body, a row of the
    // case) and includes; an analysis with its result; verification cases whose
    // objective verifies a requirement; a require that names a requirement; messages between the parts
    // of an occurrence, in their order, one to an event occurrence, one put first by a succession.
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
            frame concern safety {
                doc /* Nobody gets hurt. */
            }
        }
        include use case 'start engine' : 'Start Engine';
    }
    requirement <'R2'> safe {
        require massLimit;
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
            event occurrence seated;
            event occurrence turnKey;
        }
        part car : Vehicle;
        message start of StartCmd from driver.turnKey to car;
        then message ready of Ready from car to driver;
        message check from driver to car;
        first check then start;
    }
}
`,
  },
  {
    // #103, sequences: messages of no ends, between event occurrences of nested parts, ordered by a succession.
    name: 'round-trip-sequence-gaps',
    text: SYSML_SEQUENCE_GAPS,
  },
  {
    // #103, requirements and cases: a concern def, a concern, a viewpoint def and a viewpoint with
    // their stakeholders, concerns and frames, rows of their boxes.
    name: 'round-trip-requirement-gaps',
    text: SYSML_REQUIREMENT_GAPS,
  },
  {
    // SysML 4/10: parts with ports, connected across two levels of nesting; an interface, a binding, flows.
    name: 'round-trip-interconnection',
    text: SYSML_INTERCONNECTION,
  },
  {
    // SysML 4/10's gaps closed: connections of three ends, each a junction with a line to each end.
    name: 'round-trip-interconnection-gaps',
    text: SYSML_INTERCONNECTION_GAPS,
  },
  {
    // #103: connections of three ends with named ends, a multiplicity and the flows they carry in their bodies.
    name: 'round-trip-interconnection-named-ends',
    text: SYSML_INTERCONNECTION_NAMED,
  },
  {
    // SysML 8/10: allocations between a logical and a physical architecture, one nested, and views
    // that expose parts, with a filter, a viewpoint and renderings, which the import reads as views.
    name: 'round-trip-allocations-and-views',
    text: `package Vehicle {
    private import Views::*;
    package Logical {
        part def LogicalElement;
        part def TorqueGenerator :> LogicalElement;
        part torqueGenerator : TorqueGenerator {
            part regulator;
        }
        part electricalGenerator : LogicalElement;
    }
    package Physical {
        part def PhysicalElement;
        part engine : PhysicalElement {
            part controller;
        }
        part alternator : PhysicalElement;
    }
    allocation def LogicalToPhysical {
        end logical : Logical::LogicalElement;
        end physical : Physical::PhysicalElement;
    }
    allocation torqueAllocation : LogicalToPhysical allocate Logical::torqueGenerator to Physical::engine {
        allocate Logical::torqueGenerator.regulator to Physical::engine.controller;
    }
    allocate Logical::electricalGenerator to Physical::alternator;
    viewpoint def StructureViewpoint;
    view def PartsView {
        filter @SysML::PartUsage;
    }
    view logicalView : PartsView {
        expose Logical::**;
        render asTreeDiagram;
    }
    view allocationView {
        doc /* What runs where. */
        satisfy requirement structure : StructureViewpoint;
        expose Logical::torqueGenerator;
        expose Physical::engine;
        render asInterconnectionDiagram;
    }
}
`,
  },
  {
    // SysML 8/10's gaps closed: views whose filters decide their boxes (in brackets, their own, their
    // view def's), a view inside a view, and an allocation def whose ends have no names.
    name: 'round-trip-filtered-views',
    text: `package Car {
    private import ScalarValues::*;
    private import Views::*;
    metadata def Hazard {
        attribute critical : Boolean;
    }
    viewpoint def SafetyViewpoint;
    part def Seat;
    part def Lamp;
    part seat : Seat {
        @Hazard { critical = true; }
    }
    part horn {
        @Hazard { critical = false; }
    }
    part radio;
    allocation def SeatToLamp {
        end : Seat;
        end : Lamp;
    }
    view def HazardView {
        filter @Hazard;
    }
    view hazards : HazardView {
        expose Car::*;
    }
    view tables {
        expose Car::*[@SysML::PartUsage];
        view critical {
            expose Car::*;
            filter @Hazard and (as Hazard).critical;
            render asElementTable;
        }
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
 * A diagram drawn in the app, as the export writes it fresh (SysML 3/10, J142): J140's model with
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
 * An interconnection view drawn in the app (SysML 4/10, #96), as the export writes it fresh: parts
 * with ports, nested two deep; an interface typed by an interface def, a binding, a connection, a
 * flow of an item and a succession flow, each written in the part nearest above its ends.
 */
const DRAWN_INTERCONNECTION: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlInterconnection',
  elements: [
    { id: 'fuel', kind: 'box', name: 'Fuel', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'port', kind: 'box', name: 'FuelPort', sysml: { metaclass: 'PortDefinition' } },
    { id: 'line', kind: 'box', name: 'FuelLine', sysml: { metaclass: 'InterfaceDefinition' } },
    { id: 'flowdef', kind: 'box', name: 'FuelFlow', sysml: { metaclass: 'FlowDefinition' } },
    { id: 'conndef', kind: 'box', name: 'Mount', sysml: { metaclass: 'ConnectionDefinition' } },
    // A definition's ports and parts are its ends, at least two each.
    { id: 'supply', kind: 'box', name: 'supply', inside: 'line', sysml: { metaclass: 'PortUsage', type: 'FuelPort' } },
    { id: 'demand', kind: 'box', name: 'demand', inside: 'line', sysml: { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true } },
    { id: 'source', kind: 'box', name: 'source', inside: 'flowdef', sysml: { metaclass: 'PortUsage', type: 'FuelPort' } },
    { id: 'sink', kind: 'box', name: 'sink', inside: 'flowdef', sysml: { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true } },
    { id: 'holder', kind: 'box', name: 'holder', inside: 'conndef', sysml: { metaclass: 'PartUsage' } },
    { id: 'held', kind: 'box', name: 'held', inside: 'conndef', sysml: { metaclass: 'PartUsage' } },
    { id: 'car', kind: 'box', name: 'Car', sysml: { metaclass: 'PartDefinition' } },
    { id: 'tank', kind: 'box', name: 'tank', inside: 'car', sysml: { metaclass: 'PartUsage' } },
    { id: 'out', kind: 'box', name: 'fuelOut', inside: 'tank', sysml: { metaclass: 'PortUsage', direction: 'out', type: 'FuelPort' } },
    { id: 'power', kind: 'box', name: 'powertrain', inside: 'car', sysml: { metaclass: 'PartUsage' } },
    { id: 'in', kind: 'box', name: 'fuelIn', inside: 'power', sysml: { metaclass: 'PortUsage', direction: 'in', type: 'FuelPort', isConjugated: true } },
    { id: 'engine', kind: 'box', name: 'engine', inside: 'power', sysml: { metaclass: 'PartUsage' } },
    { id: 'inlet', kind: 'box', name: 'inlet', inside: 'engine', sysml: { metaclass: 'PortUsage', direction: 'in', type: 'FuelPort', isConjugated: true } },
    // A connection of three ends (SysML 4/10's gaps): its junction, a line to each end.
    { id: 'bus', kind: 'box', name: 'bus', inside: 'car', sysml: { metaclass: 'ConnectionUsage' } },
  ],
  relationships: [
    { from: 'out', to: 'in', sysml: { metaclass: 'InterfaceUsage', type: 'FuelLine' } },
    { from: 'in', to: 'inlet', sysml: { metaclass: 'BindingConnectorAsUsage' } },
    { from: 'out', to: 'inlet', label: 'feed', sysml: { metaclass: 'FlowUsage', type: 'FuelFlow', item: 'Fuel' } },
    { from: 'tank', to: 'power', sysml: { metaclass: 'ConnectionUsage', type: 'Mount' } },
    { from: 'out', to: 'inlet', sysml: { metaclass: 'SuccessionFlowUsage', item: 'Fuel' } },
    // A connection that carries a flow and a message (SysML 4/10's gaps), written in its body.
    { from: 'out', to: 'in', label: 'feed', sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', isReversed: true }] } },
    { from: 'bus', to: 'tank', sysml: { metaclass: 'EndFeatureMembership' } },
    { from: 'bus', to: 'power', sysml: { metaclass: 'EndFeatureMembership' } },
    { from: 'bus', to: 'in', sysml: { metaclass: 'EndFeatureMembership' } },
  ],
  layout: {
    boxes: {
      fuel: { x: 40, y: 40, width: 220, height: 120 },
      car: { x: 340, y: 40, width: 220, height: 120 },
      tank: { x: 40, y: 40, width: 220, height: 120 },
      out: { x: 248, y: 88, width: 24, height: 24 },
    },
    lines: [],
  },
}

/** A connection of three ends drawn in the app (#103): two named, one counted, fuel carried between them, and a flow back. */
const DRAWN_NAMED_JUNCTION: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlInterconnection',
  elements: [
    { id: 'fuel', kind: 'box', name: 'Fuel', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'hub', kind: 'box', name: 'Hub', sysml: { metaclass: 'PartDefinition' } },
    { id: 'a', kind: 'box', name: 'a', inside: 'hub', sysml: { metaclass: 'PartUsage' } },
    { id: 'x', kind: 'box', name: 'x', inside: 'a', sysml: { metaclass: 'PortUsage', direction: 'out' } },
    { id: 'b', kind: 'box', name: 'b', inside: 'hub', sysml: { metaclass: 'PartUsage' } },
    { id: 'c', kind: 'box', name: 'c', inside: 'hub', sysml: { metaclass: 'PartUsage' } },
    {
      id: 'link', kind: 'box', name: 'link', inside: 'hub',
      sysml: { metaclass: 'ConnectionUsage', multiplicity: '2', flows: [{ kind: 'flow', item: 'Fuel', from: 'src', to: 'dst' }, { kind: 'flow', name: 'back', from: 'dst', to: 'src' }] },
    },
  ],
  relationships: [
    { from: 'link', to: 'x', label: 'src', sysml: { metaclass: 'EndFeatureMembership', multiplicity: '1' } },
    { from: 'link', to: 'b', label: 'dst', sysml: { metaclass: 'EndFeatureMembership' } },
    { from: 'link', to: 'c', sysml: { metaclass: 'EndFeatureMembership' } },
  ],
}

/**
 * The named n-ary connections (#103) edited and written by the export: the supply's multiplicity,
 * the fuel's item (written from its parts in its place), a flow added to the interface, and the
 * fan's end named.
 */
export function editedNamedEnds(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const endTo = (name: string) => diagram.relationships.find((line) => line.to === named(name).id && line.sysml?.metaclass === 'EndFeatureMembership')!
  endTo('fuelOut').sysml!.multiplicity = '0..1'
  named('circuit').sysml!.flows![0] = { kind: 'flow', item: 'Ping', from: 'supply', to: 'demand' }
  named('bus').sysml!.flows!.push({ kind: 'flow', item: 'Ping', from: 'user', to: 'feeder' })
  endTo('intake').label = 'cooling'
  return sysmlFormat.serialize(diagram)
}

/** Behaviour drawn in the app (SysML 6/10): an action flow from its start through a fork to its done, a state machine from its start. */
const DRAWN_BEHAVIOUR: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlActionFlow',
  elements: [
    { id: 'Fuel', kind: 'box', name: 'Fuel', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'Go', kind: 'box', name: 'Go', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'power', kind: 'box', name: 'ProvidePower', sysml: { metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }] } },
    { id: 'start', kind: 'box', name: 'start', inside: 'power', sysml: { metaclass: 'StartNode' } },
    { id: 'split', kind: 'box', name: 'split', inside: 'power', sysml: { metaclass: 'ForkNode' } },
    { id: 'generate', kind: 'box', name: 'generate', inside: 'power', sysml: { metaclass: 'ActionUsage' } },
    { id: 'cool', kind: 'box', name: 'cool', inside: 'power', sysml: { metaclass: 'ActionUsage' } },
    { id: 'joined', kind: 'box', name: 'joined', inside: 'power', sysml: { metaclass: 'JoinNode' } },
    { id: 'done', kind: 'box', name: 'done', inside: 'power', sysml: { metaclass: 'DoneNode' } },
    { id: 'machine', kind: 'box', name: 'VehicleStates', sysml: { metaclass: 'StateDefinition' } },
    { id: 'entry', kind: 'box', name: 'start', inside: 'machine', sysml: { metaclass: 'StartNode' } },
    { id: 'off', kind: 'box', name: 'Off', inside: 'machine', sysml: { metaclass: 'StateUsage', do: 'action idle' } },
    { id: 'on', kind: 'box', name: 'On', inside: 'machine', sysml: { metaclass: 'StateUsage', isParallel: true, entry: 'action ignite' } },
    { id: 'check', kind: 'box', name: 'check', inside: 'power', sysml: { metaclass: 'DecisionNode' } },
    { id: 'again', kind: 'box', name: 'again', inside: 'power', sysml: { metaclass: 'PerformActionUsage', performs: 'generate' } },
    // Named by its keyword alone, as the library names a new one: the export names it, `accept1`.
    { id: 'waiting', kind: 'box', name: 'accept', inside: 'power', sysml: { metaclass: 'AcceptActionUsage', payload: 'go : Go' } },
  ],
  relationships: [
    { from: 'start', to: 'split', sysml: { metaclass: 'Succession' } },
    { from: 'split', to: 'generate', sysml: { metaclass: 'Succession' } },
    { from: 'split', to: 'cool', label: '[true]', sysml: { metaclass: 'Succession', guard: 'true' } },
    { from: 'generate', to: 'joined', sysml: { metaclass: 'Succession' } },
    { from: 'cool', to: 'joined', sysml: { metaclass: 'Succession' } },
    { from: 'split', to: 'waiting', sysml: { metaclass: 'Succession' } },
    { from: 'waiting', to: 'joined', sysml: { metaclass: 'Succession' } },
    { from: 'joined', to: 'check', sysml: { metaclass: 'Succession' } },
    { from: 'check', to: 'again', label: '[false]', sysml: { metaclass: 'Succession', guard: 'false' } },
    { from: 'check', to: 'done', label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
    { from: 'entry', to: 'off', sysml: { metaclass: 'Succession' } },
    { from: 'off', to: 'on', label: 'Go / action report', sysml: { metaclass: 'Transition', trigger: 'Go', effect: 'action report' } },
  ],
  // The start and the done placed too: their rows are named after their owner (`ProvidePower::start`).
  layout: {
    boxes: {
      power: { x: 40, y: 40, width: 600, height: 400 },
      start: { x: 20, y: 20, width: 40, height: 40 },
      split: { x: 100, y: 30, width: 160, height: 20 },
      done: { x: 500, y: 300, width: 40, height: 40 },
      machine: { x: 700, y: 40, width: 400, height: 300 },
      entry: { x: 20, y: 20, width: 40, height: 40 },
    },
    lines: [],
  },
}

/**
 * Behaviour imported and written by the export after edits (SysML 6/10, the gaps of #98): `parallel`
 * moved from one state to another, what a send and an accept say, what a perform performs, a guard of
 * a named transition, a guard turned into `else` and back, the succession of a box's own `then`
 * taken out, and lines drawn to an accept and from a perform that have no name in the text.
 */
export function editedBehaviour(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const id = (name: string) => named(name).id
  const lineOf = (from: string, to: string) => diagram.relationships.find((line) => line.from === id(from) && line.to === id(to))!
  const on = named('On')
  const { isParallel: _parallel, ...onParts } = on.sysml!
  on.sysml = onParts
  named('Off').sysml = { ...named('Off').sysml!, isParallel: true }
  named('send').sysml = { ...named('send').sysml!, payload: 'new OffSignal()' }
  named('accept').sysml = { ...named('accept').sysml!, payload: 'stop : StartSignal' }
  named('perform action').sysml = { ...named('perform action').sysml!, performs: 'cool' }
  const toOn = lineOf('Starting', 'On')
  toOn.sysml = { ...toOn.sysml!, metaclass: 'Transition', guard: 'fuelOk and true' }
  const [report, done] = [lineOf('check', 'report'), diagram.relationships.find((line) => line.from === id('check') && line.sysml?.guard === 'else')!]
  report.sysml = { metaclass: 'Succession', guard: 'else' }
  done.sysml = { metaclass: 'Succession', guard: 'false' }
  diagram.relationships.splice(diagram.relationships.indexOf(lineOf('start', 'splitPower')), 1)
  // New lines to and from boxes of no name of their own (`accept stop;`, `perform cool;`): the text names them first.
  diagram.relationships.push({ from: id('report'), to: id('accept'), sysml: { metaclass: 'Succession' } }, { from: id('perform action'), to: id('cool'), sysml: { metaclass: 'Succession' } })
  return sysmlFormat.serialize(diagram)
}


/**
 * SysML 6/10's last gaps (#98), imported and written by the export after edits: a pin renamed and one
 * added, the initial transition after an entry action turned to another state, an else from a start
 * that is no element of the text, an else in a state's body (a transition: SysML has no `else`
 * there) and a line to a decision of no name coloured and dashed.
 */
export function editedBehaviourGaps(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string, owner?: string): DiagramElement => diagram.elements.find((one) => one.name === name && (owner === undefined || one.inside === named(owner).id))!
  const lineOf = (from: DiagramElement, to: DiagramElement) => diagram.relationships.find((line) => line.from === from.id && line.to === to.id)!
  named('coffee').name = 'brew'
  diagram.elements.push({ id: 'cup', kind: 'box', name: 'cup', inside: named('Brew').id, sysml: { metaclass: 'ItemUsage', type: 'Water', direction: 'in', isParameter: true } })
  lineOf(named('start', 'Kettle'), named('Cold')).to = named('Idle').id
  diagram.relationships.push(
    { from: named('start', 'Brew').id, to: named('pour').id, label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
    { from: named('Cold').id, to: named('Idle').id, label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
  )
  Object.assign(lineOf(named('decide'), named('pour')), { colour: 'red', line: 'dashed' })
  return sysmlFormat.serialize(diagram)
}

/** SysML 6/10's last gaps drawn in the app: pins with a flow of items between them, a state that starts after its entry action, an else in a state's body. */
const DRAWN_BEHAVIOUR_GAPS: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlActionFlow',
  elements: [
    { id: 'Water', kind: 'box', name: 'Water', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'Boiled', kind: 'box', name: 'Boiled', sysml: { metaclass: 'ItemDefinition' } },
    { id: 'brew', kind: 'box', name: 'Brew', sysml: { metaclass: 'ActionDefinition' } },
    { id: 'heat', kind: 'box', name: 'heat', inside: 'brew', sysml: { metaclass: 'ActionUsage' } },
    { id: 'hot', kind: 'box', name: 'hot', inside: 'heat', sysml: { metaclass: 'ItemUsage', type: 'Water', direction: 'out', isParameter: true } },
    { id: 'pour', kind: 'box', name: 'pour', inside: 'brew', sysml: { metaclass: 'ActionUsage' } },
    { id: 'into', kind: 'box', name: 'into', inside: 'pour', sysml: { metaclass: 'ItemUsage', type: 'Water', direction: 'in', isParameter: true } },
    { id: 'kettle', kind: 'box', name: 'Kettle', sysml: { metaclass: 'StateDefinition', entry: 'action fill' } },
    { id: 'kstart', kind: 'box', name: 'start', inside: 'kettle', sysml: { metaclass: 'StartNode' } },
    { id: 'cold', kind: 'box', name: 'Cold', inside: 'kettle', sysml: { metaclass: 'StateUsage' } },
    { id: 'warm', kind: 'box', name: 'Warm', inside: 'kettle', sysml: { metaclass: 'StateUsage' } },
  ],
  relationships: [
    { from: 'heat', to: 'pour', sysml: { metaclass: 'Succession' } },
    { from: 'hot', to: 'into', sysml: { metaclass: 'FlowUsage', item: 'Water' } },
    { from: 'kstart', to: 'cold', sysml: { metaclass: 'Succession' } },
    { from: 'cold', to: 'warm', label: 'Boiled', sysml: { metaclass: 'Transition', trigger: 'Boiled' } },
    { from: 'warm', to: 'cold', label: '[else]', sysml: { metaclass: 'Succession', guard: 'else' } },
  ],
  layout: {
    boxes: {
      brew: { x: 40, y: 40, width: 600, height: 400 },
      hot: { x: 200, y: 50, width: 24, height: 24 },
      kettle: { x: 700, y: 40, width: 400, height: 300 },
      kstart: { x: 20, y: 20, width: 40, height: 40 },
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
  // A reply, which the package at the end says; a concern added to the objective's.
  Object.assign(sequence.fragments.find((one) => 'text' in one && one.text === 'ready of Ready')!, { kind: 'reply' })
  drive!.sysml = { ...drive!.sysml!, concerns: [{ name: 'comfort' }] }
  return sysmlFormat.serialize(diagram)
}

/**
 * #103's requirements and cases imported and written by the export after edits: a stakeholder of a
 * concern def and a frame of a viewpoint changed, a require's multiplicity, an assume moved to
 * another requirement and a row of assumes added.
 */
export function editedRequirementGaps(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  named('Modularity').sysml = { ...named('Modularity').sysml!, stakeholders: [{ name: 'se', type: 'Engineer' }, { name: 'tester', type: 'Engineer' }] }
  named('structure').sysml = { ...named('structure').sysml!, frames: ['modularity', 'cost'] }
  // The require's multiplicity changed, the assume of cheap now of the viewpoint, a plain assume added beside the one written.
  const swappable = named('Swappable')
  for (const line of diagram.relationships) {
    if (line.from !== swappable.id) continue
    if (line.sysml?.metaclass === 'Require') line.sysml = { metaclass: 'Require', multiplicity: '1' }
    if (line.sysml?.metaclass === 'Assume') line.to = named('structure').id
  }
  swappable.sysml = { ...swappable.sysml!, assume: [...(swappable.sysml!.assume ?? []), { expression: 'true' }] }
  return sysmlFormat.serialize(diagram)
}

/** #103's sequence imported and written by the export after edits: its messages turned round, one added from the driver to the nested controller. */
export function editedSequenceGaps(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!.id
  const sequence = Object.values(diagram.referred ?? {})[0]!.interaction
  sequence.fragments.reverse()
  sequence.fragments.push({ id: 'm9', kind: 'async', from: named('driver'), to: named('controller'), text: 'ping of SetSpeed' })
  return sysmlFormat.serialize(diagram)
}

/**
 * SysML 8/10's model as it is drawn: a logical and a physical part, an allocation def between their
 * definitions, an allocation between the parts and one to a part nested in one, and a view that
 * exposes them, rendered as an interconnection diagram, with its places.
 */
const DRAWN_ALLOCATIONS: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'arch', kind: 'box', name: 'Architecture', sysml: { metaclass: 'Package' } },
    { id: 'LE', kind: 'box', name: 'LogicalElement', inside: 'arch', sysml: { metaclass: 'PartDefinition' } },
    { id: 'PE', kind: 'box', name: 'PhysicalElement', inside: 'arch', sysml: { metaclass: 'PartDefinition' } },
    { id: 'logic', kind: 'box', name: 'logic', inside: 'arch', sysml: { metaclass: 'PartUsage', type: 'LogicalElement' } },
    { id: 'board', kind: 'box', name: 'board', inside: 'arch', sysml: { metaclass: 'PartUsage', type: 'PhysicalElement' } },
    { id: 'chip', kind: 'box', name: 'chip', inside: 'board', sysml: { metaclass: 'PartUsage' } },
  ],
  relationships: [
    { from: 'LE', to: 'PE', label: 'LogicalToPhysical', sysml: { metaclass: 'AllocationDefinition', sourceEnd: 'logical', targetEnd: 'physical' } },
    { from: 'logic', to: 'board', label: 'onBoard', sysml: { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' } },
    { from: 'logic', to: 'chip', sysml: { metaclass: 'AllocationUsage' } },
    // Ends of no name, as SysML writes them: `end : PhysicalElement;`.
    { from: 'PE', to: 'LE', label: 'PhysicalToLogical', sysml: { metaclass: 'AllocationDefinition' } },
  ],
  layout: { boxes: { arch: { x: 40, y: 40, width: 220, height: 120 } }, lines: [] },
  sysmlViews: [
    {
      name: 'deployment',
      owner: 'arch',
      exposes: ['logic', 'board'],
      sysml: { metaclass: 'ViewUsage', render: 'Views::asInterconnectionDiagram' },
      places: { logic: { x: 40, y: 40, width: 160, height: 80 }, board: { x: 320, y: 40, width: 160, height: 80 } },
    },
  ],
}

/**
 * Allocations and views imported and written by the export after edits (SysML 8/10): a box added to
 * a view and one taken off another, an allocation taken out and one drawn anew, and a view added.
 */
export function editedAllocationsAndViews(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!.id
  const views = diagram.sysmlViews!
  const allocation = views.find((view) => view.name === 'allocationView')!
  allocation.exposes = [...allocation.exposes, named('alternator')]
  const logical = views.find((view) => view.name === 'logicalView')!
  logical.exposes = logical.exposes.filter((id) => id !== named('regulator'))
  diagram.relationships = diagram.relationships.filter((line) => line.from !== named('electricalGenerator'))
  diagram.relationships.push({ from: named('electricalGenerator'), to: named('engine'), sysml: { metaclass: 'AllocationUsage', type: 'LogicalToPhysical' } })
  views.push({ name: 'physicalView', owner: named('Physical'), exposes: [named('engine'), named('alternator')], sysml: { metaclass: 'ViewUsage' } })
  return sysmlFormat.serialize(diagram)
}

/**
 * What the package at the end keeps beyond SysML (SysML 3/10, #95): a box's colour, shape and icons,
 * a line of SysML and a plain one drawn their own way, ports of the compartment "ports".
 */
const DRAWN_STYLED: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'vehicle', kind: 'box', name: 'Vehicle', fill: 'blue', icons: ['postgresql'], sysml: { metaclass: 'PartDefinition', ports: [{ name: 'fuel', type: 'FuelPort' }, { name: 'power', type: 'FuelPort', isConjugated: true, direction: 'in' }] } },
    { id: 'Engine', kind: 'box', name: 'Engine', shape: 'cylinder', sysml: { metaclass: 'PartDefinition' } },
    { id: 'FuelPort', kind: 'box', name: 'FuelPort', sysml: { metaclass: 'PortDefinition' } },
    { id: 'store', kind: 'container', name: 'Store', fill: 'green', shape: 'cylinder' },
  ],
  relationships: [
    { from: 'Engine', to: 'vehicle', colour: 'red', line: 'dashed', sysml: { metaclass: 'Specialization' } },
    { from: 'vehicle', to: 'FuelPort', label: 'Needs', colour: 'teal', sysml: { metaclass: 'Dependency' } },
    { from: 'vehicle', to: 'store', label: 'Writes', colour: 'blue', line: 'dotted' },
  ],
}

/** A C4 component diagram with the box around its boundary (J96): parts around their siblings, as the export writes it. */
const DRAWN_ENCLOSED: Diagram = {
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

/**
 * J142's vehicles imported and written after edits the names of the text must follow (SysML 3/10,
 * #95): Engine moved into Power, Vehicle given a short name, Engine a colour, the dependency a line
 * of its own, a port added to the compartment "ports".
 */
export function movedSysml(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const [engine, power, vehicle] = ['Engine', 'Power', 'Vehicle'].map(named)
  engine!.inside = power!.id
  engine!.fill = 'orange'
  vehicle!.sysml = { ...vehicle!.sysml!, shortName: 'V', ports: [{ name: 'charge', type: 'FuelPort' }] }
  for (const line of diagram.relationships) if (line.sysml?.metaclass === 'Dependency') line.colour = 'purple'
  return sysmlFormat.serialize(diagram)
}

/**
 * What the gaps closed after SysML 4/10, 5/10 and 7/10 write, drawn: a chain that goes on into its
 * box's type, kept after the box was renamed (`rightSocket.pin`); a requirement's stakeholder,
 * concern and frame, a constraint of two lines nested in it and a constraint def's expression of
 * two lines; a message between two event occurrences of its lifelines.
 */
const DRAWN_GAPS: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'pkg', kind: 'box', name: 'Quiet', sysml: { metaclass: 'Package', unmapped: ['private import ScalarValues::*;', 'concern def Sleep;', 'concern calm : Sleep;'] } },
    { id: 'Person', kind: 'box', name: 'Person', inside: 'pkg', sysml: { metaclass: 'PartDefinition' } },
    { id: 'Vehicle', kind: 'box', name: 'Vehicle', inside: 'pkg', sysml: { metaclass: 'PartDefinition', attributes: [{ name: 'noise', type: 'Real' }] } },
    { id: 'Socket', kind: 'box', name: 'Socket', inside: 'pkg', sysml: { metaclass: 'PartDefinition', ports: [{ name: 'pin' }] } },
    { id: 'Board', kind: 'box', name: 'Board', inside: 'pkg', sysml: { metaclass: 'PartDefinition' } },
    { id: 'left', kind: 'box', name: 'left', inside: 'Board', sysml: { metaclass: 'PartUsage', type: 'Socket' } },
    { id: 'right', kind: 'box', name: 'rightSocket', inside: 'Board', sysml: { metaclass: 'PartUsage', type: 'Socket' } },
    {
      id: 'quiet', kind: 'box', name: 'quiet', inside: 'pkg',
      sysml: {
        metaclass: 'RequirementUsage', shortName: 'Q1', subject: { name: 'v', type: 'Vehicle' }, stakeholders: [{ name: 'neighbour', type: 'Person' }],
        require: [{ expression: 'v.noise < 70 and\n    v.noise >= 0' }], concerns: [{ name: 'rest', type: 'Sleep' }], frames: ['calm'],
      },
    },
    { id: 'Band', kind: 'box', name: 'Band', inside: 'pkg', sysml: { metaclass: 'ConstraintDefinition', attributes: [{ name: 'x', type: 'Real' }], expression: 'x >= 0 and\n    x < 70' } },
    { id: 'Night', kind: 'box', name: 'Night', inside: 'pkg', sysml: { metaclass: 'OccurrenceDefinition' } },
    { id: 'horn', kind: 'box', name: 'horn', inside: 'Night', sysml: { metaclass: 'PartUsage', unmapped: ['event occurrence honk;'] } },
    { id: 'sleeper', kind: 'box', name: 'sleeper', inside: 'Night', sysml: { metaclass: 'PartUsage', type: 'Person', unmapped: ['event occurrence wake;'] } },
    // The gaps closed after SysML 7/10: a case's subject (its frame) and its objective's frame, a require that names a requirement, a reply and a succession between messages.
    { id: 'rested', kind: 'box', name: 'rested', inside: 'pkg', sysml: { metaclass: 'RequirementUsage', shortName: 'Q2' } },
    {
      id: 'commute', kind: 'box', name: 'commute', inside: 'pkg',
      sysml: { metaclass: 'UseCaseUsage', subject: { name: 'v', type: 'Vehicle' }, objective: 'Arrive rested.', frames: ['calm'] },
    },
  ],
  relationships: [
    { from: 'left', to: 'right', sysml: { metaclass: 'ConnectionUsage', sourceChain: 'left.pin', targetChain: 'right.pin' } },
    { from: 'quiet', to: 'rested', sysml: { metaclass: 'Require' } },
  ],
  referred: {
    night: {
      name: 'Night',
      notation: 'sysmlSequence',
      boxes: [{ id: 'horn', kind: 'box', name: 'horn' }, { id: 'sleeper', kind: 'box', name: 'sleeper' }],
      interaction: {
        lifelines: [{ object: 'horn' }, { object: 'sleeper' }],
        fragments: [
          { id: 'm1', kind: 'async', from: 'horn', to: 'sleeper', text: 'beep', sysml: { fromEvent: 'honk', toEvent: 'wake' } },
          { id: 'm2', kind: 'reply', from: 'sleeper', to: 'horn', text: 'grumble', sysml: { follows: ['beep'] } },
        ],
      },
    },
  },
}

/** What the export writes (SysML 3/10, #95) for the pilot to read: the drawn diagrams fresh, and each round trip imported and edited. */
export function exportedSysmlSamples(): SysmlSample[] {
  const requirements = SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-requirements')!.text
  return [
    { name: 'exported-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN)) },
    { name: 'exported-interconnection-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_INTERCONNECTION)) },
    { name: 'exported-drawn-behaviour', text: sysmlFormat.serialize(structuredClone(DRAWN_BEHAVIOUR)) },
    { name: 'exported-requirements-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_REQUIREMENTS)) },
    { name: 'exported-drawn-styled', text: sysmlFormat.serialize(structuredClone(DRAWN_STYLED)) },
    { name: 'exported-c4-enclosed', text: sysmlFormat.serialize(structuredClone(DRAWN_ENCLOSED)) },
    { name: 'round-trip-vehicles-moved', text: movedSysml(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-vehicles')!.text) },
    { name: 'round-trip-requirements-edited', text: editedRequirements(requirements) },
    { name: 'exported-cases-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_CASES)) },
    { name: 'round-trip-cases-edited', text: editedCases(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-cases')!.text) },
    { name: 'round-trip-behaviour-edited', text: editedBehaviour(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-behaviour')!.text) },
    { name: 'round-trip-behaviour-gaps-edited', text: editedBehaviourGaps(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-behaviour-gaps')!.text) },
    { name: 'exported-behaviour-gaps-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_BEHAVIOUR_GAPS)) },
    { name: 'exported-allocations-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_ALLOCATIONS)) },
    { name: 'exported-gaps-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_GAPS)) },
    { name: 'round-trip-allocations-and-views-edited', text: editedAllocationsAndViews(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-allocations-and-views')!.text) },
    { name: 'round-trip-interconnection-gaps-edited', text: editedInterconnectionGaps(SYSML_INTERCONNECTION_GAPS) },
    { name: 'round-trip-interconnection-named-ends-edited', text: editedNamedEnds(SYSML_INTERCONNECTION_NAMED) },
    { name: 'exported-named-junction-drawn', text: sysmlFormat.serialize(structuredClone(DRAWN_NAMED_JUNCTION)) },
    { name: 'round-trip-filtered-views-by-hand', text: filteredViewByHand(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-filtered-views')!.text) },
    { name: 'round-trip-filtered-views-subviews', text: filteredViewsPastInherited(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-filtered-views')!.text) },
    { name: 'round-trip-view-body-edited', text: editedViewBody() },
    { name: 'round-trip-filtered-views-edited', text: editedFilteredViews(SYSML_ROUND_TRIPS.find((one) => one.name === 'round-trip-filtered-views')!.text) },
    ...SYSML_ROUND_TRIPS.map((one) => ({ name: `${one.name}-exported`, text: exportedSysml(one.text) })),
    { name: 'round-trip-export-gaps-edited', text: editedExportGaps() },
    { name: 'round-trip-requirement-gaps-edited', text: editedRequirementGaps(SYSML_REQUIREMENT_GAPS) },
    { name: 'round-trip-sequence-gaps-edited', text: editedSequenceGaps(SYSML_SEQUENCE_GAPS) },
  ]
}

/**
 * SysML 4/10's gaps edited and written by the export: an end taken off the interface of three
 * ports, which is written anew in its place with two, the cooler renamed, its names following, and
 * the connection that carries fuel renamed.
 */
export function editedInterconnectionGaps(text: string): string {
  const diagram = sysmlFormat.parse(text)
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  const [junction, coolant] = [named('interface'), named('coolant')]
  diagram.relationships = diagram.relationships.filter((line) => !(line.from === junction.id && line.to === coolant.id))
  named('cooler').name = 'radiator'
  // The connections that carry fuel renamed, and the engine and the pump: their headers written anew
  // in their places, their flows and message kept, the names following (`hose.source.fuel` is
  // `pipe.source.fuel`), as the pilot reads a flow named after its interface where that stands in a package.
  diagram.relationships.find((line) => line.label === 'feed')!.label = 'supply'
  diagram.relationships.find((line) => line.label === 'hose')!.label = 'pipe'
  named('engine').name = 'motor'
  named('pump').name = 'feeder'
  return sysmlFormat.serialize(diagram)
}

/**
 * A text of ours imported and written by the export after the edits that #95's last gaps are about
 * (SysML 3/10): parts moved out of the type the chains of connections went through: into the type
 * of one of its parts (`car.engine.fuelIn` becomes `car.powertrain.engine.fuelIn`), into a package
 * (`Kinds::spare.fuelIn`), and into a definition no way leads to (the end and the value cut to
 * `car`); a header's line added while the box its kept name points to moved,
 * a package without its folder, a port row added to a part def written with `;` and taken out, and
 * the box around a view switched on.
 */
export function editedExportGaps(): string {
  const text = `// Our own example of the export's edits.
package Plant {
    part def Vehicle;
    part def Base;
    package Kinds;
    part def Engine {
        port fuelIn;
    }
    part def Brake {
        port pad;
    }
    part def Powertrain;
    part def Car :> Vehicle {
        part powertrain : Powertrain;
        part engine : Engine;
        part spare : Engine;
        part brake : Brake;
    }
    part def Chassis;
    part def Tank {
        port fuelOut;
    }
    part def Rig {
        part car : Car;
        part tank : Tank;
        connect tank.fuelOut to car.engine.fuelIn;
        connect tank.fuelOut to car.spare.fuelIn;
        connect tank.fuelOut to car.brake.pad;
        part stop = car.brake;
    }
}
`
  const first = sysmlFormat.parse(text)
  first.elements.find((one) => one.name === 'Base')!.sysml!.ports = [{ name: 'mount' }]
  const diagram = sysmlFormat.parse(sysmlFormat.serialize(first))
  const named = (name: string) => diagram.elements.find((one) => one.name === name)!
  delete named('Base').sysml!.ports
  named('engine').inside = named('Powertrain').id
  named('spare').inside = named('Kinds').id
  named('brake').inside = named('Chassis').id
  named('Vehicle').inside = named('Kinds').id
  diagram.relationships.push({ from: named('Car').id, to: named('Base').id, sysml: { metaclass: 'Specialization' } })
  delete named('Kinds').shape
  named('Rig').viewEnclosing = true
  return sysmlFormat.serialize(diagram)
}

/**
 * A box added by hand to a view whose own filter leaves it out (SysML 4/10's gaps closed, views.ts):
 * the radio on the view "critical"; its filter goes into the brackets of the view's other expose.
 */
export function filteredViewByHand(text: string): string {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
  const view = ws.views.find((one) => one.name === 'critical')!.id
  return sysmlFormat.serialize(sysmlDiagramOfView(placeObject(ws, view, ws.model.objects.find((one) => one.name === 'radio')!.id), ROOT_VIEW_ID))
}

/**
 * Boxes added by hand that a view's filters leave out where they cannot go into brackets (#103): the
 * radio on `hazards`, which takes `@Hazard` from its view def, and the horn on `critical`, whose own
 * filter changes in the same export. Each is exposed by an unnamed view inside the view.
 */
export function filteredViewsPastInherited(text: string): string {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  let ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
  const view = (name: string) => ws.views.find((one) => one.name === name)!.id
  const box = (name: string) => ws.model.objects.find((one) => one.name === name)!.id
  ws = placeObject(ws, view('hazards'), box('radio'))
  const change = { filters: ['@Hazard and (as Hazard).critical == true'] }
  const filtered = sysmlViewFiltered(ws, view('critical'), change)
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('critical'), sysml: change, ...(filtered !== undefined && { filtered }) })
  ws = placeObject(ws, view('critical'), box('horn'))
  return sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
}

/**
 * A view's doc, aliases and metaclass edited (#103), as the app edits them, and written by the
 * export: a doc changed and one given, an alias added, a view that exposes nothing made a view def
 * (its type written as what it specializes) and a view def made a view.
 */
export function editedViewBody(): string {
  const text = `// Our own example of views with a doc and aliases.
package Car {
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
        render Views::asTreeDiagram;
    }
    view plain {
        expose Car::engine;
    }
}
`
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  let ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
  const view = (name: string) => ws.views.find((one) => one.name === name)!.id
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('parts'), sysml: { doc: 'Every part.', aliases: ['Eng for Car::engine', 'Whl for Car::wheel'] } })
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('WheelsView'), sysml: { metaclass: 'ViewUsage' } })
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('summary'), sysml: { metaclass: 'ViewDefinition' } })
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('plain'), sysml: { doc: 'The engine alone.', aliases: ['Eng for Car::engine'] } })
  return sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
}

/**
 * SysML 8/10's views edited in the workspace, as the app edits them, and written by the export: a
 * view's filter and viewpoint changed (applied to its boxes), the view inside a view moved into a
 * part, a box added to a filtered view.
 */
export function editedFilteredViews(text: string): string {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  let ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, read.diagram, pick(true), pick(false))
  const view = (name: string) => ws.views.find((one) => one.name === name)!.id
  const box = (name: string) => ws.model.objects.find((one) => one.name === name)!.id
  const change = { filters: ['(as Hazard).critical'], viewpoints: ['satisfy requirement safe : SafetyViewpoint;'] }
  const filtered = sysmlViewFiltered(ws, view('hazards'), change)
  ws = applyEvent(ws, { type: 'viewSysmlSet', view: view('hazards'), sysml: change, ...(filtered !== undefined && { filtered }) })
  ws = applyEvent(ws, { type: 'viewMoved', view: view('critical'), into: box('radio') })
  ws = placeObject(ws, view('tables'), box('Seat'))
  return sysmlFormat.serialize(sysmlDiagramOfView(ws, ROOT_VIEW_ID))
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
  // Behaviour (SysML 6/10): a succession between the first two actions of an owner, a guarded transition between its first two states.
  for (const [metaclass, line] of [['ActionUsage', { metaclass: 'Succession' }], ['StateUsage', { metaclass: 'Transition', guard: 'true' }]] as const) {
    const [first, second] = diagram.elements.filter((one) => one.sysml?.metaclass === metaclass && one.inside !== undefined && one.inside === diagram.elements.find((two) => two.sysml?.metaclass === metaclass && two.inside !== undefined)?.inside)
    if (first !== undefined && second !== undefined) diagram.relationships.push({ from: second.id, to: first.id, sysml: line })
  }
  const boxes: Record<string, DrawnBox> = {}
  diagram.elements.forEach((one, at) => (boxes[one.id] = { x: 40 + (at % 4) * 260, y: 40 + Math.floor(at / 4) * 160, width: 220, height: 120 }))
  diagram.title = 'Overview'
  diagram.layout = { boxes, lines: [] }
  return sysmlFormat.serialize(diagram)
}
