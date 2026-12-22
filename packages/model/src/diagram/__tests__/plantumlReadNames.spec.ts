import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { readPlantUml } from '../plantumlRead'
import { DiagramFormatError, validateDiagram } from '../model'
import { boxesOf, linesOf } from './plantumlReadSummary'

// The names a PlantUML file gives its things, read as PlantUML reads them: an alias is what the
// file refers to a thing by, a shown name only says how it is drawn. Two things may show the same
// name; a thing never stands inside itself.

describe('things that show the same name', () => {
  it('keeps two lifelines that show one name, and the message between them', () => {
    const { diagram } = readPlantUml('@startuml\nparticipant "Clerk" as C1\nparticipant "Clerk" as C2\nC1 -> C2 : hand over\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Clerk box', 'Clerk box'])
    const [first, second] = diagram.elements
    expect(diagram.interaction!.fragments).toEqual([expect.objectContaining({ from: first!.id, to: second!.id, text: 'hand over' })])
  })

  it('keeps two classes, two components and two states that show one name', () => {
    const classes = readPlantUml('@startuml\nclass "Crate" as K1\nclass "Crate" as K2\nK1 --> K2\n@enduml\n').diagram
    expect(boxesOf(classes)).toEqual(['Crate Class', 'Crate Class'])
    expect(classes.relationships[0]).toMatchObject({ from: classes.elements[0]!.id, to: classes.elements[1]!.id })

    const components = readPlantUml('@startuml\ncomponent "Press" as P1\ncomponent "Press" as P2\n[Belt] --> P1\n[Belt] --> P2\n@enduml\n').diagram
    expect(boxesOf(components)).toEqual(['Press Component', 'Press Component', 'Belt Component'])
    expect(components.relationships.map((r) => r.to)).toEqual([components.elements[0]!.id, components.elements[1]!.id])

    const states = readPlantUml('@startuml\nstate "Idle" as I1\nstate "Idle" as I2\nI1 --> I2\n@enduml\n').diagram
    expect(boxesOf(states)).toEqual(['Idle State', 'Idle State'])
    expect(states.relationships[0]).toMatchObject({ from: states.elements[0]!.id, to: states.elements[1]!.id })
  })

  it('still finds a thing by the name it shows where no other shows it', () => {
    const { diagram } = readPlantUml('@startuml\nclass "Fruit crate" as Crate\n"Fruit crate" --> Lid\n@enduml\n')
    expect(linesOf(diagram)).toEqual(['Fruit crate -> Lid Association'])
  })

  it('keeps two classes of one name in two packages, each with its own lines', () => {
    const { diagram } = readPlantUml(`@startuml
package Orchard {
  class Ladder
}
package Barn {
  class Ladder
  class Hook
  Hook --> Ladder
}
@enduml
`)
    expect(boxesOf(diagram)).toEqual(['Orchard Package', 'Ladder Class in Orchard', 'Barn Package', 'Ladder Class in Barn', 'Hook Class in Barn'])
    expect(diagram.relationships[0]).toMatchObject({ from: diagram.elements[4]!.id, to: diagram.elements[3]!.id })
  })

  it('keeps a package and the class of its name inside it apart', () => {
    const { diagram } = readPlantUml('@startuml\npackage Bakery {\n  class Bakery\n}\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Bakery Package', 'Bakery Class in Bakery'])
  })
})

