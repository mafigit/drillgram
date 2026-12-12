import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { tidySysmlElement } from '../../model'
import { sysmlCompartmentsOf } from '../../features'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { Interaction } from '../../../uml/interaction'
import type { SysmlElement } from '../../model'

// Cases and sequences read into boxes, lines and messages and written back (SysML 7/10): use
// cases with their subject, actors, objective and includes; analysis and verification cases, a
// verification case's objective verifying requirements; messages between the parts of an
// occurrence, read as a sequence view. An imported text unedited comes back byte for byte, an
// edited one changed where it was edited. Our own small examples.

const SOURCE = `package Driving {
    part def Vehicle;
    part def Driver;
    item def StartCmd;
    requirement <'R1'> massLimit {
        doc /* The vehicle shall weigh at most 2000 kg. */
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
    use case drive : 'Drive Vehicle' {
        include 'start up';
    }
    use case 'start up';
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
    part def StartUp {
        part driver : Driver {
            event occurrence turnKey;
        }
        part car : Vehicle;
        message start of StartCmd from driver.turnKey to car;
        then message ready from car to driver;
    }
}
`

const byName = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const sysmlOf = (diagram: Diagram, name: string) => {
  const { origin: _origin, unmapped: _unmapped, ...rest } = byName(diagram, name).sysml!
  return rest
}
const nameOf = (diagram: Diagram, id: string) => diagram.elements.find((element) => element.id === id)?.name
/** The lines as `from to metaclass label`. */
const lines = (diagram: Diagram) => diagram.relationships.map((line) => [nameOf(diagram, line.from), nameOf(diagram, line.to), line.sysml?.metaclass ?? 'plain', line.label].filter(Boolean).join(' '))
/** The messages of the sequences as `from to: text`, by the name of each. */
const sequences = (diagram: Diagram) =>
  Object.values(diagram.referred ?? {}).map((one) => ({
    name: one.name,
    notation: one.notation,
    owner: one.owner === undefined ? undefined : nameOf(diagram, one.owner),
    lifelines: one.interaction.lifelines.map((lifeline) => one.boxes.find((box) => box.id === lifeline.object)?.name),
    messages: one.interaction.fragments.map((message) => 'from' in message && `${one.boxes.find((box) => box.id === message.from)?.name} to ${one.boxes.find((box) => box.id === message.to)?.name}: ${message.text}`),
  }))
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}
const imported = (text = SOURCE): Diagram => sysmlFormat.parse(text)
const edit = (diagram: Diagram, name: string, sysml: Partial<SysmlElement>): void => {
  const element = byName(diagram, name)
  element.sysml = { ...element.sysml!, ...sysml }
}
const idOf = (diagram: Diagram, name: string) => byName(diagram, name).id
const interactionOf = (diagram: Diagram): Interaction => Object.values(diagram.referred!)[0]!.interaction

