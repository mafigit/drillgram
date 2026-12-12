import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { parseSysml, readSysmlDiagram } from '../index'
import { sysmlFormat } from '../../format'
import { validateDiagram } from '../../../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../../../diagram/model'
import type { SysmlElement } from '../../model'

// SysML 6/10 (#98): behaviour read into boxes and lines, and written back. An action's members, its
// control nodes and successions; a state's states, its entry, do and exit, and its transitions.

/** J145's file: an action that forks into two and joins again, and a vehicle's states. */
const VEHICLE = `package Vehicle {
    item def Fuel;
    item def Torque;
    action def ProvidePower {
        in item fuel : Fuel;
        out item torque : Torque;
        first start;
        then fork splitPower;
            then generateTorque;
            then cool;
        action generateTorque;
        action cool;
        first generateTorque then joinPower;
        first cool then joinPower;
        join joinPower;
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
        state On parallel;
            accept OffSignal then Off;
        transition first Off accept StartSignal then Starting;
        transition toOn first Starting if fuelOk do action report then On;
    }
}
`

const named = (diagram: Diagram, name: string): DiagramElement => {
  const found = diagram.elements.find((element) => element.name === name)
  if (found === undefined) throw new Error(`no ${name}`)
  return found
}
const nameOf = (diagram: Diagram) => (id: string) => diagram.elements.find((element) => element.id === id)?.name
/** The lines as `from -> to metaclass parts`. */
const lines = (diagram: Diagram, metaclass?: string): string[] =>
  diagram.relationships
    .filter((line) => metaclass === undefined || line.sysml?.metaclass === metaclass)
    .map((line) => {
      const { metaclass: kind, ...parts } = (line.sysml ?? {}) as { metaclass: string }
      return `${nameOf(diagram)(line.from)} -> ${nameOf(diagram)(line.to)} ${kind}${Object.keys(parts).length > 0 ? ` ${JSON.stringify(parts)}` : ''}${line.label === undefined ? '' : ` "${line.label}"`}`
    })
/** The lines of a text that differ from another's, as `-old` and `+new`, in order. */
function changed(before: string, after: string): string[] {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let end = 0
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++
  return [...a.slice(start, a.length - end).map((line) => `-${line}`), ...b.slice(start, b.length - end).map((line) => `+${line}`)]
}

