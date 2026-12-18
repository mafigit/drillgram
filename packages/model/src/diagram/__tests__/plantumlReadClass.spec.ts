import { describe, expect, it } from 'vitest'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import type { Diagram } from '../model'
import { RULES, ACCOUNTS, SALES } from '../../uml/testing/xmiDiagrams'
import { boxesOf, linesOf, named } from './plantumlReadSummary'

// A PlantUML class diagram (plantuml.com/class-diagram) read for the import, true to its input:
// its classifiers with their members, packages around what they hold, every kind of relationship
// with its ends, colours, dashes and notes; an object diagram and a package diagram alike.

/** A library's domain as a team might sketch it by hand, in PlantUML's own ways of writing. */
const LIBRARY = `@startuml
' A library's domain
title Library
skinparam classAttributeIconSize 0
hide empty members

package "Catalogue" as cat #LightBlue {
  abstract class Item <<entity>> {
    -id : UUID
    #title : String
    +{abstract} loanPeriod() : int
    {static} +count : int
  }
  class Book extends Item {
    +isbn : String [0..1]
    -- loans --
    +lend(to : Member) : Loan {query}
  }
  class "DVD Disc" as Dvd #pink
  interface Loanable<T> {
    +lend(to : Member) : Loan
  }
  enum Genre {
    FICTION
    SCIENCE
  }
}
class Member {
  String name
  int age()
}
annotation Audited
entity Loan
Item <|-- Dvd
Book ..|> Loanable
Member "1" *-- "0..*" Loan : holds >
Loan o-- "1" Item
Member --> Genre : likes
Member ..> Audited
Loan -[#red,dashed]-> Book : late
Member -[hidden]- Loan
note right of Member : Pays fees\\nat the desk
note "Kept for 7 years" as N1 #LightGreen
N1 .. Loan
@enduml
`

describe('a PlantUML class diagram read', () => {
  const { diagram, left } = readPlantUml(LIBRARY)

  it('reads the boxes, a package around what it holds, and the notes', () => {
    expect(diagram.notation).toBe('umlClass')
    expect(diagram.title).toBe('Library')
    expect(boxesOf(diagram)).toEqual([
      'Catalogue Package',
      'Item Class in Catalogue',
      'Book Class in Catalogue',
      'DVD Disc Class in Catalogue',
      'Loanable<T> Interface in Catalogue',
      'Genre Enumeration in Catalogue',
      'Member Class',
      'Audited Class',
      'Loan Class',
      'Pays fees note on Member',
      'Kept for 7 years note on Loan',
    ])
  })

  it('keeps the ids the file gives where they are ids', () => {
    expect(diagram.elements.map((element) => element.id)).toEqual(['cat', 'Item', 'Book', 'Dvd', 'Loanable', 'Genre', 'Member', 'Audited', 'Loan', 'note1', 'N1'])
  })

  it("reads each classifier's metaclass, stereotypes and members, PlantUML's way and Java's", () => {
    expect(named(diagram, 'Catalogue')).toMatchObject({ shape: 'folder', fill: 'blue', uml: { metaclass: 'Package' } })
    expect(named(diagram, 'Item').uml).toEqual({
      metaclass: 'Class',
      isAbstract: true,
      stereotypes: ['entity'],
      attributes: [
        { name: 'id', type: 'UUID', visibility: 'private' },
        { name: 'title', type: 'String', visibility: 'protected' },
        { name: 'count', type: 'int', visibility: 'public', isStatic: true },
      ],
      operations: [{ name: 'loanPeriod', returnType: 'int', visibility: 'public', isAbstract: true }],
    })
    expect(named(diagram, 'Book').uml).toEqual({
      metaclass: 'Class',
      attributes: [{ name: 'isbn', type: 'String', visibility: 'public', multiplicity: '0..1' }],
      operations: [{ name: 'lend', parameters: [{ name: 'to', type: 'Member' }], returnType: 'Loan', visibility: 'public', isQuery: true }],
    })
    expect(named(diagram, 'DVD Disc')).toMatchObject({ id: 'Dvd', fill: 'pink', uml: { metaclass: 'Class' } })
    expect(named(diagram, 'Loanable<T>')).toMatchObject({ id: 'Loanable', uml: { metaclass: 'Interface' } })
    expect(named(diagram, 'Genre').uml).toEqual({ metaclass: 'Enumeration', literals: ['FICTION', 'SCIENCE'] })
    expect(named(diagram, 'Member').uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'name', type: 'String' }], operations: [{ name: 'age', returnType: 'int' }] })
    expect(named(diagram, 'Audited').uml).toEqual({ metaclass: 'Class', stereotypes: ['annotation'] })
    expect(named(diagram, 'Loan').uml).toEqual({ metaclass: 'Class', stereotypes: ['entity'] })
  })

  it('reads every relationship with its ends, its label, its colour and its dashes', () => {
    expect(linesOf(diagram)).toEqual([
      'Book -> Item Generalization',
      'DVD Disc -> Item Generalization',
      'Book -> Loanable<T> Realization',
      'Member -> Loan Association : holds',
      'Loan -> Item Association',
      'Member -> Genre Association : likes',
      'Member -> Audited Dependency',
      'Loan -> Book Association : late',
    ])
    const [, , , holds, part, likes, , late] = diagram.relationships
    expect(holds!.uml).toEqual({ metaclass: 'Association', source: { multiplicity: '1', aggregation: 'composite' }, target: { multiplicity: '0..*' } })
    expect(part!.uml).toEqual({ metaclass: 'Association', source: { aggregation: 'shared' }, target: { multiplicity: '1' } })
    expect(likes!.uml).toEqual({ metaclass: 'Association', target: { navigable: true } })
    expect(late).toMatchObject({ colour: 'red', line: 'dashed' })
  })

  it('makes each note a sticky note on the box it is on, with its colour', () => {
    expect(named(diagram, 'Pays fees')).toMatchObject({ shape: 'stickyNote', description: 'Pays fees\nat the desk', attachedTo: 'Member' })
    expect(named(diagram, 'Kept for 7 years')).toMatchObject({ shape: 'stickyNote', description: 'Kept for 7 years', attachedTo: 'Loan', fill: 'green' })
  })

  it('lists what it leaves out, each counted', () => {
    expect(left).toEqual(['1 skinparam', '1 hide or show command', '1 compartment title', '1 hidden link'])
  })
})

