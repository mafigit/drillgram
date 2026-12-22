// Seeded workspaces for the rules of the notations (#119, slice 4b): small enough that names meet
// (a type and a box, a slot and an attribute, a step of a chain and a part), with every metaclass,
// every relationship and the data the rules read, right and wrong, so that each rule has something
// to say and something to pass over. Written whole, not by events: a base a session opens on.
import { UML_METACLASSES, checkWorkspace, emptyWorkspace, hintKey } from '@drillgram/model'
import { CONNECTION_PARTS, UML_CONNECTION_METACLASSES, elementHas } from '../../../model/src/uml/model'
import { INTERCONNECTION_CONNECTION_PARTS } from '../../../model/src/sysml/interconnection'
import { asWritten } from '../../../model/src/sysml/inherited'
import { SYSML_CONNECTION_METACLASSES, SYSML_METACLASSES, sysmlElementHas } from '../../../model/src/sysml/model'
import type { Connection, ModelObject, View, Workspace } from '@drillgram/model'

type Random = () => number
const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
/** Some of a list, each now and then, in its order. */
const some = <T>(random: Random, list: readonly T[], odds: number): T[] => list.filter(() => random() < odds)
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index))

/** The names boxes, features and types share. */
export const NAMES = ['Engine', 'Vehicle', 'Order', 'Line', 'fuel', 'Fuel', 'FuelPort', 'fuelIn', 'Vehicles', 'Entity', 'Class', 'Component', 'Node', ' Class ', 'ISQ', 'IOrder', "it's", 'my fuel', 'Real', 'a.b', '42', '7', 'Ümlaut 𝒳'] as const
/** Names with their qualifiers, quotes and a conjugation; names of the standard library; names of nothing. */
const TYPES = [...NAMES, ...NAMES, 'Vehicles::Engine', "'Vehicles'::'my fuel'", "'it\\'s'", 'Vehicle::Engine::fuel', 'ISQ::MassValue', 'ISQBase::MassValue', 'MassValue', 'Integer', 'Quantities', 'nope', 'Nowhere::nope', '~FuelPort', 'E1', '::', ':', "''"] as const
export const MULTIPLICITIES = ['1', '*', '0..1', '1..*', '2..5', '5..2', '0', '0..0', '0..*', '2', 'x', '[1..2]', '[ 3 ]', '[ 1\n..2 ]', '1 .. 2', '123456789', '1234567890', '1...2', '..', '-1', '10..9', '9..10', '01..1', 'n', '0..n', '(2)', '1_', '½', '[1', '1..2..3', '2..', '99999999999999999999..100000000000000000000'] as const
const VALUES = ['1', '4.5', '+3', '-2', 'true', 'false', 'yes', '*', '**', 'null', '"Ann"', '1e3', '.5', '5.', '.', '1e', '1e+', '٣', ' 3 ', 'true '] as const
const PRIMITIVES = ['Integer', 'Real', 'Boolean', 'String', 'UnlimitedNatural', 'Order', undefined] as const
const UNMAPPED = ['import ISQ::*;', 'private import ISQBase::MassValue;', 'import SI::**;', 'import all Parts::Part;', 'import Real::*;', 'public  import\nVehicles::*;', 'comment about ISQ;', 'import ;', 'import all ;', 'import   ;', 'import  all  ;', 'importISQ::*;', 'import ISQ::*', 'import ISQ::* [ x ];', 'import ISQBase::nope;', 'protected import ISQ::nope { }', 'import Quantities :: nope ;', "import 'ISQ'::'MassValue';", 'import *;', 'publicimport ISQ::*;', '  import Time::*;  ', 'import all\tClocks::fuel;', 'import allISQ::*;'] as const
const ITEMS = ['Fuel', 'fuel : Fuel', 'fuel : Fuel[1]', "'my fuel' : 'my fuel'", 'Vehicles :: Fuel', 'Fuel = 3', 'a:b:c', 'Vehicles::Fuel', 'a : Vehicles::fuel [ 2 ]', 'nope', ': Fuel', 'fuel:>Fuel', '$x:Fuel', 'fuel::', 'Order [1][2]', "'it\\'s'", 'ISQ::MassValue', 'x : nope', 'Ümlaut', 'fuel:::Fuel', 'fuel : : Fuel', 'Fuel[1', 'Engine '] as const

