import { KERML_KEYWORDS, lexSysml, SYSML_KEYWORDS } from './lexer'
import { lineColumn, SysmlSyntaxError } from './errors'
import { isTrivia } from './cst'
import type { SysmlNode, SysmlToken } from './cst'
import { tableOf } from '../../own'

// The parser of SysML v2's textual notation (SysML 2/10), with the KerML it uses: our own
// recursive descent, written from the grammar of the OMG spec (SysML 2.0 8.2, KerML 8.2).
//
// Why by hand and not on Chevrotain, as OCL is: the tree must keep every token, whitespace and
// notes included, in the order of the text, which is the natural shape of a hand-written parser
// and an afterthought in Chevrotain; SysML's grammar needs a few tokens of lookahead and, in some
// places (an expression or a usage at the end of a calculation's body, the ends of a flow), a try
// and a step back; and a hand-written parser says in plain words what it expected.
//
// What it reads, and how freely:
// - The productions of SysML 2.0's textual notation and of KerML's expressions, names, imports,
//   annotations and multiplicities; and, for a KerML file (`language: 'kerml'`), KerML's own
//   notation (`classifier`, `struct`, `feature`, connectors, relationships written on their own),
//   lexed with KerML's reserved words (COVERAGE.md).
// - Leniently where reading strictly would buy nothing for a reader (nothing is refused for
//   SysML's rules, #91): modifiers in any order, every kind of member in every body (a `subject`
//   in a package, say), and `satisfy` with or without `assert`. Whether a member is allowed where
//   it stands is a hint for later slices, not a syntax error.
// - Each element is one node, its kind the metaclass (`PartUsage`), with everything it is written
//   with: visibility, the keyword of its membership (`variant`, `subject`, `entry` …), modifiers,
//   its declaration, its relationships, its value and its body. The typed API (elements.ts) reads
//   them off the node.

/** Which notation a text is in: SysML (`.sysml`), or KerML's own (`.kerml`). */
export type SysmlLanguage = 'sysml' | 'kerml'

/** What a body may hold beyond members: the result expression of a calculation, an enumeration's values. */
type BodyContext = 'package' | 'default' | 'calc' | 'enum' | 'metadata' | 'interface' | 'state'


/** A parse that did not fit; caught where the parser tries an alternative, else turned into a `SysmlSyntaxError`. */
class Mismatch {
  constructor(
    readonly message: string,
    readonly offset: number,
  ) {}
}

interface Checkpoint {
  p: number
  emitted: number
  depth: number
  count: number
}

// KerML (`.kerml`): its modifiers, the keywords of types and features and their metaclasses.
const KERML_MODIFIERS = new Set(['abstract', 'in', 'out', 'inout', 'derived', 'composite', 'portion', 'var', 'const', 'end', 'standard', 'library'])
const KERML_TYPES: Record<string, string> = tableOf({
  type: 'Type',
  classifier: 'Classifier',
  datatype: 'DataType',
  class: 'Class',
  struct: 'Structure',
  assoc: 'Association',
  behavior: 'Behavior',
  function: 'Function',
  predicate: 'Predicate',
  interaction: 'Interaction',
  metaclass: 'Metaclass',
})
const KERML_FEATURES: Record<string, string> = tableOf({ feature: 'Feature', step: 'Step', expr: 'Expression', bool: 'BooleanExpression', inv: 'Invariant' })
const KERML_DECLARATION_WORDS = new Set([
  'all', 'typed', 'subsets', 'redefines', 'references', 'crosses', 'ordered', 'nonunique', 'default', 'conjugates', 'disjoint', 'unions',
  'intersects', 'differences', 'chains', 'inverse', 'featured',
])
// The relationships written on their own: the keyword after the optional declaration, and the metaclass.
const KERML_RELATIONSHIPS: Record<string, string> = tableOf({
  subtype: 'Specialization',
  subclassifier: 'Subclassification',
  typing: 'FeatureTyping',
  subset: 'Subsetting',
  redefinition: 'Redefinition',
  conjugate: 'Conjugation',
  disjoint: 'Disjoining',
  inverse: 'FeatureInverting',
})
const KERML_RELATIONSHIP_DECLARATIONS: Record<string, string[]> = tableOf({
  specialization: ['subtype', 'subclassifier', 'typing', 'subset', 'redefinition'],
  conjugation: ['conjugate'],
  disjoining: ['disjoint'],
  inverting: ['inverse'],
})
// Between the two sides of a relationship written on its own.
const KERML_RELATIONSHIP_OPERATORS = new Set([':>', 'specializes', 'subsets', ':', 'typed', ':>>', 'redefines', '~', 'conjugates', 'from', 'of'])

// Relationships written in two words: `defined by`, `typed by`, `disjoint from`, `inverse of`, `featured by`.
const TWO_WORDS: Record<string, string> = tableOf({ defined: 'by', typed: 'by', disjoint: 'from', inverse: 'of', featured: 'by' })

const VISIBILITY = new Set(['public', 'private', 'protected'])
const MODIFIERS = new Set([
  'abstract', 'variation', 'individual', 'derived', 'constant', 'ref', 'end', 'snapshot', 'timeslice', 'in', 'out', 'inout', 'standard', 'library',
])

// The keywords that make a definition with `def` after them, or else a usage, and the metaclasses.
const DEFINITION_KEYWORDS: Record<string, [definition: string, usage: string]> = tableOf({
  attribute: ['AttributeDefinition', 'AttributeUsage'],
  enum: ['EnumerationDefinition', 'EnumerationUsage'],
  occurrence: ['OccurrenceDefinition', 'OccurrenceUsage'],
  item: ['ItemDefinition', 'ItemUsage'],
  part: ['PartDefinition', 'PartUsage'],
  port: ['PortDefinition', 'PortUsage'],
  connection: ['ConnectionDefinition', 'ConnectionUsage'],
  flow: ['FlowDefinition', 'FlowUsage'],
  interface: ['InterfaceDefinition', 'InterfaceUsage'],
  allocation: ['AllocationDefinition', 'AllocationUsage'],
  action: ['ActionDefinition', 'ActionUsage'],
  calc: ['CalculationDefinition', 'CalculationUsage'],
  state: ['StateDefinition', 'StateUsage'],
  constraint: ['ConstraintDefinition', 'ConstraintUsage'],
  requirement: ['RequirementDefinition', 'RequirementUsage'],
  concern: ['ConcernDefinition', 'ConcernUsage'],
  case: ['CaseDefinition', 'CaseUsage'],
  analysis: ['AnalysisCaseDefinition', 'AnalysisCaseUsage'],
  verification: ['VerificationCaseDefinition', 'VerificationCaseUsage'],
  use: ['UseCaseDefinition', 'UseCaseUsage'],
  view: ['ViewDefinition', 'ViewUsage'],
  viewpoint: ['ViewpointDefinition', 'ViewpointUsage'],
  rendering: ['RenderingDefinition', 'RenderingUsage'],
  metadata: ['MetadataDefinition', 'MetadataUsage'],
})

// Bodies with a result expression at their end, by the keyword of their element.
const CALC_KEYWORDS = new Set([
  'calc', 'constraint', 'requirement', 'concern', 'case', 'analysis', 'verification', 'use', 'viewpoint', 'assert', 'require', 'assume', 'frame', 'verify', 'objective', 'include', 'satisfy',
])

const ACTION_NODE_KEYWORDS = new Set(['send', 'accept', 'assign', 'terminate', 'if', 'while', 'loop', 'for'])
const CONTROL_NODES: Record<string, string> = tableOf({ merge: 'MergeNode', decide: 'DecisionNode', join: 'JoinNode', fork: 'ForkNode' })

