// A view written as SysML v2 text (J142; #105, #119): `export_diagram` as `sysml` (src/sysml_text/writing)
// against the web's `sysmlFormat.serialize(sysmlDiagramOfView(…))`, to the letter: the texts the model's own
// tests read, imported and then drawn as models of the app's own, and the corpus's workspaces, with names,
// data, lines, nesting and views changed by seed from each one's own text. `EXPORT_COUNTS=<file>` writes what
// was compared, from which the floors are set.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, ROOT_VIEW_ID, SYSML_CONNECTION_METACLASSES, SYSML_METACLASSES, emptyWorkspace, flowSequence, sysmlDiagramOfView, sysmlElementHas, sysmlFormat, tidySysmlConnection, tidySysmlElement, tidySysmlView, viewTitle } from '@drillgram/model'
import type { Connection, ModelObject, SysmlConnection, SysmlElement, SysmlView, View, ViewNotation, Workspace } from '@drillgram/model'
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
function elementOf(random: Random): SysmlElement {
  const some = (of: () => object, share = 0.3) => (random() < share ? of() : {})
  const row = () => ({ name: one(random, NAMES), ...some(() => ({ shortName: one(random, ['s1', 'S 2']) })), ...some(() => ({ type: one(random, PATHS) }), 0.6), ...some(() => ({ multiplicity: one(random, ['1', '0..*', 'a b']) })), ...some(() => ({ direction: one(random, ['in', 'out', 'inout']) })), ...some(() => ({ isConjugated: true })) })
  const rows = () => Array.from({ length: 1 + Math.floor(random() * 3) }, row)
  const rule = () => ({ ...some(() => ({ name: one(random, NAMES) }), 0.5), ...some(() => ({ type: one(random, PATHS) })), ...some(() => ({ expression: one(random, ['mass <= 10 [kg]', 'x > 0 and\n    y < 1', 'true']) }), 0.7) })
  const rules = () => Array.from({ length: 1 + Math.floor(random() * 2) }, rule)
  const metaclass = one(random, SYSML_METACLASSES)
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

function lineOf(random: Random): SysmlConnection {
  const metaclass = one(random, SYSML_CONNECTION_METACLASSES)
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

/** What the web answers, or why it refuses, as an agent's `export_diagram` (`agentEditor.ts`). */
function theWebs(ws: Workspace, view: string): { answer: { file_name: string; format: string; text: string } } | { refused: string } {
  if (flowSequence(ws, view)) return { refused: 'SysML v2 is not written for a flow.' }
  try {
    return { answer: { file_name: fileName(viewTitle(ws, view), 'sysml'), format: 'sysml', text: sysmlFormat.serialize(sysmlDiagramOfView(ws, view)) } }
  } catch (error) {
    if (!(error instanceof DiagramFormatError)) throw error
    return { refused: error.message }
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
const FLOORS: Record<string, number> = { compared: 9540, refused: 401, flowRefused: 81, ofItsText: 695, layouts: 9060, packages: 859, definitions: 3470, nested: 3780, quoted: 5380, specialized: 2300, redefined: 1930, dependencies: 1040, connected: 602, flows: 948, bindings: 380, successions: 1060, transitions: 383, states: 409, requirements: 1830, objectives: 872, allocated: 740, views: 2670, exposed: 1690, messages: 202, docs: 2510 }

it('writes a view as the SysML v2 text the web writes, to the letter', () => {
  const counts: Record<string, number> = { compared: 0, refused: 0, flowRefused: 0, ofItsText: 0, layouts: 0, ...Object.fromEntries(PARTS.map(([part]) => [part, 0])) }
  const failed: string[] = []
  for (const { name, ws, own } of workspaces()) {
    const random = drawnFor(`sysml ${name}`)
    let base = ws
    if (own ? random() < 0.7 : random() < 0.8) base = ofNoText(base, random)
    if (random() < 0.8) base = changed(base, random, one(random, [0.05, 0.2, 0.6]))
    const handle = core.sessions.open({ base })
    if (typeof handle !== 'number') {
      counts['unopened'] = (counts['unopened'] ?? 0) + 1
      continue
    }
    try {
      for (const { id: asked } of [base.views.find((v) => v.id === ROOT_VIEW_ID)!, ...fewOf(base.views.filter((v) => v.id !== ROOT_VIEW_ID), 2, (view) => view.id)]) {
        core.sessions.set(handle, { view: asked })
        const { workspace, view: id } = core.sessions.shown(handle)
        if (workspace.sysmlSources?.some((source) => source.view === id)) {
          counts['ofItsText']!++
          continue
        }
        const theirs = theWebs(workspace, id)
        const ours = core.sessions.tool(handle, 'export_diagram', { format: 'sysml' }, { at: '2026-12-29T10:00:00.000Z' })
        if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
          failed.push(`${name.slice(0, 200)}, view ${id}: ${firstDifference(ours, theirs) ?? 'the order of keys'}`)
          if (process.env['EXPORT_FAILED']) appendFileSync(process.env['EXPORT_FAILED'], `${JSON.stringify({ name, id, ours, theirs })}\n`)
        }
        counts['compared']!++
        if ('refused' in theirs) counts[theirs.refused.includes('for a flow') ? 'flowRefused' : 'refused']!++
        else {
          const [model, layout] = theirs.answer.text.split(/^package DiagramLayouts/m) as [string, string?]
          if (layout !== undefined) counts['layouts']!++
          for (const [part, said] of PARTS) if (said.test(model)) counts[part]!++
        }
      }
    } finally {
      core.sessions.free(handle)
    }
  }
  if (process.env['EXPORT_COUNTS']) appendFileSync(process.env['EXPORT_COUNTS'], `sysml ${JSON.stringify(counts)}\n`)
  expect(failed.slice(0, 3), `${failed.length} differ`).toEqual([])
  for (const [each, floor] of Object.entries(FLOORS)) expect(counts[each], each).toBeGreaterThanOrEqual(floor)
  expect(Object.keys(FLOORS).sort()).toEqual(Object.keys(counts).sort())
  expect(core.sessions.kept()).toBe(0)
}, 600_000)
