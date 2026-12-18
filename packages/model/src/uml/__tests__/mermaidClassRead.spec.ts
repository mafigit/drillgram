import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mermaidClassFormat, readMermaidClass } from '../mermaidClass'
import { validateDiagram } from '../../diagram/model'

// A Mermaid class diagram comes in true to what it says (as a drawing does, J180): a namespace a
// frame round its classes, a note on its own a sticky note, a class's fill as its style or class
// gives it; what has no place in Drillgram is said, counted.

const SHOP = [
  'classDiagram',
  '  direction LR',
  '  namespace Ordering {',
  '    class Order',
  '    class Line',
  '  }',
  '  namespace Paying {',
  '    class Payment:::money',
  '  }',
  '  class Customer',
  '  Customer --> Order',
  '  Order *-- Line',
  '  Order ..> Payment',
  '  note "Prices include VAT"',
  '  note for Customer "Signed in"',
  '  classDef money fill:#bbf7d0,stroke:#15803d',
  '  style Customer fill:#fde68a',
  '  cssClass "Line" money',
  '  click Order href "https://example.org/order"',
  '  link Customer "https://example.org/customer"',
  '  callback Payment "pay"',
].join('\n')

describe('a Mermaid class diagram read as it is written', () => {
  const read = readMermaidClass(SHOP)
  const box = (name: string) => read.diagram.elements.find((e) => e.name === name)

  it('makes a frame of each namespace round its classes', () => {
    validateDiagram(read.diagram)
    expect(read.diagram.frames?.map((frame) => [frame.name, frame.members.map((id) => read.diagram.elements.find((e) => e.id === id)?.name)])).toEqual([
      ['Ordering', ['Order', 'Line']],
      ['Paying', ['Payment']],
    ])
  })

  it('fills a class as its style, its class or cssClass says', () => {
    expect([box('Customer')?.fill, box('Payment')?.fill, box('Line')?.fill, box('Order')?.fill]).toEqual(['yellow', 'green', 'green', undefined])
  })

  it('makes a note on its own a sticky note, and keeps a note for a class as its description', () => {
    expect(box('Prices include VAT')).toMatchObject({ kind: 'box', shape: 'stickyNote' })
    expect(box('Customer')?.description).toBe('Signed in')
  })

  it('says, counted, what it leaves out', () => {
    expect(read.left).toEqual(['the direction "LR"', '1 style of outlines or text', '3 click actions and links'])
  })

  it('reads as the format reads, the format giving only the diagram', () => {
    expect(mermaidClassFormat.parse(SHOP)).toEqual(read.diagram)
  })

  it('leaves nothing to say for what the export writes', () => {
    const written = mermaidClassFormat.serialize({
      level: 'context',
      notation: 'umlClass',
      elements: [
        { id: 'A', kind: 'box', name: 'A', description: 'Said', uml: { metaclass: 'Class' } },
        { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'Interface' } },
      ],
      relationships: [{ from: 'A', to: 'B', uml: { metaclass: 'Realization' } }],
    })
    expect(readMermaidClass(written).left).toEqual([])
  })
})