// The operators of KerML's expressions by precedence, loosest first (KerML 8.2.5.8.1, Table 6).
const BINARY_LEVELS: ReadonlySet<string>[] = [
  new Set(['??']),
  new Set(['implies']),
  new Set(['or', '|']),
  new Set(['xor']),
  new Set(['and', '&']),
  new Set(['==', '!=', '===', '!==']),
  new Set(['istype', 'hastype', '@', 'as', '@@', 'meta']),
  new Set(['<', '>', '<=', '>=']),
  new Set(['..']),
  new Set(['+', '-']),
  new Set(['*', '/', '%']),
  new Set(['**', '^']),
]
const CLASSIFICATION_LEVEL = 6
const ADDITIVE_LEVEL = 9
const EXPONENT_LEVEL = 11
const CLASSIFICATION_OPERATORS = BINARY_LEVELS[CLASSIFICATION_LEVEL]!
const UNARY_OPERATORS = new Set(['+', '-', '~', 'not'])
const EXPRESSION_KEYWORDS = new Set(['true', 'false', 'null', 'new', 'if', 'not', 'all', 'istype', 'hastype', 'as'])
const EXPRESSION_SYMBOLS = new Set(['(', '{', '-', '+', '~', '*', '$', '@'])

class Parser {
  private readonly tokens: SysmlToken[]
  /** The indexes, into `tokens`, of the tokens that are not trivia. */
  private readonly significant: number[]
  private readonly eof: SysmlToken
  private p = 0
  /** The first token not yet in the tree. */
  private emitted = 0
  private readonly stack: SysmlNode[] = []
  private furthest: Mismatch | undefined

  private readonly kerml: boolean

  constructor(
    private readonly text: string,
    language: SysmlLanguage,
  ) {
    this.kerml = language === 'kerml'
    this.tokens = lexSysml(text, this.kerml ? KERML_KEYWORDS : SYSML_KEYWORDS)
    this.significant = []
    for (let i = 0; i < this.tokens.length; i++) if (!isTrivia(this.tokens[i]!)) this.significant.push(i)
    this.eof = { kind: 'symbol', text: '', offset: text.length }
  }

  parse(): SysmlNode {
    const root: SysmlNode = { kind: 'Root', children: [], offset: 0, end: this.text.length }
    this.stack.push(root)
    try {
      while (!this.atEnd()) this.member('package')
    } catch (error) {
      if (error instanceof Mismatch) {
        const worst = this.furthest && this.furthest.offset > error.offset ? this.furthest : error
        throw new SysmlSyntaxError(worst.message, this.text, worst.offset)
      }
      // Thousands of parentheses or bodies inside each other run out of the stack.
      if (error instanceof RangeError) throw new SysmlSyntaxError('The text nests too deeply to read here.', this.text, this.peek().offset)
      throw error
    }
    for (let i = this.emitted; i < this.tokens.length; i++) root.children.push(this.tokens[i]!)
    root.offset = 0
    root.end = this.text.length
    return root
  }

  // ---- Tokens ------------------------------------------------------------------------------

  private peek(k = 0): SysmlToken {
    const index = this.significant[this.p + k]
    return index === undefined ? this.eof : this.tokens[index]!
  }

  private atEnd(): boolean {
    return this.p >= this.significant.length
  }

  /** Whether the token k ahead is this keyword or symbol. */
  private at(text: string, k = 0): boolean {
    const token = this.peek(k)
    return token.text === text && (token.kind === 'keyword' || token.kind === 'symbol')
  }

  private atAny(texts: ReadonlySet<string>, k = 0): boolean {
    const token = this.peek(k)
    return (token.kind === 'keyword' || token.kind === 'symbol') && texts.has(token.text)
  }

  private atName(k = 0): boolean {
    return this.peek(k).kind === 'name'
  }

  private get top(): SysmlNode {
    return this.stack[this.stack.length - 1]!
  }

  private flush(): void {
    const next = this.significant[this.p] ?? this.tokens.length
    const children = this.top.children
    for (let i = this.emitted; i < next; i++) children.push(this.tokens[i]!)
    this.emitted = next
  }

  private bump(): SysmlToken {
    const index = this.significant[this.p]
    if (index === undefined) throw this.mismatch('Expected more, found the end of the text.')
    this.flush()
    const token = this.tokens[index]!
    this.top.children.push(token)
    this.emitted = index + 1
    this.p++
    return token
  }

  private expect(text: string, what?: string): SysmlToken {
    if (!this.at(text)) throw this.expected(what ?? `'${text}'`)
    return this.bump()
  }

  private eat(text: string): boolean {
    if (!this.at(text)) return false
    this.bump()
    return true
  }

  private expectName(what = 'a name'): SysmlToken {
    if (!this.atName()) throw this.expected(what)
    return this.bump()
  }

  // ---- Nodes -------------------------------------------------------------------------------

  private open(kind: string): SysmlNode {
    this.flush()
    const node: SysmlNode = { kind, children: [], offset: this.peek().offset, end: this.peek().offset }
    this.top.children.push(node)
    this.stack.push(node)
    return node
  }

  private close(): SysmlNode {
    const node = this.stack.pop()!
    const children = node.children
    if (children.length > 0) {
      const first = children[0]!
      const last = children[children.length - 1]!
      node.offset = first.offset
      node.end = 'text' in last ? last.offset + last.text.length : last.end
    }
    return node
  }

  /** Where the next node starts among the children of the current one. */
  private mark(): number {
    this.flush()
    return this.top.children.length
  }

  /** Puts the children since `mark` into a new node, left open. */
  private wrap(mark: number, kind: string): SysmlNode {
    const top = this.top
    const node: SysmlNode = { kind, children: top.children.splice(mark), offset: 0, end: 0 }
    top.children.push(node)
    this.stack.push(node)
    return node
  }

  private node(kind: string, parse: () => void): SysmlNode {
    this.open(kind)
    parse()
    return this.close()
  }

  // ---- Errors and trying -------------------------------------------------------------------

  private describe(token: SysmlToken): string {
    if (token === this.eof) return 'the end of the text'
    const text = token.text.length > 24 ? `${token.text.slice(0, 21)}…` : token.text
    return `'${text}'`
  }

  private mismatch(message: string, offset = this.peek().offset): Mismatch {
    return new Mismatch(message, offset)
  }

  private expected(what: string): Mismatch {
    return this.mismatch(`Expected ${what}, found ${this.describe(this.peek())}.`)
  }

  private save(): Checkpoint {
    return { p: this.p, emitted: this.emitted, depth: this.stack.length, count: this.top.children.length }
  }

  private restore(checkpoint: Checkpoint): void {
    this.stack.length = checkpoint.depth
    this.top.children.length = checkpoint.count
    this.p = checkpoint.p
    this.emitted = checkpoint.emitted
  }

  /** Runs `parse`; when it does not fit or says no, steps back to where it started. */
  private attempt(parse: () => boolean): boolean {
    const checkpoint = this.save()
    try {
      if (parse()) return true
    } catch (error) {
      if (!(error instanceof Mismatch)) throw error
      if (!this.furthest || error.offset > this.furthest.offset) this.furthest = error
    }
    this.restore(checkpoint)
    return false
  }

  // ---- Names -------------------------------------------------------------------------------

  private atQualifiedName(k = 0): boolean {
    return this.atName(k) || (this.at('$', k) && this.at('::', k + 1))
  }

  /** `A::B::C`, or `$::A` from the root: stops before `::*` and `::**` of an import. */
  private qualifiedName(): SysmlNode {
    this.open('QualifiedName')
    if (this.at('$')) {
      this.bump()
      this.expect('::')
    }
    this.expectName()
    while (this.at('::') && this.atName(1)) {
      this.bump()
      this.bump()
    }
    return this.close()
  }

  /** A qualified name, or a feature chain of them: `vehicle.engine::mass`. */
  private nameOrChain(): void {
    const start = this.mark()
    this.qualifiedName()
    if (!(this.at('.') && this.atQualifiedName(1))) return
    this.wrap(start, 'FeatureChain')
    while (this.at('.') && this.atQualifiedName(1)) {
      this.bump()
      this.qualifiedName()
    }
    this.close()
  }

