import { isSysmlToken, isTrivia, printSysml } from './cst'
import { parseSysml } from './document'
import type { SysmlChild, SysmlNode, SysmlToken } from './cst'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import { tableOf } from '../../own'

// The filters of SysML v2's views and imports evaluated (SysML 8/10): `expose Vehicle::**[@Safety];`
// and a view's `filter @Safety and (as Safety).isMandatory;` decide which of the elements it exposes
// are on the view. Based on OMG SysML 2.0; our own code, from KerML's grammar of expressions and the
// examples of SysML's clause on filtering.
//
// - A filter is evaluated on one element at a time: its metadata, the metadata usages in its body
//   (`@Safety { isMandatory = true; }`), its prefix metadata (`#Safety part p;`) and a `metadata …
//   about` it anywhere in the file, and its own metaclass (`SysML::PartUsage`), as SysML's reflection
//   gives it.
// - What it evaluates: a test of the element's metadata or metaclass with no first operand (`@T`,
//   `istype T`, `hastype T`), a cast (`as T`) and a feature of what it gives (`(as Safety).isMandatory`),
//   a feature of a metadata def named by its qualified name (`Safety::isMandatory`), literals,
//   `and`, `or`, `xor`, `implies`, `not`, `&`, `|`, comparisons and arithmetic of numbers. `@T` and
//   `istype T` are true for T or anything that specializes T, `hastype T` for T alone.
// - Anything else (a call, a test of another operand, a feature with no value) is undecided, with
//   the reason in words: the caller keeps the element and says so. Nothing is refused.

/** What a filter says of one element: kept or not, or undecided and why. */
export type SysmlFilterVerdict = { kept: boolean } | { undecided: string }

/** How a filter's names are found: the element a qualified name of the filter names, if any. */
export type SysmlFilterNames = (name: SysmlNode) => SysmlTextElement | undefined

/** A metadata annotation of an element, as a filter sees it. */
interface Metadata {
  /** The metadata def it is typed by, where the file has it. */
  type: SysmlTextElement | undefined
  /** Its type as written: `Safety`, `ModelingMetadata::Rationale`. */
  typeName: string
  /** The usage, for the values it sets; none for prefix metadata (`#Safety`). */
  usage: SysmlTextElement | undefined
}

type Value = boolean | number | string | null | { metadata: Metadata } | { metaclass: string }

class Undecided extends Error {}

// --- SysML's metaclasses, each with the ones it specializes directly (SysML 2.0, its abstract syntax).

