// What a person's form of a box saves (J56, J36): `boxSaved` of `session_editor`, the event for
// `session_event`, against the change the web's form makes (`addBoxEvent` and `editBoxEvent`, apps/web
// session/boxes.ts), as JSON text, with the room its card needs and its place. A form has no limits:
// the tools `add_box` and `edit_box`, which an agent uses, keep theirs (#119, #105).
import { writeFileSync } from 'node:fs'
import { BOX_SHAPES, ELEMENT_KINDS, ROOT_VIEW_ID, emptyWorkspace, startHistory } from '@drillgram/model'
import type { ObjectDetails, Point, Size, Workspace } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import { drawnFor, numberOf } from './byName'
import { clientCounting } from './coreMeasure'
import { AT, bothOf, chains, coreSaid, core, historyOf, measured, oneChain, pick } from './sessionWorld'

const LONG = 'a_name_no_agent_may_give_'.repeat(9)

/** A database's table of more columns than a tool takes, one with a name and a type longer than it takes. */
const wide: NonNullable<ObjectDetails['columns']> = [
  { name: 'id', type: 'uuid', key: 'primary' },
  { name: LONG, type: `enum(${LONG})`, key: '' },
  ...Array.from({ length: 118 }, (_, i) => ({ name: `column_${i}`, type: 'int', key: '' as const })),
]

function begun() {
  const client = clientCounting(measured)
  const { reference, handle } = bothOf(startHistory(emptyWorkspace()), client.measure)
  core.sessions.set(handle, { person: true })
  const columns = () => (core.sessions.shown(handle).workspace as Workspace).model.objects.at(-1)?.columns
  const tool = (name: string, args: unknown) => coreSaid(core.sessions.tool(handle, name, args, { at: AT }, client.measure))
  return { reference, handle, client, columns, tool }
}