/** The words of a workspace: few of them, so that what one box says is another's name. */
interface Words {
  names: readonly string[]
  types: readonly string[]
}
const ALL: Words = { names: NAMES, types: TYPES }
const wordsOf = (random: Random): Words => {
  if (random() < 0.2) return ALL
  const names = times(3 + Math.floor(random() * 4), () => pick(random, NAMES))
  return { names, types: [...names, ...names, ...names, ...times(5, () => pick(random, TYPES))] }
}

const chainOf = (random: Random, { names }: Words) => times(1 + Math.floor(random() * 4), () => { const name = pick(random, names); return random() < 0.2 ? `'${name}'` : random() < 0.1 ? `Vehicles::${name}` : name }).join('.')

/** What a workspace of UML or of SysML is about: its metaclasses and its relationships. */
interface Theme {
  boxes: readonly string[]
  lines: readonly string[]
}
const UML_THEMES: readonly Theme[] = [
  { boxes: ['UseCase', 'UseCase', 'UseCase', 'Actor', 'Actor', 'Component', 'Interface'], lines: ['Association', 'Association', 'Association', 'Generalization', 'Include', 'Extend'] },
  { boxes: ['Component', 'Component', 'Port', 'Port', 'Port', 'Property', 'Property', 'Interface', 'Class', 'Actor'], lines: ['Connector'] },
  { boxes: ['Class', 'Class', 'InstanceSpecification', 'InstanceSpecification', 'InstanceSpecification', 'DataType', 'Package'], lines: ['Link', 'Link', 'Link', 'Association', 'Association', 'Generalization', 'Generalization'] },
  { boxes: ['InitialNode', 'ActivityFinalNode', 'FlowFinalNode', 'ForkNode', 'JoinNode', 'MergeNode', 'DecisionNode', 'DecisionNode', 'Action', 'Action', 'InteractionUse'], lines: ['ControlFlow', 'ControlFlow', 'ObjectFlow', 'Dependency'] },
  { boxes: ['Profile', 'Stereotype', 'Stereotype', 'Metaclass', 'Metaclass', 'Class', 'Class', 'Component', 'Interface'], lines: ['Extension', 'Extension', 'Extension', 'ProfileApplication', 'ProfileApplication', 'Generalization'] },
]
const SYSML_THEMES: readonly Theme[] = [
  { boxes: ['PartDefinition', 'PartDefinition', 'PartDefinition', 'PartUsage', 'PartUsage', 'PartUsage', 'PortDefinition', 'PortUsage', 'Package'], lines: ['Specialization', 'Subsetting', 'Redefinition', 'Redefinition', 'Redefinition', 'FeatureTyping', 'FeatureMembership'] },
  { boxes: ['PartDefinition', 'PartUsage', 'PartUsage', 'PartUsage', 'PortUsage', 'PortUsage', 'PortUsage', 'PortDefinition', 'PortDefinition', 'ItemUsage', 'ItemUsage', 'ItemDefinition', 'FlowDefinition', 'Package'], lines: ['ConnectionUsage', 'ConnectionUsage', 'ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage', 'FlowUsage', 'FlowUsage', 'SuccessionFlowUsage', 'Specialization', 'FeatureTyping', 'FeatureMembership'] },
]

