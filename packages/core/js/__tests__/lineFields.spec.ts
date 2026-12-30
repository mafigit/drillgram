// What the form of a line asks and what it saves (J2, J37, J89): `lineForm` and `lineSaved` of `session_editor`,
// against the web's form (apps/web session/lineFormMenu.ts, which LineForm.vue shows; `WebLineForm`), as JSON
// text: the lines of the corpus, their fields typed into and their kinds picked by seed (#119, #105). A kind
// of SysML, and one of UML beyond a class diagram's, has fields the core does not know yet: it says so by its name.
import { writeFileSync } from 'node:fs'
import { ROOT_VIEW_ID, emptyWorkspace, startHistory } from '@drillgram/model'
import type { Connection, ModelObject, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { SYSML_RELATIONSHIP_LABEL } from '../../../../apps/web/src/components/canvas/sysmlForm'
import { RELATIONSHIP_LABEL } from '../../../../apps/web/src/components/canvas/umlForm'
import { canonical, firstDifference } from '../canonical'
import type { LineFormShown } from '../index'
import { drawnFor } from './byName'
import { clientCounting } from './coreMeasure'
import { AT, bothOf, chains, core, historyOf, measured, oneChain, pick } from './sessionWorld'
import { KNOWN_KINDS, WebLineForm, unknownKind } from './webLineForm'

const same = (ours: unknown, theirs: unknown, where: string) => {
  if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${where}: ${firstDifference(ours, JSON.parse(JSON.stringify(theirs))) ?? `the order of keys, ${JSON.stringify(ours)}, ${JSON.stringify(theirs)}`}`)
}
const shownBy = (answer: LineFormShown | { refused: string } | { unported: string }): LineFormShown => {
  if (!('form' in answer)) throw new Error(JSON.stringify(answer))
  return answer
}
const eventsOf = (answer: { events: unknown[] } | { refused: string } | { unported: string }): WorkspaceEvent[] => {
  if (!('events' in answer)) throw new Error(JSON.stringify(answer))
  return answer.events as WorkspaceEvent[]
}
const [customer, order]: ModelObject[] = [
  { id: 'customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class' } },
  { id: 'order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
]
const begun = (line: Partial<Connection> = {}, objects: ModelObject[] = [customer!, order!]) => {
  const ws = emptyWorkspace()
  const connection: Connection = { id: 'places', from: 'customer', to: 'order', ...line }
  const both = bothOf(startHistory({ ...ws, model: { ...ws.model, objects, connections: [connection] } }), clientCounting(measured).measure)
  core.sessions.set(both.handle, { person: true })
  return both
}
const plain = [customer!, order!].map(({ uml: _uml, ...rest }) => rest)

describe('what the form of a line asks and saves (J2, J37, J89, #119)', () => {
  it('asks a plain line what for and how', () => {
    const { handle } = begun({ label: 'places', technology: 'HTTPS' }, plain)
    try {
      expect(core.sessions.lineForm(handle, { line: 'places' })).toEqual({
        form: { label: 'places', technology: 'HTTPS' },
        fields: [
          { id: 'label', as: 'text', label: 'Label', hint: 'What for? e.g. Sends orders to' },
          { id: 'technology', as: 'text', label: 'Technology', hint: 'How? e.g. HTTPS' },
        ],
        open: [],
      })
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { label: ' places ', technology: 'HTTPS' } })).toEqual({ events: [] })
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { label: 'pays', technology: 'HTTPS' } })).toEqual({ events: [{ type: 'connectionLabelled', connection: 'places', label: 'pays', technology: 'HTTPS' }] })
      // What the form does not hold stays as the line has it.
      expect(core.sessions.lineSaved(handle, { line: 'places', form: {} })).toEqual({ events: [] })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('asks an association for its ends, and saves a kind that is picked at once, with what is typed waiting', () => {
    const { handle } = begun({ label: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '*', role: 'orders', navigable: true } } })
    try {
      const first = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
      expect(first).toMatchObject({
        form: { label: 'places', technology: '', 'uml.kind': 'Association', 'uml.source.multiplicity': '1', 'uml.source.role': '', 'uml.source.navigable': '', 'uml.target.multiplicity': '*', 'uml.target.role': 'orders', 'uml.target.navigable': 'yes' },
        open: ['Style'],
      })
      expect(first.fields.map(({ id, asks }) => [id, asks])).toEqual([['label', undefined], ['technology', undefined], ['uml.kind', 'save'], ...['source', 'target'].flatMap((end) => ['multiplicity', 'role', 'navigable'].map((part) => [`uml.${end}.${part}`, undefined]))])
      expect(first.fields.find(({ id }) => id === 'uml.target.multiplicity')).toEqual({ id: 'uml.target.multiplicity', as: 'text', label: 'Target multiplicity', hint: '*', title: 'Multiplicity at the target', under: 'Style' })
      const picked = core.sessions.lineSaved(handle, { line: 'places', form: { ...first.form, label: 'pays', 'uml.source.role': 'buyer', 'uml.kind': 'Composition' }, changed: 'uml.kind' })
      const events = eventsOf(picked)
      expect(events).toEqual([{ type: 'connectionTyped', connection: 'places', uml: { metaclass: 'Association', source: { multiplicity: '1', role: 'buyer', aggregation: 'composite' }, target: { multiplicity: '*', role: 'orders', navigable: true } } }])
      expect(shownBy(picked as LineFormShown).form).toMatchObject({ label: 'pays', 'uml.kind': 'Composition', 'uml.source.role': 'buyer' })
      core.sessions.event(handle, events[0]!, AT)
      // Its ends are in the form while it is what has none, and are there again.
      const none = core.sessions.lineSaved(handle, { line: 'places', form: { ...first.form, 'uml.kind': 'Dependency' }, changed: 'uml.kind' })
      expect(shownBy(none as LineFormShown).fields.map(({ id }) => id)).toEqual(['label', 'technology', 'uml.kind'])
      expect(shownBy(none as LineFormShown).form).toMatchObject({ 'uml.target.role': 'orders' })
    } finally {
      core.sessions.free(handle)
    }
  })

  it('names the kinds it does not know yet, those a line is and those picked, and refuses what is none', () => {
    const { handle } = begun()
    try {
      const { form, fields } = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
      const kinds = fields.find(({ id }) => id === 'uml.kind')!.choices!
      expect(kinds.length).toBe(24)
      for (const { value, label } of kinds) {
        const picked = core.sessions.lineSaved(handle, { line: 'places', form: { ...form, 'uml.kind': value }, changed: 'uml.kind' })
        if (value === '' || KNOWN_KINDS.includes(value)) expect(eventsOf(picked), value).toHaveLength(value === '' ? 0 : 1)
        else expect(picked, value).toEqual({ unported: label })
      }
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { 'uml.kind': 'Friendship' }, changed: 'uml.kind' })).toEqual({ refused: 'There is no kind of UML relationship Friendship.' })
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { 'sysml.kind': 'Friendship' }, changed: 'sysml.kind' })).toEqual({ refused: 'There is no kind of SysML relationship Friendship.' })
      expect(core.sessions.lineSaved(handle, { line: 'places', form, changed: 'label' })).toEqual({ refused: 'Only a kind that is picked is saved at once, not label.' })
      expect(core.sessions.lineForm(handle, { line: 'nowhere' })).toEqual({ refused: 'Unknown relationship: nowhere.' })
      expect(core.sessions.lineForm(handle, {} as never)).toEqual({ refused: 'This is asked with line, its id.' })
    } finally {
      core.sessions.free(handle)
    }
    const names = Object.entries(SYSML_RELATIONSHIP_LABEL)
    for (const [metaclass, unported] of names) {
      const line = { sysml: { metaclass } } as Partial<Connection>
      const { handle: other } = begun(line)
      try {
        expect(core.sessions.lineForm(other, { line: 'places' }), metaclass).toEqual({ unported })
        expect(core.sessions.lineSaved(other, { line: 'places', form: { label: 'x' } }), metaclass).toEqual({ unported })
      } finally {
        core.sessions.free(other)
      }
    }
    expect([names.length, Object.keys(RELATIONSHIP_LABEL).length]).toEqual([23, 23])
  })

  // The same seeds in parts, so that a part takes seconds and says where it was.
  const counts = { lines: 0, unported: 0, uml: 0, sysml: 0, ends: 0, picked: 0, none: 0, typed: 0, saved: 0, labelled: 0, retyped: 0, untouched: 0 }
  const WORDS = ['', ' ', 'Sends orders to', ' sends ', 'HTTPS', 'Ωmega ẞ', '1', '*', ' 0..1 ', '1 .. *', 'orders']
  it.each([0, 1, 2])('asks and saves what the web does, on the lines of the corpus with fields by seed, part %i', (part) => {
    const all = oneChain(chains())
    for (let start = part * 300; start < (part + 1) * 300; start++) {
      const random = drawnFor(`line fields ${start}`)
      const chain = all(random)
      const { reference, handle } = bothOf(historyOf(chain.base, chain.events), clientCounting(measured).measure)
      const where = `${chain.file}, start ${start}`
      try {
        const { workspace } = reference.state()
        const { connections } = workspace.model
        if (connections.length === 0) continue
        const view = random() < 0.3 ? ROOT_VIEW_ID : pick(random, workspace.views).id
        reference.view = view
        core.sessions.set(handle, { view, person: true })
        const known = connections.filter((line) => unknownKind(line) === undefined)
        const inUml = known.filter(({ uml }) => uml)
        let line = pick(random, inUml.length > 0 && random() < 0.6 ? inUml : known.length > 0 && random() < 0.9 ? known : connections)
        /** Each change on both sides, as the canvas makes it. */
        const applied = (events: readonly WorkspaceEvent[]) => {
          for (const event of events) {
            reference.store.dispatch(event)
            core.sessions.event(handle, event, AT)
          }
          const [now, after] = [(core.sessions.shown(handle).workspace as Workspace).model, reference.state().workspace.model]
          if (canonical(now) !== canonical(after)) expect.fail(`${where}, applied: ${firstDifference(now, JSON.parse(JSON.stringify(after)))}`)
          return after.connections.find(({ id }) => id === line.id)!
        }
        // The corpus has few associations: half of the lines are made one, or what has no ends to type, with ends.
        if (unknownKind(line) === undefined && random() < 0.5) {
          const end = () => ({ ...(random() < 0.5 && { multiplicity: pick(random, ['1', '*', '0..1']) }), ...(random() < 0.3 && { role: 'orders' }), ...(random() < 0.3 && { navigable: random() < 0.5 }), ...(random() < 0.2 && { aggregation: pick(random, ['shared', 'composite'] as const) }) })
          line = applied([{ type: 'connectionTyped', connection: line.id, uml: { metaclass: pick(random, ['Association', 'Association', 'Association', 'Dependency'] as const), source: end(), target: end() } }])
        }
        const first = core.sessions.lineForm(handle, { line: line.id })
        const unported = unknownKind(line)
        if (unported !== undefined) {
          expect(first, where).toEqual({ unported })
          counts.unported++
          continue
        }
        counts.lines++
        const theirs = new WebLineForm(reference.state().workspace, view, line)
        same(first, theirs.answer(), where)
        let ours = shownBy(first)
        const touches = random() < 0.25 ? 0 : 1 + Math.floor(random() * 6)
        for (let touch = 0; touch < touches; touch++) {
          const kind = ours.fields.find(({ id }) => id === 'uml.kind')
          const ends = ours.fields.filter(({ id }) => id.startsWith('uml.') && id !== 'uml.kind')
          const field = kind && random() < 0.25 ? kind : pick(random, ends.length > 0 && random() < 0.4 ? ends : ours.fields)
          const value = field.id === 'uml.kind' && random() < 0.8 ? pick(random, ['', ...KNOWN_KINDS]) : field.choices ? pick(random, field.choices).value : pick(random, WORDS)
          const form = { ...ours.form, [field.id]: value }
          if (!field.asks) {
            theirs.put(field.id, value)
            ours = { ...ours, form }
            counts.typed++
            continue
          }
          const picked = core.sessions.lineSaved(handle, { line: line.id, form, changed: field.id })
          if (value !== '' && (field.id === 'sysml.kind' || !KNOWN_KINDS.includes(value))) {
            expect(picked, where).toEqual({ unported: field.choices!.find((choice) => choice.value === value)!.label })
            counts[field.id === 'sysml.kind' ? 'sysml' : 'uml']++
            continue
          }
          const events = theirs.picked(field.id as 'uml.kind' | 'sysml.kind', value)
          same(eventsOf(picked), events, `${where}, ${field.id} ${value}`)
          theirs.applied(applied(events))
          const { events: _, ...now } = picked as { events: unknown[] } & LineFormShown
          same(now, theirs.answer(), `${where}, ${field.id} ${value}, the form then`)
          ours = now
          counts[value === '' ? 'none' : 'picked']++
        }
        if (ours.fields.some(({ id }) => id === 'uml.source.role')) counts.ends++
        // Asked again with what was typed, as after a change that came from elsewhere.
        same(core.sessions.lineForm(handle, { line: line.id, form: ours.form }), theirs.answer(), `${where}, asked again`)
        const saved = eventsOf(core.sessions.lineSaved(handle, { line: line.id, form: ours.form }))
        same(saved, theirs.saved(), `${where}, saved`)
        applied(saved)
        counts.saved++
        for (const { type } of saved) counts[type === 'connectionLabelled' ? 'labelled' : 'retyped']++
        if (touches === 0) {
          expect(saved, `${where}, nothing typed`).toEqual([])
          counts.untouched++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (part < 2) return
    if (process.env['LINE_FIELDS_COUNTS']) writeFileSync(process.env['LINE_FIELDS_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThan(floor)
    expect(core.sessions.kept()).toBe(0)
  })
})

/** Half of what ran on 2026-12-30 (LINE_FIELDS_COUNTS=<file> writes it there). */
const FLOORS = { lines: 167, unported: 48, uml: 12, sysml: 1, ends: 63, picked: 81, none: 11, typed: 339, saved: 167, labelled: 81, retyped: 32, untouched: 45 }