  /** `<shortName> name`, either part optional: nothing when neither is there. */
  private identification(): boolean {
    const short = this.at('<') && this.atName(1) && this.at('>', 2)
    if (!short && !this.atName()) return false
    this.open('Identification')
    if (short) {
      this.bump()
      this.bump()
      this.bump()
    }
    if (this.atName()) this.bump()
    this.close()
    return true
  }

  // ---- Members -----------------------------------------------------------------------------

  private body(context: BodyContext, parallel = false): void {
    this.open('Body')
    if (parallel) this.eat('parallel')
    if (this.at(';')) this.bump()
    else if (this.at('{')) {
      const open = this.bump()
      this.members(context, open)
      this.bump()
    } else throw this.expected("';' or a body in '{ }'")
    this.close()
  }

  /** The members up to the `}` that closes `open`, left to be read. */
  private members(context: BodyContext, open: SysmlToken): void {
    while (!this.at('}')) {
      if (this.atEnd()) {
        const { line, column } = lineColumn(this.text, open.offset)
        throw this.mismatch(`Expected '}' to close the '{' at line ${line}, column ${column}, found the end of the text.`)
      }
      if (context === 'calc' && this.canStartExpression() && this.attempt(() => this.resultExpression())) break
      this.member(context)
    }
  }

  private canStartExpression(): boolean {
    const token = this.peek()
    switch (token.kind) {
      case 'name':
      case 'string':
      case 'integer':
      case 'real':
        return true
      case 'keyword':
        return EXPRESSION_KEYWORDS.has(token.text)
      case 'symbol':
        return EXPRESSION_SYMBOLS.has(token.text) && token.text !== '@'
      default:
        return false
    }
  }

  /** The expression at the end of a calculation's body: it must be followed by the `}`. */
  private resultExpression(): boolean {
    this.open('ResultExpression')
    this.expression()
    this.close()
    return this.at('}')
  }

  /** One member of a namespace or a body, with its visibility, membership and modifiers. */
  private member(context: BodyContext): void {
    const token = this.peek()
    if (token.kind === 'comment') {
      this.node('Comment', () => this.bump()).element = true
      return
    }
    const node = this.open('Element')
    node.element = true
    if (this.atAny(VISIBILITY)) this.bump()
    node.kind = this.kerml ? this.kermlElement(context) : this.element(context)
    this.close()
  }

  /** The rest of a member after its visibility; says its metaclass. */
  private element(context: BodyContext): string {
    const token = this.peek()
    if (token.kind === 'comment') {
      this.bump()
      return 'Comment'
    }
    if (token.kind === 'keyword') {
      switch (token.text) {
        case 'import':
          this.bump()
          this.eat('all')
          this.importDeclaration()
          this.body('default')
          return 'Import'
        case 'expose':
          this.bump()
          this.importDeclaration()
          this.body('default')
          return 'Expose'
        case 'alias':
          this.bump()
          this.identification()
          this.expect('for')
          this.node('AliasTarget', () => this.qualifiedName())
          this.body('default')
          return 'Alias'
        case 'filter':
          this.bump()
          this.node('FilterCondition', () => this.expression())
          this.expect(';')
          return 'ElementFilter'
        case 'comment':
        case 'locale':
          this.comment()
          return 'Comment'
        case 'doc':
          this.bump()
          this.identification()
          this.locale()
          this.expectComment()
          return 'Documentation'
        case 'rep':
        case 'language':
          if (this.eat('rep')) this.identification()
          this.expect('language')
          this.expectString()
          this.expectComment()
          return 'TextualRepresentation'
        case 'variant': {
          this.bump()
          if (this.atQualifiedName()) {
            this.referenceSubsetting()
            this.specializations()
            this.body('default')
            return 'ReferenceUsage'
          }
          return this.element(context)
        }
        case 'return':
          this.bump()
          return this.element(context)
        case 'subject':
        case 'actor':
        case 'stakeholder': {
          this.bump()
          this.prefixMetadata()
          this.usage('default')
          return token.text === 'subject' ? 'ReferenceUsage' : 'PartUsage'
        }
        case 'objective':
          this.bump()
          this.prefixMetadata()
          this.usageDeclaration()
          this.valuePart()
          this.body('calc')
          return 'RequirementUsage'
        case 'require':
        case 'assume':
          this.bump()
          return this.requirementConstraint('constraint', 'ConstraintUsage')
        case 'frame':
          this.bump()
          return this.requirementConstraint('concern', 'ConcernUsage')
        case 'verify':
          this.bump()
          return this.requirementConstraint('requirement', 'RequirementUsage')
        case 'render':
          this.bump()
          return this.requirementConstraint('rendering', 'RenderingUsage')
        case 'entry':
        case 'do':
        case 'exit':
          this.bump()
          if (this.eat(';')) return 'ActionUsage'
          return this.effectUsage(true)
        case 'then':
          this.bump()
          if (this.atAny(VISIBILITY)) this.bump()
          if (this.atQualifiedName() || this.at('[')) {
            this.connectorEnd()
            this.body('default')
            return 'SuccessionAsUsage'
          }
          return this.element(context)
        case 'else':
          this.bump()
          this.connectorEnd()
          this.body('default')
          return 'TransitionUsage'
        case 'first':
          return this.firstMember()
        case 'transition':
          this.bump()
          return this.transition()
        case 'accept':
          return this.acceptOrTransition()
        case 'if':
          return this.ifOrTransition()
        case 'dependency':
          this.dependency()
          return 'Dependency'
      }
    }
    if (token.kind === 'symbol' && token.text === '[' && this.multiplicityThen()) {
      this.multiplicity()
      this.expect('then')
      this.connectorEnd()
      this.body('default')
      return 'SuccessionAsUsage'
    }
    return this.prefixedElement(context)
  }

  /** `[1] then x;`: a target succession whose source end has a multiplicity. */
  private multiplicityThen(): boolean {
    let k = 1
    while (k < 12 && !this.at(']', k) && this.peek(k) !== this.eof) k++
    return this.at(']', k) && this.at('then', k + 1)
  }

  /** A member with modifiers, prefix metadata and the keyword that says what it is. */
  private prefixedElement(context: BodyContext): string {
    const seen = new Set<string>()
    let metadata = 0
    let crossFeature = false
    for (;;) {
      if (this.atAny(MODIFIERS)) seen.add(this.bump().text)
      else if (this.at('#')) {
        this.prefixMetadata1()
        metadata++
      } else if (seen.has('end') && !crossFeature && this.startsCrossFeature()) {
        // `end [1] part x`: what stands between `end` and the keyword is the end's cross feature.
        const start = this.mark()
        this.usageDeclaration()
        this.wrap(start, 'CrossFeature')
        this.close()
        crossFeature = true
      } else break
    }
    const token = this.peek()
    if (token.kind === 'keyword' || (token.kind === 'symbol' && token.text === '@')) {
      const kind = this.keywordElement(seen)
      if (kind !== undefined) return kind
    }
    if (token.kind === 'keyword' && token.text === 'def' && (metadata > 0 || seen.has('individual'))) {
      this.bump()
      this.definition('default')
      return metadata > 0 && !seen.has('individual') ? 'Definition' : 'OccurrenceDefinition'
    }
    // No keyword: a reference usage (`x : T;`, `:>> mass = 2;`), or what the body makes of one.
    if (seen.size === 0 && metadata === 0 && token.kind !== 'name' && !this.startsUsageDeclaration()) {
      throw this.expected('a member: a package, a definition, a usage, an import or a comment')
    }
    if (context === 'metadata') {
      this.metadataBodyUsage()
      return 'ReferenceUsage'
    }
    this.usage('default')
    if (context === 'enum') return 'EnumerationUsage'
    if (seen.has('end') && context === 'interface') return 'PortUsage'
    if (seen.has('individual') || seen.has('snapshot') || seen.has('timeslice')) return 'OccurrenceUsage'
    if (metadata > 0) return 'Usage'
    return 'ReferenceUsage'
  }