const GENERAL: Readonly<Record<string, readonly string[]>> = tableOf({
  Namespace: ['Element'],
  Package: ['Namespace'],
  LibraryPackage: ['Package'],
  Type: ['Namespace'],
  Classifier: ['Type'],
  Feature: ['Type'],
  Definition: ['Classifier'],
  Usage: ['Feature'],
  ReferenceUsage: ['Usage'],
  AttributeUsage: ['Usage'],
  EnumerationUsage: ['AttributeUsage'],
  OccurrenceUsage: ['Usage'],
  EventOccurrenceUsage: ['OccurrenceUsage'],
  ItemUsage: ['OccurrenceUsage'],
  PartUsage: ['ItemUsage'],
  PortUsage: ['OccurrenceUsage'],
  ConnectorAsUsage: ['Usage'],
  BindingConnectorAsUsage: ['ConnectorAsUsage'],
  SuccessionAsUsage: ['ConnectorAsUsage'],
  ConnectionUsage: ['ConnectorAsUsage', 'PartUsage'],
  InterfaceUsage: ['ConnectionUsage'],
  AllocationUsage: ['ConnectionUsage'],
  ActionUsage: ['OccurrenceUsage'],
  FlowUsage: ['ConnectorAsUsage', 'ActionUsage'],
  SuccessionFlowUsage: ['FlowUsage'],
  PerformActionUsage: ['ActionUsage', 'EventOccurrenceUsage'],
  SendActionUsage: ['ActionUsage'],
  AcceptActionUsage: ['ActionUsage'],
  AssignmentActionUsage: ['ActionUsage'],
  TerminateActionUsage: ['ActionUsage'],
  IfActionUsage: ['ActionUsage'],
  ForLoopActionUsage: ['ActionUsage'],
  WhileLoopActionUsage: ['ActionUsage'],
  DecisionNode: ['ActionUsage'],
  MergeNode: ['ActionUsage'],
  ForkNode: ['ActionUsage'],
  JoinNode: ['ActionUsage'],
  StateUsage: ['ActionUsage'],
  ExhibitStateUsage: ['StateUsage', 'PerformActionUsage'],
  TransitionUsage: ['ActionUsage'],
  CalculationUsage: ['ActionUsage'],
  CaseUsage: ['CalculationUsage'],
  AnalysisCaseUsage: ['CaseUsage'],
  VerificationCaseUsage: ['CaseUsage'],
  UseCaseUsage: ['CaseUsage'],
  IncludeUseCaseUsage: ['UseCaseUsage', 'PerformActionUsage'],
  ConstraintUsage: ['OccurrenceUsage'],
  AssertConstraintUsage: ['ConstraintUsage'],
  RequirementUsage: ['ConstraintUsage'],
  SatisfyRequirementUsage: ['RequirementUsage', 'AssertConstraintUsage'],
  ConcernUsage: ['RequirementUsage'],
  ViewpointUsage: ['RequirementUsage'],
  ViewUsage: ['PartUsage'],
  RenderingUsage: ['PartUsage'],
  MetadataUsage: ['ItemUsage'],
  AttributeDefinition: ['Definition'],
  EnumerationDefinition: ['AttributeDefinition'],
  OccurrenceDefinition: ['Definition'],
  ItemDefinition: ['OccurrenceDefinition'],
  PartDefinition: ['ItemDefinition'],
  PortDefinition: ['OccurrenceDefinition'],
  ConnectionDefinition: ['PartDefinition'],
  InterfaceDefinition: ['ConnectionDefinition'],
  AllocationDefinition: ['ConnectionDefinition'],
  ActionDefinition: ['OccurrenceDefinition'],
  FlowDefinition: ['ActionDefinition'],
  StateDefinition: ['ActionDefinition'],
  CalculationDefinition: ['ActionDefinition'],
  CaseDefinition: ['CalculationDefinition'],
  AnalysisCaseDefinition: ['CaseDefinition'],
  VerificationCaseDefinition: ['CaseDefinition'],
  UseCaseDefinition: ['CaseDefinition'],
  ConstraintDefinition: ['OccurrenceDefinition'],
  RequirementDefinition: ['ConstraintDefinition'],
  ConcernDefinition: ['RequirementDefinition'],
  ViewpointDefinition: ['RequirementDefinition'],
  ViewDefinition: ['PartDefinition'],
  RenderingDefinition: ['PartDefinition'],
  MetadataDefinition: ['ItemDefinition'],
})

/** Whether a metaclass is SysML's or KerML's as a filter names it. */
const isMetaclassName = (name: string) => name === 'Element' || Object.hasOwn(GENERAL, name)

/** Whether a metaclass is `general` or specializes it. */
function specializesMetaclass(metaclass: string, general: string): boolean {
  if (metaclass === general) return true
  return (GENERAL[metaclass] ?? []).some((one) => specializesMetaclass(one, general))
}

// --- names.

const unquote = (name: string) => (/^'.*'$/s.test(name) ? name.slice(1, -1) : name)
/** The names of a qualified name as written, unquoted: `SysML::PartUsage` is `['SysML', 'PartUsage']`. */
const namesOf = (text: string) => text.split('::').map((name) => unquote(name.trim()))
const lastOf = (text: string) => namesOf(text).at(-1)!

/** What a qualified name of a filter means as a type: a metaclass of SysML, or an element of the file. */
function typeNamed(names: SysmlFilterNames, node: SysmlNode): { metaclass: string } | { element: SysmlTextElement | undefined; text: string } {
  const text = printSysml(node).trim()
  const element = names(node)
  if (element !== undefined) return { element, text }
  const parts = namesOf(text)
  const last = parts.at(-1)!
  // `SysML::PartUsage`, `KerML::Feature`, or a metaclass named alone.
  if (isMetaclassName(last) && (parts.length === 1 || ((parts[0] === 'SysML' || parts[0] === 'KerML') && parts.length === 2))) return { metaclass: last }
  return { element: undefined, text }
}

