// What the form of a box asks and what it saves by its fields (J127, J46, J56, J69, J84, J99): `boxForm` of
// `session_editor` and `boxSaved` with its `form`, against the web's form (apps/web session/boxFormMenu.ts,
// which AddObjectForm.vue shows; `WebBoxForm`), as JSON text: every shape "Add shape" offers, and the boxes of
// the corpus, their fields typed into and picked in by seed (#119, #105). A kind of UML or SysML has fields the
// core does not know yet: it says so by the kind's name.
import { writeFileSync } from 'node:fs'
import { ROOT_VIEW_ID, emptyWorkspace, noteTitle, profilesOf, startHistory } from '@drillgram/model'
import type { ModelObject, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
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

/** What is said of a class where the workspace has stereotypes of a profile to apply. */
const PROFILED = 'Stereotypes of a profile'
const WORDS = ['', ' ', 'Orders', ' orders ', 'Go', 'Go struct', 'C++ class', 'C', 'Zig  struct', 'Ωmega ẞ', 'Keeps **every** order\n\n- once']
/** Rows of a class as people type them: attributes, operations and literals, some read as neither. */
const FEATURES = ['', ' ', '-id: UUID', ' + total : Money [0..1] = 0 {readOnly} ', '/age: Integer', '#$count', 'RED', '+place(items: Item [*]): Order', 'cancel()', '~find(in id: UUID, out found: Boolean) {query}', 'place(', ': Order', '«key» id', 'name with spaces', '+Größe: 名前']
/** Another value for a field, as somebody types or picks one. */
function another(random: Random, field: BoxFormShown['fields'][number], now: unknown): unknown {
  // A table is one of 89 shapes and has the most to compare.
  if (field.id === 'shape' && random() < 0.4) return 'table'
  if (field.id === 'uml.metaclass' && random() < 0.7) return pick(random, ['Class', 'Interface', 'Enumeration', 'DataType', ''])
  if (field.id === 'uml.stereotypes' || field.id === 'uml.provided' || field.id === 'uml.required') return pick(random, ['', 'entity', ' entity, , remote ', '«key», IOrders', 'IOrders,IPayments'])
  if (field.choices) return pick(random, field.choices).value
  if (field.as === 'check') return now !== true
  if (field.as === 'rows') return Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => (random() < 0.4 ? ((now as string[])[i] ?? '') : pick(random, FEATURES)))
  if (field.as === 'columns') return Array.from({ length: 1 + Math.floor(random() * 4) }, (_, i) => ({ name: pick(random, ['', 'id', ' total ', `c${i}`]), type: pick(random, ['', 'int']), key: pick(random, ['', 'primary']) }))
  return pick(random, WORDS)
}

