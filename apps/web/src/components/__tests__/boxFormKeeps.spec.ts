import { mount } from '@vue/test-utils'
import { beforeAll, describe, expect, it } from 'vitest'
import { nextTick, reactive } from 'vue'
import {
  BOX_SHAPES,
  CARD,
  ELEMENT_KINDS,
  ROOT_VIEW_ID,
  SYSML_CONNECTION_METACLASSES,
  SYSML_CONNECTION_PARTS,
  SYSML_ELEMENT_PARTS,
  UML_CONNECTION_METACLASSES,
  applyEvent,
  canHaveShape,
  constraintName,
  emptyWorkspace,
  isSysmlBehaviourLine,
  tidySysmlConnection,
  tidyUmlConnection,
} from '@drillgram/model'
import type { ModelObject, ObjectDetails, SysmlElement, UmlElement, Workspace } from '@drillgram/model'
import { loadOcl } from '../../lib/lazyModel'
import type { BoxFormAsked } from '../../session/boxFormMenu'
import { sessionEditor } from '../../session/editor'
import { memoryStore } from '../../session/memoryStore'
import { openSession } from '../../session/session'
import type { Platform } from '../../session/session'
import AddObjectForm from '../AddObjectForm.vue'
import { sysmlBoxes, umlBoxes } from '../canvas/__tests__/everyPart'
import { boxDetailsOf, boxFormOf, boxSaid } from '../canvas/boxForm'
import { sysmlLineFormOf, sysmlOfLineForm } from '../canvas/sysmlLineForm'
import { endsFormOf, relationshipKindOf, umlOfKind } from '../canvas/umlForm'

// A form opened and saved with nothing typed changes nothing, whatever the box is and whoever gave it
// what it says: an import or an agent says things a form shows no field for, and those stay.

// The form of a constraint asks for OCL's parser and waits for nothing: it is there before, or it would
// still be on its way when the last test is over.
beforeAll(async () => void (await loadOcl()))

const platform: Platform = { cardRoom: () => CARD, labelSize: (text) => ({ width: text.length * 7 + 12, height: 22 }), engine: () => undefined }

/** A workspace of one box with these details; a constraint is named by its text. */
function boxOf(kind: ModelObject['kind'], details: ObjectDetails): Workspace {
  const name = details.uml?.metaclass === 'Constraint' ? constraintName(details.uml.specification!) : 'Box'
  return applyEvent(emptyWorkspace(), { type: 'objectAdded', view: ROOT_VIEW_ID, kind, name, details })
}

/** The box after its form was opened, `typed` into and saved, as the editor does it (DiagramEditor.vue). */
async function saved(ws: Workspace, typed: (details: ReturnType<typeof boxDetailsOf>) => void = () => {}, classes?: BoxFormAsked['classes']): Promise<ModelObject> {
  const before = ws.model.objects[0]!
  const details = reactive(boxDetailsOf(before))
  const form = mount(AddObjectForm, { props: { kind: before.kind, edit: true, name: before.name, details, classes, umlInUse: true, sysmlInUse: true } })
  await nextTick()
  typed(details)
  await nextTick()
  await form.trigger('submit')
  expect(form.emitted('add')).toHaveLength(1)
  form.unmount()
  return applyEvent(ws, sessionEditor(openSession(memoryStore(ws)), platform).editBox(before.id, before.name, boxSaid(details, before))).model.objects[0]!
}