describe('behaviour imported', () => {
  it('makes an action def a box with its parameters as pins, its actions and control nodes boxes inside it', () => {
    const { diagram } = readSysmlDiagram(VEHICLE)
    expect(() => validateDiagram(diagram)).not.toThrow()
    const power = named(diagram, 'ProvidePower')
    // Its parameters are pins, boxes on its border, as a port is (#98's gaps); before, rows of a compartment.
    expect(power.sysml?.parameters).toBeUndefined()
    expect([named(diagram, 'fuel').sysml, named(diagram, 'torque').sysml]).toMatchObject([
      { metaclass: 'ItemUsage', type: 'Fuel', direction: 'in', isParameter: true },
      { metaclass: 'ItemUsage', type: 'Torque', direction: 'out', isParameter: true },
    ])
    expect(power.sysml?.unmapped).toBeUndefined()
    const inside = diagram.elements.filter((element) => element.inside === power.id).map((element) => `${element.sysml?.metaclass} ${element.name}`)
    expect(inside).toEqual(['ItemUsage fuel', 'ItemUsage torque', 'StartNode start', 'ForkNode splitPower', 'ActionUsage generateTorque', 'ActionUsage cool', 'JoinNode joinPower', 'DoneNode done'])
    // The start is the element `first start;`; the done is no element of the text.
    expect(named(diagram, 'start').sysml?.origin?.path).toEqual([0, 2, 2])
    expect(named(diagram, 'done').sysml).toEqual({ metaclass: 'DoneNode' })
  })

  it('draws each succession as a line: `first … then …`, `then …` from the member before, the `then` of a node', () => {
    const { diagram } = readSysmlDiagram(VEHICLE)
    expect(lines(diagram, 'Succession').slice(0, 6)).toEqual([
      'start -> splitPower Succession',
      'splitPower -> generateTorque Succession',
      'splitPower -> cool Succession',
      'generateTorque -> joinPower Succession',
      'cool -> joinPower Succession',
      'joinPower -> done Succession',
    ])
  })

  it('makes a state def a box with its states, their entry, do and exit, the start of its entry and its transitions', () => {
    const { diagram } = readSysmlDiagram(VEHICLE)
    const states = named(diagram, 'VehicleStates')
    expect(states.sysml).toMatchObject({ metaclass: 'StateDefinition' })
    expect(states.sysml?.unmapped).toBeUndefined()
    expect(named(diagram, 'Starting').sysml).toMatchObject({ metaclass: 'StateUsage', entry: 'action ignite', do: 'action crank', exit: 'action stop' })
    expect(named(diagram, 'On').sysml).toMatchObject({ metaclass: 'StateUsage', isParallel: true })
    const inside = diagram.elements.filter((element) => element.inside === states.id).map((element) => `${element.sysml?.metaclass} ${element.name}`)
    expect(inside).toEqual(['StartNode start', 'StateUsage Off', 'StateUsage Starting', 'StateUsage On'])
    expect([...lines(diagram, 'Succession').slice(6), ...lines(diagram, 'Transition')]).toEqual([
      'start -> Off Succession',
      'On -> Off Transition {"trigger":"OffSignal"} "OffSignal"',
      'Off -> Starting Transition {"trigger":"StartSignal"} "StartSignal"',
      'Starting -> On Transition {"guard":"fuelOk","effect":"action report"} "[fuelOk] / action report"',
    ])
  })

  it('reads send, accept, perform, decisions with guarded successions and merges', () => {
    const { diagram } = readSysmlDiagram(`action def Drive {
    first start;
    then accept go : Go via p;
    then decide check;
        if fast then sprint;
        if slow then crawl;
    action sprint;
    action crawl;
    first sprint then together;
    first crawl then together;
    merge together;
    then send Stop() to driver;
    then perform action park : Park;
}
`)
    expect(named(diagram, 'accept').sysml).toMatchObject({ metaclass: 'AcceptActionUsage', payload: 'go : Go', via: 'p' })
    expect(named(diagram, 'send').sysml).toMatchObject({ metaclass: 'SendActionUsage', payload: 'Stop()', receiver: 'driver' })
    expect(named(diagram, 'park').sysml).toMatchObject({ metaclass: 'PerformActionUsage', type: 'Park' })
    expect(named(diagram, 'check').sysml?.metaclass).toBe('DecisionNode')
    expect(named(diagram, 'together').sysml?.metaclass).toBe('MergeNode')
    expect(lines(diagram)).toEqual([
      'start -> accept Succession',
      'accept -> check Succession',
      'check -> sprint Succession {"guard":"fast"} "[fast]"',
      'check -> crawl Succession {"guard":"slow"} "[slow]"',
      'sprint -> together Succession',
      'crawl -> together Succession',
      'together -> send Succession',
      'send -> park Succession',
    ])
  })

  it('keeps as text a succession or a transition with an end that is no box, and an entry action of several lines', () => {
    const { diagram } = readSysmlDiagram(`state def S {
    state A {
        entry action lamp {
            doc /* On. */
        }
    }
    transition first A then elsewhere.inner;
}
`)
    expect(named(diagram, 'A').sysml).toMatchObject({ unmapped: ['entry action lamp {\n            doc /* On. */\n        }'] })
    expect(named(diagram, 'S').sysml?.unmapped).toEqual(['transition first A then elsewhere.inner;'])
    expect(diagram.relationships).toEqual([])
  })
})

