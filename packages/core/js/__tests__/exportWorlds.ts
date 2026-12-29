// The workspaces the exports are compared on (exports.spec.ts, exportXmi.spec.ts): the corpus's, with more said of
// their boxes, UML of every kind, shapes, frames and lines that run back, by seed.
import { BOX_SHAPES, CONNECTION_PARTS, PSEUDOSTATE_KINDS, UML_CONNECTION_METACLASSES, UML_METACLASSES, applyEvent, elementHas } from '@drillgram/model'
import type { Connection, ModelObject, UmlConnection, UmlConnectionMetaclass, UmlConnectionPart, UmlElement, UmlEnd, UmlMetaclass, View, ViewGroup, ViewNotation, Workspace } from '@drillgram/model'
import { among } from './byName'
import type { Random } from './byName'
import { corpusCases, namesAlone } from './corpus'

/** The workspaces of the corpus, each once, this share of them, picked by its own text. */
export function* workspaces(share: number): Generator<{ file: string; name: string; ws: Workspace }> {
  const seen = new Set<string>()
  for (const { file, line } of corpusCases()) {
    if (namesAlone(file)) continue
    const name = line.slice(0, line.lastIndexOf(',"event":'))
    if (seen.has(name)) continue
    seen.add(name)
    if (among(name, share)) yield { file, name, ws: (JSON.parse(line) as { workspace: Workspace }).workspace }
  }
}

export const one = <T>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!
export const someOf = <T>(random: Random, all: readonly T[]) => all.filter(() => random() < 0.3)
export const NAMES = ['Online Shop', 'Büro & Co.', '???', '', '  ', '日本 🚲', 'ﬁne ½ Å', 'İstanbul', '-a--b-', 'a\nb'] as const

/** Some of the boxes with tags of two groups: few workspaces of the corpus have any. */
export function tagged(ws: Workspace, random: Random): Workspace {
  const some = someOf(random, ws.model.objects).slice(0, 8)
  return some.reduce((now, { id }) => applyEvent(now, { type: 'objectTagged', object: id, group: one(random, ['Team', 'State']), tag: one(random, ['Red', 'Blue', 'Old  one']) }), ws)
}

const SAID = ['', ' ', 'One line.', '  Two\nlines  ', 'A\n\n\tthird\r\nafter a blank', '- a\n- b\n', 'Größe\u00a0über\u2028alles', '日本 🚲']
const TITLES = ['API', 'API', ' API ', 'Web  Shop', 'Web Shop', 'two\nlines', '*starred* `code`', '日本 🚲']
const TECHNOLOGY = ['', ' ', 'Go  1.25', 'HTTPS\nJSON', 'record']
export const DAY = '2026-12-29'

