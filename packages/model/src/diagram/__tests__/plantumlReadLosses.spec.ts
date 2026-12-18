import { describe, expect, it } from 'vitest'
import { readPlantUml } from '../plantumlRead'
import { boxesOf, linesOf, named } from './plantumlReadSummary'

// Nothing a PlantUML file says is dropped without a word: what Drillgram has a place for is kept,
// what it has none for is counted in the report (`left`).

describe('what a hidden line joins', () => {
  it('makes the states and classes a hidden line joins, and counts only the line', () => {
    const states = readPlantUml('@startuml\nstate Shop {\n  Open -[hidden]-> Closed\n}\n@enduml\n')
    expect(boxesOf(states.diagram)).toEqual(['Shop State', 'Open State in Shop', 'Closed State in Shop'])
    expect(states.left).toEqual(['1 hidden link'])

    const classes = readPlantUml('@startuml\nclass Crate\nCrate -[hidden]-> Shelf\n@enduml\n')
    expect(boxesOf(classes.diagram)).toEqual(['Crate Class', 'Shelf Class'])
    expect(linesOf(classes.diagram)).toEqual([])
    expect(classes.left).toEqual(['1 hidden link'])
  })
})

describe('what stands alone', () => {
  it('keeps an interface drawn as a lollipop that nothing is joined to', () => {
    const { diagram } = readPlantUml('@startuml\n[Till]\n() "Payments"\ninterface Audit\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Till Component', 'Payments Interface', 'Audit Interface'])
  })

  it('still names a lollipop on what provides it, with no box of its own', () => {
    const { diagram } = readPlantUml('@startuml\n() Payments\n[Till] -- Payments\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Till Component'])
    expect(named(diagram, 'Till').uml).toEqual({ metaclass: 'Component', provided: ['Payments'] })
  })
})

describe('what a file holds beyond its first diagram', () => {
  it('reads the first diagram and counts the others', () => {
    const { diagram, left } = readPlantUml('@startuml\nclass Crate\n@enduml\n\n@startuml\nclass Shelf\n@enduml\n@startuml\nA -> B\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Crate Class'])
    expect(left).toEqual(['2 further diagrams in the file, not read'])
  })
})

describe('modifiers of members', () => {
  it('keeps readOnly and query, and counts the modifiers UML data has no place for', () => {
    const { diagram, left } = readPlantUml(`@startuml
class Crate {
  items : Apple [*] {ordered, unique}
  code : String {id}
  label : String {readOnly}
  weight() : Grams {query}
  copy() : Crate {copy}
}
@enduml
`)
    expect(named(diagram, 'Crate').uml).toMatchObject({
      attributes: [
        { name: 'items', type: 'Apple', multiplicity: '*' },
        { name: 'code', type: 'String' },
        { name: 'label', type: 'String', isReadOnly: true },
      ],
      operations: [
        { name: 'weight', returnType: 'Grams', isQuery: true },
        { name: 'copy', returnType: 'Crate' },
      ],
    })
    expect(left).toEqual(['4 modifiers of members'])
  })
})

describe('an arrow of an activity', () => {
  it('counts the label of an arrow that no step follows', () => {
    const { left } = readPlantUml('@startuml\nstart\n:Sell;\n-> closing time;\n@enduml\n')
    expect(left).toEqual(['1 arrow label with no step after it'])
  })
})

describe('what a line means', () => {
  it('reads a title written with a colon as the title', () => {
    const { diagram } = readPlantUml('@startuml\ntitle: The orchard\nclass Crate\n@enduml\n')
    expect(diagram.title).toBe('The orchard')
    expect(boxesOf(diagram)).toEqual(['Crate Class'])
  })

  it('reads a line between plain boxes the way its arrow points, and says which lines had no arrow head', () => {
    const { diagram, left } = readPlantUml('@startuml\nrectangle Shop\nrectangle Till\nrectangle Shelf\nShop <-- Till : pays\nShop -- Shelf\nShop --> Till\n@enduml\n')
    expect(linesOf(diagram)).toEqual(['Till -> Shop - : pays', 'Shop -> Shelf -', 'Shop -> Till -'])
    expect(left).toEqual(['1 line without an arrow head, drawn with one'])
    const classes = readPlantUml('@startuml\nclass Crate\nclass Shelf\nCrate .. Shelf\n@enduml\n')
    expect(linesOf(classes.diagram)).toEqual(['Crate -> Shelf -'])
    expect(classes.left).toEqual(['1 line without an arrow head, drawn with one'])
  })

  it('splits the attributes of an entity from their marks and stereotypes, and counts those', () => {
    const { diagram, left } = readPlantUml(`@startuml
entity Crate {
  * id : number <<generated>>
  --
  * orchard_id : number <<FK>>
  label : text
}
class Ladder {
  «id» code : String
  <<key>> rungs : int
}
@enduml
`)
    expect(named(diagram, 'Crate').uml!.attributes).toEqual([
      { name: 'id', type: 'number' },
      { name: 'orchard_id', type: 'number' },
      { name: 'label', type: 'text' },
    ])
    expect(named(diagram, 'Ladder').uml!.attributes).toEqual([
      { name: 'code', type: 'String' },
      { name: 'rungs', type: 'int' },
    ])
    expect(left).toEqual(['2 marks of mandatory attributes', '4 stereotypes of members'])
  })
})
