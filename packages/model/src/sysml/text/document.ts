import { commentBody, isSysmlToken, isTrivia, nameValue, printSysml, stringValue, sysmlSpan } from './cst'
import { lineColumn, SysmlSyntaxError } from './errors'
import { parseSysmlTree } from './parser'
import type { SysmlLanguage } from './parser'
import type { SysmlChild, SysmlNode, SysmlSpan, SysmlToken } from './cst'

// The typed API over the tree of a SysML v2 text (SysML 2/10), for the slices after it: the
// import walks elements, their relationships and their spans; the writer (SysML 3/10) replaces
// the text of one element, one name or one reference and leaves the rest of the text as it was.
//
// - An element is a node of the tree whose kind is a metaclass of SysML (`PartUsage`), or of the
//   syntax where SysML has no element of its own (`Import`, `Alias`, `ElementFilter`, `InitialNode`).
// - Its references are the names it is written with, each with its role (`typing`,
//   `redefinition` …), its text as written and its span. Names resolve within the file: owned
//   members, inherited ones (through specialization, typing, subsetting, redefinition), aliases
//   and imports, outward through the namespaces around it. A name that resolves to nothing, a
//   name of the standard library say, stays a reference as written: `resolve` gives undefined.
// - What a body holds beyond its members (a calculation's result, an expression's text) is kept
//   in the tree; `node` gives it.

export type SysmlTextCategory = 'package' | 'definition' | 'usage' | 'annotation' | 'relationship' | 'membership'

export type SysmlTextReferenceRole =
  /** `part def Car :> Vehicle`: what a definition specializes. */
  | 'specialization'
  /** `part engine : Engine`, `defined by`. */
  | 'typing'
  /** `:>`, `subsets`. */
  | 'subsetting'
  /** `:>>`, `redefines`; also the features a metadata body sets (`x = 1;`). */
  | 'redefinition'
  /** `::>`, `references`, and what `perform x`, `exhibit s`, `variant v`, `satisfy r` start with. */
  | 'referenceSubsetting'
  /** `=>`, `crosses`. */
  | 'crossSubsetting'
  /** What a connection, an interface, an allocation, a binding, a succession, a flow or a message connects. */
  | 'end'
  /** Where a transition starts. */
  | 'source'
  /** Where a transition goes. */
  | 'target'
  /** What a flow carries, a message or an accept takes. */
  | 'payload'
  /** `#Safety`: prefix metadata. */
  | 'metadata'
  /** `comment about x`, `metadata M about x`. */
  | 'about'
  | 'client'
  | 'supplier'
  /** What an import or an expose brings in. */
  | 'import'
  /** What an alias stands for. */
  | 'alias'
  /** `satisfy r by x`: the x. */
  | 'satisfactionSubject'
  /** A name in the declaration of an end's cross feature (`end [1] part …`). */
  | 'crossFeature'
  /** A name in an expression: a value, a guard, a trigger, a filter, a loop. A feature chain in one is one reference (`engine.mass`). */
  | 'expression'
  /** KerML: `~ T`, `conjugates T`. */
  | 'conjugation'
  /** KerML: `disjoint from`. */
  | 'disjoining'
  /** KerML: `unions`. */
  | 'unioning'
  /** KerML: `intersects`. */
  | 'intersecting'
  /** KerML: `differences`. */
  | 'differencing'
  /** KerML: `chains a.b`. */
  | 'chaining'
  /** KerML: `inverse of`. */
  | 'inverting'
  /** KerML: `featured by`. */
  | 'featuring'
  /** KerML, a relationship written on its own (`subtype A :> B;`): its specific side, A. */
  | 'specific'
  /** …and its general side, B. */
  | 'general'

export interface SysmlTextReference {
  role: SysmlTextReferenceRole
  /** As written, notes inside it included: `Vehicle`, `Base::Real`, `vehicle.engine`. */
  text: string
  /** The names of each step of a feature chain, unquoted: `vehicle.engine::mass` is `[['vehicle'], ['engine', 'mass']]`. */
  path: string[][]
  /** `$::A`: from the root. */
  global: boolean
  /** `: ~Port`: typed by the conjugate. */
  conjugated: boolean
  span: SysmlSpan
  /** The `QualifiedName` or `FeatureChain` node; in an expression, a `FeatureChainExpression` of names alone. */
  node: SysmlNode
  /** The element written with it. */
  owner: SysmlTextElement
}

export interface SysmlTextModifiers {
  isAbstract: boolean
  isVariation: boolean
  /** KerML: `composite`. */
  isComposite: boolean
  /** KerML: `portion`. */
  isPortion: boolean
  /** KerML: `var`. */
  isVariable: boolean
  /** KerML: `type all T`, `feature all f`. */
  isSufficient: boolean
  isIndividual: boolean
  isDerived: boolean
  /** SysML's `constant`, KerML's `const`. */
  isConstant: boolean
  /** `ref`. */
  isReference: boolean
  isEnd: boolean
  isOrdered: boolean
  isNonunique: boolean
  /** `parallel` states. */
  isParallel: boolean
  /** `assert not`. */
  isNegated: boolean
  /** `standard library package`. */
  isStandard: boolean
  /** `import all`. */
  isAll: boolean
  direction?: 'in' | 'out' | 'inout'
  portion?: 'snapshot' | 'timeslice'
}

