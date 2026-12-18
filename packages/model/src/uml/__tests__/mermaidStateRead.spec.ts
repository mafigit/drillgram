import { describe, expect, it } from 'vitest'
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