/** The definitions a definition specializes, it first, however far up; and their names as written where the file has no element for them. */
function generalsOf(document: SysmlTextDocument, definition: SysmlTextElement): { elements: Set<SysmlTextElement>; written: Set<string> } {
  const elements = new Set<SysmlTextElement>()
  const written = new Set<string>()
  const visit = (at: SysmlTextElement) => {
    if (elements.has(at)) return
    elements.add(at)
    for (const reference of at.references.filter((one) => one.role === 'specialization' || one.role === 'subsetting')) {
      const general = document.resolve(reference)
      if (general === undefined) written.add(lastOf(reference.text))
      else visit(general)
    }
  }
  visit(definition)
  return { elements, written }
}

// --- an element's metadata.

/** The metadata of an element: the metadata usages in its body and about it, its prefix metadata. */
function metadataOf(document: SysmlTextDocument, element: SysmlTextElement): Metadata[] {
  const found: Metadata[] = []
  const typed = (usage: SysmlTextElement): Metadata | undefined => {
    const typing = usage.references.find((reference) => reference.role === 'typing')
    return typing === undefined ? undefined : { type: document.resolve(typing), typeName: typing.text, usage }
  }
  for (const member of element.members) {
    if (member.metaclass !== 'MetadataUsage') continue
    const abouts = member.references.filter((reference) => reference.role === 'about')
    if (abouts.length > 0 && !abouts.some((reference) => document.resolve(reference) === element)) continue
    const one = typed(member)
    if (one !== undefined) found.push(one)
  }
  for (const reference of element.references.filter((one) => one.role === 'metadata')) found.push({ type: document.resolve(reference), typeName: reference.text, usage: undefined })
  for (const other of aboutIndex(document).get(element) ?? []) {
    if (other.owner === element) continue
    const one = typed(other)
    if (one !== undefined) found.push(one)
  }
  return found
}

const ABOUT = new WeakMap<SysmlTextDocument, Map<SysmlTextElement, SysmlTextElement[]>>()

/** The metadata usages of a file by the elements they are about (`metadata M about x;`), found once. */
function aboutIndex(document: SysmlTextDocument): Map<SysmlTextElement, SysmlTextElement[]> {
  let index = ABOUT.get(document)
  if (index !== undefined) return index
  index = new Map()
  for (const usage of document.all()) {
    if (usage.metaclass !== 'MetadataUsage') continue
    for (const reference of usage.references.filter((one) => one.role === 'about')) {
      const about = document.resolve(reference)
      if (about !== undefined) index.set(about, [...(index.get(about) ?? []), usage])
    }
  }
  ABOUT.set(document, index)
  return index
}

/** Whether a metadata annotation is of a type: that type, or (unless `exactly`) one that specializes it. */
function isOfType(document: SysmlTextDocument, metadata: Metadata, type: { element: SysmlTextElement | undefined; text: string }, exactly: boolean): boolean {
  if (metadata.type !== undefined && type.element !== undefined) {
    if (metadata.type === type.element) return true
    return !exactly && generalsOf(document, metadata.type).elements.has(type.element)
  }
  // A name the file does not have (the standard library's): by its last name as written.
  const wanted = lastOf(type.text)
  if (metadata.type === undefined) return lastOf(metadata.typeName) === wanted
  return !exactly && type.element === undefined && generalsOf(document, metadata.type).written.has(wanted)
}

// --- the evaluation.

const significant = (node: SysmlNode): SysmlChild[] => node.children.filter((child) => !(isSysmlToken(child) && isTrivia(child)))
const isToken = (child: SysmlChild | undefined, text?: string): child is SysmlToken => child !== undefined && isSysmlToken(child) && (text === undefined || child.text === text)
const said = (node: SysmlChild) => `'${printSysml(node).trim().replace(/\s+/g, ' ')}'`

