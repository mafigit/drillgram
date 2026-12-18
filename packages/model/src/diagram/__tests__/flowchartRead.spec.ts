import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { flowchartFormat, readFlowchart } from '../flowchart'
import { DiagramFormatError, validateDiagram } from '../model'

// A flowchart comes in true to what it says (as an Excalidraw drawing does, J180): the fills its
// styles and classes give, dotted and dashed arrows, its title; what has no place in Drillgram is
// said, counted, never dropped without a word.

describe('a flowchart read as it is written', () => {
  it('fills a node as its style, its class or the default class says, the nearest of ours', () => {
    const { diagram } = readFlowchart(
      [
        'flowchart TD',
        '  classDef default fill:#fef3c7',
        '  classDef warn fill:#fca5a5,stroke:#b91c1c',
        '  classDef calm fill:lightgreen',
        '  a[Plain] --> b[Warned]:::warn',
        '  c[Calm] --> d[Styled]',
        '  e[Picked]',
        '  class c,e calm',
        '  style d fill:#93c5fd,stroke:#1e3a8a,color:#fff',
        '  subgraph box [Box]',
        '    f[Inner]',
        '  end',
        '  style box fill:#e9d5ff',
      ].join('\n'),
    )
    const fill = (name: string) => diagram.elements.find((e) => e.name === name)?.fill
    expect(['Plain', 'Warned', 'Calm', 'Styled', 'Picked', 'Inner', 'Box'].map(fill)).toEqual(['yellow', 'red', 'green', 'blue', 'green', 'yellow', 'purple'])
  })

  it('draws a dotted arrow dotted and one a linkStyle dashes dashed', () => {
    const { diagram } = readFlowchart('flowchart LR\n  a -.-> b\n  b -. waits .-> c\n  c --> d\n  linkStyle 2 stroke:#ef4444,stroke-dasharray:5 5')
    expect(diagram.relationships).toEqual([
      { from: 'a', to: 'b', line: 'dotted' },
      { from: 'b', to: 'c', label: 'waits', line: 'dotted' },
      { from: 'c', to: 'd', colour: 'red', line: 'dashed' },
    ])
  })

  it('takes the title of its front matter, and says what else the front matter set is left out', () => {
    const read = readFlowchart('---\ntitle: Checkout\nconfig:\n  theme: forest\n---\nflowchart LR\n  a --> b')
    expect(read.diagram.title).toBe('Checkout')
    expect(read.left).toContain('the settings of its front matter')
    expect(readFlowchart('---\ntitle: Only a title\n---\ngraph TD\n  a').left).toEqual([])
  })

  it('says, counted, all it leaves out', () => {
    const read = readFlowchart(
      [
        'flowchart LR',
        '  classDef app fill:#bfdbfe,stroke:#1d4ed8,color:#1e3a8a',
        '  a:::app ==> b',
        '  b --- c',
        '  c <--> d',
        '  d --o e',
        '  e --x a',
        '  a --> a',
        '  a ==> b',
        '  b ~~~ c',
        '  subgraph lay[" "]',
        '    direction TB',
        '    e',
        '  end',
        '  u@{ icon: "fa:user", label: "User" }',
        '  p@{ img: "https://example.org/p.png", label: "Pic" }',
        '  a e1@--> u',
        '  e1@{ animate: true }',
        '  click a "https://example.org" "Open"',
        '  click b callback',
        '  accTitle: The flow',
        '  accDescr: How it goes',
      ].join('\n'),
    )
    validateDiagram(read.diagram)
    expect(read.left).toEqual([
      'the direction "LR"',
      '2 thick arrows, drawn plain',
      '1 line without an arrowhead, drawn with one',
      '1 arrow with a head at both ends, drawn with one',
      '2 arrows ending in a circle or a cross, drawn with an arrowhead',
      '1 arrow from a node to itself',
      '1 arrow drawn again, kept once',
      '1 link that only lays out',
      '1 subgraph without a name, which only lays out',
      '1 style of outlines or text',
      '1 icon',
      '1 picture',
      '1 animation of an arrow',
      '2 click actions',
      'the accessible title and description',
    ])
  })

  it('leaves nothing to say where the flowchart has only what Drillgram keeps', () => {
    const read = readFlowchart('flowchart TD\n  a[Shop] -->|orders| b[(DB)]\n  style a fill:#fde68a')
    expect(read.left).toEqual([])
    expect(read.diagram.elements[0]!.fill).toBe('yellow')
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    const text = 'flowchart LR\n  a -.-> b\n  style a fill:#fca5a5'
    expect(flowchartFormat.parse(text)).toEqual(readFlowchart(text).diagram)
  })

  it('reads any text into a valid diagram, or says where it does not read', () => {
    const word = fc.constantFrom('a', 'b', 'c[C]', 'd([D])', '-->', '-.->', '==>', '---', '<-->', '--o', ':::x', '&', '|t|', 'subgraph s [S]', 'end', 'classDef x fill:#f00', 'style a fill:red', 'class a x', 'linkStyle 0 stroke:#00f,stroke-dasharray:3', 'direction LR', 'click a cb', '~~~')
    const line = fc.array(word, { minLength: 1, maxLength: 5 }).map((words) => words.join(' '))
    fc.assert(
      fc.property(fc.array(line, { maxLength: 8 }), (lines) => {
        try {
          validateDiagram(readFlowchart(['flowchart LR', ...lines].join('\n')).diagram)
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
        }
      }),
      { numRuns: 300 },
    )
  })
})
