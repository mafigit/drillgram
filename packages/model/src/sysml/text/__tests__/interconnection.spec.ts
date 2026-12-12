import { describe, expect, it } from 'vitest'
import { parseSysml, readSysmlDiagram, readSysmlFormat, writeSysmlDiagram } from '../index'
import { validateDiagram } from '../../../diagram/model'
import { SYSML_INTERCONNECTION } from '../../testing/sysmlSamples'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'

// The interconnection view read from SysML v2 text and written back (SysML 4/10, #96): connections,
// interfaces, bindings and flows become lines between the boxes of their ends' feature chains,
// which are kept as written; connection, interface and flow definitions become boxes.

/** A box's names from the top: `VehicleModel::Vehicle::tank::fuelOut`. */
function pathOf(diagram: Diagram, id: string): string {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const names: string[] = []
  for (let at: DiagramElement | undefined = byId.get(id); at !== undefined; at = at.inside === undefined ? undefined : byId.get(at.inside)) names.unshift(at.name)
  return names.join('::')
}

/** The lines as `metaclass from -> to`, their chains, label, type and item. */
const linesOf = (diagram: Diagram) =>
  diagram.relationships.map((line: Relationship) => ({ line: `${line.sysml?.metaclass} ${pathOf(diagram, line.from)} -> ${pathOf(diagram, line.to)}`, ...line.sysml, ...(line.label !== undefined && { label: line.label }) }))

const element = (diagram: Diagram, path: string) => diagram.elements.find((one) => pathOf(diagram, one.id) === path)!

/** Connections that carry flows and messages in their bodies, one each way, and one whose flow runs between other ends. */
const CARRIED = `part def P {
    part a {
        port x;
    }
    part b {
        port y;
    }
    part c;
    connection hose : Hose connect a.x to b.y {
        flow of Fuel from source.fuel to target.fuel;
        message of Ping from target to source;
        flow fuel : FuelFlow of Fuel from hose.source.fuel to hose.target.fuel;
        flow of Gas from a.x.gas to b.y.gas;
    }
    interface a.x to b.y {
        flow of Heat from b to a;
    }
    connect a to b {
        flow of Fuel from c to a;
    }
}
`

/** Connections of three ends: a named, typed one between ports, an interface of no name whose last chain goes on into c's type. */
const NARY = `part def C {
    port w;
}
part def P {
    part a {
        port x;
    }
    part b {
        port y;
    }
    part c : C {
        port z;
    }
    connection hub : Hub connect (a.x, b.y, c.z);
    interface (a, b.y, c.w);
}
`

/**
 * Connections of three ends with names, multiplicities and bodies: a connection whose ends are named,
 * the first with a multiplicity, carrying two flows between them; an interface whose flow names its
 * ends after its own name; one whose flow names an end of no name, one with a doc, one with a message.
 */
const NAMED = `part def P {
    part a {
        port x;
    }
    part b {
        port y;
    }
    part c {
        port z;
    }
    connection hub[2] : Hub connect ([1] s ::> a.x, d ::> b.y, c.z) {
        flow of Fuel from s.self to d.self;
        flow of Gas from d.self to s.self;
    }
    interface bus connect (l ::> a, r ::> b, c) {
        flow of Heat from bus.r.heat to bus.l.heat;
    }
    connect (s ::> a, b, c) {
        flow of Fuel from s.self to c.self;
    }
    connect (s ::> a, d ::> b, c) {
        doc /* Kept. */
    }
    connect (s ::> a, d ::> b, c) {
        message of Ping from d to s;
    }
}
`