class Evaluation {
  private metadata: Metadata[] | undefined
  constructor(
    private readonly document: SysmlTextDocument,
    private readonly element: SysmlTextElement,
    private readonly names: SysmlFilterNames,
  ) {}

  private get annotations(): Metadata[] {
    this.metadata ??= metadataOf(this.document, this.element)
    return this.metadata
  }

  value(node: SysmlNode): Value {
    const parts = significant(node)
    switch (node.kind) {
      case 'FilterCondition':
      case 'SequenceExpression': {
        const inner = parts.filter((part): part is SysmlNode => !isSysmlToken(part))
        if (inner.length !== 1 || parts.some((part) => isToken(part, ','))) throw new Undecided(`${said(node)} is a sequence, not one value`)
        return this.value(inner[0]!)
      }
      case 'LiteralExpression':
        return this.literal(node, parts)
      case 'ClassificationExpression':
        return this.classification(node, parts)
      case 'OperatorExpression':
        return this.operator(node, parts)
      case 'FeatureChainExpression':
        return this.featureOf(node, parts)
      case 'FeatureReferenceExpression':
        return this.featureNamed(node, parts)
      default:
        throw new Undecided(`${said(node)} is not evaluated by the app`)
    }
  }

  private literal(node: SysmlNode, parts: SysmlChild[]): Value {
    const token = parts.length === 1 && isSysmlToken(parts[0]!) ? parts[0] : undefined
    if (token === undefined) throw new Undecided(`${said(node)} is not evaluated by the app`)
    if (token.kind === 'integer' || token.kind === 'real') return Number(token.text)
    if (token.kind === 'string') return token.text.slice(1, -1).replace(/\\(.)/g, '$1')
    if (token.text === 'true' || token.text === 'false') return token.text === 'true'
    if (token.text === 'null') return null
    throw new Undecided(`${said(node)} is not evaluated by the app`)
  }

  /** `@T`, `istype T`, `hastype T`, `as T`, of the element itself (no first operand). */
  private classification(node: SysmlNode, parts: SysmlChild[]): Value {
    const [operator, type] = parts
    if (!isToken(operator) || type === undefined || isSysmlToken(type) || parts.length !== 2) throw new Undecided(`${said(node)} tests another operand than the element`)
    const named = typeNamed(this.names, type)
    const exactly = operator.text === 'hastype'
    if ('metaclass' in named) {
      if (operator.text === 'as') return specializesMetaclass(this.element.metaclass, named.metaclass) ? { metaclass: this.element.metaclass } : null
      if (!isMetaclassName(this.element.metaclass)) throw new Undecided(`the app does not know the metaclass ${this.element.metaclass}`)
      return exactly ? this.element.metaclass === named.metaclass : specializesMetaclass(this.element.metaclass, named.metaclass)
    }
    const matching = this.annotations.filter((metadata) => isOfType(this.document, metadata, named, exactly))
    if (operator.text === 'as') return matching[0] === undefined ? null : { metadata: matching[0] }
    return matching.length > 0
  }

  private operator(node: SysmlNode, parts: SysmlChild[]): Value {
    if (parts.length === 2 && isToken(parts[0])) {
      const operand = this.operand(parts[1]!)
      const op = parts[0].text
      if (op === 'not') return operand === null ? null : !this.truth(operand, parts[1]!)
      if (op === '-' || op === '+') return op === '-' ? -this.number(operand, parts[1]!) : this.number(operand, parts[1]!)
      throw new Undecided(`${said(node)} is not evaluated by the app`)
    }
    if (parts.length < 3 || parts.length % 2 === 0) throw new Undecided(`${said(node)} is not evaluated by the app`)
    // Left to right: `a or b or c`.
    let left: Value | Undecided = this.attempt(parts[0]!)
    for (let at = 1; at < parts.length; at += 2) {
      const op = parts[at]
      if (!isToken(op)) throw new Undecided(`${said(node)} is not evaluated by the app`)
      left = this.binary(op.text, left, parts[at + 1]!, parts[at - 1]!)
    }
    if (left instanceof Undecided) throw left
    return left
  }