describe('behaviour exported', () => {
  it('writes an imported text back byte for byte, unedited', () => {
    expect(sysmlFormat.serialize(sysmlFormat.parse(VEHICLE))).toBe(VEHICLE)
  })

  it('writes a transition drawn as the last member of its states’ owner', () => {
    const diagram = sysmlFormat.parse(VEHICLE)
    const [from, to] = [named(diagram, 'Starting').id, named(diagram, 'Off').id]
    diagram.relationships.push({ from, to, label: 'Abort [cold] / action halt', sysml: { metaclass: 'Transition', trigger: 'Abort', guard: 'cold', effect: 'action halt' } } as Relationship)
    expect(changed(VEHICLE, sysmlFormat.serialize(diagram))).toEqual(['+        transition first Starting accept Abort if cold do action halt then Off;'])
  })

  it('writes a succession drawn, and one to the done; takes one out; edits a guard in place', () => {
    const diagram = sysmlFormat.parse(VEHICLE)
    const [cool, done, start, split] = ['cool', 'done', 'start', 'splitPower'].map((name) => named(diagram, name).id)
    diagram.relationships.push({ from: cool!, to: done!, sysml: { metaclass: 'Succession' } })
    expect(changed(VEHICLE, sysmlFormat.serialize(diagram))).toEqual(['+        first cool then done;'])

    const fewer = sysmlFormat.parse(VEHICLE)
    fewer.relationships = fewer.relationships.filter((line) => !(line.from === named(fewer, 'splitPower').id && line.to === named(fewer, 'cool').id))
    expect(changed(VEHICLE, sysmlFormat.serialize(fewer))).toEqual(['-            then cool;'])
    expect(start && split).toBeTruthy()

    const guarded = sysmlFormat.parse(VEHICLE)
    const toOn = guarded.relationships.find((line) => line.sysml?.metaclass === 'Transition' && line.to === named(guarded, 'On').id)!
    toOn.sysml = { metaclass: 'Transition', guard: 'fuelOk and warm', effect: 'action report' }
    expect(changed(VEHICLE, sysmlFormat.serialize(guarded))).toEqual([
      '-        transition toOn first Starting if fuelOk do action report then On;',
      '+        transition toOn first Starting if fuelOk and warm do action report then On;',
    ])
  })

  it('writes a state drawn with its entry, and renamed states in every transition', () => {
    const diagram = sysmlFormat.parse(VEHICLE)
    const states = named(diagram, 'VehicleStates').id
    diagram.elements.push({ id: 'n', kind: 'box', name: 'Stalled', inside: states, sysml: { metaclass: 'StateUsage', entry: 'action warn' } })
    named(diagram, 'Off').name = 'Parked'
    const text = sysmlFormat.serialize(diagram)
    expect(text).toContain('        entry; then Parked;\n        state Parked;')
    expect(text).toContain('            accept OffSignal then Parked;\n')
    expect(text).toContain('do action report then On;\n        state Stalled {\n            entry action warn;\n        }\n    }')
    expect(() => parseSysml(text)).not.toThrow()
  })

  it('writes the parameters of an action edited in place', () => {
    // Pins since #98's gaps: one renamed where it is, a new one after the last.
    const diagram = sysmlFormat.parse(VEHICLE)
    const power = named(diagram, 'ProvidePower')
    named(diagram, 'torque').name = 'power'
    diagram.elements.push({ id: 'heat', kind: 'box', name: 'heat', inside: power.id, sysml: { metaclass: 'ItemUsage', type: 'Heat', direction: 'out', isParameter: true } })
    expect(changed(VEHICLE, sysmlFormat.serialize(diagram))).toEqual(['-        out item torque : Torque;', '+        out item power : Torque;', '+        out item heat : Heat;'])
  })

  it('writes a drawn action flow and state machine fresh, which reads back the same', () => {
    const drawn: Diagram = {
      level: 'context',
      notation: 'sysmlActionFlow',
      elements: [
        { id: 'a', kind: 'box', name: 'ProvidePower', sysml: { metaclass: 'ActionDefinition', parameters: [{ name: 'fuel', type: 'Fuel', direction: 'in' }] } },
        { id: 's', kind: 'box', name: 'start', inside: 'a', sysml: { metaclass: 'StartNode' } },
        { id: 'f', kind: 'box', name: 'split', inside: 'a', sysml: { metaclass: 'ForkNode' } },
        { id: 'g', kind: 'box', name: 'generate', inside: 'a', sysml: { metaclass: 'ActionUsage' } },
        { id: 'd', kind: 'box', name: 'done', inside: 'a', sysml: { metaclass: 'DoneNode' } },
        { id: 'm', kind: 'box', name: 'VehicleStates', sysml: { metaclass: 'StateDefinition' } },
        { id: 'i', kind: 'box', name: 'start', inside: 'm', sysml: { metaclass: 'StartNode' } },
        { id: 'o', kind: 'box', name: 'Off', inside: 'm', sysml: { metaclass: 'StateUsage', do: 'action idle' } },
        { id: 'n', kind: 'box', name: 'On', inside: 'm', sysml: { metaclass: 'StateUsage', isParallel: true } },
      ],
      relationships: [
        { from: 's', to: 'f', sysml: { metaclass: 'Succession' } },
        { from: 'f', to: 'g', sysml: { metaclass: 'Succession', guard: 'ready' }, label: '[ready]' },
        { from: 'g', to: 'd', sysml: { metaclass: 'Succession' } },
        { from: 'i', to: 'o', sysml: { metaclass: 'Succession' } },
        { from: 'o', to: 'n', label: 'Go', sysml: { metaclass: 'Transition', trigger: 'Go' } },
      ],
    }
    const text = sysmlFormat.serialize(drawn)
    expect(text.slice(0, text.indexOf('package DiagramLayouts'))).toBe(`action def ProvidePower {
    in item fuel : Fuel;
    first start;
    fork split;
    action generate;
    first start then split;
    first split if ready then generate;
    first generate then done;
}

state def VehicleStates {
    entry;
    then Off;
    state Off {
        do action idle;
    }
    state On parallel { }
    transition first Off accept Go then On;
}

`)
    const back = sysmlFormat.parse(text)
    expect(lines(back)).toEqual(lines(drawn))
    expect(back.elements.map((element) => [element.name, element.sysml?.metaclass, element.inside === undefined ? undefined : nameOf(back)(element.inside)])).toEqual(
      drawn.elements.map((element) => [element.name, element.sysml?.metaclass, element.inside === undefined ? undefined : nameOf(drawn)(element.inside)]),
    )
  })
})

