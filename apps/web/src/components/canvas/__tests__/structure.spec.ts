import { describe, expect, it } from 'vitest'
import { NOTATION_LIBRARY, SHAPE_LIBRARIES } from '../kinds'
import { drawnAsClassifier, emptyUmlForm, endsFormOf, relationshipKindOf, RELATIONSHIP_KINDS, RELATIONSHIP_LABEL, umlFormOf, umlKeywords, umlOfForm, umlOfKind } from '../umlForm'
import { endMark, umlDashed } from '../umlEnds'
import { DEPLOYMENT_SHAPES, SHAPE_ABOUT, boxShape } from '../shapes'
import { keyList } from '../../../export/key'

// UML 9/15 (J110): the deployment, package and object diagrams on the canvas.

describe('the shapes of the deployment, package and object diagrams (J110)', () => {
  it('offers the nodes and the artifact in a library of their own, the package and the object in UML', () => {
    expect(NOTATION_LIBRARY.umlDeployment).toBe('UML deployment')
    expect(NOTATION_LIBRARY.umlPackage).toBe('UML')
    expect(NOTATION_LIBRARY.umlObject).toBe('UML')
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML deployment')?.shapes.map((shape) => [shape.label, shape.kind, shape.uml, shape.shape])).toEqual([
      // A UML node is C4's deployment node, drawn as UML's 3D box.
      ['Node', 'deploymentNode', 'Node', 'cube'],
      ['Execution Environment', 'deploymentNode', 'ExecutionEnvironment', 'cube'],
      ['Artifact', 'box', 'Artifact', undefined],
    ])
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'UML')?.shapes.slice(-2).map((shape) => [shape.label, shape.kind, shape.uml, shape.shape])).toEqual([
      ['Package', 'box', 'Package', 'folder'],
      ['Object', 'box', 'InstanceSpecification', undefined],
    ])
    // The 3D box is UML's, not a flowchart's.
    expect(SHAPE_LIBRARIES.find((library) => library.name === 'Flowchart')?.shapes.some((shape) => shape.shape === 'cube')).toBe(false)
  })

  it('draws the 3D box of a node: a front, a top and a side', () => {
    expect(DEPLOYMENT_SHAPES).toEqual(['cube'])
    expect(SHAPE_ABOUT.cube.label).toBe('Node')
    const drawing = boxShape('cube', 200, 100)
    expect(drawing.outline).toMatch(/^M0 /)
    expect(drawing.lines).toHaveLength(2)
    // The text keeps clear of the top and the side.
    expect(drawing.inset.top).toBeGreaterThan(0)
    expect(drawing.inset.right).toBeGreaterThan(0)
  })

  it('draws an artifact as a classifier with «artifact», an execution environment with its keyword', () => {
    expect(drawnAsClassifier({ kind: 'box', uml: { metaclass: 'Artifact' } })).toBe(true)
    expect(umlKeywords({ metaclass: 'Artifact', stereotypes: ['executable'] })).toEqual(['artifact', 'executable'])
    expect(umlKeywords({ metaclass: 'ExecutionEnvironment' })).toEqual(['executionEnvironment'])
    expect(drawnAsClassifier({ kind: 'deploymentNode', shape: 'cube', uml: { metaclass: 'Node' } })).toBe(false)
    expect(drawnAsClassifier({ kind: 'box', uml: { metaclass: 'InstanceSpecification' } })).toBe(false)
  })
})

