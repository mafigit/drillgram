import { describe, expect, it } from 'vitest'
import { BOX_SHAPES, ELEMENT_KINDS, SYSML_ELEMENT_PARTS, emptyWorkspace } from '@drillgram/model'
import type { ElementKind, ModelObject, SysmlMetaclass } from '@drillgram/model'
import { loadOcl } from '../../lib/lazyModel'
import { boxFormOf } from '../../components/canvas/boxForm'
import { codeOf } from '../../components/canvas/codeLanguages'
import type { Shape } from '../../components/canvas/kinds'
import { boxFormMenu, classesOffered, codePicked, inheritedOf, missingOf, rowsPasted, rowsToType, slotsToFill, stereotypesOffered, sysmlMade, tagOf, tagTyped, tagValue, tagsAsked, umlMade } from '../boxFormMenu'
import type { BoxFormAsked } from '../boxFormMenu'

// What the form of a box asks (J2, J46, J56, J69, J82, J84, J99, J127): its title, its fields in their order,
// their words and what they offer. AddObjectForm.vue shows it; the core's answer is compared with it
// (packages/core/js/__tests__/boxFields.spec.ts).

const asked = (kind: ElementKind, shape: Partial<Shape> = {}, more: Partial<BoxFormAsked> = {}): BoxFormAsked => {
  const details = boxFormOf({ kind, ...shape })
  return { kind, details, code: codeOf(details.technology), ...more }
}
const ids = (of: BoxFormAsked) => boxFormMenu(of).fields.map((field) => field.id)
const field = (of: BoxFormAsked, id: string) => boxFormMenu(of).fields.find((one) => one.id === id)!