// --- properties: generated behaviour, drawn, written and read again

const ACTIONS = ['fill', 'heat', 'pour', 'serve']
const STATES = ['Idle', 'Busy', 'Done', 'Broken']
const drawnBehaviour: fc.Arbitrary<Diagram> = fc
  .record({
    actions: fc.subarray(ACTIONS, { minLength: 1 }),
    kinds: fc.array(
      fc.constantFrom<SysmlElement>(
        { metaclass: 'ActionUsage' },
        { metaclass: 'PerformActionUsage', type: 'Brewing' },
        { metaclass: 'PerformActionUsage', performs: 'brewing' },
        { metaclass: 'SendActionUsage', payload: 'Ready()', receiver: 'barista' },
        { metaclass: 'AcceptActionUsage', payload: 'order : Order', via: 'counter' },
      ),
      { minLength: 4, maxLength: 4 },
    ),
    parameters: fc.uniqueArray(fc.record({ name: fc.constantFrom('beans', 'water', 'cup'), type: fc.constantFrom('Beans', 'Cup'), direction: fc.constantFrom('in' as const, 'out' as const) }), { selector: (row) => row.name, maxLength: 3 }),
    nodes: fc.subarray(['ForkNode', 'JoinNode', 'DecisionNode', 'MergeNode'] as const),
    start: fc.boolean(),
    done: fc.boolean(),
    states: fc.subarray(STATES, { minLength: 1 }),
    entries: fc.array(fc.constantFrom('action warn', 'lamp'), { maxLength: 4 }),
    flows: fc.array(fc.tuple(fc.nat(9), fc.nat(9), fc.option(fc.constantFrom('ready', 'x > 1', 'else'))), { maxLength: 6 }),
    transitions: fc.array(fc.tuple(fc.nat(9), fc.nat(9), fc.option(fc.constantFrom('Go', 'after 5 [s]')), fc.option(fc.constantFrom('ok')), fc.option(fc.constantFrom('action log'))), { maxLength: 5 }),
  })
  .map(({ actions, kinds, parameters, nodes, start, done, states, entries, flows, transitions }) => {
    const elements: DiagramElement[] = [{ id: 'a', kind: 'box', name: 'Brew', sysml: { metaclass: 'ActionDefinition', ...(parameters.length > 0 && { parameters }) } }]
    if (start) elements.push({ id: 'a0', kind: 'box', name: 'start', inside: 'a', sysml: { metaclass: 'StartNode' } })
    actions.forEach((name, at) => elements.push({ id: `a${at + 1}`, kind: 'box', name, inside: 'a', sysml: kinds[at]! }))
    nodes.forEach((metaclass, at) => elements.push({ id: `n${at}`, kind: 'box', name: metaclass.replace('Node', '').toLowerCase() + at, inside: 'a', sysml: { metaclass } }))
    elements.push({ id: 'm', kind: 'box', name: 'Machine', sysml: { metaclass: 'StateDefinition' } })
    states.forEach((name, at) => elements.push({ id: `s${at}`, kind: 'box', name, inside: 'm', sysml: { metaclass: 'StateUsage', ...(entries[at] !== undefined && { entry: entries[at] }) } }))
    const flowing = elements.filter((element) => element.inside === 'a')
    const relationships: Relationship[] = []
    const seen = new Set<string>()
    for (const [f, t, guard] of flows) {
      const [from, to] = [flowing[f % flowing.length]!, flowing[t % flowing.length]!]
      if (from === to || to.sysml?.metaclass === 'StartNode' || seen.has(`${from.id} ${to.id}`)) continue
      seen.add(`${from.id} ${to.id}`)
      relationships.push({ from: from.id, to: to.id, ...(guard !== null && { label: `[${guard}]` }), sysml: { metaclass: 'Succession', ...(guard !== null && { guard }) } })
    }
    if (done) {
      elements.push({ id: 'z', kind: 'box', name: 'done', inside: 'a', sysml: { metaclass: 'DoneNode' } })
      relationships.push({ from: flowing.at(-1)!.id, to: 'z', sysml: { metaclass: 'Succession' } })
    }
    const stateBoxes = elements.filter((element) => element.inside === 'm')
    for (const [f, t, trigger, guard, effect] of transitions) {
      const [from, to] = [stateBoxes[f % stateBoxes.length]!, stateBoxes[t % stateBoxes.length]!]
      if (seen.has(`${from.id} ${to.id}`)) continue
      seen.add(`${from.id} ${to.id}`)
      const parts = { ...(trigger !== null && { trigger }), ...(guard !== null && { guard }), ...(effect !== null && { effect }) }
      const label = [trigger, guard !== null ? `[${guard}]` : null, effect !== null ? `/ ${effect}` : null].filter((part) => part !== null).join(' ')
      relationships.push({ from: from.id, to: to.id, ...(label !== '' && { label }), sysml: { metaclass: 'Transition', ...parts } })
    }
    return { level: 'context' as const, notation: 'sysmlActionFlow' as const, elements, relationships }
  })

