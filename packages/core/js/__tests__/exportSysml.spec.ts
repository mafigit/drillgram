// A view written as SysML v2 text (J142; #105, #119): `export_diagram` as `sysml` (src/sysml_text/writing)
// against the web's `sysmlFormat.serialize(sysmlDiagramOfView(…))`, to the letter: the texts the model's own
// tests read, imported and then drawn as models of the app's own, and the corpus's workspaces, with names,
// data, lines, nesting and views changed by seed from each one's own text. Then those texts imported and
// edited as a person or an agent does, a field, a row, a line at a time: written into the text they were read
// from. `EXPORT_COUNTS=<file>` writes what was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, ROOT_VIEW_ID, SYSML_CONNECTION_METACLASSES, SYSML_METACLASSES, emptyWorkspace, flowSequence, sysmlDiagramOfView, sysmlElementHas, sysmlFormat, tidySysmlConnection, tidySysmlElement, tidySysmlView, viewTitle } from '@drillgram/model'
import type { Connection, Interaction, ModelObject, SysmlConnection, SysmlElement, SysmlView, View, ViewNotation, Workspace } from '@drillgram/model'
// The text's entry puts the reader and writer in place for `sysmlFormat`.
import '@drillgram/model/sysml-text'
import { beforeAll, expect, it } from 'vitest'
import { fileName } from '../../../../apps/web/src/export/fileName'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor, fewOf } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'
import { sysmlTexts, withText } from './sysmlTexts'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const one = <T>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!

/** Names that need quotes, words of the language, two alike, one that another's chain starts with. */
const NAMES = ['Engine', 'engine', 'Front Wheel', 'part', 'entry', 'then', 'start', 'done', "it's", 'back\\slash', 'Größe', '日本 🚲', 'a::b', 'a.b', '1st', ' ', '', 'two\nlines', 'toString', 'DiagramLayouts', '*', 'Car']
const PATHS = ['Engine', 'engine', 'Car::engine', "'Front Wheel'", 'engine.piston', 'Pkg::Link', 'x.y.z', "Car::'Front Wheel'.p"]
const TEXTS = ['A thing.', 'Two\nlines.', 'ends */ early', ' spaced  out ', '\ttabbed\n\n    and in', 'Größe "in" \\ 日本 🚲']
const SAYS = ['ok', 'x > 0', 'ready and not off', 'after 5 [s]', 'send Ping() to b', 'a; b', '{ x }', "'Front Wheel'"]
const KEPT = ['attribute x : Real = 1;', '/* a note */', 'comment about engine /* said */', 'part def Inner {\n    part a;\n}', '// a line', 'import ScalarValues::*;', '@Safety { isMandatory = true; }', 'end part p;']

/** Every part an element can have, each more often left out; `tidySysmlElement` keeps those of its metaclass. */
function elementOf(random: Random, metaclass = one(random, SYSML_METACLASSES)): SysmlElement {
  const some = (of: () => object, share = 0.3) => (random() < share ? of() : {})
  const row = () => ({ name: one(random, NAMES), ...some(() => ({ shortName: one(random, ['s1', 'S 2']) })), ...some(() => ({ type: one(random, PATHS) }), 0.6), ...some(() => ({ multiplicity: one(random, ['1', '0..*', 'a b']) })), ...some(() => ({ direction: one(random, ['in', 'out', 'inout']) })), ...some(() => ({ isConjugated: true })) })
  const rows = () => Array.from({ length: 1 + Math.floor(random() * 3) }, row)
  const rule = () => ({ ...some(() => ({ name: one(random, NAMES) }), 0.5), ...some(() => ({ type: one(random, PATHS) })), ...some(() => ({ expression: one(random, ['mass <= 10 [kg]', 'x > 0 and\n    y < 1', 'true']) }), 0.7) })
  const rules = () => Array.from({ length: 1 + Math.floor(random() * 2) }, rule)
  const tidy = tidySysmlElement({
    metaclass,
    ...some(() => ({ isAbstract: true })),
    ...some(() => ({ shortName: one(random, ['s1', 'S 2', "o'k", 'part']) })),
    ...some(() => ({ type: one(random, PATHS) }), 0.5),
    ...some(() => ({ multiplicity: one(random, ['1', '0..*', '*', '2..4', 'many']) })),
    ...some(() => ({ direction: one(random, ['in', 'out', 'inout']) })),
    ...some(() => ({ isConjugated: true })),
    ...some(() => ({ doc: one(random, TEXTS) })),
    ...some(() => ({ attributes: rows() })),
    ...some(() => ({ ports: rows() })),
    ...some(() => ({ parameters: rows() })),
    ...some(() => ({ isParameter: true })),
    ...some(() => ({ isParallel: true })),
    ...Object.fromEntries(['entry', 'do', 'exit', 'payload', 'via', 'receiver', 'performs'].filter(() => random() < 0.3).map((part) => [part, one(random, [...SAYS, ...PATHS])])),
    ...some(() => ({ subject: row() })),
    ...some(() => ({ require: rules() })),
    ...some(() => ({ assume: rules() })),
    ...some(() => ({ expression: one(random, ['mass <= 10 [kg]', 'x > 0 and\n    y < 1']) })),
    ...some(() => ({ stakeholders: rows() })),
    ...some(() => ({ concerns: rows() })),
    ...some(() => ({ frames: rules() })),
    ...some(() => ({ objective: one(random, TEXTS) })),
    ...some(() => ({ flows: [{ kind: 'flow', from: one(random, PATHS), to: one(random, PATHS), ...some(() => ({ item: 'Fuel' })), ...some(() => ({ name: one(random, NAMES) })) }] })),
    ...some(() => ({ unmapped: [one(random, KEPT), one(random, KEPT)].slice(0, 1 + Math.floor(random() * 2)) })),
  })
  return tidy ?? { metaclass }
}

