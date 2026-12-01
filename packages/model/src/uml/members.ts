import { UML_VISIBILITIES, VISIBILITY_SIGN, tidyAttribute, tidyOperation } from './model'
import type { UmlAttribute, UmlOperation, UmlParameter, UmlParameterDirection, UmlVisibility } from './model'

// The features of a classifier as one line of text each, as UML writes them in a compartment
// (UML 2.5.1, 9.5.4 and 9.6.4):
//   attribute:  [visibility] ['/'] name [':' type] ['[' multiplicity ']'] ['=' default] ['{' modifiers '}']
//   operation:  [visibility] name '(' [parameter {',' parameter}] ')' [':' return type] ['{' modifiers '}']
//   parameter:  [direction] name [':' type] ['[' multiplicity ']'] ['=' default]
// The form of a box takes them so, a row each. UML draws a static feature underlined and an
// abstract operation slanted; written as text, they are `{static}` and `{abstract}` before it,
// as PlantUML writes them. Modifiers we keep: `readOnly` (attributes) and `query` (operations);
// others are left out. Mermaid's way is read too (`mermaid`): the type before the name
// (`String name`), the return type after the bracket without a colon, `$` for static and `*` for
// abstract at the end, `~T~` for a type's parameters.

const SIGNS: Record<string, UmlVisibility> = Object.fromEntries(UML_VISIBILITIES.map((visibility) => [VISIBILITY_SIGN[visibility], visibility]))

export interface MemberSyntax {
  /** Read Mermaid's way of writing them too. */
  mermaid?: boolean
}

/** Where `char` first stands in `text` outside brackets (`<>`, `()`, `[]`, `{}`) and quotes; -1 if not. */
function outside(text: string, char: string, from = 0): number {
  let depth = 0
  let quoted = false
  for (let at = from; at < text.length; at++) {
    const c = text[at]!
    if (c === '"') quoted = !quoted
    if (quoted) continue
    if (c === char && depth === 0) return at
    if ('<([{'.includes(c)) depth++
    else if ('>)]}'.includes(c) && depth > 0) depth--
  }
  return -1
}

/** `text` cut at each `char` outside brackets. */
function splitOutside(text: string, char: string): string[] {
  const parts: string[] = []
  let rest = text
  for (let at = outside(rest, char); at >= 0; at = outside(rest, char)) {
    parts.push(rest.slice(0, at))
    rest = rest.slice(at + 1)
  }
  return [...parts, rest]
}

/** Mermaid's type parameters, `List~Item~`, as UML writes them: `List<Item>`. */
const generics = (text: string) => text.replace(/~([^~]*)~/g, '<$1>')

interface Marks {
  isStatic?: true
  isAbstract?: true
  modifiers: string[]
}

/** The marks around a feature's text: `{static}` and `{abstract}` before it, `{…}` after it, Mermaid's `$` and `*`. */
function marksOf(line: string, syntax: MemberSyntax): { rest: string; marks: Marks } {
  const marks: Marks = { modifiers: [] }
  let rest = line.trim()
  for (let lead = /^\{\s*(static|abstract|classifier)\s*\}\s*/i.exec(rest); lead; lead = /^\{\s*(static|abstract|classifier)\s*\}\s*/i.exec(rest)) {
    if (lead[1]!.toLowerCase() === 'abstract') marks.isAbstract = true
    else marks.isStatic = true
    rest = rest.slice(lead[0].length)
  }
  if (syntax.mermaid) {
    for (let end = /([$*])\s*$/.exec(rest); end; end = /([$*])\s*$/.exec(rest)) {
      if (end[1] === '$') marks.isStatic = true
      else marks.isAbstract = true
      rest = rest.slice(0, end.index).trimEnd()
    }
  }
  const trailing = /\{([^{}]*)\}\s*$/.exec(rest)
  if (trailing) {
    for (const modifier of trailing[1]!.split(',').map((part) => part.trim()).filter(Boolean)) {
      if (/^static$/i.test(modifier)) marks.isStatic = true
      else if (/^abstract$/i.test(modifier)) marks.isAbstract = true
      else marks.modifiers.push(modifier)
    }
    rest = rest.slice(0, trailing.index).trimEnd()
  }
  return { rest, marks }
}

/** A visibility sign at the start, and what follows it. */
function visibilityOf(text: string): { visibility?: UmlVisibility; rest: string } {
  const sign = SIGNS[text[0] ?? '']
  return sign ? { visibility: sign, rest: text.slice(1).trimStart() } : { rest: text }
}

/**
 * A name with its type, multiplicity and default, as attributes and parameters have them:
 * `items: Item [1..*] = none`. Mermaid's type first (`Item items`) when `mermaid`.
 */
function typed(text: string, syntax: MemberSyntax): { name: string; type?: string; multiplicity?: string; defaultValue?: string } | undefined {
  let rest = text.trim()
  let defaultValue: string | undefined
  const equals = outside(rest, '=')
  if (equals >= 0) {
    defaultValue = rest.slice(equals + 1).trim() || undefined
    rest = rest.slice(0, equals).trim()
  }
  let multiplicity: string | undefined
  // Brackets at the end with something in them; `String[]` is a type.
  const bounds = /\[([^\][]*[^\][\s][^\][]*)\]\s*$/.exec(rest)
  if (bounds) {
    multiplicity = bounds[1]!.trim()
    rest = rest.slice(0, bounds.index).trim()
  }
  let name = rest
  let type: string | undefined
  const colon = outside(rest, ':')
  if (colon >= 0) {
    name = rest.slice(0, colon).trim()
    type = rest.slice(colon + 1).trim() || undefined
  } else if (syntax.mermaid) {
    const pair = /^(\S+)\s+(\S+)$/.exec(rest)
    if (pair) [, type, name] = pair as unknown as [string, string, string]
  }
  if (type && syntax.mermaid) type = generics(type)
  if (name === '' || /[()\s:]/.test(name)) return undefined
  return { name, type, multiplicity, defaultValue }
}