describe('the form of a box, opened and saved with nothing typed', () => {
  it('asks after every part a box of a SysML metaclass has', () => {
    for (const sysml of sysmlBoxes) expect(Object.keys(sysml).sort(), sysml.metaclass).toEqual(['metaclass', ...SYSML_ELEMENT_PARTS[sysml.metaclass].filter((part) => part !== 'inherited')].sort())
  })

  it.each(sysmlBoxes.map((sysml): [string, SysmlElement] => [sysml.metaclass, sysml]))('keeps all a SysML %s says', async (_, sysml) => {
    const ws = boxOf('box', { sysml })
    expect(await saved(ws)).toEqual(ws.model.objects[0])
  })

  it.each(umlBoxes.map((uml): [string, UmlElement] => [uml.metaclass, uml]))('keeps all a UML %s says', async (_, uml) => {
    const ws = boxOf('box', { uml })
    expect(await saved(ws)).toEqual(ws.model.objects[0])
  })

  it('drops what only the kind it was could say when another UML kind is picked, as it did', async () => {
    const ws = boxOf('box', { uml: umlBoxes.find(({ metaclass }) => metaclass === 'Port')! })
    expect(ws.model.objects[0]!.uml).toMatchObject({ visibility: 'private', type: 'Engine' })
    const { uml } = await saved(ws, (details) => (details.uml.metaclass = 'Property'))
    expect(uml).toMatchObject({ metaclass: 'Property', type: 'Engine', multiplicity: '1..*' })
    for (const part of ['visibility', 'isAbstract', 'attributes', 'operations', 'literals']) expect(uml).not.toHaveProperty(part)
  })

  it('keeps the slot of an object whose feature has a = in its name', async () => {
    const ws = boxOf('box', { uml: { metaclass: 'InstanceSpecification', slots: [{ feature: 'a=b', value: '1' }, { feature: 'c' }] } })
    expect(await saved(ws)).toEqual(ws.model.objects[0])
  })

  it('leaves no empty slot of the class an object was of when it is made one of another, and keeps what says something (J110)', async () => {
    const ws = boxOf('box', { uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '7' }, { feature: 'total' }, { feature: 'paid', value: 'true' }, { feature: 'note' }] } })
    const classes = [{ name: 'Order', attributes: ['id', 'total', 'paid'] }, { name: 'Item', attributes: ['id', 'price'] }]
    const { uml } = await saved(ws, (details) => (details.uml.classifier = 'Item'), classes)
    expect(uml).toEqual({ metaclass: 'InstanceSpecification', classifier: 'Item', slots: [{ feature: 'id', value: '7' }, { feature: 'paid', value: 'true' }, { feature: 'note' }, { feature: 'price' }] })
    // Opened and saved with nothing typed, it is as it was.
    expect(await saved(ws, undefined, classes)).toEqual(ws.model.objects[0])
  })

  // The connection of three ends or more (docs/agents/sysml.md, "N-ary connections") comes from an import
  // or an agent: no library offers it, so its form names it where the box is one, and no other box's does.
  it.each([['ConnectionUsage', 'Connection (n-ary)'], ['InterfaceUsage', 'Interface (n-ary)']] as const)('names the kind of a %s, and offers it to no other box', async (metaclass, label) => {
    const kindOf = (sysml: SysmlElement) => {
      const object = boxOf('box', { sysml }).model.objects[0]!
      const form = mount(AddObjectForm, { props: { kind: 'box', edit: true, name: 'Box', details: reactive(boxDetailsOf(object)), umlInUse: true, sysmlInUse: true } })
      const select = form.get<HTMLSelectElement>('select[title="What it is in SysML v2"]').element
      return { shown: select.selectedOptions[0]?.textContent, group: select.selectedOptions[0]?.parentElement?.getAttribute('label'), offered: [...select.options].map((option) => option.textContent) }
    }
    expect(kindOf({ metaclass })).toMatchObject({ shown: label, group: 'Interconnection' })
    expect(kindOf({ metaclass: 'PartUsage' }).offered).not.toContain(label)
  })

  it('drops what only a connection of three ends has when another kind is picked, as "Change kind…" does (J122)', async () => {
    const ws = boxOf('box', { sysml: sysmlBoxes.find(({ metaclass }) => metaclass === 'ConnectionUsage')! })
    const after = await saved(ws, (details) => (details.sysml.metaclass = 'PartUsage'))
    expect(after.sysml).toMatchObject({ metaclass: 'PartUsage', type: 'Engine' })
    expect(after.sysml).not.toHaveProperty('flows')
  })

  it.each(BOX_SHAPES.map((shape) => [shape]))('keeps the outline %s a box was given, what it is in UML and in SysML beside it', async (shape) => {
    for (const of of [{ uml: umlBoxes[0]! }, { sysml: sysmlBoxes[0]! }, {}]) {
      // A plain note is named by its text.
      const ws = boxOf('box', { ...of, shape, ...(!('uml' in of || 'sysml' in of) && { description: 'Box' }), ...(shape === 'table' && { columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'at' }] }) })
      expect(JSON.stringify(await saved(ws)), Object.keys(of)[0] ?? 'plain').toBe(JSON.stringify(ws.model.objects[0]))
    }
  })

  it('gives a box the outline of the kind picked in the form, and a new one that of the kind it starts as', async () => {
    const after = await saved(boxOf('box', { uml: { metaclass: 'Class' }, shape: 'cylinder' }), (details) => (details.uml.metaclass = 'Package'))
    expect(after).toMatchObject({ uml: { metaclass: 'Package' }, shape: 'folder' })
    expect(await saved(boxOf('box', { sysml: { metaclass: 'PartUsage' }, shape: 'cylinder' }), (details) => (details.sysml.metaclass = 'Package'))).toMatchObject({ shape: 'folder' })
    const details = reactive(boxFormOf({ kind: 'box', uml: 'UseCase' }))
    mount(AddObjectForm, { props: { kind: 'box', name: '', details, umlInUse: true } })
    await nextTick()
    expect(details.shape).toBe('circle')
  })

  it('keeps all a box of any kind says', async () => {
    for (const kind of ELEMENT_KINDS) {
      const ws = boxOf(kind, { description: 'What\n\nit **does**', technology: 'Go struct', external: true, instances: '1..10', ...(canHaveShape(kind) && { shape: 'hexagon' as const }) })
      expect(await saved(ws), kind).toEqual(ws.model.objects[0])
    }
  })
})

