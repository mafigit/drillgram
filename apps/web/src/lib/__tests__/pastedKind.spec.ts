import { describe, expect, it } from 'vitest'
import { isSysmlText, notWhatWasChosen, parseDiagramText } from '../pastedKind'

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