describe('more of a class diagram', () => {
  it('reads the ends of entity relations, a lollipop, links of members, nested packages by the dots of a name', () => {
    const { diagram, left } = readPlantUml(`@startuml
entity Customer
entity Order
Customer ||--o{ Order : places
Order }|--|| Customer
class Shop
Shop -() Payable
Customer::id --> Order::customerId
class net.shop.Cart
@enduml
`)
    expect(diagram.relationships[0]!.uml).toEqual({ metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '0..*' } })
    expect(diagram.relationships[1]!.uml).toEqual({ metaclass: 'Association', source: { multiplicity: '1..*' }, target: { multiplicity: '1' } })
    expect(named(diagram, 'Shop').uml).toEqual({ metaclass: 'Class', provided: ['Payable'] })
    expect(linesOf(diagram)).toEqual(['Customer -> Order Association : places', 'Order -> Customer Association', 'Customer -> Order Association'])
    expect(diagram.elements.some((element) => element.name === 'Payable')).toBe(false)
    expect(boxesOf(diagram).slice(-3)).toEqual(['net Package', 'shop Package in net', 'Cart Class in shop'])
    expect(left).toEqual(['1 member a line was drawn to, the line drawn to its class'])
  })

  it('reads the keyword of a line as UML has it: an import, an access, a merge, an include', () => {
    const { diagram } = readPlantUml(`@startuml
package A {
}
package B {
}
A ..> B : <<import>>
A ..> B : <<access>>
A ..> B : <<merge>> later
A .> B : <<use>>
@enduml
`)
    expect(diagram.notation).toBe('umlPackage')
    expect(diagram.relationships.map((r) => r.uml)).toEqual([
      { metaclass: 'PackageImport' },
      { metaclass: 'PackageImport', visibility: 'private' },
      { metaclass: 'PackageMerge' },
      { metaclass: 'Dependency' },
    ])
    expect(diagram.relationships.map((r) => r.label)).toEqual([undefined, undefined, 'later', '<<use>>'])
  })

  it('reads members written outside their class, and separators with no title', () => {
    const { diagram, left } = readPlantUml('@startuml\nclass Order\nOrder : +total : int\nOrder : +pay()\nclass Line {\n  qty : int\n  ..\n  price()\n}\n@enduml\n')
    expect(named(diagram, 'Order').uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'total', type: 'int', visibility: 'public' }], operations: [{ name: 'pay', visibility: 'public' }] })
    expect(named(diagram, 'Line').uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'qty', type: 'int' }], operations: [{ name: 'price' }] })
    expect(left).toEqual([])
  })

  it('keeps a member it cannot read as an attribute named by its text', () => {
    const { diagram } = readPlantUml('@startuml\nclass Order {\n  {field} weird member(?)\n}\n@enduml\n')
    expect(named(diagram, 'Order').uml?.attributes).toEqual([{ name: 'weird member(?)' }])
  })
})

