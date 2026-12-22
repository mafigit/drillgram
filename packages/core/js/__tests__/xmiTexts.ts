// XMI for the differential of the core's reader of it (#119; imports.xmi.spec.ts): what the tests of
// the model import, as `pnpm corpus:record` wrote it down, what the journeys and the web app's tests
// write, the files of other tools the journeys open, what our own export writes of every view of the
// corpus, seeded files as other tools write them, and any of them changed as a file may be: an
// attribute's value another's, an element gone, doubled or moved, an id given twice.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagramOfView, xmiFormat } from '@drillgram/model'
import type { Diagram, Workspace } from '@drillgram/model'
import ts from 'typescript'
import * as DIAGRAMS from '../../../model/src/uml/testing/xmiDiagrams'
import * as FLAVOURS from '../../../model/src/uml/testing/xmiFlavours'
import { corpusCases } from './corpus'
import { recorded } from './drawingTexts'
import { pick } from './mermaidTexts'

const WEB = fileURLToPath(new URL('../../../../apps/web', import.meta.url))

/** The texts of XMI written out in the journeys and the web app's tests: what stands after the import's name, or says a namespace of XMI. */
function writtenTexts(): string[] {
  const found: string[] = []
  const files = ['e2e', 'src'].flatMap((folder) => readdirSync(join(WEB, folder), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.spec.ts')).sort().map((file) => join(WEB, folder, file)))
  for (const file of files) {
    const source = readFileSync(file, 'utf8')
    if (!/xmi/i.test(source)) continue
    const visit = (node: ts.Node): void => {
      if (ts.isStringLiteralLike(node) && /^\s*<(\?xml|nothing|uml|xmi)/.test(node.text)) found.push(node.text)
      ts.forEachChild(node, visit)
    }
    visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest))
  }
  return found
}

/** The files as other tools write them, made up for the tests of the import; the journeys open them. */
export const flavours = (): string[] => Object.values(FLAVOURS).filter((one) => one.includes('<'))

/** Every XMI text the tests of the model read, the journeys open and the web app's tests write, each once. */
export const recordedXmi = (): string[] => [...new Set([...flavours(), ...recorded<[string, boolean]>('xmi').map(([text]) => text), ...writtenTexts()])]

/** Every box of a diagram, its frames too, on a grid, and each line between the middles of its ends: what the canvas hands the export. */
export function laidOut(diagram: Diagram): Diagram {
  const ids = [...diagram.elements.map((one) => one.id), ...[diagram.boundary, diagram.enclosing].flatMap((one) => (one ? [one.id] : []))]
  const boxes = Object.fromEntries(ids.map((id, at) => [id, { x: 40 + (at % 3) * 260.5, y: 40 + Math.floor(at / 3) * 160, width: 200, height: 100 }]))
  const middle = (id: string) => ({ x: (boxes[id]?.x ?? 0) + 100, y: (boxes[id]?.y ?? 0) + 50 })
  return { ...diagram, layout: { boxes, lines: diagram.relationships.map((one) => ({ from: one.from, to: one.to, points: [middle(one.from), middle(one.to)] })) } }
}

/**
 * What our own export writes: of the diagrams of the export's own tests and of the views of the
 * corpus's workspaces, each text once, every other one with where its boxes stand; of the views' at
 * most `most` of each kind (its notation, and whether it holds lines, frames, an interaction, the
 * box around), taken evenly.
 */