  /** A value, or why it is undecided, for the logic of three values. */
  private attempt(part: SysmlChild): Value | Undecided {
    try {
      return this.operand(part)
    } catch (error) {
      if (error instanceof Undecided) return error
      throw error
    }
  }

  private operand(part: SysmlChild): Value {
    if (isSysmlToken(part)) throw new Undecided(`${said(part)} is not evaluated by the app`)
    return this.value(part)
  }

  private binary(op: string, left: Value | Undecided, rightPart: SysmlChild, leftPart: SysmlChild): Value | Undecided {
    if (op === 'and' || op === '&' || op === 'or' || op === '|' || op === 'implies') {
      const truth = (value: Value | Undecided, part: SysmlChild) => (value instanceof Undecided ? value : value === null ? false : this.truth(value, part))
      const a = truth(left, leftPart)
      // `and` and `or` decide without their right side where the left one does.
      if (op === 'and' || op === '&') {
        if (a === false) return false
        const b = truth(this.attempt(rightPart), rightPart)
        if (b === false) return false
        return a instanceof Undecided ? a : b
      }
      if (op === 'or' || op === '|') {
        if (a === true) return true
        const b = truth(this.attempt(rightPart), rightPart)
        if (b === true) return true
        return a instanceof Undecided ? a : b
      }
      if (a === false) return true
      const b = truth(this.attempt(rightPart), rightPart)
      if (b === true) return true
      return a instanceof Undecided ? a : b
    }
    if (left instanceof Undecided) return left
    const right = this.attempt(rightPart)
    if (right instanceof Undecided) return right
    if (op === 'xor') return this.truth(left, leftPart) !== this.truth(right, rightPart)
    if (op === '==' || op === '===') return same(left, right)
    if (op === '!=' || op === '!==') return !same(left, right)
    if (left === null || right === null) return null
    if (['<', '<=', '>', '>='].includes(op)) {
      const [a, b] = typeof left === 'string' && typeof right === 'string' ? [left, right] : [this.number(left, leftPart), this.number(right, rightPart)]
      return op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : a >= b
    }
    if (['+', '-', '*', '/', '%'].includes(op)) {
      if (op === '+' && typeof left === 'string' && typeof right === 'string') return left + right
      const [a, b] = [this.number(left, leftPart), this.number(right, rightPart)]
      return op === '+' ? a + b : op === '-' ? a - b : op === '*' ? a * b : op === '/' ? a / b : a % b
    }
    throw new Undecided(`the operator '${op}' is not evaluated by the app`)
  }

  /** `(as Safety).isMandatory`: a feature of the metadata a cast gives. */
  private featureOf(node: SysmlNode, parts: SysmlChild[]): Value {
    const [base, dot, feature] = parts
    if (base === undefined || !isToken(dot, '.') || feature === undefined || isSysmlToken(feature) || parts.length !== 3) throw new Undecided(`${said(node)} is not evaluated by the app`)
    const of = this.operand(base)
    if (of === null) return null
    if (typeof of !== 'object' || !('metadata' in of)) throw new Undecided(`${said(node)} names a feature of what is no metadata`)
    return this.valueOf(of.metadata, lastOf(printSysml(feature).trim()), node)
  }

  /** `Safety::isMandatory`: a feature of a metadata def, on the element's metadata of that def. */
  private featureNamed(node: SysmlNode, parts: SysmlChild[]): Value {
    const name = parts[0]
    if (name === undefined || isSysmlToken(name) || parts.length !== 1) throw new Undecided(`${said(node)} is not evaluated by the app`)
    const feature = this.names(name)
    const definition = feature?.owner
    if (feature === undefined || definition === undefined || definition.metaclass !== 'MetadataDefinition') throw new Undecided(`${said(node)} names no feature of a metadata def in the file`)
    const metadata = this.annotations.find((one) => isOfType(this.document, one, { element: definition, text: definition.name ?? '' }, false))
    return metadata === undefined ? null : this.valueOf(metadata, feature.name ?? feature.effectiveName ?? '', node)
  }