describe('an object in its form (J110)', () => {
  it('keeps the class it is an instance of and its slots, a row each as UML writes them', () => {
    const form = { ...emptyUmlForm('InstanceSpecification'), classifier: ' Order ', slots: ['total = 42', 'paid=true', '', 'lines'], attributes: ['-id: UUID'] }
    expect(umlOfForm(form)).toEqual({
      metaclass: 'InstanceSpecification',
      stereotypes: [],
      classifier: 'Order',
      slots: [{ feature: 'total', value: '42' }, { feature: 'paid', value: 'true' }, { feature: 'lines' }],
    })
    expect(umlFormOf({ metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42' }, { feature: 'lines' }] })).toMatchObject({
      metaclass: 'InstanceSpecification',
      classifier: 'Order',
      slots: ['total = 42', 'lines'],
    })
    // What is no object has no class or slots.
    expect(umlOfForm({ ...emptyUmlForm('Class'), classifier: 'Order', slots: ['total = 1'] })).not.toHaveProperty('slots')
  })
})

describe('the relationships of the three diagrams in the form of a line (J110)', () => {
  it('offers the manifestation, the deployment, the communication path, import, access, merge and the link', () => {
    // Together and in this order, after the component diagram's connectors (J109), before the profile's (UML 15/15).
    expect(RELATIONSHIP_KINDS.slice(RELATIONSHIP_KINDS.indexOf('DelegationConnector') + 1, RELATIONSHIP_KINDS.indexOf('Extension'))).toEqual(['Manifestation', 'Deployment', 'CommunicationPath', 'Import', 'Access', 'Merge', 'Link'])
    expect(RELATIONSHIP_LABEL.CommunicationPath).toBe('Communication path')
    expect(RELATIONSHIP_LABEL.Import).toBe('Package import')
    expect(RELATIONSHIP_LABEL.Access).toBe('Package access')
    expect(RELATIONSHIP_LABEL.Merge).toBe('Package merge')
  })

  it('makes an import public, an access a private import, a merge a merge', () => {
    const ends = endsFormOf(undefined)
    expect(umlOfKind('Import', ends)).toEqual({ metaclass: 'PackageImport' })
    expect(umlOfKind('Access', ends)).toEqual({ metaclass: 'PackageImport', visibility: 'private' })
    expect(umlOfKind('Merge', ends)).toEqual({ metaclass: 'PackageMerge' })
    expect(umlOfKind('Manifestation', { ...ends, sourceMultiplicity: '1' })).toEqual({ metaclass: 'Manifestation' })
    expect(relationshipKindOf({ metaclass: 'PackageImport' })).toBe('Import')
    expect(relationshipKindOf({ metaclass: 'PackageImport', visibility: 'private' })).toBe('Access')
    expect(relationshipKindOf({ metaclass: 'PackageMerge' })).toBe('Merge')
    expect(relationshipKindOf({ metaclass: 'Deployment' })).toBe('Deployment')
  })

  it('gives a communication path and a link their ends, a link its association', () => {
    const ends = { ...endsFormOf(undefined), sourceMultiplicity: '1', targetRole: 'orders', association: ' places ' }
    expect(umlOfKind('CommunicationPath', ends)).toEqual({ metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { role: 'orders' } })
    expect(umlOfKind('Link', ends)).toEqual({ metaclass: 'Link', source: { multiplicity: '1' }, target: { role: 'orders' }, association: 'places' })
    expect(endsFormOf({ metaclass: 'Link', association: 'places' }).association).toBe('places')
  })

  it('draws the dependencies dashed with an open arrow, a communication path and a link as plain lines', () => {
    for (const metaclass of ['Manifestation', 'Deployment', 'PackageImport', 'PackageMerge'] as const) {
      expect(endMark({ metaclass }, 'target')).toBe('arrow')
      expect(endMark({ metaclass }, 'source')).toBe('none')
      expect(umlDashed({ metaclass })).toBe(true)
    }
    for (const metaclass of ['CommunicationPath', 'Link'] as const) {
      expect(endMark({ metaclass }, 'target')).toBe('none')
      expect(umlDashed({ metaclass })).toBe(false)
    }
  })
})

describe('the key of the three diagrams (J110)', () => {
  it('says each element and each relationship once', () => {
    const entries = keyList({
      kinds: [],
      external: false,
      relationships: false,
      uml: {
        classifiers: false,
        abstract: false,
        multiplicities: false,
        elements: ['Node', 'ExecutionEnvironment', 'Artifact', 'Package', 'InstanceSpecification'],
        relationships: ['Manifestation', 'Deployment', 'CommunicationPath', 'Import', 'Access', 'Merge', 'Link'],
      },
    })
    expect(entries.map((entry) => [entry.id, entry.words])).toEqual([
      ['uml:node', 'Node: a 3D box'],
      ['uml:execution-environment', 'Execution environment: «executionEnvironment»'],
      ['uml:artifact', 'Artifact: «artifact»'],
      ['uml:package', 'Package: a folder'],
      ['uml:object', 'Object: name : Class, its slots'],
      ['uml:manifestation', 'Manifestation: «manifest»'],
      ['uml:deployment', 'Deployment: «deploy»'],
      ['uml:communication-path', 'Communication path'],
      ['uml:import', 'Package import: «import»'],
      ['uml:access', 'Package access: «access»'],
      ['uml:merge', 'Package merge: «merge»'],
      ['uml:link', 'Link: of an association'],
    ])
  })
})
