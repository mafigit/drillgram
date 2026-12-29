// A view as XMI of the core's `export_diagram` (J102, J108; #105, #119; src/export/xmi), against the web's
// (`textOf`, packages/model diagram/xmi.ts) to the letter, with where the view draws its boxes and lines, as the
// web's editor gives it (`drawnViewOf`). On the corpus's workspaces with UML of every kind by seed (exportWorlds.ts)
// and more of what XMI alone writes: ports on parts, constraints of every clause, profiles whose stereotypes are
// applied, features typed by boxes, gates and times; and on the diagrams the model's tests of XMI write and read,
// imported. `EXPORT_COUNTS=<file>` writes what was compared, `EXPORT_FAILED=<file>` each text that differs.
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { DiagramFormatError, PSEUDOSTATE_KINDS, ROOT_VIEW_ID, VIEW_NOTATIONS, applyEvent, diagramOfView, emptyWorkspace, flowSequence, viewTitle } from '@drillgram/model'
import type { Connection, Diagram, Interaction, InteractionFragment, ModelObject, Point, UmlConnection, UmlElement, UmlMetaclass, View, ViewNotation, Workspace } from '@drillgram/model'
import { readXmiDiagram } from '@drillgram/model/xmi-read'
import { beforeAll, expect, it } from 'vitest'
import { fileName } from '../../../../apps/web/src/export/fileName'
import { textOf } from '../../../../apps/web/src/export/text'
import { linesOfView } from '../../../../apps/web/src/scene/lines'
import { hiddenOf } from '../../../../apps/web/src/scene/reader'
import { drawnViewOf } from '../../../../apps/web/src/scene/scene'
import * as DIAGRAMS from '../../../model/src/uml/testing/xmiDiagrams'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { drawnFor, fewOf } from './byName'
import type { Random } from './byName'
import { clientCounting, coreMeasured, referenceInput, referenceMeasure } from './coreMeasure'
import type { CoreMeasured, RouteGiven } from './coreMeasure'
import { DAY, MANY, drawn, fitting, one, someOf, tagged, told, workspaces } from './exportWorlds'
import { recordedXmi } from './xmiTexts'

let core: Core
let measured: CoreMeasured

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

const NAMES = ['Order', 'Customer', 'Order', 'Shop', 'Größe & <Maß>', 'a "quoted" {name}', '日本 🚲', 'IOrders', 'Integer', 'xml doc', '1st', 'bell\u0007 tab\t']
const TYPES = ['Order', 'Customer', 'Integer', 'String', 'Money', 'Money', 'IOrders', 'List<Order>', 'Real']
const SPECIFICATIONS = [
  'inv: self.total > 0',
  'inv positive: total >= 0\ninv: self.open -- a note: inv x: 1\n  or true',
  "context Order inv named: self.name <> 'inv: it''s' and true",
  'context Order::place(items : Integer) : Integer\npre enough: items > 0\npost: result = items@pre',
  'context Customer::run() body: 1 body _\'a b\': 2',
  'pre: true',
  'context Order::total : Integer derive: 1 + 1',
  'context c : Shop::Customer inv: c.age /* inv: no */ > 3',
  'def: twice(x : Integer) : Integer = x * 2 def total : Integer = 3 init: 4',
  'package Shop context Order inv: true endpackage',
  'self.total',
  'inv "broken',
  'context :: inv: true',
  "inv: self.name = 'open",
  'context Order::place post after: true /* never closed',
]
const VERTICES: UmlMetaclass[] = ['State', 'State', 'State', 'Pseudostate', 'Pseudostate', 'FinalState']
const STRUCTURE: UmlMetaclass[] = ['Component', 'Class', 'Property', 'Property', 'Node', 'Interface']
const CLASSES: UmlMetaclass[] = ['Class', 'Interface', 'Enumeration', 'DataType', 'InstanceSpecification', 'Stereotype', 'Artifact', 'Package']
/** What a view is of: its boxes, the lines between two of them, and what the box may be that it is inside. */
const KINDS: Record<string, { boxes: UmlMetaclass[]; lines?: [UmlMetaclass, UmlConnection['metaclass'], UmlMetaclass][]; scopes: UmlMetaclass[] }> = {
  structure: { boxes: STRUCTURE, scopes: ['Component', 'Class', 'Property'] },
  classes: { boxes: CLASSES, lines: [['Class', 'Realization', 'Interface'], ['Package', 'PackageImport', 'Package'], ['Class', 'Generalization', 'Class']], scopes: ['Package', 'Class'] },
  objects: { boxes: ['InstanceSpecification', 'InstanceSpecification', 'Class'], lines: [['InstanceSpecification', 'Link', 'InstanceSpecification']], scopes: ['Package'] },
  states: { boxes: VERTICES, scopes: ['State', 'State', 'Class'] },
  cases: { boxes: ['UseCase', 'UseCase', 'Actor'], lines: [['UseCase', 'Extend', 'UseCase'], ['UseCase', 'Include', 'UseCase'], ['Actor', 'Association', 'UseCase']], scopes: ['Class', 'Component'] },
  deployed: { boxes: ['Node', 'ExecutionEnvironment', 'Artifact', 'Component'], lines: [['Artifact', 'Deployment', 'Node'], ['Artifact', 'Manifestation', 'Component'], ['Node', 'CommunicationPath', 'ExecutionEnvironment']], scopes: ['Node', 'ExecutionEnvironment', 'Artifact'] },
  activity: { boxes: ['Action', 'Action', 'DecisionNode', 'ForkNode', 'ObjectNode'], lines: [['Action', 'ControlFlow', 'Action'], ['Action', 'ControlFlow', 'DecisionNode'], ['Action', 'ObjectFlow', 'ObjectNode']], scopes: ['Class', 'Action'] },
  profile: { boxes: CLASSES, scopes: ['Profile', 'Package'] },
}
const METACLASSES = ['Class', 'Element', 'Classifier', 'Package', ' Component ', 'NamedElement', 'Gadget', 'State']