  /**
   * A member of a KerML file after its visibility (KerML 8.2): what it shares with SysML (imports,
   * aliases, comments, dependencies, packages, metadata) as SysML reads it; then types, features
   * and the relationships written on their own.
   */
  private kermlElement(context: BodyContext): string {
    const token = this.peek()
    if (token.kind === 'keyword') {
      switch (token.text) {
        case 'import':
        case 'alias':
        case 'filter':
        case 'comment':
        case 'locale':
        case 'doc':
        case 'rep':
        case 'language':
        case 'dependency':
          return this.element(context)
        case 'return':
        case 'member':
          this.bump()
          return this.kermlElement(context)
        case 'featuring':
          this.bump()
          if ((this.atName() && this.at('of', 1)) || this.at('<')) {
            this.identification()
            this.expect('of')
          }
          this.node('RelationshipSource', () => this.nameOrChain())
          this.expect('by')
          this.node('RelationshipTarget', () => this.nameOrChain())
          this.body('default')
          return 'TypeFeaturing'
      }
      const declared = KERML_RELATIONSHIP_DECLARATIONS[token.text]
      if (declared !== undefined) {
        this.bump()
        this.identification()
        if (!this.atAny(new Set(declared))) throw this.expected(declared.map((word) => `'${word}'`).join(' or '))
        return this.standaloneRelationship()
      }
      if (KERML_RELATIONSHIPS[token.text] !== undefined) return this.standaloneRelationship()
    } else if (token.kind === 'comment') return this.element(context)
    const seen = new Set<string>()
    let metadata = 0
    let crossFeature = false
    for (;;) {
      if (this.atAny(KERML_MODIFIERS)) seen.add(this.bump().text)
      else if (this.at('#')) {
        this.prefixMetadata1()
        metadata++
      } else if (seen.has('end') && !crossFeature && this.startsCrossFeature()) {
        const start = this.mark()
        this.usageDeclaration()
        this.wrap(start, 'CrossFeature')
        this.close()
        crossFeature = true
      } else break
    }
    const keyword = this.peek().kind === 'keyword' || this.at('@') ? this.peek().text : ''
    if (context === 'metadata' && (keyword === 'feature' || keyword === '' || keyword === 'redefines')) {
      // In the body of metadata, `feature x = 1;` and `x = 1;` set a feature of its metaclass.
      this.metadataBodyUsage()
      return 'Feature'
    }
    if (keyword === 'package' || keyword === 'namespace') {
      this.bump()
      this.identification()
      this.body('package')
      return keyword === 'namespace' ? 'Namespace' : seen.has('library') ? 'LibraryPackage' : 'Package'
    }
    if (keyword === '@' || keyword === 'metadata') {
      this.metadataUsage()
      return 'MetadataFeature'
    }
    if (keyword === 'dependency') {
      this.dependency()
      return 'Dependency'
    }
    const type = KERML_TYPES[keyword]
    if (type !== undefined) {
      this.bump()
      const structure = keyword === 'assoc' && this.eat('struct')
      this.eat('all')
      this.identification()
      this.specializations(true)
      this.body(keyword === 'function' || keyword === 'predicate' ? 'calc' : 'default')
      return structure ? 'AssociationStructure' : type
    }
    const feature = KERML_FEATURES[keyword]
    if (feature !== undefined) {
      this.bump()
      if (keyword === 'inv' && !this.eat('true')) this.eat('false')
      this.usageDeclaration()
      this.valuePart()
      this.body(keyword === 'feature' || keyword === 'step' ? 'default' : 'calc')
      return feature
    }
    switch (keyword) {
      case 'connector':
        this.bump()
        this.kermlConnector()
        this.body('default')
        return 'Connector'
      case 'binding':
        this.bump()
        this.kermlBinary('of', '=')
        this.body('default')
        return 'BindingConnector'
      case 'succession':
        this.bump()
        if (this.eat('flow')) {
          this.eat('all')
          this.flowDeclaration('FlowEnd')
          this.body('default')
          return 'SuccessionFlow'
        }
        this.kermlBinary('first', 'then')
        this.body('default')
        return 'Succession'
      case 'flow':
        this.bump()
        this.eat('all')
        this.flowDeclaration('FlowEnd')
        this.body('default')
        return 'Flow'
      case 'multiplicity':
        this.bump()
        this.identification()
        if (this.at(':>') || this.at('subsets')) this.relationship('Subsetting', false)
        else this.multiplicity()
        this.body('default')
        return 'Multiplicity'
    }
    // No keyword: a feature (`x : T;`, `in x;`, `:>> y = 1;`, `#M f;`).
    if (seen.size === 0 && metadata === 0 && !this.startsUsageDeclaration()) {
      throw this.expected('a member: a package, a type, a feature, an import or a comment')
    }
    this.usage('default')
    return 'Feature'
  }

  /** `subtype A :> B;`, `typing x : T;`, `disjoint A from B;`, `inverse a of b;`: the two sides and what stands between them. */
  private standaloneRelationship(): string {
    const metaclass = KERML_RELATIONSHIPS[this.bump().text]!
    this.node('RelationshipSource', () => this.nameOrChain())
    if (!this.atAny(KERML_RELATIONSHIP_OPERATORS)) throw this.expected("':>', ':', ':>>', '~', 'from' or 'of'")
    if (this.bump().text === 'typed') this.expect('by')
    this.node('RelationshipTarget', () => this.nameOrChain())
    this.body('default')
    return metaclass
  }

  /** A KerML connector: `c : T from a to b`, `a to b`, `all from a to b`, `n (a, b, c)`, or a declaration alone. */
  private kermlConnector(): void {
    this.eat('all')
    if (this.eat('from')) {
      this.connectorPart()
      return
    }
    if (this.at('(')) {
      this.connectorPart()
      return
    }
    if ((this.atQualifiedName() || this.at('[')) && this.attempt(() => this.binaryEnds('to'))) return
    this.usageDeclaration()
    if (this.eat('from') || this.at('(')) this.connectorPart()
    else this.valuePart()
  }

  /** `b of x = y`, `x = y`, `of x = y`; `s first a then b`, `a then b`, `first a then b`; or a declaration alone. */
  private kermlBinary(first: string, between: string): void {
    this.eat('all')
    if (this.eat(first)) {
      this.binaryEnds(between)
      return
    }
    if ((this.atQualifiedName() || this.at('[')) && this.attempt(() => this.binaryEnds(between))) return
    this.usageDeclaration()
    if (this.eat(first)) this.binaryEnds(between)
  }

  private binaryEnds(between: string): boolean {
    this.connectorEnd()
    if (!this.at(between)) return false
    this.bump()
    this.connectorEnd()
    return true
  }

  private startsCrossFeature(): boolean {
    const token = this.peek()
    if (token.kind === 'keyword' && !(this.kerml ? KERML_MODIFIERS : MODIFIERS).has(token.text)) return false
    if (token.kind === 'symbol' && token.text === '#') return false
    // A declaration followed by a keyword: try it without keeping it.
    const checkpoint = this.save()
    let crosses = false
    try {
      this.usageDeclaration()
      const next = this.peek()
      crosses = (next.kind === 'keyword' && !['ordered', 'nonunique', 'default'].includes(next.text)) || next.text === '#'
    } catch (error) {
      if (!(error instanceof Mismatch)) throw error
    }
    this.restore(checkpoint)
    return crosses
  }

  private startsUsageDeclaration(): boolean {
    const token = this.peek()
    if (token.kind === 'name') return true
    if (this.kerml && (token.text === '~' || KERML_DECLARATION_WORDS.has(token.text))) return token.kind !== 'string'
    if (token.kind === 'symbol') return [':', ':>', ':>>', '::>', '=>', '<', '[', '=', ':='].includes(token.text)
    return token.kind === 'keyword' && ['defined', 'subsets', 'redefines', 'references', 'crosses', 'ordered', 'nonunique', 'default'].includes(token.text)
  }