describe('what the form of a box asks', () => {
  it('asks in C4’s order what the kind takes, how it looks last and under Style (J127)', () => {
    expect(Object.fromEntries(ELEMENT_KINDS.map((kind) => [kind, ids(asked(kind))]))).toEqual({
      box: ['name', 'description', 'shape'],
      person: ['name', 'description', 'external'],
      softwareSystem: ['name', 'description', 'external', 'shape'],
      container: ['name', 'description', 'technology', 'shape'],
      component: ['name', 'description', 'technology', 'shape'],
      code: ['name', 'description', 'language', 'construct'],
      infrastructureNode: ['name', 'description', 'technology', 'shape'],
      deploymentNode: ['name', 'description', 'technology', 'instances', 'shape'],
    })
    const { title, fields, open } = boxFormMenu(asked('container'))
    expect({ title, open }).toEqual({ title: 'New container', open: [] })
    expect(fields.slice(0, 3)).toEqual([
      { id: 'name', as: 'text', label: 'Title' },
      { id: 'description', as: 'markdown', label: 'Description', hint: 'What it does. Markdown works.' },
      { id: 'technology', as: 'text', label: 'Technology', hint: 'e.g. Vue 3 or PostgreSQL' },
    ])
    expect(boxFormMenu(asked('softwareSystem', {}, { edit: true })).title).toBe('Edit software system')
  })

  it('offers every shape once, a rectangle first, and opens Style where one was picked', () => {
    const shape = field(asked('box'), 'shape')
    expect(shape).toMatchObject({ as: 'choice', label: 'Shape', under: 'Style', asks: 'form' })
    expect(shape.choices!.slice(0, 2)).toEqual([{ value: '', label: 'Rectangle' }, { value: 'cylinder', label: 'Database', group: 'Basic' }])
    expect(shape.choices!.slice(1).map((one) => one.value).sort()).toEqual([...BOX_SHAPES].sort())
    expect([...new Set(shape.choices!.map((one) => one.group))]).toEqual([undefined, 'Basic', 'Flowchart', 'Network'])
    expect(boxFormMenu(asked('box', { shape: 'cylinder' })).open).toEqual(['Style'])
  })

  it('asks a table for its columns, after what it is for, and has a row to type into (J56)', () => {
    const table = asked('box', { shape: 'table' })
    expect(ids(table)).toEqual(['name', 'description', 'columns', 'shape'])
    expect(rowsToType(table.kind, table.details)).toEqual([{ name: '', type: '', key: '' }])
    const columns = [{ name: 'id', type: '', key: '' as const }]
    expect(rowsToType('box', { ...table.details, columns })).toBe(columns)
    expect(rowsToType('box', boxFormOf({ kind: 'box' }))).toEqual([])
  })

  it('asks a sticky note for its text alone (J69); a class drawn as one is a class', () => {
    const note = asked('box', { shape: 'stickyNote' }, { umlShown: true, sysmlShown: true })
    expect(boxFormMenu(note)).toEqual({
      title: 'New sticky note',
      fields: [{ id: 'description', as: 'markdown', label: 'Note', hint: 'What to remember. Markdown works; Ctrl or Cmd with Enter adds it.' }],
      open: ['Style'],
    })
    expect(boxFormMenu(asked('box', { shape: 'stickyNote', uml: 'Class' }, { umlShown: true })).title).toBe('New box')
  })

  it('asks code for its language and what the language has, any other language in words (J46)', () => {
    const go = asked('code')
    expect(field(go, 'language').choices!.map((one) => one.value).slice(-2)).toEqual(['SQL', 'Other'])
    expect(field(go, 'construct')).toEqual({ id: 'construct', as: 'choice', label: 'What it is', choices: ['struct', 'interface', 'func', 'method', 'type', 'package', 'const'].map((value) => ({ value, label: value })) })
    expect(field(go, 'description').hint).toBe('Fields, then --- on a line of its own, then methods. Markdown works.')
    const zig = asked('code', { technology: 'Zig struct' })
    expect(field(zig, 'construct')).toEqual({ id: 'construct', as: 'text', label: 'What it is', hint: 'e.g. Zig struct' })
    // Another language has other things: its most usual one, unless it has the same word.
    expect(codePicked({ language: 'Rust', construct: 'func' })).toEqual({ language: 'Rust', construct: 'struct' })
    expect(codePicked({ language: 'Swift', construct: 'func' })).toEqual({ language: 'Swift', construct: 'func' })
    expect(codePicked({ language: 'Other', construct: 'func' })).toEqual({ language: 'Other', construct: 'func' })
  })

  it('offers UML and SysML only where they are in use (J117, J140): SysML after the title, UML under Style', () => {
    const both = asked('person', {}, { umlShown: true, sysmlShown: true })
    expect(ids(both)).toEqual(['name', 'sysml.metaclass', 'description', 'external', 'uml.metaclass'])
    expect(field(both, 'sysml.metaclass')).toMatchObject({ as: 'choice', label: 'SysML kind', title: 'What it is in SysML v2', asks: 'form' })
    expect(field(both, 'sysml.metaclass').choices!.slice(0, 2)).toEqual([{ value: '', label: 'None' }, { value: 'PartDefinition', label: 'Part def', group: 'Structure' }])
    expect(field(both, 'uml.metaclass')).toMatchObject({ as: 'choice', label: 'UML', title: 'What it is in UML', under: 'Style', asks: 'form' })
    expect(field(both, 'uml.metaclass').choices!.slice(0, 2)).toEqual([{ value: '', label: 'UML kind: none' }, { value: 'Class', label: 'Class', group: 'UML' }])
    // What it is in either has an outline of its own.
    expect(ids(asked('box', { uml: 'State' }, { umlShown: true }))).toEqual(['name', 'uml.stereotypes', 'description', 'uml.metaclass'])
    expect(boxFormMenu(asked('box', { sysml: 'PartDefinition' }, { sysmlShown: true, edit: true })).title).toBe('Edit part def')
    // A connection of three ends is offered to the box that was one when its form opened.
    const kinds = (more: Partial<BoxFormAsked>) => field(asked('box', {}, { sysmlShown: true, ...more }), 'sysml.metaclass').choices!.map((one) => one.value)
    expect(kinds({})).not.toContain('ConnectionUsage')
    expect(kinds({ sysmlWas: 'ConnectionUsage' })).toContain('ConnectionUsage')
  })

  it('asks a class for its compartments, a row each as UML writes a feature, before what it is for (J89)', () => {
    const uml = (kind: Shape['uml']) => ids(asked('box', { uml: kind }, { umlShown: true })).filter((id) => id.startsWith('uml.'))
    expect(ids(asked('box', { uml: 'Class' }, { umlShown: true }))).toEqual(['name', 'uml.stereotypes', 'uml.attributes', 'uml.operations', 'uml.provided', 'uml.required', 'description', 'uml.metaclass', 'uml.isAbstract'])
    expect(uml('Interface')).toEqual(['uml.stereotypes', 'uml.attributes', 'uml.operations', 'uml.metaclass', 'uml.isAbstract'])
    expect(uml('Enumeration')).toEqual(['uml.stereotypes', 'uml.literals', 'uml.attributes', 'uml.operations', 'uml.metaclass', 'uml.isAbstract'])
    // A use case diagram shows no compartments, and a metaclass is its name alone.
    for (const kind of ['Actor', 'UseCase', 'Metaclass'] as const) expect(uml(kind)).toEqual(['uml.stereotypes', 'uml.metaclass', 'uml.isAbstract'])
    const { fields } = boxFormMenu(asked('box', { uml: 'Enumeration' }, { umlShown: true }))
    expect(fields.filter((one) => one.id.startsWith('uml.') && one.as !== 'choice')).toEqual([
      { id: 'uml.stereotypes', as: 'text', label: 'Stereotypes', hint: 'Stereotypes, e.g. entity, remote' },
      { id: 'uml.literals', as: 'rows', label: 'Literals', row: 'Literal', hint: 'RED' },
      { id: 'uml.attributes', as: 'rows', label: 'Attributes', row: 'Attribute', hint: '-id: UUID [0..1]' },
      { id: 'uml.operations', as: 'rows', label: 'Operations', row: 'Operation', hint: '+place(items: Item [*]): Order' },
      { id: 'uml.isAbstract', as: 'check', label: 'Abstract', under: 'Style' },
    ])
  })

  it('asks each kind of the other UML diagrams for what it has beside its stereotypes (J105, J109, J110, J111, J116)', () => {
    const uml = (kind: Shape['uml'], more: Partial<BoxFormAsked> = {}) =>
      boxFormMenu(asked('box', { uml: kind }, { umlShown: true, ...more })).fields.filter((one) => one.id.startsWith('uml.') && !['uml.metaclass', 'uml.stereotypes', 'uml.provided', 'uml.required'].includes(one.id))
    for (const kind of ['State', 'FinalState', 'Action', 'ObjectNode', 'Node', 'Package'] as const) expect(uml(kind), kind).toEqual([])
    expect(uml('Port')).toEqual([
      { id: 'uml.type', as: 'text', label: 'Type', hint: 'Type, e.g. Engine' },
      { id: 'uml.multiplicity', as: 'text', label: 'Multiplicity', hint: '1..*' },
    ])
    expect(uml('Property')).toEqual(uml('Port'))
    expect(ids(asked('box', { uml: 'Port' }))).toEqual(['name', 'uml.stereotypes', 'uml.type', 'uml.multiplicity', 'uml.provided', 'uml.required', 'description'])
    expect(uml('Profile')).toEqual([{ id: 'uml.applied', as: 'check', label: 'Applied to the workspace' }])
    const [kind, ...no] = uml('Pseudostate')
    expect([kind!.choices!.map((one) => one.label), no]).toEqual([['Initial', 'Choice', 'Fork', 'Join', 'Shallow history', 'Deep history', 'Entry point', 'Exit point', 'Terminate'], []])
    expect(kind).toMatchObject({ id: 'uml.kind', as: 'choice', label: 'Pseudostate kind', under: 'Style' })
    // An object's class is one of the workspace's or any other; a node stands for an interaction there is, or for a new one.
    const classes = [{ name: 'Order', attributes: ['id'] }, { name: 'Item', attributes: [] }, { name: 'Order', attributes: [] }]
    expect(uml('InstanceSpecification', { classes })).toEqual([
      { id: 'uml.classifier', as: 'text', label: 'Instance of', hint: 'Instance of, e.g. Order', suggests: ['Order', 'Item'], asks: 'form' },
      { id: 'uml.slots', as: 'rows', label: 'Slots', row: 'Slot', hint: 'total = 42' },
    ])
    for (const node of ['InteractionUse', 'Interaction'] as const) {
      expect(uml(node, { interactions: [{ id: 'i1', name: 'Pay' }] })).toEqual([{ id: 'uml.interaction', as: 'choice', label: 'Interaction', choices: [{ value: '', label: 'A new one, made when it is opened' }, { value: 'i1', label: 'Pay' }] }])
    }
  })

  it('gives an object a slot to fill in for each attribute of its class, once that is one of the workspace’s (J110)', () => {
    const ws = emptyWorkspace()
    const box = (id: string, name: string, uml: ModelObject['uml']): ModelObject => ({ id, kind: 'box', name, ...(uml && { uml }) })
    ws.model.objects = [box('a', 'Order', { metaclass: 'Class', attributes: [{ name: 'total' }] }), box('b', 'Entity', { metaclass: 'Class', attributes: [{ name: 'id' }] }), box('c', 'Clerk', { metaclass: 'Actor' }), box('d', 'note', undefined), box('e', 'Colour', { metaclass: 'Enumeration' })]
    ws.model.connections = [{ id: 'g', from: 'a', to: 'b', uml: { metaclass: 'Generalization' } } as never]
    const classes = classesOffered(ws)
    expect(classes).toEqual([{ name: 'Order', attributes: ['total', 'id'] }, { name: 'Entity', attributes: ['id'] }, { name: 'Colour', attributes: [] }])
    const slots = (classifier: string, said: string[], metaclass: Shape['uml'] = 'InstanceSpecification') => slotsToFill({ ...boxFormOf({ kind: 'box', uml: metaclass }).uml, classifier, slots: said }, classes)
    expect(slots(' Order ', [])).toEqual(['total = ', 'id = '])
    expect(slots('Order', ['', 'id = 7', 'note'])).toEqual(['id = 7', 'note', 'total = '])
    const said = ['', 'total=1', ' id ']
    // Nothing to add: the rows as they are, an empty one to type into too.
    expect([slots('Order', said), slots('Nothing', said), slots('Order', said, 'Class')].every((rows) => rows === said)).toBe(true)
  })

  it('takes the slots another class gave and nobody filled away again, as "Order" is typed on the way to "OrderLine" (J110)', () => {
    const classes = [{ name: 'Order', attributes: ['total', 'id'] }, { name: 'OrderLine', attributes: ['id', 'amount'] }]
    const slots = (classifier: string, said: string[], metaclass: Shape['uml'] = 'InstanceSpecification') => slotsToFill({ ...boxFormOf({ kind: 'box', uml: metaclass }).uml, classifier, slots: said }, classes)
    expect(['Order', 'OrderL', 'OrderLine', 'OrderLin', ''].reduce<string[][]>((all, classifier) => [...all, slots(classifier, all.at(-1) ?? [])], [])).toEqual([['total = ', 'id = '], [], ['id = ', 'amount = '], [], []])
    // What says something stays, and what no class gave: a feature typed alone too.
    expect(slots('OrderLine', ['total = 42', '', 'id = ', 'note = ', 'total'])).toEqual(['total = 42', 'id = ', 'note = ', 'total', 'amount = '])
    const said = ['total = ']
    expect(slots('OrderLine', said, 'Class')).toBe(said)
    // An attribute it has as its general class has it is one slot.
    expect(slotsToFill({ ...boxFormOf({ kind: 'box', uml: 'InstanceSpecification' }).uml, classifier: 'Item' }, [{ name: 'Item', attributes: ['id', 'price', 'id'] }])).toEqual(['id = ', 'price = '])
  })

  it('offers the stereotypes of the profiles applied where a box is that extend its kind, and asks for the tags of those it has (J111)', () => {
    const ws = emptyWorkspace()
    const box = (id: string, name: string, uml: ModelObject['uml'], parent?: string): ModelObject => ({ id, kind: 'box', name, uml, ...(parent && { parent }) })
    ws.model.objects = [
      box('p', 'Shop', { metaclass: 'Profile', applied: true }), box('q', 'Other', { metaclass: 'Profile' }), box('m', 'Class', { metaclass: 'Metaclass' }, 'p'),
      box('e', 'Entity', { metaclass: 'Stereotype', attributes: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer', defaultValue: '0' }, { name: 'a "b", c' }] }, 'p'),
      box('r', 'Remote', { metaclass: 'Stereotype' }, 'q'), box('o', 'Order', { metaclass: 'Class' }),
    ]
    ws.model.connections = ['e', 'r'].map((from) => ({ id: `x${from}`, from, to: 'm', uml: { metaclass: 'Extension' } }) as never)
    const stereotypes = stereotypesOffered(ws, 'o')
    expect(stereotypes.map(({ stereotype, available }) => [stereotype.name, available])).toEqual([['Entity', true], ['Remote', false]])
    const uml = (said: string, metaclass: Shape['uml'] = 'Class') => {
      const of = asked('box', { uml: metaclass }, { umlShown: true, stereotypes })
      of.details.uml.stereotypes = said
      return boxFormMenu(of).fields.filter(({ id }) => id === 'uml.stereotypes' || tagOf({ id }))
    }
    const words = { id: 'uml.stereotypes', as: 'text', label: 'Stereotypes', hint: 'Stereotypes, e.g. entity, remote' }
    expect(uml(' free ,')).toEqual([{ ...words, offers: [{ value: 'free, Entity', label: '«Entity»', title: 'Give it the stereotype «Entity»', says: 'Apply «Entity»' }], asks: 'form' }])
    const group = { label: '«Entity»', says: 'Tagged values of «Entity»' }
    expect(uml('Entity, Entity, Remote')).toEqual([
      { ...words, asks: 'form' },
      { id: 'uml.taggedValues["Entity","table"]', as: 'text', label: 'table', hint: 'String', title: 'String', group },
      { id: 'uml.taggedValues["Entity","rows"]', as: 'text', label: 'rows', hint: '0', title: 'Integer, default 0', group },
      { id: 'uml.taggedValues["Entity","a \\"b\\", c"]', as: 'text', label: 'a "b", c', group },
    ])
    // Its tags are asked for on whatever has it; it is offered to what it extends alone.
    expect(uml('', 'Package')).toEqual([{ ...words, asks: 'form' }])
    expect(uml('Entity', 'Package')).toHaveLength(4)
    expect(tagOf(uml('Entity')[3]!)).toEqual(['Entity', 'a "b", c'])
    expect(boxFormMenu(asked('box', { uml: 'Class' }, { umlShown: true })).fields.find(({ id }) => id === 'uml.stereotypes')).toEqual(words)

    // Each tag asked for has a value to type into, after those there are; what is typed goes to its own.
    const said = { ...asked('box', { uml: 'Class' }).details.uml, taggedValues: { Entity: { rows: '7' }, constructor: { a: '1' } } }
    const values = tagsAsked(said, uml('Entity'))
    expect(JSON.stringify(values)).toBe('{"Entity":{"rows":"7","table":"","a \\"b\\", c":""},"constructor":{"a":"1"}}')
    expect(tagsAsked({ ...said, taggedValues: values }, uml('Entity'))).toBe(values)
    expect(tagTyped({ taggedValues: values }, 'Entity', 'table', 'orders')).toEqual({ ...values, Entity: { rows: '7', table: 'orders', 'a "b", c': '' } })
    expect([tagValue(said, 'Entity', 'rows'), tagValue(said, 'toString', 'name'), tagValue({}, 'Entity', 'rows')]).toEqual(['7', undefined, undefined])
  })

  it('asks a constraint for its OCL and says where that does not parse, once OCL is there (J113)', async () => {
    const constraint = (specification: string, ocl?: BoxFormAsked['ocl']) => {
      const of = asked('box', { uml: 'Constraint' }, { umlShown: true, ocl })
      of.details.uml.specification = specification
      return boxFormMenu(of).fields.filter(({ id }) => id !== 'uml.metaclass')
    }
    const words = { id: 'uml.specification', as: 'lines', label: 'Constraint', hint: 'inv: self.age >= 0', asks: 'form' }
    expect(constraint('inv: self.age >=').map(({ id }) => id)).toEqual(['name', 'uml.specification', 'uml.stereotypes'])
    expect(constraint('inv: self.age >=')[1]).toEqual(words)
    const ocl = await loadOcl()
    expect(constraint('inv: self.age >=', ocl)[1]).toEqual({ ...words, problem: expect.stringMatching(/^Does not parse at line 1, column 17: /) })
    expect([constraint(' ', ocl)[1], constraint('inv: self.age >= 0', ocl)[1]]).toEqual([words, words])
  })

  it('gives what is picked in UML its outline and rows to type into, and leaves the outline of a box that is there', () => {
    const made = (uml: Shape['uml'], kind: ElementKind = 'box', picked = true) => {
      const { shape, uml: of } = umlMade(kind, boxFormOf({ kind, uml, shape: 'cloud' }), picked)
      return [shape, of.attributes, of.operations, of.literals, of.applied]
    }
    expect(made('Class')).toEqual(['', [''], [''], [], undefined])
    expect(made('Enumeration')).toEqual(['', [''], [''], [''], undefined])
    expect(made('Class', 'box', false)).toEqual(['cloud', [''], [''], [], undefined])
    expect(made('UseCase')).toEqual(['circle', [], [], [], undefined])
    expect(made('Node')).toEqual(['cube', [], [], [], undefined])
    // A person has no outline to pick; a new profile is applied; a state keeps the outline that says what it is.
    expect(made('UseCase', 'person')).toEqual(['', [], [], [], undefined])
    expect(made('Profile')).toEqual(['folder', [], [], [], true])
    expect(made('State')).toEqual(['cloud', [], [], [], undefined])
    // A pseudostate says which one it is: an initial one, as it is saved, until another is picked (J105).
    expect(umlMade('box', boxFormOf({ kind: 'box', uml: 'Pseudostate' }), true).uml.kind).toBe('initial')
    expect(umlMade('box', boxFormOf({ kind: 'box', uml: 'Pseudostate', pseudostate: 'fork' }), true).uml.kind).toBe('fork')
    expect(umlMade('box', boxFormOf({ kind: 'box', uml: 'State' }), true).uml.kind).toBe('')
    const typed = boxFormOf({ kind: 'box', uml: 'Class' })
    typed.uml.attributes = ['-id: UUID']
    expect(umlMade('box', typed, true).uml).toMatchObject({ attributes: ['-id: UUID'], operations: [''] })
  })

  it('asks a SysML box for the parts its kind has, each as SysML writes it, before what it is for (J140, J176)', () => {
    const sysml = (kind: SysmlMetaclass) => ids(asked('box', { sysml: kind }, { sysmlShown: true })).filter((id) => id.startsWith('sysml.')).map((id) => id.slice('sysml.'.length))
    expect(ids(asked('box', { sysml: 'PartUsage' }, { sysmlShown: true }))).toEqual([
      'name', 'sysml.metaclass', 'sysml.isAbstract', 'sysml.type', 'sysml.multiplicity', 'sysml.direction', 'sysml.attributes', 'sysml.ports', 'sysml.shortName', 'sysml.doc', 'description',
    ])
    expect(sysml('StateDefinition')).toEqual(['metaclass', 'isAbstract', 'isParallel', 'parameters', 'entry', 'do', 'exit', 'shortName', 'doc'])
    expect(sysml('RequirementDefinition')).toEqual(['metaclass', 'isAbstract', 'attributes', 'subject', 'require', 'assume', 'stakeholders', 'concerns', 'frames', 'shortName', 'doc'])
    expect(sysml('ConstraintDefinition')).toEqual(['metaclass', 'isAbstract', 'attributes', 'expression', 'shortName', 'doc'])
    expect(sysml('UseCaseDefinition')).toEqual(['metaclass', 'isAbstract', 'attributes', 'subject', 'concerns', 'frames', 'objective', 'shortName', 'doc'])
    expect(sysml('PerformActionUsage')).toEqual(['metaclass', 'type', 'multiplicity', 'parameters', 'performs', 'shortName', 'doc'])
    expect(sysml('StartNode')).toEqual(['metaclass'])
    expect(sysml('ItemUsage')).toContain('isParameter')
    expect(sysml('Package')).toEqual(['metaclass', 'shortName', 'doc'])
    // Whatever part a kind has is asked for, but what an import or the model alone gives it; and no other: it would be gone when saved.
    for (const [kind, parts] of Object.entries(SYSML_ELEMENT_PARTS)) {
      expect(sysml(kind as SysmlMetaclass).sort(), kind).toEqual(['metaclass', ...parts.filter((part) => !['origin', 'unmapped', 'inherited', 'isConjugated', 'flows'].includes(part))].sort())
    }
    const part = (kind: SysmlMetaclass, id: string) => field(asked('box', { sysml: kind }, { sysmlShown: true }), `sysml.${id}`)
    expect(part('PartUsage', 'attributes')).toEqual({ id: 'sysml.attributes', as: 'rows', label: 'attributes', row: 'Attribute', hint: 'mass : Real' })
    expect(part('PartUsage', 'direction').choices!.map((one) => one.label)).toEqual(['None', 'in', 'out', 'inout'])
    expect([part('PartUsage', 'type').hint, part('PortUsage', 'type').hint]).toEqual(['e.g. Engine', 'e.g. FuelPort or ~FuelPort'])
    expect([part('SendActionUsage', 'payload').hint, part('AcceptActionUsage', 'payload').hint]).toEqual(['What it sends, e.g. Stop()', 'What it accepts, e.g. sig : Signal'])
    expect(part('ConstraintUsage', 'expression')).toEqual({ id: 'sysml.expression', as: 'lines', label: 'Expression', hint: 'e.g. mass <= 2000' })
    expect(part('StateUsage', 'isParallel')).toEqual({ id: 'sysml.isParallel', as: 'check', label: 'Parallel', title: 'SysML parallel' })
  })

  it('gives what is picked in SysML its outline and rows to type into, and leaves the outline of a box that is there', () => {
    const made = (sysml: Shape['sysml'], kind: ElementKind = 'box', picked = true) => {
      const { shape, sysml: of } = sysmlMade(kind, boxFormOf({ kind, sysml, shape: 'cloud' }), picked)
      return [shape, of.attributes, of.ports, of.require, of.parameters]
    }
    expect(made('PartUsage')).toEqual(['', [''], [''], [], []])
    expect(made('PartUsage', 'box', false)).toEqual(['cloud', [''], [''], [], []])
    expect(made('RequirementUsage')).toEqual(['', [''], [], [''], []])
    expect(made('Package')).toEqual(['folder', [], [], [], []])
    expect(made('Package', 'person')).toEqual(['', [], [], [], []])
    expect(made('SendActionUsage')).toEqual(['tag', [], [], [], []])
    expect(made('ActionDefinition')).toEqual(['', [], [], [], ['']])
    // Nothing in SysML: what it has stays, its outline too.
    expect(made(undefined)).toEqual(['cloud', [], [], [], []])
  })

  it('says of what a part has from its definition where it is changed, and what opens that (J152, J172)', () => {
    const box = (id: string, name: string, metaclass: SysmlMetaclass, more: Partial<ModelObject> = {}, inherited?: string): ModelObject => ({ id, kind: 'box', name, sysml: { metaclass, ...(inherited && { inherited }) }, ...more })
    const ws = emptyWorkspace()
    ws.model.objects = [box('def', 'Sensing', 'PartDefinition'), box('in', 'lens', 'PartUsage', { parent: 'def' }), box('part', 'sensor', 'PartUsage'), box('copy', 'lens', 'PartUsage', { parent: 'part' }, 'in'), box('lost', 'iris', 'PartUsage', { parent: 'part' }, 'gone')]
    const said = (id: string) => boxFormMenu(asked('box', { sysml: 'PartUsage' }, { edit: true, sysmlShown: true, inherited: inheritedOf(ws, id) })).inherited
    expect(said('copy')).toEqual({ says: '"sensor" has this from its definition "Sensing": change it there.', opens: 'Open Sensing', definition: 'def' })
    expect(said('lost')).toEqual({ says: '"sensor" has this from its definition: change it there.', opens: 'Open its definition' })
    expect(said('in')).toBeUndefined()
  })

  it('makes of several lines pasted into a row a row each, in its place while it is empty', () => {
    expect(rowsPasted({ text: ' -id: UUID\r\n\n+total: Money ', at: 0, rows: ['', 'b'] })).toEqual({ rows: ['-id: UUID', '+total: Money', 'b'], focus: 1 })
    expect(rowsPasted({ text: 'x\ny', at: 0, rows: ['a', 'b'] })).toEqual({ rows: ['a', 'x', 'y', 'b'], focus: 2 })
    for (const text of ['', 'one', '\n one \n']) expect(rowsPasted({ text, at: 0, rows: [''] })).toBeNull()
  })

  it('shows what is another workspace’s and leaves it (J99)', () => {
    const linked = asked('softwareSystem', {}, { edit: true, linked: 'Shop' })
    expect(ids(linked)).toEqual(['name', 'external', 'shape'])
    expect(boxFormMenu(linked).linked).toEqual({
      says: 'From Shop: change its name and description there. "Update from sources" on the Overview brings them here.',
      fixed: ['name', 'description', 'external'],
    })
    linked.details.description = 'Sells things'
    expect(ids(linked)).toEqual(['name', 'description', 'external', 'shape'])
  })

  it('wants a name for a new box, not for what goes by its text or has its name from elsewhere', () => {
    expect(missingOf(asked('box'), ' ')).toEqual({ name: 'Give it a name.' })
    expect(missingOf(asked('box'), 'API')).toBeUndefined()
    expect(missingOf(asked('box', {}, { edit: true }), '')).toBeUndefined()
    expect(missingOf(asked('box', {}, { linked: 'Shop' }), '')).toBeUndefined()
    expect(missingOf(asked('box', { shape: 'stickyNote' }), '')).toBeUndefined()
    expect(missingOf(asked('box', { shape: 'stickyNote', uml: 'Constraint' }), '')).toBeUndefined()
  })

  it('wants the name of a port added to a box, and has a field for it whatever else the form is made (J109)', () => {
    for (const made of [{ uml: 'Port' }, { uml: 'Constraint' }, { shape: 'stickyNote' }] as const) {
      const port = asked('box', made, { adds: 'port' })
      expect(ids(port)[0]).toBe('name')
      expect(missingOf(port, ' ')).toEqual({ name: 'Give it a name.' })
      expect(missingOf(port, 'orders')).toBeUndefined()
    }
  })

  it('wants the OCL of a constraint added to a box or a line, and has a field for it whatever else the form is made (J113, #42)', () => {
    const constraint = asked('box', { shape: 'stickyNote', uml: 'Constraint' }, { adds: 'constraint' })
    expect(missingOf(constraint, 'Of age')).toEqual({ 'uml.specification': 'Give it its OCL.' })
    constraint.details.uml.specification = ' inv: true '
    expect(missingOf(constraint, '')).toBeUndefined()
    const note = asked('box', { shape: 'stickyNote' }, { adds: 'constraint' })
    expect(ids(note)).toEqual(['name', 'uml.specification', 'description'])
    expect(missingOf(note, '')).toEqual({ 'uml.specification': 'Give it its OCL.' })
    const named = asked('box', { uml: 'Class' }, { adds: 'constraint' })
    expect(ids(named).slice(0, 3)).toEqual(['name', 'uml.specification', 'uml.stereotypes'])
    expect(missingOf(named, '')).toEqual({ name: 'Give it a name.' })
    expect(missingOf(named, 'Of age')).toEqual({ 'uml.specification': 'Give it its OCL.' })
  })
})
