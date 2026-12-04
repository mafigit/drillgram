import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, checkWorkspace, connect, emptyWorkspace } from '../../index'
import type { UmlElement, Workspace } from '../../index'

// The hints of a profile (UML 15/15): a stereotype applied where it does not belong, a tagged value
// that does not fit its tag. Said, never refused, as UML's other rules (UML 2/15).

const L = ROOT_VIEW_ID

/** «Entity» extends Class, with tags `table: String` and `rows: Integer`, in the profile Persistence. */
function persistence(): Workspace {
  return applyEvent(emptyWorkspace(), {
    type: 'stereotypeDefined',
    profile: 'Persistence',
    stereotype: 'Entity',
    extends: ['Class'],
    tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }],
  })
}

/** The same profile, applied nowhere. */
function notApplied(): Workspace {
  const ws = persistence()
  const profile = ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!
  return applyEvent(ws, { type: 'objectEdited', object: profile.id, name: profile.name, details: { uml: { metaclass: 'Profile' } } })
}

const withBox = (ws: Workspace, name: string, uml: UmlElement) => addObject(ws, L, 'box', name, { uml })
/** Which of the profile's rules spoke about what, and what they said. */
const spoken = (ws: Workspace) =>
  checkWorkspace(ws).filter((hint) => hint.rule.startsWith('uml.stereotype') || hint.rule.startsWith('uml.tagged') || hint.rule.startsWith('uml.profile')).map((hint) => `${hint.rule} ${hint.element.id}: ${hint.message}`)

describe('the hints of a profile', () => {
  it('have nothing to say about a class with its stereotype and fitting values, nor about a free stereotype', () => {
    const ws = withBox(withBox(persistence(), 'Order', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders', rows: '12' } } }), 'Api', { metaclass: 'Interface', stereotypes: ['remote'] })
    expect(spoken(ws)).toEqual([])
  })

  it('say when a stereotype is applied to a box of a metaclass it does not extend', () => {
    const ws = withBox(persistence(), 'Payable', { metaclass: 'Interface', stereotypes: ['Entity'] })
    expect(spoken(ws)).toEqual([
      "uml.stereotype-metaclass Payable: Interface 'Payable' has the stereotype «Entity», which extends Class only: UML applies a stereotype to an instance of a metaclass it extends",
    ])
  })

  it('take a metaclass that specializes the one extended: a stereotype of Classifier fits an interface', () => {
    const ws = applyEvent(persistence(), { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Entity', extends: ['Classifier'] })
    expect(spoken(withBox(ws, 'Payable', { metaclass: 'Interface', stereotypes: ['Entity'] }))).toEqual([])
  })

  it('have nothing to say about a stereotype on a box of the later diagrams whose metaclass it extends, or a general of it', () => {
    let ws = persistence()
    const define = (stereotype: string, metaclass: string) => {
      ws = applyEvent(ws, { type: 'stereotypeDefined', profile: 'Persistence', stereotype, extends: [metaclass] })
    }
    define('Service', 'Component')
    define('Server', 'Node')
    define('Endpoint', 'Property')
    define('Bundle', 'Artifact')
    define('Sample', 'InstanceSpecification')
    define('Layer', 'Package')
    // «Entity» extends Class: a component is a class too.
    ws = withBox(ws, 'Orders', { metaclass: 'Component', stereotypes: ['Entity', 'Service'] })
    ws = withBox(ws, 'JVM', { metaclass: 'ExecutionEnvironment', stereotypes: ['Server'] })
    ws = withBox(ws, 'api', { metaclass: 'Port', stereotypes: ['Endpoint'] })
    ws = withBox(ws, 'engine', { metaclass: 'Property', stereotypes: ['Endpoint'] })
    ws = withBox(ws, 'shop.jar', { metaclass: 'Artifact', stereotypes: ['Bundle'] })
    ws = withBox(ws, 'order1', { metaclass: 'InstanceSpecification', stereotypes: ['Sample'] })
    ws = withBox(ws, 'Sales', { metaclass: 'Package', stereotypes: ['Layer'] })
    expect(spoken(ws)).toEqual([])
  })

  it('still say when a stereotype of a later diagram is applied where it does not fit: a node is no component', () => {
    const ws = applyEvent(persistence(), { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Service', extends: ['Component'] })
    const box = withBox(ws, 'Server', { metaclass: 'Node', stereotypes: ['Service'] })
    expect(spoken(box)).toEqual([
      "uml.stereotype-metaclass Server: Node 'Server' has the stereotype «Service», which extends Component only: UML applies a stereotype to an instance of a metaclass it extends",
    ])
  })

  it('name a box by its metaclass as the palette and UML\'s other hints do: an object, a part, an inline interaction', () => {
    // «Layer» extends Package, which none of them is (an interaction is a class, so «Entity» would fit it).
    let ws = applyEvent(persistence(), { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Layer', extends: ['Package'] })
    ws = withBox(ws, 'order1', { metaclass: 'InstanceSpecification', stereotypes: ['Layer'] })
    ws = withBox(ws, 'engine', { metaclass: 'Property', stereotypes: ['Layer'] })
    ws = withBox(ws, 'Refund', { metaclass: 'Interaction', stereotypes: ['Layer'] })
    const only = 'which extends Package only: UML applies a stereotype to an instance of a metaclass it extends'
    expect(spoken(ws)).toEqual([
      `uml.stereotype-metaclass order1: Object 'order1' has the stereotype «Layer», ${only}`,
      `uml.stereotype-metaclass engine: Part 'engine' has the stereotype «Layer», ${only}`,
      `uml.stereotype-metaclass Refund: Inline Interaction 'Refund' has the stereotype «Layer», ${only}`,
    ])
  })

  it('say when a tagged value does not fit the type of its tag, or names no tag of the stereotype', () => {
    const ws = withBox(persistence(), 'Order', { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { rows: 'many', colour: 'red' } } })
    expect(spoken(ws)).toEqual([
      "uml.tagged-value Order: Class 'Order' says rows = many for «Entity», which is no Integer",
      "uml.tagged-value Order: Class 'Order' says colour = red for «Entity», which has no tag colour",
    ])
  })

  it('say when a stereotype comes from a profile that is applied neither to the workspace nor to a box around the box', () => {
    const ws = withBox(notApplied(), 'Order', { metaclass: 'Class', stereotypes: ['Entity'] })
    const profile = ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!
    expect(spoken(ws)).toEqual([
      "uml.profile-applied Order: Class 'Order' has the stereotype «Entity» of the profile 'Persistence', which is applied neither to the workspace nor to a box it stands in",
    ])
    // An «apply» from Order itself, as from a package around it, is an application.
    expect(spoken(connect(ws, L, 'Order', profile.id, undefined, { metaclass: 'ProfileApplication' }))).toEqual([])
  })

  it('say when a metaclass a stereotype extends is no metaclass of UML', () => {
    const ws = applyEvent(emptyWorkspace(), { type: 'stereotypeDefined', profile: 'Web', stereotype: 'Page', extends: ['Klass'] })
    const metaclass = ws.model.objects.find((o) => o.uml?.metaclass === 'Metaclass')!
    expect(spoken(ws)).toEqual([`uml.profile-metaclass ${metaclass.id}: Metaclass 'Klass' names no metaclass of UML 2.5.1: a stereotype extends one of UML's metaclasses`])
  })
})