function lineOf(random: Random, metaclass = one(random, SYSML_CONNECTION_METACLASSES)): SysmlConnection {
  const some = (of: () => object, share = 0.3) => (random() < share ? of() : {})
  const flow = () => ({ kind: one(random, ['flow', 'message']), ...some(() => ({ name: one(random, NAMES) })), ...some(() => ({ type: one(random, PATHS) })), ...some(() => ({ item: one(random, ['Fuel', 'fuel : Fuel']) })), ...some(() => ({ isReversed: true })), ...some(() => ({ text: 'flow of Fuel from a.x to b.y;' })) })
  const tidy = tidySysmlConnection({
    metaclass,
    ...some(() => ({ sourceChain: one(random, PATHS) })),
    ...some(() => ({ targetChain: one(random, PATHS) })),
    ...some(() => ({ type: one(random, PATHS) })),
    ...some(() => ({ item: one(random, ['Fuel', 'fuel : Fuel']) })),
    ...some(() => ({ multiplicity: one(random, ['1', '0..*']) })),
    ...some(() => ({ sourceEnd: one(random, NAMES) })),
    ...some(() => ({ targetEnd: one(random, NAMES) })),
    ...some(() => ({ flows: [flow(), flow()].slice(0, 1 + Math.floor(random() * 2)) })),
    ...some(() => ({ trigger: one(random, SAYS) })),
    ...some(() => ({ guard: one(random, SAYS) })),
    ...some(() => ({ effect: one(random, SAYS) })),
  })
  return tidy ?? { metaclass }
}

const NOTATIONS: ViewNotation[] = ['sysmlGeneral', 'sysmlInterconnection', 'sysmlActionFlow', 'sysmlStateTransition', 'sysmlSequence', 'umlClass']

/** The model as if it had been drawn in the app: of no text, or of one that is gone. */
function ofNoText(ws: Workspace, random: Random): Workspace {
  const forgotten = random() < 0.8
  const without = <T extends { sysml?: SysmlElement | SysmlView }>(item: T): T => {
    if (!forgotten || item.sysml?.origin === undefined) return item
    const { origin: _, ...sysml } = item.sysml
    return { ...item, sysml }
  }
  const { sysmlSources: _, ...rest } = ws
  return { ...rest, model: { ...ws.model, objects: ws.model.objects.map(without) }, views: ws.views.map(without) }
}