describe('the interconnection view read from SysML v2 text', () => {
  it('reads a connection of more than two ends with named ends, multiplicities and the flows it carries between them as its junction', () => {
    const { diagram, kept } = readSysmlDiagram(NAMED)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(kept).toBe(3)
    expect(element(diagram, 'P::hub').sysml).toMatchObject({
      metaclass: 'ConnectionUsage', type: 'Hub', multiplicity: '2',
      flows: [
        { kind: 'flow', item: 'Fuel', from: 's', to: 'd', text: 'flow of Fuel from s.self to d.self;' },
        { kind: 'flow', item: 'Gas', from: 'd', to: 's', text: 'flow of Gas from d.self to s.self;' },
      ],
    })
    expect(element(diagram, 'P::bus').sysml).toMatchObject({ metaclass: 'InterfaceUsage', flows: [{ kind: 'flow', item: 'Heat', from: 'r', to: 'l', text: 'flow of Heat from bus.r.heat to bus.l.heat;' }] })
    expect(linesOf(diagram)).toEqual([
      { line: 'EndFeatureMembership P::hub -> P::a::x', metaclass: 'EndFeatureMembership', targetChain: 'a.x', multiplicity: '1', label: 's' },
      { line: 'EndFeatureMembership P::hub -> P::b::y', metaclass: 'EndFeatureMembership', targetChain: 'b.y', label: 'd' },
      { line: 'EndFeatureMembership P::hub -> P::c::z', metaclass: 'EndFeatureMembership', targetChain: 'c.z' },
      { line: 'EndFeatureMembership P::bus -> P::a', metaclass: 'EndFeatureMembership', targetChain: 'a', label: 'l' },
      { line: 'EndFeatureMembership P::bus -> P::b', metaclass: 'EndFeatureMembership', targetChain: 'b', label: 'r' },
      { line: 'EndFeatureMembership P::bus -> P::c', metaclass: 'EndFeatureMembership', targetChain: 'c' },
    ])
    // A flow that names an end of no name, a body with anything else, a message (a named end is no
    // occurrence, the pilot says): kept as their text.
    expect(element(diagram, 'P').sysml?.unmapped?.map((one) => one.split('\n')[1]?.trim())).toEqual(['flow of Fuel from s.self to c.self;', 'doc /* Kept. */', 'message of Ping from d to s;'])
  })


  it('makes a line of each connection, interface, binding and flow, from the innermost box of each chain, the chain kept as written', () => {
    const { diagram, kept } = readSysmlDiagram(SYSML_INTERCONNECTION)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(kept).toBe(0)
    expect(element(diagram, 'VehicleModel::FuelLine').sysml).toMatchObject({ metaclass: 'InterfaceDefinition' })
    expect(element(diagram, 'VehicleModel::FuelLine::supply').sysml).toMatchObject({ metaclass: 'PortUsage', type: 'FuelPort' })
    expect(element(diagram, 'VehicleModel::Vehicle::powertrain::fuelIn').sysml).toMatchObject({ metaclass: 'PortUsage', direction: 'in', type: 'FuelPort', isConjugated: true })
    expect(linesOf(diagram)).toEqual([
      {
        line: 'BindingConnectorAsUsage VehicleModel::Vehicle::powertrain::fuelIn -> VehicleModel::Vehicle::powertrain::engine::fuelIn',
        metaclass: 'BindingConnectorAsUsage', sourceChain: 'fuelIn', targetChain: 'engine.fuelIn',
      },
      {
        line: 'ConnectionUsage VehicleModel::Vehicle::powertrain::engine::torqueOut -> VehicleModel::Vehicle::powertrain::transmission::torqueIn',
        metaclass: 'ConnectionUsage', sourceChain: 'engine.torqueOut', targetChain: 'transmission.torqueIn',
      },
      {
        line: 'InterfaceUsage VehicleModel::Vehicle::tank::fuelOut -> VehicleModel::Vehicle::powertrain::fuelIn',
        metaclass: 'InterfaceUsage', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.fuelIn', type: 'FuelLine',
      },
      {
        // Two levels down: the transmission's port, inside the powertrain.
        line: 'ConnectionUsage VehicleModel::Vehicle::powertrain::transmission::torqueOut -> VehicleModel::Vehicle::wheels::torqueIn',
        metaclass: 'ConnectionUsage', sourceChain: 'powertrain.transmission.torqueOut', targetChain: 'wheels.torqueIn',
      },
      {
        line: 'FlowUsage VehicleModel::Vehicle::tank::fuelOut -> VehicleModel::Vehicle::powertrain::engine::fuelIn',
        metaclass: 'FlowUsage', sourceChain: 'tank.fuelOut', targetChain: 'powertrain.engine.fuelIn', item: 'Fuel',
      },
    ])
  })

  it('runs a line to the part where its chain goes on into the part\'s type, and keeps the chain', () => {
    const text = `part def Engine {
    port fuelIn;
}
part def Car {
    part engine : Engine;
    part tank {
        port fuelOut;
    }
    connect tank.fuelOut to engine.fuelIn;
}
`
    const { diagram } = readSysmlDiagram(text)
    expect(linesOf(diagram)).toEqual([{ line: 'ConnectionUsage Car::tank::fuelOut -> Car::engine', metaclass: 'ConnectionUsage', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn' }])
  })

  it('reads names, types, items and every form of the statements', () => {
    const text = `part def P {
    part a {
        port x;
        port y;
    }
    part b {
        port x;
        port y;
    }
    connection link : Link connect a.x to b.x;
    interface a.y to b.y;
    binding same bind a.x = b.y;
    flow fuelFlow : FuelFlow of fuel : Fuel from a.x to b.x;
    flow a.y to b.y;
    succession flow of Signal from a to b;
}
connection def Link;
flow def FuelFlow;
`
    const { diagram, kept } = readSysmlDiagram(text)
    expect(kept).toBe(0)
    expect(linesOf(diagram).map(({ line: _line, ...rest }) => rest)).toEqual([
      { metaclass: 'ConnectionUsage', sourceChain: 'a.x', targetChain: 'b.x', type: 'Link', label: 'link' },
      { metaclass: 'InterfaceUsage', sourceChain: 'a.y', targetChain: 'b.y' },
      { metaclass: 'BindingConnectorAsUsage', sourceChain: 'a.x', targetChain: 'b.y', label: 'same' },
      { metaclass: 'FlowUsage', sourceChain: 'a.x', targetChain: 'b.x', type: 'FuelFlow', item: 'fuel : Fuel', label: 'fuelFlow' },
      { metaclass: 'FlowUsage', sourceChain: 'a.y', targetChain: 'b.y' },
      { metaclass: 'SuccessionFlowUsage', sourceChain: 'a', targetChain: 'b', item: 'Signal' },
    ])
    expect(diagram.elements.filter((one) => one.inside === undefined).map((one) => [one.name, one.sysml?.metaclass])).toEqual([
      ['P', 'PartDefinition'],
      ['Link', 'ConnectionDefinition'],
      ['FuelFlow', 'FlowDefinition'],
    ])
  })

  it('reads a flow of items between the parameters of actions as a line between their pins, the parameters in its chains', () => {
    const text = `item def Fuel;
action def ProvidePower {
    action pump {
        out item fuel : Fuel;
    }
    action burn {
        in item fuel : Fuel;
    }
    flow of Fuel from pump.fuel to burn.fuel;
}
`
    const { diagram, kept } = readSysmlDiagram(text)
    expect(kept).toBe(0)
    expect(linesOf(diagram)).toEqual([
      { line: 'FlowUsage ProvidePower::pump::fuel -> ProvidePower::burn::fuel', metaclass: 'FlowUsage', sourceChain: 'pump.fuel', targetChain: 'burn.fuel', item: 'Fuel' },
    ])
    // A parameter is a pin, a box on its action's border (#98's gaps): the flow runs to it.
    expect(element(diagram, 'ProvidePower::pump::fuel').sysml).toMatchObject({ metaclass: 'ItemUsage', type: 'Fuel', direction: 'out', isParameter: true })
    expect(writeSysmlDiagram(diagram)).toBe(text)
    expect(writeSysmlDiagram(readSysmlFormat(text))).toBe(text)
  })

  it('reads a connection of more than two ends as its junction, a box, with a line to each end that keeps its chain', () => {
    const { diagram, kept } = readSysmlDiagram(NARY)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(kept).toBe(0)
    expect(element(diagram, 'P::hub')).toMatchObject({ kind: 'box', inside: element(diagram, 'P').id, sysml: { metaclass: 'ConnectionUsage', type: 'Hub' } })
    // One of no name is named by its keyword.
    expect(element(diagram, 'P::interface').sysml).toMatchObject({ metaclass: 'InterfaceUsage' })
    expect(linesOf(diagram)).toEqual([
      { line: 'EndFeatureMembership P::hub -> P::a::x', metaclass: 'EndFeatureMembership', targetChain: 'a.x' },
      { line: 'EndFeatureMembership P::hub -> P::b::y', metaclass: 'EndFeatureMembership', targetChain: 'b.y' },
      { line: 'EndFeatureMembership P::hub -> P::c::z', metaclass: 'EndFeatureMembership', targetChain: 'c.z' },
      { line: 'EndFeatureMembership P::interface -> P::a', metaclass: 'EndFeatureMembership', targetChain: 'a' },
      { line: 'EndFeatureMembership P::interface -> P::b::y', metaclass: 'EndFeatureMembership', targetChain: 'b.y' },
      { line: 'EndFeatureMembership P::interface -> P::c', metaclass: 'EndFeatureMembership', targetChain: 'c.w' },
    ])
  })

  it('reads the flows and messages a connection or an interface carries as the line\'s, each the way it runs along the line', () => {
    const { diagram, kept } = readSysmlDiagram(CARRIED)
    expect(() => validateDiagram(diagram)).not.toThrow()
    expect(kept).toBe(1)
    expect(linesOf(diagram)).toEqual([
      {
        line: 'ConnectionUsage P::a::x -> P::b::y', metaclass: 'ConnectionUsage', sourceChain: 'a.x', targetChain: 'b.y', type: 'Hose', label: 'hose',
        flows: [
          // By the connection's own ends, as SysML 2.0 wants them there, or by the line's.
          { kind: 'flow', item: 'Fuel', text: 'flow of Fuel from source.fuel to target.fuel;' },
          { kind: 'message', item: 'Ping', isReversed: true, text: 'message of Ping from target to source;' },
          // By the connection's name and its end, as the Release writes it; or by the line's ends as written.
          { kind: 'flow', name: 'fuel', type: 'FuelFlow', item: 'Fuel', text: 'flow fuel : FuelFlow of Fuel from hose.source.fuel to hose.target.fuel;' },
          { kind: 'flow', item: 'Gas', text: 'flow of Gas from a.x.gas to b.y.gas;' },
        ],
      },
      // Its ends a part each, the interface's a port of it: the heat flows back.
      {
        line: 'InterfaceUsage P::a::x -> P::b::y', metaclass: 'InterfaceUsage', sourceChain: 'a.x', targetChain: 'b.y',
        flows: [{ kind: 'flow', item: 'Heat', isReversed: true, text: 'flow of Heat from b to a;' }],
      },
    ])
    // A flow between other ends than the connection's: the statement is kept as its text.
    expect(element(diagram, 'P').sysml?.unmapped).toEqual(['connect a to b {\n        flow of Fuel from c to a;\n    }'])
  })

  it('keeps as text what a line has no place for', () => {
    const text = `part def P {
    part a {
        port x;
    }
    part b {
        port x;
    }
    part c;
    connect a.x to b.x {
        doc /* With a body. */
    }
    connect (a, b, Library::Thing);
    connect [1] a ::> a.x to b.x;
    message of Hello from a to b;
    connect a to Library::Thing;
    abstract connect a to b;
    connect a to b;
}
`
    const { diagram, kept } = readSysmlDiagram(text)
    // The message is no line of the interconnection view: since SysML 7/10 it is a message of P's sequence view.
    expect(kept).toBe(5)
    expect(Object.values(diagram.referred ?? {}).map((one) => one.interaction.fragments.map((message) => 'text' in message && message.text))).toEqual([['of Hello']])
    expect(linesOf(diagram).map(({ line }) => line)).toEqual(['ConnectionUsage P::a -> P::b'])
    expect(element(diagram, 'P').sysml?.unmapped?.map((one) => one.split('\n')[0])).toEqual([
      'connect a.x to b.x {',
      // An n-ary connection with an end that is no box.
      'connect (a, b, Library::Thing);',
      'connect [1] a ::> a.x to b.x;',
      'connect a to Library::Thing;',
      'abstract connect a to b;',
    ])
  })
})

describe('the interconnection view written as SysML v2 text', () => {
  it('writes an imported text back byte for byte while nothing was edited, chains as they came in', () => {
    const { diagram } = readSysmlDiagram(SYSML_INTERCONNECTION)
    expect(writeSysmlDiagram(diagram)).toBe(SYSML_INTERCONNECTION)
    // Read as the format: the model says it all, an interface def's ports its ends, and writes the same from the model alone.
    const model = readSysmlFormat(SYSML_INTERCONNECTION)
    expect(model.sysmlSource).toBeUndefined()
    expect(writeSysmlDiagram(model)).toBe(SYSML_INTERCONNECTION)
  })

  it('changes only the statements of the lines that changed: one gone, one new in its context, one changed', () => {
    const { diagram } = readSysmlDiagram(SYSML_INTERCONNECTION)
    const id = (path: string) => element(diagram, path).id
    const edited = structuredClone(diagram)
    // The binding goes; the flow carries Petrol now; the engine's torque goes straight to the wheels.
    edited.relationships = edited.relationships.filter((line) => line.sysml?.metaclass !== 'BindingConnectorAsUsage')
    edited.relationships.find((line) => line.sysml?.metaclass === 'FlowUsage')!.sysml!.item = 'Petrol'
    edited.relationships.push({
      from: id('VehicleModel::Vehicle::powertrain::engine::torqueOut'),
      to: id('VehicleModel::Vehicle::wheels::torqueIn'),
      label: 'direct',
      sysml: { metaclass: 'ConnectionUsage' },
    })
    const text = writeSysmlDiagram(edited)
    expect(text).not.toContain('bind fuelIn = engine.fuelIn;')
    expect(text).not.toContain('flow of Fuel from')
    expect(text).toContain(`        connect powertrain.transmission.torqueOut to wheels.torqueIn;
        flow of Petrol from tank.fuelOut to powertrain.engine.fuelIn;
        connection direct connect powertrain.engine.torqueOut to wheels.torqueIn;
    }`)
    // All else as it was.
    expect(text.replace(/ *bind .*\n/, '')).toContain('            connect engine.torqueOut to transmission.torqueIn;\n        }')
    const again = readSysmlDiagram(text).diagram
    expect(linesOf(again).map(({ line }) => line)).toEqual([
      'ConnectionUsage VehicleModel::Vehicle::powertrain::engine::torqueOut -> VehicleModel::Vehicle::powertrain::transmission::torqueIn',
      'InterfaceUsage VehicleModel::Vehicle::tank::fuelOut -> VehicleModel::Vehicle::powertrain::fuelIn',
      'ConnectionUsage VehicleModel::Vehicle::powertrain::transmission::torqueOut -> VehicleModel::Vehicle::wheels::torqueIn',
      'FlowUsage VehicleModel::Vehicle::tank::fuelOut -> VehicleModel::Vehicle::powertrain::engine::fuelIn',
      'ConnectionUsage VehicleModel::Vehicle::powertrain::engine::torqueOut -> VehicleModel::Vehicle::wheels::torqueIn',
    ])
  })

  it('renames the names of a chain with the box they name', () => {
    const { diagram } = readSysmlDiagram(SYSML_INTERCONNECTION)
    const edited = structuredClone(diagram)
    element(edited, 'VehicleModel::Vehicle::powertrain::engine').name = 'motor'
    const text = writeSysmlDiagram(edited)
    expect(text).toContain('bind fuelIn = motor.fuelIn;')
    expect(text).toContain('connect motor.torqueOut to transmission.torqueIn;')
    expect(text).toContain('flow of Fuel from tank.fuelOut to powertrain.motor.fuelIn;')
    expect(text.replace(/\bmotor\b/g, 'engine')).toBe(SYSML_INTERCONNECTION)
  })

  it('writes drawn lines fresh in their context, each end a chain from there; read back, the same lines', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlInterconnection',
      elements: [
        { id: 'car', kind: 'box', name: 'Car', sysml: { metaclass: 'PartDefinition' } },
        { id: 'tank', kind: 'box', name: 'tank', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'out', kind: 'box', name: 'fuelOut', inside: 'tank', sysml: { metaclass: 'PortUsage', direction: 'out' } },
        { id: 'power', kind: 'box', name: 'power train', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'engine', kind: 'box', name: 'engine', inside: 'power', sysml: { metaclass: 'PartUsage', type: 'Engine' } },
        { id: 'in', kind: 'box', name: 'fuelIn', inside: 'engine', sysml: { metaclass: 'PortUsage', direction: 'in' } },
        { id: 'Engine', kind: 'box', name: 'Engine', sysml: { metaclass: 'PartDefinition' } },
        { id: 'line', kind: 'box', name: 'FuelLine', sysml: { metaclass: 'InterfaceDefinition' } },
      ],
      relationships: [
        { from: 'out', to: 'in', sysml: { metaclass: 'FlowUsage', item: 'Fuel' } },
        { from: 'out', to: 'in', label: 'hose', sysml: { metaclass: 'InterfaceUsage', type: 'FuelLine' } },
        { from: 'tank', to: 'power', sysml: { metaclass: 'ConnectionUsage' } },
        // A port and its own part: written in the part's owner, the box nearest above both.
        { from: 'in', to: 'engine', sysml: { metaclass: 'BindingConnectorAsUsage' } },
        // A chain kept that still fits: it goes on into the engine's type.
        { from: 'out', to: 'engine', sysml: { metaclass: 'SuccessionFlowUsage', sourceChain: 'tank.fuelOut', targetChain: "'power train'.engine.starter" } },
      ],
    }
    const text = writeSysmlDiagram(drawn)
    expect(text).toContain(`part def Car {
    part tank {
        out port fuelOut;
    }
    part 'power train' {
        part engine : Engine {
            in port fuelIn;
        }
        bind engine.fuelIn = engine;
    }
    flow of Fuel from tank.fuelOut to 'power train'.engine.fuelIn;
    interface hose : FuelLine connect tank.fuelOut to 'power train'.engine.fuelIn;
    connect tank to 'power train';
    succession flow tank.fuelOut to 'power train'.engine.starter;
}`)
    expect(text).toContain('interface def FuelLine;')
    expect(() => parseSysml(text)).not.toThrow()
    const back = readSysmlFormat(text)
    expect(back.sysmlSource).toBeUndefined()
    expect(writeSysmlDiagram(back)).toBe(text)
    expect(back.relationships.map((line) => [line.sysml?.metaclass, line.label, line.sysml?.type, line.sysml?.item])).toEqual([
      // In the order of the text: the binding is in the power train.
      ['BindingConnectorAsUsage', undefined, undefined, undefined],
      ['FlowUsage', undefined, undefined, 'Fuel'],
      ['InterfaceUsage', 'hose', 'FuelLine', undefined],
      ['ConnectionUsage', undefined, undefined, undefined],
      ['SuccessionFlowUsage', undefined, undefined, undefined],
    ])
  })

  it('writes the ports and parts of a connection, interface or flow def as its ends', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'line', kind: 'box', name: 'FuelLine', sysml: { metaclass: 'InterfaceDefinition' } },
        { id: 'supply', kind: 'box', name: 'supply', inside: 'line', sysml: { metaclass: 'PortUsage', type: 'FuelPort' } },
        { id: 'demand', kind: 'box', name: 'demand', inside: 'line', sysml: { metaclass: 'PortUsage', type: 'FuelPort', isConjugated: true } },
        { id: 'mount', kind: 'box', name: 'Mount', sysml: { metaclass: 'ConnectionDefinition', attributes: [{ name: 'torque', type: 'Real' }] } },
        { id: 'holder', kind: 'box', name: 'holder', inside: 'mount', sysml: { metaclass: 'PartUsage' } },
        { id: 'held', kind: 'box', name: 'held', inside: 'mount', sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [],
    }
    const text = writeSysmlDiagram(drawn)
    expect(text).toBe(`interface def FuelLine {
    end port supply : FuelPort;
    end port demand : ~FuelPort;
}

connection def Mount {
    attribute torque : Real;
    end part holder;
    end part held;
}
`)
    const back = readSysmlFormat(text)
    expect(back.sysmlSource).toBeUndefined()
    expect(back.elements.map((one) => [one.name, one.sysml?.metaclass])).toEqual(drawn.elements.map((one) => [one.name, one.sysml?.metaclass]))
  })

  it('keeps the tail of a chain that went on into a type where its box was renamed or moved in a drawn model', () => {
    // P holds a and q, q holds b; each line's target chain goes on past b into b's type (`.x`).
    const drawn = (b: { name: string; inside: string }, targetChain: string): Diagram => ({
      level: 'context',
      elements: [
        { id: 'p', kind: 'box', name: 'P', sysml: { metaclass: 'PartDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'p', sysml: { metaclass: 'PartUsage' } },
        { id: 'q', kind: 'box', name: 'q', inside: 'p', sysml: { metaclass: 'PartUsage' } },
        { id: 'b', kind: 'box', name: b.name, inside: b.inside, sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [{ from: 'a', to: 'b', sysml: { metaclass: 'ConnectionUsage', sourceChain: 'a', targetChain } }],
    })
    // b renamed: the chain from the boxes, then what went on past b.
    expect(writeSysmlDiagram(drawn({ name: 'renamed', inside: 'p' }, 'b.x'))).toContain('    connect a to renamed.x;\n')
    // Its owner renamed, b not: the same.
    expect(writeSysmlDiagram(drawn({ name: 'b', inside: 'q' }, 'old.b.x.y'))).toContain('    connect a to q.b.x.y;\n')
    // b moved out of q, its name the same: past its name, the tail.
    expect(writeSysmlDiagram(drawn({ name: 'b', inside: 'p' }, 'q.b.x'))).toContain('    connect a to b.x;\n')
    // b renamed in q, which stayed: the boxes above it are the same, so the tail is what follows it.
    expect(writeSysmlDiagram(drawn({ name: 'c', inside: 'q' }, 'q.b.x'))).toContain('    connect a to q.c.x;\n')
    // b renamed and moved at once: which step was b cannot be told, so the chain is written from the boxes alone.
    expect(writeSysmlDiagram(drawn({ name: 'c', inside: 'p' }, 'q.b.x'))).toContain('    connect a to c;\n')
    // Read back, the chain written is kept: the tail stays through a round trip.
    const text = writeSysmlDiagram(drawn({ name: 'renamed', inside: 'p' }, 'b.x'))
    expect(readSysmlFormat(text).relationships[0]!.sysml).toEqual({ metaclass: 'ConnectionUsage', targetChain: 'renamed.x' })
  })
  it('writes an n-ary connection back as it came in, and anew in its place where its ends changed', () => {
    const { diagram } = readSysmlDiagram(NARY)
    expect(writeSysmlDiagram(diagram)).toBe(NARY)
    const edited = structuredClone(diagram)
    const hub = element(edited, 'P::hub').id
    // c.z goes from the hub, c itself comes; b is renamed.
    edited.relationships = edited.relationships.filter((line) => !(line.from === hub && line.to === element(edited, 'P::c::z').id))
    edited.relationships.push({ from: hub, to: element(edited, 'P::c').id, sysml: { metaclass: 'EndFeatureMembership' } })
    element(edited, 'P::b').name = 'beta'
    const text = writeSysmlDiagram(edited)
    expect(text).toContain('    connection hub : Hub connect (a.x, beta.y, c);\n')
    expect(text).toContain('    interface (a, beta.y, c.w);\n')
    expect(text.replace('(a.x, beta.y, c)', '(a.x, b.y, c.z)').replace(/\bbeta\b/g, 'b')).toBe(NARY)
    // Its name and type, as the junction's.
    const named = structuredClone(diagram)
    const bus = element(named, 'P::interface')
    bus.name = 'bus'
    bus.sysml!.type = 'Bus'
    expect(writeSysmlDiagram(named)).toContain('    interface bus : Bus connect (a, b.y, c.w);\n')
    // Gone with its box.
    const gone = structuredClone(diagram)
    gone.elements = gone.elements.filter((one) => one.name !== 'hub')
    expect(writeSysmlDiagram(gone)).not.toContain('hub')
  })

  it('writes a junction with named ends and flows back as it came in; edited, only what changed, in its place', () => {
    const { diagram } = readSysmlDiagram(NAMED)
    expect(writeSysmlDiagram(diagram)).toBe(NAMED)
    const edit = (change: (diagram: Diagram) => void) => {
      const copy = structuredClone(diagram)
      change(copy)
      return writeSysmlDiagram(copy)
    }
    const hubOf = (one: Diagram) => element(one, 'P::hub')
    const endTo = (one: Diagram, path: string) => one.relationships.find((line) => line.to === element(one, path).id)!
    // A flow's item: that flow alone, written from its parts where it stood.
    expect(edit((one) => (hubOf(one).sysml!.flows![0] = { kind: 'flow', item: 'Diesel', from: 's', to: 'd' }))).toBe(NAMED.replace('flow of Fuel from s.self to d.self;', 'flow of Diesel from s.self to d.self;'))
    // Given again without their texts, as an agent gives them: nothing is written anew.
    expect(edit((one) => hubOf(one).sysml!.flows!.forEach((flow) => delete flow.text))).toBe(NAMED)
    // Its multiplicity, in its place.
    expect(edit((one) => (hubOf(one).sysml!.multiplicity = '3'))).toBe(NAMED.replace('hub[2]', 'hub[3]'))
    // An end's multiplicity and name: its header anew, as it was written (the multiplicity after the name), its body as it was.
    expect(edit((one) => (endTo(one, 'P::a::x').sysml!.multiplicity = '0..1'))).toBe(NAMED.replace('[1] s ::> a.x', '[0..1] s ::> a.x'))
    expect(edit((one) => (endTo(one, 'P::c::z').label = 'k'))).toBe(NAMED.replace('d ::> b.y, c.z)', 'd ::> b.y, k ::> c.z)'))
    // An end taken off: the flows from or to it go with it, a flow never names what is gone.
    const fewer = edit((one) => (one.relationships = one.relationships.filter((line) => line !== endTo(one, 'P::b::y'))))
    expect(fewer).toContain('    connection hub[2] : Hub connect ([1] s ::> a.x, c.z);\n    interface bus')
    // All its flows taken off: the statement without a body, in its place.
    expect(edit((one) => delete element(one, 'P::bus').sysml!.flows)).toBe(NAMED.replace('interface bus connect (l ::> a, r ::> b, c) {\n        flow of Heat from bus.r.heat to bus.l.heat;\n    }', 'interface bus connect (l ::> a, r ::> b, c);'))
  })

  it('writes a drawn junction with named ends, multiplicities and flows; read back, the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlInterconnection',
      elements: [
        { id: 'car', kind: 'box', name: 'Car', sysml: { metaclass: 'PartDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'b', kind: 'box', name: 'b', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'c', kind: 'box', name: 'c', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        {
          id: 'bus', kind: 'box', name: 'bus', inside: 'car',
          sysml: { metaclass: 'ConnectionUsage', multiplicity: '2', flows: [{ kind: 'flow', item: 'Fuel', from: 'src', to: 'dst' }, { kind: 'flow', name: 'back', from: 'dst', to: 'src' }, { kind: 'flow', from: 'src', to: 'gone' }] },
        },
      ],
      relationships: [
        { from: 'bus', to: 'a', label: 'src', sysml: { metaclass: 'EndFeatureMembership', multiplicity: '1' } },
        { from: 'bus', to: 'b', label: 'dst', sysml: { metaclass: 'EndFeatureMembership' } },
        { from: 'bus', to: 'c', sysml: { metaclass: 'EndFeatureMembership' } },
      ],
    }
    const text = writeSysmlDiagram(drawn)
    expect(text).toContain(`    connection bus[2] connect ([1] src ::> a, dst ::> b, c) {
        flow of Fuel from src.self to dst.self;
        flow back from dst.self to src.self;
    }
}`)
    const back = readSysmlFormat(text)
    expect(writeSysmlDiagram(back)).toBe(text)
    expect(back.elements.find((one) => one.name === 'bus')!.sysml!.flows!.map(({ text: _text, ...parts }) => parts)).toEqual([{ kind: 'flow', item: 'Fuel', from: 'src', to: 'dst' }, { kind: 'flow', name: 'back', from: 'dst', to: 'src' }])
    expect(linesOf(back).map(({ label, multiplicity }) => [label, multiplicity])).toEqual([['src', '1'], ['dst', undefined], [undefined, undefined]])
  })

  it('writes a drawn junction as an n-ary connection in its owner; read back, the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlInterconnection',
      elements: [
        { id: 'car', kind: 'box', name: 'Car', sysml: { metaclass: 'PartDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'x', kind: 'box', name: 'x', inside: 'a', sysml: { metaclass: 'PortUsage' } },
        { id: 'b', kind: 'box', name: 'b', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'c', kind: 'box', name: 'c', inside: 'car', sysml: { metaclass: 'PartUsage' } },
        { id: 'bus', kind: 'box', name: 'bus', inside: 'car', sysml: { metaclass: 'ConnectionUsage', type: 'Bus' } },
        { id: 'plain', kind: 'box', name: 'interface', inside: 'car', sysml: { metaclass: 'InterfaceUsage' } },
      ],
      relationships: [
        { from: 'bus', to: 'x', sysml: { metaclass: 'EndFeatureMembership' } },
        { from: 'bus', to: 'b', sysml: { metaclass: 'EndFeatureMembership' } },
        { from: 'bus', to: 'c', sysml: { metaclass: 'EndFeatureMembership', targetChain: 'c.socket' } },
        { from: 'plain', to: 'a', sysml: { metaclass: 'EndFeatureMembership' } },
        { from: 'plain', to: 'b', sysml: { metaclass: 'EndFeatureMembership' } },
        { from: 'plain', to: 'c', sysml: { metaclass: 'EndFeatureMembership' } },
      ],
    }
    const text = writeSysmlDiagram(drawn)
    expect(text).toContain(`part def Car {
    part a {
        port x;
    }
    part b;
    part c;
    connection bus : Bus connect (a.x, b, c.socket);
    interface (a, b, c);
}`)
    const back = readSysmlFormat(text)
    expect(back.sysmlSource).toBeUndefined()
    expect(writeSysmlDiagram(back)).toBe(text)
    expect(linesOf(back).map(({ line, targetChain }) => [line, targetChain])).toEqual([
      ['EndFeatureMembership Car::bus -> Car::a::x', undefined],
      ['EndFeatureMembership Car::bus -> Car::b', undefined],
      ['EndFeatureMembership Car::bus -> Car::c', 'c.socket'],
      ['EndFeatureMembership Car::interface -> Car::a', undefined],
      ['EndFeatureMembership Car::interface -> Car::b', undefined],
      ['EndFeatureMembership Car::interface -> Car::c', undefined],
    ])
  })
  it('writes the flows and messages a line carries in its body: as they came in, or anew with the line', () => {
    const { diagram } = readSysmlDiagram(CARRIED)
    expect(writeSysmlDiagram(diagram)).toBe(CARRIED)
    // The connection renamed, and the box at its target: written anew in its place, its flows and
    // messages kept, their names following the renames.
    const renamed = structuredClone(diagram)
    renamed.relationships[0]!.label = 'pipe'
    element(renamed, 'P::b').name = 'beta'
    const text = writeSysmlDiagram(renamed)
    expect(text).not.toContain('hose')
    expect(text).toContain(`    connection pipe : Hose connect a.x to beta.y {
        flow of Fuel from source.fuel to target.fuel;
        message of Ping from target to source;
        flow fuel : FuelFlow of Fuel from pipe.source.fuel to pipe.target.fuel;
        flow of Gas from a.x.gas to beta.y.gas;
    }
    interface a.x to beta.y {`)
    expect(() => parseSysml(text)).not.toThrow()
    // A flow taken off: the others stay.
    const fewer = structuredClone(diagram)
    fewer.relationships[1]!.sysml!.flows = undefined
    expect(writeSysmlDiagram(fewer)).toContain('    interface a.x to b.y;\n')
  })

  it('writes back only the flows edited on a line: each in its place, the header and the other flows byte for byte', () => {
    const { diagram } = readSysmlDiagram(CARRIED)
    const edited = (edit: (flows: NonNullable<Relationship['sysml']>['flows'] & object, all: Relationship[]) => void) => {
      const copy = structuredClone(diagram)
      edit(copy.relationships[0]!.sysml!.flows!, copy.relationships)
      return writeSysmlDiagram(copy)
    }
    const first = 'flow of Fuel from source.fuel to target.fuel;'
    // Its item changed, as the line's form does it: its text goes with what it said, the flow is written from its parts where it stood.
    const item = edited((flows) => (flows[0] = { kind: 'flow', item: 'Diesel' }))
    expect(item).toBe(CARRIED.replace(first, 'flow of Diesel from source.self to target.self;'))
    // Turned round: the message runs from the source now.
    expect(edited((flows) => (flows[1] = { kind: 'message', item: 'Ping' }))).toBe(CARRIED.replace('message of Ping from target to source;', 'message of Ping from source to target;'))
    // One taken off, one added at the end: the one goes, the other comes after the last.
    const swapped = edited((flows) => flows.splice(1, 1) && flows.push({ kind: 'message', item: 'Pong' }))
    expect(swapped).toBe(CARRIED.replace('        message of Ping from target to source;\n', '').replace('from a.x.gas to b.y.gas;\n', 'from a.x.gas to b.y.gas;\n        message of Pong from source to target;\n'))
    // One added between two: there.
    const between = edited((flows) => flows.splice(1, 0, { kind: 'flow', name: 'oil', item: 'Oil' }))
    expect(between).toBe(CARRIED.replace(`${first}\n`, `${first}\n        flow oil of Oil from source.self to target.self;\n`))
    // Given again without their texts, as an agent gives them, the same: nothing is written anew.
    expect(edited((flows) => flows.forEach((flow) => delete flow.text))).toBe(CARRIED)
    // The interface's only flow taken off: its statement without a body, where it stood.
    expect(edited((_, all) => delete all[1]!.sysml!.flows)).toBe(CARRIED.replace('    interface a.x to b.y {\n        flow of Heat from b to a;\n    }\n', '    interface a.x to b.y;\n'))
    // Renamed and a flow edited at once: its header anew, the flow in its place, the others as they were.
    const both = structuredClone(diagram)
    both.relationships[0]!.label = 'pipe'
    both.relationships[0]!.sysml!.flows![3] = { kind: 'flow', item: 'Steam' }
    expect(writeSysmlDiagram(both)).toBe(CARRIED.replace('hose : Hose', 'pipe : Hose').replace('hose.source.fuel to hose.target.fuel', 'pipe.source.fuel to pipe.target.fuel').replace('flow of Gas from a.x.gas to b.y.gas;', 'flow of Steam from source.self to target.self;'))
  })

  it('writes the flows of a line that runs to another box from their parts: their names named its ends before', () => {
    const { diagram } = readSysmlDiagram(CARRIED)
    const moved = structuredClone(diagram)
    moved.relationships[0]!.to = element(moved, 'P::c').id
    delete moved.relationships[0]!.sysml!.targetChain
    const text = writeSysmlDiagram(moved)
    expect(text).toContain(`    connection hose : Hose connect a.x to c {
        flow of Fuel from source.self to target.self;
        message of Ping from target to source;
        flow fuel : FuelFlow of Fuel from source.self to target.self;
        flow of Gas from source.self to target.self;
    }
}`)
    expect(text).not.toContain('b.y.gas')
  })

  it('writes a flow kept from its text in a drawn model with its names following the line and its boxes, else from its parts', () => {
    const drawn: Diagram = {
      level: 'context',
      elements: [
        { id: 'p', kind: 'box', name: 'P', sysml: { metaclass: 'PartDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'p', sysml: { metaclass: 'PartUsage' } },
        { id: 'b', kind: 'box', name: 'renamed', inside: 'p', sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [
        {
          // Its target chain as the text wrote it, before the box was renamed.
          from: 'a', to: 'b', label: 'feed', sysml: {
            metaclass: 'ConnectionUsage',
            targetChain: 'b',
            flows: [
              { kind: 'flow', item: 'Fuel', text: 'flow of Fuel from source.fuel to target.fuel;' },
              { kind: 'flow', item: 'Gas', text: 'flow of Gas from a.gas to b.gas;' },
              { kind: 'flow', item: 'Heat', text: 'flow of Heat from hose.source.heat to hose.target.heat;' },
              { kind: 'flow', item: 'Oil', text: 'flow of Oil from x.oil to y.oil;' },
            ],
          },
        },
      ],
    }
    expect(writeSysmlDiagram(drawn)).toContain(`    connection feed connect a to renamed {
        flow of Fuel from source.fuel to target.fuel;
        flow of Gas from a.gas to renamed.gas;
        flow of Heat from feed.source.heat to feed.target.heat;
        flow of Oil from source.self to target.self;
    }`)
  })

  it('writes the flows and messages of a drawn line from what it says of them; read back, the same', () => {
    const drawn: Diagram = {
      level: 'context',
      elements: [
        { id: 'p', kind: 'box', name: 'P', sysml: { metaclass: 'PartDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'p', sysml: { metaclass: 'PartUsage' } },
        { id: 'b', kind: 'box', name: 'b', inside: 'p', sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [
        {
          from: 'a', to: 'b', sysml: {
            metaclass: 'ConnectionUsage',
            flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', item: 'Ping', isReversed: true }, { kind: 'flow', name: 'heat', type: 'HeatFlow' }, { kind: 'message' }],
          },
        },
      ],
    }
    const text = writeSysmlDiagram(drawn)
    expect(text).toContain(`part def P {
    part a;
    part b;
    connect a to b {
        flow of Fuel from source.self to target.self;
        message of Ping from target to source;
        flow heat : HeatFlow from source.self to target.self;
        message source to target;
    }
}`)
    const back = readSysmlFormat(text)
    expect(back.relationships[0]!.sysml!.flows).toEqual([
      { kind: 'flow', item: 'Fuel', text: 'flow of Fuel from source.self to target.self;' },
      { kind: 'message', item: 'Ping', isReversed: true, text: 'message of Ping from target to source;' },
      { kind: 'flow', name: 'heat', type: 'HeatFlow', text: 'flow heat : HeatFlow from source.self to target.self;' },
      { kind: 'message', text: 'message source to target;' },
    ])
    expect(writeSysmlDiagram(back)).toBe(text)
  })
})
