// What the form of a box asks and what it saves by its fields (J127, J46, J56, J69, J84, J99; in UML J89, J105, J109, J110, J116; in SysML J140, J152, J172, J176): `boxForm` of
// `session_editor` and `boxSaved` with its `form`, against the web's form (apps/web session/boxFormMenu.ts,
// which AddObjectForm.vue shows; `WebBoxForm`), as JSON text: every shape "Add shape" offers, and the boxes of
// the corpus, their fields typed into and picked in by seed (#119, #105). An OCL constraint and what a profile's
// stereotypes ask are not known to the core yet: it says so by their name.
import { writeFileSync } from 'node:fs'
import { ROOT_VIEW_ID, SYSML_METACLASSES, UML_METACLASSES, emptyWorkspace, inheritedChangeProblem, isInherited, noteTitle, profilesOf, startHistory } from '@drillgram/model'
import type { ModelObject, SysmlMetaclass, UmlElement, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { sysmlBoxes, umlBoxes } from '../../../../apps/web/src/components/canvas/__tests__/everyPart'
import { SHAPE_LIBRARIES } from '../../../../apps/web/src/components/canvas/kinds'
import { rowsPasted } from '../../../../apps/web/src/session/boxFormMenu'
import { canonical, firstDifference } from '../canonical'
import type { BoxFormShown } from '../index'
import { drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { clientCounting } from './coreMeasure'
import { AT, bothOf, chains, core, historyOf, measured, oneChain, pick } from './sessionWorld'
import { WebBoxForm, isKnown, nameOfKind } from './webBoxForm'

const same = (ours: unknown, theirs: unknown, where: string) => {
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${where}: ${firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? `the order of keys, ${JSON.stringify(ours)}, ${JSON.stringify(theirs)}`}`)
}
const shownBy = (answer: ReturnType<typeof core.sessions.boxForm>): BoxFormShown => {
  if (!('form' in answer)) throw new Error(JSON.stringify(answer))
  return answer
}
const begun = (ws: Workspace = emptyWorkspace()) => {
  const client = clientCounting(measured)
  const both = bothOf(startHistory(ws), client.measure)
  core.sessions.set(both.handle, { person: true })
  return { ...both, client }
}
const holding = (...objects: ModelObject[]): Workspace => {
  const ws = emptyWorkspace()
  return { ...ws, model: { ...ws.model, objects } }
}

/** Boxes that are each of these in UML, beside classes that say something, one another's general one, and an interaction with a name. */
const inUml = (...kinds: UmlElement[]): Workspace => {
  const ws = holding(
    { id: 'order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Money' }, { name: 'id' }] } },
    { id: 'entity', kind: 'box', name: 'Entity', uml: { metaclass: 'Class', attributes: [{ name: 'id' }] } },
    { id: 'colour', kind: 'box', name: 'Colour', uml: { metaclass: 'Enumeration', literals: ['RED'] } },
    { id: 'clerk', kind: 'person', name: 'Clerk', uml: { metaclass: 'Actor' } },
    ...kinds.map((uml, i): ModelObject => ({ id: `b${i}`, kind: 'box', name: uml.metaclass, uml })),
  )
  ws.model.connections = [{ id: 'g', from: 'order', to: 'entity', uml: { metaclass: 'Generalization' } } as Workspace['model']['connections'][number]]
  const views = [...ws.views, { id: 'v1', name: 'Place an order', positions: {}, connections: [], notation: 'umlSequence', interaction: 'i1' } as unknown as Workspace['views'][number]]
  return { ...ws, views, interactions: { i1: { lifelines: [], fragments: [] }, i2: { lifelines: [], fragments: [] } } }
}
/** What `add` in `shapes` says a shape is in UML: a vertex which one, a new profile that it is applied. */
const umlOf = ({ uml, pseudostate }: { uml?: string; pseudostate?: string }) => (uml ? { metaclass: uml, ...(pseudostate && { kind: pseudostate }), ...(uml === 'Profile' && { applied: true }) } : undefined)
/** What is said of a class where the workspace has stereotypes of a profile to apply. */
const PROFILED = 'Stereotypes of a profile'
const WORDS = ['', ' ', 'Orders', ' orders ', 'Go', 'Go struct', 'C++ class', 'C', 'Zig  struct', 'Ωmega ẞ', '注文', 'Keeps **every** order\n\n- once']
/** Rows of a class as people type them: attributes, operations and literals, some read as neither. */
const FEATURES = ['', ' ', '-id: UUID', ' + total : Money [0..1] = 0 {readOnly} ', '/age: Integer', '#$count', 'RED', '+place(items: Item [*]): Order', 'cancel()', '~find(in id: UUID, out found: Boolean) {query}', 'place(', ': Order', '«key» id', 'name with spaces', '+Größe: 名前']
/** An object's slots (J110), and rows that read as none. */
const SLOTS = ['', ' ', 'total = 42', ' id=7 ', 'lines', 'total', 'id', 'a = b = c', '= 4', ' = ', 'total = ', "name = 'Ada  L'", 'Größe = 名']
/** How many and what a port, a part or an object is of. */
const TYPED = ['', ' ', 'Engine', ' Order ', 'Order', 'Item', '1..*', ' 0 .. 1 ', '*', '2', 'many', 'Größe']
/** What rows of SysML are made of, whole ones and broken: features, constraints, rows of a requirement. */
const PIECES = ['in ', 'out ', 'inout ', 'in', '<', 'm', '>', '<m> ', "'dry mass'", "'a\\'b'", "'", 'mass', 'fuel', ' ', ' ', '\t', '\u00a0', ':', ' : ', '~', 'Real', 'ISQ::MassValue', "'Systems Engineer'", '[', ']', '[1]', '[0..*]', '[ 2 .. 4 ]', '[]', ';', '{', '}', '{ v.mass <= 2000 }', '{ { x } }', '<= 2000', 'Größe', '名', ',', '\\']
const SYSML_ROWS = ['', ' ', 'mass : Real', ' in fuel : ~FuelPort ', "<m> 'dry mass' : Real[1]", 'wheels[4] : Wheel', 'fuelled : Fuelled { fuel > 0 }', '{ v.mass <= 2000 }', 'mass <= 2000', ': Fuelled', "se : 'Systems Engineer'", 'noise : Noise[0..1]', 'modularity', 'name with spaces']
const sysmlRow = (random: Random) => (random() < 0.5 ? pick(random, SYSML_ROWS) : Array.from({ length: 1 + Math.floor(random() * 7) }, () => pick(random, PIECES)).join(''))
/** Another value for a field, as somebody types or picks one. */
function another(random: Random, field: BoxFormShown['fields'][number], now: unknown): unknown {
  // A table is one of 89 shapes and has the most to compare.
  if (field.id === 'shape' && random() < 0.4) return 'table'
  if (field.id === 'uml.metaclass' && random() < 0.3) return pick(random, ['Class', 'Interface', 'Enumeration', 'DataType', 'InstanceSpecification', ''])
  if (field.id === 'uml.classifier' && field.suggests!.length > 0 && random() < 0.6) return pick(random, field.suggests!)
  if (field.id === 'uml.classifier' || field.id === 'uml.type' || field.id === 'uml.multiplicity') return pick(random, TYPED)
  if (field.id === 'uml.stereotypes' || field.id === 'uml.provided' || field.id === 'uml.required') return pick(random, ['', 'entity', ' entity, , remote ', '«key», IOrders', 'IOrders,IPayments'])
  if (field.id === 'sysml.metaclass' && now !== '' && random() < 0.8) return pick(random, field.choices!.slice(1)).value
  if (field.choices) return pick(random, field.choices).value
  if (field.as === 'check') return now !== true
  const row = field.id.startsWith('sysml.') ? sysmlRow : (from: Random) => pick(from, field.id === 'uml.slots' ? SLOTS : FEATURES)
  if (field.as === 'rows') return Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => (random() < 0.4 ? ((now as string[])[i] ?? '') : row(random)))
  if (field.as === 'columns') return Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => ({ name: pick(random, ['', 'id', ' total ', `c${i}`]), type: pick(random, ['', 'int']), key: pick(random, ['', 'primary']) }))
  if (field.id.startsWith('sysml.') && random() < 0.6) return sysmlRow(random)
  return pick(random, WORDS)
}

describe('what the form of a box asks and saves (J127, #119)', () => {
  it('asks for every shape "Add shape" offers what the web asks, and names the kind it does not know yet', () => {
    const { reference, handle } = begun()
    try {
      let known = 0
      for (const { kind, technology, shape, uml, pseudostate, sysml, pin } of SHAPE_LIBRARIES.flatMap((library) => library.shapes)) {
        const asked = { kind, ...(technology && { technology }), ...(shape && { shape }), ...(uml && { uml: umlOf({ uml, pseudostate }) }), ...(sysml && { sysml: { metaclass: sysml, ...(pin && { direction: pin, isParameter: true }) } }) }
        const ours = core.sessions.boxForm(handle, { new: asked })
        if (!isKnown(uml)) {
          expect(ours).toEqual({ unported: nameOfKind(uml!) })
          expect(core.sessions.boxSaved(handle, { new: asked, form: { name: 'a' } })).toEqual(ours)
          continue
        }
        same(ours, new WebBoxForm(reference.state().workspace, ROOT_VIEW_ID, { kind, technology, shape, uml, pseudostate, sysml, pin }).answer(), JSON.stringify(asked))
        known++
      }
      expect(known).toBeGreaterThan(170)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('says of a new container what a native form shows', () => {
    const { handle } = begun()
    try {
      const { fields, ...rest } = shownBy(core.sessions.boxForm(handle, { new: { kind: 'container' } }))
      expect(rest).toEqual({ title: 'New container', form: { name: '', description: '', technology: '', shape: '' }, open: [] })
      expect(fields.map(({ choices, ...field }) => ({ ...field, ...(choices && { choices: choices.length }) }))).toEqual([
        { id: 'name', as: 'text', label: 'Title' },
        { id: 'description', as: 'markdown', label: 'Description', hint: 'What it does. Markdown works.' },
        { id: 'technology', as: 'text', label: 'Technology', hint: 'e.g. Vue 3 or PostgreSQL' },
        { id: 'shape', as: 'choice', label: 'Shape', choices: 89, under: 'Style', asks: 'form' },
      ])
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks a class for its rows, each to type into, and keeps them and the outline’s field while another kind is tried (J89)', () => {
    const order: ModelObject = { id: 'order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', stereotypes: ['entity'], attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }] } }
    const { handle, client } = begun(holding(order))
    try {
      const first = shownBy(core.sessions.boxForm(handle, { box: 'order' }))
      expect({ title: first.title, form: first.form, open: first.open }).toEqual({
        title: 'Edit box',
        form: { name: 'Order', description: '', shape: '', 'uml.metaclass': 'Class', 'uml.isAbstract': false, 'uml.stereotypes': 'entity', 'uml.attributes': ['-id: UUID'], 'uml.operations': [''], 'uml.provided': '', 'uml.required': '' },
        open: ['Style'],
      })
      expect(first.fields.map(({ choices, ...field }) => ({ ...field, ...(choices && { choices: choices.length > 20 }) }))).toEqual([
        { id: 'name', as: 'text', label: 'Title' },
        { id: 'uml.stereotypes', as: 'text', label: 'Stereotypes', hint: 'Stereotypes, e.g. entity, remote' },
        { id: 'uml.attributes', as: 'rows', label: 'Attributes', row: 'Attribute', hint: '-id: UUID [0..1]' },
        { id: 'uml.operations', as: 'rows', label: 'Operations', row: 'Operation', hint: '+place(items: Item [*]): Order' },
        { id: 'uml.provided', as: 'text', label: 'Provided interfaces', hint: 'Provided interfaces, e.g. IOrders' },
        { id: 'uml.required', as: 'text', label: 'Required interfaces', hint: 'Required interfaces, e.g. IPayments' },
        { id: 'description', as: 'markdown', label: 'Description', hint: 'What it does. Markdown works.' },
        { id: 'uml.metaclass', as: 'choice', label: 'UML', title: 'What it is in UML', choices: true, under: 'Style', asks: 'form' },
        { id: 'uml.isAbstract', as: 'check', label: 'Abstract', under: 'Style' },
      ])
      const none = shownBy(core.sessions.boxForm(handle, { box: 'order', form: { ...first.form, 'uml.metaclass': '' }, changed: 'uml.metaclass' }))
      expect(none.fields.map((field) => field.id)).toEqual(['name', 'description', 'shape', 'uml.metaclass'])
      const again = shownBy(core.sessions.boxForm(handle, { box: 'order', form: { ...none.form, 'uml.metaclass': 'Class' }, changed: 'uml.metaclass' }))
      same(again, first, 'a class again')
      const saved = core.sessions.boxSaved(handle, { box: 'order', form: { ...first.form, 'uml.operations': ['+place()', 'cancel'] } }, client.measure)
      expect(saved).toMatchObject({ event: { details: { uml: { attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }], operations: [{ name: 'place', visibility: 'public' }, { name: 'cancel' }] } } } })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('says in a row what a card shows by its style: that a feature is static or abstract, and keeps it when the row is changed (J89)', () => {
    const order: ModelObject = { id: 'order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'count', type: 'Integer', isStatic: true }], operations: [{ name: 'place', isStatic: true, isAbstract: true }, { name: 'total', isAbstract: true }] } }
    const { reference, handle, client } = begun(holding(order))
    try {
      const ours = shownBy(core.sessions.boxForm(handle, { box: 'order' }))
      same(ours, new WebBoxForm(reference.state().workspace, ROOT_VIEW_ID, order).answer(), 'marks')
      expect(ours.form).toMatchObject({ 'uml.attributes': ['{static} count: Integer'], 'uml.operations': ['{static} {abstract} place()', '{abstract} total()'] })
      const form = { ...ours.form, 'uml.attributes': ['{static} count: Long'], 'uml.operations': ['{static} {abstract} place(now)', '{abstract} total()'] }
      const saved = core.sessions.boxSaved(handle, { box: 'order', form }, client.measure)
      expect(saved).toMatchObject({ event: { details: { uml: { attributes: [{ name: 'count', type: 'Long', isStatic: true }], operations: [{ name: 'place', parameters: [{ name: 'now' }], isStatic: true, isAbstract: true }, { name: 'total', isAbstract: true }] } } } })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks a part of SysML for what it says, a row each as SysML writes a feature, and says more of what is picked (J140, J176)', () => {
    const engine: ModelObject = { id: 'engine', kind: 'box', name: 'engine', sysml: { metaclass: 'PartUsage', type: 'Engine', multiplicity: '2', attributes: [{ name: 'dry mass', type: 'Real', shortName: 'm' }], origin: { source: 's', path: [0] } } }
    const { handle, client } = begun(holding(engine))
    try {
      const first = shownBy(core.sessions.boxForm(handle, { box: 'engine' }))
      expect({ title: first.title, form: first.form, open: first.open }).toEqual({
        title: 'Edit part',
        form: { name: 'engine', description: '', shape: '', 'sysml.metaclass': 'PartUsage', 'sysml.isAbstract': false, 'sysml.type': 'Engine', 'sysml.multiplicity': '2', 'sysml.direction': '', 'sysml.attributes': ["<m> 'dry mass' : Real"], 'sysml.ports': [''], 'sysml.shortName': '', 'sysml.doc': '' },
        open: [],
      })
      expect(first.fields.filter((field) => !field.choices)).toEqual([
        { id: 'name', as: 'text', label: 'Title' },
        { id: 'sysml.isAbstract', as: 'check', label: 'Abstract', title: 'SysML abstract' },
        { id: 'sysml.type', as: 'text', label: 'Type', hint: 'e.g. Engine' },
        { id: 'sysml.multiplicity', as: 'text', label: 'Multiplicity', hint: '1..*' },
        { id: 'sysml.attributes', as: 'rows', label: 'attributes', row: 'Attribute', hint: 'mass : Real' },
        { id: 'sysml.ports', as: 'rows', label: 'ports', row: 'Port', hint: 'in fuel : ~FuelPort' },
        { id: 'sysml.shortName', as: 'text', label: 'Short name', hint: 'e.g. V1' },
        { id: 'sysml.doc', as: 'lines', label: 'Doc', hint: 'What it is, as its doc comment says' },
        { id: 'description', as: 'markdown', label: 'Description', hint: 'What it does. Markdown works.' },
      ])
      const picked = shownBy(core.sessions.boxForm(handle, { box: 'engine', form: { ...first.form, 'sysml.metaclass': 'Package' }, changed: 'sysml.metaclass' }))
      expect({ title: picked.title, shape: picked.form['shape'], fields: picked.fields.map((field) => field.id) }).toEqual({ title: 'Edit package', shape: 'folder', fields: ['name', 'sysml.metaclass', 'sysml.shortName', 'sysml.doc', 'description'] })
      const saved = core.sessions.boxSaved(handle, { box: 'engine', form: { ...first.form, 'sysml.ports': ['in fuel : ~FuelPort'] } }, client.measure)
      expect(saved).toMatchObject({ event: { details: { sysml: { type: 'Engine', attributes: [{ name: 'dry mass', shortName: 'm', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort', direction: 'in', isConjugated: true }] } } } })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks every kind of SysML what the web asks, whatever it says, and reads each row typed as the web does', () => {
    const boxes = sysmlBoxes.map((sysml, i): ModelObject => ({ id: `b${i}`, kind: 'box', name: sysml.metaclass, sysml }))
    const { reference, handle, client } = begun(holding(...boxes))
    const random = seeded(140)
    const counts = { rows: 0, read: 0 }
    try {
      const { workspace } = reference.state()
      expect(boxes.map((box) => box.sysml!.metaclass)).toEqual([...SYSML_METACLASSES])
      for (const box of boxes) {
        const of = { box: box.id }
        const first = shownBy(core.sessions.boxForm(handle, of))
        same(first, new WebBoxForm(workspace, ROOT_VIEW_ID, box).answer(), box.name)
        for (let run = 0; run < 60; run++) {
          const theirs = new WebBoxForm(workspace, ROOT_VIEW_ID, box)
          const form = { ...first.form }
          // The first is saved as it is, with nothing typed.
          for (const field of run === 0 ? [] : first.fields.filter(({ id }) => id.startsWith('sysml.') && id !== 'sysml.metaclass')) {
            if (random() < 0.3) continue
            form[field.id] = another(random, field, form[field.id])
            theirs.put(field.id, form[field.id])
            if (field.as === 'rows') counts.rows += (form[field.id] as string[]).length
          }
          const event = reference.editor.editBox(box.id, theirs.name, theirs.said())
          same(core.sessions.boxSaved(handle, { ...of, form }, client.measure), { event }, `${box.name}, run ${run}, ${JSON.stringify(form)}`)
          const said = JSON.stringify(event.type === 'objectEdited' && event.details.sysml)
          counts.read += said.split('"type"').length - 1
        }
      }
      if (process.env['BOX_FIELDS_COUNTS']) writeFileSync(`${process.env['BOX_FIELDS_COUNTS']}.rows`, JSON.stringify(counts))
      expect(counts.rows).toBeGreaterThan(4100)
      expect(counts.read).toBeGreaterThan(2300)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks an object for its class and its slots, a port for what it is of, and a node for the interaction it stands for (J109, J110, J116)', () => {
    const { handle, client } = begun(inUml({ metaclass: 'InstanceSpecification', slots: [{ feature: 'id', value: '7' }] }, { metaclass: 'Port', type: 'Engine' }, { metaclass: 'InteractionUse' }, { metaclass: 'Pseudostate', kind: 'fork' }, { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total' }, { feature: 'id', value: '7' }, { feature: 'note' }] }))
    try {
      const asks = (box: string) => {
        const { form, fields } = shownBy(core.sessions.boxForm(handle, { box }))
        return { form, fields: fields.filter((field) => field.id.startsWith('uml.') && !['uml.metaclass', 'uml.stereotypes', 'uml.provided', 'uml.required'].includes(field.id)) }
      }
      const object = asks('b0')
      expect(object.fields).toEqual([
        { id: 'uml.classifier', as: 'text', label: 'Instance of', hint: 'Instance of, e.g. Order', suggests: ['Order', 'Entity', 'Colour'], asks: 'form' },
        { id: 'uml.slots', as: 'rows', label: 'Slots', row: 'Slot', hint: 'total = 42' },
      ])
      expect(object.form['uml.slots']).toEqual(['id = 7'])
      // Its class was typed: a slot to fill in for each attribute that has none, its own first, then those it inherits.
      const typed = shownBy(core.sessions.boxForm(handle, { box: 'b0', form: { ...object.form, 'uml.classifier': ' Order ' }, changed: 'uml.classifier' }))
      expect(typed.form['uml.slots']).toEqual(['id = 7', 'total = '])
      // One taken away does not come back with the next pick.
      const fewer = shownBy(core.sessions.boxForm(handle, { box: 'b0', form: { ...typed.form, 'uml.slots': ['id = 7'] }, changed: 'sysml.metaclass' }))
      expect(fewer.form['uml.slots']).toEqual(['id = 7'])
      const saved = core.sessions.boxSaved(handle, { box: 'b0', form: { ...typed.form, 'uml.slots': ['id = 7', 'total = 42'] } }, client.measure)
      // Another class: the slots the old one gave and nobody filled go again, what says something and what no class gave stays.
      const other = shownBy(core.sessions.boxForm(handle, { box: 'b0', form: { ...typed.form, 'uml.slots': ['id = 7', 'total = ', 'note = ', 'total'], 'uml.classifier': 'Entity' }, changed: 'uml.classifier' }))
      expect(other.form['uml.slots']).toEqual(['id = 7', 'note = ', 'total'])
      // An attribute the class has as its general class has it is one slot.
      const twice = shownBy(core.sessions.boxForm(handle, { box: 'b0', form: { ...object.form, 'uml.slots': [], 'uml.classifier': 'Order' }, changed: 'uml.classifier' }))
      expect(twice.form['uml.slots']).toEqual(['total = ', 'id = '])
      const old = shownBy(core.sessions.boxForm(handle, { box: 'b4', form: { ...asks('b4').form, 'uml.classifier': 'Entity' }, changed: 'uml.classifier' }))
      expect(old.form['uml.slots']).toEqual(['id = 7', 'note'])
      expect(saved).toMatchObject({ event: { details: { uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '7' }, { feature: 'total', value: '42' }] } } } })
      expect(asks('b1')).toMatchObject({ form: { 'uml.type': 'Engine', 'uml.multiplicity': '' }, fields: [{ id: 'uml.type', label: 'Type' }, { id: 'uml.multiplicity', label: 'Multiplicity' }] })
      expect(asks('b2')).toMatchObject({ form: { 'uml.interaction': '' }, fields: [{ id: 'uml.interaction', as: 'choice', choices: [{ value: '', label: 'A new one, made when it is opened' }, { value: 'i1', label: 'Place an order' }] }] })
      // Picked just now, a pseudostate is an initial one, and says so.
      const vertex = shownBy(core.sessions.boxForm(handle, { box: 'b1', form: { ...asks('b1').form, 'uml.metaclass': 'Pseudostate' }, changed: 'uml.metaclass' }))
      expect(vertex.form['uml.kind']).toBe('initial')
      expect(asks('b3')).toMatchObject({ form: { 'uml.kind': 'fork' }, fields: [{ id: 'uml.kind', as: 'choice', label: 'Pseudostate kind', under: 'Style' }] })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks every kind of UML what the web asks, whatever it says, and saves what is typed and picked as the web does', () => {
    // A stereotype is offered to the whole workspace, which is not known yet; a box can be made one all the same.
    const known = umlBoxes.filter((uml) => isKnown(uml.metaclass) && uml.metaclass !== 'Stereotype')
    const { reference, handle, client } = begun(inUml(...known))
    const random = seeded(109)
    const counts = { typed: 0, picked: 0, slots: 0 }
    try {
      const { workspace } = reference.state()
      expect(known.length).toBe(UML_METACLASSES.length - 2)
      for (const box of workspace.model.objects.filter(({ id }) => id.startsWith('b'))) {
        const of = { box: box.id }
        const first = shownBy(core.sessions.boxForm(handle, of))
        same(first, new WebBoxForm(workspace, ROOT_VIEW_ID, box).answer(), box.name)
        // An object has the most to say: its class, and a slot for each attribute.
        for (let run = 0; run < (box.uml!.metaclass === 'InstanceSpecification' ? 240 : 40); run++) {
          const theirs = new WebBoxForm(workspace, ROOT_VIEW_ID, box)
          let ours = first
          // The first is saved as it is, with nothing typed.
          for (let touch = 0; run > 0 && touch < 6; touch++) {
            const field = pick(random, ours.fields.filter(({ id }) => id.startsWith('uml.')))
            const value = another(random, field, ours.form[field.id])
            const form = { ...ours.form, [field.id]: value }
            if (field.id === 'uml.metaclass' && !isKnown(value as string)) continue
            theirs.put(field.id, value)
            const where = `${box.name}, run ${run}, ${field.id} ${JSON.stringify(value)}`
            ours = field.asks ? shownBy(core.sessions.boxForm(handle, { ...of, form, changed: field.id })) : { ...ours, form }
            if (field.asks) same(ours, theirs.answer(), where)
            counts[field.asks ? 'picked' : 'typed']++
          }
          const event = reference.editor.editBox(box.id, theirs.name, theirs.said())
          same(core.sessions.boxSaved(handle, { ...of, form: ours.form }, client.measure), { event }, `${box.name}, run ${run}, ${JSON.stringify(ours.form)}`)
          counts.slots += JSON.stringify(event).split('"feature"').length - 1
        }
      }
      if (process.env['BOX_FIELDS_COUNTS']) writeFileSync(`${process.env['BOX_FIELDS_COUNTS']}.uml`, JSON.stringify(counts))
      for (const [what, floor] of Object.entries(UML_FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('shows what a part has from its definition, says where it is changed, and saves nothing of it (J152, J172)', () => {
    const box = (id: string, name: string, metaclass: SysmlMetaclass, more: Partial<ModelObject> = {}): ModelObject => ({ id, kind: 'box', name, sysml: { metaclass }, ...more })
    const { reference, handle, client } = begun(holding(box('def', 'Sensing', 'PartDefinition'), box('lens', 'lens', 'PartUsage', { parent: 'def' })))
    try {
      for (const event of [{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'sensor', details: { sysml: { metaclass: 'PartUsage', type: 'Sensing' } } }] as WorkspaceEvent[]) {
        reference.store.dispatch(event)
        core.sessions.event(handle, event, AT)
      }
      const { workspace } = reference.state()
      const copy = workspace.model.objects.find(isInherited)!
      const ours = shownBy(core.sessions.boxForm(handle, { box: copy.id }))
      same(ours, new WebBoxForm(workspace, ROOT_VIEW_ID, copy).answer(), 'inherited')
      expect(ours.inherited).toEqual({ says: '"sensor" has this from its definition "Sensing": change it there.', opens: 'Open Sensing', definition: 'def' })
      const theirs = inheritedChangeProblem(workspace, reference.editor.editBox(copy.id, 'iris', {}))
      expect(core.sessions.boxSaved(handle, { box: copy.id, form: { ...ours.form, name: 'iris' } }, client.measure)).toEqual({ refused: theirs })
      expect(theirs).toContain('change it there')
    } finally {
      core.sessions.free(handle)
    }
  })

  it('makes of lines pasted into a row the rows the web makes of them', () => {
    const { handle } = begun()
    const random = seeded(89)
    let pasted = 0
    try {
      for (let run = 0; run < 1500; run++) {
        const rows = Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(random, FEATURES))
        const text = Array.from({ length: Math.floor(random() * 4) }, () => pick(random, [...FEATURES, '\t', '\u00a0', 'a\rb'])).join(pick(random, ['\n', '\r\n', '\n\n', '\r']))
        const asked = { text, at: Math.floor(random() * rows.length), rows }
        const theirs = rowsPasted(asked)
        same(core.sessions.rowsPasted(handle, asked), theirs, JSON.stringify(asked))
        if (theirs) pasted++
      }
      expect(pasted).toBeGreaterThan(400)
      expect(core.sessions.rowsPasted(handle, { text: 'a\nb', at: 1, rows: [''] })).toEqual({ refused: 'The form has no row 1.' })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('keeps a table’s columns while its form tries another shape', () => {
    const { handle } = begun(holding({ id: 'orders', kind: 'box', name: 'orders', shape: 'table', columns: [{ name: 'id', key: 'primary' }] }))
    try {
      const first = shownBy(core.sessions.boxForm(handle, { box: 'orders' }))
      expect(first.form['columns']).toEqual([{ name: 'id', type: '', key: 'primary' }])
      const page = shownBy(core.sessions.boxForm(handle, { box: 'orders', form: { ...first.form, shape: 'page' }, changed: 'shape' }))
      expect(page.fields.map((field) => field.id)).toEqual(['name', 'description', 'shape'])
      const again = shownBy(core.sessions.boxForm(handle, { box: 'orders', form: { ...page.form, shape: 'table' }, changed: 'shape' }))
      same(again, first, 'a table again')
    } finally {
      core.sessions.free(handle)
    }
  })

  it('shows what is another workspace’s and saves it as it is, whatever the form says (J99)', () => {
    const shop: ModelObject = { id: 'shop', kind: 'softwareSystem', name: 'Shop', description: 'Sells', sources: [{ workspace: 'a', workspaceName: 'Trade', id: 'x' }, { workspace: 'b', workspaceName: 'Tills', id: 'y' }] }
    const { reference, handle, client } = begun(holding(shop))
    try {
      const ours = shownBy(core.sessions.boxForm(handle, { box: 'shop' }))
      same(ours, new WebBoxForm(reference.state().workspace, ROOT_VIEW_ID, shop).answer(), 'linked')
      expect(ours.linked).toMatchObject({ says: expect.stringMatching(/^From Trade and Tills: /), fixed: ['name', 'description', 'external'] })
      const saved = core.sessions.boxSaved(handle, { box: 'shop', form: { ...ours.form, name: 'Mine', external: true, shape: 'cloud' } }, client.measure)
      expect(saved).toMatchObject({ event: { name: 'Shop', details: { description: 'Sells', external: false, shape: 'cloud' } } })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('refuses a form of nothing and of a box or a kind there is not', () => {
    const { handle } = begun()
    try {
      expect(core.sessions.boxForm(handle, { box: 'nobody' })).toEqual({ refused: 'There is no box nobody.' })
      expect(core.sessions.boxForm(handle, {} as never)).toEqual({ refused: 'A form is of a box or of a kind.' })
      expect(core.sessions.boxForm(handle, { new: { kind: 'ship' } })).toEqual({ refused: 'There is no kind of box ship.' })
      expect(core.sessions.boxSaved(handle, { box: 'nobody', form: {} })).toEqual({ refused: 'There is no box nobody.' })
    } finally {
      core.sessions.free(handle)
    }
  })

  // The same seeds in parts, so that a part takes seconds and says where it was.
  const counts = { edited: 0, added: 0, unported: 0, picked: 0, typed: 0, tables: 0, notes: 0, code: 0, classes: 0, otherUml: 0, umlPicked: 0, sysml: 0, sysmlPicked: 0, untouched: 0, missing: 0, measured: 0 }
  it.each([0, 1, 2])('asks and saves what the web does, on the boxes of the corpus with fields by seed, part %i', (part) => {
    const all = oneChain(chains())
    for (let start = part * 300; start < (part + 1) * 300; start++) {
      const random = drawnFor(`box fields ${start}`)
      const chain = all(random)
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(historyOf(chain.base, chain.events), client.measure)
      const where = `${chain.file}, start ${start}`
      try {
        const view = random() < 0.3 ? ROOT_VIEW_ID : pick(random, reference.state().workspace.views).id
        reference.view = view
        core.sessions.set(handle, { view, person: true })
        // Few workspaces of the corpus are in SysML or in the rarer kinds of UML: some boxes are made it first, saying all their kind can.
        const made = reference.state().workspace.model.objects.filter((object) => !object.sysml && !object.uml && Object.hasOwn(reference.editor.view().positions, object.id))
        if (random() < 0.7 && made.length > 0) {
          const object = pick(random, made)
          const event = reference.editor.editBox(object.id, object.name, random() < 0.5 ? { sysml: pick(random, sysmlBoxes) } : { uml: pick(random, umlBoxes) })
          reference.store.dispatch(event)
          core.sessions.event(handle, JSON.parse(JSON.stringify(event)) as WorkspaceEvent, AT)
        }
        const { workspace } = reference.state()
        const shown = workspace.model.objects.filter((object) => Object.hasOwn(reference.editor.view().positions, object.id))
        // The stereotypes of profiles come with their own form.
        const profiled = profilesOf(workspace).some((profile) => profile.stereotypes.length > 0)
        const known = (object: ModelObject) => isKnown(object.uml?.metaclass) && !(object.uml && profiled)
        const plain = shown.filter(known)
        const classes = plain.filter((object) => object.uml)
        const sysml = plain.filter((object) => object.sysml)
        // Most of the time a box whose form is known, where there is one: the others are only named.
        const some = random() < 0.8 && sysml.length > 0 ? sysml : random() < 0.6 && classes.length > 0 ? classes : random() < 0.9 && plain.length > 0 ? plain : shown
        const box = shown.length > 0 && random() < 0.75 ? pick(random, some) : undefined
        const shape = pick(random, SHAPE_LIBRARIES.filter((library, at) => at < 5 || (random() < 0.5 && library.shapes.some((one) => one.sysml))).flatMap((library) => library.shapes))
        const fresh = { kind: shape.kind, ...(shape.technology && { technology: shape.technology }), ...(shape.shape && { shape: shape.shape }) }
        const uml = umlOf(shape)
        const of = box ? { box: box.id } : { new: { ...fresh, ...(uml && { uml }), ...(shape.sysml && { sysml: { metaclass: shape.sysml, ...(shape.pin && { direction: shape.pin, isParameter: true }) } }) } }
        const first = core.sessions.boxForm(handle, of)
        const is = box ? box.uml?.metaclass : shape.uml
        if (is && (!isKnown(is) || profiled)) {
          expect(first, where).toEqual({ unported: isKnown(is) ? PROFILED : nameOfKind(is) })
          expect(core.sessions.boxSaved(handle, { ...of, form: { name: 'a' } }, client.measure), where).toEqual(first)
          counts.unported++
          continue
        }
        const theirs = new WebBoxForm(workspace, view, box ?? { ...fresh, uml: shape.uml, pseudostate: shape.pseudostate, sysml: shape.sysml, pin: shape.pin })
        same(first, theirs.answer(), where)
        let ours = shownBy(first)
        const touches = random() < 0.25 ? 0 : 1 + Math.floor(random() * 5)
        for (let touch = 0; touch < touches; touch++) {
          const rows = ours.fields.find((one) => one.id === 'columns')
          // What is another workspace's takes nothing (J99).
          const free = ours.fields.filter((one) => !ours.linked?.fixed.includes(one.id))
          if (free.length === 0) break
          const field = rows && random() < 0.3 ? rows : pick(random, free)
          const value = another(random, field, ours.form[field.id])
          const form = { ...ours.form, [field.id]: value }
          if (field.id === 'uml.metaclass' && value !== '' && (profiled || !isKnown(value as string))) {
            expect(core.sessions.boxForm(handle, { ...of, form, changed: field.id }), where).toEqual({ unported: isKnown(value as string) ? PROFILED : nameOfKind(value as string) })
            counts.unported++
            continue
          }
          if (field.id === 'sysml.metaclass') counts.sysmlPicked++
          if (field.id === 'uml.metaclass') counts.umlPicked++
          theirs.put(field.id, value)
          // What asks for nothing is in the form the client holds, and is there when the next is asked.
          ours = field.asks ? shownBy(core.sessions.boxForm(handle, { ...of, form, changed: field.id })) : { ...ours, form }
          counts[field.asks ? 'picked' : 'typed']++
          if (field.asks) same(ours, theirs.answer(), `${where}, ${field.id} ${JSON.stringify(value)}`)
        }
        if (ours.fields.some((field) => field.id === 'columns')) counts.tables++
        if (ours.title.endsWith('sticky note')) counts.notes++
        if (ours.fields.some((field) => field.id === 'language')) counts.code++
        if (ours.fields.some((field) => field.id === 'uml.attributes')) counts.classes++
        else if (theirs.details.uml.metaclass !== '') counts.otherUml++
        if (theirs.details.sysml.metaclass !== '') counts.sysml++
        const at = random() < 0.5 ? { x: Math.round(random() * 1000), y: Math.round(random() * 600) } : undefined
        const saved = core.sessions.boxSaved(handle, { ...of, form: ours.form, ...(!box && at && { at }) }, client.measure)
        const missing = theirs.missing()
        if (missing !== undefined) {
          same(saved, { missing: { name: missing } }, where)
          counts.missing++
          continue
        }
        if (box && isInherited(box)) {
          same(saved, { refused: inheritedChangeProblem(workspace, reference.editor.editBox(box.id, theirs.name, theirs.said())) }, `${where}, inherited`)
          continue
        }
        const event = box ? reference.editor.editBox(box.id, theirs.name, theirs.said()) : reference.editor.addBox(theirs.kind, theirs.name, theirs.said(), at)
        same(saved, { event }, `${where}, saved`)
        if (client.asked > 0) counts.measured++
        counts[box ? 'edited' : 'added']++
        if (!('event' in saved)) throw new Error(where)
        reference.store.dispatch(event)
        core.sessions.event(handle, saved.event as WorkspaceEvent, AT)
        const after = reference.state().workspace
        const now = (core.sessions.shown(handle).workspace as Workspace).model
        if (canonical(now) !== canonical(after.model)) expect.fail(`${where}, applied: ${firstDifference(now, JSON.parse(JSON.stringify(after.model)))}`)
        if (box && touches === 0) {
          // A plain note is named by its text, whatever a file or an agent called it.
          const name = box.shape === 'stickyNote' && !box.uml && !box.sysml ? noteTitle(box.description ?? '') : box.name
          expect(after.model.objects.find((object) => object.id === box.id), `${where}, nothing typed`).toEqual({ ...box, name })
          counts.untouched++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (part < 2) return
    if (process.env['BOX_FIELDS_COUNTS']) writeFileSync(process.env['BOX_FIELDS_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(core.sessions.kept()).toBe(0)
  })
})

/** Half of what ran on 2026-12-30 (BOX_FIELDS_COUNTS=<file> writes it there). */
const FLOORS = { edited: 299, added: 45, unported: 9, picked: 194, typed: 781, tables: 35, notes: 13, code: 14, classes: 44, otherUml: 87, umlPicked: 53, sysml: 102, sysmlPicked: 25, untouched: 81, missing: 96, measured: 1 }
const UML_FLOORS = { typed: 2722, picked: 1504, slots: 112 }
