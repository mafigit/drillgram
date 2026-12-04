import { EmbeddedActionsParser, EOF, Lexer, createToken, tokenMatcher } from 'chevrotain'
import type { IParserErrorMessageProvider, IToken, TokenType } from 'chevrotain'

// OCL 2.4 (OMG formal/14-02-03), the concrete syntax of constraints, read by our own parser on
// Chevrotain (UML 10/15). The spike of 2026-12-02 tried @stekoe/ocl.js first: it has no collection
// literals, no iterate, no div and mod and no allInstances, its null compares as JavaScript's does,
// the columns of its operators are off by their length and its package points `import` at a file
// it does not ship. So the language is ours, and so is its evaluator (oclEvaluate.ts).
//
// - A text is a constraint: one or more `context` declarations, each with its clauses (inv, pre,
//   post, body, derive, init, def), or, on a note stuck on its element, the clauses alone, whose
//   context is that element (`inv: self.age >= 0`).
// - What does not parse says where: the line and the column of the first token that does not fit,
//   counted from 1 as a person counts them, the end of the text where it ends too soon.
// - Each node of an expression keeps its text as written (`text`), for what the hints say.

/** Where a text does not parse, and why. */
export interface OclSyntaxError {
  /** What was expected there and what was found, in words. */
  message: string
  /** From 1. */
  line: number
  /** From 1: the first character of the token that does not fit, or the one after the end. */
  column: number
  /** From 0, into the text. */
  offset: number
}

export type OclParsed<T> = { ok: true; value: T } | { ok: false; error: OclSyntaxError }

/** A variable as declared: by a let, an iterator, a parameter. */
export interface OclVariable {
  name: string
  type?: string
}

/** An expression of OCL, each node with its text as written. */
export type OclExpression = { text: string } & (
  | { node: 'literal'; value: number | string | boolean | null; type: 'Integer' | 'Real' | 'String' | 'Boolean' | 'OclVoid' | 'OclInvalid' }
  | { node: 'variable'; name: string; pre?: true }
  | { node: 'enum'; path: string[] }
  | { node: 'property'; source: OclExpression; name: string; pre?: true }
  /** `implicit`: called without a source (`fee(30)`), on the implicit object as a bare name is read; its source is then `self`. */
  | { node: 'call'; source: OclExpression; name: string; args: OclExpression[]; pre?: true; implicit?: true }
  | { node: 'arrow'; source: OclExpression; name: string; args: OclExpression[] }
  | { node: 'iterator'; source: OclExpression; name: string; variables: OclVariable[]; accumulator?: OclVariable & { init: OclExpression }; body: OclExpression }
  | { node: 'unary'; op: '-' | 'not'; operand: OclExpression }
  | { node: 'binary'; op: OclBinaryOperator; left: OclExpression; right: OclExpression }
  | { node: 'if'; condition: OclExpression; then: OclExpression; else: OclExpression }
  | { node: 'let'; variables: (OclVariable & { init: OclExpression })[]; body: OclExpression }
  | { node: 'collection'; kind: OclCollectionKind; items: ({ item: OclExpression } | { from: OclExpression; to: OclExpression })[] }
  | { node: 'tuple'; parts: (OclVariable & { value: OclExpression })[] }
)

export type OclBinaryOperator = 'implies' | 'or' | 'xor' | 'and' | '=' | '<>' | '<' | '>' | '<=' | '>=' | '+' | '-' | '*' | '/' | 'div' | 'mod'
export type OclCollectionKind = 'Set' | 'Bag' | 'Sequence' | 'OrderedSet' | 'Collection'

/** What a clause of a constraint is: an invariant, a pre- or postcondition, a body, a derivation, an initial value, a definition. */
export type OclClauseKind = 'inv' | 'pre' | 'post' | 'body' | 'derive' | 'init' | 'def'

export interface OclClause {
  kind: OclClauseKind
  /** Its name, when it has one: `inv adult: …`. A definition's is what it defines. */
  name?: string
  /** Of a definition of an operation (`def: fee(amount : Integer) : Integer = …`): its parameters. */
  parameters?: OclVariable[]
  /** Of a definition: its type, as written. */
  type?: string
  expression: OclExpression
  /** The expression as written, trimmed. */
  source: string
}