describe('cases read into boxes', () => {
  it('makes a box of each use case, analysis and verification case, and of each actor in its case', () => {
    const { diagram } = readSysmlDiagram(SOURCE)
    expect(() => validateDiagram(diagram)).not.toThrow()
    const owner = (element: DiagramElement) => (element.inside === undefined ? undefined : nameOf(diagram, element.inside))
    expect(diagram.elements.map((element) => [element.name, element.sysml?.metaclass, owner(element)])).toEqual([
      ['Driving', 'Package', undefined],
      ['Vehicle', 'PartDefinition', 'Driving'],
      ['Driver', 'PartDefinition', 'Driving'],
      ['StartCmd', 'ItemDefinition', 'Driving'],
      ['massLimit', 'RequirementUsage', 'Driving'],
      ['Drive Vehicle', 'UseCaseDefinition', 'Driving'],
      ['driver', 'ActorUsage', 'Drive Vehicle'],
      ['passengers', 'ActorUsage', 'Drive Vehicle'],
      ['Start Engine', 'UseCaseDefinition', 'Driving'],
      ['drive', 'UseCaseUsage', 'Driving'],
      ['start up', 'UseCaseUsage', 'Driving'],
      ['FuelEconomy', 'AnalysisCaseDefinition', 'Driving'],
      ['MassTest', 'VerificationCaseDefinition', 'Driving'],
      ['massCheck', 'VerificationCaseUsage', 'Driving'],
      ['StartUp', 'PartDefinition', 'Driving'],
      ['driver', 'PartUsage', 'StartUp'],
      ['car', 'PartUsage', 'StartUp'],
    ])
    expect(sysmlOf(diagram, 'Drive Vehicle')).toEqual({
      metaclass: 'UseCaseDefinition',
      doc: 'Driving it somewhere.',
      subject: { name: 'vehicle', type: 'Vehicle' },
      objective: 'Get the driver where they want to go.',
    })
    expect(diagram.elements.filter((element) => element.sysml?.metaclass === 'ActorUsage').map((element) => element.sysml)).toEqual([
      expect.objectContaining({ metaclass: 'ActorUsage', type: 'Driver' }),
      expect.objectContaining({ metaclass: 'ActorUsage', type: 'Driver', multiplicity: '0..4' }),
    ])
    expect(sysmlOf(diagram, 'FuelEconomy')).toEqual({ metaclass: 'AnalysisCaseDefinition', subject: { name: 'v', type: 'Vehicle' }, objective: 'Know how far it goes.' })
    // An analysis's result is kept as its text.
    expect(byName(diagram, 'FuelEconomy').sysml!.unmapped).toEqual(['return economy : Real;'])
    expect(sysmlOf(diagram, 'MassTest')).toEqual({ metaclass: 'VerificationCaseDefinition', subject: { name: 'v', type: 'Vehicle' }, objective: 'Weigh it.' })
    expect(sysmlOf(diagram, 'massCheck')).toEqual({ metaclass: 'VerificationCaseUsage', type: 'MassTest' })
    // The event occurrence stays in its part, as its text.
    expect(diagram.elements.find((element) => element.name === 'driver' && element.sysml?.metaclass === 'PartUsage')!.sysml!.unmapped).toEqual(['event occurrence turnKey;'])
  })

  it('makes lines of the includes, a verify of a verification case\'s objective, and a sequence of the messages', () => {
    const { diagram } = readSysmlDiagram(SOURCE)
    expect(lines(diagram)).toEqual(['Drive Vehicle Start Engine Include start engine', 'drive start up Include', 'MassTest massLimit Verify'])
    expect(sequences(diagram)).toEqual([
      { name: 'StartUp', notation: 'sysmlSequence', owner: 'StartUp', lifelines: ['driver', 'car'], messages: ['driver to car: start of StartCmd', 'car to driver: ready'] },
    ])
    expect(byName(diagram, 'StartUp').sysml!.unmapped).toBeUndefined()
    // The event occurrence the first message starts at is kept on it, by its name in its lifeline.
    expect(interactionOf(diagram).fragments.map((message) => ('kind' in message ? message.sysml : undefined))).toEqual([{ fromEvent: 'turnKey' }, undefined])
  })

  it('keeps as text a message to what is no part of its owner, and an objective that says more', () => {
    const text = `part def A {
    part x;
    message m from x to y;
}
part y;
use case def U {
    objective {
        doc /* One. */
        require constraint { true }
    }
}
`
    const { diagram } = readSysmlDiagram(text)
    expect(diagram.referred).toBeUndefined()
    expect(byName(diagram, 'A').sysml!.unmapped).toEqual(['message m from x to y;'])
    expect(byName(diagram, 'U').sysml).toEqual(expect.objectContaining({ unmapped: ['objective {\n        doc /* One. */\n        require constraint { true }\n    }'] }))
    expect(byName(diagram, 'U').sysml!.objective).toBeUndefined()
  })
})