/** Metaclasses the rules look at, more often than the others. */
const UML_WANTED = ['Class', 'Class', 'Class', 'Interface', 'Component', 'Node', 'Port', 'Port', 'Property', 'UseCase', 'UseCase', 'Actor', 'Actor', 'InstanceSpecification', 'InstanceSpecification', 'InstanceSpecification', 'Stereotype', 'Stereotype', 'Metaclass', 'Metaclass', 'Profile', 'InteractionUse', 'Interaction', 'InitialNode', 'ActivityFinalNode', 'FlowFinalNode', 'ForkNode', 'JoinNode', 'MergeNode', 'DecisionNode', 'DecisionNode', 'Action', 'Package', 'DataType'] as const
const UML_LINES_WANTED = ['Association', 'Association', 'Association', 'Generalization', 'Generalization', 'Generalization', 'Connector', 'Connector', 'Link', 'Link', 'ControlFlow', 'ControlFlow', 'ObjectFlow', 'Include', 'Extend', 'Extension', 'Extension', 'ProfileApplication', 'ProfileApplication'] as const
const SYSML_WANTED = ['PartDefinition', 'PartDefinition', 'PartDefinition', 'PartUsage', 'PartUsage', 'PartUsage', 'PortDefinition', 'PortDefinition', 'PortUsage', 'PortUsage', 'ItemDefinition', 'ItemUsage', 'AttributeUsage', 'AttributeDefinition', 'Package', 'FlowDefinition', 'ActionUsage', 'ActionDefinition', 'PerformActionUsage', 'PerformActionUsage', 'StateUsage', 'RequirementUsage', 'UseCaseUsage', 'UseCaseDefinition', 'ActorUsage', 'AnalysisCaseUsage', 'VerificationCaseUsage'] as const
const SYSML_LINES_WANTED = ['Specialization', 'Specialization', 'Subsetting', 'Redefinition', 'Redefinition', 'FeatureTyping', 'FeatureTyping', 'FeatureMembership', 'FeatureMembership', 'ConnectionUsage', 'ConnectionUsage', 'InterfaceUsage', 'BindingConnectorAsUsage', 'FlowUsage', 'FlowUsage', 'SuccessionFlowUsage', 'Satisfy', 'Verify', 'Derivation', 'Include', 'Transition', 'Succession'] as const

/** What a box is in UML, each part its metaclass has now and then. */
export function umlWorld(random: Random, constraints: boolean, words: Words = ALL, theme?: Theme): Record<string, unknown> {
  const metaclass = constraints && random() < 0.15 ? 'Constraint' : random() < 0.88 ? (pick(random, theme?.boxes ?? UML_WANTED) as (typeof UML_WANTED)[number]) : pick(random, UML_METACLASSES.filter((one) => one !== 'Constraint'))
  const uml: Record<string, unknown> = { metaclass }
  const attribute = (tags: boolean) => ({ name: pick(random, tags ? ['table', 'rows', '7', '2'] : ['age', 'total', 'fuel']), ...(random() < 0.8 && { type: pick(random, PRIMITIVES) }), ...(random() < 0.3 && { multiplicity: pick(random, MULTIPLICITIES) }), ...(random() < 0.2 && { isStatic: true }), ...(random() < 0.2 && { isReadOnly: true }) })
  const parameter = () => ({ name: pick(random, ['a', 'b']), ...(random() < 0.4 && { type: pick(random, ['Order', 'Integer']) }), ...(random() < 0.3 && { direction: pick(random, ['in', 'out']) }), ...(random() < 0.2 && { multiplicity: pick(random, MULTIPLICITIES) }) })
  const parts: Record<string, () => unknown> = {
    kind: () => 'choice',
    isAbstract: () => true,
    attributes: () => times(1 + Math.floor(random() * 4), () => attribute(metaclass === 'Stereotype')),
    operations: () => times(1 + Math.floor(random() * 3), () => ({ name: pick(random, ['pay', 'ship']), ...(random() < 0.4 && { isAbstract: true }), ...(random() < 0.6 && { parameters: times(Math.floor(random() * 3), parameter) }) })),
    literals: () => ['A', 'B'],
    classifier: () => pick(random, words.names),
    slots: () => times(1 + Math.floor(random() * 3), () => ({ feature: pick(random, ['age', 'total', 'fuel', 'nope']), ...(random() < 0.85 && { value: pick(random, VALUES) }) })),
    applied: () => true,
    type: () => pick(random, words.names),
    multiplicity: () => pick(random, MULTIPLICITIES),
    provided: () => some(random, [...new Set(words.names), 'Loose'], 0.3),
    required: () => some(random, [...new Set(words.names), 'Loose'], 0.3),
    interaction: () => pick(random, ['interaction-1', 'interaction-1', 'nope', 'constructor']),
    specification: () => 'inv: self.age >= 0',
  }
  // What any box of UML may say, and what its metaclass has besides.
  const any = ['isAbstract', 'attributes', 'operations', 'literals']
  for (const part of Object.keys(parts)) if ((any.includes(part) || elementHas(metaclass, part as Parameters<typeof elementHas>[1])) && random() < (any.includes(part) ? 0.4 : 0.6)) uml[part] = parts[part]!()
  if (random() < 0.35) {
    // Those of the words among them: a stereotype of that name, where the workspace has one.
    const stereotypes = some(random, [...new Set(['Entity', 'device', 'free', ' Entity ', 'constructor', ...words.names])], 0.35)
    if (stereotypes.length > 0) uml['stereotypes'] = stereotypes
    if (random() < 0.7) uml['taggedValues'] = Object.fromEntries(some(random, [...new Set(['Entity', 'device', ...words.names])], 0.7).map((name) => [name, Object.fromEntries(some(random, ['table', 'rows', '7', '2', 'nope'], 0.5).map((tag) => [tag, pick(random, VALUES)]))]))
  }
  return uml
}

