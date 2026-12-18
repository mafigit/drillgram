import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import type { Diagram } from '../model'
import { MACHINE } from '../../uml/testing/xmiDiagrams'
import { boxesOf, linesOf, named } from './plantumlReadSummary'

// A PlantUML state diagram (plantuml.com/state-diagram) read for the import, true to its input:
// states with their descriptions, composite states with their regions, the pseudostates by their
// stereotypes, `[*]` and `[H]`, transitions with their trigger, guard and effect.

describe('a PlantUML state diagram read', () => {
  const { diagram, left } = readPlantUml(`@startuml
title Order lifecycle
hide empty description
[*] --> Draft
state Draft : edited by the customer
Draft --> Placed : submit [items > 0] / reserve()
state Placed #LightBlue {
  [*] --> Paying
  Paying --> Shipping : paid
  Shipping --> [*]
  --
  [*] --> Notifying
  Notifying : sends mails
}
state check <<choice>>
Placed --> check
check --> Done : [delivered]
check --> Placed[H] : [retry]
state Done
Done --> [*]
state "Cancelled by user" as Cancelled ##[dashed]red
Draft -[#red,dashed]-> Cancelled : cancel
note on link
  only managers
end note
state fork1 <<fork>>
state join1 <<join>>
note left of Draft : The first state
@enduml
`)

  it('reads states, a composite state with its regions, the pseudostates and the notes', () => {
    expect(diagram.notation).toBe('umlState')
    expect(diagram.title).toBe('Order lifecycle')
    expect(boxesOf(diagram)).toEqual([
      'Initial Pseudostate initial',
      'Draft State',
      'Placed State',
      'Initial Pseudostate initial in Placed',
      'Paying State in Placed',
      'Shipping State in Placed',
      'Final FinalState in Placed',
      'Initial Pseudostate initial in Placed',
      'Notifying State in Placed',
      'check Pseudostate choice',
      'Done State',
      'History Pseudostate shallowHistory in Placed',
      'Final FinalState',
      'Cancelled by user State',
      'only managers note',
      'fork1 Pseudostate fork',
      'join1 Pseudostate join',
      'The first state note on Draft',
    ])
    expect(diagram.elements.filter((element) => element.inside === 'Placed').map((element) => element.region)).toEqual(['Region 1', 'Region 1', 'Region 1', 'Region 1', 'Region 2', 'Region 2', 'Region 1'])
    expect(named(diagram, 'Draft').description).toBe('edited by the customer')
    expect(named(diagram, 'Notifying').description).toBe('sends mails')
    expect(named(diagram, 'Placed').fill).toBe('blue')
    expect(named(diagram, 'check').shape).toBe('diamond')
  })

  it('reads each transition with its trigger, guard and effect, its colour and dashes', () => {
    expect(linesOf(diagram)).toEqual([
      'Initial -> Draft Transition',
      'Draft -> Placed Transition : submit [items > 0] / reserve()',
      'Initial -> Paying Transition',
      'Paying -> Shipping Transition : paid',
      'Shipping -> Final Transition',
      'Initial -> Notifying Transition',
      'Placed -> check Transition',
      'check -> Done Transition : [delivered]',
      'check -> History Transition : [retry]',
      'Done -> Final Transition',
      'Draft -> Cancelled by user Transition : cancel',
    ])
    expect(diagram.relationships[1]!.uml).toEqual({ metaclass: 'Transition', trigger: 'submit', guard: 'items > 0', effect: 'reserve()' })
    expect(diagram.relationships[10]).toMatchObject({ colour: 'red', line: 'dashed' })
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual(['1 hide or show command', '1 box outline or text style'])
  })

  it('reads the other pseudostates by their stereotypes, and concurrent regions split by ||', () => {
    const { diagram } = readPlantUml(`@startuml
state Busy {
  state in1 <<entryPoint>>
  state out1 <<exitPoint>>
  state H1 <<history*>>
  state stop1 <<end>>
  state start1 <<start>>
  A -> B
  ||
  C -> D
}
Busy[H*] --> Busy
@enduml
`)
    expect(boxesOf(diagram)).toEqual([
      'Busy State',
      'in1 Pseudostate entryPoint in Busy',
      'out1 Pseudostate exitPoint in Busy',
      'H1 Pseudostate deepHistory in Busy',
      'stop1 FinalState in Busy',
      'start1 Pseudostate initial in Busy',
      'A State in Busy',
      'B State in Busy',
      'C State in Busy',
      'D State in Busy',
      'Deep history Pseudostate deepHistory in Busy',
    ])
  })
})

