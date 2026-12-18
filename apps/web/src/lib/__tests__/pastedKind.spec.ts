import { describe, expect, it } from 'vitest'
import { isSysmlText, loadD2Reader, notWhatWasChosen, parseDiagramText, readDiagramText } from '../pastedKind'

describe('a pasted text that is not what was chosen', () => {
  it('is said to be the Mermaid diagram it is, whatever format was chosen', () => {
    const gantt = '\n%% a comment\ngantt\n title A plan'
    for (const format of ['d2', 'mermaid'] as const) {
      expect(notWhatWasChosen(format, gantt)).toMatch(/^This is a Mermaid Gantt chart\. .* a Gantt chart is not read yet\.$/)
    }
  })

  it('leaves a flowchart, a class diagram and a state diagram alone: those are read', () => {
    expect(notWhatWasChosen('mermaid', '```mermaid\nstateDiagram-v2\n [*] --> Open\n```')).toBeUndefined()
    expect(notWhatWasChosen('d2', 'stateDiagram\n [*] --> Open')).toBeUndefined()
    expect(notWhatWasChosen('d2', 'flowchart RL\n  a --> b')).toBeUndefined()
    expect(notWhatWasChosen('mermaid', 'graph TD;\n A-->B')).toBeUndefined()
    expect(notWhatWasChosen('mermaid', '```mermaid\nclassDiagram\n A <|-- B\n```')).toBeUndefined()
  })

  it('reads a sequence diagram as one, from either choice and out of a Markdown fence (J107)', () => {
    for (const format of ['mermaid', 'd2'] as const) {
      expect(notWhatWasChosen(format, '\n%% a comment\nsequenceDiagram\n A->>B: hi')).toBeUndefined()
      const diagram = parseDiagramText(format, '```mermaid\nsequenceDiagram\n  A->>B: hi\n```')
      expect(diagram).toMatchObject({ notation: 'umlSequence', interaction: { lifelines: [{ object: 'A' }, { object: 'B' }], fragments: [{ kind: 'sync', from: 'A', to: 'B', text: 'hi' }] } })
    }
  })

  it('reads a class diagram as one, from either choice and out of a Markdown fence (J89)', () => {
    for (const format of ['mermaid', 'd2'] as const) {
      const diagram = parseDiagramText(format, '```mermaid\nclassDiagram\n  B --|> A\n```')
      expect(diagram).toMatchObject({ notation: 'umlClass', relationships: [{ from: 'B', to: 'A', uml: { metaclass: 'Generalization' } }] })
    }
  })

  it('reads a state diagram as one, from either choice and out of a Markdown fence (J105)', () => {
    for (const format of ['mermaid', 'd2'] as const) {
      const diagram = parseDiagramText(format, '```mermaid\nstateDiagram-v2\n  Open --> Open : tick [ready]\n```')
      expect(diagram).toMatchObject({ notation: 'umlState', relationships: [{ from: 'Open', to: 'Open', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready' } }] })
    }
  })

  it('is said to be Mermaid C4 when it was given as D2', () => {
    expect(notWhatWasChosen('d2', 'C4Context\n  Person(customer, "Customer")')).toBe('This is a Mermaid C4 diagram, not D2: choose "Mermaid" in the import menu.')
  })

  it('is left to the parser when it may be what was chosen', () => {
    expect(notWhatWasChosen('mermaid', 'C4Context\n  Person(customer, "Customer")')).toBeUndefined()
    expect(notWhatWasChosen('d2', 'vars: {\n  c4-level: context\n}\n"customer": "Customer" {\n}')).toBeUndefined()
    expect(notWhatWasChosen('d2', '"graph": "Graph database" {\n}')).toBeUndefined()
    expect(notWhatWasChosen('d2', '')).toBeUndefined()
  })
})

describe('a Mermaid text that does not start with a type it reads', () => {
  it('names the types it reads and what the text starts with', () => {
    expect(() => parseDiagramText('mermaid', 'Customer --> Shop')).toThrow(
      'Line 1: A Mermaid diagram starts with its type, such as C4Container, flowchart TD, classDiagram, sequenceDiagram or stateDiagram-v2. This one starts with "Customer --> Shop".',
    )
  })
})

describe('SysML v2 text pasted (J141)', () => {
  it('is told by its first words, after notes and comments, whatever format was chosen', () => {
    for (const text of [
      'package Vehicles {\n  part def Car;\n}',
      '// a note\n/* a comment */\npart def Car;',
      'private import ScalarValues::*;\npart def Car;',
      'abstract part def Vehicle { attribute mass : Real; }',
      'library package Lib { }',
      'standard library package Std;',
      '#Safety part def Brake;',
      'action def Drive;',
    ]) {
      expect(isSysmlText(text), text).toBe(true)
    }
  })

  it('is not taken for any text the import reads otherwise', () => {
    for (const text of [
      'C4Context\n  Person(customer, "Customer")',
      'flowchart TD\n  A --> B',
      'classDiagram\n  class Part',
      'vars: {\n  c4-level: context\n}\n"customer": "Customer" {\n}',
      'part: "Part" {\n}',
      'package: "Shop"',
      'name: shop\nservices:\n  api:\n    image: acme/api',
      '<?xml version="1.0"?>\n<xmi:XMI/>',
      'package',
      '',
    ]) {
      expect(isSysmlText(text), text).toBe(false)
    }
  })

  it('is refused where it cannot be read as SysML v2, saying so', () => {
    expect(() => parseDiagramText('mermaid', 'package Vehicles {\n  part def Car;\n}')).toThrow('This is SysML v2 text: import it as SysML v2.')
  })
})

describe('readDiagramText: a text read with what its reader left out, and what it was read as', () => {
  it('reads a Mermaid flowchart with what it leaves out, whichever text format was chosen', () => {
    for (const format of ['mermaid', 'd2']) {
      const { read, from } = readDiagramText(format, 'flowchart LR\n  a -.-> b\n  click a cb')
      expect(from).toBe('Mermaid')
      expect(read.diagram.relationships).toEqual([{ from: 'a', to: 'b', line: 'dotted' }])
      expect(read.left).toEqual(['the direction "LR"', '1 click action'])
    }
  })

  it('reads Mermaid class, state and sequence diagrams with what they leave out', () => {
    expect(readDiagramText('mermaid', 'classDiagram\n  direction LR\n  class A').read.left).toEqual(['the direction "LR"'])
    expect(readDiagramText('mermaid', 'stateDiagram-v2\n  direction LR\n  [*] --> A').read.left).toEqual(['the direction "LR"'])
    expect(readDiagramText('mermaid', 'sequenceDiagram\n  autonumber\n  A->>B: hi').read.left).toEqual(['the numbers of the messages (autonumber)'])
  })

  it('reads D2 and Mermaid C4 as D2 and Mermaid, and Docker Compose as Docker Compose', () => {
    expect(readDiagramText('d2', 'vars: {\n  c4-level: context\n}\n"customer": "Customer\\n[Person]" {\n}').from).toBe('D2')
    expect(readDiagramText('mermaid', 'C4Context\n  Person(c, "Customer")').from).toBe('Mermaid')
    expect(readDiagramText('compose', 'services:\n  api:\n    image: acme/api').from).toBe('Docker Compose')
  })

  it('reads Mermaid C4 as anyone writes it, with what it leaves out', () => {
    const { read, from } = readDiagramText('mermaid', 'C4Container\n  ContainerDb(db, "Orders")\n  UpdateElementStyle(db, $bgColor="lightgreen")\n  Rel_D(db, db2, "copies")\n  ContainerQueue(db2, "Copies")')
    expect(from).toBe('Mermaid')
    expect(read.diagram.elements.map((e) => [e.name, e.shape, e.fill])).toEqual([['Orders', 'cylinder', 'green'], ['Copies', 'queue', undefined]])
    expect(read.left).toEqual(['1 direction of a relationship'])
  })

  it('reads D2 written anywhere once its reader is loaded, with what it leaves out', async () => {
    await loadD2Reader()
    const { read, from } = readDiagramText('d2', 'direction: right\nweb: Web App {style.fill: lightblue}\ndb: Orders {shape: cylinder}\nweb -> db: reads {style.stroke-dash: 4}\nweb.tooltip: Serves pages')
    expect(from).toBe('D2')
    expect(read.diagram.elements.map((e) => [e.name, e.shape, e.fill])).toEqual([['Web App', undefined, 'blue'], ['Orders', 'cylinder', undefined]])
    expect(read.diagram.relationships).toEqual([{ from: 'web', to: 'db', label: 'reads', line: 'dashed' }])
    expect(read.left).toEqual(['the direction "right"', '1 tooltip'])
  })

  it('sends PlantUML to its own import, whatever format was named (J187)', () => {
    for (const format of ['mermaid', 'd2', 'plantuml'] as const) {
      expect(() => readDiagramText(format, '@startuml\nclass Order\n@enduml')).toThrow('This is PlantUML: import it as PlantUML.')
    }
  })

  it('gives the same diagram as parseDiagramText', () => {
    const text = 'flowchart TD\n  a[Shop] --> b[(DB)]\n  style a fill:#fde68a'
    expect(parseDiagramText('mermaid', text)).toEqual(readDiagramText('mermaid', text).read.diagram)
  })
})
