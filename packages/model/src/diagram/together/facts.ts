import type { CommentThread } from '../comments'
import type { LogEntry } from '../log'
import type { CombinedFragment, InteractionFragment } from '../../uml/interaction'
import { ROOT_VIEW_ID } from '../workspace'
import type { View, Workspace } from '../workspace'

// What a workspace says, as facts about things that are known by what made them, not by their ids
// (bringTogether.ts). An id is made of what is there (`c2`, `Shop2`), so in two logs that went apart
// one id may be two things, and one thing may have two ids. A thing's *origin* is the entry that
// made it and which of that entry's things it is: the same in both logs, whatever its id there.
// The core has the same in packages/core/src/together/facts.rs.

/** What an id can be of. A box, a view and a decision are one in the workspace; the others in their view or interaction. */
export type ThingKind = 'object' | 'connection' | 'view' | 'frame' | 'step' | 'tagGroup' | 'tag' | 'decision' | 'interaction' | 'message' | 'fragment' | 'stateChange' | 'timeConstraint' | 'source' | 'iconSet' | 'thread' | 'workspace'

/** A thing where it is: `within` the view or the interaction its id counts in, `''` for the workspace. */
export interface Here {
  kind: ThingKind
  id: string
  within: string
}

/** The origins of the things of a workspace, by `keyOf`. */
export type Origins = ReadonlyMap<string, string>

export const keyOf = (kind: ThingKind, id: string, within = ''): string => `${kind}\n${within}\n${id}`

/** What stands in for the origin of an id that is of nothing there. */
const nowhere = (id: string) => `nothing\n${id}`

const INSIDE = 'inside-'
/** The box a view named by it is inside of; none for any other view. */
export const insideOf = (view: string): string | undefined => (view.startsWith(INSIDE) ? view.slice(INSIDE.length) : undefined)

/** The state of one side at one moment. */
export interface Shot {
  ws: Workspace
  threads: readonly CommentThread[]
  origins: Origins
}

/** One thing a workspace says: of what, which field of it, and what. */
export interface Fact {
  about: Here
  /** The field, as the event that sets it names it; `''`: that the thing is there. */
  field: string
  /** What it says, with the origins of the things it names: what is compared. */
  value: string
  /** The same as the workspace has it. */
  raw?: unknown
  /** Of a card: the view it is on. */
  view?: string
  /** The origins of the things it is about and names. */
  names: readonly string[]
}

