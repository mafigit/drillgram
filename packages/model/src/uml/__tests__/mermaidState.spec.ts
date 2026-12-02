import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError, isStateDiagram, mermaidStateFormat, plantumlFormat } from '../../index'
import type { Diagram, DiagramElement, Relationship } from '../../index'

// UML 4/15 (J105): a state machine as Mermaid's stateDiagram-v2, both ways, and as PlantUML's
// state diagram, written only.

/** The state machine of J105, with a choice and a description. */
export const MACHINE: Diagram = {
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

const MACHINE_TEXT = `---
title: Overview
---
stateDiagram-v2
  Idle : Waits for work
  state Running {
    state "Fetching data" as Fetching
    --
    Playing
  }
  state Check <<choice>>
  [*] --> Idle
  Idle --> Idle : tick [ready]
  Idle --> Check : start
  Check --> Running : [ok]
  Check --> [*] : [failed]
  Running --> [*] : stop / save()
`

const PLANTUML_TEXT = `@startuml
title Overview
state Idle : Waits for work
state Running {
  state "Fetching data" as Fetching
  --
  state Playing
}
state Check <<choice>>
[*] --> Idle
Idle --> Idle : tick [ready]
Idle --> Check : start
Check --> Running : [ok]
Check --> [*] : [failed]
Running --> [*] : stop / save()
@enduml
`

describe('a state machine in Mermaid', () => {
  it('is known by its first line', () => {
    expect(isStateDiagram('stateDiagram-v2\n  [*] --> A')).toBe(true)
    expect(isStateDiagram('%% a comment\nstateDiagram\n  [*] --> A')).toBe(true)
    expect(isStateDiagram('```mermaid\n---\ntitle: X\n---\nstateDiagram-v2\n```')).toBe(true)
    expect(isStateDiagram('classDiagram\n  A <|-- B')).toBe(false)
  })

  it('is written as a stateDiagram-v2: the initial and final states as [*], a composite state around its regions', () => {
    expect(mermaidStateFormat.serialize(MACHINE)).toBe(MACHINE_TEXT)
  })

  it('is read back: [*] an initial or a final state in its region, the regions split by --', () => {
    const read = mermaidStateFormat.parse(MACHINE_TEXT)
    expect(read).toMatchObject({ title: 'Overview', notation: 'umlState', level: 'context' })
    const by = (id: string) => read.elements.find((e) => e.id === id)
    expect(by('Idle')).toEqual({ id: 'Idle', kind: 'box', name: 'Idle', description: 'Waits for work', uml: { metaclass: 'State' } })
    expect(by('Check')).toMatchObject({ shape: 'diamond', uml: { metaclass: 'Pseudostate', kind: 'choice' } })
    expect(by('Fetching')).toMatchObject({ name: 'Fetching data', inside: 'Running', region: 'Region 1' })
    expect(by('Playing')).toMatchObject({ inside: 'Running', region: 'Region 2' })
    const initial = read.elements.find((e) => e.uml?.kind === 'initial')!
    const final = read.elements.find((e) => e.uml?.metaclass === 'FinalState')!
    expect(initial).toMatchObject({ name: 'Initial', shape: 'filledCircle' })
    expect(final).toMatchObject({ name: 'Final', shape: 'finalState' })
    expect(read.relationships).toEqual([
      { from: initial.id, to: 'Idle', uml: { metaclass: 'Transition' } },
      { from: 'Idle', to: 'Idle', label: 'tick [ready]', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } },
      { from: 'Idle', to: 'Check', label: 'start', uml: { metaclass: 'Transition', trigger: 'start' } },
      { from: 'Check', to: 'Running', label: '[ok]', uml: { metaclass: 'Transition', guard: 'ok' } },
      { from: 'Check', to: final.id, label: '[failed]', uml: { metaclass: 'Transition', guard: 'failed' } },
      { from: 'Running', to: final.id, label: 'stop / save()', uml: { metaclass: 'Transition', trigger: 'stop', effect: 'save()' } },
    ])
  })

  it('gives each region of a composite state its own initial state, and reads what Mermaid writes besides', () => {
    const read = mermaidStateFormat.parse(`stateDiagram
      direction LR
      state "Order placed" as Placed
      state Split <<fork>>
      state Merge <<join>>
      Placed --> Split
      Split --> Paying
      Split --> Packing
      state Working {
        [*] --> Paying
        Paying --> [*]
        --
        [*] --> Packing
      }
      note right of Placed : a note is left out
      note left of Working
        so is this one
      end note
      classDef late fill:#f00
      Packing:::late --> Merge
      Paying-->Merge
      Merge --> [*]
    `)
    expect(read.elements.find((e) => e.id === 'Placed')).toMatchObject({ name: 'Order placed', uml: { metaclass: 'State' } })
    expect(read.elements.find((e) => e.id === 'Split')).toMatchObject({ shape: 'bar', uml: { metaclass: 'Pseudostate', kind: 'fork' } })
    expect(read.elements.find((e) => e.id === 'Merge')).toMatchObject({ shape: 'bar', uml: { metaclass: 'Pseudostate', kind: 'join' } })
    const initials = read.elements.filter((e) => e.uml?.kind === 'initial')
    expect(initials.map((e) => [e.inside, e.region])).toEqual([['Working', 'Region 1'], ['Working', 'Region 2']])
    expect(read.elements.filter((e) => e.uml?.metaclass === 'FinalState').map((e) => e.inside)).toEqual(['Working', undefined])
    expect(read.relationships.map((r) => `${r.from} ${r.to}`)).toContain('Packing Merge')
    expect(read.relationships.map((r) => `${r.from} ${r.to}`)).toContain('Paying Merge')
  })

  it('says which line it cannot read', () => {
    expect(() => mermaidStateFormat.parse('flowchart LR\n  a --> b')).toThrow(DiagramFormatError)
    expect(() => mermaidStateFormat.parse('stateDiagram-v2\n  A --> B\n  }')).toThrow(expect.objectContaining({ line: 3 }))
    expect(() => mermaidStateFormat.parse('stateDiagram-v2\n  state A {\n  A --> B')).toThrow(DiagramFormatError)
  })

  it('reads back what it writes, for any state machine of states and transitions', () => {
    const id = fc.constantFrom('A', 'B', 'C', 'D', 'E')
    const words = fc.option(fc.constantFrom('go', 'stop', 'tick'), { nil: undefined })
    fc.assert(
      fc.property(fc.uniqueArray(id, { minLength: 1 }), fc.array(fc.tuple(fc.nat(), fc.nat(), words, words)), (ids, lines) => {
        const elements: DiagramElement[] = ids.map((each) => ({ id: each, kind: 'box', name: each, uml: { metaclass: 'State' } }))
        const relationships: Relationship[] = lines.map(([from, to, trigger, guard]) => {
          const parts = { ...(trigger && { trigger }), ...(guard && { guard }) }
          const label = [trigger, guard && `[${guard}]`].filter(Boolean).join(' ')
          return { from: ids[from % ids.length]!, to: ids[to % ids.length]!, ...(label && { label }), uml: { metaclass: 'Transition', ...parts } }
        })
        const diagram: Diagram = { level: 'context', notation: 'umlState', elements, relationships }
        expect(mermaidStateFormat.parse(mermaidStateFormat.serialize(diagram))).toEqual(diagram)
      }),
    )
  })
})

describe('a state machine in PlantUML', () => {
  it('is written as a state diagram, its composite state around its regions', () => {
    expect(plantumlFormat.serialize(MACHINE)).toBe(PLANTUML_TEXT)
  })

  it('writes the pseudostates Mermaid has no words for as PlantUML has them', () => {
    const kinds = ['shallowHistory', 'deepHistory', 'entryPoint', 'exitPoint', 'terminate', 'fork', 'join'] as const
    const text = plantumlFormat.serialize({
      level: 'context',
      notation: 'umlState',
      elements: kinds.map((kind) => ({ id: kind, kind: 'box', name: kind, uml: { metaclass: 'Pseudostate', kind } })),
      relationships: [],
    })
    expect(text).toBe(`@startuml
state shallowHistory <<history>>
state deepHistory <<history*>>
state entryPoint <<entryPoint>>
state exitPoint <<exitPoint>>
state terminate <<terminate>>
state fork <<fork>>
state join <<join>>
@enduml
`)
  })
})
