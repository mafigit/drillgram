import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CLASSIFIER_KEYWORD,
  CONNECTION_PARTS,
  NOTATION_LABEL,
  OPENS_AS,
  ROOT_VIEW_ID,
  UML_CLASSIFIERS,
  UML_CONNECTION_METACLASSES,
  UML_METACLASSES,
  addObject,
  applyEvent,
  connect,
  describeEvent,
  emptyWorkspace,
  ensureViewInside,
  isClassifier,
  profilesOf,
  specializes,
  stereotypeFor,
  stereotypesAvailable,
  tagValueProblem,
  tidyUmlElement,
  umlElementProblem,
  validateWorkspace,
} from '../../index'
import type { UmlElement, Workspace, WorkspaceEvent } from '../../index'

// A profile (UML 15/15) in the typed layer: a profile is a box (a package of stereotypes), a
// stereotype a classifier in it whose attributes are its tags, a metaclass it extends a box named as
// the metaclass, the extension a connection. A box applies a stereotype by name in `uml.stereotypes`
// and keeps its tagged values in `uml.taggedValues`.

const L = ROOT_VIEW_ID

/** The profile "Persistence", applied to the workspace: «Entity» extends Class, with the tag `table: String`. */
function persistence(): Workspace {
  let ws = addObject(emptyWorkspace(), L, 'box', 'Persistence', { shape: 'folder', uml: { metaclass: 'Profile', applied: true } })
  ws = ensureViewInside(ws, 'Persistence')
  const inside = 'inside-Persistence'
  ws = addObject(ws, inside, 'box', 'Entity', { uml: { metaclass: 'Stereotype', attributes: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }] } })
  ws = addObject(ws, inside, 'box', 'Class', { uml: { metaclass: 'Metaclass' } })
  return connect(ws, inside, 'Entity', 'Class', undefined, { metaclass: 'Extension' })
}

describe('the UML data of a profile', () => {
  it('has a profile among the metaclasses, a stereotype and a metaclass among the classifiers, extension and profile application among the connections', () => {
    expect(UML_METACLASSES).toEqual(expect.arrayContaining(['Profile', 'Stereotype', 'Metaclass']))
    expect(UML_CLASSIFIERS).toEqual(expect.arrayContaining(['Stereotype', 'Metaclass']))
    expect(isClassifier('Profile')).toBe(false)
    expect(UML_CONNECTION_METACLASSES).toEqual(expect.arrayContaining(['Extension', 'ProfileApplication']))
    expect(CONNECTION_PARTS.Extension).toEqual([])
    expect(CONNECTION_PARTS.ProfileApplication).toEqual([])
    expect([CLASSIFIER_KEYWORD.Stereotype, CLASSIFIER_KEYWORD.Metaclass, CLASSIFIER_KEYWORD.Profile]).toEqual(['stereotype', 'metaclass', 'profile'])
  })

  it('opens a profile onto its profile diagram, a notation of its own', () => {
    expect(OPENS_AS.Profile).toBe('umlProfile')
    expect(NOTATION_LABEL.umlProfile).toBe('UML profile diagram')
    expect(ensureViewInside(persistence(), 'Persistence').views.find((view) => view.scope === 'Persistence')?.notation).toBe('umlProfile')
  })

  it('keeps tagged values of the stereotypes a box has, and a profile\'s application to the workspace', () => {
    expect(tidyUmlElement({ metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: ' orders ', rows: '' }, Gone: { a: 'b' } } })).toEqual({
      metaclass: 'Class',
      stereotypes: ['Entity'],
      taggedValues: { Entity: { table: 'orders' } },
    })
    // Values of a stereotype said in guillemets are those of its name.
    expect(tidyUmlElement({ metaclass: 'Class', stereotypes: ['«Entity»'], taggedValues: { Entity: { table: 'orders' } } })?.taggedValues).toEqual({ Entity: { table: 'orders' } })
    expect(tidyUmlElement({ metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: {} } })).toEqual({ metaclass: 'Class', stereotypes: ['Entity'] })
    expect(tidyUmlElement({ metaclass: 'Profile', applied: true })).toEqual({ metaclass: 'Profile', applied: true })
    expect(tidyUmlElement({ metaclass: 'Profile', applied: false })).toEqual({ metaclass: 'Profile' })
    expect(tidyUmlElement({ metaclass: 'Class', applied: true })).toEqual({ metaclass: 'Class' })
  })

  it('checks only the form of tagged values and of an application: what they say is for the hints', () => {
    expect(umlElementProblem({ metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } } })).toBeUndefined()
    // A value of a stereotype the box does not have, or of no tag, is kept as written.
    expect(umlElementProblem({ metaclass: 'Class', taggedValues: { Entity: { rows: 'many' } } })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'Class', taggedValues: [] })).toContain('tagged values')
    expect(umlElementProblem({ metaclass: 'Class', taggedValues: { Entity: 'orders' } })).toContain('tagged values')
    expect(umlElementProblem({ metaclass: 'Class', taggedValues: { Entity: { table: ' ' } } })).toContain('empty')
    expect(umlElementProblem({ metaclass: 'Class', taggedValues: { Entity: { table: 3 } } })).toContain('empty')
    expect(umlElementProblem({ metaclass: 'Profile', applied: true })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'Profile', applied: false })).toContain('applied')
    expect(umlElementProblem({ metaclass: 'Class', applied: true })).toContain('profile')
  })

  it('accepts a saved workspace with a profile and a class that has its stereotype and a tagged value', () => {
    const ws = addObject(persistence(), L, 'box', 'Order', { uml: { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } } } })
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.objects.find((o) => o.id === 'Order')?.uml).toEqual({ metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } } })
  })
})