/** An attribute written as UML text; `undefined` when it is none (no name, or an operation). */
export function parseAttribute(line: string, syntax: MemberSyntax = {}): UmlAttribute | undefined {
  const { rest, marks } = marksOf(line, syntax)
  const { visibility, rest: afterSign } = visibilityOf(rest)
  const derived = afterSign.startsWith('/')
  const found = typed(derived ? afterSign.slice(1) : afterSign, syntax)
  if (!found) return undefined
  return tidyAttribute({
    ...found,
    visibility,
    isStatic: marks.isStatic,
    isDerived: derived || undefined,
    isReadOnly: marks.modifiers.some((modifier) => /^readOnly$/i.test(modifier)) || undefined,
  })
}

function parseParameter(text: string, syntax: MemberSyntax): UmlParameter | undefined {
  const direction = /^(in|out|inout)\s+(?=[A-Za-z_])/.exec(text.trim())
  const found = typed(direction ? text.trim().slice(direction[0].length) : text, syntax)
  if (!found) return undefined
  return { ...found, ...(direction && { direction: direction[1] as UmlParameterDirection }) }
}

/** An operation written as UML text; `undefined` when it is none (no brackets, no name). */
export function parseOperation(line: string, syntax: MemberSyntax = {}): UmlOperation | undefined {
  const { rest, marks } = marksOf(line, syntax)
  const { visibility, rest: afterSign } = visibilityOf(rest)
  const open = afterSign.indexOf('(')
  if (open <= 0) return undefined
  let close = -1
  for (let at = open, depth = 0; at < afterSign.length; at++) {
    if (afterSign[at] === '(') depth++
    else if (afterSign[at] === ')' && --depth === 0) {
      close = at
      break
    }
  }
  if (close < 0) return undefined
  const name = afterSign.slice(0, open).trim()
  if (/[\s:]/.test(name)) return undefined
  const inside = afterSign.slice(open + 1, close).trim()
  const parameters = inside === '' ? [] : splitOutside(inside, ',').map((part) => parseParameter(part, syntax))
  if (parameters.some((parameter) => parameter === undefined)) return undefined
  let after = afterSign.slice(close + 1).trim()
  // Mermaid writes static and abstract right after the bracket too: `deposit()$ int`.
  for (let mark = syntax.mermaid ? /^[$*]/.exec(after) : null; mark; mark = /^[$*]/.exec(after)) {
    if (mark[0] === '$') marks.isStatic = true
    else marks.isAbstract = true
    after = after.slice(1).trim()
  }
  if (after.startsWith(':')) after = after.slice(1).trim()
  else if (after !== '' && !syntax.mermaid) return undefined
  const returnType = after === '' ? undefined : syntax.mermaid ? generics(after) : after
  return tidyOperation({
    name,
    parameters,
    returnType,
    visibility,
    isStatic: marks.isStatic,
    isAbstract: marks.isAbstract,
    isQuery: marks.modifiers.some((modifier) => /^query$/i.test(modifier)) || undefined,
  })
}

/** Whether a line of a compartment is an operation: it has brackets before any colon or `=`. */
export function isOperationText(line: string): boolean {
  const open = line.indexOf('(')
  if (open < 0) return false
  return [line.indexOf(':'), line.indexOf('=')].every((at) => at < 0 || at > open)
}

export interface PrintOptions {
  /**
   * Write `{static}` and `{abstract}` before the feature (the default), as the text a form
   * shows; without, as the card shows it, which draws them underlined and slanted instead.
   */
  marks?: boolean
}

const sign = (visibility: UmlVisibility | undefined) => (visibility ? VISIBILITY_SIGN[visibility] : '')

function printTyped(feature: { name: string; type?: string; multiplicity?: string; defaultValue?: string }): string {
  return [
    feature.name,
    feature.type !== undefined ? `: ${feature.type}` : '',
    feature.multiplicity !== undefined ? ` [${feature.multiplicity}]` : '',
    feature.defaultValue !== undefined ? ` = ${feature.defaultValue}` : '',
  ].join('')
}

/** An attribute as UML writes it: `+ /total: Money [0..1] = 0 {readOnly}`, without the space after the sign. */
export function printAttribute(attribute: UmlAttribute, { marks = true }: PrintOptions = {}): string {
  return [
    marks && attribute.isStatic ? '{static} ' : '',
    sign(attribute.visibility),
    attribute.isDerived ? '/' : '',
    printTyped(attribute),
    attribute.isReadOnly ? ' {readOnly}' : '',
  ].join('')
}

/** A parameter as UML writes it: `inout items: Item [*]`. */
export function printParameter(parameter: UmlParameter): string {
  return `${parameter.direction ? `${parameter.direction} ` : ''}${printTyped(parameter)}`
}

/** An operation as UML writes it: `+place(items: Item [*]): Order {query}`. */
export function printOperation(operation: UmlOperation, { marks = true }: PrintOptions = {}): string {
  return [
    marks && operation.isStatic ? '{static} ' : '',
    marks && operation.isAbstract ? '{abstract} ' : '',
    sign(operation.visibility),
    operation.name,
    `(${(operation.parameters ?? []).map(printParameter).join(', ')})`,
    operation.returnType !== undefined ? `: ${operation.returnType}` : '',
    operation.isQuery ? ' {query}' : '',
  ].join('')
}
