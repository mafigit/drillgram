import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { d2Format, mermaidFormat, plantumlFormat, sysmlFormat, xmiFormat } from '@drillgram/model'
import type { Diagram, FlowSequence } from '@drillgram/model'
import { EXTENSION, fileName, isTextFormat, pictureSize, pngScale } from '../download'
import { textOf } from '../text'

describe('fileName', () => {
  it('is the title in lower case with hyphens, and the extension of the format', () => {
    expect(fileName('System Landscape diagram', 'svg')).toBe('system-landscape-diagram.svg')
    expect(fileName('Container diagram for Büro & Co.', 'mermaid')).toBe('container-diagram-for-buro-co.mmd')
    expect(fileName('Component diagram', 'd2')).toBe('component-diagram.d2')
    expect(fileName('???', 'png')).toBe('diagram.png')
    expect(fileName('Online Shop', 'viewer')).toBe('online-shop.json')
  })

  // The page has the names of the files, not yet the writers (J195).
  it('has the extension each writer gives its files', () => {
    for (const writer of [mermaidFormat, d2Format, plantumlFormat, xmiFormat, sysmlFormat]) expect(EXTENSION[writer.id as keyof typeof EXTENSION], writer.name).toBe(writer.fileExtension.replace(/^\./, ''))
  })
})

describe('pngScale', () => {
  it('is twice the size while every browser can paint it', () => {
    expect(pngScale(1000, 800)).toBe(2)
    expect(pngScale(10_000, 4_000)).toBeCloseTo(Math.sqrt(16_000_000 / 40_000_000))
    expect(pngScale(40_000, 100)).toBe(0.4)
  })
})

describe('textOf', () => {
  const diagram: Diagram = {
    level: 'context',
    title: 'The "best" shop',
    elements: [{ id: 'a', kind: 'person', name: 'Ann "A"' }],
    relationships: [],
  }

  it('writes Mermaid after making the diagram fit for it', () => {
    expect(textOf(diagram, 'mermaid')).toBe("C4Context\n  title The 'best' shop\n  Person(a, \"Ann 'A'\")\n")
  })

  it('writes D2 as it is', () => {
    expect(textOf(diagram, 'd2')).toContain('"a": "Ann \\"A\\"\\n[Person]" {')
  })
})

describe('textOf a flow (J13)', () => {
  const sequence: FlowSequence = {
    title: 'Overview: Place an order',
    participants: [
      { id: 'Customer', kind: 'person', name: 'Customer' },
      { id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop' },
    ],
    messages: [{ number: 1, from: 'Customer', to: 'OnlineShop', text: 'Submits the cart', reply: false }],
  }
  const diagram: Diagram = { level: 'context', elements: [], relationships: [] }

  it('writes a sequence diagram, in Mermaid and in D2', () => {
    expect(textOf(diagram, 'mermaid', sequence)).toContain('sequenceDiagram\n')
    expect(textOf(diagram, 'mermaid', sequence)).toContain('Customer->>OnlineShop: 1. Submits the cart')
    expect(textOf(diagram, 'd2', sequence)).toContain('shape: sequence_diagram')
  })
})

describe('textOf a UML class diagram (issue #41)', () => {
  const diagram: Diagram = {
    level: 'context',
    notation: 'umlClass',
    elements: [
      { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class' } },
      { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true } },
    ],
    relationships: [{ from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } }],
  }

  it('writes PlantUML in the dialect of the notation, and names the file .puml', () => {
    expect(textOf(diagram, 'plantuml')).toContain('@startuml\nhide circle\nskinparam classAttributeIconSize 0\nclass Customer\nabstract class Party\nCustomer --|> Party\n@enduml\n')
    expect(fileName('Classes', 'plantuml')).toBe('classes.puml')
  })

  it('writes the classes as classes in D2', () => {
    expect(textOf(diagram, 'd2')).toContain('"Party": "Party\\n{abstract}" {\n  shape: class\n')
  })

  it('refuses PlantUML for a view in no UML notation, and a flow', () => {
    expect(() => textOf({ ...diagram, notation: undefined }, 'plantuml')).toThrow(/UML/)
  })
})

describe('textOf as XMI (issue #36)', () => {
  const diagram: Diagram = {
    level: 'context',
    notation: 'umlClass',
    elements: [
      { id: 'Customer', kind: 'person', name: 'Customer' },
      { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true } },
    ],
    relationships: [{ from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } }],
  }

  it('writes the view as a UML model, whatever its notation, and names the file .xmi', () => {
    for (const notation of ['umlClass', undefined] as const) {
      const xmi = textOf({ ...diagram, notation }, 'xmi')
      expect(xmi.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<xmi:XMI ')).toBe(true)
      expect(xmi).toContain('<packagedElement xmi:type="uml:Class" xmi:id="Party" name="Party" isAbstract="true"/>')
      expect(xmi).toContain('<C4:Person xmi:id="Customer.C4" base_Element="Customer"/>')
    }
    expect(fileName('Classes', 'xmi')).toBe('classes.xmi')
  })

  it('refuses a flow, which is no interaction yet', () => {
    const sequence: FlowSequence = { title: 'A flow', participants: [], messages: [] }
    expect(() => textOf(diagram, 'xmi', sequence)).toThrow('XMI is not written for a flow yet')
  })
})

describe('a SysML v2 file (SysML 3/10, J142)', () => {
  it('is named .sysml, and is no text format of textOf: it is written off the main thread', () => {
    expect(fileName('Overview', 'sysml')).toBe('overview.sysml')
    expect(isTextFormat('sysml')).toBe(false)
  })
})

describe('textOf a UML state machine (J105)', () => {
  const flat: Diagram = {
    level: 'context',
    notation: 'umlState',
    elements: [
      { id: 'Idle', kind: 'box', name: 'Idle', uml: { metaclass: 'State' } },
      { id: 'Running', kind: 'box', name: 'Running', uml: { metaclass: 'State' } },
    ],
    relationships: [{ from: 'Idle', to: 'Idle', label: 'tick', uml: { metaclass: 'Transition', trigger: 'tick' } }],
  }
  /** The same with the states inside the composite one, as Mermaid and PlantUML write it. */
  const states: Diagram = { ...flat, elements: [...flat.elements, { id: 'Fetching', kind: 'box', name: 'Fetching', inside: 'Running', uml: { metaclass: 'State' } }] }

  it('writes the state machine with its composite states in Mermaid and PlantUML', () => {
    expect(textOf(flat, 'mermaid', undefined, undefined, states)).toBe('stateDiagram-v2\n  Idle\n  state Running {\n    Fetching\n  }\n  Idle --> Idle : tick\n')
    expect(textOf(flat, 'plantuml', undefined, undefined, states)).toContain('state Running {\n  state Fetching\n}\n')
  })

  it('writes the cards of the view in D2', () => {
    expect(textOf(flat, 'd2', undefined, undefined, states)).not.toContain('Fetching')
  })
})

describe('pictureSize', () => {
  it('is what the server paints, as the app exports it and as a model sees it (J201)', () => {
    type Size = [width: number, height: number, scale: number]
    const cases = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../server/internal/paint/testdata/sizes.json'), 'utf8')) as { diagram: [number, number]; model: Size; full: Size }[]
    expect(cases.length).toBeGreaterThan(5)
    for (const { diagram, ...sizes } of cases) {
      for (const size of ['model', 'full'] as const) {
        const { width, height, scale } = pictureSize(...diagram, size)
        expect([width, height, Math.round(scale * 1000) / 1000], `${diagram.join(' by ')}, ${size}`).toEqual(sizes[size])
      }
    }
  })
})