describe('the profiles of a workspace', () => {
  it('are read from the boxes: each profile with its stereotypes, their tags and the metaclasses they extend', () => {
    expect(profilesOf(persistence())).toEqual([
      {
        id: 'Persistence',
        name: 'Persistence',
        applied: true,
        appliedTo: [],
        stereotypes: [
          {
            id: 'Entity',
            name: 'Entity',
            profile: 'Persistence',
            tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }],
            extends: [{ metaclass: 'Class', reference: 'Class' }],
            constraints: [],
          },
        ],
        metaclasses: [{ id: 'Class', name: 'Class' }],
      },
    ])
  })

  it('puts a stereotype that stands in no profile into the profile Stereotypes of the workspace', () => {
    let ws = addObject(emptyWorkspace(), L, 'box', 'Remote', { uml: { metaclass: 'Stereotype' } })
    ws = addObject(ws, L, 'box', 'Interface', { uml: { metaclass: 'Metaclass' } })
    ws = connect(ws, L, 'Remote', 'Interface', undefined, { metaclass: 'Extension' })
    expect(profilesOf(ws)).toMatchObject([{ id: 'drillgram-stereotypes', name: 'Stereotypes', applied: true, stereotypes: [{ id: 'Remote', profile: 'drillgram-stereotypes', extends: [{ metaclass: 'Interface', reference: 'Interface' }] }] }])
  })

  it('offers the stereotypes of the profiles applied to the workspace, or to a box around the one in question', () => {
    let ws = persistence()
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Persistence', name: 'Persistence', details: { uml: { metaclass: 'Profile' } } })
    ws = addObject(ws, L, 'softwareSystem', 'Shop')
    ws = ensureViewInside(ws, 'Shop')
    ws = addObject(ws, 'inside-Shop', 'box', 'Order', { uml: { metaclass: 'Class' } })
    ws = addObject(ws, L, 'box', 'Invoice', { uml: { metaclass: 'Class' } })
    // Applied nowhere: offered nowhere.
    expect(stereotypesAvailable(ws, 'Order').map((s) => s.name)).toEqual([])
    // Applied to the box around Order («apply»): offered there, and to a new box inside it.
    ws = connect(ws, L, 'Shop', 'Persistence', undefined, { metaclass: 'ProfileApplication' })
    expect(profilesOf(ws)[0]?.appliedTo).toEqual(['Shop'])
    expect(stereotypesAvailable(ws, 'Order').map((s) => s.name)).toEqual(['Entity'])
    expect(stereotypesAvailable(ws, { inside: 'Shop' }).map((s) => s.name)).toEqual(['Entity'])
    expect(stereotypesAvailable(ws, 'Invoice').map((s) => s.name)).toEqual([])
    // Applied to the workspace: offered everywhere.
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Persistence', name: 'Persistence', details: { uml: { metaclass: 'Profile', applied: true } } })
    expect(stereotypesAvailable(ws, 'Invoice').map((s) => s.name)).toEqual(['Entity'])
    expect(stereotypesAvailable(ws, {}).map((s) => s.name)).toEqual(['Entity'])
  })

  it('finds the stereotype a box\'s stereotype names: one that extends its metaclass first', () => {
    const ws = addObject(persistence(), L, 'box', 'Order', { uml: { metaclass: 'Class', stereotypes: ['Entity', 'remote'] } })
    expect(stereotypeFor(ws, 'Order', 'Entity')?.id).toBe('Entity')
    expect(stereotypeFor(ws, 'Order', 'remote')).toBeUndefined()
  })

  it('knows which metaclass of UML is a kind of which', () => {
    expect(specializes('Class', 'Class')).toBe(true)
    expect(specializes('Class', 'Classifier')).toBe(true)
    expect(specializes('Enumeration', 'DataType')).toBe(true)
    expect(specializes('Stereotype', 'Class')).toBe(true)
    expect(specializes('State', 'Element')).toBe(true)
    expect(specializes('Interface', 'Class')).toBe(false)
    expect(specializes('Class', 'Association')).toBe(false)
    expect(specializes('Nothing', 'Element')).toBe(false)
  })

  it('knows the metaclasses of the later diagrams as UML 2.5.1 has them: a component and a node are classes, a port a property', () => {
    expect(specializes('Component', 'Class')).toBe(true)
    expect(specializes('ExecutionEnvironment', 'Node')).toBe(true)
    expect(specializes('Node', 'Class')).toBe(true)
    expect(specializes('Port', 'Property')).toBe(true)
    expect(specializes('Artifact', 'Classifier')).toBe(true)
    expect(specializes('Artifact', 'Class')).toBe(false)
    expect(specializes('InstanceSpecification', 'PackageableElement')).toBe(true)
    expect(specializes('Manifestation', 'Dependency')).toBe(true)
    expect(specializes('CommunicationPath', 'Association')).toBe(true)
    expect(specializes('Connector', 'Feature')).toBe(true)
  })

  it('knows every metaclass a box or a line can have as one a stereotype may extend: all but the box that stands for a metaclass, and a link (an instance of an association, no metaclass)', () => {
    const own = [...UML_METACLASSES, ...UML_CONNECTION_METACLASSES].filter((metaclass) => metaclass !== 'Metaclass' && metaclass !== 'Link')
    expect(own.filter((metaclass) => !specializes(metaclass, 'Element'))).toEqual([])
  })

  it('says whether a tagged value fits the type of its tag', () => {
    expect(tagValueProblem({ name: 'rows', type: 'Integer' }, '12')).toBeUndefined()
    expect(tagValueProblem({ name: 'rows', type: 'Integer' }, 'many')).toContain('Integer')
    expect(tagValueProblem({ name: 'audited', type: 'Boolean' }, 'yes')).toContain('Boolean')
    expect(tagValueProblem({ name: 'audited', type: 'Boolean' }, 'true')).toBeUndefined()
    expect(tagValueProblem({ name: 'share', type: 'Real' }, '0.5')).toBeUndefined()
    expect(tagValueProblem({ name: 'share', type: 'Real' }, 'half')).toContain('Real')
    expect(tagValueProblem({ name: 'max', type: 'UnlimitedNatural' }, '*')).toBeUndefined()
    expect(tagValueProblem({ name: 'max', type: 'UnlimitedNatural' }, '-1')).toContain('UnlimitedNatural')
    expect(tagValueProblem({ name: 'table', type: 'String' }, 'anything')).toBeUndefined()
    expect(tagValueProblem({ name: 'table' }, 'anything')).toBeUndefined()
  })
})

