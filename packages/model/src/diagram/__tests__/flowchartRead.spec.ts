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

describe('a flowchart read as Mermaid reads it', () => {
  const names = (text: string) => readFlowchart(text).diagram.elements.map((e) => e.name)
  const lines = (text: string) => readFlowchart(text).diagram.relationships.map((r) => [r.from, r.to, r.label, r.line])

  it('ends an id at an arrow written without spaces, though an id may hold a dash', () => {
    expect(lines('flowchart TD\n  Kiln-->Mold')).toEqual([['Kiln', 'Mold', undefined, undefined]])
    expect(lines('flowchart TD\n  Kiln---Mold\n  Mold-.->Cast\n  Cast-- cools -->Pile')).toEqual([
      ['Kiln', 'Mold', undefined, undefined],
      ['Mold', 'Cast', undefined, 'dotted'],
      ['Cast', 'Pile', 'cools', undefined],
    ])
    expect(names('flowchart TD\n  Kiln-->Mold[Clay mold]')).toEqual(['Kiln', 'Clay mold'])
    expect(names('flowchart TD\n  hot-kiln --> cold-mold')).toEqual(['hot-kiln', 'cold-mold'])
  })

  it('reads a chain alike with spaces round its arrows or without', () => {
    const id = fc.constantFrom('Kiln', 'Mold', 'hot-kiln', 'a.b', 'Käse', 'n1')
    const arrow = fc.constantFrom('-->', '---', '-.->', '==>', '--o', '<-->', '-- cools -->', '-->|cools|')
    fc.assert(
      fc.property(id, fc.array(fc.tuple(arrow, id), { minLength: 1, maxLength: 4 }), (first, rest) => {
        const spaced = [first, ...rest.flatMap(([a, b]) => [a, b])].join(' ')
        const tight = first + rest.map(([a, b]) => a + b).join('')
        expect(readFlowchart(`flowchart TD\n  ${tight}`)).toEqual(readFlowchart(`flowchart TD\n  ${spaced}`))
      }),
      { numRuns: 200 },
    )
  })

  it('puts a node in the first subgraph that closes and mentions it, not where it is first mentioned', () => {
    const inside = (text: string) => Object.fromEntries(readFlowchart(text).diagram.elements.map((e) => [e.name, e.inside]))
    expect(inside('flowchart TD\n  Kiln --> Mold\n  subgraph Shop\n    Press --> Mold\n  end')).toEqual({ Kiln: undefined, Mold: 'Shop', Shop: undefined, Press: 'Shop' })
    expect(inside('flowchart TD\n  subgraph Hall\n    Kiln --> Mold\n    subgraph Bench\n      Mold --> Cast\n    end\n  end')).toEqual({ Hall: undefined, Kiln: 'Hall', Mold: 'Bench', Bench: 'Hall', Cast: 'Bench' })
  })

  it('reads statements split by semicolons, on the header line too', () => {
    expect(lines('graph TD; Kiln --> Mold; Mold --> Cast;')).toEqual([['Kiln', 'Mold', undefined, undefined], ['Mold', 'Cast', undefined, undefined]])
    expect(lines('flowchart TD\n  Kiln --> Mold; Mold --> Cast\n  Cast --> Pile;')).toHaveLength(3)
    expect(names('flowchart TD\n  Kiln["a; b"] --> Mold')).toEqual(['a; b', 'Mold'])
  })

  it('reads a label, a chain and a @{ } block that go on over several lines', () => {
    expect(names('flowchart TD\n  Kiln["first line\n  second line"] --> Mold')).toEqual(['first line\nsecond line', 'Mold'])
    expect(names('flowchart TD\n  Kiln["`**Hot**\n  kiln`"] --> Mold')).toEqual(['Hot\nkiln', 'Mold'])
    expect(lines('flowchart TD\n  Kiln --> Mold\n  --> Cast')).toEqual([['Kiln', 'Mold', undefined, undefined], ['Mold', 'Cast', undefined, undefined]])
    const read = readFlowchart('flowchart TD\n  Kiln@{\n    shape: cyl\n    label: "Hot kiln"\n  }\n  Kiln --> Mold')
    expect(read.diagram.elements.map((e) => [e.name, e.shape])).toEqual([['Hot kiln', 'cylinder'], ['Mold', undefined]])
  })

  it('reads %% inside a quoted label as text, after it a comment', () => {
    expect(names('flowchart TD\n  Kiln["50%% off"] --> Mold %% why')).toEqual(['50%% off', 'Mold'])
  })

  it('reads ids of any letters, and the header flowchart-elk', () => {
    expect(names('flowchart TD\n  Käse --> Brötchen')).toEqual(['Käse', 'Brötchen'])
    const read = readFlowchart('flowchart-elk TD\n  Kiln --> Mold')
    expect(names('flowchart-elk TD\n  Kiln --> Mold')).toEqual(['Kiln', 'Mold'])
    expect(read.left).toEqual(['the layout ELK'])
  })

  it('counts a setting of Mermaid in a directive, on one line or over several', () => {
    expect(readFlowchart('%%{init: {"theme": "forest"}}%%\nflowchart TD\n  Kiln --> Mold').left).toEqual(["1 setting of Mermaid's"])
    const read = readFlowchart('%%{\n  init: { "theme": "dark" }\n}%%\nflowchart TD\n  Kiln --> Mold')
    expect(read.left).toEqual(["1 setting of Mermaid's"])
    expect(read.diagram.elements).toHaveLength(2)
  })

  it('counts the curve a linkStyle gives, and an icon in a label, taken out of it', () => {
    expect(readFlowchart('flowchart TD\n  Kiln --> Mold\n  linkStyle 0 interpolate basis').left).toEqual(['1 curve of an arrow'])
    const read = readFlowchart('flowchart TD\n  Kiln[fa:fa-fire Hot kiln] --> Mold')
    expect(read.diagram.elements[0]!.name).toBe('Hot kiln')
    expect(read.left).toEqual(['1 icon'])
  })

  it('counts a shape named in @{ } that Drillgram has no place for', () => {
    const read = readFlowchart('flowchart TD\n  Kiln@{ shape: blob }\n  Mold@{ shape: cyl }')
    expect(read.diagram.elements.map((e) => [e.name, e.shape])).toEqual([['Kiln', undefined], ['Mold', 'cylinder']])
    expect(read.left).toEqual(['1 shape it has no place for'])
  })

  it('reads labels without their markup: HTML, Markdown and entity codes', () => {
    expect(names('flowchart TD\n  Kiln["<b>Hot</b> kiln<br/>and <i>big</i>"] --> Mold')).toEqual(['Hot kiln\nand big', 'Mold'])
    expect(names('flowchart TD\n  Kiln["`**Hot** _kiln_`"] --> Mold')).toEqual(['Hot kiln', 'Mold'])
    expect(names('flowchart TD\n  Kiln["say #quot;hi#quot; #9829; #amp;"] --> Mold')).toEqual(['say "hi" ♥ &', 'Mold'])
    expect(lines('flowchart TD\n  Kiln -->|"`**fast**`"| Mold\n  Mold -- "a<br>b" --> Cast').map((line) => line[2])).toEqual(['fast', 'a\nb'])
    expect(names("flowchart TD\n  Kiln@{ shape: cyl, label: 'Hot kiln' }")).toEqual(['Hot kiln'])
  })
})
