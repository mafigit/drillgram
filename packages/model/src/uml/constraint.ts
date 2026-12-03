// UML 10/15: OCL constraints on the box model (UML 2.5.1, 7.6; OCL 2.4). A constraint is a box with
// the metaclass `Constraint`: a sticky note (its shape `stickyNote`), its OCL in `uml.specification`,
// as written, over lines if so. Its context, the element it constrains, is the box it stands in (its
// parent, as a port's box is), on whose card it is stuck where both are on a view (`View.attached`,
// as any note; constraints.ts adds it so). Its text may also say its context
// (`context Person inv: …`), and then needs no box to stand in.
//
// - On a class or any other classifier: an invariant of its objects (M1), checked against the objects
//   of the object diagrams (oclCheck.ts, `instanceSpecifications`). A derivation (`context
//   Person::isAdult : Boolean derive: …`) is checked against the slots that give the attribute.
// - On a metaclass box (or `context Component`, a metaclass of UML): a rule of the model (M2), checked
//   on each box of that metaclass.
// - On a stereotype: checked on each box the stereotype is applied to (`UmlStereotype.constraints`,
//   profileHints.ts).
// - On any other box (a package, a state): checked on that box itself.
// - On a connection (#42): a note that names it (`uml.connection`), checked on that connection.
// - Pre- and postconditions and bodies (#42) run at each call of their operation in a sequence
//   diagram on an object of an object diagram (oclCheck.ts); where nothing calls it, the note says
//   they are not checked.
//
// A constraint that fails, or that does not parse, is a hint, never a refused edit (oclHints.ts).

/** What a box can be in UML that constrains another: a constraint. */
export const UML_CONSTRAINTS = ['Constraint'] as const
export type UmlConstraint = (typeof UML_CONSTRAINTS)[number]

export function isConstraint(object: { uml?: { metaclass: string } } | undefined): boolean {
  return object?.uml?.metaclass === 'Constraint'
}

/** A specification as kept: trimmed, its lines kept; none when it says nothing. */
export function tidySpecification(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\r\n?/g, '\n').trim()
  return trimmed === '' ? undefined : trimmed
}

/** What is wrong with the form of a specification; nothing when it is a text that says something. */
export function specificationProblem(value: unknown): string | undefined {
  return value === undefined || (typeof value === 'string' && value.trim() !== '') ? undefined : 'its specification is empty'
}

/**
 * A constraint's name by its text: the name of its first clause that has one (`inv adult:`; a
 * definition's is what it defines, `def: total : Integer = …`), else its text on one line.
 *
 * Read off the words, not parsed: the model names a constraint when it is added, and the parser
 * (ocl.ts, Chevrotain) is loaded only when a constraint is checked. For every text the parser
 * reads, the name is the one it gives (a property test says so); a text it does not read still has
 * the name its clause says.
 */
export function constraintName(specification: string): string {
  const line = specification.replace(/\s+/g, ' ').trim()
  return clauseName(specification) ?? (line === '' ? 'Constraint' : line.slice(0, 80))
}

/** OCL's names as its lexer reads them: a plain name, or one in `_'…'`. */
const NAME = String.raw`[A-Za-z_][A-Za-z0-9_]*|_'(?:[^'\\]|\\.)*'`
const unescaped = (name: string) => (name.startsWith("_'") ? name.slice(2, -1).replace(/\\(.)/g, '$1') : name)

/** The name of the first clause that has one, as written; none when no clause has one. */
function clauseName(text: string): string | undefined {
  // What can say a keyword without being one goes first: comments, strings (not a name in `_'…'`).
  const words = text.replace(/--[^\n\r]*|\/\*[\s\S]*?\*\/|(?<!_)'(?:[^'\\\n\r]|\\.|'')*'/g, ' ')
  // A clause starts with its keyword, which OCL reserves (`@pre` is no clause).
  const clause = new RegExp(String.raw`(?<![A-Za-z0-9_@'])(inv|pre|post|body|derive|init|def)(?![A-Za-z0-9_])\s*(${NAME})?\s*:\s*(${NAME})?`, 'g')
  for (const [, kind, name, defined] of words.matchAll(clause)) {
    if (kind === 'def') {
      if (defined !== undefined) return unescaped(defined)
    } else if (name !== undefined) return unescaped(name)
  }
  return undefined
}

/** What a constraint's note says: its OCL in braces, as UML draws a constraint; nothing for any other box. */
export function constraintText(uml: { metaclass: string; specification?: string } | undefined): string | undefined {
  return uml?.metaclass === 'Constraint' ? `{${uml.specification ?? ''}}` : undefined
}

/** What names a connection: its id, as the model gives one (`c1`). */
const CONNECTION_ID = /^[A-Za-z0-9_.-]+$/

/** The connection a constraint constrains (#42), as kept: an id; none for what is none. */
export function tidyConnection(value: unknown): string | undefined {
  return typeof value === 'string' && CONNECTION_ID.test(value.trim()) ? value.trim() : undefined
}

/** What is wrong with the connection a constraint names; nothing when it names none or an id. */
export function connectionProblem(value: unknown): string | undefined {
  return value === undefined || (typeof value === 'string' && CONNECTION_ID.test(value)) ? undefined : 'its connection is no id'
}