describe('an object diagram read', () => {
  it('reads objects with their class and slots, a map, and a link between objects', () => {
    const { diagram } = readPlantUml(`@startuml
object "alice : Member" as alice #Khaki
object book1 {
  isbn = "978-0"
  pages = 320
}
map "loans : Map" as loans {
  first => book1
}
alice --> book1 : borrows
@enduml
`)
    expect(diagram.notation).toBe('umlObject')
    expect(boxesOf(diagram)).toEqual(['alice InstanceSpecification', 'book1 InstanceSpecification', 'loans InstanceSpecification'])
    expect(named(diagram, 'alice')).toMatchObject({ fill: 'yellow', uml: { metaclass: 'InstanceSpecification', classifier: 'Member' } })
    expect(named(diagram, 'book1').uml).toEqual({ metaclass: 'InstanceSpecification', slots: [{ feature: 'isbn', value: '"978-0"' }, { feature: 'pages', value: '320' }] })
    expect(named(diagram, 'loans').uml).toEqual({ metaclass: 'InstanceSpecification', classifier: 'Map', slots: [{ feature: 'first', value: 'book1' }] })
    expect(diagram.relationships).toEqual([{ from: 'alice', to: 'book1', uml: { metaclass: 'Link', association: 'borrows', target: { navigable: true } } }])
  })
})

