import { describe, expect, it } from 'vitest'
import { readPlantUml } from '../plantumlRead'
import { plantumlFormat } from '../plantuml'
import { CHECKOUT, ORDERS, PLATFORM } from '../../uml/testing/xmiDiagrams'
import { ROOT_VIEW_ID, emptyWorkspace, ensureViewInside, importDiagram, openView } from '../workspace'
import { boxesOf, linesOf, named } from './plantumlReadSummary'

// PlantUML's use case, component and deployment diagrams (plantuml.com/use-case-diagram,
// /component-diagram, /deployment-diagram) read for the import, true to their input: actors, use
// cases, components with their ports and interfaces, nodes, artifacts and the boxes around them,
// each line as UML has it.

describe('a PlantUML use case diagram read', () => {
  const { diagram, left } = readPlantUml(`@startuml
left to right direction
skinparam packageStyle rectangle
actor Customer as C
actor "Bank clerk" as Clerk #Gold
:Admin: as A
actor/ Auditor
rectangle "Online Shop" {
  usecase "Place order" as (Place) #pink
  (Pay) as Pay
  (Browse)
  usecase Refund as "Ask for a refund"
}
C --> (Place)
C -- Browse
(Place) .> (Pay) : include
(Refund) .> Pay : <<extend>>
A --|> Clerk
Clerk -[#blue]-> (Pay) : approves
note right of C : Pays online
@enduml
`)

  it('reads the actors, the use cases in the system around them, and a note', () => {
    expect(diagram.notation).toBe('umlUseCase')
    expect(boxesOf(diagram)).toEqual([
      'Customer Actor',
      'Bank clerk Actor',
      'Admin Actor',
      'Auditor Actor',
      'Online Shop box',
      'Place order UseCase in Online Shop',
      'Pay UseCase in Online Shop',
      'Browse UseCase in Online Shop',
      'Ask for a refund UseCase in Online Shop',
      'Pays online note on Customer',
    ])
    expect(diagram.elements.map((element) => element.id)).toEqual(['C', 'Clerk', 'A', 'Auditor', 'Online_Shop', 'Place', 'Pay', 'Browse', 'Refund', 'note1'])
    expect(named(diagram, 'Customer')).toMatchObject({ kind: 'person', uml: { metaclass: 'Actor' } })
    expect(named(diagram, 'Bank clerk')).toMatchObject({ kind: 'person', fill: 'yellow' })
    expect(named(diagram, 'Place order')).toMatchObject({ kind: 'box', shape: 'circle', fill: 'pink', uml: { metaclass: 'UseCase' } })
  })

  it('reads each line as UML has it: an association, an include, an extend, a generalization', () => {
    expect(linesOf(diagram)).toEqual([
      'Customer -> Place order Association',
      'Customer -> Browse Association',
      'Place order -> Pay Include',
      'Ask for a refund -> Pay Extend',
      'Admin -> Bank clerk Generalization',
      'Bank clerk -> Pay Association : approves',
    ])
    expect(diagram.relationships[0]!.uml).toEqual({ metaclass: 'Association', target: { navigable: true } })
    expect(diagram.relationships[5]).toMatchObject({ colour: 'blue' })
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual(['the direction "left to right"', '1 skinparam', '1 business actor or use case, drawn as a plain one'])
  })
})

