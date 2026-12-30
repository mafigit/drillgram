// What the form of a line asks and what it saves (J2, J37, J89, J104, J105, J106, J109, J110, J111; in SysML J140, J143, J145,
// J147): `lineForm` and `lineSaved` of `session_editor`, against the web's form (apps/web session/lineFormMenu.ts,
// which LineForm.vue shows; `WebLineForm`), as JSON text: every kind of UML and of SysML made every other, and the
// lines of the corpus, their fields typed into and their kinds picked by seed (#119, #105).
import { writeFileSync } from 'node:fs'
import { ROOT_VIEW_ID, emptyWorkspace, startHistory } from '@drillgram/model'
import type { Connection, ModelObject, SysmlConnection, UmlConnection, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { tidySysmlConnection, tidyUmlConnection } from '@drillgram/model'
import { SYSML_RELATIONSHIP_KINDS } from '../../../../apps/web/src/components/canvas/sysmlForm'
import { RELATIONSHIP_KINDS, endsFormOf, umlOfKind } from '../../../../apps/web/src/components/canvas/umlForm'
import { canonical, firstDifference } from '../canonical'
import type { FormField, LineFormShown } from '../index'
import { drawnFor, seeded } from './byName'
import type { Random } from './byName'
import { clientCounting } from './coreMeasure'
import { AT, bothOf, chains, core, historyOf, measured, oneChain, pick } from './sessionWorld'
import { WebLineForm } from './webLineForm'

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
/** A line as each kind of UML, and of SysML, with all it can say. */
const inUml = RELATIONSHIP_KINDS.map((kind): UmlConnection => tidyUmlConnection(umlOfKind(kind, { ...endsFormOf(undefined), sourceMultiplicity: '1', targetRole: 'orders', targetNavigable: 'yes', extensionPoint: 'Discount', trigger: 'tick', guard: 'ready', effect: 'go', interrupting: true, association: 'places' }))!)
const inSysml = SYSML_RELATIONSHIP_KINDS.map(
  (metaclass): SysmlConnection =>
    tidySysmlConnection({ metaclass, item: 'Fuel', type: 'FuelLine', sourceChain: 'tank.fuelOut', targetChain: 'engine.fuelIn', multiplicity: '0..1', trigger: 'tick', guard: 'ready', effect: 'go', sourceEnd: 'a', targetEnd: 'b', flows: [{ kind: 'flow', name: 'feed', item: 'Fuel', text: 'flow feed of Fuel from tank.fuelOut to engine.fuelIn;' }, { kind: 'message', type: 'Ping', isReversed: true }] })!,
)
const WORDS = ['', ' ', 'Sends orders to', ' sends ', 'HTTPS', 'Ωmega ẞ', '1', '*', ' 0..1 ', '1 .. *', '[0..*]', 'orders', 'tick [ready] / go', '[ready]', '/ go', 'a<br/>b [c]', 'x[y', 'tank.fuelOut', ' fuel : Fuel ', 'two\nlines', "'dry mass'"]
/** Another value for a field, as somebody types or picks one. */
function another(random: Random, field: FormField, now: unknown): unknown {
  if (field.as === 'check') return now !== true
  if (field.as === 'choice') return pick(random, field.choices!).value
  if (field.as !== 'entries') return pick(random, WORDS)
  const entries = structuredClone(now) as Record<string, unknown>[]
  const roll = random()
  if (entries.length === 0 || roll < 0.3) return [...entries, { ...field.adds!.entry }]
  const at = Math.floor(random() * entries.length)
  if (roll < 0.5) return entries.filter((_, i) => i !== at)
  const part = pick(random, field.parts!)
  entries[at]![part.id] = another(random, part, entries[at]![part.id])
  return entries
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
        adds: [],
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

  it('asks a transition for its parts, a SysML one and a succession too, and takes them from what the line said (J105, J145)', () => {
    const { handle } = begun({ label: 'tick [ready] / go' })
    try {
      const { form } = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
      const picked = core.sessions.lineSaved(handle, { line: 'places', form: { ...form, 'uml.kind': 'Transition' }, changed: 'uml.kind' })
      expect(eventsOf(picked)).toEqual([{ type: 'connectionTyped', connection: 'places', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'go' } }])
      const now = shownBy(picked as LineFormShown)
      expect(now.fields.slice(0, 3)).toEqual([
        { id: 'trigger', as: 'text', label: 'Trigger', hint: 'e.g. tick', title: 'The event that fires it' },
        { id: 'guard', as: 'text', label: 'Guard', hint: '[Guard]', title: 'What must hold for it to fire' },
        { id: 'effect', as: 'text', label: 'Effect', hint: '/ Effect', title: 'What it does when it fires' },
      ])
      expect(now.fields.map(({ id }) => id).slice(3)).toEqual(['uml.kind'])
      expect(now.form).toMatchObject({ trigger: 'tick', guard: 'ready', effect: 'go' })
      core.sessions.event(handle, eventsOf(picked)[0]!, AT)
      expect(eventsOf(core.sessions.lineSaved(handle, { line: 'places', form: { ...now.form, guard: ' [late] ', effect: '' } }))).toEqual([{ type: 'connectionTyped', connection: 'places', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'late' } }])
    } finally {
      core.sessions.free(handle)
    }
    const { handle: other } = begun({ sysml: { metaclass: 'Succession', guard: 'ready' } }, plain)
    try {
      const { form, fields } = shownBy(core.sessions.lineForm(other, { line: 'places' }))
      expect(fields.map(({ id }) => id)).toEqual(['guard', 'sysml.kind'])
      expect(eventsOf(core.sessions.lineSaved(other, { line: 'places', form: { ...form, guard: 'late' } }))).toEqual([{ type: 'connectionTyped', connection: 'places', sysml: { metaclass: 'Succession', guard: 'late' } }])
    } finally {
      core.sessions.free(other)
    }
  })

  it('asks a SysML line for its item, type and chains, a require how many, and a connection for the flows it carries (J143, J147)', () => {
    const carried = { kind: 'flow', item: 'Fuel', text: 'flow of Fuel from tank.fuelOut to engine.fuelIn;' } as const
    const { handle } = begun({ sysml: { metaclass: 'ConnectionUsage', flows: [carried, { kind: 'message', type: 'Ping', isReversed: true }] } }, plain)
    try {
      const { form, fields } = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
      expect(fields.map(({ id }) => id)).toEqual(['label', 'sysml.kind', 'sysml.type', 'sysml.sourceChain', 'sysml.targetChain', 'sysml.flows'])
      const flows = fields.at(-1)!
      expect(flows).toMatchObject({ as: 'entries', label: 'Flows it carries', row: 'Flow', adds: { label: 'Add flow', focus: 'item' }, removes: { label: 'Remove flow' }, under: 'Style' })
      expect(flows.parts!.map(({ id, as }) => [id, as])).toEqual([['kind', 'choice'], ['name', 'text'], ['type', 'text'], ['item', 'text'], ['runs', 'choice']])
      const [first, second] = form['sysml.flows'] as Record<string, unknown>[]
      expect([first, second]).toEqual([{ kind: 'flow', name: '', type: '', item: 'Fuel', runs: 'forward', from: 0 }, { kind: 'message', name: '', type: 'Ping', item: '', runs: 'back', from: 1 }])
      // The flow that is not changed keeps the text it was read from; one added is of nothing yet.
      const saved = core.sessions.lineSaved(handle, { line: 'places', form: { ...form, 'sysml.type': ' FuelLine ', 'sysml.flows': [first, { ...second, runs: 'forward' }, flows.adds!.entry] } })
      expect(eventsOf(saved)).toEqual([{ type: 'connectionTyped', connection: 'places', sysml: { metaclass: 'ConnectionUsage', type: 'FuelLine', flows: [carried, { kind: 'message', type: 'Ping' }, { kind: 'flow' }] } }])
      expect(eventsOf(core.sessions.lineSaved(handle, { line: 'places', form }))).toEqual([])
    } finally {
      core.sessions.free(handle)
    }
    const { handle: other } = begun({ sysml: { metaclass: 'Require' } }, plain)
    try {
      const { form } = shownBy(core.sessions.lineForm(other, { line: 'places' }))
      expect(eventsOf(core.sessions.lineSaved(other, { line: 'places', form: { ...form, 'sysml.multiplicity': '[0..1]' } }))).toEqual([{ type: 'connectionTyped', connection: 'places', sysml: { metaclass: 'Require', multiplicity: '0..1' } }])
    } finally {
      core.sessions.free(other)
    }
  })

  it('knows every kind of UML and of SysML, whatever the line is, with all it can say, and makes it any other as the web does', () => {
    const random = seeded(143)
    const lines: Partial<Connection>[] = [{}, ...inUml.map((uml) => ({ uml })), ...inSysml.map((sysml) => ({ sysml })), ...inSysml.map((sysml, i) => ({ sysml, uml: inUml[i]! }))]
    expect([inUml.length, inSysml.length]).toEqual([23, 23])
    let picked = 0
    for (const more of lines) {
      const said = JSON.stringify(more)
      const { reference, handle } = begun({ label: 'tick [ready] / go', ...more }, [customer!, { id: 'order', kind: 'box', name: 'Order', sysml: { metaclass: 'PartUsage' } }])
      try {
        const { workspace } = reference.state()
        const line = workspace.model.connections[0]!
        const first = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
        same(first, new WebLineForm(workspace, ROOT_VIEW_ID, line).answer(), said)
        for (const kind of first.fields.filter(({ asks }) => asks === 'save')) {
          for (const { value } of kind.choices!) {
            const theirs = new WebLineForm(workspace, ROOT_VIEW_ID, line)
            // Something is typed into one of its fields first, and what was typed is there after the pick.
            const field = pick(random, first.fields.filter(({ asks }) => !asks))
            const typed = another(random, field, first.form[field.id])
            theirs.put(field.id, typed)
            const answer = core.sessions.lineSaved(handle, { line: 'places', form: { ...first.form, [field.id]: typed, [kind.id]: value }, changed: kind.id })
            const where = `${said}, ${field.id} ${JSON.stringify(typed)}, ${kind.id} ${value}`
            const events = theirs.picked(kind.id as 'uml.kind' | 'sysml.kind', value)
            same(eventsOf(answer), events, where)
            const made = events[0] as { uml?: UmlConnection; sysml?: SysmlConnection | null } | undefined
            const { uml: _uml, sysml: _sysml, ...rest } = line
            const [uml, sysml] = [made && !('sysml' in made) ? tidyUmlConnection(made.uml) : line.uml, made && 'sysml' in made ? (made.sysml ?? undefined) : line.sysml]
            theirs.applied({ ...rest, ...(uml && { uml }), ...(sysml && { sysml }) })
            const { events: _, ...now } = answer as { events: unknown[] } & LineFormShown
            same(now, theirs.answer(), `${where}, the form then`)
            picked++
          }
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    expect(picked).toBe(lines.length * 48)
  })

  it('saves what is typed into every kind of UML and of SysML as the web does, and nothing where nothing was', () => {
    const random = seeded(147)
    const seen = { typed: 0, saved: 0, nothing: 0, flows: 0, kept: 0 }
    for (const more of [{}, ...inUml.map((uml) => ({ uml })), ...inSysml.map((sysml) => ({ sysml })), ...inSysml.map((sysml, i) => ({ sysml, uml: inUml[i]! }))] as Partial<Connection>[]) {
      const { reference, handle } = begun({ label: 'feeds', ...more })
      try {
        const { workspace } = reference.state()
        const line = workspace.model.connections[0]!
        const first = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
        const carries = first.fields.some(({ as }) => as === 'entries')
        for (let run = 0; run < (carries ? 200 : 30); run++) {
          const theirs = new WebLineForm(workspace, ROOT_VIEW_ID, line)
          let form = first.form
          for (let touch = 0; touch < run % 6; touch++) {
            const fields = first.fields.filter(({ asks }) => !asks)
            const field = carries && random() < 0.6 ? fields.at(-1)! : pick(random, fields)
            form = { ...form, [field.id]: another(random, field, form[field.id]) }
            theirs.put(field.id, form[field.id])
            seen[field.as === 'entries' ? 'flows' : 'typed']++
          }
          const where = `${JSON.stringify(more)}, run ${run}, ${JSON.stringify(form)}`
          const saved = eventsOf(core.sessions.lineSaved(handle, { line: 'places', form }))
          same(saved, theirs.saved(), where)
          seen.saved += saved.length
          if (run % 6 === 0) {
            expect(saved, where).toEqual([])
            seen.nothing++
          }
          // A flow that says what it said keeps the text it was read from.
          if (JSON.stringify(saved).includes('"text":')) seen.kept++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    if (process.env['LINE_FIELDS_COUNTS']) writeFileSync(`${process.env['LINE_FIELDS_COUNTS']}.kinds`, JSON.stringify(seen))
    for (const [what, floor] of Object.entries(KIND_FLOORS)) expect(seen[what as keyof typeof seen], what).toBeGreaterThan(floor)
  })

  it('refuses what is no kind, no line, and no kind that is picked', () => {
    const { handle } = begun()
    try {
      const { form } = shownBy(core.sessions.lineForm(handle, { line: 'places' }))
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { 'uml.kind': 'Friendship' }, changed: 'uml.kind' })).toEqual({ refused: 'There is no kind of UML relationship Friendship.' })
      expect(core.sessions.lineSaved(handle, { line: 'places', form: { 'sysml.kind': 'Friendship' }, changed: 'sysml.kind' })).toEqual({ refused: 'There is no kind of SysML relationship Friendship.' })
      expect(core.sessions.lineSaved(handle, { line: 'places', form, changed: 'label' })).toEqual({ refused: 'Only a kind that is picked is saved at once, not label.' })
      expect(core.sessions.lineForm(handle, { line: 'nowhere' })).toEqual({ refused: 'Unknown relationship: nowhere.' })
      expect(core.sessions.lineForm(handle, {} as never)).toEqual({ refused: 'This is asked with line, its id.' })
    } finally {
      core.sessions.free(handle)
    }
  })

  // The same seeds in parts, so that a part takes seconds and says where it was.
  const counts = { lines: 0, uml: 0, sysml: 0, ends: 0, parts: 0, sysmlParts: 0, flows: 0, none: 0, typed: 0, saved: 0, labelled: 0, retyped: 0, untouched: 0 }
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
        const modelled = connections.filter(({ uml, sysml }) => uml ?? sysml)
        let line = pick(random, modelled.length > 0 && random() < 0.7 ? modelled : connections)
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
        // The corpus has few of most kinds: half of the lines are made one, with ends or parts to type into.
        if (random() < 0.5) {
          const end = () => ({ ...(random() < 0.5 && { multiplicity: pick(random, ['1', '*', '0..1']) }), ...(random() < 0.3 && { role: 'orders' }), ...(random() < 0.3 && { navigable: random() < 0.5 }), ...(random() < 0.2 && { aggregation: pick(random, ['shared', 'composite'] as const) }) })
          const made = random() < 0.3 ? { uml: { metaclass: 'Association' as const, source: end(), target: end() } } : random() < 0.5 ? { uml: pick(random, inUml) } : { uml: undefined, sysml: pick(random, inSysml) }
          line = applied([{ type: 'connectionTyped', connection: line.id, ...made }])
        }
        const first = core.sessions.lineForm(handle, { line: line.id })
        counts.lines++
        const theirs = new WebLineForm(reference.state().workspace, view, line)
        same(first, theirs.answer(), where)
        let ours = shownBy(first)
        const touches = random() < 0.25 ? 0 : 1 + Math.floor(random() * 6)
        for (let touch = 0; touch < touches; touch++) {
          const kinds = ours.fields.filter(({ asks }) => asks)
          const parts = ours.fields.filter(({ id, asks }) => !asks && id !== 'label' && id !== 'technology')
          const field = kinds.length > 0 && random() < 0.25 ? pick(random, kinds) : pick(random, parts.length > 0 && random() < 0.7 ? parts : ours.fields)
          const value = another(random, field, ours.form[field.id])
          const form = { ...ours.form, [field.id]: value }
          if (!field.asks) {
            theirs.put(field.id, value)
            ours = { ...ours, form }
            counts.typed++
            continue
          }
          const picked = core.sessions.lineSaved(handle, { line: line.id, form, changed: field.id })
          const events = theirs.picked(field.id as 'uml.kind' | 'sysml.kind', value as string)
          same(eventsOf(picked), events, `${where}, ${field.id} ${value}`)
          theirs.applied(applied(events))
          const { events: _, ...now } = picked as { events: unknown[] } & LineFormShown
          same(now, theirs.answer(), `${where}, ${field.id} ${value}, the form then`)
          ours = now
          counts[value === '' ? 'none' : field.id === 'uml.kind' ? 'uml' : 'sysml']++
        }
        if (ours.fields.some(({ id }) => id === 'uml.source.role')) counts.ends++
        if (ours.fields.some(({ id }) => id === 'guard' || id === 'uml.association' || id === 'uml.extensionPoint')) counts.parts++
        if (ours.fields.some(({ id }) => id === 'sysml.targetChain' || id === 'sysml.multiplicity')) counts.sysmlParts++
        if (((ours.form['sysml.flows'] as unknown[] | undefined) ?? []).length > 0) counts.flows++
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
const FLOORS = { lines: 215, uml: 92, sysml: 41, ends: 45, parts: 25, sysmlParts: 17, flows: 3, none: 7, typed: 369, saved: 215, labelled: 91, retyped: 44, untouched: 61 }
const KIND_FLOORS = { typed: 2797, saved: 1388, nothing: 233, flows: 670, kept: 167 }