/** What a relationship is in UML. */
export function umlLineWorld(random: Random, theme?: Theme): Record<string, unknown> {
  const metaclass = random() < 0.9 ? (pick(random, theme?.lines ?? UML_LINES_WANTED) as (typeof UML_LINES_WANTED)[number]) : pick(random, UML_CONNECTION_METACLASSES)
  const uml: Record<string, unknown> = { metaclass }
  const end = () => ({ ...(random() < 0.6 && { multiplicity: pick(random, MULTIPLICITIES) }), ...(random() < 0.4 && { aggregation: pick(random, ['composite', 'shared']) }), ...(random() < 0.2 && { role: 'r' }) })
  const parts: Record<string, () => unknown> = { source: end, target: end, guard: () => 'ok', kind: () => pick(random, ['assembly', 'delegation']), association: () => pick(random, ['owns', 'places', 'nope']) }
  for (const part of CONNECTION_PARTS[metaclass]) if (part in parts && random() < 0.65) uml[part] = parts[part]!()
  return uml
}

/** What a box is in SysML v2, each part its metaclass has now and then. */
export function sysmlWorld(random: Random, words: Words = ALL, theme?: Theme): Record<string, unknown> {
  const metaclass = random() < 0.9 ? (pick(random, theme?.boxes ?? SYSML_WANTED) as (typeof SYSML_WANTED)[number]) : pick(random, SYSML_METACLASSES)
  const sysml: Record<string, unknown> = { metaclass }
  const feature = () => ({ name: pick(random, ['mass', ...words.names]), ...(random() < 0.6 && { type: pick(random, words.types) }), ...(random() < 0.4 && { multiplicity: pick(random, MULTIPLICITIES) }) })
  const parts: Record<string, () => unknown> = {
    shortName: () => pick(random, ['E1', 'Fuel', 'v']),
    type: () => pick(random, words.types),
    multiplicity: () => pick(random, MULTIPLICITIES),
    isConjugated: () => true,
    attributes: () => times(1 + Math.floor(random() * 2), feature),
    ports: () => times(1 + Math.floor(random() * 2), feature),
    performs: () => pick(random, [...words.names, ...words.names, 'Vehicle.Engine', 'Engine . Order ', 'nope', 'ISQ::MassValue', "'my fuel'"]),
    subject: () => ({ name: pick(random, ['v', 'fuel']), ...(random() < 0.8 && { type: pick(random, words.types) }) }),
    unmapped: () => some(random, UNMAPPED, 0.12),
    origin: () => ({ source: pick(random, ['s1', 's1', 's2', 's9']), path: [0] }),
  }
  const often = ['type', 'performs', 'subject']
  for (const part of Object.keys(parts)) if (sysmlElementHas(metaclass, part as Parameters<typeof sysmlElementHas>[1]) && random() < (often.includes(part) ? 0.75 : 0.3)) sysml[part] = parts[part]!()
  return sysml
}