describe('cases written back', () => {
  it('writes an imported text back unedited, byte for byte', () => {
    expect(sysmlFormat.serialize(imported())).toBe(SOURCE)
  })

  it('writes an objective and a subject changed in place', () => {
    const diagram = imported()
    edit(diagram, 'Drive Vehicle', { objective: 'Arrive.', subject: { name: 'car', type: 'Vehicle' } })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(SOURCE, text).filter((line) => line.includes('subject') || line.includes('Arrive') || line.includes('Get the driver'))).toEqual([
      '-        subject vehicle : Vehicle;',
      '-            doc /* Get the driver where they want to go. */',
      '+        subject car : Vehicle;',
      '+            doc /* Arrive. */',
    ])
    expect(sysmlOf(imported(text), 'Drive Vehicle')).toMatchObject({ objective: 'Arrive.', subject: { name: 'car', type: 'Vehicle' } })
  })

  it('writes a verify drawn from a verification case in its objective', () => {
    const diagram = imported()
    diagram.relationships.push({ from: idOf(diagram, 'massCheck'), to: idOf(diagram, 'massLimit'), sysml: { metaclass: 'Verify' } })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(SOURCE, text)).toEqual([
      '-    verification massCheck : MassTest;',
      '+    verification massCheck : MassTest {',
      '+        objective {',
      '+            verify massLimit;',
      '+        }',
      '+    }',
    ])
    expect(lines(imported(text))).toContain('massCheck massLimit Verify')
  })

  it('takes a verify out of an objective where its line is gone, and an include out where its line is', () => {
    const diagram = imported()
    diagram.relationships = diagram.relationships.filter((line) => line.sysml?.metaclass !== 'Verify' && line.label !== 'start engine')
    const text = sysmlFormat.serialize(diagram)
    expect(text).not.toContain('verify massLimit;')
    expect(text).not.toContain("include use case 'start engine'")
    expect(text).toContain('            doc /* Weigh it. */\n')
    expect(lines(imported(text))).toEqual(['drive start up Include'])
  })

  it('writes an include drawn in the use case that includes', () => {
    const diagram = imported()
    diagram.relationships.push({ from: idOf(diagram, 'Start Engine'), to: idOf(diagram, 'start up'), sysml: { metaclass: 'Include' } })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(SOURCE, text)).toEqual(["+        include 'start up';"])
    expect(lines(imported(text))).toContain('Start Engine start up Include')
  })

  it('writes messages back in their order: one added after the last, the rest kept as written', () => {
    const diagram = imported()
    const interaction = interactionOf(diagram)
    const [driver, car] = interaction.lifelines.map((lifeline) => lifeline.object)
    interaction.fragments.push({ id: 'm9', kind: 'async', from: driver!, to: car!, text: 'stop of StopCmd' })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(SOURCE, text)).toEqual(['+        then message stop of StopCmd from driver to car;'])
    expect(sequences(imported(text))[0]!.messages).toEqual(['driver to car: start of StartCmd', 'car to driver: ready', 'driver to car: stop of StopCmd'])
  })

  it('writes the messages anew from where their order changed', () => {
    const diagram = imported()
    const interaction = interactionOf(diagram)
    interaction.fragments.reverse()
    const text = sysmlFormat.serialize(diagram)
    expect(sequences(imported(text))[0]!.messages).toEqual(['car to driver: ready', 'driver to car: start of StartCmd'])
    // Written anew, a message names the event occurrence it starts at, not its lifeline alone.
    expect(text).toContain('        message ready from car to driver;\n        then message start of StartCmd from driver.turnKey to car;\n')
    expect(interactionOf(imported(text)).fragments.map((message) => ('kind' in message ? message.sysml : undefined))).toEqual([undefined, { fromEvent: 'turnKey' }])
  })

  it('writes a message anew where only its event occurrence changed', () => {
    const diagram = imported()
    const first = interactionOf(diagram).fragments[0]!
    if (!('kind' in first)) throw new Error('no message')
    first.sysml = { toEvent: 'ignite' }
    const text = sysmlFormat.serialize(diagram)
    // From it on, the messages are written anew in their order: the same lines but the first.
    expect(changed(SOURCE, text)).toEqual(['-        message start of StartCmd from driver.turnKey to car;', '+        message start of StartCmd from driver to car.ignite;'])
  })
})