  /** The element that starts with a keyword (after the modifiers); undefined when there is none. */
  private keywordElement(seen: Set<string>): string | undefined {
    const keyword = this.peek().text
    if (keyword === 'package') {
      this.bump()
      this.identification()
      this.body('package')
      return seen.has('library') ? 'LibraryPackage' : 'Package'
    }
    if (keyword === '@' || (keyword === 'metadata' && !this.at('def', 1))) {
      this.metadataUsage()
      return 'MetadataUsage'
    }
    if (keyword === 'dependency') {
      this.dependency()
      return 'Dependency'
    }
    const pair = DEFINITION_KEYWORDS[keyword]
    if (pair !== undefined) {
      const isUse = keyword === 'use'
      if (isUse && !this.at('case', 1)) throw this.mismatch("Expected 'case' after 'use'.", this.peek(1).offset)
      const definitionAt = isUse ? 2 : 1
      if (this.at('def', definitionAt)) {
        this.bump()
        if (isUse) this.bump()
        this.bump()
        const body: BodyContext = keyword === 'enum' ? 'enum' : keyword === 'interface' ? 'interface' : keyword === 'state' ? 'state' : CALC_KEYWORDS.has(keyword) ? 'calc' : 'default'
        this.definition(body)
        return pair[0]
      }
      return this.keywordUsage(keyword, pair[1])
    }
    switch (keyword) {
      case 'event':
        this.bump()
        if (this.eat('occurrence')) this.usageDeclaration()
        else {
          this.referenceSubsetting()
          this.specializations()
        }
        this.valuePart()
        this.body('default')
        return 'EventOccurrenceUsage'
      case 'message':
        this.bump()
        this.flowDeclaration('MessageEvent')
        this.body('default')
        return 'FlowUsage'
      case 'succession':
        this.bump()
        if (this.eat('flow')) {
          this.flowDeclaration('FlowEnd')
          this.body('default')
          return 'SuccessionFlowUsage'
        }
        this.usageDeclaration()
        if (this.at('first')) return this.firstMember()
        this.body('default')
        return 'SuccessionAsUsage'
      case 'connect':
        this.bump()
        this.connectorPart()
        this.body('default')
        return 'ConnectionUsage'
      case 'allocate':
        this.bump()
        this.connectorPart()
        this.body('default')
        return 'AllocationUsage'
      case 'binding':
      case 'bind':
        if (this.eat('binding')) this.usageDeclaration()
        if (this.eat('bind')) {
          this.connectorEnd()
          this.expect('=')
          this.connectorEnd()
        }
        this.body('default')
        return 'BindingConnectorAsUsage'
      case 'perform':
        this.bump()
        this.referenceOrDeclaration('action')
        this.valuePart()
        this.body('default')
        return 'PerformActionUsage'
      case 'exhibit':
        this.bump()
        this.referenceOrDeclaration('state')
        this.valuePart()
        this.body('state', true)
        return 'ExhibitStateUsage'
      case 'include':
        this.bump()
        if (this.at('use')) {
          this.bump()
          this.expect('case')
          this.usageDeclaration()
        } else {
          this.referenceSubsetting()
          this.specializations()
        }
        this.valuePart()
        this.body('calc')
        return 'IncludeUseCaseUsage'
      case 'assert':
        this.bump()
        this.eat('not')
        if (this.at('satisfy')) return this.satisfy()
        this.referenceOrDeclaration('constraint')
        this.valuePart()
        this.body('calc')
        return 'AssertConstraintUsage'
      case 'satisfy':
        return this.satisfy()
      case 'not':
        // `not satisfy r;`: negated without `assert`, as the spec's examples write it too.
        if (!this.at('satisfy', 1)) return undefined
        this.bump()
        return this.satisfy()
      case 'accept':
        return this.acceptOrTransition()
      case 'if':
        return this.ifOrTransition()
      case 'send':
      case 'assign':
      case 'terminate':
      case 'while':
      case 'loop':
      case 'for':
        return this.actionNode()
      case 'first':
        return this.firstMember()
      case 'transition':
        this.bump()
        return this.transition()
    }
    const control = CONTROL_NODES[keyword]
    if (control !== undefined) {
      this.bump()
      this.usageDeclaration()
      this.body('default')
      return control
    }
    return undefined
  }

  /** A definition after its `def`: its name, what it specializes and its body. */
  private definition(body: BodyContext): void {
    this.identification()
    this.specializations(true)
    this.body(body, body === 'state')
  }

  /** A usage after its keyword, by the keyword. */
  private keywordUsage(keyword: string, metaclass: string): string {
    this.bump()
    if (keyword === 'use') this.bump()
    switch (keyword) {
      case 'action':
        this.usageDeclaration()
        if (this.atAny(ACTION_NODE_KEYWORDS)) return this.actionNode()
        this.valuePart()
        this.body('default')
        return metaclass
      case 'state':
        this.usageDeclaration()
        this.valuePart()
        this.body('state', true)
        return metaclass
      case 'calc':
      case 'constraint':
      case 'requirement':
      case 'concern':
      case 'case':
      case 'analysis':
      case 'verification':
      case 'use':
      case 'viewpoint':
        this.usageDeclaration()
        this.valuePart()
        this.body('calc')
        return metaclass
      case 'connection':
        this.usageDeclaration()
        this.valuePart()
        if (this.eat('connect')) this.connectorPart()
        this.body('default')
        return metaclass
      case 'interface':
        if (!this.attempt(() => this.interfacePartFirst())) {
          this.usageDeclaration()
          this.valuePart()
          if (this.eat('connect')) this.connectorPart()
        }
        this.body('interface')
        return metaclass
      case 'allocation':
        this.usageDeclaration()
        if (this.eat('allocate')) this.connectorPart()
        this.body('default')
        return metaclass
      case 'flow':
        this.flowDeclaration('FlowEnd')
        this.body('default')
        return metaclass
      default:
        this.usage('default')
        return metaclass
    }
  }

  private interfacePartFirst(): boolean {
    if (this.at('(')) {
      this.connectorPart()
      return true
    }
    this.connectorEnd()
    if (!this.at('to')) return false
    this.bump()
    this.connectorEnd()
    return true
  }

  /** `Identification FeatureSpecializationPart? ValuePart? Body`. */
  private usage(body: BodyContext): void {
    this.usageDeclaration()
    this.valuePart()
    this.body(body)
  }

  /** A name, the short name before it, and what it is defined by, subsets, redefines and its multiplicity. */
  private usageDeclaration(): void {
    if (this.kerml) this.eat('all')
    this.identification()
    this.specializations()
  }

  /** `#Safety #Security`: metadata written as a keyword. */
  private prefixMetadata(): void {
    while (this.at('#')) this.prefixMetadata1()
  }

  private prefixMetadata1(): void {
    this.open('PrefixMetadata')
    this.bump()
    this.qualifiedName()
    this.close()
  }

  /**
   * The specializations of a definition or a usage, and a usage's multiplicity, in any order. A
   * definition's `:>` is a specialization, a usage's a subsetting.
   */
  private specializations(definition = false): void {
    for (;;) {
      const token = this.peek()
      if (token.kind !== 'symbol' && token.kind !== 'keyword') return
      switch (token.text) {
        case ':':
        case 'defined':
        case 'typed':
          this.relationship('Typing', true)
          break
        case '~':
        case 'conjugates':
          if (!this.kerml) return
          this.relationship('Conjugation', false)
          break
        case 'disjoint':
          this.relationship('Disjoining', true)
          break
        case 'unions':
          this.relationship('Unioning', true)
          break
        case 'intersects':
          this.relationship('Intersecting', true)
          break
        case 'differences':
          this.relationship('Differencing', true)
          break
        case 'chains':
          this.relationship('Chaining', false)
          break
        case 'inverse':
          this.relationship('Inverting', false)
          break
        case 'featured':
          this.relationship('Featuring', true)
          break
        case ':>':
        case 'subsets':
        case 'specializes':
          this.relationship(definition ? 'Specialization' : 'Subsetting', true)
          break
        case ':>>':
        case 'redefines':
          this.relationship('Redefinition', true)
          break
        case '::>':
        case 'references':
          this.relationship('ReferenceSubsetting', false)
          break
        case '=>':
        case 'crosses':
          this.relationship('CrossSubsetting', false)
          break
        case '[':
          this.multiplicity()
          break
        case 'ordered':
        case 'nonunique':
          this.bump()
          break
        default:
          return
      }
    }
  }