describe('behaviour drawn, written and read again', () => {
  it('is the same model: the same boxes, nesting and lines', () => {
    fc.assert(
      fc.property(drawnBehaviour, (drawn) => {
        const text = sysmlFormat.serialize(drawn)
        const back = sysmlFormat.parse(text)
        const shape = (diagram: Diagram) => ({
          boxes: diagram.elements.map((element) => [element.name, element.sysml, element.inside === undefined ? undefined : nameOf(diagram)(element.inside)]).sort(),
          lines: lines(diagram).sort(),
        })
        const strip = (diagram: Diagram) => ({ ...diagram, elements: diagram.elements.map((element) => ({ ...element, sysml: element.sysml && Object.fromEntries(Object.entries(element.sysml).filter(([key]) => key !== 'origin')) })) }) as Diagram
        expect(shape(strip(back))).toEqual(shape(drawn))
        // And written again from its own text, unedited, it is that text.
        expect(sysmlFormat.serialize(sysmlFormat.parse(text))).toBe(text)
      }),
      { numRuns: 60 },
    )
  })
})

describe('behaviour of a text edited, written and read again', () => {
  it('has the lines the diagram has: one taken out, one drawn, the rest as they were', () => {
    fc.assert(
      fc.property(drawnBehaviour, fc.nat(20), fc.nat(20), fc.nat(20), fc.boolean(), (drawn, gone, from, to, isTransition) => {
        // A text of somebody's own: the drawn model written once, then imported.
        const text = sysmlFormat.serialize(drawn)
        const diagram = sysmlFormat.parse(text)
        const behaviour = diagram.relationships.filter((line) => line.sysml?.metaclass === 'Succession' || line.sysml?.metaclass === 'Transition')
        // A line written in its box's own header (`then fork f;`) goes with its box only; the writer writes none.
        if (behaviour.length > 0) diagram.relationships.splice(diagram.relationships.indexOf(behaviour[gone % behaviour.length]!), 1)
        const owner = isTransition ? 'Machine' : 'Brew'
        const boxes = diagram.elements.filter((element) => element.inside === named(diagram, owner).id && element.sysml?.metaclass !== 'DoneNode' && element.sysml?.metaclass !== 'StartNode')
        const [a, b] = [boxes[from % boxes.length], boxes[to % boxes.length]]
        if (a !== undefined && b !== undefined && a !== b) {
          diagram.relationships.push(isTransition ? { from: a.id, to: b.id, label: 'Go', sysml: { metaclass: 'Transition', trigger: 'Go' } } : { from: a.id, to: b.id, sysml: { metaclass: 'Succession' } })
        }
        const back = sysmlFormat.parse(sysmlFormat.serialize(diagram))
        expect(lines(back).sort()).toEqual(lines(diagram).sort())
      }),
      { numRuns: 60 },
    )
  })
})