describe('things inside things', () => {
  it('reads a use case inside a rectangle that shows its name', () => {
    const { diagram } = readPlantUml('@startuml\nrectangle "Market" as M {\n  usecase "Market" as U\n}\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Market box', 'Market UseCase in Market'])
  })

  it('reads a component inside a package of its name', () => {
    const { diagram } = readPlantUml('@startuml\npackage Mill {\n  [Mill]\n}\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Mill Package', 'Mill Component in Mill'])
  })

  it('keeps the first of two nestings that would make a cycle, and says it left the other out', () => {
    const { diagram, left } = readPlantUml('@startuml\nnode Barrow {\n  node Cart\n}\nnode Cart {\n  node Barrow\n}\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Barrow Node', 'Cart Node in Barrow'])
    expect(left).toEqual(['1 box inside a box it holds, kept where it stood first'])
  })

  it('keeps a port and a box where they stood first when the file also says the other way round, and says so', () => {
    const onHolder = readPlantUml('@startuml\nportin Door {\n  component Shop\n}\ncomponent Shop {\n  portin Door\n}\n@enduml\n')
    expect(onHolder.diagram.elements).toEqual([expect.objectContaining({ id: 'Door' }), expect.objectContaining({ id: 'Shop', inside: 'Door' })])
    expect(onHolder.diagram.elements[0]).not.toHaveProperty('attachedTo')
    expect(onHolder.left).toEqual(['1 port on a box it holds, kept where it stood first'])

    const inPort = readPlantUml('@startuml\ncomponent Shop {\n  portin Door\n}\nportin Door {\n  component Shop\n}\n@enduml\n')
    expect(inPort.diagram.elements).toEqual([expect.objectContaining({ id: 'Shop' }), expect.objectContaining({ id: 'Door', attachedTo: 'Shop' })])
    expect(inPort.diagram.elements[0]).not.toHaveProperty('inside')
    expect(inPort.left).toEqual(['1 box inside a box it holds, kept where it stood first'])

    // Two ports on each other: the second one is on the first; the first again on the second is left out.
    const ports = readPlantUml('@startuml\nportin Door {\n  portin Hatch\n}\nportin Hatch {\n  portin Door\n}\n@enduml\n')
    expect(ports.diagram.elements).toEqual([expect.objectContaining({ id: 'Door' }), expect.objectContaining({ id: 'Hatch', attachedTo: 'Door' })])
    expect(ports.diagram.elements[0]).not.toHaveProperty('attachedTo')
    expect(ports.left).toEqual(['1 port on a box it holds, kept where it stood first'])
  })

  it('takes a port it goes on to call another thing for that thing, in the box the port was on, or where it stands then', () => {
    const { diagram, left } = readPlantUml('@startuml\nnode Shop {\n  port Door\n  port Hatch\n}\nnode Yard {\n  class Hatch\n}\nnode Door\n@enduml\n')
    expect(diagram.elements).toEqual([
      expect.objectContaining({ id: 'Shop' }),
      expect.objectContaining({ id: 'Door', inside: 'Shop', uml: { metaclass: 'Node' } }),
      expect.objectContaining({ id: 'Hatch', inside: 'Yard', uml: { metaclass: 'Class' } }),
      expect.objectContaining({ id: 'Yard' }),
    ])
    expect(diagram.elements.filter((element) => element.attachedTo !== undefined)).toEqual([])
    expect(left).toEqual([])
  })

  it('never makes a diagram that is not valid, however the names nest', () => {
    const lines = fc.constantFrom(
      'node A {', 'node B {', 'rectangle "A" as R {', 'package A {', 'package B {', 'state A {', 'state B {', '}', '}',
      'node A', 'node B', '[A]', '(A)', 'usecase "A" as U', 'class A', 'class B', 'state A', 'A --> B', '[A] --> [B]',
      'participant "A" as P', 'portin A {', 'portout B {', 'portin C {', 'component C {', 'portin A', 'port B', 'actor A', 'participant A', 'A -> B', 'class "A" as C',
    )
    fc.assert(
      fc.property(fc.array(lines, { maxLength: 12 }), (said) => {
        let read
        try {
          read = readPlantUml(['@startuml', ...said, '@enduml'].join('\n'))
        } catch (error) {
          expect(error).toBeInstanceOf(DiagramFormatError)
          return
        }
        expect(() => validateDiagram(read.diagram)).not.toThrow()
      }),
      { numRuns: 1500 },
    )
  })
})

describe('a participant declared again', () => {
  it('keeps what it was declared as first, its name and its kind', () => {
    const { diagram, left } = readPlantUml(`@startuml
actor "Night baker" as BAKER
database "Flour store" as STORE
box "Bakery" #LightYellow
participant BAKER
participant STORE
end box
BAKER -> STORE : weigh
@enduml
`)
    expect(diagram.elements.map(({ name, kind, shape }) => ({ name, kind, ...(shape && { shape }) }))).toEqual([
      { name: 'Night baker', kind: 'person' },
      { name: 'Flour store', kind: 'box', shape: 'cylinder' },
    ])
    expect(left).toEqual(['1 participant box'])
  })
})

describe('names that are keywords', () => {
  it('reads a message from a participant named like a keyword', () => {
    const queue = readPlantUml('@startuml\nQueue -> Till : pay\nEntity -> Till : pay\n@enduml\n').diagram
    expect(queue.notation).toBe('umlSequence')
    expect(boxesOf(queue)).toEqual(['Queue box', 'Till box', 'Entity box'])

    const participant = readPlantUml('@startuml\nparticipant Participant\nparticipant Till\nParticipant -> Till : pay\n@enduml\n').diagram
    expect(boxesOf(participant)).toEqual(['Participant box', 'Till box'])
    expect(participant.interaction!.fragments).toHaveLength(1)
  })

  it('reads a line from a class named like a keyword', () => {
    const named = readPlantUml('@startuml\nObject <|-- Crate\nMap <|.. Shelf\n@enduml\n').diagram
    expect(named.notation).toBe('umlClass')
    expect(linesOf(named)).toEqual(['Crate -> Object Generalization', 'Shelf -> Map Realization'])

    const entity = readPlantUml('@startuml\nEntity "1" *-- "*" Crate\n@enduml\n').diagram
    expect(linesOf(entity)).toEqual(['Entity -> Crate Association'])
    expect(entity.relationships[0]!.uml).toMatchObject({ source: { multiplicity: '1', aggregation: 'composite' }, target: { multiplicity: '*' } })

    const generic = readPlantUml('@startuml\nclass Map<K, List<V>>\nMap --> Thing\n@enduml\n').diagram
    expect(linesOf(generic)).toEqual(['Map<K, List<V>> -> Thing Association'])
  })

  it('reads a line from a component and a state named like a keyword', () => {
    const stack = readPlantUml('@startuml\n[Till] --> [Drawer]\nStack --> [Till]\n@enduml\n').diagram
    expect(linesOf(stack)).toEqual(['Till -> Drawer Association', 'Stack -> Till Association'])
    const state = readPlantUml('@startuml\nstate Open\nState --> Open\n@enduml\n').diagram
    expect(linesOf(state)).toEqual(['State -> Open Transition'])
  })
})