/** The kinds of clause a constraint has, as OCL 2.4 names them. */
export type ConstraintClauseKind = 'inv' | 'pre' | 'post' | 'body' | 'derive' | 'init' | 'def'

/** A clause of a constraint, read off its words: what XMI writes of it (xmiConstraint.ts). */
export interface ConstraintClause {
  kind: ConstraintClauseKind
  /** Its name, when it has one; a definition's is what it defines. */
  name?: string
  /** Its expression as written, without its keyword, name and colon: the body other tools read. */
  expression: string
  /** The `context` declaration it stands under, when the text has one. */
  context?: {
    /** As written, on one line: `context Account::withdraw(amount : Integer) : Integer`. */
    declaration: string
    /** The classifier, by its last name. */
    classifier?: string
    /** Of a pre- or postcondition and a body: the operation. */
    operation?: string
    /** Of a derivation and an initial value: the attribute. */
    property?: string
  }
}

/**
 * The text with what can say a keyword without being one blanked out, place for place: comments,
 * and what stands inside a string (not a name in `_'…'`).
 */
function blanked(text: string): string {
  let out = ''
  for (let at = 0; at < text.length; ) {
    const rest = text.slice(at)
    const comment = /^--[^\n\r]*|^\/\*[\s\S]*?(\*\/|$)/.exec(rest)
    if (comment) {
      out += comment[0].replace(/[^\n\r]/g, ' ')
      at += comment[0].length
      continue
    }
    const string = text[at] === "'" && text[at - 1] !== '_' ? /^'(?:[^'\\\n\r]|\\.|'')*'?/.exec(rest) : undefined
    if (string) {
      const inside = string[0].slice(1, string[0].endsWith("'") && string[0].length > 1 ? -1 : undefined)
      out += `'${inside.replace(/[^\n\r]/g, ' ')}${string[0].length > 1 && string[0].endsWith("'") ? "'" : ''}`
      at += string[0].length
      continue
    }
    out += text[at]
    at += 1
  }
  return out
}

/** The part of the text from `from` to `to` without what is blank around it (comments, space). */
function span(text: string, mask: string, from: number, to: number): string {
  let [start, end] = [from, to]
  while (start < end && /\s/.test(mask[start]!)) start++
  while (end > start && /\s/.test(mask[end - 1]!)) end--
  return text.slice(start, end)
}

/** What a `context` declaration says it is about. */
function contextOf(declaration: string): NonNullable<ConstraintClause['context']> {
  const said = /^context\s+((?:[A-Za-z_][A-Za-z0-9_]*\s*::\s*)*[A-Za-z_][A-Za-z0-9_]*)\s*(\(|:)?\s*((?:[A-Za-z_][A-Za-z0-9_]*\s*::\s*)*[A-Za-z_][A-Za-z0-9_]*)?/.exec(declaration)
  if (!said) return { declaration }
  const path = said[1]!.split('::').map((part) => part.trim())
  const last = (names: string[]) => names.at(-1)
  if (said[2] === '(') return { declaration, ...(path.length > 1 && { classifier: path.at(-2) }), operation: last(path)! }
  if (said[2] === ':' && path.length > 1) return { declaration, classifier: path.at(-2)!, property: last(path)! }
  // `context p : Person`: what self is called besides, then the classifier.
  if (said[2] === ':' && said[3] !== undefined) return { declaration, classifier: last(said[3].split('::').map((part) => part.trim()))! }
  return { declaration, classifier: last(path)! }
}

/**
 * The clauses of a constraint, read off its words as `constraintName` reads them (the parser,
 * ocl.ts, is loaded only when a constraint is checked): each with its kind, its name, its
 * expression as written and the context it stands under. For every text the parser reads, the
 * clauses are the ones it reads (a property test says so); a text it does not read may give
 * fewer, or none.
 */
export function constraintClauses(specification: string): ConstraintClause[] {
  const mask = blanked(specification)
  const keyword = new RegExp(String.raw`(?<![A-Za-z0-9_@'])(context|endpackage|package|inv|pre|post|body|derive|init|def)(?![A-Za-z0-9_])`, 'g')
  const marks = [...mask.matchAll(keyword)].map((found) => ({ word: found[1]!, at: found.index }))
  const clauses: ConstraintClause[] = []
  let context: ConstraintClause['context']
  marks.forEach((mark, index) => {
    const end = marks[index + 1]?.at ?? specification.length
    if (mark.word === 'package' || mark.word === 'endpackage') return
    if (mark.word === 'context') {
      context = contextOf(span(specification, mask, mark.at, end).replace(/\s+/g, ' '))
      return
    }
    const head =
      mark.word === 'def'
        ? new RegExp(String.raw`^def\s*(?:${NAME})?\s*:\s*(${NAME})\s*(?:\([^)]*\))?\s*(?::[^=]*)?=`, 'd').exec(mask.slice(mark.at, end))
        : new RegExp(String.raw`^${mark.word}\s*(${NAME})?\s*:`, 'd').exec(mask.slice(mark.at, end))
    if (!head) return
    const where = head.indices?.[1]
    const name = where === undefined ? undefined : unescaped(specification.slice(mark.at + where[0], mark.at + where[1]))
    clauses.push({
      kind: mark.word as ConstraintClauseKind,
      ...(name !== undefined && { name }),
      expression: span(specification, mask, mark.at + head[0].length, end),
      ...(context && { context }),
    })
  })
  return clauses
}