describe('a class diagram read as Mermaid reads it', () => {
  const read = (...lines: string[]) => readMermaidClass(['classDiagram', ...lines].join('\n'))
  const element = (text: ReturnType<typeof read>, name: string) => text.diagram.elements.find((e) => e.name === name)

  it('keeps every note for a class, one after the other', () => {
    expect(element(read('  class Kettle', '  note for Kettle "boils water"', '  note for Kettle "needs a plug"'), 'Kettle')?.description).toBe('boils water\nneeds a plug')
  })

  it('keeps one end of an arrow marked at both and says the other is left out', () => {
    const both = read('  Kettle <|--|> Pot', '  Pot ..> Lid', '  Lid <..> Spoon')
    expect(both.diagram.relationships.map((r) => [r.from, r.to, r.uml?.metaclass])).toEqual([
      ['Pot', 'Kettle', 'Generalization'],
      ['Pot', 'Lid', 'Dependency'],
      ['Lid', 'Spoon', 'Dependency'],
    ])
    expect(both.left).toEqual(['2 marks at the other ends of inheritance or dependency arrows'])
  })

  it("counts a setting of Mermaid's in a directive, on one line or over several", () => {
    expect(readMermaidClass('%%{init: {"theme": "forest"}}%%\nclassDiagram\n  class Kettle').left).toEqual(["1 setting of Mermaid's"])
    expect(readMermaidClass('%%{\n  init: { "theme": "dark" }\n}%%\nclassDiagram\n  Kettle --> Cup').left).toEqual(["1 setting of Mermaid's"])
  })

  it('reads names in backticks, with a dash or of any letters, each with an id of ours', () => {
    const named = read('  class `Tea Kettle`', '  `Tea Kettle` --> Cup', '  class Kettle-Pot', '  class Teekanne {', '    +füllen()', '  }', '  class 茶碗', '  Kettle-Pot-->茶碗')
    validateDiagram(named.diagram)
    expect(named.diagram.elements.map((e) => e.name)).toEqual(['Tea Kettle', 'Cup', 'Kettle-Pot', 'Teekanne', '茶碗'])
    const id = (name: string) => element(named, name)!.id
    expect(named.diagram.relationships.map((r) => [r.from, r.to])).toEqual([[id('Tea Kettle'), id('Cup')], [id('Kettle-Pot'), id('茶碗')]])
    expect(element(named, 'Teekanne')!.uml?.operations).toEqual([{ name: 'füllen', visibility: 'public' }])
  })

  it('reads a comment after a statement as none of it, %% in quotes as text', () => {
    const text = read('  class Teapot %% the blue one', '  class Saucer["half %% full"]', '  class Teapot {', '    +pour() %% slowly', '  }', '  Teapot --> Saucer : drips %% always', '  note for Saucer "chipped" %% a little')
    expect(text.diagram.elements.map((e) => [e.name, e.description])).toEqual([['Teapot', undefined], ['half %% full', 'chipped']])
    expect(element(text, 'Teapot')!.uml?.operations).toEqual([{ name: 'pour', visibility: 'public' }])
    expect(text.diagram.relationships.map((r) => r.label)).toEqual(['drips'])
    expect(text.left).toEqual([])
  })

  it('reads a lollipop as a plain line and says so', () => {
    const lollipops = read('  Kettle ()-- Heater', '  Cup --() Saucer')
    expect(lollipops.diagram.relationships.map((r) => [r.from, r.to, r.uml?.metaclass])).toEqual([
      ['Kettle', 'Heater', 'Association'],
      ['Cup', 'Saucer', 'Association'],
    ])
    expect(lollipops.left).toEqual(['2 lollipop interfaces, drawn as plain lines'])
  })

  it('reads an annotation after the class, a namespace with a label and a note on its own over several lines', () => {
    expect(element(read('  class Kettle <<interface>>'), 'Kettle')?.uml?.metaclass).toBe('Interface')
    expect(read('  namespace Kitchen["The kitchen"] {', '    class Kettle', '  }').diagram.frames?.map((f) => f.name)).toEqual(['The kitchen'])
    expect(read('  class Kettle', '  note "first line', '  second line"').diagram.elements.map((e) => [e.name, e.shape])).toEqual([['Kettle', undefined], ['first line\nsecond line', 'stickyNote']])
  })

  it('reads names, labels and notes without their markup', () => {
    const marked = read('  class Kettle["**Hot** kettle<br>red"]', '  Kettle --> Cup : <b>pours</b>', '  note for Cup "a #quot;cup#quot; #9829;"')
    expect(marked.diagram.elements.map((e) => [e.name, e.description])).toEqual([['Hot kettle\nred', undefined], ['Cup', 'a "cup" ♥']])
    expect(marked.diagram.relationships[0]!.label).toBe('pours')
  })

  it('reads a class of any name in backticks into a valid diagram, by that name', () => {
    const name = fc.string({ minLength: 1, maxLength: 10, unit: fc.constantFrom('a', 'Z', '1', '_', ' ', '-', 'ä', '茶', ':', '<', '>', '~', '(', ')', '.', '"', '{') }).filter((said) => said.trim() === said && said !== 'Other')
    fc.assert(
      fc.property(name, (said) => {
        const text = readMermaidClass(`classDiagram\n  class \`${said}\`\n  \`${said}\` --> Other`)
        validateDiagram(text.diagram)
        expect(text.diagram.elements.map((e) => e.name)).toEqual([said, 'Other'])
        expect(text.diagram.relationships).toHaveLength(1)
      }),
    )
  })
})
