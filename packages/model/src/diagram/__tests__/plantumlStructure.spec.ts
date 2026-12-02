import { describe, expect, it } from 'vitest'
import { plantumlFormat, plantumlWrites } from '../../index'
import type { Diagram } from '../../index'

// UML 9/15 (J110): the deployment, package and object diagrams in PlantUML, written only. Each
// text here was checked once with PlantUML 1.2025.4 itself.

const DEPLOYMENT: Diagram = {
  level: 'deployment',
  title: 'Deployment: App server',
  notation: 'umlDeployment',
  elements: [
    { id: 'JVM', kind: 'deploymentNode', shape: 'cube', name: 'JVM', uml: { metaclass: 'ExecutionEnvironment' } },
    { id: 'shopjar', kind: 'box', name: 'shop.jar', description: 'Built nightly', uml: { metaclass: 'Artifact', stereotypes: ['executable'] } },
    { id: 'DBserver', kind: 'deploymentNode', shape: 'cube', name: 'DB server', technology: 'Ubuntu', uml: { metaclass: 'Node' } },
    { id: 'Orders', kind: 'component', name: 'Orders' },
    { id: 'Edge', kind: 'deploymentNode', name: 'Edge' },
    { id: 'Customer', kind: 'person', name: 'Customer' },
    { id: 'Notes', kind: 'box', name: 'Notes' },
  ],
  relationships: [
    { from: 'shopjar', to: 'Orders', uml: { metaclass: 'Manifestation' } },
    { from: 'shopjar', to: 'JVM', uml: { metaclass: 'Deployment' } },
    { from: 'Appserver', to: 'DBserver', label: 'JDBC', uml: { metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: '1..*' } } },
    { from: 'Customer', to: 'Edge', label: 'Visits', technology: 'HTTPS' },
  ],
  boundary: { id: 'Appserver', kind: 'container', name: 'App server', members: ['JVM', 'shopjar'] },
}

const DEPLOYMENT_TEXT = `@startuml
title Deployment: App server
node "DB server" as DBserver
component Orders
node Edge
actor Customer
rectangle Notes
node "App server" as Appserver {
  node JVM <<executionEnvironment>>
  artifact "shop.jar" as shopjar <<executable>>
}
note bottom of shopjar : Built nightly
shopjar ..> Orders : <<manifest>>
shopjar ..> JVM : <<deploy>>
Appserver "1" -- "1..*" DBserver : JDBC
Customer --> Edge : Visits [HTTPS]
@enduml
`

const PACKAGES: Diagram = {
  level: 'context',
  notation: 'umlPackage',
  elements: [
    { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Integer', visibility: 'public' }] } },
    { id: 'Billing', kind: 'box', shape: 'folder', name: 'Billing', uml: { metaclass: 'Package' } },
    { id: 'Sharedkernel', kind: 'box', shape: 'folder', name: 'Shared kernel', uml: { metaclass: 'Package', stereotypes: ['framework'] } },
  ],
  relationships: [
    { from: 'Sales', to: 'Billing', uml: { metaclass: 'PackageImport' } },
    { from: 'Billing', to: 'Sharedkernel', uml: { metaclass: 'PackageImport', visibility: 'private' } },
    { from: 'Billing', to: 'Sharedkernel', uml: { metaclass: 'PackageMerge' } },
    { from: 'Order', to: 'Billing', uml: { metaclass: 'Dependency' } },
  ],
  boundary: { id: 'Sales', kind: 'container', name: 'Sales', members: ['Order'] },
}

const PACKAGES_TEXT = `@startuml
hide circle
skinparam classAttributeIconSize 0
package Billing {
}
package "Shared kernel" as Sharedkernel <<framework>> {
}
package Sales {
  class Order {
    +total: Integer
  }
}
Sales ..> Billing : <<import>>
Billing ..> Sharedkernel : <<access>>
Billing ..> Sharedkernel : <<merge>>
Order ..> Billing
@enduml
`

const OBJECTS: Diagram = {
  level: 'context',
  notation: 'umlObject',
  elements: [
    { id: 'order1', kind: 'box', name: 'order1', uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42' }, { feature: 'lines' }] } },
    { id: 'ann', kind: 'box', name: 'ann', description: 'A regular', uml: { metaclass: 'InstanceSpecification', classifier: 'Customer' } },
    { id: 'anon', kind: 'box', name: 'anonymous', uml: { metaclass: 'InstanceSpecification' } },
    { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Integer' }] } },
  ],
  relationships: [
    { from: 'ann', to: 'order1', uml: { metaclass: 'Link', association: 'places', target: { role: 'orders' } } },
    { from: 'order1', to: 'Order', label: 'instance of', uml: { metaclass: 'Dependency' } },
  ],
}

const OBJECTS_TEXT = `@startuml
hide circle
skinparam classAttributeIconSize 0
object "order1 : Order" as order1 {
  total = 42
  lines
}
object "ann : Customer" as ann
note bottom of ann : A regular
object "anonymous" as anon
class Order {
  total: Integer
}
ann -- "orders" order1 : places
order1 ..> Order : instance of
@enduml
`

describe('PlantUML of the deployment, package and object diagrams (J110)', () => {
  it('writes a deployment diagram: nodes, execution environments, artifacts, what is deployed in the opened node', () => {
    expect(plantumlWrites('umlDeployment')).toBe(true)
    expect(plantumlFormat.serialize(DEPLOYMENT)).toBe(DEPLOYMENT_TEXT)
  })

  it('writes a package diagram: each package a folder, the opened one around what it holds, «import», «access» and «merge»', () => {
    expect(plantumlWrites('umlPackage')).toBe(true)
    expect(plantumlFormat.serialize(PACKAGES)).toBe(PACKAGES_TEXT)
  })

  it('writes an object diagram: each object `name : Class` with its slots, a link with its association', () => {
    expect(plantumlWrites('umlObject')).toBe(true)
    expect(plantumlFormat.serialize(OBJECTS)).toBe(OBJECTS_TEXT)
  })
})
