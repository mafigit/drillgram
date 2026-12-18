import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mermaidStateFormat, readMermaidState } from '../mermaidState'
import { validateDiagram } from '../../diagram/model'

// A Mermaid state diagram comes in true to what it says (as a drawing does, J180): its notes sticky
// notes on their states, a state's fill as its style or class gives it; what has no place in
// Drillgram is said, counted.

const DOOR = [
  'stateDiagram-v2',
  '  direction LR',
  '  classDef alarm fill:#fca5a5,color:white',
  '  [*] --> Closed',
  '  Closed --> Open:::alarm : open',
  '  Open --> Closed : close',
  '  state Locked {',
  '    [*] --> Bolted',
  '    note right of Bolted : Only with the key',
  '  }',
  '  Closed --> Locked',
  '  note left of Open',
  '    Beeps after',
  '    a minute',
  '  end note',
  '  class Locked alarm',
  '  style Closed fill:#bbf7d0',
  '  accTitle: The door',
].join('\n')

describe('a Mermaid state diagram read as it is written', () => {
  const read = readMermaidState(DOOR)
  const box = (name: string) => read.diagram.elements.find((e) => e.name === name)

  it('makes each note a sticky note on its state, in the state it stands in', () => {
    validateDiagram(read.diagram)
    const bolted = box('Bolted')!
    expect(box('Only with the key')).toMatchObject({ kind: 'box', shape: 'stickyNote', attachedTo: bolted.id, inside: bolted.inside })
    expect(box('Beeps after')).toMatchObject({ shape: 'stickyNote', attachedTo: box('Open')!.id, description: 'a minute' })
  })

  it('fills a state as its style or its class says', () => {
    expect([box('Closed')?.fill, box('Open')?.fill, box('Locked')?.fill, box('Bolted')?.fill]).toEqual(['green', 'red', 'red', undefined])
  })

  it('says, counted, what it leaves out', () => {
    expect(read.left).toEqual(['the direction "LR"', '1 style of outlines or text', 'the accessible title'])
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    expect(mermaidStateFormat.parse(DOOR)).toEqual(read.diagram)
  })
})

describe('a state diagram read as Mermaid reads it', () => {
  const read = (...lines: string[]) => readMermaidState(['stateDiagram-v2', ...lines].join('\n'))
  const states = (text: ReturnType<typeof read>) => text.diagram.elements.map((e) => [e.name, e.description, e.uml?.metaclass === 'Pseudostate' ? e.uml.kind : undefined])

  it('reads a comment at the end of a line as none of it', () => {
    expect(read('  [*] --> Idle', '  Idle --> Busy %% starts work').diagram.relationships.map((r) => [r.to, r.label])).toEqual([['Idle', undefined], ['Busy', undefined]])
  })

  it('reads statements split by semicolons, one in quotes or an entity code no end of one', () => {
    const text = read('  [*] --> Asleep; Asleep --> Awake : alarm; Awake --> [*]', '  state "Up; dressed" as Dressed; Awake --> Dressed', '  Awake : coffee#59; tea')
    expect(text.diagram.relationships.map((r) => [r.from, r.to, r.label])).toEqual([
      ['initial_1', 'Asleep', undefined],
      ['Asleep', 'Awake', 'alarm'],
      ['Awake', 'final_2', undefined],
      ['Awake', 'Dressed', undefined],
    ])
    expect(states(text).filter(([, , kind]) => kind === undefined)).toEqual([['Asleep', undefined, undefined], ['Awake', 'coffee; tea', undefined], ['Final', undefined, undefined], ['Up; dressed', undefined, undefined]])
  })

  it('reads a style, a class and a classDef to the end of their line, semicolons and all', () => {
    const text = read('  classDef sunny fill:#fde68a;color:black', '  Asleep --> Awake', '  class Awake sunny', '  style Asleep fill:#bfdbfe;stroke:#333;')
    expect(text.diagram.elements.map((e) => [e.name, e.fill])).toEqual([['Asleep', expect.any(String)], ['Awake', expect.any(String)]])
    expect(text.left).toEqual(['2 styles of outlines or text'])
  })

  it('reads a description on the line that declares the state', () => {
    expect(states(read('  state "Waiting a while" as Idle: nothing to do', '  state Busy: working'))).toEqual([['Waiting a while', 'nothing to do', undefined], ['Busy', 'working', undefined]])
  })

  it('reads a choice, a fork and a join in double brackets', () => {
    expect(states(read('  state pick [[choice]]', '  state split [[fork]]', '  state merge [[join]]'))).toEqual([['pick', undefined, 'choice'], ['split', undefined, 'fork'], ['merge', undefined, 'join']])
  })

  it('reads ids that start with a digit or hold a dash, each with an id of ours', () => {
    const text = read('  1 --> 2', '  idle-state --> busy-state')
    validateDiagram(text.diagram)
    expect(text.diagram.elements.map((e) => e.name)).toEqual(['1', '2', 'idle-state', 'busy-state'])
    expect(text.diagram.relationships).toHaveLength(2)
  })

  it('opens a composite state with a brace on the next line', () => {
    const text = read('  state Busy', '  {', '    Working --> Resting', '  }')
    expect(text.diagram.elements.map((e) => [e.name, e.inside])).toEqual([['Busy', undefined], ['Working', 'Busy'], ['Resting', 'Busy']])
  })

  it("counts click actions and a setting of Mermaid's", () => {
    expect(read('  Idle --> Busy', '  click Idle "https://example.org" "tip"').left).toEqual(['1 click action'])
    expect(readMermaidState('%%{init: {"theme": "forest"}}%%\nstateDiagram-v2\n  Idle --> Busy').left).toEqual(["1 setting of Mermaid's"])
    expect(readMermaidState('%%{\n  init: { "theme": "dark" }\n}%%\nstateDiagram-v2\n  Idle --> Busy').left).toEqual(["1 setting of Mermaid's"])
  })

  it('reads names, descriptions, labels and notes without their markup, a line break in a transition as a space', () => {
    const text = read('  Idle --> Busy : start<br/>now', '  Idle: <b>waits</b> #quot;long#quot;', '  state "**Hot** kiln" as Hot', '  note left of Busy : a <i>short</i> one')
    expect(text.diagram.relationships.map((r) => [r.label, r.uml])).toEqual([['start now', { metaclass: 'Transition', trigger: 'start now' }]])
    expect(text.diagram.elements.map((e) => [e.name, e.description])).toEqual([['Idle', 'waits "long"'], ['Busy', undefined], ['Hot kiln', undefined], ['a short one', undefined]])
  })

  it('reads states of any id Mermaid takes into a valid diagram, by their ids', () => {
    const id = fc.string({ minLength: 1, maxLength: 8, unit: fc.constantFrom('a', 'Z', '1', '_', '-', 'ä', '.') }).filter((said) => !said.startsWith('-') && !said.endsWith('-'))
    fc.assert(
      fc.property(id, id, (from, to) => {
        const text = readMermaidState(`stateDiagram-v2\n  ${from} --> ${to}`)
        validateDiagram(text.diagram)
        expect(text.diagram.elements.map((e) => e.name)).toEqual(from === to ? [from] : [from, to])
      }),
    )
  })
})
