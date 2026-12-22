// What a learner may do to a course's workspace besides the step (#119): changes drawn by seed from
// the words of the course itself, so that names meet what the checks look for, right, nearly right
// and wrong, and the texts a check may say, read from the TypeScript that says them.
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import { FILL_COLOURS, LINE_COLOURS, ROOT_VIEW_ID, applyEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import * as bikeShare from '../../../../apps/web/src/tutorials/c4/bikeShare'
import * as seeds from '../../../../apps/web/src/tutorials/c4/seeds'

export type Random = () => number
export const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** mulberry32: a seeded stream of numbers in [0, 1). */
export function seeded(seed: number): Random {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const TUTORIALS = new URL('../../../../apps/web/src/tutorials/', import.meta.url)
const SOURCES = [
  ...readdirSync(new URL('c4/modules/', TUTORIALS)).filter((file) => file.endsWith('.ts')).map((file) => `c4/modules/${file}`),
  'c4/bikeShare.ts', 'c4/parts.ts', 'c4/seeds.ts', 'c4/lesson.ts', 'fixture/course.ts',
].map((file) => ({ file, tree: ts.createSourceFile(file, readFileSync(new URL(file, TUTORIALS), 'utf8'), ts.ScriptTarget.Latest, true) }))
const ENGINE = { file: 'checks.ts', tree: ts.createSourceFile('checks.ts', readFileSync(new URL('../../../model/src/tutorial/checks.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true) }

/** Every text in a value: the ids and names an event holds. */
export function textsIn(value: unknown, into = new Set<string>()): Set<string> {
  if (typeof value === 'string') into.add(value)
  else if (typeof value === 'object' && value !== null) for (const one of Object.values(value)) textsIn(one, into)
  return into
}

const isText = (node: ts.Node): node is ts.StringLiteralLike | ts.TemplateExpression => ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)
/** A text with a hole for each value put into it. */
const holed = (node: ts.StringLiteralLike | ts.TemplateExpression): string[] => (ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.map((span) => span.literal.text)] : [node.text])

/** Every short text of the courses' sources: names, technologies, labels. */
export const WORDS: string[] = (() => {
  const found = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) return
    if (ts.isStringLiteralLike(node) && node.text.length <= 60) found.add(node.text)
    ts.forEachChild(node, visit)
  }
  for (const { tree } of SOURCES) visit(tree)
  return [...found]
})()

/** Properties whose texts no check says: what a step shows and what "Do it for me" draws. */
const SHOWN = new Set(['hints', 'question', 'options', 'groups', 'cards', 'items', 'why', 'remember', 'text', 'title', 'showMe', 'description', 'label', 'technology', 'name', 'names', 'meaning', 'context', 'decision', 'consequences', 'what', 'words', 'details'])

/**
 * Every text a check may say, with holes where a value goes: the texts of three words and more in
 * the functions of the courses' steps, but for what a step shows, asks (`says`) and draws.
 */
export function verdictTexts(): { file: string; text: string; is: RegExp }[] {
  const found = new Map<string, { file: string; text: string; is: RegExp }>()
  const isShown = (node: ts.Node): boolean => {
    for (let at: ts.Node = node; at.parent; at = at.parent) {
      const parent = at.parent
      if (ts.isPropertyAssignment(parent) && parent.initializer === at && SHOWN.has(parent.name.getText())) return true
      // What a check asks: the second argument of `stateCheck(id, says, …)` and its like.
      if (ts.isCallExpression(parent) && parent.arguments[1] === at && /Check$|^(hasObject|described|labelled|noHint|everyOf|\w*Check)$/.test(parent.expression.getText())) return true
      if (ts.isImportDeclaration(parent)) return true
    }
    return false
  }
  for (const { file, tree } of [...SOURCES, ENGINE]) {
    const visit = (node: ts.Node): void => {
      if (isText(node)) {
        const parts = holed(node)
        const text = parts.join('…')
        // Not a paragraph of a lesson, nor words of a name alone.
        if (/\S+ \S+ \S/.test(text) && !text.includes('\n') && !isShown(node)) {
          const is = new RegExp(parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^]*'))
          found.set(`${file}: ${text}`, { file, text, is })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(tree)
  }
  return [...found.values()]
}

/** What a regular expression of the courses takes: each of its alternatives with and without what may be left out, and the same inside a longer word. */
export function samples(pattern: string): string[] {
  const each = pattern.split('|').flatMap((one) => {
    const plain = one.replace(/\\b/g, '').replace(/\\\//g, '/')
    const at = plain.indexOf('?')
    return at < 0 ? [plain] : [plain.slice(0, at) + plain.slice(at + 1), plain.slice(0, at - 1) + plain.slice(at + 1)]
  })
  // A capital once and a letter short once: which case and where it ends are the pattern's, not the word's.
  return [...each.flatMap((one) => [one, `x${one}x`]), each[0]!.toUpperCase(), each.at(-1)!.slice(0, -1)]
}

/** A name written as a value of the example, such as `BOXES.smartLock.name`; the name of a box said by its key alone. */
function named(node: ts.Expression): string | undefined {
  if (ts.isStringLiteralLike(node)) return node.text
  const of = node.getText().split('.').reduce<unknown>((value, key) => (value as Record<string, unknown> | undefined)?.[key], { ...bikeShare, ...seeds })
  return typeof of === 'string' ? of : undefined
}

/**
 * The words the checks of a source match with and never say, which no verdict shows: the other
 * names a box or a view may go by, a list each, and what the regular expressions of technologies
 * and labels take. Those with classes, groups or repeats are left to the cases by seed.
 */
export const MATCHED: { file: string; names: string[][]; patterns: RegExp[]; of: string[] }[] = SOURCES.map(({ file, tree }) => {
  const names: string[][] = []
  const patterns = new Map<string, RegExp>()
  const of: string[] = []
  const visit = (node: ts.Node): void => {
    // A module whose names and patterns this one uses too.
    if (ts.isImportDeclaration(node)) of.push(...(/'\.\/(m\d+)'/.exec(node.moduleSpecifier.getText())?.slice(1).map((module) => `c4/modules/${module}.ts`) ?? []))
    // `[…]`, a box's key and its other names `['tariff', ['ITariff', …]]`, and `role('rider', 'Riders', …)`.
    if (ts.isArrayLiteralExpression(node) || ts.isCallExpression(node)) {
      const items = ts.isCallExpression(node) ? node.arguments.slice(1) : [...node.elements]
      const key = ts.isCallExpression(node) ? node.arguments[0] : ts.isArrayLiteralExpression(node.parent) ? node.parent.elements[0] : undefined
      const box = key && key !== node && ts.isStringLiteralLike(key) ? bikeShare.BOXES[key.text as keyof typeof bikeShare.BOXES]?.name : undefined
      const texts = items.map(named).filter((text) => text !== undefined)
      const all = [...(box ? [box] : []), ...texts]
      if ((box || !ts.isCallExpression(node)) && items.some(ts.isStringLiteralLike) && all.length > 1 && all.every((text) => /^[A-Z]/.test(text) && text.length <= 40)) names.push(all)
    }
    if (ts.isRegularExpressionLiteral(node)) {
      const [, source, flags] = /^\/(.*)\/([a-z]*)$/.exec(node.text)!
      if (/^(?:[\w \-/|?]|\\b|\\\/)+$/.test(source!)) patterns.set(node.text, new RegExp(source!, flags))
    }
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return { file, names, patterns: [...patterns.values()], of }
})

const KINDS = ['person', 'softwareSystem', 'container', 'component', 'code', 'deploymentNode', 'infrastructureNode', 'box'] as const
const SHAPES = ['device', 'cylinder', 'queue', 'bucket', 'hexagon', 'browser', 'phone'] as const
/** Fragments the checks look for in a technology, a name or a label, each in both cases. */
const SAID = [
  'HTTPS', 'HTTPS/JSON', 'gRPC', 'SQL', 'MQTT', 'AMQP', 'Go', 'Go function call', 'Kotlin 2.1.20', 'Vue 3', 'Vue 3.5.13', 'Java 21', 'PostgreSQL 16.2 schema', 'PostgreSQL schema', 'MQTT topic', 'Kafka topic', 'RabbitMQ queue',
  'Kubernetes', 'load balancer', 'Pod', 'VM', 'Docker container', 'Spring Bean', 'class', 'Method call', 'React Native', 'S3 bucket', 'Uses', 'uses', 'Calls', 'Sends', 'reads', 'Reads and writes rides in', 'Subscribes to', 'Answers', 'Returns the ride to', 'Publishes',
  '', ' ', 'Backend', 'API', 'System', 'The Database', 'Spoke', 'Weather', 'Queue', 'Broker', 'Hub', 'undefined', 'telemetry', 'personal', 'Owner', 'Team', 'Ride API 2', 'Every 2 seconds',
] as const

const some = <T>(random: Random, list: readonly T[], most: number): T[] => {
  const left = [...list]
  return Array.from({ length: Math.min(left.length, 1 + Math.floor(random() * most)) }, () => left.splice(Math.floor(random() * left.length), 1)[0]!)
}

/**
 * A change a learner might make, of any kind the checks look at; undefined where the workspace has
 * nothing for it. More often about what a step is about: `about` holds the ids its solution names.
 */
export function edit(random: Random, ws: Workspace, about: ReadonlySet<string> = new Set()): WorkspaceEvent | undefined {
  const near = <T extends { id: string }>(list: readonly T[]): T => {
    const named = random() < 0.7 ? list.filter((item) => about.has(item.id)) : []
    return pick(random, named.length > 0 ? named : list)
  }
  const object = () => near(ws.model.objects)
  const word = () => (random() < 0.6 ? pick(random, WORDS) : pick(random, SAID))
  const one = ws.model.objects.length > 0 ? object() : undefined
  const line = ws.model.connections.length > 0 ? near(ws.model.connections) : undefined
  const view = near(ws.views)
  const inside = one && random() < 0.6 ? `inside-${one.id}` : view.id
  const at = () => ({ x: 40 + 340 * Math.floor(random() * 8), y: 40 + 300 * Math.floor(random() * 6) })
  const cards = Object.keys(view.positions)
  const details = () => ({
    ...(random() < 0.5 && { description: random() < 0.5 ? '' : word() }),
    ...(random() < 0.5 && { technology: word() }),
    ...(random() < 0.15 && { external: random() < 0.5 }),
    ...(random() < 0.2 && { shape: pick(random, SHAPES) }),
    ...(random() < 0.05 && { instances: pick(random, ['2', '1..4', '']) }),
  })
  const makes: (() => WorkspaceEvent | undefined)[] = [
    () => one && { type: 'objectsRemoved', objects: some(random, ws.model.objects.map((o) => o.id), 6) },
    () => one && { type: 'objectsRemoved', objects: [one.id] },
    () => one && { type: 'objectRenamed', object: one.id, name: word().trim() || 'Box' },
    () => one && { type: 'objectRenamed', object: one.id, name: object().name },
    () => one && { type: 'objectEdited', object: one.id, name: one.name, details: details() as never },
    () => one && { type: 'objectEdited', object: one.id, name: one.name, details: { description: '' } },
    () => one && { type: 'objectEdited', object: one.id, name: one.name, details: { technology: word() } },
    () => one && ({ type: 'objectKindChanged', object: one.id, kind: pick(random, KINDS), ...(random() < 0.2 && { shape: pick(random, SHAPES) }) } as WorkspaceEvent),
    () => ({ type: 'objectAdded', view: random() < 0.3 ? ROOT_VIEW_ID : inside, kind: pick(random, KINDS), name: word().trim() || 'Box', ...(random() < 0.7 && { details: details() as never }), ...(random() < 0.5 && { at: at() }) }),
    () => line && { type: 'connectionsRemoved', connections: random() < 0.2 ? some(random, ws.model.connections.map((c) => c.id), 6) : [line.id] },
    () => line && { type: 'connectionLabelled', connection: line.id, label: word(), ...(random() < 0.4 && { technology: word() }) },
    () => line && { type: 'connectionLabelled', connection: line.id, label: line.label ?? '', technology: word() },
    () => line && { type: 'connectionLabelled', connection: line.id, label: random() < 0.5 ? '' : 'Uses' },
    () => one && { type: 'connected', view: inside, from: one.id, to: object().id, ...(random() < 0.8 && { label: word() }), ...(random() < 0.6 && { technology: word() }) },
    () => line && { type: 'connected', view: view.id, from: line.to, to: line.from, label: word(), ...(line.technology !== undefined && random() < 0.7 && { technology: line.technology }) },
    () => line && { type: 'connectionColoured', connection: line.id, ...(random() < 0.8 && { colour: pick(random, LINE_COLOURS) }) },
    () => line && ({ type: 'connectionLined', connection: line.id, ...(random() < 0.8 && { line: pick(random, ['dashed', 'dotted']) }) } as WorkspaceEvent),
    () => one && { type: 'objectMovedInto', object: one.id, ...(random() < 0.7 && { into: object().id }) },
    () => (cards.length > 0 ? { type: 'cardsLeftOff', view: view.id, objects: some(random, cards, 3) } : undefined),
    () => (cards.length > 0 ? { type: 'cardsRemoved', view: view.id, objects: some(random, cards, 2) } : undefined),
    () => one && { type: 'objectPlaced', view: inside, object: object().id, ...(random() < 0.5 && { at: at() }) },
    () => one && { type: 'objectPlaced', view: view.id, object: one.id },
    () => (cards.length > 0 ? { type: 'cardResized', view: view.id, object: pick(random, cards), size: { width: 200 + Math.floor(random() * 20) * 10, height: 100 + Math.floor(random() * 12) * 10 } } : undefined),
    () => (cards.length > 0 ? { type: 'objectsMoved', view: view.id, moves: [{ object: pick(random, cards), to: at() }] } : undefined),
    () => (cards.length > 1 ? { type: 'cardsGrouped', view: view.id, objects: some(random, cards, 5), name: word().trim() || 'Group' } : undefined),
    () => one && { type: 'objectTagged', object: one.id, group: random() < 0.6 && ws.tags?.length ? pick(random, ws.tags).name : pick(random, ['Owner', 'Personal data', 'Privacy', 'Team', 'Status']), tag: pick(random, ['IoT team', 'Ride team', 'Kept here', 'Fleet team', 'Old']) },
    () => {
      const tag = one?.tags?.[0]
      return one && tag !== undefined ? { type: 'objectUntagged', object: one.id, tag } : undefined
    },
    () => (ws.tags?.length ? { type: 'tagGroupRemoved', group: pick(random, ws.tags).id } : undefined),
    () => ({ type: 'viewAdded', view: inside, name: word().trim() || 'View', copy: random() < 0.5 }),
    () => ({ type: 'viewRenamed', view: view.id, name: word().trim() || 'View' }),
    () => ({ type: 'viewRemoved', view: view.id }),
    () => ({ type: 'viewNotationSet', view: view.id, ...(random() < 0.6 && { notation: 'c4' as const }) }),
    () => (one ? { type: 'contextViewAdded', object: one.id } : undefined),
    () => ({ type: 'viewEnclosingSet', view: view.id, shown: random() < 0.5 }),
    () => ({ type: 'hintsSwitched', ruleSet: 'c4', on: random() < 0.5 }),
    () => ({ type: 'flowAdded', view: inside, name: pick(random, ['Unlock a bike', 'Unlock', word().trim() || 'Flow']) }),
    () => {
      const flow = ws.views.find((v) => v.flow !== undefined)
      if (!flow || !line) return undefined
      const step = flow.flow!.steps.length > 0 ? pick(random, flow.flow!.steps) : undefined
      return pick<() => WorkspaceEvent | undefined>(random, [
        () => ({ type: 'flowStepAdded', view: flow.id, connection: line.id, text: word() || 'Step', ...(random() < 0.4 && { reverse: true }), ...(random() < 0.5 && { position: Math.floor(random() * 6) }) }),
        () => step && { type: 'flowStepRemoved', view: flow.id, step: step.id },
        () => step && { type: 'flowStepMoved', view: flow.id, step: step.id, position: Math.floor(random() * flow.flow!.steps.length) },
        () => step && { type: 'flowStepEdited', view: flow.id, step: step.id, text: word() || 'Step', reverse: random() < 0.5 },
        () => ({ type: 'flowStyleSet', view: flow.id, style: pick(random, ['collaboration', 'sequence'] as const) }),
      ])()
    },
    () => one && { type: 'decisionAdded', title: word().trim() || 'A decision', date: '2026-12-21', status: 'accepted', ...(random() < 0.6 && { context: word() }), ...(random() < 0.6 && { decision: word() }), boxes: [one.id] } as WorkspaceEvent,
    () => (ws.decisions?.length && one ? pick<() => WorkspaceEvent>(random, [
      () => ({ type: 'decisionRemoved', number: pick(random, ws.decisions!).number }),
      () => ({ type: 'decisionEdited', number: pick(random, ws.decisions!).number, context: random() < 0.5 ? '' : word(), decision: random() < 0.5 ? '' : word() }),
      () => ({ type: 'decisionLinked', number: pick(random, ws.decisions!).number, boxes: [one.id] }),
    ])() : undefined),
    () => ({ type: 'keyMeaningSet', entry: pick(random, [...Object.keys(ws.key?.meanings ?? {}), 'kind:person', 'relationship', 'line-colour:orange', 'line-colour:blue', 'shape:deploymentNode:device']), label: 'An entry', ...(random() < 0.6 && { meaning: word() }) }),
    () => one && { type: 'objectFilled', object: one.id, colour: pick(random, FILL_COLOURS) },
  ]
  return pick(random, makes)()
}

/** Changes of a learner's on a workspace, those the model refuses passed over. */
export function edited(random: Random, ws: Workspace, count: number, about?: ReadonlySet<string>): { ws: Workspace; events: WorkspaceEvent[] } {
  const events: WorkspaceEvent[] = []
  for (let n = 0; n < count; n++) {
    const event = edit(random, ws, about)
    if (!event) continue
    try {
      const next = applyEvent(ws, event)
      if (next !== ws) events.push(event)
      ws = next
    } catch {
      // The model refuses it: the learner's click did nothing.
    }
  }
  return { ws, events }
}