export interface SysmlTextMultiplicity {
  /** As written, brackets included: `[0..*]`. */
  text: string
  /** The lower bound as written; absent for `[n]`. */
  lower?: string
  /** The upper bound as written: `*`, `1`, `n`. */
  upper: string
  span: SysmlSpan
}

export interface SysmlTextValue {
  /** `=` (bound), `:=` (initial), `default`, `default =`, `default :=`. */
  operator: string
  /** The expression as written. */
  text: string
  expression: SysmlNode
  span: SysmlSpan
}

export interface SysmlTextAnnotation {
  /** A comment's or a documentation's text, without the delimiters and the stars that start its lines. */
  body: string
  locale?: string
  /** Of a textual representation. */
  language?: string
}

export interface SysmlTextImport {
  /** `A::*`: the members of A, not A. */
  namespace: boolean
  /** `::**`: and their members, all the way down. */
  recursive: boolean
  /** `[ … ]` after it: the conditions of a filter. */
  filters: SysmlNode[]
}

export interface SysmlTextElement {
  readonly node: SysmlNode
  /** `PartUsage`, `Package`, `Import` … */
  readonly metaclass: string
  readonly category: SysmlTextCategory
  /** Undefined at the top of the file. */
  readonly owner: SysmlTextElement | undefined
  /** In the order of the text. */
  readonly members: SysmlTextElement[]
  /** Unquoted. */
  readonly name?: string
  readonly shortName?: string
  /** The name it is found by: its own, or, for `:>> mass` without a name, the name of what it redefines. */
  readonly effectiveName?: string
  /**
   * The name SysML finds it by (`namingFeature` in SysML 2.0, 8.3): its own, or, where it has none,
   * that of what it stands for (`perform Tasks::steer;`, `variant steer;`), else its effective name.
   */
  readonly calledName?: string
  /** The span of the name's token, for a rename. */
  readonly nameSpan?: SysmlSpan
  /** The names from the top of the file down to it, joined by `::`; absent when it or one around it has no name. */
  readonly qualifiedName?: string
  /** From its first token to its last: visibility and membership keyword included, trivia around it not. */
  readonly span: SysmlSpan
  /** Its text as written. */
  readonly text: string
  readonly visibility?: 'public' | 'private' | 'protected'
  /** The keyword of its membership: `variant`, `return`, `subject`, `actor`, `stakeholder`, `objective`, `require`, `assume`, `frame`, `verify`, `render`, `entry`, `do`, `exit`. */
  readonly membership?: string
  /** `then action a;`: it follows the member before it. */
  readonly afterThen: boolean
  readonly modifiers: SysmlTextModifiers
  /** Every name it is written with, outside its body, in order. */
  readonly references: SysmlTextReference[]
  readonly multiplicity?: SysmlTextMultiplicity
  readonly value?: SysmlTextValue
  /** Of a comment, a documentation, a textual representation. */
  readonly annotation?: SysmlTextAnnotation
  /** Of an import or an expose. */
  readonly import?: SysmlTextImport
  /** The texts of its `doc` comments. */
  readonly documentation: string[]
  /** Its body, `;` or `{ … }`, when it has one. */
  readonly body?: SysmlNode
}

const DIRECTIONS = new Set(['in', 'out', 'inout'])
const VISIBILITIES = new Set(['public', 'private', 'protected'])
/** The usages, and the members by their keyword, that are called as what they refer to where they have no name of their own (SysML 2.0, 8.3.6.4, 8.3.17, 8.3.20.4, 8.3.26.6). */
const STANDING_FOR = new Set(['PerformActionUsage', 'ExhibitStateUsage', 'IncludeUseCaseUsage'])
const MEMBERS_STANDING_FOR = new Set(['variant', 'require', 'assume', 'frame', 'verify', 'render'])
const MEMBERSHIPS = new Set(['member', 'variant', 'return', 'subject', 'actor', 'stakeholder', 'objective', 'require', 'assume', 'frame', 'verify', 'render', 'entry', 'do', 'exit'])
const PREFIX_WORDS = new Set([
  ...VISIBILITIES, ...MEMBERSHIPS, 'then', 'abstract', 'variation', 'individual', 'derived', 'constant', 'ref', 'end', 'snapshot', 'timeslice', 'in', 'out', 'inout', 'standard', 'library',
  'composite', 'portion', 'var', 'const',
])
const MEMBERSHIP_KINDS = new Set(['Import', 'Alias', 'Expose', 'ElementFilter', 'InitialNode'])
const ANNOTATION_KINDS = new Set(['Comment', 'Documentation', 'TextualRepresentation', 'MetadataUsage', 'MetadataFeature'])
// KerML's types are its definitions, its relationships written on their own are relationships.
const KERML_TYPES = new Set([
  'Type', 'Classifier', 'DataType', 'Class', 'Structure', 'Association', 'AssociationStructure', 'Behavior', 'Function', 'Predicate', 'Interaction', 'Metaclass',
])
const RELATIONSHIP_KINDS = new Set([
  'Dependency', 'Specialization', 'Subclassification', 'FeatureTyping', 'Subsetting', 'Redefinition', 'Conjugation', 'Disjoining', 'FeatureInverting', 'TypeFeaturing',
])