/** The class diagram of J89, as the writer's tests have it (diagram/__tests__/plantuml.spec.ts). */
const SHOP: Diagram = {
  level: 'context',
  title: 'Overview',
  notation: 'umlClass',
  elements: [
    { id: 'Party', kind: 'box', name: 'Party', uml: { metaclass: 'Class', isAbstract: true, attributes: [{ name: 'name', type: 'String', visibility: 'public' }] } },
    { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String', visibility: 'private' }] } },
    {
      id: 'Order',
      kind: 'box',
      name: 'Order',
      uml: {
        metaclass: 'Class',
        attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }, { name: 'total', type: 'Money', visibility: 'public', multiplicity: '0..1' }],
        operations: [{ name: 'place', returnType: 'Boolean', visibility: 'public' }, { name: 'count', returnType: 'int', isStatic: true }],
      },
    },
    { id: 'Status', kind: 'box', name: 'Order Status', uml: { metaclass: 'Enumeration', literals: ['OPEN', 'PAID'], attributes: [{ name: 'cm', type: 'int' }] } },
    { id: 'Payable', kind: 'box', name: 'Payable', uml: { metaclass: 'Interface', stereotypes: ['remote'], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Money' }], isAbstract: true }] } },
    { id: 'Money', kind: 'box', name: 'Money', uml: { metaclass: 'DataType', attributes: [{ name: 'amount', type: 'Decimal', isReadOnly: true }] } },
  ],
  relationships: [
    { from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } },
    { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1', navigable: false }, target: { multiplicity: '1..*', role: 'orders', navigable: true } } },
    { from: 'Order', to: 'Status', uml: { metaclass: 'Association', source: { aggregation: 'composite' }, target: { navigable: true } } },
    { from: 'Order', to: 'Payable', uml: { metaclass: 'Realization' } },
    { from: 'Customer', to: 'Payable', label: 'pays with', technology: 'HTTPS', uml: { metaclass: 'Dependency' } },
  ],
}

describe('a class diagram the PlantUML export wrote, read back', () => {
  const back = (diagram: Diagram) => readPlantUml(plantumlFormat.serialize(diagram))

  it('gives back the classifiers, their members and the relationships with their ends', () => {
    const { diagram, left } = back(SHOP)
    expect(diagram.title).toBe('Overview')
    expect(diagram.notation).toBe('umlClass')
    expect(diagram.elements.map(({ id, name, uml }) => ({ id, name, uml }))).toEqual(SHOP.elements.map(({ id, name, uml }) => ({ id, name, uml })))
    expect(diagram.relationships).toEqual(SHOP.relationships)
    // What the export writes so that PlantUML draws a class as UML does.
    expect(left).toEqual(['1 hide or show command', '1 skinparam'])
  })

  it('gives back a constraint stuck on a class, one on its own and one on a relationship', () => {
    const rules = back(RULES).diagram
    expect(boxesOf(rules)).toEqual(['Person Class', 'adult Constraint on Person', 'p1 Class', 'context Person inv: self.age < 200 Constraint'])
    expect(named(rules, 'adult').uml).toEqual({ metaclass: 'Constraint', specification: 'inv adult: self.age >= 0' })
    const accounts = back(ACCOUNTS).diagram
    expect(boxesOf(accounts)).toEqual(['Account Class', 'Person Class', 'enough Constraint on Account', 'many Constraint'])
    expect(accounts.relationships).toEqual([{ ...ACCOUNTS.relationships[0], constraints: ['many'] }])
  })

  it('gives back a package diagram: the packages, what stands in them, an access and a merge', () => {
    const { diagram } = back(SALES)
    expect(diagram.notation).toBe('umlPackage')
    expect(boxesOf(diagram)).toEqual(['Util Package', 'Sales Package', 'Order Class in Sales', 'Billing Package in Sales', 'Invoice Class in Sales'])
    expect(linesOf(diagram)).toEqual(['Billing -> Util PackageImport', 'Billing -> Util PackageMerge : merges'])
  })
})

describe('more of what PlantUML writes in a class diagram', () => {
  it("reads a line's style after its end, also in a state and a deployment diagram", () => {
    const classes = readPlantUml('@startuml\nclass Crate\nclass Shelf\nCrate --> Shelf #red;line.dashed : stands on\n@enduml\n').diagram
    expect(classes.relationships[0]).toMatchObject({ label: 'stands on', colour: 'red', line: 'dashed', uml: { metaclass: 'Association' } })
    const states = readPlantUml('@startuml\nstate Open\nstate Closed\nOpen --> Closed #red : evening\n@enduml\n').diagram
    expect(states.relationships[0]).toMatchObject({ label: 'evening', colour: 'red' })
    const nodes = readPlantUml('@startuml\nnode Bakery\nnode Mill\nBakery --> Mill #blue;line.dotted : orders\n@enduml\n').diagram
    expect(nodes.relationships[0]).toMatchObject({ label: 'orders', colour: 'blue', line: 'dotted' })
  })

  it('reads a bold line of equals signs and a dotted line of tildes', () => {
    const bold = readPlantUml('@startuml\nclass Crate\nclass Shelf\nCrate ==> Shelf\nCrate =right=> Shelf\n@enduml\n')
    expect(linesOf(bold.diagram)).toEqual(['Crate -> Shelf Association', 'Crate -> Shelf Association'])
    expect(bold.left).toEqual(['2 bold lines'])
    const tilde = readPlantUml('@startuml\nnode Bakery\nnode Mill\nBakery ~~ Mill : radio\n@enduml\n').diagram
    expect(tilde.relationships[0]).toMatchObject({ label: 'radio', line: 'dotted', uml: { metaclass: 'CommunicationPath' } })
  })

  it('reads an association class, a qualifier and a diamond, each with what it leaves out', () => {
    const { diagram, left } = readPlantUml(`@startuml
class Buyer
class Apple
(Buyer, Apple) .. Purchase
Orchard [row] -- Tree
<> sale
Buyer -- sale
@enduml
`)
    expect(linesOf(diagram)).toEqual(['Buyer -> Apple Association', 'Orchard -> Tree Association', 'Buyer -> sale Association'])
    expect(boxesOf(diagram)).toEqual(['Buyer Class', 'Apple Class', 'Purchase Class', 'Orchard Class', 'Tree Class', 'sale box'])
    expect(named(diagram, 'sale').shape).toBe('diamond')
    expect(left).toEqual(['1 association class, drawn as a class beside its association', '1 qualifier of an association end'])
  })

  it('reads an enumeration and a class with their members on one line, and a link to a web page', () => {
    const { diagram, left } = readPlantUml('@startuml\nenum Size { SMALL, MEDIUM, LARGE }\nclass Crate [[https://example.org/crate]] { +weight : int }\n@enduml\n')
    expect(named(diagram, 'Size').uml).toEqual({ metaclass: 'Enumeration', literals: ['SMALL', 'MEDIUM', 'LARGE'] })
    expect(named(diagram, 'Crate').uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'weight', type: 'int', visibility: 'public' }] })
    expect(left).toEqual(['1 link to a web page'])
  })
})