describe('a PlantUML component diagram read', () => {
  const { diagram, left } = readPlantUml(`@startuml
title Shop components
package "Front end" {
  [Web shop] as Web <<React>>
  component Admin #back:Gold;line:Orange
}
node "App server" {
  component [Order service] as Orders {
    port api
    portin events
  }
  database "Orders DB" as DB
}
cloud Payments
() "HTTP" as Http
interface IStock
Web --> Http
Http - Orders
Orders --( IStock
Orders ..> DB : reads
Web -[#red,dotted]-> Payments
Orders -0)- Web
[Mailer] --> Orders : <<use>>
note bottom of DB
  Backed up
  every night
end note
@enduml
`)

  it('reads components, their ports, the boxes around them, and keeps an interface drawn as a lollipop on what provides and requires it', () => {
    expect(diagram.notation).toBe('umlComponent')
    expect(boxesOf(diagram)).toEqual([
      'Front end Package',
      'Web shop Component in Front end',
      'Admin Component in Front end',
      'App server Node',
      'Order service Component in App server',
      'api Port on Order service',
      'events Port on Order service',
      'Orders DB box in App server',
      'Payments box',
      'IStock Interface',
      'Mailer Component',
      'Backed up note in App server on Orders DB',
    ])
    expect(named(diagram, 'Order service').uml).toEqual({ metaclass: 'Component', provided: ['HTTP'], required: ['IStock'] })
    expect(named(diagram, 'Web shop').uml).toEqual({ metaclass: 'Component', stereotypes: ['React'], required: ['HTTP'] })
    expect(named(diagram, 'Admin')).toMatchObject({ fill: 'yellow' })
    expect(named(diagram, 'App server')).toMatchObject({ kind: 'deploymentNode', shape: 'cube', uml: { metaclass: 'Node' } })
    expect(named(diagram, 'Orders DB')).toMatchObject({ shape: 'cylinder' })
    expect(named(diagram, 'Payments')).toMatchObject({ shape: 'cloud' })
    expect(named(diagram, 'Backed up')).toMatchObject({ description: 'Backed up\nevery night' })
  })

  it('puts a port on its component wherever that stands: brought in, it is a part of the component, not of the package around', () => {
    const { diagram, left } = readPlantUml('@startuml\ncomponent Buyer\npackage Sales {\n  Buyer --> orders\n  component Shop {\n    port orders\n  }\n  node Host {\n    component Depot {\n      portin stock\n    }\n  }\n  port gate\n}\nnote right of stock : Counted nightly\n@enduml\n')
    expect(left).toEqual([])
    expect(boxesOf(diagram)).toEqual(['Buyer Component', 'Sales Package', 'orders Port on Shop', 'Shop Component in Sales', 'Host Node in Sales', 'Depot Component in Host', 'stock Port on Depot', 'gate Port on Sales', 'Counted nightly note in Host on stock'])
    const workspace = openView(importDiagram(emptyWorkspace(), ROOT_VIEW_ID, diagram), ROOT_VIEW_ID)
    const within = Object.fromEntries(workspace.model.objects.map((object) => [object.id, object.parent]))
    expect(within).toMatchObject({ orders: 'Shop', stock: 'Depot', gate: 'Sales' })
    // Inside the package the port stands on the card of its component.
    const inside = ensureViewInside(workspace, 'Sales').views.find((view) => view.scope === 'Sales')!
    expect(inside.attached).toEqual({ orders: 'Shop' })
  })

  it('reads a dependency, a plain line with its colour and dots, a ball and socket as an assembly', () => {
    expect(linesOf(diagram)).toEqual([
      'Order service -> Orders DB Dependency : reads',
      'Web shop -> Payments -',
      'Web shop -> Order service Connector',
      'Mailer -> Order service Association : <<use>>',
    ])
    expect(diagram.relationships[1]).toMatchObject({ colour: 'red', line: 'dotted' })
    expect(diagram.relationships[2]!.uml).toEqual({ metaclass: 'Connector', kind: 'assembly' })
  })

  it('lists what it leaves out', () => {
    expect(left).toEqual(['1 box outline or text style'])
  })
})