/** Whether a node is an element (`PartUsage`, `Import`), not syntax inside one (`QualifiedName`, the `Subsetting` of `:> x`). */
export function isElementNode(node: SysmlNode): boolean {
  return node.element === true
}

/** The category of an element's metaclass (`PartUsage` is a usage). */
export function sysmlCategory(kind: string): SysmlTextCategory {
  if (kind === 'Package' || kind === 'LibraryPackage' || kind === 'Namespace') return 'package'
  if (ANNOTATION_KINDS.has(kind)) return 'annotation'
  if (RELATIONSHIP_KINDS.has(kind)) return 'relationship'
  if (MEMBERSHIP_KINDS.has(kind)) return 'membership'
  if (kind.endsWith('Definition') || KERML_TYPES.has(kind)) return 'definition'
  return 'usage'
}

// The role of the names inside a node of these kinds; the outermost such node decides.
const ROLES: Record<string, SysmlTextReferenceRole> = {
  Specialization: 'specialization',
  Typing: 'typing',
  Subsetting: 'subsetting',
  Redefinition: 'redefinition',
  ReferenceSubsetting: 'referenceSubsetting',
  CrossSubsetting: 'crossSubsetting',
  ConnectorEnd: 'end',
  FlowEnd: 'end',
  MessageEvent: 'end',
  Source: 'source',
  Payload: 'payload',
  PrefixMetadata: 'metadata',
  About: 'about',
  DependencyClients: 'client',
  DependencySuppliers: 'supplier',
  ImportTarget: 'import',
  AliasTarget: 'alias',
  SatisfactionSubject: 'satisfactionSubject',
  CrossFeature: 'crossFeature',
  Conjugation: 'conjugation',
  Disjoining: 'disjoining',
  Unioning: 'unioning',
  Intersecting: 'intersecting',
  Differencing: 'differencing',
  Chaining: 'chaining',
  Inverting: 'inverting',
  Featuring: 'featuring',
  RelationshipSource: 'specific',
  RelationshipTarget: 'general',
}

/** The `QualifiedName`s of a feature chain written as an expression (`a.b.c`), or undefined when it starts with anything but a name. */
function expressionChain(node: SysmlNode): SysmlNode[] | undefined {
  const parts = node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
  if (node.kind === 'FeatureReferenceExpression') return parts[0]?.kind === 'QualifiedName' ? [parts[0]] : undefined
  if (node.kind !== 'FeatureChainExpression' || parts.length !== 2 || parts[1]!.kind !== 'QualifiedName') return undefined
  const before = expressionChain(parts[0]!)
  return before === undefined ? undefined : [...before, parts[1]!]
}

const firstToken = (node: SysmlNode, kind: SysmlToken['kind']): SysmlToken | undefined => {
  for (const child of node.children) if (isSysmlToken(child) && child.kind === kind) return child
  return undefined
}

/** The names of a `QualifiedName` node, unquoted, and whether it starts at the root. */
function qualifiedNamePath(node: SysmlNode): { names: string[]; global: boolean } {
  const names: string[] = []
  let global = false
  for (const child of node.children) {
    if (!isSysmlToken(child)) continue
    if (child.kind === 'name') names.push(nameValue(child))
    else if (child.text === '$') global = true
  }
  return { names, global }
}

class Element implements SysmlTextElement {
  readonly metaclass: string
  readonly category: SysmlTextCategory
  readonly members: Element[] = []
  name?: string
  shortName?: string
  nameSpan?: SysmlSpan
  qualifiedName?: string
  readonly span: SysmlSpan
  visibility?: 'public' | 'private' | 'protected'
  membership?: string
  afterThen = false
  readonly modifiers: SysmlTextModifiers = {
    isAbstract: false, isVariation: false, isComposite: false, isPortion: false, isVariable: false, isSufficient: false, isIndividual: false, isDerived: false, isConstant: false, isReference: false, isEnd: false,
    isOrdered: false, isNonunique: false, isParallel: false, isNegated: false, isStandard: false, isAll: false,
  }
  readonly references: SysmlTextReference[] = []
  multiplicity?: SysmlTextMultiplicity
  value?: SysmlTextValue
  annotation?: SysmlTextAnnotation
  import?: SysmlTextImport
  body?: SysmlNode
  /** Into the document's list of all elements. */
  readonly index: number