/** One `context` declaration, or the clauses of a text without one. */
export interface OclContext {
  /** The classifier, by its last name (`Shop::Order` is `Order`); absent for clauses without a context. */
  classifier?: string
  /** What `self` is called besides self: `context p : Person`. */
  self?: string
  operation?: { name: string; parameters: OclVariable[]; returnType?: string }
  property?: { name: string; type?: string }
  clauses: OclClause[]
}

export interface OclDocument {
  contexts: OclContext[]
}

// The tokens. Keywords are reserved, as OCL reserves them; a name that is one is written `_'and'`.

const Identifier = createToken({ name: 'Identifier', pattern: /[A-Za-z_][A-Za-z0-9_]*|_'(?:[^'\\]|\\.)*'/ })
// A token's name starts upper case, as no rule's does: Chevrotain wants them apart.
const keyword = (word: string, label = `'${word}'`) => createToken({ name: `Keyword${word.charAt(0).toUpperCase()}${word.slice(1)}`, pattern: new RegExp(word), longer_alt: Identifier, label })
const Context = keyword('context')
const Inv = keyword('inv')
const Pre = keyword('pre')
const Post = keyword('post')
const Body = keyword('body')
const Derive = keyword('derive')
const Init = keyword('init')
const Def = keyword('def')
const Package = keyword('package')
const EndPackage = keyword('endpackage')
const Let = keyword('let')
const In = keyword('in')
const If = keyword('if')
const Then = keyword('then')
const Else = keyword('else')
const EndIf = keyword('endif')
const And = keyword('and')
const Or = keyword('or')
const Xor = keyword('xor')
const Not = keyword('not')
const Implies = keyword('implies')
const Div = keyword('div')
const Mod = keyword('mod')
const True = keyword('true')
const False = keyword('false')
const Null = keyword('null')
const Invalid = keyword('invalid')
const CollectionKind = createToken({ name: 'CollectionKind', pattern: Lexer.NA })
const collection = (word: OclCollectionKind) => createToken({ name: word, pattern: new RegExp(word), longer_alt: Identifier, categories: CollectionKind, label: `'${word}'` })
const SetKind = collection('Set')
const BagKind = collection('Bag')
const SequenceKind = collection('Sequence')
const OrderedSetKind = collection('OrderedSet')
const CollectionWord = collection('Collection')
const TupleWord = keyword('Tuple')