  /** The value a metadata annotation gives a feature: as its body sets it, else as its def's default. */
  private valueOf(metadata: Metadata, feature: string, node: SysmlNode): Value {
    const set = metadata.usage?.members.find((member) => member.effectiveName === feature || member.name === feature)
    if (set?.value !== undefined) return this.constant(set.value.expression, node)
    const defined = metadata.type === undefined ? undefined : this.declared(metadata.type, feature)
    if (defined?.value !== undefined) return this.constant(defined.value.expression, node)
    throw new Undecided(`'${feature}' has no value`)
  }

  /** A feature a metadata def declares or inherits. */
  private declared(definition: SysmlTextElement, feature: string): SysmlTextElement | undefined {
    for (const one of generalsOf(this.document, definition).elements) {
      const found = one.members.find((member) => member.name === feature || member.effectiveName === feature)
      if (found !== undefined) return found
    }
    return undefined
  }

  /** A value set in a metadata body: literals and what they make, nothing of the element. */
  private constant(expression: SysmlNode, node: SysmlNode): Value {
    const value = new Evaluation(this.document, this.element, () => undefined).value(expression)
    if (typeof value === 'object' && value !== null) throw new Undecided(`${said(node)} is not evaluated by the app`)
    return value
  }

  truth(value: Value, part: SysmlChild): boolean {
    if (typeof value === 'boolean') return value
    if (value === null) return false
    throw new Undecided(`${said(part)} is no Boolean`)
  }

  private number(value: Value, part: SysmlChild): number {
    if (typeof value === 'number') return value
    throw new Undecided(`${said(part)} is no number`)
  }
}

const same = (a: Value, b: Value) => (typeof a === 'object' && a !== null ? JSON.stringify(a) === JSON.stringify(b) : a === b)

/** What a filter condition (`FilterCondition`, or an expression) says of an element. Never throws for what it cannot evaluate. */
export function evaluateSysmlFilter(document: SysmlTextDocument, condition: SysmlNode, element: SysmlTextElement, names: SysmlFilterNames): SysmlFilterVerdict {
  const evaluation = new Evaluation(document, element, names)
  try {
    const value = evaluation.value(condition)
    return { kept: value === null ? false : evaluation.truth(value, condition) }
  } catch (error) {
    // Never refused: what the evaluation does not know how to read is undecided too.
    return { undecided: error instanceof Undecided ? error.message : `${said(condition)} is not evaluated by the app` }
  }
}

/** The names of a filter as the text it stands in resolves them: by the references of the element written with it. */
export function namesIn(document: SysmlTextDocument, owner: SysmlTextElement): SysmlFilterNames {
  const at = new Map<string, SysmlTextReference>(owner.references.map((reference) => [`${reference.span.start}:${reference.span.end}`, reference]))
  return (node) => {
    const reference = at.get(`${node.offset}:${node.end}`)
    return reference === undefined ? undefined : document.resolve(reference)
  }
}

/** The names of a filter written apart from the text (in a form): an element of the file whose qualified name ends with it, where only one does. */
export function namesByName(document: SysmlTextDocument): SysmlFilterNames {
  return (node) => {
    const wanted = namesOf(printSysml(node).trim())
    const found = document.all().filter((element) => {
      const names = element.qualifiedName === undefined ? undefined : namesOf(element.qualifiedName)
      return names !== undefined && names.length >= wanted.length && wanted.every((name, at) => names[names.length - wanted.length + at] === name)
    })
    return found.length === 1 ? found[0] : undefined
  }
}

/** A filter condition as written after `filter`, read on its own; undefined when it does not read. */
export function parseSysmlFilter(text: string): SysmlNode | undefined {
  try {
    const document = parseSysml(`package F {\n    filter ${text};\n}\n`)
    const members = document.elements[0]?.members ?? []
    const filter = members[0]
    if (members.length !== 1 || filter?.metaclass !== 'ElementFilter' || filter.members.length > 0) return undefined
    return filter.node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'FilterCondition')
  } catch {
    return undefined
  }
}