  constructor(
    readonly node: SysmlNode,
    readonly owner: Element | undefined,
    private readonly source: string,
    index: number,
  ) {
    this.index = index
    this.metaclass = node.kind
    this.category = sysmlCategory(node.kind)
    this.span = sysmlSpan(node)
    this.readHeader()
  }

  get text(): string {
    return this.source.slice(this.span.start, this.span.end)
  }

  get documentation(): string[] {
    return this.members.filter((member) => member.metaclass === 'Documentation').map((member) => member.annotation!.body)
  }

  /** The name it is found by: its own, or for `:>> mass` the name of what it redefines. */
  get effectiveName(): string | undefined {
    if (this.name !== undefined) return this.name
    if (this.category !== 'usage') return undefined
    const redefined = this.references.find((reference) => reference.role === 'redefinition')
    const last = redefined?.path[redefined.path.length - 1]
    return last?.[last.length - 1]
  }

  get calledName(): string | undefined {
    return this.standsBy?.path.at(-1)?.at(-1) ?? this.effectiveName
  }

  /** The name it is written with in place of one of its own, which it is called by: that of a perform and its kinds, a variant, a requirement's constraint, a view's rendering; not of an event, an assert or a satisfy. */
  get standsBy(): SysmlTextReference | undefined {
    if (this.name !== undefined || this.shortName !== undefined) return undefined
    if (!STANDING_FOR.has(this.metaclass) && !(this.category === 'usage' && this.membership !== undefined && MEMBERS_STANDING_FOR.has(this.membership))) return undefined
    return this.references.find((reference) => reference.role === 'referenceSubsetting')
  }

  private readHeader(): void {
    const node = this.node
    const modifiers = this.modifiers
    let prefix = true
    for (const child of node.children) {
      if (isSysmlToken(child)) {
        if (isTrivia(child)) continue
        const text = child.text
        if (prefix && child.kind === 'keyword' && PREFIX_WORDS.has(text)) {
          if (VISIBILITIES.has(text)) this.visibility = text as 'public'
          else if (MEMBERSHIPS.has(text) && this.membership === undefined && !modifiers.isEnd) this.membership = text
          else if (text === 'then') this.afterThen = true
          else if (DIRECTIONS.has(text)) modifiers.direction = text as 'in'
          else if (text === 'snapshot' || text === 'timeslice') modifiers.portion = text
          else if (text === 'abstract') modifiers.isAbstract = true
          else if (text === 'variation') modifiers.isVariation = true
          else if (text === 'individual') modifiers.isIndividual = true
          else if (text === 'derived') modifiers.isDerived = true
          else if (text === 'constant' || text === 'const') modifiers.isConstant = true
          else if (text === 'composite') modifiers.isComposite = true
          else if (text === 'portion') modifiers.isPortion = true
          else if (text === 'var') modifiers.isVariable = true
          else if (text === 'ref') modifiers.isReference = true
          else if (text === 'end') modifiers.isEnd = true
          else if (text === 'standard') modifiers.isStandard = true
          continue
        }
        prefix = false
        if (text === 'ordered') modifiers.isOrdered = true
        else if (text === 'nonunique') modifiers.isNonunique = true
        else if (text === 'not') modifiers.isNegated = true
        else if (text === 'all') {
          if (node.kind === 'Import') modifiers.isAll = true
          else modifiers.isSufficient = true
        } else if (text === 'false' && node.kind === 'Invariant') modifiers.isNegated = true
        else if (child.kind === 'comment') this.annotation = { body: commentBody(child) }
        continue
      }
      if (child.kind === 'PrefixMetadata' || child.kind === 'CrossFeature') {
        this.collectReferences(child, ROLES[child.kind]!)
        continue
      }
      prefix = false
      switch (child.kind) {
        case 'Identification':
          this.readIdentification(child)
          break
        case 'Multiplicity':
          this.multiplicity ??= readMultiplicity(child, this.source)
          break
        case 'FeatureValue':
          this.value = readValue(child, this.source)
          this.collectReferences(child, 'expression')
          break
        case 'Body':
          this.body = child
          if (firstToken(child, 'keyword')?.text === 'parallel') modifiers.isParallel = true
          break
        case 'ImportTarget':
          this.import = readImport(child, node)
          this.collectReferences(child, 'import')
          break
        default:
          if (!isElementNode(child)) this.collectReferences(child, node.kind === 'TransitionUsage' && child.kind === 'ConnectorEnd' ? 'target' : ROLES[child.kind])
      }
    }
    this.readAnnotation()
  }

  private readIdentification(node: SysmlNode): void {
    let short = false
    for (const child of node.children) {
      if (!isSysmlToken(child) || isTrivia(child)) continue
      if (child.text === '<') short = true
      else if (child.text === '>') short = false
      else if (child.kind === 'name') {
        if (short) this.shortName = nameValue(child)
        else {
          this.name = nameValue(child)
          this.nameSpan = sysmlSpan(child)
        }
      }
    }
  }