export function writtenXmi(most: number): string[] {
  const texts = new Map<string, Set<string>>()
  const write = (diagram: Diagram): string | undefined => {
    try {
      return xmiFormat.serialize(diagram)
    } catch {
      return undefined // A view the writer refuses in words has no text.
    }
  }
  const seen = new Set<string>()
  for (const { line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    for (const view of workspace.views) {
      const key = JSON.stringify([view, workspace.model])
      if (seen.has(key)) continue
      seen.add(key)
      let diagram: Diagram
      try {
        diagram = diagramOfView(workspace, view.id)
      } catch {
        continue // A workspace a test broke on purpose.
      }
      const text = write(seen.size % 2 === 0 ? laidOut(diagram) : diagram)
      if (text === undefined) continue
      const { relationships, frames, interaction, referred, boundary, enclosing, elements } = diagram
      const kind = JSON.stringify([diagram.notation, relationships.length > 0, frames !== undefined, interaction !== undefined, referred !== undefined, boundary !== undefined, enclosing !== undefined, elements.some((one) => one.uml), elements.some((one) => one.columns ?? one.attachedTo ?? one.region)])
      if (!texts.has(kind)) texts.set(kind, new Set())
      texts.get(kind)!.add(text)
    }
  }
  const evenly = (all: string[]) => Array.from({ length: Math.min(all.length, most) }, (_, n) => all[Math.floor(n * Math.max(1, all.length / most))]!)
  const own = (Object.values(DIAGRAMS) as Diagram[]).flatMap((diagram) => [write(structuredClone(diagram))!, write(laidOut(diagram))!])
  return [...own, ...[...texts.values()].flatMap((of) => evenly([...of]))]
}

type Random = () => number

const NAMES = ['Order', 'Customer', 'Shop', 'Pay', 'state', 'A', 'B', 'On', 'Off', 'total', 'web', 'Idle', 'x : y', 'Lüfter', '日本', '💡 lamp', 'a &amp; b', '&lt;b&gt;', "it's", '', ' ', '  pad  ', 'two&#10;lines', 'a.b', 'EAJava_int', 'constructor', '__proto__', 'toString', '1', '0', 'x'.repeat(130)] as const
const TYPES = [
  'Class', 'Class', 'Class', 'Interface', 'Enumeration', 'DataType', 'Actor', 'UseCase', 'UseCase', 'Component', 'Component', 'Artifact', 'Node', 'Device', 'ExecutionEnvironment', 'Package', 'Package', 'Model', 'InstanceSpecification',
  'StateMachine', 'StateMachine', 'Activity', 'Activity', 'Interaction', 'Interaction', 'Collaboration', 'OpaqueBehavior', 'Profile', 'Association', 'Association', 'CommunicationPath', 'Dependency', 'Usage', 'Abstraction', 'Realization', 'Deployment', 'Manifestation',
  'InformationFlow', 'InformationFlow', 'Signal', 'SignalEvent', 'TimeExpression', 'Duration', 'PrimitiveType', 'Stereotype', 'Extension', 'Constraint', 'Comment', 'AssociationClass', 'Gateway', 'Reception', 'Index', 'Policy', 'Branch', 'LoopNode', 'GeneralizationSet', 'InterfaceRealization',
] as const
const CLASSIFIERS = ['Class', 'Interface', 'Enumeration', 'DataType', 'Actor', 'Component', 'Artifact', 'Node', 'Device', 'ExecutionEnvironment']
const NODES = ['InitialNode', 'ActivityFinalNode', 'FlowFinalNode', 'DecisionNode', 'MergeNode', 'ForkNode', 'JoinNode', 'CentralBufferNode', 'DataStoreNode', 'ActivityParameterNode', 'CallBehaviorAction', 'CallBehaviorAction', 'OpaqueAction', 'CallOperationAction', 'SendSignalAction', 'AcceptEventAction', 'StructuredActivityNode', 'LoopNode', 'ExpansionRegion', 'ObjectNode', 'Action', 'Pin'] as const
const KINDS = ['initial', 'choice', 'junction', 'join', 'fork', 'entryPoint', 'exitPoint', 'terminate', 'deepHistory', 'shallowHistory', 'nope'] as const
const OCL = ['self.total &gt; 0', 'inv: self.total &gt; 0', 'inv positive: total &gt;= 0', 'context Order inv: true', 'pre: true', 'x &gt;', '', '  ', 'self.', 'result = 1', '-- only a note', 'inv: (', "name = 'x'", 'a and', '日本 &gt; 0', 'self.items-&gt;size() &gt; 0'] as const
const VALUES = ['0', '1', '2', '*', '-1', '5', '1.5', 'x', '', ' 3 ', '0x10', '1e2', '2147483648', '9007199254740993', '1e400', 'Infinity', '-2', '007'] as const
const COLOURS = ['0', '255', '16777215', '16777216', '-1', '13434879', '65280', '12632256', '8421504', 'red', '', '99999999999999999999', '1.5', '10092543', '16764057'] as const
const NUMBERS = ['0', '10', '40', '100', '360', '-80', '-260', '12.5', 'x', '', ' 7 ', '1e3', 'NaN', 'Infinity', '0x20', '1e400', '-0', '.5', '5.', '1_0'] as const
const HOW = ['skipped', 'true', 'false', 'TRUE', '1', ''] as const

interface Made {
  tag: string
  attributes: [string, string | (() => string)][]
  children: Made[]
  text?: string
}

/** A file as another tool writes one: of its flavours, or, `wild`, with what none writes. */
export function madeXmi(random: Random, wild: boolean): string {
  const chance = (of: number) => random() < of
  const odd = (of: number) => wild && chance(of)
  const some = (most: number) => Math.floor(random() * (most + 1))
  const ids: Record<string, string[]> = {}
  let count = 0
  const flavour = pick(random, ['ea', 'eclipse', 'cameo', 'plain'] as const)
  const idAs = (kind: string): string => {
    const n = ++count
    if (odd(0.01)) return pick(random, ['', ' ', 'constructor', '__proto__', 'toString', '1', '2', 'a b'])
    if (odd(0.01) && count > 3) return pick(random, Object.values(ids).flat())
    const made = flavour === 'ea' ? `EAID_${kind === 'src' || kind === 'dst' ? `${kind}_` : ''}${n}` : flavour === 'cameo' ? `_18_5_${n}-${kind}` : pick(random, [`_${kind}${n}`, `${n}`, `${kind}.${n}`, `_x${n}`])
    return made
  }
  const id = (...kinds: string[]): [string, string] => {
    const made = idAs(kinds[0]!)
    for (const kind of kinds) (ids[kind] ??= []).push(made)
    return ['xmi:id', made]
  }
  /** A reference to something of one of these kinds, worked out when everything has its id. */
  const to = (...kinds: string[]) => () => {
    if (odd(0.03)) return pick(random, ['nothing', '', 'EAJava_String', 'constructor', pick(random, Object.values(ids).flat())])
    const from = kinds.flatMap((kind) => ids[kind] ?? [])
    return from.length === 0 ? 'nothing' : pick(random, from)
  }
  const many = (most: number, ...kinds: string[]) => () => Array.from({ length: 1 + Math.floor(random() * most) }, to(...kinds)).map((one) => one).join(pick(random, [' ', ' ', '  ']))
  const node = (tag: string, attributes: Made['attributes'] = [], children: Made[] = [], text?: string): Made => ({ tag, attributes, children, ...(text !== undefined && { text }) })
  /** An element of the model: with its type said, or left to its property. */
  const typed = (tag: string, type: string, attributes: Made['attributes'], children: Made[] = []): Made => node(tag, [...(chance(0.85) ? [['xmi:type', `uml:${type}`] as [string, string]] : []), ...attributes], children)
  const name = (of = 0.9): Made['attributes'] => (chance(of) ? [['name', pick(random, NAMES)]] : [])
  const flags = (...names: string[]): Made['attributes'] => names.filter(() => chance(0.25)).map((one) => [one, pick(random, HOW)])
  const visibility = (): Made['attributes'] => (chance(0.4) ? [['visibility', odd(0.05) ? 'secret' : pick(random, ['public', 'private', 'protected', 'package'])]] : [])
  /** A reference as an attribute, or as a child. */
  const reference = (made: Made, property: string, ref: () => string): Made => {
    if (chance(0.7)) made.attributes.push([property, ref])
    else made.children.push(node(property, [['xmi:idref', ref]]))
    return made
  }
  const value = (tag: string): Made => {
    const type = pick(random, ['OpaqueExpression', 'OpaqueExpression', 'LiteralString', 'LiteralInteger', 'LiteralBoolean', 'LiteralNull', 'LiteralReal', 'LiteralUnlimitedNatural', 'InstanceValue', 'Expression', 'OpaqueBehavior'])
    const made = typed(tag, type, [id('value')])
    if (type === 'InstanceValue') return reference(made, 'instance', to('instance'))
    if (type.startsWith('Opaque')) {
      if (chance(0.5)) made.children.push(node('language', [], [], pick(random, ['OCL', 'ocl 2.0', 'OCL2.0', 'Java', 'English', '', ' '])))
      if (chance(0.9)) chance(0.8) ? made.children.push(node('body', [], [], pick(random, OCL))) : made.attributes.push(['body', pick(random, OCL)])
      return made
    }
    if (chance(0.8)) made.attributes.push(['value', pick(random, [...VALUES, ...NAMES])])
    return made
  }
  const bounds = (): Made[] => (chance(0.4) ? [node('lowerValue', [['xmi:type', 'uml:LiteralInteger'], id('value'), ...(chance(0.8) ? [['value', pick(random, VALUES)] as [string, string]] : [])]), node('upperValue', [['xmi:type', 'uml:LiteralUnlimitedNatural'], id('value'), ...(chance(0.9) ? [['value', pick(random, VALUES)] as [string, string]] : [])])].filter(() => chance(0.85)) : [])
  const type = (made: Made): Made => {
    if (chance(0.25)) return made
    if (chance(0.3)) made.children.push(node('type', [['xmi:type', 'uml:PrimitiveType'], ['href', pick(random, ['http://www.omg.org/spec/UML/20131001/PrimitiveTypes.xmi#String', 'pathmap://X.uml#Integer', 'x.uml', '#', 'a#b#c'])]]))
    else if (chance(0.2)) made.attributes.push(['type', pick(random, ['EAJava_String', 'EAnone_void', 'EAC++_int', 'EA_x', 'gone'])])
    else reference(made, 'type', to('class', 'class', 'class', 'package'))
    return made
  }
  const comment = (...on: string[]): Made => {
    const made = typed('ownedComment', 'Comment', [id('comment')])
    chance(0.7) ? made.children.push(node('body', [], [], pick(random, NAMES))) : made.attributes.push(['body', pick(random, NAMES)])
    if (chance(0.7)) reference(made, 'annotatedElement', many(2, ...on, 'class'))
    return made
  }
  const rule = (constrained: string[]): Made => {
    const made = typed('ownedRule', 'Constraint', [id('rule'), ...name(0.6)])
    if (chance(0.95)) made.children.push(value('specification'))
    if (chance(0.7)) reference(made, 'constrainedElement', constrained.length > 0 ? many(chance(0.8) ? 1 : 2, ...constrained) : to('class', 'line'))
    return made
  }
  const attribute = (part: boolean): Made => {
    const made = type(typed('ownedAttribute', 'Property', [id('property', ...(part ? ['role'] : [])), ...name(), ...visibility(), ...flags('isStatic', 'isReadOnly', 'isDerived'), ...(part ? [['aggregation', 'composite'] as [string, string]] : chance(0.1) ? [['aggregation', pick(random, ['none', 'shared', 'composite'])] as [string, string]] : []), ...(chance(0.05) ? [['association', to('association')] as [string, () => string]] : [])], bounds()))
    if (chance(0.3)) made.children.push(value('defaultValue'))
    return made
  }
  const port = (): Made => type(node('ownedAttribute', [['xmi:type', 'uml:Port'], id('port', 'role'), ...name(), ...visibility()], [...(chance(0.1) ? [comment('port')] : []), ...bounds()]))
  const operation = (): Made => {
    const made = typed('ownedOperation', 'Operation', [id('operation'), ...name(), ...visibility(), ...flags('isStatic', 'isAbstract', 'isQuery')])
    for (let n = some(3); n > 0; n--) made.children.push(type(typed('ownedParameter', 'Parameter', [id('value'), ...name(), ...(chance(0.7) ? [['direction', odd(0.1) ? 'sideways' : pick(random, ['in', 'out', 'inout', 'return'])] as [string, string]] : [])], [...bounds(), ...(chance(0.2) ? [value('defaultValue')] : [])])))
    if (chance(0.3)) {
      const said = rule(['operation'])
      made.children.push(said)
      const own = said.attributes.find(([one]) => one === 'xmi:id')![1] as string
      if (chance(0.8)) made.attributes.push([pick(random, ['precondition', 'postcondition', 'bodyCondition']), own])
    }
    return made
  }
  const lines: string[] = ['line']
  const client = (tag: string, type: string, property: string, ...ends: string[]): Made => reference(typed(tag, type, [id('line', type), ...name(0.3)]), property, to(...ends))
  const connector = (): Made => {
    const end = () => {
      const made = typed('end', 'ConnectorEnd', [id('value')], bounds())
      if (chance(0.3)) made.attributes.push(['partWithPort', to('part', 'part', 'role')], ['role', to('port')])
      else reference(made, 'role', to('role'))
      return made
    }
    return typed('ownedConnector', 'Connector', [id('line'), ...name(0.5), ...(chance(0.3) ? [['kind', pick(random, ['assembly', 'delegation', ...(wild ? ['nope'] : [])])] as [string, string]] : [])], Array.from({ length: odd(0.1) ? some(3) : 2 }, end))
  }
  const classLike = (depth: number, type: string): Made[] => {
    const children: Made[] = []
    if (chance(0.3)) children.push(comment('class'))
    if (chance(0.1)) children.push(comment('class'))
    if (chance(0.2)) children.push(rule(['class', 'line']))
    for (let n = some(2); n > 0; n--) children.push(attribute(false))
    for (let n = some(2); n > 0; n--) if (chance(0.4)) children.push(((made) => ((ids.part ??= []).push(made.attributes.find(([one]) => one === 'xmi:id')![1] as string), made))(attribute(true)))
    for (let n = some(2); n > 0; n--) if (chance(0.4)) children.push(port())
    for (let n = some(2); n > 0; n--) if (chance(0.5)) children.push(operation())
    if (chance(0.3)) children.push(client('generalization', 'Generalization', 'general', 'class'))
    if (chance(0.15)) children.push(chance(0.5) ? client('interfaceRealization', 'InterfaceRealization', 'contract', 'class') : client('interfaceRealization', 'InterfaceRealization', 'supplier', 'class'))
    if (chance(0.25)) children.push(connector())
    if (type === 'Enumeration') for (let n = some(3); n > 0; n--) children.push(node('ownedLiteral', [['xmi:type', 'uml:EnumerationLiteral'], id('value'), ...name()]))
    if (type === 'Component') for (const way of ['provided', 'required']) if (chance(0.3)) children.push(node(way, chance(0.6) ? [id(way), ...name(0.7)] : [['xmi:idref', to('class')]]))
    if (depth < 3 && chance(0.2)) children.push(element('nestedClassifier', depth + 1))
    if (depth < 3 && chance(0.1)) children.push(element('ownedBehavior', depth + 1, pick(random, ['StateMachine', 'Activity', 'Interaction', 'OpaqueBehavior'])))
    return children
  }
  const region = (depth: number): Made => {
    const children: Made[] = []
    for (let n = 1 + some(3); n > 0; n--) {
      const kind = pick(random, ['State', 'State', 'State', 'FinalState', 'Pseudostate', 'Pseudostate', 'state'])
      const made = kind === 'state' ? node('subvertex', [id('vertex', 'state'), ...name(), ...(chance(0.3) ? [['kind', pick(random, KINDS)] as [string, string]] : [])]) : node('subvertex', [['xmi:type', `uml:${kind}`], id('vertex', ...(kind === 'State' ? ['state'] : [])), ...name(), ...(kind === 'Pseudostate' && chance(0.7) ? [['kind', odd(0.9) ? pick(random, KINDS) : pick(random, KINDS.slice(0, -1))] as [string, string]] : [])])
      if (kind === 'State' && depth < 3 && chance(0.35)) for (let r = 1 + some(1); r > 0; r--) made.children.push(region(depth + 1))
      if (chance(0.1)) made.children.push(typed('connectionPoint', 'Pseudostate', [id('vertex'), ...name(), ['kind', 'entryPoint']]))
      children.push(made)
    }
    for (let n = some(4); n > 0; n--) {
      const made = reference(reference(typed('transition', 'Transition', [id('line'), ...name(0.3), ...(chance(0.2) ? [['kind', pick(random, ['external', 'internal', 'local'])] as [string, string]] : [])]), 'source', to('vertex')), 'target', to('vertex'))
      if (chance(0.4)) {
        const said = rule([])
        made.children.push(said)
        made.attributes.push(['guard', said.attributes.find(([one]) => one === 'xmi:id')![1]])
      }
      if (chance(0.3)) made.children.push(value('effect'))
      if (chance(0.3)) made.children.push(reference(typed('trigger', 'Trigger', [id('value'), ...name(0.4)]), 'event', to('event')))
      children.push(made)
    }
    return typed('region', 'Region', [id('region'), ...name(0.6)], children)
  }
  const activity = (depth: number): Made[] => {
    const children: Made[] = []
    const activityNode = (at: number): Made => {
      const type = pick(random, NODES)
      const made = node(at > 0 ? 'node' : pick(random, ['node', 'node', 'node', 'structuredNode', 'ownedNode']), [['xmi:type', `uml:${type}`], id('node'), ...name()])
      if (type === 'CallBehaviorAction' && chance(0.8)) reference(made, 'behavior', to('interaction', 'interaction', 'activity'))
      if (/Action$/.test(type) && chance(0.4)) made.children.push(node(pick(random, ['argument', 'result']), [['xmi:type', pick(random, ['uml:InputPin', 'uml:OutputPin'])], id('node', 'pin'), ...name()]))
      if (/Node$|Region$/.test(type) && at < 2 && chance(0.3)) made.children.push(activityNode(at + 1))
      return made
    }
    for (let n = 1 + some(5); n > 0; n--) children.push(activityNode(0))
    for (let n = some(6); n > 0; n--) children.push(((made) => (chance(0.3) && made.children.push(value('guard')), made))(reference(reference(node('edge', [['xmi:type', pick(random, ['uml:ControlFlow', 'uml:ControlFlow', 'uml:ObjectFlow'])], id('line', 'edge'), ...name(0.2)]), 'source', to('node')), 'target', to('node'))))
    const partition = (at: number): Made => reference(typed(at > 0 ? 'subpartition' : pick(random, ['group', 'partition']), 'ActivityPartition', [...(odd(0.1) ? [] : [id('partition')]), ...name()], at < 2 && chance(0.3) ? [partition(at + 1)] : []), 'node', many(3, 'node'))
    for (let n = some(2); n > 0; n--) if (chance(0.6)) children.push(partition(0))
    if (chance(0.25)) children.push(node('group', [['xmi:type', 'uml:InterruptibleActivityRegion'], id('partition'), ...name(0.5), ['node', many(2, 'node')], ['interruptingEdge', many(2, 'edge')]]))
    if (depth < 3 && chance(0.3)) children.push(element('ownedBehavior', depth + 1, 'Interaction'))
    return children
  }
  const interaction = (): Made[] => {
    const children: Made[] = []
    const lifelines: string[] = []
    const own = (kind: string): [string, string] => id(kind)
    for (let n = odd(0.1) ? 0 : 1 + some(3); n > 0; n--) {
      const property = own('property')
      const line = own('lifeline')
      lifelines.push(line[1])
      children.push(typed('ownedAttribute', 'Property', [property, ...name()]))
      children.push(typed('lifeline', 'Lifeline', [line, ...name(0.8), ...(chance(0.8) ? [['represents', property[1]] as [string, string]] : [])]))
    }
    const covered = (): Made['attributes'] => (lifelines.length === 0 || odd(0.05) ? [] : [['covered', pick(random, lifelines)]])
    const messages: Made[] = []
    const occurrence = (type: string, message: string, named: boolean): [Made, string] => {
      const at = own('occurrence')
      return [typed('fragment', type, [at, ...covered(), ...(named ? [['message', message] as [string, string]] : [])]), at[1]]
    }
    const fragments = (depth: number): Made[] =>
      Array.from({ length: 1 + some(3) }, () => pick(random, ['message', 'message', 'message', 'message', 'use', 'combined', 'invariant', 'occurrence', 'gated', 'odd'] as const)).flatMap((what): Made[] => {
        switch (what) {
          case 'message': case 'gated': {
            const message = own('message')
            const named = chance(0.8)
            const type = chance(0.85) ? 'MessageOccurrenceSpecification' : pick(random, ['OccurrenceSpecification', 'EventOccurrence', 'DestructionOccurrenceSpecification'])
            const [send, sendId] = occurrence(type, message[1], named)
            const [receive, receiveId] = occurrence(type, message[1], named)
            const gate = what === 'gated' ? pick(random, ['from', 'to'] as const) : undefined
            const formal = gate && own('gate')
            const gateNode = formal && node(chance(0.6) ? 'formalGate' : 'actualGate', [['xmi:type', 'uml:Gate'], formal, ...(chance(0.7) ? [['name', pick(random, ['in', 'out', 'g'])] as [string, string]] : []), ...(chance(0.7) ? [['message', message[1]] as [string, string]] : [])])
            if (gateNode) {
              if (gateNode.tag === 'formalGate') children.push(gateNode)
              else children.push(typed('fragment', 'InteractionUse', [own('use'), ...name(0.5), ['refersTo', to('interaction')]], [gateNode]))
            }
            messages.push(typed('message', 'Message', [message, ...(chance(0.85) ? [['name', pick(random, NAMES)] as [string, string]] : []), ...(chance(0.8) ? [['messageSort', odd(0.05) ? 'shout' : pick(random, ['synchCall', 'asynchCall', 'asynchSignal', 'reply', 'createMessage', 'deleteMessage'])] as [string, string]] : []), ...(odd(0.05) ? [] : [['sendEvent', gate === 'from' ? formal![1] : sendId] as [string, string]]), ...(odd(0.05) ? [] : [['receiveEvent', gate === 'to' ? formal![1] : receiveId] as [string, string]]), ...(chance(0.15) ? [['signature', to('operation')] as [string, () => string]] : [])]))
            const both = [...(gate === 'from' ? [] : [send]), ...(gate === 'to' ? [] : [receive])]
            return chance(0.1) ? both.reverse() : both
          }
          case 'use':
            return [reference(typed('fragment', 'InteractionUse', [own('use'), ...name(0.5), ...(chance(0.6) ? [['covered', lifelines.filter(() => chance(0.6)).join(' ')] as [string, string]] : [])], chance(0.4) ? [node('actualGate', [['xmi:type', 'uml:Gate'], own('gate'), ['name', pick(random, ['in', 'out', 'g'])]])] : []), 'refersTo', to('interaction'))]
          case 'combined':
            if (depth > 2) return []
            return [typed('fragment', 'CombinedFragment', [own('fragment'), ...(chance(0.85) ? [['interactionOperator', odd(0.1) ? 'maybe' : pick(random, ['alt', 'opt', 'loop', 'par', 'break', 'critical', 'neg', 'assert', 'strict', 'ignore', 'consider'])] as [string, string]] : []), ...(chance(0.5) ? [['covered', lifelines.join(' ')] as [string, string]] : [])], Array.from({ length: odd(0.1) ? 0 : 1 + some(1) }, () => typed('operand', 'InteractionOperand', [own('value')], [...(chance(0.6) ? [typed('guard', 'InteractionConstraint', [own('value')], [value('specification')])] : []), ...fragments(depth + 1)])))]
          case 'invariant':
            return [typed('fragment', 'StateInvariant', [own('timed'), ...name(0.3), ...covered()], chance(0.85) ? [node('invariant', [['xmi:type', 'uml:Constraint'], own('value'), ...(chance(0.3) && (ids.state ?? []).length > 0 ? [['constrainedElement', pick(random, ids.state!)] as [string, string]] : [])], chance(0.8) ? [value('specification')] : [])] : [])]
          case 'occurrence':
            return [typed('fragment', 'OccurrenceSpecification', [own('timed'), ...covered()])]
          default:
            return [typed('fragment', pick(random, ['Continuation', 'PartDecomposition', 'ActionExecutionSpecification', 'BehaviorExecutionSpecification']), [own('fragment'), ...covered()])]
        }
      })
    if (chance(0.9)) children.push(...fragments(0))
    children.push(...messages)
    for (let n = some(3); n > 0; n--) {
      if (chance(0.5)) continue
      const said = pick(random, ['TimeConstraint', 'TimeConstraint', 'DurationConstraint'])
      const [one, other] = [to('expression'), to('expression')]
      const bound: Made['attributes'] = chance(0.5) ? ((same) => [['min', () => same()], ['max', () => same()]])(((picked?: string) => () => (picked ??= one()))()) : [['min', one], ['max', other]]
      children.push(node('ownedRule', [['xmi:type', `uml:${said}`], own('value'), ...name(0.3), ['constrainedElement', many(said === 'TimeConstraint' ? 1 : 2, 'timed', 'occurrence')]], chance(0.95) ? [node('specification', [['xmi:type', 'uml:TimeInterval'], own('value'), ...bound.filter(() => chance(0.92))])] : []))
    }
    return children
  }
  const element = (tag: string, depth: number, given?: string): Made => {
    const type = given ?? pick(random, TYPES)
    const made = (kinds: string[], children: Made[] = [], more: Made['attributes'] = []): Made => node(tag, [...(odd(0.02) ? [] : [['xmi:type', `uml:${type}`] as [string, string]]), ...(odd(0.02) ? [] : [id(...(kinds as [string]))]), ...name(), ...visibility(), ...more], children)
    switch (type) {
      case 'Package': case 'Model': case 'Collaboration': case 'Profile': {
        const children = Array.from({ length: depth > 3 ? 0 : some(4) }, () => element('packagedElement', depth + 1))
        if (chance(0.15)) children.push(client('packageImport', 'PackageImport', 'importedPackage', 'package'))
        if (chance(0.1)) children.push(client('packageMerge', 'PackageMerge', 'mergedPackage', 'package'))
        if (chance(0.15)) children.push(comment('package'))
        return made(['package', 'class'], children)
      }
      case 'StateMachine': return made(['machine'], Array.from({ length: 1 + some(1) }, () => region(0)))
      case 'Activity': return made(['activity'], activity(depth))
      case 'Interaction': return made(['interaction'], interaction())
      case 'Association': case 'CommunicationPath': {
        const ends = Array.from({ length: odd(0.1) ? some(3) : 2 }, (_, at): Made => reference(typed('ownedEnd', 'Property', [id(at === 0 ? 'src' : 'dst'), ...name(0.4), ...(chance(0.3) ? [['aggregation', pick(random, ['none', 'shared', 'composite'])] as [string, string]] : [])], bounds()), 'type', to('class')))
        const refs = ends.map((end) => end.attributes.find(([one]) => one === 'xmi:id')![1] as string)
        if (flavour === 'ea') refs.reverse()
        const line = made(['line', 'association'], [...ends, ...(chance(0.2) ? [rule([])] : [])], [...(chance(0.6) ? [['memberEnd', refs.join(' ')] as [string, string]] : []), ...(chance(0.3) ? [['navigableOwnedEnd', refs[0] ?? ''] as [string, string]] : [])])
        if (!line.attributes.some(([one]) => one === 'memberEnd')) line.children.unshift(...refs.map((ref) => node('memberEnd', [['xmi:idref', ref]])))
        return line
      }
      case 'Dependency': case 'Usage': case 'Abstraction': case 'Realization': case 'InterfaceRealization':
        return reference(reference(made(['line'], chance(0.1) ? [rule(['line'])] : []), 'client', to('class', 'package')), 'supplier', to('class', 'package', 'provided', 'required'))
      case 'Deployment': return reference(reference(made(['line']), 'client', to('class')), chance(0.5) ? 'deployedArtifact' : 'supplier', to('class'))
      case 'Manifestation': return reference(reference(made(['line']), 'client', to('class')), chance(0.5) ? 'utilizedElement' : 'supplier', to('class'))
      case 'Extension': return made(['line'], [reference(typed('ownedEnd', 'ExtensionEnd', [id('value')]), 'type', to('stereotype'))], [['memberEnd', to('property', 'value')]])
      case 'UseCase': return made(['class', 'useCase'], [
        ...(chance(0.3) ? [client('include', 'Include', 'addition', 'useCase')] : []),
        ...(chance(0.3) ? [((one) => (one.attributes.push(['extensionLocation', to('extensionPoint')]), one))(client('extend', 'Extend', 'extendedCase', 'useCase'))] : []),
        ...(chance(0.3) ? [typed('extensionPoint', 'ExtensionPoint', [id('extensionPoint'), ...name()])] : []),
        ...classLike(depth + 1, type).slice(0, 2),
      ])
      case 'InstanceSpecification': {
        const link = chance(0.3)
        const slots = Array.from({ length: link ? 2 : some(2) }, () => typed('slot', 'Slot', [id('value'), ...(link ? [] : [['definingFeature', to('property')] as [string, () => string]])], [link ? node('value', [['xmi:type', 'uml:InstanceValue'], id('value'), ['instance', to('instance')]]) : value('value')]))
        return reference(made(link ? ['line'] : ['instance', 'class'], slots), 'classifier', to(link ? 'association' : 'class'))
      }
      case 'TimeExpression': case 'Duration': return made(['expression'], chance(0.9) ? [value('expr')] : [], chance(0.2) ? [['value', '4']] : [])
      case 'SignalEvent': case 'Signal': return made(['event'])
      case 'Constraint': return { ...rule(['class', 'line']), tag }
      case 'Comment': return { ...comment('class'), tag }
      case 'Stereotype': return made(['stereotype'], [typed('ownedAttribute', 'Property', [id('property'), ['name', pick(random, ['base_Class', 'base_Element', 'size'])], ['association', to('line')]], [node('type', [['href', 'http://www.omg.org/spec/UML/20131001/UML.xmi#Class']])])])
      default: return made(CLASSIFIERS.includes(type) ? ['class', ...(['Class', 'Component', 'Interface'].includes(type) ? ['class'] : [])] : ['odd'], classLike(depth, type), flags('isAbstract'))
    }
  }

  const spaces = {
    ea: ['http://schema.omg.org/spec/XMI/2.1', 'http://schema.omg.org/spec/UML/2.1'],
    eclipse: ['http://www.omg.org/spec/XMI/20131001', 'http://www.eclipse.org/uml2/5.0.0/UML'],
    cameo: ['http://www.omg.org/spec/XMI/20131001', 'http://www.omg.org/spec/UML/20131001'],
    plain: ['http://www.omg.org/spec/XMI/20110701', pick(random, ['http://www.omg.org/spec/UML/20110701', 'http://www.omg.org/spec/UML/20110701/'])],
  }[flavour] as [string, string]
  const rootType = chance(0.08) ? 'Profile' : chance(0.1) ? 'Package' : 'Model'
  const only = chance(0.35) ? pick(random, ['Interaction', 'Interaction', 'Interaction', 'StateMachine', 'Activity'] as const) : undefined
  const parts = Array.from({ length: 1 + some(rootType === 'Profile' ? 5 : 7) }, () => element('packagedElement', 1, only ?? (rootType === 'Profile' && chance(0.6) ? pick(random, ['Stereotype', 'Extension', 'Package']) : undefined)))
  if (chance(0.2)) parts.push(comment('class', 'state', 'node'))
  if (chance(0.15)) parts.push({ ...rule(['line', 'class']), tag: pick(random, ['ownedRule', 'packagedElement']) })
  if (flavour === 'ea' && !only && chance(0.4)) parts.push(element('packagedElement', 1, 'Class'))
  const model = node(`uml:${rootType}`, [...(flavour !== 'plain' || chance(0.5) ? [['xmi:type', `uml:${rootType}`] as [string, string]] : []), ...(chance(0.8) ? [id('model')] : []), ...name()], flavour === 'ea' && !only ? [node('packagedElement', [['xmi:type', 'uml:Package'], id('package'), ...name()], parts)] : parts)
  const shown = ['class', 'class', 'package', 'node', 'vertex', 'comment', 'interaction', 'instance', 'rule', 'port', 'role']
  const beside: Made[] = []
  if (chance(flavour === 'cameo' ? 0.8 : 0.1)) {
    const shape = (depth: number): Made => node('ownedElement', [['xmi:type', odd(0.1) ? 'umldi:UMLEdge' : 'umldi:UMLShape'], id('shape'), ...(chance(0.95) ? [['modelElement', to(...shown)] as [string, () => string]] : [])], [...(chance(0.95) ? [node('bounds', [['xmi:type', 'dc:Bounds'], ...['x', 'y', 'width', 'height'].filter(() => chance(0.95)).map((one): [string, string] => [one, odd(0.1) ? pick(random, NUMBERS) : String(some(900))])])] : []), ...(depth < 2 && chance(0.4) ? [shape(depth + 1)] : [])])
    for (let n = 1 + some(1); n > 0; n--) beside.push(node(pick(random, ['umldi:UMLClassDiagram', 'umldi:UMLInteractionDiagram', 'umldi:UMLStateMachineDiagram']), [id('shape'), ['modelElement', to('interaction', 'model')], ...(chance(0.3) ? [['kind', pick(random, ['timing', 'overview', 'sequence'])] as [string, string]] : [])], Array.from({ length: some(8) }, () => shape(0))))
    if (chance(0.4)) beside.push(node('umldi:UMLStyle', [['xmi:type', 'umldi:UMLStyle'], id('shape'), ...(chance(0.7) ? [['fontName', 'Arial'] as [string, string]] : []), ...(chance(0.5) ? [['fontSize', '11'] as [string, string]] : [])]))
  }
  if (chance(0.5)) for (let n = 1 + some(3); n > 0; n--) beside.push(node(`p:${pick(random, ['entity', 'table', 'Entity', 'service', 'constructor', '_x'])}`, [...(chance(0.8) ? [id('value')] : []), [pick(random, ['base_Class', 'base_Element', 'base_State', 'base_Package']), to('class', 'state', 'package', 'node')], ...['size', 'owner', '1', 'p:x'].filter(() => chance(0.2)).map((one): [string, string] => [one === '1' ? '_1' : one, pick(random, NAMES)])]))
  if (chance(flavour === 'ea' ? 0.85 : 0.05)) {
    const style = (...keys: string[]) => keys.filter(() => chance(0.5)).map((key) => `${key}=${chance(0.9) ? pick(random, COLOURS) : '3'}`).join(';') + pick(random, ['', ';', ';;=3;', '; Mode = 3 ;'])
    const geometry = () => `${['Left', 'Top', 'Right', 'Bottom'].filter(() => chance(0.97)).map((key) => `${key}=${odd(0.1) ? pick(random, NUMBERS) : `${key === 'Top' || key === 'Bottom' ? pick(random, ['', '', '-']) : ''}${some(900)}`}`).join(';')};`
    const elements = Array.from({ length: some(6) }, () => node('element', [['xmi:idref', to('class', 'node', 'vertex', 'line')], ['xmi:type', chance(0.08) ? 'uml:MessageEndpoint' : 'uml:Class']], chance(0.7) ? [node('style', [['appearance', style('BackColor', 'BorderColor', 'BorderWidth', 'FontColor')]])] : []))
    const connectors = Array.from({ length: some(4) }, () => node('connector', [['xmi:idref', to('line')]], chance(0.8) ? [node('appearance', [['linecolor', pick(random, COLOURS)], ['linewidth', pick(random, ['0', '1', '2', '3', '-1', 'x'])]])] : []))
    const diagram = () => node('diagram', [id('shape')], [node('properties', [['name', 'x'], ['type', 'Logical']]), node('elements', [], Array.from({ length: some(8) }, () => node('element', [...(chance(0.95) ? [['geometry', chance(0.8) ? geometry() : style('Mode', 'EOID')] as [string, string]] : []), ...(chance(0.97) ? [['subject', to(...shown, 'line')] as [string, () => string]] : []), ...(chance(0.7) ? [['style', style('BCol', 'BFol', 'LCol', 'LWth', 'Color', 'LWidth')] as [string, string]] : [])])))])
    beside.push(node('xmi:Extension', [['extender', odd(0.05) ? 'Other' : 'Enterprise Architect']], [node('elements', [], elements), ...(chance(0.7) ? [node('connectors', [], connectors)] : []), node('diagrams', [], Array.from({ length: 1 + some(1) }, diagram))]))
  }
  const documentation = flavour === 'ea' ? [node('xmi:Documentation', [['exporter', 'Enterprise Architect'], ['exporterVersion', '6.5']])] : flavour === 'cameo' ? [node('xmi:Documentation', [], [node('xmi:exporter', [], [], pick(random, ['MagicDraw Clean XMI Exporter', 'Cameo Systems Modeler']))])] : chance(0.3) ? [node('xmi:Documentation', [['exporter', pick(random, ['Tool X', ' ', 'magicdraw', 'Visual Paradigm '])]])] : []

  const print = (made: Made): string => {
    const attributes = made.attributes.map(([key, said]) => ` ${key}="${typeof said === 'string' ? said : said()}"`)
    // An attribute twice is no XML: the first counts here.
    const seen = new Set<string>()
    const once = attributes.filter((one) => ((key) => !seen.has(key) && seen.add(key) !== undefined)(one.slice(1, one.indexOf('='))))
    const inside = (made.text ?? '') + made.children.map(print).join('')
    return inside === '' ? `<${made.tag}${once.join('')}/>` : `<${made.tag}${once.join('')}>${inside}</${made.tag}>`
  }
  const declared: Made['attributes'] = [['xmlns:xmi', spaces[0]], ['xmlns:uml', spaces[1]], ['xmlns:umldi', `${spaces[1]}/UMLDI`], ['xmlns:dc', 'http://www.omg.org/spec/DD/20131001/DC'], ['xmlns:p', pick(random, ['http://p/1.0', 'urn:p'])]]
  const alone = flavour === 'eclipse' && beside.length === 0
  const version: Made['attributes'] = chance(0.4) ? [['xmi:version', pick(random, ['20131001', '2.1', '2.5.1'])]] : []
  const root = alone ? { ...model, attributes: [...declared, ...version, ...model.attributes] } : node('xmi:XMI', [...declared, ...version], [...documentation, model, ...beside])
  return `${pick(random, ['<?xml version="1.0" encoding="UTF-8"?>\n', '<?xml version="1.0" encoding="windows-1252"?>', ''])}${print(root)}`
}

/** What an attribute of XMI may be made to say. */
const SAID = [...VALUES, ...NUMBERS, ...NAMES, ...HOW, ...KINDS, ...TYPES.map((type) => `uml:${type}`), ...NODES.map((type) => `uml:${type}`), 'uml:toString', 'uml:__proto__', 'uml:Action', 'uml:', 'uml', 'none', 'nameOnly', 'types', 'partType', 'boundary', 'enclosing', 'value', 'source', 'target', 'shared', 'composite', 'return', 'stickyNote', 'queue', 'person', 'yellow', 'red', 'dashed', 'umlClass', 'umlTiming', 'umlSequence', 'umlPartition', 'context', 'container', 'component', 'component x', 'primary', 'drillgram-interaction', 'drillgram-referred-x', 'x.to.y', 'x.to.x.2', '1..*', '0..1', '2..1', 'http://www.omg.org/spec/UML/20131001', 'urn:x', 'a b c', 'a  b'] as const
/** What some attributes say, right and wrong. */
const RIGHT: Record<string, readonly string[]> = {
  kind: [...KINDS, 'initial', 'assembly', 'delegation', 'timing', 'person', 'box', 'softwareSystem', 'container'],
  metaclass: ['Class', 'State', 'Port', 'Constraint', 'Metaclass', 'Stereotype', 'Profile', 'Link', 'Interaction', 'InteractionUse', 'Property', 'Pseudostate', 'Nope'],
  shape: ['table', 'queue', 'database', 'stickyNote', 'rect', 'nope'],
  fill: ['yellow', 'red', 'blue', 'green', 'nope'],
  colour: ['red', 'blue', 'grey', 'nope'],
  line: ['dashed', 'dotted', 'thick', 'solid', 'nope'],
  notation: ['c4', 'umlClass', 'umlState', 'umlActivity', 'umlSequence', 'umlTiming', 'sysml', 'nope'],
  level: ['context', 'container', 'component', 'landscape', 'nope'],
  style: ['umlPartition', 'umlInterruptibleRegion', 'dashed', 'nope'],
  uml: ['none', 'nope'],
  role: ['boundary', 'enclosing', 'nameOnly', 'partType', 'types'],
  key: ['primary', 'foreign', 'unique', 'nope'],
  external: ['true', 'false'],
  aggregation: ['shared', 'composite', 'none'],
  navigable: ['true', 'false', 'x'],
  visibility: ['public', 'private', 'protected', 'package', 'nope'],
  direction: ['in', 'out', 'inout', 'return', 'nope'],
  messageSort: ['synchCall', 'asynchCall', 'asynchSignal', 'reply', 'createMessage', 'deleteMessage', 'nope'],
  interactionOperator: ['alt', 'opt', 'loop', 'par', 'ref', 'nope'],
  instances: ['3', '1..*', 'x'.repeat(50), ' '],
  value: VALUES,
  timeline: ['value', 'state'],
  at: NUMBERS,
}
const ATTRIBUTES = ['name', 'xmi:id', 'xmi:type', 'xmi:idref', 'href', 'type', 'kind', 'value', 'body', 'aggregation', 'association', 'visibility', 'isAbstract', 'isStatic', 'direction', 'memberEnd', 'navigableOwnedEnd', 'guard', 'behavior', 'constrainedElement', 'covered', 'message', 'refersTo', 'represents', 'sendEvent', 'receiveEvent', 'messageSort', 'interactionOperator', 'inside', 'attachedTo', 'members', 'role', 'uml', 'metaclass', 'shape', 'fill', 'external', 'colour', 'line', 'label', 'notation', 'level', 'elements', 'relationships', 'version', 'multiplicity', 'navigable', 'classifier', 'applied', 'specification', 'interaction', 'interrupting', 'extensionPoint', 'trigger', 'effect', 'operation', 'connection', 'at', 'gateLifeline', 'id', 'text', 'timeline', 'lifeline', 'state', 'from', 'to', 'style', 'parent', 'technology', 'instances', 'min', 'max', 'key', 'feature', 'way', 'base_Element', 'base_Class', 'region', 'modelElement', 'subject', 'geometry', 'partWithPort', 'instance', 'definingFeature', 'annotatedElement', 'URI', 'extender', 'exporter'] as const

/** Where an element ends that starts at `from`, by its tags. */
function endOf(text: string, from: number): number {
  let depth = 0
  const tags = /<(\/?)[^<>!?][^<>]*?(\/?)>/g
  tags.lastIndex = from
  for (let found = tags.exec(text); found; found = tags.exec(text)) {
    if (found[2] === '') depth += found[1] === '' ? 1 : -1
    if (depth <= 0) return tags.lastIndex
  }
  return text.length
}

/** A file of XMI changed in one to three places, still XML mostly: an attribute's value, name or place, an element gone, doubled, moved or renamed. */
export function changedXmi(random: Random, given: string, other: string): string {
  let text = given
  for (let n = 1 + Math.floor(random() * 3); n > 0; n--) {
    const attributes = [...text.matchAll(/ ([\w:.-]+)="([^"]*)"/g)]
    const elements = [...text.matchAll(/<[A-Za-z_][^<>]*>/g)]
    if (attributes.length === 0 || elements.length < 2) return text
    const one = pick(random, attributes)
    const [name, value] = [one[1]!, one[2]!]
    const at = one.index
    const said = (to: string) => (text = `${text.slice(0, at)}${to}${text.slice(at + one[0].length)}`)
    const element = elements[1 + Math.floor(random() * (elements.length - 1))]!
    const [start, end] = [element.index, endOf(text, element.index)]
    switch (Math.floor(random() * 13)) {
      case 0: case 1: case 2: {
        const same = attributes.filter((each) => each[1] === name)
        said(` ${name}="${pick(random, same)[2]}"`)
        break
      }
      case 3: case 4: said(` ${name}="${pick(random, RIGHT[name] && random() < 0.7 ? RIGHT[name] : SAID)}"`); break
      case 5: said(` ${name}="${pick(random, attributes)[2]}"`); break
      case 6: said(''); break
      case 7: said(` ${pick(random, ATTRIBUTES)}="${value}"`); break
      case 8: text = text.slice(0, start) + text.slice(end); break
      case 9: text = text.slice(0, end) + text.slice(start, end) + text.slice(end); break
      case 10: {
        const moved = text.slice(start, end)
        const left = text.slice(0, start) + text.slice(end)
        const into = [...left.matchAll(/<[A-Za-z_][^<>]*[^/<>]>/g)]
        if (into.length === 0) break
        const target = pick(random, into)
        const place = target.index + target[0].length
        text = left.slice(0, place) + moved + left.slice(place)
        break
      }
      case 11: {
        const tag = /^<([\w:.-]+)/.exec(element[0])![1]!
        const to = pick(random, ['packagedElement', 'ownedAttribute', 'node', 'fragment', 'ownedRule', 'ownedComment', 'drillgram', 'subvertex', 'operand', 'x', 'provided', 'body', 'value', 'uml:Model', 'xmi:Extension'])
        text = text.slice(0, start) + text.slice(start, end).replace(`<${tag}`, `<${to}`).replace(new RegExp(`</${tag.replace(/[.]/g, '\\.')}>$`), `</${to}>`) + text.slice(end)
        break
      }
      default: {
        const name = pick(random, ATTRIBUTES)
        const said = RIGHT[name] && random() < 0.6 ? pick(random, RIGHT[name]) : random() < 0.5 ? pick(random, SAID) : pick(random, [...other.matchAll(/="([^"]*)"/g)].map((each) => each[1]!).concat('x'))
        const tag = element[0]
        const space = / (?=[\w:.-]+=)/.exec(tag)?.index
        if (tag.includes(` ${name}="`)) break
        const place = start + (space ?? /[/>]/.exec(tag)!.index)
        text = `${text.slice(0, place)} ${name}="${said}"${text.slice(place)}`
      }
    }
  }
  return text
}