describe('concerns and frames of a case, in its objective', () => {
  const CASE = `use case def Drive {
    subject v : Vehicle;
    objective {
        doc /* Arrive. */
        concern comfort : Comfort;
        concern :>> calm;
        frame safety;
        frame concern noise {
            doc /* Quiet. */
        }
    }
}
`
  it('are rows of the case, the objective still its objective; written back unedited', () => {
    const diagram = imported(CASE)
    expect(sysmlOf(diagram, 'Drive')).toEqual({
      metaclass: 'UseCaseDefinition',
      subject: { name: 'v', type: 'Vehicle' },
      objective: 'Arrive.',
      concerns: [{ name: 'comfort', type: 'Comfort' }, { name: 'calm', written: 'concern :>> calm;' }],
      frames: ['safety', { name: 'noise', written: 'frame concern noise {\n    doc /* Quiet. */\n}' }],
    })
    expect(byName(diagram, 'Drive').sysml!.unmapped).toBeUndefined()
    expect(sysmlCompartmentsOf(byName(diagram, 'Drive').sysml!)).toEqual([
      { name: 'objective', rows: ['Arrive.'] },
      { name: 'concerns', rows: ['comfort : Comfort', ':>> calm'] },
      { name: 'frames', rows: ['safety', 'concern noise { … }'] },
    ])
    expect(sysmlFormat.serialize(diagram)).toBe(CASE)
  })

  it('write the objective anew in its place where they changed, a row that says more as written', () => {
    const diagram = imported(CASE)
    edit(diagram, 'Drive', { concerns: [{ name: 'comfort', type: 'Comfort' }] })
    const text = sysmlFormat.serialize(diagram)
    expect(changed(CASE, text)).toEqual(['-        concern :>> calm;'])
    expect(sysmlOf(imported(text), 'Drive').concerns).toEqual([{ name: 'comfort', type: 'Comfort' }])
    // A stakeholder is a parameter, which an objective may not have before its subject: the objective stays text.
    const kept = imported(CASE.replace('        concern comfort : Comfort;\n', '        stakeholder driver : Driver;\n'))
    expect(sysmlOf(kept, 'Drive').objective).toBeUndefined()
    expect(byName(kept, 'Drive').sysml!.unmapped).toHaveLength(1)
  })

  it('are written fresh in the objective of a drawn case, and read back the same', () => {
    const sysml: SysmlElement = { metaclass: 'UseCaseUsage', objective: 'Go.', concerns: [{ name: 'cost', type: 'Cost' }], frames: ['comfort'] }
    const drawn: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: [{ id: 'e1', kind: 'box', name: 'commute', sysml }], relationships: [] }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toBe(`use case commute {
    objective {
        doc /* Go. */
        concern cost : Cost;
        frame comfort;
    }
}
`)
    expect(sysmlFormat.parse(text).elements[0]!.sysml).toEqual(sysml)
  })
})