/** Names, data, lines, nesting and views changed: this share of each. */
function changed(ws: Workspace, random: Random, share: number): Workspace {
  const some = (of: () => object, of10 = share) => (random() < of10 ? of() : {})
  const ids = ws.model.objects.map((o) => o.id)
  if (ids.length === 0) return ws
  const parentOf = new Map(ws.model.objects.map((o) => [o.id, o.parent]))
  /** Another box it can be a part of: none that is a part of it. */
  const moved = (id: string) => {
    const into = one(random, ids)
    for (let at: string | undefined = into; at !== undefined; at = parentOf.get(at)) if (at === id) return {}
    parentOf.set(id, into)
    return { parent: into }
  }
  const object = (o: ModelObject): ModelObject => {
    if (o.sysml?.inherited !== undefined) return o
    return {
      ...o,
      ...some(() => ({ name: one(random, NAMES) })),
      ...some(() => ({ description: one(random, [...TEXTS, '']) }), share / 2),
      ...some(() => {
        const sysml = elementOf(random)
        return { sysml: { ...sysml, ...(o.sysml?.origin && sysmlElementHas(sysml.metaclass, 'origin') && { origin: o.sysml.origin }) } }
      }),
      ...some(() => ({ kind: one(random, ['box', 'container', 'component']), external: true as const }), share / 5),
      ...some(() => ({ fill: one(random, ['blue', 'grey'] as const) }), share / 3),
      ...some(() => ({ icons: ['postgresql', 'aws-lambda', ...(random() < 0.05 ? ['own:queue'] : [])] }), share / 3),
      ...some(() => moved(o.id), share / 2),
    }
  }
  const objects = ws.model.objects.map(object)
  const connections = ws.model.connections.map((c): Connection =>
    c.sysml?.inherited !== undefined
      ? c
      : { ...c, ...some(() => ({ sysml: lineOf(random) })), ...some(() => ({ label: one(random, [...NAMES, ...SAYS]) })), ...some(() => ({ colour: one(random, ['red', 'teal'] as const) }), share / 2), ...some(() => ({ line: one(random, ['dashed', 'dotted'] as const) }), share / 2), ...some(() => ({ technology: 'HTTPS' }), share / 5) },
  )
  const more = Array.from({ length: Math.floor(random() * share * ids.length * 1.5) }, (_, i): Connection => ({ id: `more${i}`, from: one(random, ids), to: one(random, ids), sysml: lineOf(random), ...some(() => ({ label: one(random, NAMES) }), 0.5) }))
  const view = (v: View): View => {
    if (v.flow || v.interaction || v.context) return v
    const isNamed = v.name !== undefined
    return {
      ...v,
      ...some(() => ({ notation: one(random, NOTATIONS) })),
      ...(isNamed && some(() => ({ sysml: tidySysmlView({ metaclass: one(random, ['ViewUsage', 'ViewDefinition']), ...some(() => ({ type: one(random, ['PartsView', 'GeneralView', 'StandardViewDefinitions::StateTransitionView', "'Front Wheel'"]) }), 0.5), ...some(() => ({ render: one(random, ['asTreeDiagram', 'Views::asInterconnectionDiagram', 'mine']) }), 0.5), ...some(() => ({ filters: ['@SysML::PartUsage', "@Car::'Front Wheel'"] }), 0.5), ...some(() => ({ viewpoints: ['satisfy requirement s : Structure;'] }), 0.5), ...some(() => ({ doc: one(random, TEXTS) }), 0.5), ...some(() => ({ aliases: ['Eng for Car::engine'] }), 0.5), ...some(() => ({ unmapped: [one(random, KEPT)] }), 0.5) }) }))),
      ...(isNamed && some(() => ({ name: one(random, NAMES.filter((name) => name.trim() !== '' && !name.includes('\n'))) }))),
      ...some(() => ({ enclosing: random() < 0.5 }), share / 3),
    }
  }
  const views = ws.views.map(view)
  // Named views beside the first, drawn as SysML: written as its `view`s.
  for (let n = 1; n <= 2; n++) {
    if (random() >= share * 2) continue
    const shown = ids.filter(() => random() < 0.3)
    const scope = random() < 0.5 ? one(random, ids) : undefined
    views.push({ id: `beside${n}`, name: one(random, ['Parts', 'Front Wheel', 'part', 'Parts']), ...(scope !== undefined && { scope }), notation: one(random, NOTATIONS), positions: Object.fromEntries(shown.map((id, i) => [id, { x: i * 300, y: Math.floor(random() * 9) * 12.5 }])), connections: [] })
  }
  return { ...ws, model: { ...ws.model, objects, connections: [...connections, ...more] }, views }
}

type Said = Record<string, unknown>