  /** One kind of relationship with its targets: `: A, B`, `:> x`, `defined by T`. */
  private relationship(kind: string, list: boolean): void {
    this.open(kind)
    const second = TWO_WORDS[this.peek().text]
    this.bump()
    if (second !== undefined) this.expect(second)
    this.relationshipTarget(kind)
    while (list && this.at(',')) {
      this.bump()
      this.relationshipTarget(kind)
    }
    this.close()
  }

  private relationshipTarget(kind: string): void {
    if (kind === 'Typing' && this.at('~')) {
      this.open('ConjugatedTyping')
      this.bump()
      this.qualifiedName()
      this.close()
      return
    }
    if (!this.atQualifiedName()) throw this.expected('a name')
    this.nameOrChain()
  }

  /** `[1]`, `[0..*]`, `[n]`: its bounds as expressions above a range. */
  private multiplicity(): void {
    this.open('Multiplicity')
    this.expect('[')
    this.binary(ADDITIVE_LEVEL)
    if (this.eat('..')) this.binary(ADDITIVE_LEVEL)
    this.expect(']')
    this.close()
  }

  /** `= value`, `:= initial value`, `default = value`. */
  private valuePart(): void {
    if (!(this.at('=') || this.at(':=') || this.at('default'))) return
    this.open('FeatureValue')
    if (this.eat('default')) {
      if (!this.eat('=')) this.eat(':=')
    } else this.bump()
    this.expression()
    this.close()
  }

  /** The reference a usage starts with instead of a name: `perform providePower;`, `variant manual;`. */
  private referenceSubsetting(): void {
    this.open('ReferenceSubsetting')
    if (!this.atQualifiedName()) throw this.expected('a name')
    this.nameOrChain()
    this.close()
  }

  /** `perform action a : A` or `perform a.b`: a declaration after the keyword, else a reference. */
  private referenceOrDeclaration(keyword: string): void {
    if (this.eat(keyword)) this.usageDeclaration()
    else {
      this.referenceSubsetting()
      this.specializations()
    }
  }

  /** `require constraint { … }`, `frame c;`, `verify requirement r : R;`, `render asTree;`. */
  private requirementConstraint(keyword: string, metaclass: string): string {
    if (this.at(keyword) || this.at('#')) {
      this.prefixMetadata()
      this.eat(keyword)
      this.usageDeclaration()
      this.valuePart()
      this.body(keyword === 'rendering' ? 'default' : 'calc')
      return metaclass
    }
    this.referenceSubsetting()
    this.specializations()
    this.body(keyword === 'rendering' ? 'default' : 'calc')
    return metaclass
  }

  private satisfy(): string {
    this.expect('satisfy')
    this.referenceOrDeclaration('requirement')
    this.valuePart()
    if (this.at('by')) {
      this.open('SatisfactionSubject')
      this.bump()
      this.nameOrChain()
      this.close()
    }
    this.body('calc')
    return 'SatisfyRequirementUsage'
  }

  /** `@Safety;`, `metadata m : M about a, b { … }`. */
  private metadataUsage(): void {
    this.bump()
    const named =
      (this.atName() && (this.at(':', 1) || this.typedBy(1))) || (this.at('<') && this.atName(1) && this.at('>', 2)) || this.at(':') || this.typedBy(0)
    if (named) {
      this.identification()
      this.open('Typing')
      if (this.at(':')) this.bump()
      else if (this.typedBy(0)) {
        this.bump()
        this.bump()
      } else throw this.expected("':'")
      this.nameOrChain()
      this.close()
    } else {
      this.open('Typing')
      if (!this.atQualifiedName()) throw this.expected('the name of a metadata definition')
      this.nameOrChain()
      this.close()
    }
    this.about()
    this.body('metadata')
  }

  private typedBy(k: number): boolean {
    const token = this.peek(k)
    return (token.kind === 'name' || token.kind === 'keyword') && token.text === 'typed' && this.at('by', k + 1)
  }

  /** `about a, b`: what a comment or metadata is about. */
  private about(): void {
    if (!this.at('about')) return
    this.open('About')
    this.bump()
    this.qualifiedName()
    while (this.eat(',')) this.qualifiedName()
    this.close()
  }

  /** In the body of metadata: `x = 1;`, `:>> x = 1;`, `ref x : T;` redefine the features of its definition. */
  private metadataBodyUsage(): void {
    if (this.kerml) this.eat('feature')
    this.open('Redefinition')
    if (!this.eat(':>>')) this.eat('redefines')
    this.nameOrChain()
    this.close()
    this.specializations()
    this.valuePart()
    this.body('metadata')
  }

  private comment(): void {
    if (this.eat('comment')) {
      this.identification()
      this.about()
    }
    this.locale()
    this.expectComment()
  }

  private locale(): void {
    if (this.eat('locale')) this.expectString()
  }

  private expectComment(): void {
    if (this.peek().kind !== 'comment') throw this.expected('a comment in /* */')
    this.bump()
  }

  private expectString(): void {
    if (this.peek().kind !== 'string') throw this.expected('a string in double quotes')
    this.bump()
  }

  /** `dependency d from a, b to c;` or `dependency a to c;`. */
  private dependency(): void {
    this.expect('dependency')
    const declared = this.at('from') || (this.atName() && this.at('from', 1)) || (this.at('<') && this.atName(1) && this.at('>', 2))
    if (declared) {
      this.identification()
      this.expect('from')
    }
    this.open('DependencyClients')
    this.qualifiedName()
    while (this.eat(',')) this.qualifiedName()
    this.close()
    this.expect('to')
    this.open('DependencySuppliers')
    this.qualifiedName()
    while (this.eat(',')) this.qualifiedName()
    this.close()
    this.body('default')
  }

  /** `A::B`, `A::*`, `A::**`, `A::*::**`, with filters: `A::*[@Safety]`. */
  private importDeclaration(): void {
    this.open('ImportTarget')
    this.qualifiedName()
    if (this.at('::') && this.at('*', 1)) {
      this.bump()
      this.bump()
    }
    if (this.at('::') && this.at('**', 1)) {
      this.bump()
      this.bump()
    }
    this.close()
    while (this.at('[')) {
      this.open('FilterCondition')
      this.bump()
      this.expression()
      this.expect(']')
      this.close()
    }
  }

  // ---- Connections, flows, successions -----------------------------------------------------

  /** An end of a connection: `[1] name ::> a.b`, or just `a.b`. */
  private connectorEnd(): SysmlNode {
    this.open('ConnectorEnd')
    if (this.at('[')) this.multiplicity()
    if (this.atName() && (this.at('::>', 1) || this.at('references', 1))) {
      this.bump()
      this.bump()
    }
    if (!this.atQualifiedName()) throw this.expected('the name of what the end connects')
    this.nameOrChain()
    return this.close()
  }

  /** `a to b`, or `(a, b, c)`. */
  private connectorPart(): void {
    if (this.at('(')) {
      this.bump()
      this.connectorEnd()
      this.expect(',')
      this.connectorEnd()
      while (this.eat(',')) this.connectorEnd()
      this.expect(')')
      return
    }
    this.connectorEnd()
    this.expect('to')
    this.connectorEnd()
  }

