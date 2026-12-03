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
// - Pre- and postconditions and bodies need the operation to run: they are kept, checked for their
//   form only, and written to XMI.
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