/** More said of the boxes and lines than most of the corpus says, awkward names among it, and decisions about them. */
export function told(ws: Workspace, random: Random): Workspace {
  const now = tagged(ws, random)
  const boxes = now.model.objects.map((o) => o.id)
  const parentOf = new Map(now.model.objects.map((o) => [o.id, o.parent]))
  /** Another box it can be a part of: none that is a part of it. */
  const moved = (id: string) => {
    const into = one(random, boxes)
    for (let at: string | undefined = into; at !== undefined; at = parentOf.get(at)) if (at === id) return {}
    parentOf.set(id, into)
    return { parent: into }
  }
  const object = (o: ModelObject): ModelObject => ({
    ...o,
    ...(random() < 0.2 && { name: one(random, TITLES) }),
    ...(random() < 0.4 && { description: one(random, SAID) }),
    ...(random() < 0.3 && { technology: one(random, TECHNOLOGY) }),
    ...(random() < 0.1 && { external: true as const }),
    ...(random() < 0.1 && { icons: ['postgresql', 'own:queue'].slice(0, Math.floor(random() * 3)) }),
    ...(random() < 0.1 && { instances: one(random, ['', '3', '1..*']) }),
    ...(random() < 0.1 && { columns: [{ name: 'id', type: 'uuid', key: 'primary' as const }, { name: 'a  name' }, { name: ' ', type: 'text' }] }),
    ...(random() < 0.1 && { sources: ['Shop', 'Bank', ' Shop'].map((workspaceName, i) => ({ workspace: `w${i}`, workspaceName, id: 'x' })) }),
    ...(random() < 0.2 && moved(o.id)),
    ...(random() < 0.15 && {
      uml: {
        metaclass: one(random, ['Class', 'Interface', 'Enumeration'] as const),
        ...(random() < 0.5 && { stereotypes: ['entity', 'root'].slice(0, Math.floor(random() * 3)) }),
        attributes: [{ name: 'total', type: 'Money', visibility: 'private' as const, ...(random() < 0.5 && { isStatic: true as const }), ...(random() < 0.5 && { isDerived: true as const }), multiplicity: '0..1', defaultValue: '0', ...(random() < 0.5 && { isReadOnly: true as const }) }, { name: 'bare' }].slice(0, Math.floor(random() * 3)),
        operations: [{ name: 'place', visibility: 'public' as const, ...(random() < 0.5 && { isStatic: true as const }), ...(random() < 0.5 && { isAbstract: true as const }), ...(random() < 0.5 && { isQuery: true as const }), parameters: [{ name: 'items', type: 'Item', multiplicity: '*', direction: 'inout' as const }, { name: 'x' }], returnType: 'Order' }, { name: 'run' }].slice(0, Math.floor(random() * 3)),
        ...(random() < 0.3 && { literals: ['OPEN', 'PAID'] }),
      },
    }),
  })
  const line = (c: Connection): Connection => ({
    ...c,
    ...(random() < 0.3 && { label: one(random, SAID) }),
    ...(random() < 0.3 && { technology: one(random, TECHNOLOGY) }),
    ...(random() < 0.1 && { uml: { metaclass: 'Association' as const } }),
  })
  let next: Workspace = { ...now, model: { ...now.model, objects: now.model.objects.map(object), connections: now.model.connections.map(line) } }
  for (let left = Math.floor(random() * 4); left > 0; left--) {
    next = applyEvent(next, { type: 'decisionAdded', title: one(random, ['Use  PostgreSQL', 'Queue']), date: DAY, context: one(random, SAID), decision: one(random, SAID), consequences: one(random, SAID), boxes: someOf(random, boxes).slice(0, 3), connections: someOf(random, next.model.connections).slice(0, 2).map((c) => c.id) })
  }
  if ((next.decisions?.length ?? 0) > 1 && random() < 0.5) next = applyEvent(next, { type: 'decisionStatusSet', number: 1, status: 'superseded', by: 2 })
  return next
}

export const WORDS = ['IOrders', 'IStock', 'IOrders', 'Größe & Maß', 'a "quoted" {name}', 'two\nlines']
export const MANY = ['1', '0..1', '1..*', '*']
const KINDS = UML_METACLASSES.filter((metaclass) => !['Constraint', 'Port', 'Interaction', 'InteractionUse'].includes(metaclass))

