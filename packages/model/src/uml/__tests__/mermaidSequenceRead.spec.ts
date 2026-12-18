import { describe, expect, it } from 'vitest'
import { mermaidSequenceFormat, readMermaidSequence } from '../mermaidSequence'

// A Mermaid sequence diagram comes in with its lifelines, messages and fragments; what has no place
// in Drillgram's interaction (notes, boxes round participants, highlighted stretches, numbers,
// activations of its own, menus of participants) is said, counted, never dropped without a word.

const ORDER = [
  '---',
  'title: Ordering',
  'config:',
  '  mirrorActors: false',
  '---',
  'sequenceDiagram',
  '  autonumber',
  '  accTitle: How an order goes',
  '  box Shop',
  '    participant W as Web',
  '    participant A as API',
  '  end',
  '  link A: Docs @ https://example.org/api',
  '  W->>+A: place order',
  '  Note right of A: checks stock',
  '  rect rgb(200, 220, 255)',
  '    A-->>-W: confirmed',
  '  end',
  '  activate W',
  '  Note over W,A: done',
  '  deactivate W',
].join('\n')

describe('a Mermaid sequence diagram read as it is written', () => {
  const read = readMermaidSequence(ORDER)

  it('reads its lifelines, messages and title', () => {
    expect(read.diagram.title).toBe('Ordering')
    expect(read.diagram.elements.map((e) => e.name)).toEqual(['Web', 'API'])
    expect(read.diagram.interaction?.fragments.map((f) => ('text' in f ? f.text : undefined))).toEqual(['place order', 'confirmed'])
  })

  it('says, counted, what it leaves out', () => {
    expect(read.left).toEqual([
      '2 notes',
      '1 box round participants',
      '1 highlighted stretch (rect)',
      'the numbers of the messages (autonumber)',
      '4 activations, drawn as the messages give them',
      '1 menu of a participant',
      'the accessible title',
      'the settings of its front matter',
    ])
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    expect(mermaidSequenceFormat.parse(ORDER)).toEqual(read.diagram)
  })
})