describe('what a form of a box saves (J56, #119)', () => {
  it('keeps a table of more than 100 columns and a name of more than 200 characters, as the web does; the tools refuse both', () => {
    const { reference, handle, client, columns, tool } = begun()
    try {
      const details = { shape: 'table' as const, columns: wide }
      const added = core.sessions.boxSaved(handle, { kind: 'box', name: 'orders', details, at: { x: 100, y: 100 } }, client.measure)
      expect(JSON.stringify(added)).toBe(JSON.stringify({ event: reference.editor.addBox('box', 'orders', details, { x: 100, y: 100 }) }))
      if (!('event' in added)) throw new Error('no event')
      expect(core.sessions.event(handle, added.event, AT)).toEqual({ changed: true })
      expect(columns()).toHaveLength(120)
      expect(columns()![1]).toEqual({ name: LONG, type: `enum(${LONG})` })
      const id = (core.sessions.shown(handle).workspace as Workspace).model.objects[0]!.id

      const more = [...wide, { name: 'one_more', type: '', key: '' as const }]
      reference.store.dispatch(added.event as Parameters<typeof reference.store.dispatch>[0])
      const edited = core.sessions.boxSaved(handle, { box: id, name: 'orders', details: { shape: 'table', columns: more } }, client.measure)
      expect(JSON.stringify(edited)).toBe(JSON.stringify({ event: reference.editor.editBox(id, 'orders', { shape: 'table', columns: more }) }))
      if (!('event' in edited)) throw new Error('no event')
      expect(core.sessions.event(handle, edited.event, AT)).toEqual({ changed: true })
      expect(columns()).toHaveLength(121)

      const plain = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `column_${i}` }))
      for (const refused of [plain(101), [{ name: LONG }], [{ name: 'a', type: LONG }]]) {
        expect(tool('add_box', { name: 'orders', shape: 'table', columns: refused })).toHaveProperty('refused')
        expect(tool('edit_box', { box_id: id, columns: refused })).toHaveProperty('refused')
      }
      expect(tool('edit_box', { box_id: id, columns: plain(100) })).toHaveProperty('answer')
    } finally {
      core.sessions.free(handle)
    }
  })

  it('leaves a class and a part drawn as a sticky note their name, as the web does; a plain note is named by its text', () => {
    const { reference, handle, client } = begun()
    try {
      const said = [{ uml: { metaclass: 'Class' } }, { sysml: { metaclass: 'PartUsage' } }, {}] satisfies ObjectDetails[]
      const names = said.map((of, i) => {
        const add = reference.editor.addBox('box', `Order ${i}`, { ...of, shape: 'stickyNote', description: `Order ${i}` }, { x: 400 * i, y: 100 })
        reference.store.dispatch(add)
        expect(core.sessions.event(handle, add, AT)).toEqual({ changed: true })
        const id = reference.state().workspace.model.objects.at(-1)!.id
        const details: ObjectDetails = { ...of, shape: 'stickyNote', description: 'What it does' }
        const ours = core.sessions.boxSaved(handle, { box: id, name: `Order ${i}`, details }, client.measure)
        expect(JSON.stringify(ours)).toBe(JSON.stringify({ event: reference.editor.editBox(id, `Order ${i}`, details) }))
        return 'event' in ours && (ours.event as { name: string }).name
      })
      expect(names).toEqual(['Order 0', 'Order 1', 'What it does'])
    } finally {
      core.sessions.free(handle)
    }
  })

  it('refuses a form of a box that is not there, and one of nothing', () => {
    const { handle, client } = begun()
    try {
      expect(core.sessions.boxSaved(handle, { box: 'nobody', name: 'a', details: {} }, client.measure)).toHaveProperty('refused')
      expect(core.sessions.boxSaved(handle, { name: 'a', details: {} } as never, client.measure)).toEqual({ refused: 'A form is of a box or of a kind.' })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('puts a box where it was pressed by its middle, as large as its text needs, also from its fields', () => {
    const { reference, handle, client } = begun()
    try {
      const middle = { x: 409, y: 297 }
      const details = { shape: 'table' as const, columns: wide.slice(0, 12) }
      const added = core.sessions.boxSaved(handle, { kind: 'box', name: 'orders', details, middle }, client.measure)
      if (!('event' in added)) throw new Error('no event')
      const { at, size } = added.event as { at: Point; size: Size }
      expect(size.height).toBeGreaterThan(200)
      expect(Math.abs(at.x + size.width / 2 - middle.x)).toBeLessThanOrEqual(10)
      expect(Math.abs(at.y + size.height / 2 - middle.y)).toBeLessThanOrEqual(10)
      const { form } = core.sessions.boxForm(handle, { new: { kind: 'container' } }) as { form: Record<string, string> }
      const small = core.sessions.boxSaved(handle, { new: { kind: 'container' }, form: { ...form, name: 'API' }, middle }, client.measure)
      expect((small as { event: { at: Point } }).event.at).toEqual((reference.editor.addBox('container', 'API', {}, { middle }) as { at?: Point }).at)
      // Where a card is: beside it.
      expect(core.sessions.event(handle, (small as { event: object }).event, AT)).toEqual({ changed: true })
      const next = core.sessions.boxSaved(handle, { kind: 'container', name: 'Web', details: {}, middle }, client.measure)
      expect((next as { event: { at: Point } }).event.at).not.toEqual((small as { event: { at: Point } }).event.at)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('is the change the web makes, on views of the corpus with forms by seed', () => {
    const all = oneChain(chains())
    const counts = { added: 0, middles: 0, sizedMiddles: 0, edited: 0, tables: 0, sized: 0, moved: 0, measured: 0, icons: 0, unported: 0 }
    for (let start = 0; start < 900; start++) {
      const random = drawnFor(`box forms ${start}`)
      const chain = all(random)
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(historyOf(chain.base, chain.events), client.measure)
      try {
        const views = reference.state().workspace.views
        const view = random() < 0.4 ? ROOT_VIEW_ID : pick(random, views).id
        reference.view = view
        core.sessions.set(handle, { view })
        const { workspace } = reference.state()
        const shown = Object.keys(reference.editor.view().positions).filter((id) => workspace.model.objects.some((object) => object.id === id))
        const words = () => pick(random, ['', 'Orders', ' orders ', 'Ωmega ordérs ẞ', LONG, 'Keeps **every** order\n\n- once\n- twice'])
        const table = random() < 0.6
        const details: ObjectDetails = {
          description: words(),
          technology: pick(random, ['', 'PostgreSQL', LONG]),
          external: random() < 0.2,
          shape: table ? 'table' : pick(random, ['', '', 'stickyNote', ...BOX_SHAPES] as const),
          ...(random() < 0.8 && { columns: table ? wide.slice(0, Math.floor(random() ** 3 * wide.length)) : [] }),
        }
        const name = words()
        const box = shown.length > 0 && random() < 0.6 ? pick(random, shown) : undefined
        const at = random() < 0.5 ? { x: Math.round(random() * 1000), y: Math.round(random() * 600) } : undefined
        // Pressed there, as in the quick menu (J34): the point is its middle, not its corner.
        const wanted = at && random() < 0.6 ? { middle: at } : at
        const kind = pick(random, ELEMENT_KINDS)
        // A new shape of a cloud's library comes with its icon (J76).
        if (box === undefined && numberOf(`icon ${start}`) % 3 === 0) Object.assign(details, { icons: ['aws-aws-lambda'], ...(!table && { shape: 'icon' }) })
        const ours = core.sessions.boxSaved(handle, box !== undefined ? { box, name, details } : { kind, name, details, ...(wanted && ('middle' in wanted ? wanted : { at: wanted })) }, client.measure)
        if ('unported' in ours) {
          counts.unported++
          continue
        }
        if (client.asked > 0) counts.measured++
        const event = box !== undefined ? reference.editor.editBox(box, name, details) : reference.editor.addBox(kind, name, details, wanted)
        const theirs = { event }
        if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${chain.file}, start ${start}: ${canonical(ours) === canonical(theirs) ? 'the order of keys' : firstDifference(ours, JSON.parse(JSON.stringify(theirs)))}`)
        counts[box !== undefined ? 'edited' : 'added']++
        if (table) counts.tables++
        if (event.type === 'objectAdded' && wanted && 'middle' in wanted) counts[event.size ? 'sizedMiddles' : 'middles']++
        if (details.icons) counts.icons++
        if (event.type === 'objectAdded' ? event.size : event.type === 'objectEdited' && event.card) counts.sized++
        if (event.type === 'objectEdited' && event.card?.to) counts.moved++
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['BOX_FORM_COUNTS']) writeFileSync(process.env['BOX_FORM_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(counts.unported).toBe(0)
    expect(core.sessions.kept()).toBe(0)
  })
})

/** Half of what ran on 2026-12-30 (BOX_FORM_COUNTS=<file> writes it there). */
const FLOORS = { added: 200, middles: 15, sizedMiddles: 45, edited: 240, tables: 270, sized: 290, moved: 155, measured: 1, icons: 65 }