/** A list with an item dropped, changed, moved or added, those added of another list. */
function editedList(random: Random, list: readonly unknown[], others: readonly unknown[]): unknown[] {
  const at = Math.floor(random() * list.length)
  const way = random()
  if (list.length === 0 || way < 0.25) return [...list, ...others.slice(0, 1)]
  if (way < 0.5) return list.filter((_, index) => index !== at)
  if (way < 0.65) return [...list.slice(at), ...list.slice(0, at)]
  const [was, other] = [list[at], others[0]]
  const isRow = typeof was === 'object' && was !== null && typeof other === 'object' && other !== null
  const now = isRow ? editedFields(random, was as Said, other as Said) : (other ?? was)
  return list.map((item, index) => (index === at ? now : item))
}

/** One or two of the fields of data changed, to those of other data of its kind or to none; never what it is, nor where it was read. */
function editedFields(random: Random, was: Said, other: Said): Said {
  const keys = [...new Set([...Object.keys(was), ...Object.keys(other)])].filter((key) => key !== 'metaclass' && key !== 'origin' && key !== 'kind' && key !== 'id')
  if (keys.length === 0) return was
  const now = { ...was }
  for (let n = random() < 0.6 ? 1 : 2; n > 0; n--) {
    const key = one(random, keys)
    const [before, value] = [now[key], other[key]]
    if (Array.isArray(before) && random() < 0.8) now[key] = editedList(random, before, Array.isArray(value) ? value : [])
    else if (value === undefined || (before !== undefined && random() < 0.2)) delete now[key]
    else now[key] = value
  }
  return now
}