/** What a relationship is in SysML v2. */
export function sysmlLineWorld(random: Random, words: Words = ALL, theme?: Theme): Record<string, unknown> {
  const metaclass = random() < 0.92 ? (pick(random, theme?.lines ?? SYSML_LINES_WANTED) as (typeof SYSML_LINES_WANTED)[number]) : pick(random, SYSML_CONNECTION_METACLASSES)
  const sysml: Record<string, unknown> = { metaclass }
  const parts: Record<string, () => unknown> = {
    sourceChain: () => chainOf(random, words),
    targetChain: () => chainOf(random, words),
    type: () => pick(random, words.types),
    item: () => (random() < 0.6 ? pick(random, words.names) : pick(random, ITEMS)),
    flows: () => times(1 + Math.floor(random() * 2), () => ({ kind: random() < 0.7 ? 'flow' : 'message', ...(random() < 0.5 && { type: pick(random, words.types) }), ...(random() < 0.8 && { item: (random() < 0.6 ? pick(random, words.names) : pick(random, ITEMS)) }) })),
  }
  const own = (INTERCONNECTION_CONNECTION_PARTS as Record<string, readonly string[]>)[metaclass] ?? []
  for (const part of own) if (part in parts && random() < 0.6) sysml[part] = parts[part]!()
  return sysml
}

/**
 * Whether what owns a box runs round (a line of feature membership from a part to what it stands
 * in): the reference then never comes back from a type it looks for among the imports
 * (`libraryImportsOf`, sysml/hintParts.ts), so nothing may ask it about such a workspace.
 * The hints read the workspace as its texts say it, each line from the box of its own an inherited
 * one stands in, which may run round where the workspace itself does not.
 */
export const ownedRound = (ws: Workspace): boolean => [ws, asWritten(ws)].some(runsRound)

function runsRound(ws: Workspace): boolean {
  const owners = new Map<string, string[]>()
  const add = (id: string, owner: string) => owners.set(id, [...(owners.get(id) ?? []), owner])
  for (const o of ws.model.objects) if (o.parent !== undefined) add(o.id, o.parent)
  for (const c of ws.model.connections) if (c.sysml?.metaclass === 'FeatureMembership') add(c.to, c.from)
  return ws.model.objects.some((start) => {
    const seen = new Set<string>()
    for (const todo = [...(owners.get(start.id) ?? [])]; todo.length > 0; ) {
      const at = todo.pop()!
      if (at === start.id) return true
      if (!seen.has(at)) (seen.add(at), todo.push(...(owners.get(at) ?? [])))
    }
    return false
  })
}

/**
 * What chance alone seldom draws in UML: a profile whose stereotypes a box has (applied or not, with
 * a constraint now and then), an assembly of two ends that name interfaces, instances of a class
 * joined as an association joins their classes, and a decision with several ways out.
 */