describe('what the form of a box asks and saves (J127, #119)', () => {
  it('asks for every shape "Add shape" offers what the web asks, and names the kind it does not know yet', () => {
    const { reference, handle } = begun()
    try {
      let known = 0
      for (const { kind, technology, shape, uml, sysml } of SHAPE_LIBRARIES.flatMap((library) => library.shapes)) {
        const asked = { kind, ...(technology && { technology }), ...(shape && { shape }), ...(uml && { uml: { metaclass: uml } }), ...(sysml && { sysml: { metaclass: sysml } }) }
        const ours = core.sessions.boxForm(handle, { new: asked })
        if (sysml || !isKnown(uml)) {
          expect(ours).toEqual({ unported: sysml ? nameOfKind('sysml', sysml) : nameOfKind('uml', uml!) })
          expect(core.sessions.boxSaved(handle, { new: asked, form: { name: 'a' } })).toEqual(ours)
          continue
        }
        same(ours, new WebBoxForm(reference.state().workspace, ROOT_VIEW_ID, { kind, technology, shape, uml }).answer(), JSON.stringify(asked))
        known++
      }
      expect(known).toBeGreaterThan(80)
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
  const counts = { edited: 0, added: 0, unported: 0, picked: 0, typed: 0, tables: 0, notes: 0, code: 0, classes: 0, uml: 0, sysml: 0, untouched: 0, missing: 0, measured: 0 }
  it.each([0, 1, 2])('asks and saves what the web does, on the boxes of the corpus with fields by seed, part %i', (part) => {
    const all = oneChain(chains())
    for (let start = part * 300; start < (part + 1) * 300; start++) {
      const random = drawnFor(`box fields ${start}`)
      const chain = all(random)
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(historyOf(chain.base, chain.events), client.measure)
      const where = `${chain.file}, start ${start}`
      try {
        const { workspace } = reference.state()
        const view = random() < 0.3 ? ROOT_VIEW_ID : pick(random, workspace.views).id
        reference.view = view
        core.sessions.set(handle, { view, person: true })
        const shown = workspace.model.objects.filter((object) => Object.hasOwn(reference.editor.view().positions, object.id))
        // The stereotypes of profiles come with their own form.
        const profiled = profilesOf(workspace).some((profile) => profile.stereotypes.length > 0)
        const known = (object: ModelObject) => !object.sysml && isKnown(object.uml?.metaclass) && !(object.uml && profiled)
        const plain = shown.filter(known)
        const classes = plain.filter((object) => object.uml)
        // Most of the time a plain box, where there is one: the others are only named.
        const box = shown.length > 0 && random() < 0.75 ? pick(random, classes.length > 0 && random() < 0.6 ? classes : plain.length > 0 && random() < 0.9 ? plain : shown) : undefined
        const shape = pick(random, SHAPE_LIBRARIES.slice(0, 5).flatMap((library) => library.shapes))
        const fresh = { kind: shape.kind, ...(shape.technology && { technology: shape.technology }), ...(shape.shape && { shape: shape.shape }) }
        const of = box ? { box: box.id } : { new: fresh }
        const first = core.sessions.boxForm(handle, of)
        if (box && !known(box)) {
          expect(first, where).toEqual({ unported: box.uml && isKnown(box.uml.metaclass) && !box.sysml ? PROFILED : box.sysml ? nameOfKind('sysml', box.sysml.metaclass) : nameOfKind('uml', box.uml!.metaclass) })
          expect(core.sessions.boxSaved(handle, { ...of, form: { name: 'a' } }, client.measure), where).toEqual(first)
          counts.unported++
          continue
        }
        const theirs = new WebBoxForm(workspace, view, box ?? fresh)
        same(first, theirs.answer(), where)
        let ours = shownBy(first)
        const touches = random() < 0.25 ? 0 : 1 + Math.floor(random() * 5)
        for (let touch = 0; touch < touches; touch++) {
          const rows = ours.fields.find((one) => one.id === 'columns')
          const field = rows && random() < 0.3 ? rows : pick(random, ours.fields)
          const value = another(random, field, ours.form[field.id])
          const form = { ...ours.form, [field.id]: value }
          if (field.id === 'sysml.metaclass' || (field.id === 'uml.metaclass' && value !== '' && (profiled || !isKnown(value as string)))) {
            const picked = core.sessions.boxForm(handle, { ...of, form, changed: field.id })
            if (value !== '') expect(picked, where).toEqual({ unported: field.id === 'uml.metaclass' && isKnown(value as string) ? PROFILED : nameOfKind(field.id === 'uml.metaclass' ? 'uml' : 'sysml', value as string) })
            else same(picked, theirs.answer(), `${where}, ${field.id} none`)
            counts[field.id === 'uml.metaclass' ? 'uml' : 'sysml']++
            continue
          }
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
        const at = random() < 0.5 ? { x: Math.round(random() * 1000), y: Math.round(random() * 600) } : undefined
        const saved = core.sessions.boxSaved(handle, { ...of, form: ours.form, ...(!box && at && { at }) }, client.measure)
        const missing = theirs.missing()
        if (missing !== undefined) {
          same(saved, { missing: { name: missing } }, where)
          counts.missing++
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
          // A note is named by its text, whatever a file or an agent called it.
          const name = box.shape === 'stickyNote' ? noteTitle(box.description ?? '') : box.name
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
const FLOORS = { edited: 281, added: 46, unported: 33, picked: 227, typed: 666, tables: 66, notes: 30, code: 22, classes: 29, uml: 5, sysml: 2, untouched: 79, missing: 88, measured: 1 }