  /** A flow's or a message's declaration: `f of T from a.x to b.y`, or just `a.x to b.y`. */
  private flowDeclaration(endKind: string): void {
    const end = () => this.node(endKind, () => this.nameOrChain())
    if (
      this.atQualifiedName() &&
      this.attempt(() => {
        end()
        if (!this.at('to')) return false
        this.bump()
        end()
        return true
      })
    ) {
      return
    }
    this.usageDeclaration()
    this.valuePart()
    if (this.at('of')) {
      this.open('Payload')
      this.bump()
      this.payload()
      this.close()
    }
    if (this.eat('from')) {
      end()
      this.expect('to')
      end()
    }
  }

  /** What a flow carries or an action accepts: `x : T`, `T`, `[1] T`, `T [1]`. */
  private payload(): void {
    if (this.at('[')) {
      this.multiplicity()
      this.node('Typing', () => this.nameOrChain())
      return
    }
    const declared =
      (this.atName() && this.startsSpecializationAt(1)) || (this.at('<') && this.atName(1) && this.at('>', 2)) || this.startsSpecializationAt(0)
    if (declared) {
      this.usageDeclaration()
      this.valuePart()
      return
    }
    this.open('Typing')
    this.nameOrChain()
    this.close()
    if (this.at('[')) this.multiplicity()
  }

  private startsSpecializationAt(k: number): boolean {
    const token = this.peek(k)
    if (token.kind === 'symbol') return [':', ':>', ':>>', '::>', '=>', '=', ':='].includes(token.text) || (token.text === '[' && k === 0)
    return token.kind === 'keyword' && ['defined', 'subsets', 'redefines', 'references', 'crosses', 'ordered', 'nonunique', 'default'].includes(token.text)
  }

  /** `first start;`, `first a then b;`, `first a if g then b;`, after `succession s` too. */
  private firstMember(): string {
    this.expect('first')
    const first = this.connectorEnd()
    if (this.at('then')) {
      this.bump()
      this.connectorEnd()
      this.body('default')
      return 'SuccessionAsUsage'
    }
    if (this.at('if')) {
      first.kind = 'Source'
      this.guard()
      this.expect('then')
      this.connectorEnd()
      this.body('default')
      return 'TransitionUsage'
    }
    this.body('default')
    return 'InitialNode'
  }

  // ---- Actions and states ------------------------------------------------------------------

  /** An action node after its optional `action` declaration: send, accept, assign, terminate, if, while, loop, for. */
  private actionNode(): string {
    const keyword = this.peek().text
    switch (keyword) {
      case 'send':
        this.bump()
        if (!this.at('via') && !this.at('to') && !this.at(';') && !this.at('{')) this.nodeParameter('Payload')
        if (this.at('via')) this.nodeParameter('Via', true)
        if (this.at('to')) this.nodeParameter('To', true)
        this.body('default')
        return 'SendActionUsage'
      case 'accept':
        return this.acceptOrTransition()
      case 'assign':
        this.bump()
        this.node('AssignmentTarget', () => this.primary())
        this.expect(':=')
        this.nodeParameter('Value')
        this.body('default')
        return 'AssignmentActionUsage'
      case 'terminate':
        this.bump()
        if (!this.at(';') && !this.at('{')) this.nodeParameter('Payload')
        this.body('default')
        return 'TerminateActionUsage'
      case 'if':
        return this.ifOrTransition()
      case 'while':
      case 'loop':
        if (this.eat('while')) this.node('Condition', () => this.expression())
        else this.bump()
        this.actionBodyParameter()
        if (this.at('until')) {
          this.open('Until')
          this.bump()
          this.expression()
          this.expect(';')
          this.close()
        }
        return 'WhileLoopActionUsage'
      case 'for':
        this.bump()
        this.node('ForVariable', () => {
          if (!this.identification()) throw this.expected('the name of the loop variable')
          this.specializations()
        })
        this.expect('in')
        this.nodeParameter('Collection')
        this.actionBodyParameter()
        return 'ForLoopActionUsage'
    }
    throw this.expected('an action')
  }

  private nodeParameter(kind: string, keyword = false): void {
    this.open(kind)
    if (keyword) this.bump()
    this.expression()
    this.close()
  }

  /** `{ … }` or `action a { … }`: the body of an if or a loop. */
  private actionBodyParameter(): void {
    this.open('ActionBodyParameter')
    if (this.eat('action')) this.usageDeclaration()
    const open = this.expect('{', "a body in '{ }'")
    this.members('default', open)
    this.bump()
    this.close()
  }

  /** `if c { … } else { … }`, or in a state or an action: `if c then s;`. */
  private ifOrTransition(): string {
    this.guard()
    if (this.at('then') || this.at('do')) {
      this.effect()
      this.expect('then')
      this.connectorEnd()
      this.body('default')
      return 'TransitionUsage'
    }
    this.actionBodyParameter()
    if (this.at('else')) {
      this.open('Else')
      this.bump()
      if (this.at('if')) this.node('IfActionUsage', () => this.ifOrTransition()).element = true
      else this.actionBodyParameter()
      this.close()
    }
    return 'IfActionUsage'
  }

  private guard(): void {
    this.open('Guard')
    this.expect('if')
    this.expression()
    this.close()
  }

  private effect(): void {
    if (!this.at('do')) return
    this.open('Effect')
    this.bump()
    const effect = this.open('Element')
    effect.element = true
    effect.kind = this.effectUsage(false)
    this.close()
    this.close()
  }

  /** `accept s : Signal via p` as an action, or followed by `then`, `if` or `do` as a transition. */
  private acceptOrTransition(): string {
    this.trigger()
    if (this.at('if') || this.at('do') || this.at('then')) {
      if (this.at('if')) this.guard()
      this.effect()
      this.expect('then')
      this.connectorEnd()
      this.body('default')
      return 'TransitionUsage'
    }
    this.body('default')
    return 'AcceptActionUsage'
  }

  /** `accept Signal`, `accept s : Signal via port`, `accept after 5 [s]`, `accept when hot`. */
  private trigger(): void {
    this.open('Trigger')
    this.expect('accept')
    const triggerAt = (k: number) => this.at('at', k) || this.at('after', k) || this.at('when', k)
    if (!triggerAt(0)) {
      this.open('Payload')
      if (this.atName() && triggerAt(1)) this.identification()
      else this.payload()
      this.close()
    }
    if (triggerAt(0)) this.triggerValue()
    if (this.at('via')) this.nodeParameter('Via', true)
    this.close()
  }

  private triggerValue(): void {
    this.open('TriggerValue')
    this.bump()
    this.expression()
    this.close()
  }

  /**
   * What an `entry`, a `do` or an `exit` does, or a transition's effect: `send x to y`,
   * `accept s`, `assign a := b`, `action a { … }`, or a reference to an action. A state's own
   * needs `;` or a body; a transition's may have a body.
   */
  private effectUsage(bodyRequired: boolean): string {
    const keyword = this.peek().text
    let metaclass: string
    if (this.at('send') || this.at('assign')) {
      metaclass = this.actionNodeWithoutBody(keyword)
    } else if (this.at('accept')) {
      this.trigger()
      metaclass = 'AcceptActionUsage'
    } else if (this.at('action')) {
      this.bump()
      this.usageDeclaration()
      if (this.atAny(ACTION_NODE_KEYWORDS)) metaclass = this.actionNodeWithoutBody(this.peek().text)
      else {
        this.valuePart()
        metaclass = 'PerformActionUsage'
      }
    } else {
      this.referenceSubsetting()
      this.specializations()
      this.valuePart()
      metaclass = 'PerformActionUsage'
    }
    if (bodyRequired) this.body('default')
    else if (this.at('{')) this.body('default')
    return metaclass
  }