/** A view of its own that is given more, inside a box of a kind that owns what is on it. */
const INSIDE = 'xmiView'

/** A view given more of what XMI writes: boxes with ports, features typed by each other, rules, a profile and its use. */
function modelled(ws: Workspace, random: Random): Workspace {
  const views = ws.views.filter((view) => !view.flow)
  if (views.length === 0) return ws
  if (random() < 0.5 && !ws.views.some((view) => view.id === INSIDE)) {
    ws = { ...ws, model: { ...ws.model, objects: [...ws.model.objects, { id: 'xmiScope', kind: 'box', name: one(random, NAMES) }] }, views: [...ws.views, { id: INSIDE, scope: 'xmiScope', positions: {}, connections: [] }] }
  }
  const view = ws.views.find((each) => each.id === INSIDE) ?? one(random, views)
  const some = <T>(of: T, share = 0.5): Partial<T> => (random() < share ? of : {})
  const objects: ModelObject[] = []
  const connections: Connection[] = []
  const attached: Record<string, string> = { ...view.attached }
  const positions: Record<string, Point> = { ...view.positions }
  const add = (id: string, uml: UmlElement | undefined, more: Partial<ModelObject> = {}, on?: string): string => {
    objects.push({ id, kind: 'box', name: one(random, NAMES), ...(view.scope !== undefined && random() < 0.8 && { parent: view.scope }), ...(uml && { uml }), ...more })
    positions[id] = { x: Math.floor(random() * 1800) - 300.5, y: Math.floor(random() * 1200) - 200 }
    if (on !== undefined) attached[id] = on
    return id
  }
  const join = (from: string, to: string, uml?: UmlConnection, more: Partial<Connection> = {}) => {
    connections.push({ id: `xmi${connections.length + 1}`, from, to, ...some({ label: one(random, ['pays', 'holds', 'a "label"']) }), ...(uml && { uml }), ...more })
  }
  const features = (): Partial<UmlElement> => ({
    ...some({ attributes: [{ name: 'total', type: one(random, TYPES), multiplicity: one(random, MANY) }, { name: one(random, ['age', 'open']), ...some({ type: one(random, TYPES) }), ...some({ defaultValue: '0 < 1' }), ...some({ multiplicity: one(random, ['0..*', 'many', '1..1', '[ 2..5 ]']) }) }] }),
    ...some({ operations: [{ name: 'run' }, { name: 'place', parameters: [{ name: 'items', type: one(random, TYPES), ...some({ defaultValue: '1' }) }], ...some({ returnType: one(random, TYPES) }) }] }),
  })
  const kind = one(random, Object.keys(KINDS))
  const { boxes: from, lines: pairs, scopes } = KINDS[kind]!
  const boxes = Array.from({ length: 3 + Math.floor(random() * 7) }, (_, at) => {
    const metaclass = one(random, from)
    const uml: UmlElement = {
      metaclass,
      ...some({ visibility: 'package' as const }, 0.2),
      ...some({ stereotypes: someOf(random, ['Entity', 'Root 1', 'free one', 'Entity']) }, 0.4),
      ...(['Class', 'Interface', 'DataType', 'Component', 'Node', 'Stereotype'].includes(metaclass) && features()),
      ...(['Class', 'State', 'Package'].includes(metaclass) && some({ isAbstract: true as const }, 0.2)),
      ...(metaclass === 'Enumeration' && { literals: ['OPEN', 'PAID'] }),
      ...(metaclass === 'Class' && some({ literals: ['OPEN'], provided: ['IOrders'] }, 0.1)),
      ...(metaclass === 'Property' && { ...some({ type: one(random, TYPES) }), ...some({ multiplicity: one(random, MANY) }) }),
      ...(metaclass === 'Pseudostate' && { kind: one(random, PSEUDOSTATE_KINDS) }),
      ...(metaclass === 'InstanceSpecification' && { ...some({ classifier: one(random, TYPES) }, 0.8), ...some({ slots: [{ feature: 'total', value: '3' }, { feature: one(random, ['age', 'open']) }] }) }),
    }
    if (uml.stereotypes !== undefined && random() < 0.7) uml.taggedValues = Object.fromEntries(['Entity', 'Root 1', 'free one'].map((name) => [name, { table: 'orders', cached: one(random, ['true', 'yes']), size: one(random, ['12', '-3', '1.5']), 'no name': 'x', 7: 'seven' }]))
    if (uml.stereotypes?.length === 0) delete uml.stereotypes
    return add(`xmiBox${at}`, random() < 0.1 ? undefined : uml, { ...some({ description: 'Two\nlines & \u0001 more' }, 0.2), ...(kind === 'states' && some({ region: one(random, ['left', 'right']) }, 0.3)) })
  })
  const metaclassOf = new Map(objects.map((o) => [o.id, o.uml?.metaclass]))
  if (kind === 'structure') {
    const ports = boxes.flatMap((on) => Array.from({ length: Math.floor(random() * 3) }, (_, at) => add(`${on}Port${at}`, { metaclass: 'Port', ...some({ type: one(random, TYPES) }), ...some({ provided: ['IOrders'] }), ...some({ required: ['IOrders', 'IStock'] }, 0.3) }, { parent: on }, on)))
    const ends = [...ports, ...ports, ...boxes]
    for (let left = Math.floor(random() * 8); left > 0; left--) join(one(random, ends), one(random, ends), { metaclass: 'Connector', ...some({ kind: one(random, ['assembly', 'delegation'] as const) }), ...some({ source: { multiplicity: '1' }, target: { role: 'to', navigable: false } }, 0.3) })
  }
  if (kind === 'states') {
    for (let left = Math.floor(random() * 8); left > 0; left--) join(one(random, boxes), one(random, boxes), { metaclass: 'Transition', ...some({ trigger: 'paid' }), ...some({ guard: 'x > 1' }), ...some({ effect: 'ship()' }) })
  }
  if (kind === 'classes' || kind === 'profile') {
    for (let left = Math.floor(random() * 8); left > 0; left--) {
      const [a, b] = [one(random, boxes), one(random, boxes)]
      const objectsBoth = [a, b].every((id) => metaclassOf.get(id) === 'InstanceSpecification')
      if (objectsBoth) join(a, b, { metaclass: 'Link', ...some({ association: 'holds' }, 0.8), ...some({ source: { role: 'buyer' } }) })
      else join(a, b, { metaclass: one(random, ['Association', 'Association', 'Generalization', 'Realization', 'Dependency', 'PackageImport', 'Manifestation'] as const), ...some({ target: { multiplicity: '1..*', navigable: true, aggregation: 'composite' } }, 0) }, { ...some({ label: 'holds' }) })
      const last = connections.at(-1)!
      if (last.uml?.metaclass === 'Association') last.uml = { ...last.uml, ...some({ source: { navigable: random() < 0.5, ...some({ aggregation: 'shared' as const }) } }), ...some({ target: { multiplicity: one(random, MANY), role: 'the "other"', navigable: random() < 0.5 } }) }
    }
  }
  if (kind === 'profile') {
    const profile = add('xmiProfile', { metaclass: 'Profile', ...some({ applied: true as const }) }, { name: one(random, ['Shop', 'xmi', 'XML things', 'Größe']) })
    const metaclasses = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, at) => add(`xmiMeta${at}`, { metaclass: 'Metaclass' }, { name: one(random, METACLASSES), ...(random() < 0.8 ? { parent: profile } : {}) }))
    for (const [at, name] of ['Entity', 'Root 1'].entries()) {
      const stereotype = add(`xmiStereotype${at}`, { metaclass: 'Stereotype', ...some({ attributes: [{ name: 'table', type: 'String' }, { name: 'cached', type: 'Boolean' }, { name: 'size', type: 'Integer', defaultValue: '1' }] }, 0.8) }, { name, ...(random() < 0.8 ? { parent: profile } : {}) })
      for (const to of someOf(random, [...metaclasses, ...metaclasses])) join(stereotype, to, { metaclass: 'Extension' })
    }
    for (const from of boxes.filter((id) => metaclassOf.get(id) === 'Package')) join(from, profile, { metaclass: 'ProfileApplication' })
    if (random() < 0.2) join(one(random, boxes), one(random, metaclasses))
  }
  for (const [client, metaclass, supplier] of pairs ?? []) {
    const [clients, suppliers] = [client, supplier].map((of) => boxes.filter((id) => metaclassOf.get(id) === of))
    for (const id of clients!) {
      if (suppliers!.length === 0 || random() < 0.4) continue
      join(id, one(random, suppliers!), { metaclass, ...(metaclass === 'Extend' && some({ extensionPoint: one(random, ['Discount', 'a "point"']) })), ...(metaclass.endsWith('Flow') && { ...some({ guard: 'x > 1' }), ...some({ interrupting: true as const }) }), ...(metaclass === 'Link' && some({ association: 'holds' })) })
    }
  }
  const groups = kind === 'activity' && !view.groups ? { groups: [{ id: 'xmiRegion', name: 'Paying & more', style: 'umlInterruptibleRegion' as const, members: boxes.slice(0, 3) }] } : {}
  for (let at = 0; at < 3; at++) {
    if (random() < 0.5) continue
    const on = random() < 0.7 ? one(random, boxes) : undefined
    const about = random() < 0.3 && connections.length > 0 ? one(random, connections).id : undefined
    add(`xmiRule${at}`, { metaclass: 'Constraint', specification: one(random, SPECIFICATIONS), ...(about !== undefined && { connection: about }) }, { shape: 'stickyNote', ...(on !== undefined && { parent: on }) }, on)
  }
  const scoped = view.scope !== undefined && random() < 0.8 ? one(random, scopes) : undefined
  const theirs = scoped === undefined ? ws.model.objects : ws.model.objects.map((o): ModelObject => (o.id === view.scope && !o.sysml && o.shape !== 'stickyNote' && o.uml?.metaclass !== 'Port' ? { ...o, uml: { metaclass: scoped } } : o))
  const shown: View = { ...view, ...groups, positions, ...(Object.keys(attached).length > 0 && { attached }), connections: [...view.connections, ...connections.map((c) => c.id)] }
  return { ...ws, model: { ...ws.model, objects: [...theirs, ...objects], connections: [...ws.model.connections, ...connections] }, views: ws.views.map((each) => (each === view ? shown : each)) }
}