describe('the kind of a message (SysML has no word for it: the package at the end keeps it)', () => {
  const KINDS = `${SOURCE}package DiagramLayouts {
    doc /* Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout. Its other metadata says what the diagram draws beyond SysML: the kind of a box, a line that is no relationship of SysML. */
    metadata def DiagramLayout {
        attribute viewName : ScalarValues::String;
        attribute boxes : Base::Anything[0..*] ordered nonunique;
    }
    metadata def DiagramMessage {
        attribute sequence : ScalarValues::String;
        attribute place : ScalarValues::Integer;
        attribute kind : ScalarValues::String;
    }
    metadata DiagramMessage {
        sequence = "Driving::StartUp";
        place = 2;
        kind = "reply";
    }
}
`
  const kinds = (diagram: Diagram) => interactionOf(diagram).fragments.map((message) => ('kind' in message ? message.kind : undefined))

  it('reads a message asynchronous, as SysML\'s message is, unless the package says another kind; and writes it back unedited', () => {
    expect(kinds(imported())).toEqual(['async', 'async'])
    expect(kinds(imported(KINDS))).toEqual(['async', 'reply'])
    expect(sysmlFormat.serialize(imported(KINDS))).toBe(KINDS)
  })

  it('writes a kind changed into the package, the messages as they are', () => {
    const diagram = imported(KINDS)
    const [first] = interactionOf(diagram).fragments
    if (!('kind' in first!)) throw new Error('no message')
    first.kind = 'sync'
    const text = sysmlFormat.serialize(diagram)
    expect(text.slice(0, SOURCE.length)).toBe(SOURCE)
    expect(text).toContain('    metadata DiagramMessage {\n        sequence = "Driving::StartUp";\n        place = 1;\n        kind = "sync";\n    }\n')
    expect(kinds(imported(text))).toEqual(['sync', 'reply'])
    // Back to asynchronous: no row says it.
    first.kind = 'async'
    const second = interactionOf(diagram).fragments[1]!
    if (!('kind' in second)) throw new Error('no message')
    second.kind = 'async'
    expect(sysmlFormat.serialize(diagram)).not.toContain('DiagramMessage')
  })

  it('writes a drawn sequence\'s kinds fresh, and reads them back', () => {
    const drawn = structuredClone(DRAWN)
    const fragments = Object.values(drawn.referred!)[0]!.interaction.fragments
    Object.assign(fragments[0]!, { kind: 'sync' })
    Object.assign(fragments[1]!, { kind: 'reply' })
    const text = sysmlFormat.serialize(drawn)
    expect(text.startsWith(DRAWN_TEXT)).toBe(true)
    expect(text).toContain('    metadata DiagramMessage {\n        sequence = "";\n        place = 1;\n        kind = "sync";\n    }\n')
    expect(kinds(sysmlFormat.parse(text))).toEqual(['sync', 'reply'])
  })
})