function umlScene(random: Random, words: Words, constraints: boolean): { boxes: ModelObject[]; lines: object[] } {
  const boxes: ModelObject[] = []
  const lines: object[] = []
  const box = (id: string, name: string, uml: object, parent?: string) => boxes.push({ id, kind: 'box', name, uml, ...(parent !== undefined && { parent }) } as unknown as ModelObject)
  const line = (from: string, to: string, uml: object, label?: string) => lines.push({ id: `s${lines.length}`, from, to, uml, ...(label !== undefined && { label }) })
  const scene = pick(random, ['profile', 'profile', 'assembly', 'instances', 'decision'])
  if (scene === 'profile') {
    const name = pick(random, words.names)
    box('profile', pick(random, ['Profile', "Owner's"]), { metaclass: 'Profile', ...(random() < 0.3 && { applied: true }) })
    box('stereotype', name, { metaclass: 'Stereotype', ...(random() < 0.6 && { attributes: [{ name: 'rows', type: pick(random, PRIMITIVES) }, { name: '7', type: pick(random, PRIMITIVES) }] }) }, 'profile')
    box('extended', pick(random, ['Class', 'Class', ' Component ', 'Classifier', 'Nothing']), { metaclass: 'Metaclass' }, random() < 0.5 ? 'profile' : undefined)
    if (random() < 0.8) line('stereotype', 'extended', { metaclass: 'Extension' })
    box('around', 'Around', { metaclass: 'Package' })
    const tags = Object.fromEntries(some(random, ['rows', '7', 'nope'], 0.5).map((tag) => [tag, pick(random, VALUES)]))
    box('marked', 'Marked', { metaclass: pick(random, ['Class', 'Component', 'Actor']), stereotypes: [name], ...(random() < 0.7 && { taggedValues: { [name]: tags } }) }, random() < 0.6 ? 'around' : undefined)
    if (random() < 0.3) line(pick(random, ['around', 'marked']), 'profile', { metaclass: 'ProfileApplication' })
    if (constraints && random() < 0.6) box('rule', 'rule', { metaclass: 'Constraint', ...(random() < 0.8 && { specification: 'inv: self.rows > 0' }) }, 'stereotype')
  } else if (scene === 'assembly') {
    const end = () => pick(random, ['Component', 'Component', 'Port', 'Property', 'Class'])
    const interfaces = () => some(random, ['IOrder', 'IPay', 'IShip'], 0.4)
    box('needs', 'Needs', { metaclass: end(), required: interfaces() })
    box('gives', 'Gives', { metaclass: end(), provided: interfaces() })
    line('needs', 'gives', { metaclass: 'Connector', ...(random() < 0.85 && { kind: 'assembly' }) }, pick(random, [undefined, 'orders']))
  } else if (scene === 'instances') {
    const attribute = () => ({ name: pick(random, ['age', 'total']), type: pick(random, PRIMITIVES) })
    box('A', 'A', { metaclass: 'Class', attributes: times(2, attribute) })
    box('B', 'B', { metaclass: 'Class', attributes: times(1, attribute) })
    if (random() < 0.8) line('A', 'B', { metaclass: 'Association' }, pick(random, ['owns', ' owns ', undefined]))
    for (const id of ['one', 'two']) box(id, id, { metaclass: 'InstanceSpecification', classifier: pick(random, ['A', 'B', 'B ', 'C']), slots: times(2, () => ({ feature: pick(random, ['age', 'total', 'nope']), value: pick(random, VALUES) })) })
    line('one', 'two', { metaclass: 'Link', ...(random() < 0.7 && { association: pick(random, ['owns', 'places']) }) })
  } else {
    box('choice', pick(random, ['', 'paid?']), { metaclass: 'DecisionNode' })
    for (let index = 0; index < 3; index++) {
      box(`way${index}`, `way ${index}`, { metaclass: 'Action' })
      line('choice', `way${index}`, { metaclass: pick(random, ['ControlFlow', 'ObjectFlow', 'Dependency']), ...(random() < 0.35 && { guard: pick(random, ['ok', 'else']) }) })
    }
  }
  return { boxes, lines }
}

const C4 = ['person', 'softwareSystem', 'softwareSystem', 'container', 'container', 'component', 'infrastructureNode', 'deploymentNode'] as const