/** The interactions with gates, times, states and constraints of time, ids no XML has a place for, refs and operands. */
function happening(ws: Workspace, random: Random): Workspace {
  if (!ws.interactions) return ws
  const all = Object.keys(ws.interactions)
  const changed = (interaction: Interaction): Interaction => {
    const lifelines = interaction.lifelines.map((lifeline) => ({ ...lifeline, ...(random() < 0.3 && { timeline: 'value' as const }) }))
    const objects = lifelines.map((lifeline) => lifeline.object)
    if (objects.length === 0) return interaction
    const items = (fragments: readonly InteractionFragment[]): InteractionFragment[] =>
      fragments.map((fragment) =>
        'kind' in fragment
          ? { ...fragment, ...(random() < 0.3 && { at: one(random, [0, 1, 2.5, 7, 0.1]) }), ...(random() < 0.3 && { operation: one(random, ['place', 'run', 'none']) }), ...(random() < 0.15 && { gate: { end: one(random, ['from', 'to'] as const), name: 'g "1"' } }) }
          : { ...fragment, operands: fragment.operands.map((operand) => ({ ...operand, fragments: items(operand.fragments) })) },
      )
    const fragments = items(interaction.fragments)
    const message = (id: string, more: object = {}): InteractionFragment => ({ id, kind: one(random, ['sync', 'async', 'reply', 'destroy', 'create'] as const), from: one(random, objects), to: one(random, objects), text: 'x < "y"', ...more })
    if (random() < 0.5) {
      const ref = `ref ${one(random, ['ü', '🚲', '1'])}`
      if (random() < 0.5) fragments.push(message('early 1', { gate: { end: 'to', name: 'in', ref } }))
      fragments.push({ id: ref, operator: 'ref', operands: [], text: 'Pay & go', ...(random() < 0.7 && { interaction: one(random, [...all, 'gone']) }), ...(random() < 0.5 && { covers: [one(random, objects)] }) })
      fragments.push(message('late.1', { gate: { end: 'from', name: 'out', ref } }), message('late_1'), message('late 1'))
    }
    if (random() < 0.4) fragments.push({ id: 'alt+1', operator: 'alt', operands: [{ guard: 'a & b', fragments: [message('in+1', { at: 4 })] }, { fragments: [] }] })
    return {
      lifelines,
      fragments,
      ...(random() < 0.4 && { stateChanges: [0, 1, 1, 4.5].map((at, i) => ({ id: `s${i}`, lifeline: objects[i % objects.length]!, at, state: one(random, ['Idle', 'On > off']) })) }),
      ...(random() < 0.4 && { timeConstraints: [{ id: 'c1', lifeline: one(random, objects), from: 1, to: 3, text: one(random, ['{t..t+3}', '{ odd }', '{a..}']) }, { id: 'c 2', lifeline: one(random, objects), from: 2, text: one(random, ['{t = 4}', '{}', '{0..1..2}']) }] }),
    }
  }
  return { ...ws, interactions: Object.fromEntries(Object.entries(ws.interactions).map(([id, interaction]) => [id, changed(interaction)])) }
}