describe('a PlantUML deployment diagram read', () => {
  it('reads nodes in nodes, execution environments, artifacts, a deployment, a manifestation and a communication path', () => {
    const { diagram, left } = readPlantUml(`@startuml
node "Web server" as web <<Ubuntu>> {
  node "JVM" <<executionEnvironment>> as jvm {
    artifact "shop.war" as war
  }
}
node "DB server" as db
database Postgres
artifact "schema.sql" as schema
war ..> jvm : <<deploy>>
schema ..> Postgres : <<manifest>>
web "1" -- "*" db : JDBC
web --> Postgres
@enduml
`)
    expect(diagram).toMatchObject({ notation: 'umlDeployment', level: 'deployment' })
    expect(boxesOf(diagram)).toEqual([
      'Web server Node',
      'JVM ExecutionEnvironment in Web server',
      'shop.war Artifact in JVM',
      'DB server Node',
      'Postgres box',
      'schema.sql Artifact',
    ])
    expect(named(diagram, 'Web server')).toMatchObject({ kind: 'deploymentNode', shape: 'cube', uml: { metaclass: 'Node', stereotypes: ['Ubuntu'] } })
    expect(linesOf(diagram)).toEqual(['shop.war -> JVM Deployment', 'schema.sql -> Postgres Manifestation', 'Web server -> DB server CommunicationPath : JDBC', 'Web server -> Postgres -'])
    expect(diagram.relationships[2]!.uml).toEqual({ metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: '*' } })
    expect(left).toEqual([])
  })

  it('reads a box with no UML as a plain box, and a diagram of such boxes in no notation', () => {
    const { diagram } = readPlantUml('@startuml\nrectangle Web\ncloud Internet\nWeb --> Internet : calls\n@enduml\n')
    expect(diagram.notation).toBeUndefined()
    expect(linesOf(diagram)).toEqual(['Web -> Internet - : calls'])
  })

  it('refuses a block that is not closed, on its line', () => {
    expect(() => readPlantUml('@startuml\nnode A {\n  node B\n@enduml\n')).toThrow(expect.objectContaining({ line: 2 }))
  })
})

describe('use case, component and deployment diagrams the PlantUML export wrote, read back', () => {
  const back = (diagram: typeof CHECKOUT) => readPlantUml(plantumlFormat.serialize(diagram))

  it('gives back the actors, the use cases in their subject, the include and the extend', () => {
    const { diagram, left } = back(CHECKOUT)
    expect(diagram.notation).toBe('umlUseCase')
    expect(boxesOf(diagram)).toEqual(['Clerk Actor', 'Shop box', 'Pay UseCase in Shop', 'Apply voucher UseCase in Shop', 'Log in UseCase in Shop'])
    expect(linesOf(diagram)).toEqual(['Clerk -> Pay Association', 'Pay -> Log in Include', 'Apply voucher -> Pay Extend : with a voucher'])
    expect(diagram.relationships[2]!.uml).toEqual({ metaclass: 'Extend', extensionPoint: 'Discount' })
    expect(left).toEqual(['the direction "left to right"'])
  })

  it('gives back a composite structure: the ports on their boxes, the parts with their types, the connectors, the interfaces provided and required', () => {
    const { diagram } = back(ORDERS)
    expect(boxesOf(diagram)).toEqual([
      'Billing Component',
      'bill Port on Billing',
      'Orders Component',
      'web Port on Orders',
      'engine Property in Orders',
      'shaft Port on engine',
      'store Property in Orders',
    ])
    expect(named(diagram, 'web').uml).toEqual({ metaclass: 'Port', type: 'Http', provided: ['IOrders'] })
    expect(named(diagram, 'engine').uml).toEqual({ metaclass: 'Property', type: 'Engine', multiplicity: '2' })
    expect(named(diagram, 'Billing').uml).toEqual({ metaclass: 'Component', required: ['IOrders'] })
    expect(linesOf(diagram)).toEqual(['web -> engine Connector', 'web -> shaft Connector', 'engine -> store Connector : stores', 'bill -> web Connector'])
    expect(diagram.relationships.map((r) => r.uml?.kind)).toEqual(['delegation', 'delegation', 'assembly', undefined])
  })

  it('gives back a deployment: nodes, an execution environment, an artifact, its deployment and manifestation, a communication path', () => {
    const { diagram } = back(PLATFORM)
    expect(boxesOf(diagram)).toEqual(['Server Node', 'JVM ExecutionEnvironment', 'Database Node', 'shop.jar Artifact', 'Customer box', 'Order box', 'ann box', 'order1 box'])
    expect(linesOf(diagram)).toEqual(['shop.jar -> Order Manifestation', 'shop.jar -> JVM Deployment', 'Server -> Database CommunicationPath : JDBC', 'Customer -> Order - : places', 'ann -> order1 - : places'])
  })
})