describe('a stereotype defined in one change (an agent\'s define_stereotype)', () => {
  const define: WorkspaceEvent = { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }] }

  it('makes the profile, applied to the workspace, with the stereotype, the metaclass and the extension on its profile diagram', () => {
    const ws = applyEvent(emptyWorkspace(), define)
    expect(() => validateWorkspace(ws)).not.toThrow()
    const profile = ws.model.objects.find((o) => o.uml?.metaclass === 'Profile')!
    expect(profile).toMatchObject({ name: 'Persistence', shape: 'folder', uml: { metaclass: 'Profile', applied: true } })
    expect(ws.views.find((view) => view.id === L)?.positions).toHaveProperty(profile.id)
    const inside = ws.views.find((view) => view.scope === profile.id)!
    expect(inside.notation).toBe('umlProfile')
    expect(profilesOf(ws)).toMatchObject([{ id: profile.id, stereotypes: [{ name: 'Entity', tags: [{ name: 'table', type: 'String' }], extends: [{ metaclass: 'Class' }] }] }])
    const extension = ws.model.connections.find((c) => c.uml?.metaclass === 'Extension')!
    expect(inside.connections).toContain(extension.id)
    expect(Object.keys(inside.positions)).toEqual(expect.arrayContaining([extension.from, extension.to]))
    expect(describeEvent(emptyWorkspace(), define)).toBe('Defined the stereotype «Entity» of the profile "Persistence", extending Class')
  })

  it('takes the profile, stereotype and metaclass there are: tags of the same name are changed, new ones added, more metaclasses extended', () => {
    let ws = applyEvent(emptyWorkspace(), define)
    ws = applyEvent(ws, { type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Entity', extends: ['Class', 'Interface'], tags: [{ name: 'table', type: 'String', defaultValue: 'items' }, { name: 'schema', type: 'String' }] })
    expect(ws.model.objects.filter((o) => o.uml?.metaclass === 'Profile')).toHaveLength(1)
    expect(ws.model.objects.filter((o) => o.uml?.metaclass === 'Stereotype')).toHaveLength(1)
    expect(profilesOf(ws)[0]?.stereotypes[0]).toMatchObject({
      tags: [{ name: 'table', type: 'String', defaultValue: 'items' }, { name: 'schema', type: 'String' }],
      extends: [{ metaclass: 'Class' }, { metaclass: 'Interface' }],
    })
  })

  it('is the same done twice as once, whatever it says', () => {
    const word = fc.constantFrom('Persistence', 'Web', 'Entity', 'Table', 'Service')
    const metaclass = fc.constantFrom('Class', 'Interface', 'Association', 'Element')
    const tag = fc.record({ name: fc.constantFrom('table', 'schema', 'rows'), type: fc.constantFrom('String', 'Integer') })
    fc.assert(fc.property(word, word, fc.uniqueArray(metaclass, { minLength: 1, maxLength: 3 }), fc.uniqueArray(tag, { maxLength: 3, selector: (t) => t.name }), (profile, stereotype, extended, tags) => {
      const event: WorkspaceEvent = { type: 'stereotypeDefined', profile, stereotype, extends: extended, tags }
      const once = applyEvent(emptyWorkspace(), event)
      expect(applyEvent(once, event)).toBe(once)
      expect(() => validateWorkspace(once)).not.toThrow()
    }), { numRuns: 60 })
  })

  it('changes nothing when it names no metaclass or no stereotype', () => {
    const ws = emptyWorkspace()
    expect(applyEvent(ws, { ...define, extends: [] } as WorkspaceEvent)).toBe(ws)
    expect(applyEvent(ws, { ...define, stereotype: ' ' } as WorkspaceEvent)).toBe(ws)
  })

  it('keeps the tags and decisions of the workspace', () => {
    const tagged = applyEvent(addObject(emptyWorkspace(), L, 'box', 'API'), { type: 'objectTagged', object: 'API', group: 'Team', tag: 'A' })
    expect(applyEvent(tagged, define).tags).toEqual(tagged.tags)
  })
})

describe('a box that applies a stereotype', () => {
  it('keeps its tagged values through an edit of its other UML data', () => {
    let ws = addObject(persistence(), L, 'box', 'Order', { uml: { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } } } })
    const uml: UmlElement = { metaclass: 'Class', stereotypes: ['Entity'], taggedValues: { Entity: { table: 'orders' } }, attributes: [{ name: 'id' }] }
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Order', name: 'Order', details: { uml } })
    expect(ws.model.objects.find((o) => o.id === 'Order')?.uml).toEqual(uml)
    // Without the stereotype, its values go too.
    ws = applyEvent(ws, { type: 'objectEdited', object: 'Order', name: 'Order', details: { uml: { metaclass: 'Class', taggedValues: { Entity: { table: 'orders' } } } } })
    expect(ws.model.objects.find((o) => o.id === 'Order')?.uml).toEqual({ metaclass: 'Class' })
  })
})