/** A workspace of an imported text edited in the app: this share of its boxes, lines, messages and views each changed in one way. */
function editedInApp(ws: Workspace, random: Random, share: number): Workspace {
  const is = (of = share) => random() < of
  const parentOf = new Map(ws.model.objects.map((o) => [o.id, o.parent]))
  const isIn = (id: string, around: ReadonlySet<string>) => {
    for (let at: string | undefined = id; at !== undefined; at = parentOf.get(at)) if (around.has(at)) return true
    return false
  }
  const deleted = new Set(ws.model.objects.filter(() => is(share / 4)).map((o) => o.id))
  // What was in a deleted box goes with it, or moved out of it before.
  const left = ws.model.objects.filter((o) => {
    if (deleted.has(o.id)) return false
    if (o.parent === undefined || !isIn(o.parent, deleted)) return true
    if (is(0.7)) return false
    parentOf.set(o.id, undefined)
    return true
  }).filter((o) => !isIn(o.id, deleted))
  const ids = left.map((o) => o.id)
  const names = [...NAMES, ...left.map((o) => o.name)]
  const objects = left.map((o): ModelObject => {
    let now = { ...o, parent: parentOf.get(o.id) }
    if (o.sysml?.inherited === undefined) {
      if (is()) now.name = one(random, names)
      if (is() && o.sysml !== undefined) now.sysml = tidySysmlElement(editedFields(random, o.sysml as unknown as Said, elementOf(random, o.sysml.metaclass) as unknown as Said)) ?? o.sysml
      if (is(share / 6)) {
        const { origin } = (o.sysml ?? {}) as { origin?: SysmlElement['origin'] }
        const sysml = elementOf(random)
        now.sysml = { ...sysml, ...(origin && sysmlElementHas(sysml.metaclass, 'origin') && { origin }) }
      }
      if (is(share / 3)) {
        const into = is(0.2) ? undefined : one(random, ids)
        if (into === undefined || !isIn(into, new Set([o.id]))) {
          parentOf.set(o.id, into)
          now = { ...now, parent: into }
        }
      }
      if (is(share / 5)) now.fill = one(random, ['blue', 'grey'] as const)
    }
    const { parent, ...rest } = now
    return parent === undefined ? rest : { ...rest, parent }
  })
  for (let n = is(share * 2) ? 1 + Math.floor(random() * 2) : 0; n > 0; n--) {
    const parent = ids.length === 0 || is(0.3) ? undefined : one(random, ids)
    objects.push({ id: `new${n}`, kind: 'box', name: one(random, names), ...(parent !== undefined && { parent }), ...(is(0.9) && { sysml: elementOf(random) }) })
  }
  const all = objects.map((o) => o.id)
  const has = new Set(all)
  const connections = ws.model.connections.filter((c) => has.has(c.from) && has.has(c.to) && !is(share / 3)).map((c): Connection => {
    if (c.sysml?.inherited !== undefined || !is()) return c
    const way = random()
    if (way < 0.2) return { ...c, label: one(random, [...names, ...SAYS]) }
    if (way < 0.35) return { ...c, to: one(random, all) }
    if (way < 0.45) return { ...c, from: one(random, all) }
    if (way < 0.5 || c.sysml === undefined) return { ...c, sysml: lineOf(random) }
    return { ...c, sysml: tidySysmlConnection(editedFields(random, c.sysml as unknown as Said, lineOf(random, c.sysml.metaclass) as unknown as Said)) ?? c.sysml }
  })
  const kinds = [...SYSML_CONNECTION_METACLASSES, ...ws.model.connections.flatMap((c) => (c.sysml ? [c.sysml.metaclass, c.sysml.metaclass] : []))]
  for (let n = is(share * 2) && all.length > 0 ? 1 + Math.floor(random() * 3) : 0; n > 0; n--) connections.push({ id: `more${n}`, from: one(random, all), to: one(random, all), sysml: lineOf(random, one(random, kinds)), ...(is(0.4) && { label: one(random, names) }) })
  const lines = new Set(connections.map((c) => c.id))
  const interactions = Object.fromEntries(Object.entries(ws.interactions ?? {}).flatMap(([id, interaction]): [string, Interaction][] => {
    if (!interaction.lifelines.every((lifeline) => has.has(lifeline.object))) return []
    const fragments = is(share * 2) ? (editedList(random, interaction.fragments, interaction.fragments.map((fragment, at) => ({ ...fragment, id: `again${at}`, ...(is(0.5) && { text: one(random, ['ping', 'pong of Pong', 'of Ping', "'a b'"]) }), ...(is(0.2) && { sysml: { follows: ['ping'] } }) }))) as Interaction['fragments']) : interaction.fragments
    // One left without what every message has is no message.
    const said = ['kind', 'from', 'to', 'text']
    const messages = fragments.filter((fragment) => !said.some((each) => each in fragment) || said.every((each) => each in fragment))
    return [[id, { ...interaction, fragments: [...new Map(messages.map((fragment) => [fragment.id, fragment])).values()] }]]
  }))
  const views = ws.views.flatMap((view, index): View[] => {
    if (view.interaction !== undefined && interactions[view.interaction] === undefined) return []
    if (view.scope !== undefined && !has.has(view.scope)) return []
    if (view.id !== ROOT_VIEW_ID && is(share / 4)) return []
    const isSysml = view.sysml !== undefined && view.interaction === undefined
    let positions = Object.fromEntries(Object.entries(view.positions).filter(([id]) => has.has(id) && !(isSysml && is(share / 2))))
    const added = isSysml ? all.filter(() => is(share / 4)) : view.id === ROOT_VIEW_ID ? all.filter((id) => id.startsWith('new')) : []
    positions = { ...positions, ...Object.fromEntries(added.map((id, at) => [id, { x: 40 + at * 300, y: 900 + index * 50 }])) }
    const now: View = { ...view, positions, connections: view.connections.filter((id) => lines.has(id)) }
    if (!isSysml) return [now]
    if (is()) now.name = one(random, NAMES.filter((name) => name.trim() !== '' && !name.includes('\n')))
    if (is()) now.notation = one(random, NOTATIONS)
    if (is()) {
      const other = { type: one(random, ['PartsView', 'GeneralView', 'StandardViewDefinitions::StateTransitionView']), render: one(random, ['asTreeDiagram', 'Views::asInterconnectionDiagram']), filters: [one(random, ['@SysML::PartUsage', '@SysML::PartDefinition', "@Car::'Front Wheel'"])], viewpoints: ['satisfy requirement s : Structure;'], doc: one(random, TEXTS), aliases: ['Eng for Car::engine'] }
      now.sysml = tidySysmlView(editedFields(random, view.sysml as unknown as Said, other)) ?? view.sysml!
    }
    if (is(share / 6) && Object.keys(positions).length === 0) now.sysml = { ...now.sysml!, metaclass: now.sysml!.metaclass === 'ViewUsage' ? 'ViewDefinition' : 'ViewUsage' }
    if (is(share / 4)) {
      const { scope: _, ...rest } = now
      const into = is(0.3) || all.length === 0 ? undefined : one(random, all)
      return [{ ...rest, ...(into !== undefined && { scope: into }), sysml: { ...now.sysml!, moved: true } }]
    }
    return [now]
  })
  if (is(share)) views.push({ id: 'beside', name: one(random, ['Parts', 'Front Wheel', 'part']), ...(is(0.5) && all.length > 0 && { scope: one(random, all) }), notation: one(random, NOTATIONS), positions: Object.fromEntries(all.filter(() => is(0.3)).map((id, at) => [id, { x: at * 300, y: 12.5 }])), connections: [], ...(is(0.7) && { sysml: tidySysmlView({ metaclass: 'ViewUsage', filters: ['@SysML::PartUsage'] })! }) })
  const sysmlSources = (ws.sysmlSources ?? []).map((source) => {
    if (!is(0.2)) return source
    const { layout: _, ...rest } = source
    return rest
  })
  return { ...ws, model: { ...ws.model, objects, connections }, views, sysmlSources, ...(ws.interactions !== undefined && { interactions }) }
}