describe('more of what PlantUML writes in a use case, component or deployment diagram', () => {
  it('reads a cloud and a rectangle with no name around what they hold', () => {
    const { diagram, left } = readPlantUml('@startuml\ncloud {\n  node Oven\n}\nrectangle {\n  node Mixer\n}\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['cloud box', 'Oven Node in cloud', 'rectangle box', 'Mixer Node in rectangle'])
    expect(left).toEqual(['2 boxes without a name, named by their keyword'])
  })

  it('reads an interface written as a lollipop at an end of a line', () => {
    const { diagram } = readPlantUml('@startuml\n() "Payments" --> [Till]\n[Till] ..> () Audit : use\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Payments Interface', 'Till Component', 'Audit Interface'])
    expect(linesOf(diagram)).toEqual(['Payments -> Till Association', 'Till -> Audit Dependency : use'])
  })

  it('reads a name declared with its alias alone, and one given a stereotype alone', () => {
    const { diagram, left } = readPlantUml('@startuml\n"Bakery owner" as Owner\n"Bake bread" as (Bake)\nBaker << Human >>\nOwner --> (Bake)\nBaker --> (Bake)\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Bakery owner Actor', 'Bake bread UseCase', 'Baker Actor'])
    expect(named(diagram, 'Baker').uml).toEqual({ metaclass: 'Actor', stereotypes: ['Human'] })
    expect(linesOf(diagram)).toEqual(['Bakery owner -> Bake bread Association', 'Baker -> Bake bread Association'])
    expect(left).toEqual([])
  })

  it('reads a class among nodes, with its members, where mixing is allowed', () => {
    const { diagram } = readPlantUml('@startuml\nallowmixing\nnode Bakery\nclass Loaf {\n  +weight : int\n  bake() : void\n}\nBakery --> Loaf\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Bakery Node', 'Loaf Class'])
    expect(named(diagram, 'Loaf').uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'weight', type: 'int', visibility: 'public' }], operations: [{ name: 'bake', returnType: 'void' }] })
  })

  it('reads a name in quotes that runs over two lines', () => {
    const { diagram } = readPlantUml('@startuml\nusecase UC1 as "Bake the\nbread at night"\n:Baker: --> UC1\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Bake the bread at night UseCase', 'Baker Actor'])
  })

  it('reads a business actor and a business use case as plain ones, and says so', () => {
    const { diagram, left } = readPlantUml('@startuml\n:Baker:/\n(Bake)/\nactor/ Miller\nBaker --> (Bake)\n@enduml\n')
    expect(boxesOf(diagram)).toEqual(['Baker Actor', 'Bake UseCase', 'Miller Actor'])
    expect(left).toEqual(['3 business actors and use cases, drawn as plain ones'])
  })
})

describe('a state diagram in a frame', () => {
  it('reads a frame around states as a box that holds them', () => {
    const { diagram } = readPlantUml('@startuml\nframe Bakery {\n  state Open\n}\nstate Closed\nOpen --> Closed\n@enduml\n')
    expect(diagram.notation).toBe('umlState')
    expect(boxesOf(diagram)).toEqual(['Bakery box', 'Open State in Bakery', 'Closed State'])
    expect(linesOf(diagram)).toEqual(['Open -> Closed Transition'])
  })
})