  private actionNodeWithoutBody(keyword: string): string {
    if (keyword === 'send') {
      this.bump()
      if (!this.at('via') && !this.at('to') && !this.at(';') && !this.at('{') && !this.at('then')) this.nodeParameter('Payload')
      if (this.at('via')) this.nodeParameter('Via', true)
      if (this.at('to')) this.nodeParameter('To', true)
      return 'SendActionUsage'
    }
    if (keyword === 'assign') {
      this.bump()
      this.node('AssignmentTarget', () => this.primary())
      this.expect(':=')
      this.nodeParameter('Value')
      return 'AssignmentActionUsage'
    }
    if (keyword === 'accept') {
      this.trigger()
      return 'AcceptActionUsage'
    }
    throw this.expected("'send', 'accept' or 'assign'")
  }

  /** After `transition`: `t first s1 accept e if g do a then s2;`, most parts optional. */
  private transition(): string {
    if (this.at('first')) {
      this.bump()
      this.node('Source', () => this.nameOrChain())
    } else if (this.atQualifiedName() || this.at('<') || this.startsSpecializationAt(0)) {
      const declared = this.attempt(() => {
        this.usageDeclaration()
        if (!this.at('first')) return false
        this.bump()
        this.node('Source', () => this.nameOrChain())
        return true
      })
      if (!declared) this.node('Source', () => this.nameOrChain())
    }
    if (this.at('accept')) this.trigger()
    if (this.at('if')) this.guard()
    this.effect()
    this.expect('then')
    this.connectorEnd()
    this.body('default')
    return 'TransitionUsage'
  }

  // ---- Expressions -------------------------------------------------------------------------

  private expression(): void {
    if (this.at('if')) {
      this.open('ConditionalExpression')
      this.bump()
      this.binary(0)
      this.expect('?')
      this.expression()
      this.expect('else')
      this.expression()
      this.close()
      return
    }
    this.binary(0)
  }

  /** The binary operators from `level` on, by precedence; all group to the left but `**` and `^`. */
  private binary(level: number): void {
    if (level >= BINARY_LEVELS.length) {
      this.unary()
      return
    }
    const operators = BINARY_LEVELS[level]!
    const start = this.mark()
    this.binary(level + 1)
    while (this.atAny(operators)) {
      if (level === CLASSIFICATION_LEVEL) {
        this.wrap(start, this.at('@@') || this.at('meta') ? 'MetaclassificationExpression' : 'ClassificationExpression')
        this.bump()
        this.typeReference()
        this.close()
        continue
      }
      this.wrap(start, 'OperatorExpression')
      this.bump()
      if (level === EXPONENT_LEVEL) this.binary(level)
      else this.binary(level + 1)
      this.close()
      if (level === EXPONENT_LEVEL) break
    }
  }

  private typeReference(): void {
    if (!this.atQualifiedName()) throw this.expected('the name of a type')
    this.nameOrChain()
  }

  private unary(): void {
    if (this.atAny(UNARY_OPERATORS)) {
      this.open('OperatorExpression')
      this.bump()
      this.unary()
      this.close()
      return
    }
    if (this.atAny(CLASSIFICATION_OPERATORS) && !this.at('@@') && !this.at('meta')) {
      // `istype T`, `@T`: a classification of the context.
      this.open('ClassificationExpression')
      this.bump()
      this.typeReference()
      this.close()
      return
    }
    if (this.at('all')) {
      this.open('ExtentExpression')
      this.bump()
      this.typeReference()
      this.close()
      return
    }
    this.primary()
  }

  /** A base expression and what follows it: `.x`, `.{ … }`, `.?{ … }`, `->f(…)`, `[ … ]`, `#( … )`, `.metadata`. */
  private primary(): void {
    const start = this.mark()
    this.base()
    for (;;) {
      if (this.at('.')) {
        const next = this.peek(1)
        if (next.text === 'metadata' && next.kind === 'keyword') {
          this.wrap(start, 'MetadataAccessExpression')
          this.bump()
          this.bump()
          this.close()
        } else if (next.text === '{' && next.kind === 'symbol') {
          this.wrap(start, 'CollectExpression')
          this.bump()
          this.bodyExpression()
          this.close()
        } else if (this.atQualifiedName(1)) {
          this.wrap(start, 'FeatureChainExpression')
          this.bump()
          this.qualifiedName()
          this.close()
          if (this.at('(')) {
            this.wrap(start, 'InvocationExpression')
            this.argumentList()
            this.close()
          }
        } else throw this.mismatch(`Expected a name after '.', found ${this.describe(next)}.`, next.offset)
      } else if (this.at('.?')) {
        this.wrap(start, 'SelectExpression')
        this.bump()
        this.bodyExpression()
        this.close()
      } else if (this.at('->')) {
        this.wrap(start, 'FunctionOperationExpression')
        this.bump()
        this.typeReference()
        if (this.at('{')) this.bodyExpression()
        else if (this.at('(')) this.argumentList()
        else if (this.atQualifiedName()) this.nameOrChain()
        else throw this.expected("an argument list in '( )', a body in '{ }' or the name of a function")
        this.close()
      } else if (this.at('[')) {
        this.wrap(start, 'BracketExpression')
        this.bump()
        this.sequence(']')
        this.expect(']')
        this.close()
      } else if (this.at('#') && this.at('(', 1)) {
        this.wrap(start, 'IndexExpression')
        this.bump()
        this.bump()
        this.sequence(')')
        this.expect(')')
        this.close()
      } else return
    }
  }

  /** Expressions separated by commas, a comma at the end allowed. */
  private sequence(close: string): void {
    this.expression()
    while (this.eat(',')) {
      if (this.at(close)) return
      this.expression()
    }
  }

  private base(): void {
    const token = this.peek()
    switch (token.kind) {
      case 'integer':
      case 'real':
      case 'string':
        this.node('LiteralExpression', () => this.bump())
        return
      case 'name':
        this.featureReferenceOrInvocation()
        return
      case 'keyword':
        if (token.text === 'true' || token.text === 'false') {
          this.node('LiteralExpression', () => this.bump())
          return
        }
        if (token.text === 'null') {
          this.node('NullExpression', () => this.bump())
          return
        }
        if (token.text === 'new') {
          this.open('ConstructorExpression')
          this.bump()
          this.typeReference()
          this.argumentList()
          this.close()
          return
        }
        break
      case 'symbol':
        if (token.text === '*') {
          this.node('LiteralExpression', () => this.bump())
          return
        }
        if (token.text === '$') {
          this.featureReferenceOrInvocation()
          return
        }
        if (token.text === '{') {
          this.bodyExpression()
          return
        }
        if (token.text === '(') {
          if (this.at(')', 1)) {
            this.open('NullExpression')
            this.bump()
            this.bump()
            this.close()
            return
          }
          this.open('SequenceExpression')
          this.bump()
          this.sequence(')')
          this.expect(')')
          this.close()
          return
        }
        break
    }
    throw this.expected('an expression')
  }

  private featureReferenceOrInvocation(): void {
    const start = this.mark()
    this.qualifiedName()
    if (this.at('(')) {
      this.wrap(start, 'InvocationExpression')
      this.argumentList()
    } else this.wrap(start, 'FeatureReferenceExpression')
    this.close()
  }

  /** `(1, 2)` or `(x = 1, y = 2)`. */
  private argumentList(): void {
    this.open('ArgumentList')
    this.expect('(')
    if (!this.at(')')) {
      this.argument()
      while (this.eat(',')) this.argument()
    }
    this.expect(')')
    this.close()
  }

  private argument(): void {
    if (this.atName() && this.at('=', 1)) {
      this.open('NamedArgument')
      this.bump()
      this.bump()
      this.expression()
      this.close()
      return
    }
    this.expression()
  }

  /** `{ in x; x > 0 }`: a body with parameters and a result. */
  private bodyExpression(): void {
    this.open('BodyExpression')
    const open = this.expect('{')
    this.members('calc', open)
    this.bump()
    this.close()
  }
}

/** The concrete syntax tree of a SysML v2 text. Throws `SysmlSyntaxError` where it does not read. */
export function parseSysmlTree(text: string, language: SysmlLanguage = 'sysml'): SysmlNode {
  return new Parser(text, language).parse()
}