/** The workspaces compared: of the texts, each with none, one or two others; of the corpus, a share. */
function* workspaces(): Generator<{ name: string; ws: Workspace; own: boolean }> {
  const texts = sysmlTexts().filter((text) => text.length < 8000)
  for (const text of texts) {
    const name = `text ${text}`
    const random = drawnFor(name)
    const first = withText(emptyWorkspace(), text)
    if (first !== undefined) yield { name, ws: (random() < 0.3 && withText(first, one(random, texts))) || first, own: false }
  }
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    if (among(name, 0.15)) yield { name, ws: (JSON.parse(line) as { workspace: Workspace }).workspace, own: true }
  }
}

/**
 * What the web answers, or why it refuses, as an agent's `export_diagram` (`agentEditor.ts`); what stops its writer
 * without words of its own is none of the core's to say: it hands it over.
 */
function theWebs(ws: Workspace, view: string): { answer: { file_name: string; format: string; text: string } } | { refused: string } | { stopped: string } {
  if (flowSequence(ws, view)) return { refused: 'SysML v2 is not written for a flow.' }
  try {
    return { answer: { file_name: fileName(viewTitle(ws, view), 'sysml'), format: 'sysml', text: sysmlFormat.serialize(sysmlDiagramOfView(ws, view)) } }
  } catch (error) {
    return error instanceof DiagramFormatError ? { refused: error.message } : { stopped: String(error) }
  }
}

/** What a text has, by what says so before the package that keeps where it is drawn. */
const PARTS: [string, RegExp][] = [
  ['packages', /^ *package (?!DiagramLayouts)/m],
  ['definitions', /^ *(abstract )?\w+ def /m],
  ['nested', /^ {8,}\w/m],
  ['quoted', /'[^'\n]+'/],
  ['specialized', / :> /],
  ['redefined', / :>> /],
  ['dependencies', /^ *dependency /m],
  ['connected', /\bconnect /],
  ['flows', /\bflow\b/],
  ['bindings', /^ *bind(ing)? /m],
  ['successions', /^ *(then|first|succession) /m],
  ['transitions', /^ *transition /m],
  ['states', /^ *(entry|do|exit) /m],
  ['requirements', /^ *(require|assume|subject|satisfy|verify) /m],
  ['objectives', /^ *objective /m],
  ['allocated', /\ballocat/],
  ['views', /^ *view (def )?/m],
  ['exposed', /^ *expose /m],
  ['messages', /^ *message /m],
  ['docs', /^ *doc \/\*/m],
]

/** Half of what ran on 2026-12-29. */
const FLOORS: Record<string, number> = { compared: 10200, refused: 498, flowRefused: 81, stopped: 0, ofItsText: 695, layouts: 9430, packages: 953, definitions: 3730, nested: 4110, quoted: 5810, specialized: 2610, redefined: 2200, dependencies: 1110, connected: 652, flows: 1020, bindings: 409, successions: 1140, transitions: 397, states: 426, requirements: 1960, objectives: 922, allocated: 807, views: 2880, exposed: 1840, messages: 211, docs: 2720 }
const EDITED_FLOORS: Record<string, number> = { compared: 29700, refused: 1500, flowRefused: 0, stopped: 0, ofItsText: 13980, layouts: 23200, packages: 3100, definitions: 10570, nested: 12390, quoted: 16900, specialized: 11900, redefined: 10600, dependencies: 2320, connected: 1470, flows: 2120, bindings: 752, successions: 2810, transitions: 724, states: 712, requirements: 4530, objectives: 1250, allocated: 1850, views: 2240, exposed: 1530, messages: 479, docs: 7710, unchanged: 4030 }