/** The engine's routes of some lines, each with a place for its label, or none. */
const routesOf = (random: Random, ws: Workspace, view: string): Record<string, RouteGiven> =>
  Object.fromEntries(
    linesOfView(ws, view, new Set()).flatMap((line): [string, RouteGiven][] => {
      if (random() < 0.4) return []
      const at = { x: random() * 1200 - 200, y: random() * 900 - 100 }
      return [[line.id, { route: [at, { x: at.x + 90, y: at.y }], ...(random() < 0.8 && { labelAt: at }) }]]
    }),
  )

/** What a file has, by what says so. */
const PARTS: [string, RegExp][] = [
  ['classes', /"uml:Class"/],
  ['associations', /"uml:Association"/],
  ['generalizations', /<generalization /],
  ['realizations', /<interfaceRealization /],
  ['primitives', /"uml:PrimitiveType"/],
  ['hrefs', /PrimitiveTypes\.xmi#/],
  ['kept', /<drillgram [^>]*multiplicity=/],
  ['usages', /"uml:Usage"/],
  ['packages', /"uml:Package" xmi:id="(?!drillgram-types)/],
  ['imports', /<packageImport /],
  ['applied', /<profileApplication xmi:type="uml:ProfileApplication" xmi:id="(?!drillgram-)/],
  ['rules', /<ownedRule xmi:type="uml:Constraint"/],
  ['free rules', /<packagedElement xmi:type="uml:Constraint"/],
  ['clauses', /clauseOf=/],
  ['conditions', / (pre|post|body)[cC]ondition="/],
  ['useCases', /"uml:UseCase"/],
  ['extensionPoints', /<extensionPoint /],
  ['states', /"uml:StateMachine"/],
  ['regions', /<region [^>]*\.region\./],
  ['points', /<connectionPoint /],
  ['transitions', /<transition /],
  ['activities', /"uml:Activity" xmi:id="drillgram-activity"/],
  ['groups', /<group /],
  ['interrupting', / interruptingEdge=/],
  ['ports', /"uml:Port"/],
  ['partTypes', /role="partType"/],
  ['connectors', /<ownedConnector /],
  ['contexts', /role="context"/],
  ['nodes', /<nestedNode /],
  ['manifestations', /<manifestation /],
  ['deployments', /<deployment /],
  ['objects', /"uml:InstanceSpecification"/],
  ['slots', /<slot xmi:type/],
  ['links', /"uml:InstanceValue"/],
  ['interactions', /"uml:Interaction" xmi:id="drillgram-interaction"/],
  ['referred', /"uml:Interaction" xmi:id="drillgram-referred-/],
  ['fragments', /"uml:CombinedFragment"/],
  ['gates', /<formalGate /],
  ['actualGates', /<actualGate /],
  ['times', /"uml:TimeConstraint"/],
  ['durations', /"uml:DurationConstraint"/],
  ['invariants', /"uml:StateInvariant"/],
  ['unmapped', /<drillgram [^>]*metaclass=/],
  ['stereotypes', /"uml:Stereotype" xmi:id="(?!drillgram-)/],
  ['free', /"uml:Stereotype" xmi:id="drillgram-stereotype-/],
  ['tagged', /<tag name=/],
  ['aliases', / alias="/],
  ['c4', /<uml:Profile xmi:id="drillgram-C4"/],
  ['comments', /<ownedComment /],
  ['columns', /<column /],
  ['frames', /<frame /],
  ['enclosing', /role="enclosing"/],
  ['shapes', /"umldi:UMLShape"/],
  ['nested', /^ {8}<ownedElement xmi:type="umldi:UMLShape"/m],
  ['edges', /"umldi:UMLEdge"/],
  ['lifelineShapes', /drillgram-shape-drillgram-interaction-lifeline/],
  ['messageEdges', /drillgram-edge-drillgram-interaction-/],
]

/** Half of what ran on 2026-12-29. */
const FLOORS: Record<string, number> = { views: 4365, refused: 576, flows: 176, hidden: 125, classes: 3498, associations: 396, generalizations: 415, realizations: 42, primitives: 1268, hrefs: 2878, kept: 682, usages: 747, packages: 394, imports: 46, applied: 41, rules: 603, 'free rules': 838, clauses: 324, conditions: 34, useCases: 338, extensionPoints: 134, states: 218, regions: 13, points: 18, transitions: 43, activities: 492, groups: 190, interrupting: 57, ports: 235, partTypes: 27, connectors: 108, contexts: 73, nodes: 51, manifestations: 99, deployments: 78, objects: 490, slots: 20, links: 10, interactions: 473, referred: 116, fragments: 338, gates: 174, actualGates: 195, times: 390, durations: 206, invariants: 242, unmapped: 1115, stereotypes: 341, free: 1601, tagged: 1178, aliases: 72, c4: 2723, comments: 1535, columns: 39, frames: 420, enclosing: 58, shapes: 3438, nested: 133, edges: 2420, lifelineShapes: 428, messageEdges: 350 }

const counts: Record<string, number> = { views: 0, refused: 0, flows: 0, hidden: 0, ...Object.fromEntries(PARTS.map(([part]) => [part, 0])) }
const failed: string[] = []

/** What the web answers, or why it refuses. */
function theWebs(ws: Workspace, view: string, layout: ReturnType<typeof drawnViewOf>): { answer: { text: string } } | { refused: string } {
  try {
    const text = textOf(diagramOfView(ws, view, layout), 'xmi', flowSequence(ws, view))
    return { answer: { file_name: fileName(viewTitle(ws, view), 'xmi'), format: 'xmi', text } as { text: string } }
  } catch (error) {
    if (!(error instanceof DiagramFormatError)) throw error
    return { refused: error.message }
  }
}

function compare(name: string, base: Workspace, random: Random, most: number): void {
  const handle = core.sessions.open({ base })
  if (typeof handle !== 'number') return
  const client = clientCounting(measured)
  const measure = referenceMeasure(core, measured, client.measure)
  const few = new Set(fewOf(base.views, most, (view) => view.id))
  try {
    for (const { id: asked } of base.views.filter((view) => view.id === INSIDE || few.has(view))) {
      const tags = (base.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
      const lens = { focus: [], hidden: random() < 0.2 ? someOf(random, tags) : [] }
      const [notesHidden, locked] = [random() < 0.1, random() < 0.1]
      core.sessions.set(handle, { view: asked, lens, notesHidden, locked, platform: { routes: {} } })
      const { workspace, view } = core.sessions.shown(handle)
      const routes = random() < 0.6 ? routesOf(random, workspace, view) : {}
      core.sessions.set(handle, { platform: { routes } })
      const hidden = hiddenOf(workspace, lens)
      const theirs = theWebs(workspace, view, drawnViewOf(workspace, view, referenceInput(workspace, measure, { reader: { hidden, notesHidden }, locked }, routes)))
      const ours = core.sessions.tool(handle, 'export_diagram', { format: 'xmi' }, { at: `${DAY}T10:00:00.000Z` }, client.measure)
      counts['views']!++
      if (JSON.stringify(ours) !== JSON.stringify(theirs)) {
        failed.push(`${name.slice(0, 200)}, view ${view}: ${firstDifference(ours, theirs) ?? 'the order of keys'}`)
        if (process.env['EXPORT_FAILED']) appendFileSync(process.env['EXPORT_FAILED'], `${JSON.stringify({ name, id: view, ours, theirs, workspace })}\n`)
      }
      if (hidden.size > 0) counts['hidden']!++
      if ('refused' in theirs) counts[theirs.refused.includes('for a flow') ? 'flows' : 'refused']!++
      else for (const [part, said] of PARTS) if (said.test(theirs.answer.text)) counts[part]!++
    }
  } finally {
    core.sessions.free(handle)
  }
}

/** The diagrams the model's tests of XMI write, and the files it reads, each brought onto an empty Overview. */
function* imported(): Generator<{ name: string; ws: Workspace }> {
  const onto = (name: string, diagram: Diagram) => ({ name, ws: applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram }) })
  for (const [name, diagram] of Object.entries(DIAGRAMS as Record<string, Diagram>)) yield onto(name, structuredClone(diagram))
  for (const text of recordedXmi()) {
    let read
    try {
      read = readXmiDiagram(text)
    } catch {
      continue // Refused in words: no diagram.
    }
    const brought = onto(text, read.diagram)
    // The model leaves a deployment's boundary out and its lines without an end (`importDeployment`): the core opens none such.
    if (brought.ws.model.connections.every((c) => c.from !== undefined && c.to !== undefined)) yield brought
  }
}

it('writes a view as the XMI the web writes, to the letter, with where it draws its boxes and lines', () => {
  const noted = (ws: Workspace, random: Random, notations: readonly ViewNotation[] = VIEW_NOTATIONS) =>
    ws.views.reduce((now, view) => (view.notation === undefined && random() < 0.7 ? applyEvent(now, { type: 'viewNotationSet', view: view.id, notation: one(random, notations) }) : now), ws)
  for (const { name, ws } of workspaces(0.25)) {
    const random = drawnFor(`xmi ${name}`)
    let base = random() < 0.3 ? told(ws, random) : random() < 0.5 ? tagged(ws, random) : ws
    if (random() < 0.6) base = drawn(base, random)
    if (random() < 0.7) base = modelled(base, random)
    if (random() < 0.7) base = happening(base, random)
    if (random() < 0.95) base = fitting(base)
    compare(name, noted(base, random), random, 3)
  }
  for (const { name, ws } of imported()) {
    for (const share of [0, 1]) {
      const random = drawnFor(`xmi imported ${share} ${name}`)
      compare(name, share === 0 ? ws : noted(happening(modelled(ws, random), random), random), random, 3)
    }
  }
  if (process.env['EXPORT_COUNTS']) appendFileSync(process.env['EXPORT_COUNTS'], `xmi ${JSON.stringify(counts)}\n`)
  expect(failed.slice(0, 3), `${failed.length} differ`).toEqual([])
  for (const [each, floor] of Object.entries(FLOORS)) expect(counts[each], each).toBeGreaterThanOrEqual(floor)
  expect(Object.keys(FLOORS).sort()).toEqual(Object.keys(counts).sort())
  expect(core.sessions.kept()).toBe(0)
}, 600_000)