describe('the form of a line, opened and saved with nothing typed', () => {
  const end = (more: object) => ({ multiplicity: '1..*', role: 'orders', navigable: false, ...more })
  it.each(UML_CONNECTION_METACLASSES.flatMap((metaclass) => ['', 'shared', 'composite', 'private', 'assembly', 'delegation'].map((said): [string, string] => [metaclass, said])))('keeps all a UML %s says (%s)', (metaclass, said) => {
    const aggregation = metaclass === 'Association' && (said === 'shared' || said === 'composite') ? { aggregation: said } : {}
    const uml = tidyUmlConnection({
      metaclass, source: end(aggregation), target: end({ navigable: true }), extensionPoint: 'Paid', trigger: 'tick', guard: 'x > 0', effect: 'log', interrupting: true, association: 'places',
      ...(said === 'private' && { visibility: said }), ...((said === 'assembly' || said === 'delegation') && { kind: said }),
    })!
    expect(umlOfKind(relationshipKindOf(uml), endsFormOf(uml), uml)).toEqual(uml)
  })

  it.each(SYSML_CONNECTION_METACLASSES.map((metaclass) => [metaclass]))('keeps all a SysML %s says', (metaclass) => {
    const sysml = tidySysmlConnection({
      metaclass, item: 'Fuel', type: 'FuelLine', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn', multiplicity: '0..1', trigger: 'tick', guard: 'x > 0', effect: 'log', sourceEnd: 'l', targetEnd: 'p', inherited: 'connection-1',
      flows: [{ kind: 'flow', item: 'Fuel', text: 'flow of Fuel from a.x to b.y;' }, { kind: 'message', name: 'ping', type: 'Ping', isReversed: true }],
    })!
    expect(Object.keys(sysml).sort()).toEqual(['metaclass', ...SYSML_CONNECTION_PARTS[metaclass]].sort())
    const { trigger, guard, effect } = sysml
    expect(isSysmlBehaviourLine(metaclass) ? tidySysmlConnection({ metaclass, trigger, guard, effect }) : sysmlOfLineForm(sysmlLineFormOf(sysml), sysml)).toEqual(sysml)
  })
})

// A class or a part drawn as a sticky note is one all the same: only a box that is nothing in UML or in
// SysML is a note, its text alone (J69).
describe('the form of a box drawn as a sticky note', () => {
  const formOf = (details: ObjectDetails) => {
    const object = boxOf('box', details).model.objects[0]!
    const form = mount(AddObjectForm, { props: { kind: 'box', edit: true, name: object.name, details: reactive(boxDetailsOf(object)), umlInUse: true, sysmlInUse: true } })
    const labelled = form.findAll('input, select, textarea').map((field) => field.attributes('aria-label') ?? (field.element as HTMLInputElement).labels?.[0]?.textContent?.trim())
    const said = { title: form.attributes('aria-label'), fields: labelled, parts: form.findAll('[role=group]').map((part) => part.attributes('aria-label')) }
    form.unmount()
    return said
  }

  it.each([...umlBoxes.map((uml): [string, ObjectDetails] => [`UML ${uml.metaclass}`, { uml }]), ...sysmlBoxes.map((sysml): [string, ObjectDetails] => [`SysML ${sysml.metaclass}`, { sysml }])])('is the form of a %s, as with another outline', (_, details) => {
    const note = formOf({ ...details, shape: 'stickyNote' })
    expect(note).toEqual(formOf({ ...details, shape: 'hexagon' }))
    expect(note.title).not.toContain('sticky note')
    expect(note.fields.length).toBeGreaterThan(1)
  })

  it.each([...umlBoxes.filter(({ metaclass }) => metaclass !== 'Constraint').map((uml): [string, ObjectDetails] => [`UML ${uml.metaclass}`, { uml }]), ...sysmlBoxes.map((sysml): [string, ObjectDetails] => [`SysML ${sysml.metaclass}`, { sysml }])])('leaves a %s its name when it is saved', async (_, details) => {
    const ws = boxOf('box', { ...details, shape: 'stickyNote', description: 'What it does' })
    expect(await saved(ws)).toEqual(ws.model.objects[0])
  })

  it('is a note\'s own where the box is nothing in UML or SysML: its text alone, which names it', async () => {
    expect(formOf({ shape: 'stickyNote', description: 'Ask Ann' })).toEqual({ title: 'Edit sticky note', fields: ['Note'], parts: [] })
    expect(await saved(boxOf('box', { shape: 'stickyNote', description: 'Ask Ann' }))).toMatchObject({ name: 'Ask Ann', shape: 'stickyNote', description: 'Ask Ann' })
  })
})