/** What a view in some notations is of, that enough of what each writer writes comes up. */
const THEMES: { notations: ViewNotation[]; boxes: UmlMetaclass[]; lines: UmlConnectionMetaclass[]; hubs?: UmlElement[] }[] = [
  { notations: ['umlClass', 'umlPackage'], boxes: ['Class', 'Interface', 'Enumeration', 'Package'], lines: ['Association', 'Association', 'Generalization', 'Realization', 'PackageImport'] },
  { notations: ['umlObject'], boxes: ['InstanceSpecification', 'InstanceSpecification', 'Class'], lines: ['Link'] },
  { notations: ['umlUseCase'], boxes: ['Actor', 'UseCase', 'UseCase'], lines: ['Include', 'Extend', 'Association'] },
  { notations: ['umlState'], boxes: ['State', 'Pseudostate', 'Pseudostate', 'FinalState'], lines: ['Transition'], hubs: [{ metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Pseudostate', kind: 'choice' }] },
  { notations: ['umlActivity', 'umlInteractionOverview'], boxes: ['Action', 'CallBehaviorAction', 'ObjectNode', 'InitialNode', 'ActivityFinalNode', 'DecisionNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'JoinNode', 'InteractionUse'], lines: ['ControlFlow', 'ControlFlow', 'ObjectFlow'], hubs: [{ metaclass: 'DecisionNode' }, { metaclass: 'ForkNode' }] },
  { notations: ['umlComponent', 'umlCompositeStructure'], boxes: ['Component', 'Component', 'Interface', 'Property'], lines: ['Connector', 'Connector', 'Dependency'] },
  { notations: ['umlDeployment'], boxes: ['Node', 'ExecutionEnvironment', 'Artifact', 'Component'], lines: ['Manifestation', 'Deployment', 'CommunicationPath'] },
]

/** Every kind of UML on its boxes and lines, shapes, colours and frames: more than the corpus draws. */
export function drawn(ws: Workspace, random: Random): Workspace {
  const theme = one(random, THEMES)
  const interactions = Object.keys(ws.interactions ?? {})
  const some = <T>(of: T, share = 0.5): Partial<T> => (random() < share ? of : {})
  const end = (): UmlEnd => ({ ...some({ multiplicity: one(random, MANY) }), ...some({ role: one(random, WORDS) }), ...some({ navigable: random() < 0.5 }), ...some({ aggregation: one(random, ['shared', 'composite'] as const) }, 0.3) })
  const box = (): UmlElement => {
    const metaclass = one(random, random() < 0.7 ? theme.boxes : KINDS)
    const has = (part: 'kind' | 'interaction' | 'type' | 'multiplicity' | 'provided' | 'classifier' | 'slots') => elementHas(metaclass, part)
    return {
      metaclass,
      ...some({ stereotypes: [one(random, WORDS)] }, 0.3),
      ...(has('kind') && { kind: one(random, PSEUDOSTATE_KINDS) }),
      ...(has('interaction') && interactions.length > 0 && { interaction: one(random, interactions) }),
      ...(has('type') && some({ type: one(random, WORDS) })),
      ...(has('multiplicity') && some({ multiplicity: one(random, MANY) })),
      ...(has('provided') && { ...some({ provided: ['IOrders', 'IStock'].slice(0, 1 + Math.floor(random() * 2)) }), ...some({ required: ['IOrders', one(random, WORDS)] }) }),
      ...(has('classifier') && { ...some({ classifier: one(random, WORDS) }), ...some({ slots: [{ feature: 'total', value: one(random, WORDS) }, { feature: 'open' }] }) }),
      ...some({ taggedValues: { Entity: { table: one(random, WORDS) } } }, 0.1),
    }
  }
  const line = (): UmlConnection => {
    const metaclass = one(random, random() < 0.7 ? theme.lines : UML_CONNECTION_METACLASSES)
    const given: Record<UmlConnectionPart, () => object> = {
      source: () => ({ source: end() }),
      target: () => ({ target: end() }),
      trigger: () => ({ trigger: 'paid' }),
      guard: () => ({ guard: one(random, ['ok; now', 'x > (1)', 'two\nlines']) }),
      effect: () => ({ effect: 'ship()' }),
      extensionPoint: () => ({ extensionPoint: 'Discount' }),
      interrupting: () => ({ interrupting: true }),
      visibility: () => ({ visibility: 'private' }),
      association: () => ({ association: one(random, WORDS) }),
      kind: () => ({ kind: one(random, ['assembly', 'assembly', 'delegation']) }),
    }
    return Object.assign({ metaclass }, ...CONNECTION_PARTS[metaclass].map((part) => (random() < 0.5 ? given[part]() : {}))) as UmlConnection
  }
  const isPlain = (o: ModelObject) => o.shape !== 'stickyNote' && !o.sysml && o.uml?.metaclass !== 'Port'
  /** On some views a box that lines run from to three others: a start, a choice, a decision or a fork that branches. */
  const plain = new Set(ws.model.objects.filter(isPlain).map((o) => o.id))
  const hubs = new Map<string, UmlElement>()
  const fans = new Map<string, Connection[]>()
  for (const view of ws.views) {
    const cards = Object.keys(view.positions).filter((id) => plain.has(id) && !view.attached?.[id] && !hubs.has(id))
    if (!theme.hubs || view.flow || view.interaction || cards.length < 4 || random() < 0.5) continue
    const [from] = cards.splice(Math.floor(random() * cards.length), 1) as [string]
    hubs.set(from, one(random, theme.hubs))
    fans.set(view.id, cards.slice(0, 3).map((to, i): Connection => ({ id: `${view.id}Fan${i}`, from, to, uml: { metaclass: theme.lines[0] as 'ControlFlow', ...some({ guard: `way ${i}` }) } })))
  }
  const object = (o: ModelObject): ModelObject => {
    if (!isPlain(o)) return o
    const hub = hubs.get(o.id)
    if (hub) return { ...o, uml: hub }
    const shape = one(random, random() < 0.3 ? (['table'] as const) : BOX_SHAPES.filter((each) => each !== 'stickyNote'))
    return {
      ...o,
      ...some({ uml: box() }, 0.7),
      ...(o.kind === 'box' && some({ shape, ...(shape === 'table' && { columns: [{ name: 'id', type: 'uuid', key: 'primary' as const }, { name: 'shop', key: 'foreign' as const }, { name: 'code', type: 'text', key: 'unique' as const }, { name: 'a  "name"' }] }) }, 0.3)),
    }
  }
  const connection = (c: Connection): Connection => ({
    ...c,
    ...(!c.sysml && some({ uml: line() }, 0.7)),
    ...(ids.has(`${c.id}Back`) && some({ uml: { metaclass: 'Connector' as const, kind: 'assembly' as const } })),
    ...some({ colour: one(random, ['red', 'teal'] as const) }, 0.2),
    ...some({ line: one(random, ['dashed', 'dotted'] as const) }, 0.2),
    ...some({ label: one(random, ['[ok]', 'pays\n[later]', 'a; b (c)']) }, 0.1),
  })
  const framed = (view: View): View => {
    if (view.groups || view.flow || view.interaction || random() < 0.5) return view
    const cards = Object.keys(view.positions).filter((id) => !view.attached?.[id])
    const groups: ViewGroup[] = []
    for (let i = 1; i <= 4 && cards.length > 0; i++) {
      const members = cards.splice(Math.floor(random() * cards.length), 1 + Math.floor(random() * 3))
      groups.push({ id: `group${i}`, name: one(random, WORDS), members, ...some({ style: one(random, ['umlPartition', 'umlPartition', 'umlInterruptibleRegion'] as const) }), ...(i > 1 && some({ parent: `group${1 + Math.floor(random() * (i - 1))}` })) })
    }
    return groups.length > 0 ? { ...view, groups } : view
  }
  /** Lines that run back beside others, some of them assemblies, which then close a ring. */
  const back = ws.model.connections.filter((c) => !c.sysml && c.from !== c.to && random() < 0.2).map((c): Connection => ({ id: `${c.id}Back`, from: c.to, to: c.from }))
  const ids = new Set(back.map((c) => c.id))
  const shown = (view: View): View => ({ ...view, connections: [...view.connections.flatMap((id) => (ids.has(`${id}Back`) ? [id, `${id}Back`] : [id])), ...(fans.get(view.id) ?? []).map((c) => c.id)] })
  /** A constraint on a line, a note beside it (#42), and the notation of what the workspace is of. */
  const rules: ModelObject[] = []
  const ruled = (view: View): View => {
    const about = view.flow || view.interaction ? undefined : view.connections[Math.floor(random() * view.connections.length * 2)]
    const notation = view.flow || random() < 0.3 ? {} : { notation: one(random, theme.notations) }
    if (about === undefined) return { ...view, ...notation }
    const id = `Rule${rules.length + 1}`
    rules.push({ id, kind: 'box', name: 'Rule', shape: 'stickyNote', ...(view.scope !== undefined && { parent: view.scope }), uml: { metaclass: 'Constraint', specification: 'inv: self.total > 0\n  and "paid"', connection: about } })
    return { ...view, ...notation, positions: { ...view.positions, [id]: { x: 20, y: -400 } } }
  }
  const views = ws.views.map(framed).map(shown).map(ruled)
  return { ...ws, model: { ...ws.model, objects: [...ws.model.objects.map(object), ...rules], connections: [...ws.model.connections.map(connection), ...back, ...[...fans.values()].flat()] }, views }
}

/** Without what no box of its kind has: a diagram that says it is refused, and nothing written. */
export function fitting(ws: Workspace): Workspace {
  const object = ({ technology, instances, columns, ...o }: ModelObject): ModelObject => ({
    ...o,
    ...(technology !== undefined && o.kind !== 'box' && o.kind !== 'person' && o.kind !== 'softwareSystem' && { technology: technology.replace(/\s+/g, ' ') }),
    ...(instances !== undefined && o.kind === 'deploymentNode' && { instances }),
    ...(columns !== undefined && o.shape === 'table' && { columns }),
    name: o.name.replace(/\s+/g, ' '),
  })
  const connection = (c: Connection): Connection => ({ ...c, ...(c.technology !== undefined && { technology: c.technology.replace(/\s+/g, ' ') }), ...(c.label !== undefined && !c.uml && { label: c.label.replace(/\s+/g, ' ') }) })
  return { ...ws, model: { ...ws.model, objects: ws.model.objects.map(object), connections: ws.model.connections.map(connection) } }
}