/** A workspace of one notation or of several; `constraints`: with OCL now and then, which the core does not check yet. */
export function worldOf(random: Random, constraints = false): Workspace {
  const flavour = pick(random, ['c4', 'uml', 'uml', 'sysml', 'sysml', 'mixed'] as const)
  const words = wordsOf(random)
  const [umlTheme, sysmlTheme] = [UML_THEMES, SYSML_THEMES].map((themes) => (random() < 0.8 ? pick(random, themes) : undefined))
  const objects: ModelObject[] = []
  for (let index = 0; index < 2 + Math.floor(random() * 13); index++) {
    const what = flavour === 'mixed' ? pick(random, ['c4', 'uml', 'sysml', 'plain']) : random() < 0.9 ? flavour : 'plain'
    const name = pick(random, words.names)
    const parent = index > 0 && random() < 0.5 ? pick(random, objects).id : undefined
    const base = { id: random() < 0.1 ? String(100 - index) : `b${index}`, name, ...(parent !== undefined && { parent }) }
    const text = (said: string) => pick(random, [said, said, undefined, ' '])
    if (what === 'c4') objects.push({ ...base, kind: pick(random, C4), ...Object.fromEntries((['description', 'technology'] as const).map((key) => [key, text(key)] as const).filter(([, said]) => said !== undefined)) } as ModelObject)
    else if (what === 'uml') objects.push({ ...base, kind: 'box', uml: umlWorld(random, constraints, words, umlTheme) } as unknown as ModelObject)
    else if (what === 'sysml') objects.push({ ...base, kind: 'box', sysml: { ...sysmlWorld(random, words, sysmlTheme), ...(parent !== undefined && random() < 0.08 && { inherited: 'b0' }) } } as unknown as ModelObject)
    else objects.push({ ...base, kind: 'box' })
  }
  const connections: Connection[] = []
  for (let index = 0; index < Math.floor(random() * (objects.length * 2)); index++) {
    // Mostly between boxes of one notation, as an editor draws them.
    const from = pick(random, objects)
    const kin = objects.filter((o) => (o.uml === undefined) === (from.uml === undefined) && (o.sysml === undefined) === (from.sysml === undefined))
    const to = random() < 0.9 ? pick(random, kin) : pick(random, objects)
    const text = { ...(random() < 0.6 && { label: pick(random, ['owns', 'places', 'Pays', ' ']) }), ...(random() < 0.4 && { technology: pick(random, ['HTTPS', ' ']) }) }
    const line = { id: `c${index}`, from: from.id, to: to.id, ...text }
    if (from.uml && random() < 0.95) connections.push({ ...line, uml: umlLineWorld(random, umlTheme) } as unknown as Connection)
    else if (from.sysml && random() < 0.95) connections.push({ ...line, sysml: { ...sysmlLineWorld(random, words, sysmlTheme), ...(random() < 0.05 && { inherited: 'c0' }) } } as unknown as Connection)
    else connections.push(line)
  }
  if (flavour === 'uml' && random() < 0.5) {
    const scene = umlScene(random, words, constraints)
    objects.push(...scene.boxes)
    connections.push(...(scene.lines as Connection[]))
  }
  const placed = (ids: readonly string[]): View['positions'] => Object.fromEntries(ids.map((id, index) => [id, { x: (index % 5) * 300, y: Math.floor(index / 5) * 300 }]))
  const notation = () => (random() < 0.6 ? { notation: pick(random, flavour === 'uml' ? ['umlClass', 'umlUseCase', 'umlUseCase'] : ['c4', 'c4', 'umlUseCase', 'sysmlGeneral']) } : {}) as Pick<View, 'notation'>
  const lines = (ids: readonly string[]) => connections.filter((c) => ids.includes(c.from) && ids.includes(c.to) && random() < 0.8).map((c) => c.id)
  const undecided = (ids: readonly string[]) => (flavour !== 'c4' && random() < 0.4 ? { sysml: { metaclass: 'ViewUsage', undecided: some(random, [...ids, 'nobody'], 0.4).map((box) => ({ box, filter: '@Safety', why: 'no name Safety' })) } } : {})
  const view = (id: string, ids: readonly string[], rest: Partial<View>): View => ({ id, ...rest, positions: placed(ids), connections: lines(ids), ...notation() }) as View
  const top = objects.filter((o) => o.parent === undefined || random() < 0.2).map((o) => o.id)
  const empty = emptyWorkspace()
  const views: View[] = [{ ...empty.views[0]!, positions: placed(top), connections: lines(top), ...notation() } as View]
  for (const [index, scope] of some(random, objects, 0.35).entries()) {
    const ids = objects.filter((o) => o.id !== scope.id && (o.parent === scope.id || random() < 0.25)).map((o) => o.id)
    views.push(view(`v${index}`, ids, { scope: scope.id }))
  }
  if (random() < 0.7) {
    const scope = random() < 0.5 ? pick(random, objects).id : undefined
    const ids = some(random, objects, 0.6).map((o) => o.id)
    views.push({ ...view('added', ids, { name: 'Added', ...(scope !== undefined && { scope }) }), ...(undecided(ids) as Partial<View>) })
  }
  if (random() < 0.2) views.push({ ...view('flow', some(random, objects, 0.6).map((o) => o.id), { name: 'Checkout' }), flow: { steps: [] } })
  const ws = {
    ...empty,
    model: { objects, connections },
    views,
    ...(random() < 0.5 && { interactions: { 'interaction-1': { lifelines: [], fragments: [] } } }),
    ...(random() < 0.4 && { sysmlSources: [{ id: 's1', text: '', unmapped: some(random, UNMAPPED, 0.15) }, { id: 's2', text: '' }] }),
  } as Workspace
  // Rule sets switched off and hints ignored, those there are.
  if (random() < 0.75 || ownedRound(ws)) return ws
  const off = some(random, ['c4', 'uml', 'sysml', 'ocl', 'nope'], 0.15)
  const ignored = some(random, checkWorkspace(ws).map(hintKey), 0.3)
  return { ...ws, hints: { ...(off.length > 0 && { off }), ...(ignored.length > 0 && { ignored }) } }
}