const punctuation = (name: string, pattern: RegExp, label: string) => createToken({ name, pattern, label })
const Arrow = punctuation('Arrow', /->/, "'->'")
const DoubleColon = punctuation('DoubleColon', /::/, "'::'")
const Range = punctuation('Range', /\.\./, "'..'")
const LessEq = punctuation('LessEq', /<=/, "'<='")
const GreaterEq = punctuation('GreaterEq', />=/, "'>='")
const NotEq = punctuation('NotEq', /<>/, "'<>'")
const Less = punctuation('Less', /</, "'<'")
const Greater = punctuation('Greater', />/, "'>'")
const Equals = punctuation('Equals', /=/, "'='")
const Colon = punctuation('Colon', /:/, "':'")
const Dot = punctuation('Dot', /\./, "'.'")
const Comma = punctuation('Comma', /,/, "','")
const Semicolon = punctuation('Semicolon', /;/, "';'")
const Pipe = punctuation('Pipe', /\|/, "'|'")
const LParen = punctuation('LParen', /\(/, "'('")
const RParen = punctuation('RParen', /\)/, "')'")
const LCurly = punctuation('LCurly', /\{/, "'{'")
const RCurly = punctuation('RCurly', /\}/, "'}'")
const Plus = punctuation('Plus', /\+/, "'+'")
const Minus = punctuation('Minus', /-/, "'-'")
const Star = punctuation('Star', /\*/, "'*'")
const Slash = punctuation('Slash', /\//, "'/'")
const At = punctuation('At', /@/, "'@'")
const RealLiteral = createToken({ name: 'Real', pattern: /\d+\.\d+(?:[eE][+-]?\d+)?|\d+[eE][+-]?\d+/, label: 'a number' })
const IntegerLiteral = createToken({ name: 'Integer', pattern: /\d+/, label: 'a number' })
const StringLiteral = createToken({ name: 'String', pattern: /'(?:[^'\\\n\r]|\\.|'')*'/, label: 'a string' })
const WhiteSpace = createToken({ name: 'WhiteSpace', pattern: /\s+/, group: Lexer.SKIPPED })
const LineComment = createToken({ name: 'LineComment', pattern: /--[^\n\r]*/, group: Lexer.SKIPPED })
const BlockComment = createToken({ name: 'BlockComment', pattern: /\/\*[\s\S]*?\*\//, group: Lexer.SKIPPED })

const KEYWORDS = [
  Context, Inv, Pre, Post, Body, Derive, Init, Def, Package, EndPackage, Let, In, If, Then, Else, EndIf,
  And, Or, Xor, Not, Implies, Div, Mod, True, False, Null, Invalid,
  OrderedSetKind, SetKind, BagKind, SequenceKind, CollectionWord, TupleWord,
]
const TOKENS: TokenType[] = [
  WhiteSpace, LineComment, BlockComment,
  Arrow, DoubleColon, Range, LessEq, GreaterEq, NotEq, Less, Greater, Equals, Colon, Dot, Comma, Semicolon, Pipe,
  LParen, RParen, LCurly, RCurly, Plus, Minus, Star, Slash, At,
  RealLiteral, IntegerLiteral, StringLiteral,
  // The longer of two keywords that start alike first: 'invalid' before 'inv' and 'in'.
  CollectionKind, ...[...KEYWORDS].sort((a, b) => String(b.PATTERN).length - String(a.PATTERN).length), Identifier,
]
const lexer = new Lexer(TOKENS, { positionTracking: 'full', ensureOptimizations: false })

/** The iterators of a collection: `->forAll(x | …)` declares its variables before `|`. */
const ITERATORS = new Set(['forAll', 'exists', 'select', 'reject', 'collect', 'collectNested', 'any', 'one', 'isUnique', 'sortedBy', 'closure', 'iterate'])

/** What a token is called where it does not fit. */
const found = (token: IToken) => (tokenMatcher(token, EOF) ? 'the end' : `'${token.image}'`)
const label = (type: TokenType) => (type === EOF ? 'the end' : (type.LABEL ?? type.name))
const listed = (labels: readonly string[]) => {
  const unique = [...new Set(labels)]
  return unique.length < 2 ? (unique[0] ?? 'more') : `${unique.slice(0, -1).join(', ')} or ${unique.at(-1)}`
}

const MESSAGES: IParserErrorMessageProvider = {
  buildMismatchTokenMessage: ({ expected, actual }) => `expected ${label(expected)} but found ${found(actual)}`,
  buildNotAllInputParsedMessage: ({ firstRedundant }) => `expected the end but found ${found(firstRedundant)}`,
  buildNoViableAltMessage: ({ expectedPathsPerAlt, actual, ruleName }) => {
    const what = ruleName === 'primary' || ruleName === 'unary' ? 'an expression' : listed(expectedPathsPerAlt.flatMap((paths) => paths.map((path) => label(path[0]!))))
    return `expected ${what} but found ${found(actual[0]!)}`
  },
  buildEarlyExitMessage: ({ expectedIterationPaths, actual }) => `expected ${listed(expectedIterationPaths.map((path) => label(path[0]!)))} but found ${found(actual[0]!)}`,
}

type Node = OclExpression

class OclParser extends EmbeddedActionsParser {
  /** The text being parsed, for the text of each node. */
  source = ''

  constructor() {
    super(TOKENS, { maxLookahead: 3, recoveryEnabled: false, errorMessageProvider: MESSAGES })
    this.performSelfAnalysis()
  }

  /** The text from the token at `start` to the last one taken. */
  private span(start: IToken): string {
    const end = this.LA(0)
    return this.source.slice(start.startOffset, (end.endOffset ?? end.startOffset) + 1).trim()
  }

  /** A name; `at`: which of the names of the rule it is, as Chevrotain counts them. */
  private name(at = 0): string {
    const token = this.consume(at, Identifier)
    return token.image.startsWith("_'") ? token.image.slice(2, -1).replace(/\\(.)/g, '$1') : token.image
  }

  public document = this.RULE('document', (): OclDocument => {
    const contexts: OclContext[] = []
    this.OR([
      {
        ALT: () => {
          this.OPTION(() => {
            this.CONSUME(Package)
            this.SUBRULE(this.pathName)
          })
          this.AT_LEAST_ONE(() => contexts.push(this.SUBRULE(this.contextDeclaration)))
          this.OPTION2(() => this.CONSUME(EndPackage))
        },
      },
      { ALT: () => contexts.push({ clauses: this.SUBRULE(this.clauses) }) },
    ])
    return { contexts }
  })

  private contextDeclaration = this.RULE('contextDeclaration', (): OclContext => {
    this.CONSUME(Context)
    const path = this.SUBRULE(this.pathName)
    let operation: OclContext['operation']
    let property: OclContext['property']
    this.OPTION2(() => {
      this.OR([
        {
          ALT: () => {
            this.CONSUME(LParen)
            const parameters = this.SUBRULE(this.parameters)
            this.CONSUME(RParen)
            const returnType = this.OPTION3(() => {
              this.CONSUME2(Colon)
              return this.SUBRULE(this.typeName)
            })
            operation = this.ACTION(() => ({ name: path.at(-1)!, parameters, ...(returnType !== undefined && { returnType }) }))
          },
        },
        {
          ALT: () => {
            this.CONSUME3(Colon)
            const type = this.SUBRULE2(this.typeName)
            property = this.ACTION(() => ({ name: path.at(-1)!, type }))
          },
        },
      ])
    })
    const clauses = this.SUBRULE(this.clauses)
    return this.ACTION(() => {
      // `context p : Person`: a name of one part before a type is what self is called besides.
      let self: string | undefined
      if (property && path.length === 1) {
        self = path[0]
        path.splice(0, 1, ...property.type!.split('::').map((part) => part.trim()))
        property = undefined
      }
      const classifier = operation || property ? path.at(-2) : path.at(-1)
      return {
        ...(classifier !== undefined && { classifier }),
        ...(self !== undefined && { self }),
        ...(operation && { operation }),
        ...(property && { property }),
        clauses,
      }
    })
  })

  private clauses = this.RULE('clauses', (): OclClause[] => {
    const clauses: OclClause[] = []
    this.AT_LEAST_ONE(() => clauses.push(this.SUBRULE(this.clause)))
    return clauses
  })

  private clause = this.RULE('clause', (): OclClause =>
    this.OR([
      {
        ALT: () => {
          const kind = this.OR2([
            { ALT: () => (this.CONSUME(Inv), 'inv' as const) },
            { ALT: () => (this.CONSUME(Pre), 'pre' as const) },
            { ALT: () => (this.CONSUME(Post), 'post' as const) },
            { ALT: () => (this.CONSUME(Body), 'body' as const) },
            { ALT: () => (this.CONSUME(Derive), 'derive' as const) },
            { ALT: () => (this.CONSUME(Init), 'init' as const) },
          ])
          const name = this.OPTION(() => this.name())
          this.CONSUME(Colon)
          const expression = this.SUBRULE(this.expression)
          return this.ACTION(() => ({ kind, ...(name !== undefined && { name }), expression, source: expression.text }))
        },
      },
      {
        // A definition names what it defines, with its parameters and type, then `=`.
        ALT: () => {
          this.CONSUME(Def)
          this.OPTION2(() => this.name(1))
          this.CONSUME2(Colon)
          const name = this.name(2)
          const parameters = this.OPTION3(() => {
            this.CONSUME(LParen)
            const declared = this.SUBRULE(this.parameters)
            this.CONSUME(RParen)
            return declared
          })
          const type = this.OPTION4(() => {
            this.CONSUME3(Colon)
            return this.SUBRULE(this.typeName)
          })
          this.CONSUME(Equals)
          const expression = this.SUBRULE2(this.expression)
          return this.ACTION(() => ({
            kind: 'def' as const,
            name,
            ...(parameters !== undefined && { parameters }),
            ...(type !== undefined && { type }),
            expression,
            source: expression.text,
          }))
        },
      },
    ]),
  )

  private parameters = this.RULE('parameters', (): OclVariable[] => {
    const list: OclVariable[] = []
    this.MANY_SEP({ SEP: Comma, DEF: () => list.push(this.SUBRULE(this.variableDeclaration)) })
    return list
  })

  private variableDeclaration = this.RULE('variableDeclaration', (): OclVariable => {
    const name = this.name()
    const type = this.OPTION(() => {
      this.CONSUME(Colon)
      return this.SUBRULE(this.typeName)
    })
    return this.ACTION(() => ({ name, ...(type !== undefined && { type }) }))
  })

  /** A type as written: `Integer`, `Shop::Order`, `Set(Integer)`, `Tuple(a : Integer)`. */
  private typeName = this.RULE('typeName', (): string => {
    const start = this.LA(1)
    this.OR([
      {
        ALT: () => {
          this.CONSUME(CollectionKind)
          this.CONSUME(LParen)
          this.SUBRULE(this.typeName)
          this.CONSUME(RParen)
        },
      },
      {
        ALT: () => {
          this.CONSUME(TupleWord)
          this.CONSUME2(LParen)
          this.SUBRULE(this.parameters)
          this.CONSUME2(RParen)
        },
      },
      { ALT: () => this.SUBRULE(this.pathName) },
    ])
    return this.ACTION(() => this.span(start))
  })

  private pathName = this.RULE('pathName', (): string[] => {
    const path = [this.name()]
    this.MANY(() => {
      this.CONSUME(DoubleColon)
      path.push(this.name(1))
    })
    return path
  })

  public expression = this.RULE('expression', (): Node => this.SUBRULE(this.implies))

  /** A left-associative level of binary operators. */
  private binary(name: string, operators: readonly [TokenType, OclBinaryOperator][], next: (at: number) => Node) {
    return this.RULE(name, (): Node => {
      const start = this.LA(1)
      let left = next(0)
      this.MANY(() => {
        const op = this.OR(operators.map(([token, said]) => ({ ALT: () => (this.CONSUME(token), said) })))
        const right = next(1)
        left = this.ACTION(() => ({ node: 'binary' as const, op, left, right, text: this.span(start) }))
      })
      return left
    })
  }

  private multiplicative = this.binary('multiplicative', [[Star, '*'], [Slash, '/'], [Div, 'div'], [Mod, 'mod']], (at) => this.subrule(at, this.unary))
  private additive = this.binary('additive', [[Plus, '+'], [Minus, '-']], (at) => this.subrule(at, this.multiplicative))
  private relational = this.binary('relational', [[LessEq, '<='], [GreaterEq, '>='], [Less, '<'], [Greater, '>']], (at) => this.subrule(at, this.additive))
  private equality = this.binary('equality', [[Equals, '='], [NotEq, '<>']], (at) => this.subrule(at, this.relational))
  private conjunction = this.binary('conjunction', [[And, 'and']], (at) => this.subrule(at, this.equality))
  private disjunction = this.binary('disjunction', [[Or, 'or'], [Xor, 'xor']], (at) => this.subrule(at, this.conjunction))
  private implies = this.binary('implies', [[Implies, 'implies']], (at) => this.subrule(at, this.disjunction))

  /** `-` and `not` bind tighter than any binary operator, looser than `.` and `->` (OCL 2.4, 9.3.2). */
  private unary = this.RULE('unary', (): Node =>
    this.OR([
      {
        ALT: () => {
          const start = this.LA(1)
          const op = this.OR2([{ ALT: () => (this.CONSUME(Minus), '-' as const) }, { ALT: () => (this.CONSUME(Not), 'not' as const) }])
          const operand = this.SUBRULE(this.unary)
          return this.ACTION(() => ({ node: 'unary' as const, op, operand, text: this.span(start) }))
        },
      },
      { ALT: () => this.SUBRULE(this.postfix) },
    ]),
  )

  private postfix = this.RULE('postfix', (): Node => {
    const start = this.LA(1)
    let source = this.SUBRULE(this.primary)
    this.MANY(() => {
      this.OR([
        {
          ALT: () => {
            this.CONSUME(Dot)
            const name = this.name()
            let args: Node[] | undefined
            this.OPTION(() => {
              this.CONSUME(LParen)
              args = this.SUBRULE(this.arguments)
              this.CONSUME(RParen)
            })
            const pre = this.OPTION2(() => {
              this.CONSUME(At)
              this.CONSUME(Pre)
              return true as const
            })
            source = this.ACTION(() => {
              const marked = pre ? { pre } : {}
              return args === undefined
                ? { node: 'property' as const, source, name, ...marked, text: this.span(start) }
                : { node: 'call' as const, source, name, args, ...marked, text: this.span(start) }
            })
          },
        },
        {
          ALT: () => {
            this.CONSUME(Arrow)
            const name = this.name(1)
            this.CONSUME2(LParen)
            // Variables and `|` start the arguments of an iterator; told apart from an argument by looking ahead.
            const call = this.OR2({
              IGNORE_AMBIGUITIES: true,
              DEF: [
                {
                  GATE: () => ITERATORS.has(name) && this.declaresIterators(),
                  ALT: () => this.SUBRULE(this.iteratorDeclarations),
                },
                { ALT: (): { args: Node[] } => ({ args: this.SUBRULE2(this.arguments) }) },
              ],
            })
            this.CONSUME2(RParen)
            source = this.ACTION(() => {
              if ('body' in call) return { node: 'iterator' as const, source, name, ...call, text: this.span(start) }
              // An iterator without variables iterates over an implicit one (`->select(total > 0)`).
              if (ITERATORS.has(name) && call.args.length === 1) return { node: 'iterator' as const, source, name, variables: [], body: call.args[0]!, text: this.span(start) }
              return { node: 'arrow' as const, source, name, args: call.args, text: this.span(start) }
            })
          },
        },
      ])
    })
    return source
  })

  /** Whether the arguments of an iterator start with its variables: `x |`, `x, y : T |`, `x; acc : T = …`. */
  private declaresIterators(): boolean {
    let at = 1
    for (;;) {
      if (!tokenMatcher(this.LA(at), Identifier)) return false
      at++
      if (tokenMatcher(this.LA(at), Colon)) {
        at++
        // A type: a path, or a kind of collection with its type in brackets.
        let depth = 0
        while (!tokenMatcher(this.LA(at), EOF)) {
          const token = this.LA(at)
          if (tokenMatcher(token, LParen)) depth++
          else if (tokenMatcher(token, RParen)) {
            if (depth === 0) return false
            depth--
          } else if (depth === 0 && !tokenMatcher(token, Identifier) && !tokenMatcher(token, DoubleColon) && !tokenMatcher(token, CollectionKind) && !tokenMatcher(token, TupleWord)) break
          at++
        }
      }
      const next = this.LA(at)
      if (tokenMatcher(next, Pipe) || tokenMatcher(next, Semicolon)) return true
      if (!tokenMatcher(next, Comma)) return false
      at++
    }
  }

  private iteratorDeclarations = this.RULE('iteratorDeclarations', (): { variables: OclVariable[]; accumulator?: OclVariable & { init: Node }; body: Node } => {
    const variables: OclVariable[] = []
    this.AT_LEAST_ONE_SEP({ SEP: Comma, DEF: () => variables.push(this.SUBRULE(this.variableDeclaration)) })
    const accumulator = this.OPTION(() => {
      this.CONSUME(Semicolon)
      const declared = this.SUBRULE2(this.variableDeclaration)
      this.CONSUME(Equals)
      const init = this.SUBRULE(this.expression)
      return this.ACTION(() => ({ ...declared, init }))
    })
    this.CONSUME(Pipe)
    const body = this.SUBRULE2(this.expression)
    return this.ACTION(() => ({ variables, ...(accumulator && { accumulator }), body }))
  })

  private arguments = this.RULE('arguments', (): Node[] => {
    const args: Node[] = []
    this.MANY_SEP({ SEP: Comma, DEF: () => args.push(this.SUBRULE(this.expression)) })
    return args
  })

  private primary = this.RULE('primary', (): Node => {
    const start = this.LA(1)
    const literal = (value: number | string | boolean | null, type: Extract<Node, { node: 'literal' }>['type']): Node => ({ node: 'literal', value, type, text: this.span(start) })
    return this.OR([
      { ALT: () => (this.CONSUME(IntegerLiteral), this.ACTION(() => literal(Number(start.image), 'Integer'))) },
      { ALT: () => (this.CONSUME(RealLiteral), this.ACTION(() => literal(Number(start.image), 'Real'))) },
      { ALT: () => (this.CONSUME(StringLiteral), this.ACTION(() => literal(unquote(start.image), 'String'))) },
      { ALT: () => (this.CONSUME(True), this.ACTION(() => literal(true, 'Boolean'))) },
      { ALT: () => (this.CONSUME(False), this.ACTION(() => literal(false, 'Boolean'))) },
      { ALT: () => (this.CONSUME(Null), this.ACTION(() => literal(null, 'OclVoid'))) },
      { ALT: () => (this.CONSUME(Invalid), this.ACTION(() => literal(null, 'OclInvalid'))) },
      {
        ALT: () => {
          this.CONSUME(LParen)
          const inner = this.SUBRULE(this.expression)
          this.CONSUME(RParen)
          return inner
        },
      },
      { ALT: () => this.SUBRULE(this.collectionLiteral) },
      { ALT: () => this.SUBRULE(this.tupleLiteral) },
      { ALT: () => this.SUBRULE(this.ifExpression) },
      { ALT: () => this.SUBRULE(this.letExpression) },
      {
        ALT: () => {
          const path = this.SUBRULE(this.pathName)
          // An operation called on the implicit object, `fee(30)` (a definition's, #43).
          const args = this.OPTION2(() => {
            this.CONSUME2(LParen)
            const given = this.SUBRULE(this.arguments)
            this.CONSUME2(RParen)
            return given
          })
          // A name of self's in the state before the operation ran: `balance@pre` (a postcondition, #42).
          const pre = this.OPTION(() => {
            this.CONSUME(At)
            this.CONSUME(Pre)
            return true as const
          })
          return this.ACTION((): Node => {
            const text = this.span(start)
            if (args !== undefined && path.length === 1) {
              const self: Node = { node: 'variable', name: 'self', text: 'self' }
              return { node: 'call', source: self, name: path[0]!, args, ...(pre && { pre }), implicit: true, text }
            }
            return path.length === 1 ? { node: 'variable' as const, name: path[0]!, ...(pre && { pre }), text } : { node: 'enum' as const, path, text }
          })
        },
      },
    ])
  })

  private collectionLiteral = this.RULE('collectionLiteral', (): Node => {
    const start = this.LA(1)
    const kind = this.CONSUME(CollectionKind).image as OclCollectionKind
    this.CONSUME(LCurly)
    const items: Extract<Node, { node: 'collection' }>['items'] = []
    this.MANY_SEP({
      SEP: Comma,
      DEF: () => {
        const first = this.SUBRULE(this.expression)
        const last = this.OPTION(() => {
          this.CONSUME(Range)
          return this.SUBRULE2(this.expression)
        })
        this.ACTION(() => items.push(last === undefined ? { item: first } : { from: first, to: last }))
      },
    })
    this.CONSUME(RCurly)
    return this.ACTION(() => ({ node: 'collection' as const, kind, items, text: this.span(start) }))
  })

  private tupleLiteral = this.RULE('tupleLiteral', (): Node => {
    const start = this.LA(1)
    this.CONSUME(TupleWord)
    this.CONSUME(LCurly)
    const parts: Extract<Node, { node: 'tuple' }>['parts'] = []
    this.AT_LEAST_ONE_SEP({
      SEP: Comma,
      DEF: () => {
        const declared = this.SUBRULE(this.variableDeclaration)
        this.CONSUME(Equals)
        const value = this.SUBRULE(this.expression)
        this.ACTION(() => parts.push({ ...declared, value }))
      },
    })
    this.CONSUME(RCurly)
    return this.ACTION(() => ({ node: 'tuple' as const, parts, text: this.span(start) }))
  })

  private ifExpression = this.RULE('ifExpression', (): Node => {
    const start = this.LA(1)
    this.CONSUME(If)
    const condition = this.SUBRULE(this.expression)
    this.CONSUME(Then)
    const then = this.SUBRULE2(this.expression)
    this.CONSUME(Else)
    const otherwise = this.SUBRULE3(this.expression)
    this.CONSUME(EndIf)
    return this.ACTION(() => ({ node: 'if' as const, condition, then, else: otherwise, text: this.span(start) }))
  })

  private letExpression = this.RULE('letExpression', (): Node => {
    const start = this.LA(1)
    this.CONSUME(Let)
    const variables: Extract<Node, { node: 'let' }>['variables'] = []
    this.AT_LEAST_ONE_SEP({
      SEP: Comma,
      DEF: () => {
        const declared = this.SUBRULE(this.variableDeclaration)
        this.CONSUME(Equals)
        const init = this.SUBRULE(this.expression)
        this.ACTION(() => variables.push({ ...declared, init }))
      },
    })
    this.CONSUME(In)
    const body = this.SUBRULE2(this.expression)
    return this.ACTION(() => ({ node: 'let' as const, variables, body, text: this.span(start) }))
  })
}

/** A string literal's value: without its quotes, `''` and `\'` a quote, `\n` a new line. */
function unquote(image: string): string {
  const escapes: Record<string, string> = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f' }
  return image.slice(1, -1).replace(/''|\\(.)/g, (whole, escaped: string | undefined) => (escaped === undefined ? "'" : (escapes[escaped] ?? escaped)))
}

let shared: OclParser | undefined
/** One parser for every text: building one analyses the grammar, which takes a moment. */
const parser = () => (shared ??= new OclParser())

/** Where the text ends: the line and column after its last character. */
function endOf(text: string): Pick<OclSyntaxError, 'line' | 'column' | 'offset'> {
  const lines = text.split(/\r\n|\r|\n/)
  return { line: lines.length, column: lines.at(-1)!.length + 1, offset: text.length }
}

function parseWith<T>(text: string, rule: (p: OclParser) => T): OclParsed<T> {
  const lexed = lexer.tokenize(text)
  const wrong = lexed.errors[0]
  if (wrong) {
    const at = wrong.line !== undefined && wrong.column !== undefined ? { line: wrong.line, column: wrong.column, offset: wrong.offset } : endOf(text.slice(0, wrong.offset))
    return { ok: false, error: { message: `found '${text.slice(wrong.offset, wrong.offset + wrong.length)}', which is no part of OCL`, ...at } }
  }
  const p = parser()
  p.source = text
  p.input = lexed.tokens
  const value = rule(p)
  const failed = p.errors[0]
  if (failed) {
    const token = failed.token
    const at = tokenMatcher(token, EOF) || !Number.isFinite(token.startOffset)
      ? endOf(text)
      : { line: token.startLine ?? 1, column: token.startColumn ?? 1, offset: token.startOffset }
    return { ok: false, error: { message: failed.message, ...at } }
  }
  return { ok: true, value }
}

/** Parse the text of a constraint: its context declarations, or the clauses alone. */
export function parseOcl(text: string): OclParsed<OclDocument> {
  return parseWith(text, (p) => p.document())
}

/** Parse one expression. */
export function parseOclExpression(text: string): OclParsed<OclExpression> {
  return parseWith(text, (p) => p.expression())
}

/** Where and why a text does not parse, in a sentence: `line 1, column 17: expected an expression but found the end`. */
export function oclProblemText(error: Pick<OclSyntaxError, 'line' | 'column' | 'message'>): string {
  return `line ${error.line}, column ${error.column}: ${error.message}`
}