/** The state machine of J105 as the Mermaid tests have it (uml/__tests__/mermaidState.spec.ts). */
const J105: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'umlState',
  elements: [
    { id: 'Start', kind: 'box', name: 'Start', shape: 'filledCircle', uml: { metaclass: 'Pseudostate', kind: 'initial' } },
    { id: 'Idle', kind: 'box', name: 'Idle', description: 'Waits for work', uml: { metaclass: 'State' } },
    { id: 'Running', kind: 'box', name: 'Running', uml: { metaclass: 'State' } },
    { id: 'Done', kind: 'box', name: 'Done', shape: 'finalState', uml: { metaclass: 'FinalState' } },
    { id: 'Check', kind: 'box', name: 'Check', shape: 'diamond', uml: { metaclass: 'Pseudostate', kind: 'choice' } },
    { id: 'Fetching', kind: 'box', name: 'Fetching data', inside: 'Running', region: 'Network', uml: { metaclass: 'State' } },
    { id: 'Playing', kind: 'box', name: 'Playing', inside: 'Running', region: 'Sound', uml: { metaclass: 'State' } },
  ],
  relationships: [
    { from: 'Start', to: 'Idle', uml: { metaclass: 'Transition' } },
    { from: 'Idle', to: 'Idle', label: 'tick [ready]', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } },
    { from: 'Idle', to: 'Check', label: 'start', uml: { metaclass: 'Transition', trigger: 'start' } },
    { from: 'Check', to: 'Running', label: '[ok]', uml: { metaclass: 'Transition', guard: 'ok' } },
    { from: 'Check', to: 'Done', label: '[failed]', uml: { metaclass: 'Transition', guard: 'failed' } },
    { from: 'Running', to: 'Done', label: 'stop / save()', uml: { metaclass: 'Transition', trigger: 'stop', effect: 'save()' } },
  ],
}

describe('a state machine the PlantUML export wrote, read back', () => {
  it('gives back the states, the composite state with its regions, the choice and the transitions', () => {
    const { diagram, left } = readPlantUml(plantumlFormat.serialize(J105))
    expect(boxesOf(diagram)).toEqual([
      'Idle State',
      'Running State',
      'Fetching data State in Running',
      'Playing State in Running',
      'Check Pseudostate choice',
      'Initial Pseudostate initial',
      'Final FinalState',
    ])
    expect(named(diagram, 'Idle').description).toBe('Waits for work')
    expect(diagram.elements.filter((element) => element.inside === 'Running').map((element) => element.region)).toEqual(['Region 1', 'Region 2'])
    expect(diagram.relationships.map(({ label, uml }) => ({ label, uml }))).toEqual(J105.relationships.map(({ label, uml }) => ({ label, uml })))
    expect(left).toEqual([])
  })

  it('gives back the machine of the XMI tests: a composite state with one region', () => {
    const { diagram } = readPlantUml(plantumlFormat.serialize(MACHINE))
    expect(boxesOf(diagram)).toEqual(['Idle State', 'Busy State', 'Working State in Busy', 'Initial Pseudostate initial', 'Final FinalState'])
    expect(named(diagram, 'Working').region).toBeUndefined()
    expect(linesOf(diagram)).toEqual(['Initial -> Idle Transition', 'Idle -> Busy Transition : tick [ready] / count()', 'Busy -> Final Transition : stop'])
  })
})

/** Each transition as `From -> To`, an end inside a composite as `Name in Composite`. */
function transitionsOf(diagram: Diagram): string[] {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const end = (id: string) => {
    const element = byId.get(id)!
    return element.inside !== undefined ? `${element.name} in ${byId.get(element.inside)!.name}` : element.name
  }
  return diagram.relationships.map((r) => `${end(r.from)} -> ${end(r.to)}`)
}

describe('states of one name in two composite states', () => {
  it('reads a state named by its composite as a state of that composite, and a bare name first in the composite it is written in', () => {
    const { diagram, left } = readPlantUml(`@startuml
state Kettle {
  state Kettle.Cold
  Cold --> Warm
}
state Oven {
  state Oven.Cold
  Cold --> Warm
}
Kettle.Cold --> Oven.Cold
@enduml
`)
    expect(boxesOf(diagram)).toEqual(['Kettle State', 'Cold State in Kettle', 'Warm State in Kettle', 'Oven State', 'Cold State in Oven'])
    expect(transitionsOf(diagram)).toEqual(['Cold in Kettle -> Warm in Kettle', 'Cold in Oven -> Warm in Kettle', 'Cold in Kettle -> Cold in Oven'])
    expect(left).toEqual([])
  })

  it('reads a bare name in a composite as the state of that composite before one outside it', () => {
    const { diagram } = readPlantUml('@startuml\nstate Cold\nstate Oven {\n  state Oven.Cold\n  Cold --> Hot\n}\nCold --> Oven\n@enduml\n')
    expect(transitionsOf(diagram)).toEqual(['Cold in Oven -> Hot in Oven', 'Cold -> Oven'])
  })

  it('reads a bare name declared again in another composite as the state already made, as PlantUML does', () => {
    const { diagram } = readPlantUml('@startuml\nstate Kettle {\n  state Cold\n}\nstate Oven {\n  state Cold\n}\nCold --> Cold\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Kettle State', 'Cold State in Kettle', 'Oven State'])
    expect(transitionsOf(diagram)).toEqual(['Cold in Kettle -> Cold in Kettle'])
  })

  it('gives each composite a state of its own for the one name, and its initial state the way to it', () => {
    const word = fc.stringMatching(/^[A-Z][a-z]{1,6}$/)
    fc.assert(
      fc.property(fc.uniqueArray(word, { minLength: 1, maxLength: 5 }), word, (composites, name) => {
        fc.pre(!composites.includes(name))
        const text = composites.map((composite) => `state ${composite} {\n  state ${composite}.${name}\n  [*] --> ${name}\n}`).join('\n')
        const { diagram } = readPlantUml(`@startuml\n${text}\n@enduml\n`)
        expect(transitionsOf(diagram)).toEqual(composites.map((composite) => `Initial in ${composite} -> ${name} in ${composite}`))
        expect(diagram.elements.filter((element) => element.name === name)).toHaveLength(composites.length)
      }),
    )
  })
})