/** The two exports of the views of workspaces compared, and what they have counted. */
class Compared {
  counts: Record<string, number> = { compared: 0, refused: 0, flowRefused: 0, stopped: 0, ofItsText: 0, layouts: 0, ...Object.fromEntries(PARTS.map(([part]) => [part, 0])) }
  failed: string[] = []

  /** The Overview of a workspace, and two of its other views. */
  add(name: string, base: Workspace): void {
    const { counts } = this
    const handle = core.sessions.open({ base })
    if (typeof handle !== 'number') {
      counts['unopened'] = (counts['unopened'] ?? 0) + 1
      if (process.env['EXPORT_FAILED']) appendFileSync(`${process.env['EXPORT_FAILED']}.unopened`, `${JSON.stringify({ name, handle })}\n`)
      return
    }
    try {
      for (const { id: asked } of [base.views.find((v) => v.id === ROOT_VIEW_ID)!, ...fewOf(base.views.filter((v) => v.id !== ROOT_VIEW_ID), 2, (view) => view.id)]) {
        core.sessions.set(handle, { view: asked })
        const { workspace, view: id } = core.sessions.shown(handle)
        const theirs = theWebs(workspace, id)
        const ours = core.sessions.tool(handle, 'export_diagram', { format: 'sysml' }, { at: '2026-12-29T10:00:00.000Z' })
        counts['compared']!++
        const source = workspace.sysmlSources?.find((source) => source.view === id)
        if (source !== undefined) counts['ofItsText']!++
        const isSame = 'stopped' in theirs ? 'unported' in ours : JSON.stringify(ours) === JSON.stringify(theirs)
        if (!isSame) {
          this.failed.push(`${name.slice(0, 200)}, view ${id}: ${firstDifference(ours, theirs) ?? 'the order of keys'}`)
          if (process.env['EXPORT_FAILED']) appendFileSync(process.env['EXPORT_FAILED'], `${JSON.stringify({ name, id, ours, theirs, workspace })}\n`)
        }
        if ('stopped' in theirs) counts['stopped']!++
        else if ('refused' in theirs) counts[theirs.refused.includes('for a flow') ? 'flowRefused' : 'refused']!++
        else {
          if (source !== undefined && theirs.answer.text === source.text && 'unchanged' in counts) counts['unchanged']!++
          const [model, layout] = theirs.answer.text.split(/^package DiagramLayouts/m) as [string, string?]
          if (layout !== undefined) counts['layouts']!++
          for (const [part, said] of PARTS) if (said.test(model)) counts[part]!++
        }
      }
    } finally {
      core.sessions.free(handle)
    }
  }

  expectAlike(what: string, floors: Record<string, number>): void {
    if (process.env['EXPORT_COUNTS']) appendFileSync(process.env['EXPORT_COUNTS'], `${what} ${JSON.stringify(this.counts)}\n`)
    expect(this.failed.slice(0, 3), `${this.failed.length} differ`).toEqual([])
    for (const [each, floor] of Object.entries(floors)) expect(this.counts[each], each).toBeGreaterThanOrEqual(floor)
    expect(Object.keys(floors).sort()).toEqual(Object.keys(this.counts).sort())
    expect(core.sessions.kept()).toBe(0)
  }
}

it('writes a view as the SysML v2 text the web writes, to the letter', () => {
  const compared = new Compared()
  for (const { name, ws, own } of workspaces()) {
    const random = drawnFor(`sysml ${name}`)
    let base = ws
    if (own ? random() < 0.7 : random() < 0.8) base = ofNoText(base, random)
    if (random() < 0.8) base = changed(base, random, one(random, [0.05, 0.2, 0.6]))
    compared.add(name, base)
  }
  compared.expectAlike('sysml', FLOORS)
}, 600_000)

it('writes a view read from SysML v2 text into that text, changed only where the diagram is, as the web does', () => {
  const compared = new Compared()
  compared.counts['unchanged'] = 0
  for (const { name, ws } of workspaces()) {
    if (ws.sysmlSources === undefined) continue
    const random = drawnFor(`edited ${name}`)
    for (const share of [0, 0.05, 0.15, 0.4]) compared.add(`${share} ${name}`, share === 0 ? ws : editedInApp(ws, random, share))
  }
  compared.expectAlike('edited', EDITED_FLOORS)
}, 600_000)