export interface Facts {
  all: ReadonlyMap<string, Fact>
  /** The things of each list, by origin, in their order. */
  orders: ReadonlyMap<string, readonly string[]>
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** A value as text, whatever the order its fields were set in. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item === undefined ? null : item)).join(',')}]`
  if (!isObject(value)) return JSON.stringify(value) ?? 'null'
  const fields = Object.keys(value).filter((key) => value[key] !== undefined)
  return `{${fields.sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
}

/** An entry without the name of its writer: a server puts that there itself, and no file is believed about it. */
export const withoutWho = <T>(entry: T): T => (isObject(entry) && Object.hasOwn(entry, 'who') ? (Object.fromEntries(Object.entries(entry).filter(([key]) => key !== 'who')) as T) : entry)

/** Cuts the entry of this id and all after it off a log, and gives them: none where it is not there. */
export function cutFrom(log: LogEntry[], id: LogEntry['id']): LogEntry[] {
  const at = log.findIndex((entry) => entry.id === id)
  // `splice(-1)` would take the last one.
  return at < 0 ? [] : log.splice(at)
}

/** Every thing of a workspace, a thing before what is named by it. */
function* thingsOf(ws: Workspace, threads: readonly CommentThread[]): Generator<Here> {
  for (const { id } of ws.model.objects) yield { kind: 'object', id, within: '' }
  for (const { id } of ws.model.connections) yield { kind: 'connection', id, within: '' }
  for (const view of ws.views) {
    yield { kind: 'view', id: view.id, within: '' }
    for (const { id } of view.groups ?? []) yield { kind: 'frame', id, within: view.id }
    for (const { id } of view.flow?.steps ?? []) yield { kind: 'step', id, within: view.id }
  }
  for (const group of ws.tags ?? []) {
    yield { kind: 'tagGroup', id: group.id, within: '' }
    for (const { id } of group.tags) yield { kind: 'tag', id, within: '' }
  }
  for (const { number } of ws.decisions ?? []) yield { kind: 'decision', id: String(number), within: '' }
  for (const [id, interaction] of Object.entries(ws.interactions ?? {})) {
    yield { kind: 'interaction', id, within: '' }
    for (const { fragment } of fragmentsOf(interaction.fragments)) yield { kind: kindOfFragment(fragment), id: fragment.id, within: id }
    for (const change of interaction.stateChanges ?? []) yield { kind: 'stateChange', id: change.id, within: id }
    for (const constraint of interaction.timeConstraints ?? []) yield { kind: 'timeConstraint', id: constraint.id, within: id }
  }
  for (const { id } of ws.sysmlSources ?? []) yield { kind: 'source', id, within: '' }
  for (const { prefix } of ws.iconSets ?? []) yield { kind: 'iconSet', id: prefix, within: '' }
  for (const { id } of threads) yield { kind: 'thread', id, within: '' }
}

const isCombined = (fragment: InteractionFragment): fragment is CombinedFragment => 'operands' in fragment
const kindOfFragment = (fragment: InteractionFragment): ThingKind => (isCombined(fragment) ? 'fragment' : 'message')

/** The messages and fragments of an interaction in their order, each with where it is: the fragment around it and which of its operands. */
function* fragmentsOf(fragments: readonly InteractionFragment[], around?: { id: string; operand: number }): Generator<{ fragment: InteractionFragment; around?: { id: string; operand: number } }> {
  for (const fragment of fragments) {
    yield { fragment, ...(around && { around }) }
    if (isCombined(fragment)) for (const [operand, { fragments: inside }] of fragment.operands.entries()) yield* fragmentsOf(inside, { id: fragment.id, operand })
  }
}

/**
 * The origins after a change: what was there keeps its own, what is new is `maker`'s first, second,
 * … thing of its kind. The view inside a box and what a usage has from its definition are made of
 * the ids they stand for whenever they are needed, so they are known by those, whoever made them.
 */
export function originsAfter(before: Origins, ws: Workspace, threads: readonly CommentThread[], maker: string): Origins {
  const after = new Map<string, string>()
  const made = new Map<ThingKind, number>()
  let same = true
  const make = (kind: ThingKind) => {
    const nth = made.get(kind) ?? 0
    made.set(kind, nth + 1)
    return `${maker}\n${kind}\n${nth}`
  }
  const copies = new Map<string, () => string>()
  const given = new Set(before.values())
  const originOf = (kind: ThingKind, id: string): string => {
    const key = keyOf(kind, id)
    const copy = copies.get(key)
    if (!copy) return after.get(key) ?? nowhere(id)
    copies.delete(key)
    const origin = copy()
    after.set(key, origin)
    return origin
  }
  for (const { kind, id, within } of thingsOf(ws, threads)) {
    const key = keyOf(kind, id, within)
    const known = before.get(key)
    if (known !== undefined) {
      after.set(key, known)
      continue
    }
    same = false
    const box = kind === 'view' ? insideOf(id) : undefined
    const member = kind === 'object' ? ws.model.objects.find((o) => o.id === id)?.sysml?.inherited : kind === 'connection' ? ws.model.connections.find((c) => c.id === id)?.sysml?.inherited : undefined
    if (id === ROOT_VIEW_ID && kind === 'view') after.set(key, 'root')
    // A group of tags and a tag are given by their names (`objectTagged`): one of a name, whoever made it.
    else if (kind === 'tagGroup' || kind === 'tag') {
      const group = ws.tags!.find((g) => g.id === id || g.tags.some((t) => t.id === id))!
      const origin = kind === 'tagGroup' ? `named\n${folded(group.name)}` : `named\n${originOf('tagGroup', group.id)}\n${folded(group.tags.find((t) => t.id === id)!.name)}`
      after.set(key, given.has(origin) ? make(kind) : origin)
      given.add(origin)
    }
    // The boxes are known by now, but for the copies among them.
    else if (box !== undefined) after.set(key, `inside\n${originOf('object', box)}`)
    // `<usage>__<member>` (sysml/inherited.ts): the usage or the member may be a copy itself.
    else if (member !== undefined && id.endsWith(`__${member}`)) copies.set(key, () => `copy\n${originOf('object', id.slice(0, -member.length - 2))}\n${originOf(kind, member)}`)
    else after.set(key, make(kind))
  }
  for (const key of [...copies.keys()]) {
    const [kind, , id] = key.split('\n') as [ThingKind, string, string]
    originOf(kind, id)
  }
  return same && after.size === before.size ? before : after
}

const folded = (name: string) => name.trim().toLowerCase()

const kept = new WeakMap<Shot, Facts>()

/** What a workspace and its threads say. */
export function factsOf(shot: Shot): Facts {
  let facts = kept.get(shot)
  if (!facts) kept.set(shot, (facts = read(shot)))
  return facts
}

function read({ ws, threads, origins }: Shot): Facts {
  const all = new Map<string, Fact>()
  const orders = new Map<string, string[]>()
  const originOf = (kind: ThingKind, id: string, within = '') => origins.get(keyOf(kind, id, within)) ?? nowhere(id)

  /** What is said of one thing. */
  const about = (here: Here, view?: string) => {
    const origin = here.kind === 'workspace' ? 'workspace' : originOf(here.kind, here.id, here.within)
    const on = view === undefined ? '' : originOf('view', view)
    const names = view === undefined ? [origin] : [origin, on]
    const say = (field: string, value: string, raw: unknown, more: readonly string[] = []) => {
      all.set(`${origin}\n\n${on}\n\n${field}`, { about: here, field, value, raw, ...(view !== undefined && { view }), names: more.length > 0 ? [...names, ...more] : names })
    }
    /** A field that names another thing. */
    const refer = (field: string, kind: ThingKind, id: string | undefined, within = '') => {
      if (id === undefined) return
      const to = originOf(kind, id, within)
      say(field, to, id, [to])
    }
    /** A field that names others in no order that says anything: one fact each. */
    const hold = (field: string, kind: ThingKind, ids: readonly string[] | undefined, within = '') => {
      for (const id of ids ?? []) {
        const to = originOf(kind, id, within)
        say(`${field}\n${to}`, to, id, [to])
      }
    }
    /** The fields that name nothing, those of the objects in them one by one. */
    const tell = (value: object, but: readonly string[] = [], path = '') => {
      // In one order, whatever order they were set in: the first that does not fit is the one that is told.
      for (const key of Object.keys(value).sort()) {
        const said = (value as Record<string, unknown>)[key]
        const field = path + key
        if (said === undefined || but.includes(field)) continue
        if (isObject(said) && Object.keys(said).length > 0) tell(said, but, `${field}.`)
        else say(field, canonical(said), said)
      }
    }
    say('', origin, undefined)
    return { origin, say, refer, hold, tell }
  }
  const order = (list: string, origin: string) => {
    const there = orders.get(list)
    if (there) there.push(origin)
    else orders.set(list, [origin])
  }

  const whole = about({ kind: 'workspace', id: '', within: '' })
  for (const set of ws.hints?.off ?? []) whole.say(`off\n${set}`, set, set)
  for (const hint of ws.hints?.ignored ?? []) {
    const known = hintWith(hint, (kind, id) => originOf(kind, id))
    whole.say(`ignored\n${known}`, known, hint)
  }
  for (const [entry, meaning] of Object.entries(ws.key?.meanings ?? {})) whole.say(`meaning\n${entry}`, meaning, meaning)

  for (const object of ws.model.objects) {
    const said = about({ kind: 'object', id: object.id, within: '' })
    said.refer('parent', 'object', object.parent)
    // One tag of each group at most: another of the same group is another value.
    for (const id of object.tags ?? []) {
      const group = ws.tags?.find((g) => g.tags.some((t) => t.id === id))
      const tag = originOf('tag', id)
      said.say(`tag\n${group ? originOf('tagGroup', group.id) : ''}`, tag, id, [tag])
    }
    said.refer('uml.interaction', 'interaction', object.uml?.interaction)
    said.refer('uml.connection', 'connection', object.uml?.connection)
    said.refer('sysml.origin.source', 'source', object.sysml?.origin?.source)
    said.refer('sysml.inherited', 'object', object.sysml?.inherited)
    said.tell(object, ['id', 'parent', 'tags', 'uml.interaction', 'uml.connection', 'sysml.origin.source', 'sysml.inherited'])
    order('objects', said.origin)
  }
  for (const connection of ws.model.connections) {
    const said = about({ kind: 'connection', id: connection.id, within: '' })
    said.refer('from', 'object', connection.from)
    said.refer('to', 'object', connection.to)
    said.refer('sysml.inherited', 'connection', connection.sysml?.inherited)
    said.tell(connection, ['id', 'from', 'to', 'sysml.inherited'])
    order('connections', said.origin)
  }
  for (const view of ws.views) readView(view)

  function readView(view: View) {
    const said = about({ kind: 'view', id: view.id, within: '' })
    order('views', said.origin)
    said.refer('scope', 'object', view.scope)
    said.refer('context', 'object', view.context)
    said.refer('interaction', 'interaction', view.interaction)
    said.refer('sysml.within', 'view', view.sysml?.within)
    said.refer('sysml.origin.source', 'source', view.sysml?.origin?.source)
    said.hold('connections', 'connection', view.connections)
    said.hold('deployed', 'object', view.deployed)
    said.hold('around', 'object', view.around)
    said.hold('leftOff', 'object', view.leftOff)
    for (const { box, ...why } of view.sysml?.undecided ?? []) said.say(`undecided\n${originOf('object', box)}\n${canonical(why)}`, 'so', { box, ...why }, [originOf('object', box)])
    said.tell(view, ['id', 'scope', 'context', 'interaction', 'sysml.within', 'sysml.origin.source', 'sysml.undecided', 'connections', 'deployed', 'around', 'leftOff', 'positions', 'sizes', 'attached', 'groups', 'flow.steps'])
    for (const [id, at] of Object.entries(view.positions)) {
      const card = about({ kind: 'object', id, within: '' }, view.id)
      card.say('place', canonical(at), at)
      const size = view.sizes && Object.hasOwn(view.sizes, id) ? view.sizes[id] : undefined
      if (size) card.say('size', canonical(size), size)
      const on = view.attached && Object.hasOwn(view.attached, id) ? view.attached[id] : undefined
      card.refer('stuckOn', 'object', on)
    }
    for (const frame of view.groups ?? []) {
      const one = about({ kind: 'frame', id: frame.id, within: view.id })
      one.refer('parent', 'frame', frame.parent, view.id)
      // A card stands in one frame at most: in another, that is another value of the card's.
      for (const id of frame.members) about({ kind: 'object', id, within: '' }, view.id).refer('frame', 'frame', frame.id, view.id)
      one.tell(frame, ['id', 'parent', 'members'])
      order(`frames\n${said.origin}`, one.origin)
    }
    if (view.flow) said.say('flow', 'so', true)
    for (const step of view.flow?.steps ?? []) {
      const one = about({ kind: 'step', id: step.id, within: view.id })
      one.refer('connection', 'connection', step.connection)
      one.tell(step, ['id', 'connection'])
      order(`steps\n${said.origin}`, one.origin)
    }
  }

  for (const group of ws.tags ?? []) {
    const said = about({ kind: 'tagGroup', id: group.id, within: '' })
    said.tell(group, ['id', 'tags'])
    order('tagGroups', said.origin)
    for (const tag of group.tags) {
      const one = about({ kind: 'tag', id: tag.id, within: '' })
      one.refer('group', 'tagGroup', group.id)
      one.tell(tag, ['id'])
      order(`tags\n${said.origin}`, one.origin)
    }
  }
  for (const decision of ws.decisions ?? []) {
    const said = about({ kind: 'decision', id: String(decision.number), within: '' })
    said.refer('supersededBy', 'decision', decision.supersededBy === undefined ? undefined : String(decision.supersededBy))
    said.hold('boxes', 'object', decision.boxes)
    said.hold('connections', 'connection', decision.connections)
    said.tell(decision, ['number', 'supersededBy', 'boxes', 'connections'])
  }
  for (const [id, interaction] of Object.entries(ws.interactions ?? {})) {
    const said = about({ kind: 'interaction', id, within: '' })
    for (const lifeline of interaction.lifelines) {
      const box = originOf('object', lifeline.object)
      said.say(`lifeline\n${box}`, box, lifeline.object, [box])
      if (lifeline.timeline !== undefined) said.say(`timeline\n${box}`, lifeline.timeline, lifeline.timeline, [box])
      order(`lifelines\n${said.origin}`, box)
    }
    for (const { fragment, around } of fragmentsOf(interaction.fragments)) {
      const one = about({ kind: kindOfFragment(fragment), id: fragment.id, within: id })
      order(`fragments\n${said.origin}`, one.origin)
      if (around) one.say('in', `${originOf('fragment', around.id, id)}\n${around.operand}`, around)
      if (isCombined(fragment)) {
        one.hold('covers', 'object', fragment.covers)
        one.refer('interaction', 'interaction', fragment.interaction)
        one.say('guards', canonical(fragment.operands.map(({ guard }) => guard ?? null)), fragment.operands.map(({ guard }) => guard ?? null))
        one.tell(fragment, ['id', 'covers', 'interaction', 'operands'])
      } else {
        one.refer('from', 'object', fragment.from)
        one.refer('to', 'object', fragment.to)
        one.refer('connection', 'connection', fragment.connection)
        one.refer('gate.ref', 'fragment', fragment.gate?.ref, id)
        one.tell(fragment, ['id', 'from', 'to', 'connection', 'gate.ref'])
      }
    }
    for (const change of interaction.stateChanges ?? []) {
      const one = about({ kind: 'stateChange', id: change.id, within: id })
      one.refer('lifeline', 'object', change.lifeline)
      one.tell(change, ['id', 'lifeline'])
    }
    for (const constraint of interaction.timeConstraints ?? []) {
      const one = about({ kind: 'timeConstraint', id: constraint.id, within: id })
      one.refer('lifeline', 'object', constraint.lifeline)
      one.tell(constraint, ['id', 'lifeline'])
    }
  }
  for (const source of ws.sysmlSources ?? []) {
    const said = about({ kind: 'source', id: source.id, within: '' })
    said.refer('view', 'view', source.view)
    said.tell(source, ['id', 'view'])
  }
  for (const set of ws.iconSets ?? []) about({ kind: 'iconSet', id: set.prefix, within: '' }).tell(set)
  for (const thread of threads) {
    const said = about({ kind: 'thread', id: thread.id, within: '' })
    said.refer('view', 'view', thread.view)
    said.refer('card', 'object', thread.card?.object)
    said.say('at', canonical([thread.at, thread.card?.offset]), thread.at)
    // Who resolved it, and when, is no matter where both did.
    if (thread.resolved) said.say('resolved', 'so', thread.resolved)
    for (const comment of thread.comments) said.say(`comment\n${comment.id}`, canonical(comment), comment.text)
  }
  return { all, orders }
}

/** A hint's key (`hintKey`, hints.ts) with the ids in it said another way: `<rule>:<object|connection>:<id>[@<view>]`. */
export function hintWith(hint: string, id: (kind: 'object' | 'connection' | 'view', id: string) => string): string {
  const parts = /^([^:]+):(object|connection):([^@]+)(?:@(.*))?$/s.exec(hint)
  if (!parts) return hint
  const [, rule, kind, element, view] = parts
  return `${rule}:${kind}:${id(kind as 'object' | 'connection', element!)}${view === undefined ? '' : `@${id('view', view)}`}`
}

/** A thing as a person knows it: its name, what a line goes between, the diagram of a card or of what is on one. */
export interface Thing {
  kind: ThingKind
  id: string
  name?: string
  /** Of a line, and of a message: the names of the boxes at its ends. */
  from?: string
  to?: string
  /** Of a card, a frame and a step: the diagram it is on; without a name the Overview. */
  view?: { id: string; name?: string }
}

/** The thing of a fact in words, as the workspace it was read from has it. */
export function thingOf({ about: { kind, id, within }, view }: Pick<Fact, 'about' | 'view'>, { ws }: Shot): Thing {
  const box = (one: string | undefined) => ws.model.objects.find((o) => o.id === one)?.name
  const viewNamed = (one: string): { id: string; name?: string } => {
    const found = ws.views.find((v) => v.id === one)
    return { id: one, ...said('name', found?.name ?? box(found?.scope)) }
  }
  const on = view ?? (kind === 'frame' || kind === 'step' ? within : undefined)
  const where = on !== undefined && { view: viewNamed(on) }
  switch (kind) {
    case 'object':
      return { kind, id, ...said('name', box(id)), ...where }
    case 'connection': {
      const line = ws.model.connections.find((c) => c.id === id)
      return { kind, id, ...said('name', line?.label), ...said('from', box(line?.from)), ...said('to', box(line?.to)) }
    }
    case 'view':
      return { kind, id, ...said('name', viewNamed(id).name) }
    case 'frame':
      return { kind, id, ...said('name', ws.views.find((v) => v.id === within)?.groups?.find((g) => g.id === id)?.name), ...where }
    case 'step':
      return { kind, id, ...said('name', ws.views.find((v) => v.id === within)?.flow?.steps.find((s) => s.id === id)?.text), ...where }
    case 'tagGroup':
      return { kind, id, ...said('name', ws.tags?.find((g) => g.id === id)?.name) }
    case 'tag':
      return { kind, id, ...said('name', ws.tags?.flatMap((g) => g.tags).find((t) => t.id === id)?.name) }
    case 'decision':
      return { kind, id, ...said('name', ws.decisions?.find((d) => String(d.number) === id)?.title) }
    case 'message': {
      const fragments = ws.interactions && Object.hasOwn(ws.interactions, within) ? ws.interactions[within]!.fragments : []
      for (const { fragment } of fragmentsOf(fragments)) if (fragment.id === id && !isCombined(fragment)) return { kind, id, name: fragment.text, ...said('from', box(fragment.from)), ...said('to', box(fragment.to)) }
      return { kind, id }
    }
    case 'iconSet':
      return { kind, id, ...said('name', ws.iconSets?.find((s) => s.prefix === id)?.name) }
    default:
      return { kind, id }
  }
}
const said = <K extends string>(key: K, value: string | undefined) => (value === undefined ? {} : ({ [key]: value } as Record<K, string>))