describe('successions between messages (their order beyond the text\'s)', () => {
  const TALK = `part def Talk {
    part a;
    part b;
    message ping from a to b;
    message pong from b to a;
    message bye from a to b;
    first pong then ping;
}
`
  const order = (diagram: Diagram) => interactionOf(diagram).fragments.map((message) => ('kind' in message ? [message.text, message.sysml?.follows] : undefined))

  it('draws the messages in the order the successions give, each keeping the messages it follows, and writes the text back unedited', () => {
    const diagram = imported(TALK)
    expect(order(diagram)).toEqual([['pong', undefined], ['ping', ['pong']], ['bye', undefined]])
    expect(byName(diagram, 'Talk').sysml!.unmapped).toBeUndefined()
    expect(sysmlFormat.serialize(diagram)).toBe(TALK)
  })

  it('keeps a message written `then` after the one before it, as a succession', () => {
    const text = `part def Talk {
    part a;
    part b;
    message ping from a to b;
    then message pong from b to a;
    message hello from a to b;
    first hello then ping;
}
`
    const diagram = imported(text)
    expect(order(diagram)).toEqual([['hello', undefined], ['ping', ['hello']], ['pong', undefined]])
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('keeps a succession between messages that are no parts of the sequence, or that says more, as text', () => {
    const text = `part def Talk {
    part a;
    part b;
    message ping from a to b;
    message pong from b to a;
    succession s first pong then ping;
}
`
    const diagram = imported(text)
    expect(order(diagram)).toEqual([['ping', undefined], ['pong', undefined]])
    expect(byName(diagram, 'Talk').sysml!.unmapped).toEqual(['succession s first pong then ping;'])
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('takes a succession out where the order drawn no longer keeps it, and writes the messages anew in that order', () => {
    const diagram = imported(TALK)
    const fragments = interactionOf(diagram).fragments
    fragments.splice(0, 2, fragments[1]!, fragments[0]!)
    const text = sysmlFormat.serialize(diagram)
    expect(text).not.toContain('first pong then ping;')
    expect(order(imported(text)).map((one) => one![0])).toEqual(['ping', 'pong', 'bye'])
  })

  it('writes a drawn message\'s successions fresh, after the messages, and reads them back', () => {
    const drawn = structuredClone(DRAWN)
    const fragments = Object.values(drawn.referred!)[0]!.interaction.fragments
    Object.assign(fragments[1]!, { sysml: { follows: ['ping'] } })
    const text = sysmlFormat.serialize(drawn)
    expect(text).toContain('message ping of Ping from a to b;\n\nmessage pong from b to a;\n\nfirst ping then pong;\n')
    expect(order(sysmlFormat.parse(text))).toEqual([['ping of Ping', undefined], ['pong', ['ping']]])
  })
})

/**
 * Messages of no ends and messages between event occurrences of nested parts (#103): `setSpeed`
 * says no ends, its lifelines' `event setSpeed.sourceEvent;` and `.targetEvent;` say them; `fuel`
 * runs between parts nested in `vehicle`; `publish` carries a payload with a multiplicity.
 */
const CRUISE = `occurrence def Cruise {
    part driver {
        event setSpeed.sourceEvent;
        event publish.sourceEvent;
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
`

describe('messages of no ends, and between event occurrences of nested parts (#103)', () => {
  it('are messages of the sequence: one of no ends between the lifelines its event occurrences stand in, one to a nested part on its lifeline', () => {
    const diagram = imported(CRUISE)
    expect(sequences(diagram)).toEqual([
      {
        name: 'Cruise',
        notation: 'sysmlSequence',
        owner: 'Cruise',
        lifelines: ['driver', 'vehicle', 'controller', 'engine'],
        messages: ['driver to controller: setSpeed of SetSpeed', 'controller to engine: fuel of Fuel', 'driver to vehicle: publish of Publish[1]'],
      },
    ])
    expect(interactionOf(diagram).fragments.map((message) => ('kind' in message ? message.sysml : undefined))).toEqual([
      { byEvents: true },
      { fromEvent: 'fuelSent', toEvent: 'fuelled', follows: ['setSpeed'] },
      { byEvents: true },
    ])
    expect(byName(diagram, 'Cruise').sysml!.unmapped).toBeUndefined()
    expect(sysmlFormat.serialize(diagram)).toBe(CRUISE)
  })

  it('keeps as text a message of no ends whose event occurrences are not both found', () => {
    const text = `part def Talk {
    part a {
        event ping.sourceEvent;
    }
    part b;
    message ping of Ping;
}
`
    const diagram = imported(text)
    expect(diagram.referred).toBeUndefined()
    expect(byName(diagram, 'Talk').sysml!.unmapped).toEqual(['message ping of Ping;'])
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('keeps as text a message to a nested part whose name another box there has, or to a nested port: a lifeline is found by its name and shown alone', () => {
    const text = `part def Talk {
    part a {
        part p;
        port q;
    }
    part b {
        part p;
    }
    message ping from a.p to b.p;
    message pong from b to a.q;
}
`
    const diagram = imported(text)
    expect(diagram.referred).toBeUndefined()
    expect(byName(diagram, 'Talk').sysml!.unmapped).toEqual(['message ping from a.p to b.p;', 'message pong from b to a.q;'])
    expect(sysmlFormat.serialize(diagram)).toBe(text)
  })

  it('writes them anew in their order: one of no ends with no ends, one to a nested part through its owner', () => {
    const diagram = imported(CRUISE)
    interactionOf(diagram).fragments.reverse()
    const text = sysmlFormat.serialize(diagram)
    expect(text).toBe(
      CRUISE.replace(
        '    message setSpeed of SetSpeed;\n    message fuel of Fuel from vehicle.controller.fuelSent to vehicle.engine.fuelled;\n    message publish of Publish[1];\n    first setSpeed then fuel;\n',
        '    message publish of Publish[1];\n    then message fuel of Fuel from vehicle.controller.fuelSent to vehicle.engine.fuelled;\n    then message setSpeed of SetSpeed;\n',
      ),
    )
    expect(sequences(imported(text))[0]!.messages).toEqual(['driver to vehicle: publish of Publish[1]', 'controller to engine: fuel of Fuel', 'driver to controller: setSpeed of SetSpeed'])
  })

  it('writes a message drawn to a nested part through its owner, and one of no ends with its ends where its lifelines say none', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlGeneral',
      elements: [
        { id: 'talk', kind: 'box', name: 'Talk', sysml: { metaclass: 'OccurrenceDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'talk', sysml: { metaclass: 'PartUsage' } },
        { id: 'b', kind: 'box', name: 'b', inside: 'talk', sysml: { metaclass: 'PartUsage' } },
        { id: 'c', kind: 'box', name: 'c', inside: 'b', sysml: { metaclass: 'PartUsage' } },
      ],
      relationships: [],
      referred: {
        i1: {
          name: 'Talk',
          notation: 'sysmlSequence',
          owner: 'talk',
          boxes: [{ id: 'a', kind: 'box', name: 'a' }, { id: 'c', kind: 'box', name: 'c' }],
          interaction: {
            lifelines: [{ object: 'a' }, { object: 'c' }],
            fragments: [
              { id: 'm1', kind: 'async', from: 'a', to: 'c', text: 'ping of Ping[1]' },
              { id: 'm2', kind: 'async', from: 'c', to: 'a', text: 'pong', sysml: { byEvents: true } },
            ],
          },
        },
      },
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toContain('    message ping of Ping[1] from a to b.c;\n    then message pong from b.c to a;\n')
    expect(sequences(sysmlFormat.parse(text))[0]).toMatchObject({ owner: 'Talk', lifelines: ['a', 'c'], messages: ['a to c: ping of Ping[1]', 'c to a: pong'] })
  })
})

describe('event occurrences of a sequence written fresh', () => {
  it('names the event occurrence a drawn message starts or ends at after its lifeline, and reads it back so', () => {
    const drawn: Diagram = {
      level: 'context',
      elements: [
        { id: 'o', kind: 'box', name: 'Handshake', sysml: { metaclass: 'OccurrenceDefinition' } },
        { id: 'a', kind: 'box', name: 'a', inside: 'o', sysml: { metaclass: 'PartUsage', unmapped: ['event occurrence sent;'] } },
        { id: 'b', kind: 'box', name: 'b', inside: 'o', sysml: { metaclass: 'PartUsage', unmapped: ["event occurrence 'got it';"] } },
      ],
      relationships: [],
      referred: {
        i1: {
          name: 'Handshake',
          notation: 'sysmlSequence',
          boxes: [{ id: 'a', kind: 'box', name: 'a' }, { id: 'b', kind: 'box', name: 'b' }],
          interaction: { lifelines: [{ object: 'a' }, { object: 'b' }], fragments: [{ id: 'm1', kind: 'async', from: 'a', to: 'b', text: 'ping', sysml: { fromEvent: 'sent', toEvent: 'got it' } }] },
        },
      },
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text).toContain("    message ping from a.sent to b.'got it';\n")
    expect(interactionOf(sysmlFormat.parse(text)).fragments).toEqual([expect.objectContaining({ text: 'ping', sysml: { fromEvent: 'sent', toEvent: 'got it' } })])
  })
})

/** Cases and a sequence drawn in the app. */
const DRAWN: Diagram = {
  level: 'context',
  notation: 'sysmlGeneral',
  elements: [
    { id: 'e1', kind: 'box', name: 'Vehicle', sysml: { metaclass: 'PartDefinition' } },
    { id: 'e2', kind: 'box', name: 'Drive', sysml: { metaclass: 'UseCaseDefinition', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'Get there.' } },
    { id: 'e3', kind: 'box', name: 'driver', inside: 'e2', sysml: { metaclass: 'ActorUsage', type: 'Driver' } },
    { id: 'e4', kind: 'box', name: 'Start', sysml: { metaclass: 'UseCaseDefinition' } },
    { id: 'e5', kind: 'box', name: 'massLimit', sysml: { metaclass: 'RequirementUsage', shortName: 'R1' } },
    { id: 'e6', kind: 'box', name: 'MassTest', sysml: { metaclass: 'VerificationCaseDefinition', subject: { name: 'v', type: 'Vehicle' } } },
    { id: 'e7', kind: 'box', name: 'Economy', sysml: { metaclass: 'AnalysisCaseUsage', objective: 'Know.' } },
    { id: 'e8', kind: 'box', name: 'a', sysml: { metaclass: 'PartUsage' } },
    { id: 'e9', kind: 'box', name: 'b', sysml: { metaclass: 'PartUsage' } },
  ],
  relationships: [
    { from: 'e2', to: 'e4', sysml: { metaclass: 'Include' } },
    { from: 'e6', to: 'e5', sysml: { metaclass: 'Verify' } },
  ],
  referred: {
    i1: {
      name: 'Ping',
      notation: 'sysmlSequence',
      boxes: [
        { id: 'e8', kind: 'box', name: 'a' },
        { id: 'e9', kind: 'box', name: 'b' },
      ],
      interaction: {
        lifelines: [{ object: 'e8' }, { object: 'e9' }],
        fragments: [
          { id: 'm1', kind: 'async', from: 'e8', to: 'e9', text: 'ping of Ping' },
          { id: 'm2', kind: 'async', from: 'e9', to: 'e8', text: 'pong' },
        ],
      },
    },
  },
}

const DRAWN_TEXT = `part def Vehicle;

use case def Drive {
    subject vehicle : Vehicle;
    objective {
        doc /* Get there. */
    }
    actor driver : Driver;
    include use case : Start;
}

use case def Start;

requirement <R1> massLimit;

verification def MassTest {
    subject v : Vehicle;
    objective {
        verify massLimit;
    }
}

analysis Economy {
    objective {
        doc /* Know. */
    }
}

part a;

part b;

message ping of Ping from a to b;

message pong from b to a;
`

describe('cases drawn and written fresh', () => {
  it('writes cases, actors, includes, a verification case\'s objective and the messages in their order', () => {
    expect(sysmlFormat.serialize(structuredClone(DRAWN))).toBe(DRAWN_TEXT)
  })

  it('reads the text back to the same model', () => {
    const read = sysmlFormat.parse(DRAWN_TEXT)
    expect(read.sysmlSource).toBeUndefined()
    expect(read.elements.map((element) => element.sysml)).toEqual(DRAWN.elements.map((element) => element.sysml))
    expect(lines(read).sort()).toEqual(lines(DRAWN).sort())
    expect(sequences(read)).toEqual([{ name: 'Sequence', notation: 'sysmlSequence', owner: undefined, lifelines: ['a', 'b'], messages: ['a to b: ping of Ping', 'b to a: pong'] }])
  })

  it('reads back any case drawn with its parts, the same', () => {
    const sysml = fc
      .record({
        metaclass: fc.constantFrom('UseCaseDefinition' as const, 'UseCaseUsage' as const, 'AnalysisCaseDefinition' as const, 'AnalysisCaseUsage' as const, 'VerificationCaseDefinition' as const, 'VerificationCaseUsage' as const),
        shortName: fc.constantFrom('U1', 'U 2'),
        doc: fc.constantFrom('Light.', 'Two\nlines.'),
        subject: fc.record({ name: fc.constantFrom('v', 'car'), type: fc.constantFrom('Vehicle', 'Car') }, { requiredKeys: ['name'] }),
        objective: fc.constantFrom('Get there.', 'Two\nlines.'),
        type: fc.constantFrom('U', 'V'),
      }, { requiredKeys: ['metaclass'] })
      .map((parts) => tidySysmlElement(parts) as SysmlElement)
    fc.assert(fc.property(fc.array(sysml, { minLength: 1, maxLength: 3 }), (sysmls) => {
      const diagram: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: sysmls.map((one, at) => ({ id: `e${at + 1}`, kind: 'box', name: `c${at}`, sysml: one })), relationships: [] as Relationship[] }
      const read = sysmlFormat.parse(sysmlFormat.serialize(diagram))
      expect(read.elements.map((element) => element.sysml)).toEqual(sysmls)
    }))
  })
})