  private readAnnotation(): void {
    if (this.annotation === undefined) return
    const tokens = this.node.children.filter((child): child is SysmlToken => isSysmlToken(child) && !isTrivia(child))
    for (let i = 0; i + 1 < tokens.length; i++) {
      const token = tokens[i]!
      const next = tokens[i + 1]!
      if (next.kind !== 'string') continue
      if (token.text === 'locale') this.annotation.locale = stringValue(next)
      else if (token.text === 'language') this.annotation.language = stringValue(next)
    }
  }

  /** The names inside a node of the header, with the role its outermost node with a role gives. */
  private collectReferences(node: SysmlNode, role: SysmlTextReferenceRole | undefined): void {
    if (node.kind === 'QualifiedName' || node.kind === 'FeatureChain') {
      this.references.push(this.reference(node, role ?? 'expression'))
      return
    }
    if (isElementNode(node)) return
    if (node.kind === 'FeatureChainExpression' && expressionChain(node) !== undefined) {
      this.references.push(this.reference(node, role ?? 'expression'))
      return
    }
    let first = true
    for (const child of node.children) {
      if (isSysmlToken(child)) continue
      // In `a.b.c` as an expression, only `a` is found from here; `b` and `c` are features of what comes before.
      if (node.kind === 'FeatureChainExpression' && !first && child.kind === 'QualifiedName') continue
      first = false
      if (child.kind === 'BodyExpression') continue
      this.collectReferences(child, role ?? ROLES[child.kind])
    }
  }

  private reference(node: SysmlNode, role: SysmlTextReferenceRole): SysmlTextReference {
    const path: string[][] = []
    let global = false
    const steps =
      node.kind === 'FeatureChain'
        ? node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
        : node.kind === 'FeatureChainExpression'
          ? expressionChain(node)!
          : [node]
    steps.forEach((step, index) => {
      const read = qualifiedNamePath(step)
      path.push(read.names)
      if (index === 0) global = read.global
    })
    return {
      role,
      text: printSysml(node),
      path,
      global,
      conjugated: this.node !== node && isConjugated(this.node, node),
      span: sysmlSpan(node),
      node,
      owner: this,
    }
  }
}

function isConjugated(root: SysmlNode, target: SysmlNode): boolean {
  // `~P`: the `QualifiedName` sits in a `ConjugatedTyping`.
  const find = (node: SysmlNode, conjugated: boolean): boolean | undefined => {
    for (const child of node.children) {
      if (isSysmlToken(child)) continue
      if (child === target) return conjugated
      if (isElementNode(child)) continue
      const found = find(child, conjugated || child.kind === 'ConjugatedTyping')
      if (found !== undefined) return found
    }
    return undefined
  }
  return find(root, false) ?? false
}

function readMultiplicity(node: SysmlNode, source: string): SysmlTextMultiplicity {
  const span = sysmlSpan(node)
  const text = source.slice(span.start, span.end)
  const inner: SysmlChild[] = node.children.filter((child) => !(isSysmlToken(child) && (isTrivia(child) || child.text === '[' || child.text === ']')))
  const range = inner.findIndex((child) => isSysmlToken(child) && child.text === '..')
  const textOf = (children: SysmlChild[]) => children.map((child) => printSysml(child)).join('').trim()
  if (range < 0) return { text, upper: textOf(inner), span }
  return { text, lower: textOf(inner.slice(0, range)), upper: textOf(inner.slice(range + 1)), span }
}

function readValue(node: SysmlNode, source: string): SysmlTextValue {
  const operator = node.children
    .filter((child): child is SysmlToken => isSysmlToken(child) && !isTrivia(child))
    .map((token) => token.text)
    .join(' ')
  const expression = node.children.find((child): child is SysmlNode => !isSysmlToken(child))!
  const span = sysmlSpan(expression)
  return { operator, text: source.slice(span.start, span.end), expression, span }
}

function readImport(target: SysmlNode, element: SysmlNode): SysmlTextImport {
  const symbols = target.children.filter((child): child is SysmlToken => isSysmlToken(child)).map((token) => token.text)
  return {
    namespace: symbols.includes('*'),
    recursive: symbols.includes('**'),
    filters: element.children.filter((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'FilterCondition'),
  }
}

/** What the names of a text find, asked for (`SysmlTextDocument.apart`). */
export interface SysmlResolution {
  resolve(reference: SysmlTextReference): SysmlTextElement | undefined
  /** What each step of a reference resolves to. */
  steps(reference: SysmlTextReference): (SysmlTextElement | undefined)[]
  /** A member of an element (the top of the text for undefined) by name: owned, aliased, inherited or imported. */
  member(namespace: SysmlTextElement | undefined, name: string): SysmlTextElement | undefined
}

/** A SysML v2 text, read: its tree, its elements and the names they resolve to. */
export class SysmlTextDocument {
  /** The elements at the top of the file, in order. */
  readonly elements: SysmlTextElement[]
  private readonly list: Element[] = []
  private readonly resolver: Resolver

  constructor(
    readonly text: string,
    readonly root: SysmlNode,
  ) {
    const top: Element[] = []
    const visit = (node: SysmlNode, owner: Element | undefined, into: Element[]) => {
      for (const child of node.children) {
        if (isSysmlToken(child)) continue
        if (isElementNode(child)) {
          const element = new Element(child, owner, text, this.list.length)
          this.list.push(element)
          into.push(element)
          element.qualifiedName = qualify(owner, element)
          visit(child, element, element.members)
        } else if (!child.kind.endsWith('Expression')) {
          // What an expression's body declares belongs to the expression, not to the element around it.
          visit(child, owner, into)
        }
      }
    }
    visit(root, undefined, top)
    this.elements = top
    this.resolver = new Resolver(top)
  }

  /** The text again, from the tree: the same text, byte for byte, as long as nothing changed it. */
  print(): string {
    return printSysml(this.root)
  }

  /** Every element, in the order of the text (an owner before its members). */
  all(): SysmlTextElement[] {
    return this.list
  }

  /** The element of a qualified name, `P::Vehicle::engine`, as resolution reads it from the top of the file. */
  find(qualifiedName: string | string[]): SysmlTextElement | undefined {
    const names = typeof qualifiedName === 'string' ? qualifiedName.split('::') : qualifiedName
    return this.resolver.path(undefined, [names], true)
  }

  /** The element a reference names, or undefined when nothing in the file has that name. */
  resolve(reference: SysmlTextReference): SysmlTextElement | undefined {
    return this.resolver.resolve(reference)
  }

  /**
   * What a name finds of the elements `isWanted` says, the boxes of a drawing: the element itself,
   * else, where it is none, the one it stands for in the text, however far on (`require mass;` in
   * the requirement the name is written in, for the requirement `mass`). Undefined where none is.
   */
  resolveTo(reference: SysmlTextReference, isWanted: (element: SysmlTextElement) => boolean): SysmlTextElement | undefined {
    return this.standingFor(this.resolve(reference), isWanted)
  }

  /** `resolveSteps`, the first step the wanted one it stands for: the chain goes on from there alike. */
  stepsTo(reference: SysmlTextReference, isWanted: (element: SysmlTextElement) => boolean): (SysmlTextElement | undefined)[] {
    const [first, ...rest] = this.resolveSteps(reference)
    return [this.standingFor(first, isWanted) ?? first, ...rest]
  }

  /** The element, or the one it stands for that is wanted (`resolveTo`). */
  standingFor(element: SysmlTextElement | undefined, isWanted: (element: SysmlTextElement) => boolean): SysmlTextElement | undefined {
    const seen = new Set<SysmlTextElement>()
    for (let at = element; at !== undefined && !seen.has(at); ) {
      if (isWanted(at)) return at
      seen.add(at)
      const stands = (at as Element).standsBy
      at = stands === undefined ? undefined : this.resolve(stands)
    }
    return undefined
  }

  /** Its names asked for apart: what a name in a ring finds may depend on what was asked before, and what is asked here changes no answer of the document. */
  apart(): SysmlResolution {
    const resolver = new Resolver(this.elements as Element[])
    return { resolve: (reference) => resolver.resolve(reference), steps: (reference) => resolver.steps(reference), member: (namespace, name) => resolver.member(namespace as Element | undefined, name) }
  }

  /**
   * What each step of a reference resolves to: `engine.mass.value` gives the engine, its mass
   * among the members of the engine's definition, and undefined for a value the file does not
   * have. After a step that resolves to nothing, every step does.
   */
  resolveSteps(reference: SysmlTextReference): (SysmlTextElement | undefined)[] {
    return this.resolver.steps(reference)
  }

  /**
   * The shortest name by which a name written where a reference is finds an element: its own name,
   * else with as many of its owners before it as it takes, at least one of them when `qualified`,
   * else, or always with `fromTop`, from the top of the text (`global`, `$::`). With `short`, its short name where it has one.
   * Found as `resolve` finds a name: an inherited member of the same name hides one further out.
   * An owner of no name ends the names before it. Undefined when nothing finds the element.
   */
  nameFrom(reference: SysmlTextReference, target: SysmlTextElement, options: { qualified?: boolean; short?: boolean; fromTop?: boolean } = {}): { names: string[]; global: boolean } | undefined {
    const names: string[] = []
    let isWhole = true
    for (let at: SysmlTextElement | undefined = target; at !== undefined; at = at.owner) {
      const name = at === target && options.short && at.shortName !== undefined ? at.shortName : (at.calledName ?? at.shortName)
      if (name === undefined) {
        isWhole = false
        break
      }
      names.unshift(name)
    }
    const owner = reference.owner as Element
    // Whatever was asked before, as the names of a ring of headers may find another then.
    const finds = (scope: Element | undefined, tail: string[], global: boolean) =>
      [this.resolver, new Resolver(this.elements as Element[])].every((resolver) => resolver.path(scope, [tail], global, owner, reference.role) === target)
    for (let take = options.fromTop ? names.length + 1 : options.qualified ? Math.min(2, names.length) : 1; take <= names.length; take++) {
      const tail = names.slice(names.length - take)
      if (finds(owner.owner, tail, false)) return { names: tail, global: false }
    }
    return isWhole && names.length > 0 && finds(undefined, names, true) ? { names, global: true } : undefined
  }

  /**
   * The shortest way from a feature to an element through the features of each step, as a chain
   * goes on: `['powertrain', 'engine']` from `car` (typed by `Car`, whose part `powertrain` is
   * typed by `Powertrain`, which owns `engine`). Each step is found as `resolveSteps` finds it,
   * among the owned and inherited members of the one before; at most `depth` features in between.
   * Undefined when no such way finds it.
   */
  featurePath(from: SysmlTextElement, target: SysmlTextElement, depth = 3): string[] | undefined {
    const name = target.calledName
    if (name === undefined) return undefined
    const seen = new Set<SysmlTextElement>([from])
    let level: { at: SysmlTextElement; path: string[] }[] = [{ at: from, path: [] }]
    for (let i = 0; i <= depth && level.length > 0; i++) {
      for (const { at, path } of level) if (this.resolver.member(at as Element, name) === target) return [...path, name]
      if (i === depth) break
      const next: { at: SysmlTextElement; path: string[] }[] = []
      for (const { at, path } of level) {
        for (const feature of this.features(at)) {
          if (seen.has(feature) || feature.calledName === undefined || this.resolver.member(at as Element, feature.calledName) !== feature) continue
          seen.add(feature)
          next.push({ at: feature, path: [...path, feature.calledName] })
        }
      }
      level = next
    }
    return undefined
  }

  /** The features an element has, owned then inherited (as `resolve` follows its types and supertypes), each once, in the order of the text. */
  private features(element: SysmlTextElement, seen = new Set<SysmlTextElement>()): SysmlTextElement[] {
    if (seen.has(element)) return []
    seen.add(element)
    const owned = element.members.filter((member) => member.category === 'usage')
    const inherited = element.references
      .filter((reference) => SYSML_INHERITING.has(reference.role))
      .flatMap((reference) => {
        const general = this.resolve(reference)
        return general === undefined ? [] : this.features(general, seen)
      })
    return [...new Set([...owned, ...inherited])]
  }

  /** The line and the column, from 1, of an offset into the text. */
  lineColumn(offset: number): { line: number; column: number } {
    return lineColumn(this.text, offset)
  }
}

function qualify(owner: Element | undefined, element: Element): string | undefined {
  if (element.name === undefined) return undefined
  if (owner === undefined) return element.name
  return owner.qualifiedName === undefined ? undefined : `${owner.qualifiedName}::${element.name}`
}

/** The roles by which an element inherits the members of what it names. */
export const SYSML_INHERITING: ReadonlySet<SysmlTextReferenceRole> = new Set(['specialization', 'typing', 'subsetting', 'redefinition', 'referenceSubsetting', 'conjugation'])
const PENDING = Symbol('pending')

/**
 * Name resolution within one file (KerML 8.2.3.5, read leniently): a name is found among the
 * members of the namespace it is written in, the members it inherits, its aliases and imports,
 * then in the namespaces around it, out to the top of the file. Visibility is not checked: in one
 * file a private member is found too.
 */
class Resolver {
  private readonly cache = new Map<string, Element | undefined | typeof PENDING>()

  constructor(private readonly top: Element[]) {}

  resolve(reference: SysmlTextReference): Element | undefined {
    const owner = reference.owner as Element
    // Any name of an element is found from the namespace around it, where its siblings are and
    // what that namespace inherits; never the element itself (`:>> mass` redefines another mass).
    return this.path(owner.owner, reference.path, reference.global, owner, reference.role)
  }

  steps(reference: SysmlTextReference): (Element | undefined)[] {
    const owner = reference.owner as Element
    return this.pathSteps(owner.owner, reference.path, reference.global, owner, reference.role)
  }

  path(scope: Element | undefined, path: string[][], global: boolean, exclude?: Element, role?: SysmlTextReferenceRole): Element | undefined {
    const steps = this.pathSteps(scope, path, global, exclude, role)
    return steps[steps.length - 1]
  }

  /**
   * Each step of a chain: the first from the scope, each next one among the members of the one
   * before, inherited ones too. A name never ends at `exclude`, the element it is written on, though
   * an import or a header leads back to it (`part engine :> engine` is another engine); it may go
   * through it (`part engine :> engine::spare`), and a chain may end at it, as the feature of
   * another (`total = sum(parts.total)`). One of no name of its own is called as what it
   * refers to (`require mass;`): no name of the chain finds it, but in an expression, which names
   * nothing (`:>> total = sum(parts.total)`).
   */
  private pathSteps(scope: Element | undefined, path: string[][], global: boolean, exclude?: Element, role?: SysmlTextReferenceRole): (Element | undefined)[] {
    const isCalledByIt = exclude?.name === undefined && role !== 'expression'
    const steps: (Element | undefined)[] = []
    path.forEach((names, step) => {
      let current = steps[step - 1]
      names.forEach((name, at) => {
        const isFirst = step === 0 && at === 0
        const isExcluded = isCalledByIt || (path.length === 1 && at === names.length - 1)
        const except = isExcluded ? exclude : undefined
        if (isFirst) current = global ? this.member(undefined, name, except) : this.outward(scope, name, except)
        else if (current !== undefined) current = this.member(current, name, except)
      })
      steps.push(names.length === 0 ? undefined : current)
    })
    return steps
  }

  private outward(scope: Element | undefined, name: string, except?: Element): Element | undefined {
    for (let current = scope; current !== undefined; current = current.owner) {
      const found = this.member(current, name, except)
      if (found !== undefined) return found
    }
    return this.member(undefined, name, except)
  }

  /** A member of a namespace (the top of the file for undefined) by name: owned, aliased, inherited or imported; `except`: the next one where it is that. */
  member(namespace: Element | undefined, name: string, except?: Element): Element | undefined {
    const found = this.kept(`${namespace?.index ?? -1}\u0000${name}`, () => this.findMember(namespace, name))
    if (found === undefined || found !== except) return found
    return this.kept(`${namespace?.index ?? -1}\u0000${name}\u0000${except.index}`, () => this.findMember(namespace, name, except))
  }

  /** The answer to a name, looked for once; none while it is looked for. */
  private kept(key: string, find: () => Element | undefined): Element | undefined {
    const cached = this.cache.get(key)
    if (cached === PENDING) return undefined
    if (cached !== undefined || this.cache.has(key)) return cached
    this.cache.set(key, PENDING)
    const found = find()
    this.cache.set(key, found)
    return found
  }

  private findMember(namespace: Element | undefined, name: string, except?: Element): Element | undefined {
    const members = namespace === undefined ? this.top : namespace.members
    for (const member of members) {
      if (member === except) continue
      if (member.metaclass === 'Alias') {
        if (member.name === name || member.shortName === name) {
          const target = member.references.find((reference) => reference.role === 'alias')
          const found = target === undefined ? undefined : this.path(namespace, target.path, target.global)
          return found === except ? undefined : found
        }
        continue
      }
      if (MEMBERSHIP_KINDS.has(member.metaclass)) continue
      if (member.calledName === name || member.shortName === name) return member
    }
    if (namespace !== undefined) {
      for (const reference of namespace.references) {
        if (!SYSML_INHERITING.has(reference.role)) continue
        const general = this.resolve(reference)
        if (general === undefined || general === namespace) continue
        const found = this.member(general, name, except)
        if (found !== undefined) return found
      }
    }
    for (const member of members) {
      if (member.metaclass !== 'Import' && member.metaclass !== 'Expose') continue
      const found = this.imported(namespace, member, name, except)
      if (found !== undefined) return found
    }
    return undefined
  }

  private imported(namespace: Element | undefined, element: Element, name: string, except?: Element): Element | undefined {
    const target = element.references.find((reference) => reference.role === 'import')
    const info = element.import
    if (target === undefined || info === undefined) return undefined
    const imported = this.path(namespace, target.path, target.global)
    if (imported === undefined) return undefined
    if (!info.namespace) {
      if (imported !== except && (imported.calledName === name || imported.shortName === name)) return imported
      return info.recursive ? this.deep(imported, name, new Set(), except) : undefined
    }
    const found = this.member(imported, name, except)
    if (found !== undefined || !info.recursive) return found
    return this.deep(imported, name, new Set(), except)
  }

  /** `::**`: a member of any namespace inside, depth first. */
  private deep(namespace: Element, name: string, seen: Set<Element>, except?: Element): Element | undefined {
    if (seen.has(namespace)) return undefined
    seen.add(namespace)
    for (const member of namespace.members) {
      if (member !== except && (member.calledName === name || member.shortName === name)) return member
    }
    for (const member of namespace.members) {
      const found = this.deep(member, name, seen, except)
      if (found !== undefined) return found
    }
    return undefined
  }
}

export interface SysmlParseOptions {
  /** `sysml` (the default) for a `.sysml` file, `kerml` for a `.kerml` file: KerML's own notation, with KerML's reserved words. */
  language?: SysmlLanguage
}

/** Reads a SysML v2 text, or a KerML one. Throws `SysmlSyntaxError`, with the line and the column, where it does not read. */
export function parseSysml(text: string, options: SysmlParseOptions = {}): SysmlTextDocument {
  return new SysmlTextDocument(text, parseSysmlTree(text, options.language))
}

/** Reads a SysML v2 text, or a KerML one, or says where it does not read. */
export function tryParseSysml(
  text: string,
  options: SysmlParseOptions = {},
): { ok: true; value: SysmlTextDocument } | { ok: false; error: SysmlSyntaxError } {
  try {
    return { ok: true, value: parseSysml(text, options) }
  } catch (error) {
    if (error instanceof SysmlSyntaxError) return { ok: false, error }
    throw error
  }
}
