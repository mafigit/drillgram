import { SysmlSyntaxError } from './errors'
import type { SysmlToken, SysmlTokenKind } from './cst'

// The lexical structure of SysML v2 (KerML 8.2.2 and SysML 8.2.2, based on OMG SysML 2.0), written
// from the spec's grammar. Every character goes to exactly one token: whitespace and notes are
// tokens too (trivia), so nothing of the text is lost.
//
// - Names: a basic name is ASCII letters, digits and `_`, not starting with a digit; any other name
//   is written in single quotes, with backslash escapes.
// - The reserved words of SysML are keywords; every other basic name is a name (KerML's own words,
//   such as `type` or `feature`, are names in SysML).
// - `// …` and `//* … *\/` are notes (trivia); `/* … *\/` is a regular comment, the body of a
//   comment or documentation element, and a token of the model.
// - A real is read as one token (`1.5e-3`, `.5`), where the grammar builds it from its digits:
//   nothing else in the grammar puts a digit right after a dot.

/** The reserved words of SysML 2.0's textual notation. */
export const SYSML_KEYWORDS: ReadonlySet<string> = new Set([
  'about', 'abstract', 'accept', 'action', 'actor', 'after', 'alias', 'all', 'allocate', 'allocation',
  'analysis', 'and', 'as', 'assert', 'assign', 'assume', 'at', 'attribute', 'bind', 'binding', 'by', 'calc',
  'case', 'comment', 'concern', 'connect', 'connection', 'constant', 'constraint', 'crosses', 'decide',
  'def', 'default', 'defined', 'dependency', 'derived', 'do', 'doc', 'else', 'end', 'entry', 'enum',
  'event', 'exhibit', 'exit', 'expose', 'false', 'filter', 'first', 'flow', 'for', 'fork', 'frame', 'from',
  'hastype', 'if', 'implies', 'import', 'in', 'include', 'individual', 'inout', 'interface', 'istype',
  'item', 'join', 'language', 'library', 'locale', 'loop', 'merge', 'message', 'meta', 'metadata', 'new',
  'nonunique', 'not', 'null', 'objective', 'occurrence', 'of', 'or', 'ordered', 'out', 'package', 'parallel',
  'part', 'perform', 'port', 'private', 'protected', 'public', 'redefines', 'ref', 'references', 'render',
  'rendering', 'rep', 'require', 'requirement', 'return', 'satisfy', 'send', 'snapshot', 'specializes',
  'stakeholder', 'standard', 'state', 'subject', 'subsets', 'succession', 'terminate', 'then', 'timeslice',
  'to', 'transition', 'true', 'until', 'use', 'variant', 'variation', 'verification', 'verify', 'via',
  'view', 'viewpoint', 'when', 'while', 'xor',
])

/** The reserved words of KerML 1.0's textual notation, for a KerML file; `new` too, which its grammar uses. */
export const KERML_KEYWORDS: ReadonlySet<string> = new Set([
  'about', 'abstract', 'alias', 'all', 'and', 'as', 'assoc', 'behavior', 'binding', 'bool', 'by', 'chains',
  'class', 'classifier', 'comment', 'composite', 'conjugate', 'conjugates', 'conjugation', 'connector',
  'const', 'crosses', 'datatype', 'default', 'dependency', 'derived', 'differences', 'disjoining', 'disjoint',
  'doc', 'else', 'end', 'expr', 'false', 'feature', 'featured', 'featuring', 'filter', 'first', 'flow',
  'for', 'from', 'function', 'hastype', 'if', 'implies', 'import', 'in', 'inout', 'interaction',
  'intersects', 'inv', 'inverse', 'inverting', 'istype', 'language', 'library', 'locale', 'member', 'meta',
  'metaclass', 'metadata', 'multiplicity', 'namespace', 'new', 'nonunique', 'not', 'null', 'of', 'or', 'ordered',
  'out', 'package', 'portion', 'predicate', 'private', 'protected', 'public', 'redefines', 'redefinition',
  'references', 'rep', 'return', 'specialization', 'specializes', 'standard', 'step', 'struct',
  'subclassifier', 'subset', 'subsets', 'subtype', 'succession', 'then', 'to', 'true', 'type', 'typed',
  'typing', 'unions', 'var', 'xor',
])

// The symbols, longest first for each first character.
const SYMBOLS: Record<string, string[]> = {
  '~': ['~'], '}': ['}'], '|': ['|'], '{': ['{'], '^': ['^'], ']': [']'], '[': ['['],
  '@': ['@@', '@'], '?': ['??', '?'], '>': ['>=', '>'], '=': ['===', '==', '=>', '='], '<': ['<=', '<'],
  ';': [';'], ':': [':>>', '::>', ':>', '::', ':=', ':'], '/': ['/'], '.': ['.?', '..', '.'],
  '-': ['->', '-'], ',': [','], '+': ['+'], '*': ['**', '*'], ')': [')'], '(': ['('], '&': ['&'],
  '%': ['%'], '$': ['$'], '#': ['#'], '!': ['!==', '!='],
}

const isDigit = (c: number) => c >= 48 && c <= 57
const isNameStart = (c: number) => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95
const isNamePart = (c: number) => isNameStart(c) || isDigit(c)
const isLineEnd = (c: number) => c === 10 || c === 13
// Space, tab, form feed, the line ends; also a vertical tab and the byte order mark a file may start with.
const isWhitespace = (c: number) => c === 32 || c === 9 || c === 12 || c === 10 || c === 13 || c === 11 || c === 0xfeff

/** The tokens of a text, trivia included. Throws `SysmlSyntaxError` where a character does not fit. */
export function lexSysml(text: string, keywords: ReadonlySet<string> = SYSML_KEYWORDS): SysmlToken[] {
  const tokens: SysmlToken[] = []
  const length = text.length
  let i = 0
  const push = (kind: SysmlTokenKind, start: number) => {
    tokens.push({ kind, text: text.slice(start, i), offset: start })
  }
  while (i < length) {
    const start = i
    const c = text.charCodeAt(i)
    if (isWhitespace(c)) {
      i++
      while (i < length && isWhitespace(text.charCodeAt(i))) i++
      push('whitespace', start)
    } else if (isNameStart(c)) {
      i++
      while (i < length && isNamePart(text.charCodeAt(i))) i++
      push(keywords.has(text.slice(start, i)) ? 'keyword' : 'name', start)
    } else if (c === 47 && text.charCodeAt(i + 1) === 47) {
      // `//*` opens a note over several lines; `//` one to the end of the line.
      if (text.charCodeAt(i + 2) === 42) {
        const close = text.indexOf('*/', i + 3)
        if (close < 0) throw new SysmlSyntaxError('This note (//*) is not closed with */.', text, start)
        i = close + 2
      } else {
        i += 2
        while (i < length && !isLineEnd(text.charCodeAt(i))) i++
      }
      push('note', start)
    } else if (c === 47 && text.charCodeAt(i + 1) === 42) {
      const close = text.indexOf('*/', i + 2)
      if (close < 0) throw new SysmlSyntaxError('This comment (/*) is not closed with */.', text, start)
      i = close + 2
      push('comment', start)
    } else if (isDigit(c) || (c === 46 && isDigit(text.charCodeAt(i + 1)))) {
      let real = false
      while (i < length && isDigit(text.charCodeAt(i))) i++
      if (text.charCodeAt(i) === 46 && isDigit(text.charCodeAt(i + 1))) {
        real = true
        i++
        while (i < length && isDigit(text.charCodeAt(i))) i++
      }
      const e = text.charCodeAt(i)
      if (e === 69 || e === 101) {
        const sign = text.charCodeAt(i + 1)
        const digitAt = sign === 43 || sign === 45 ? i + 2 : i + 1
        if (isDigit(text.charCodeAt(digitAt))) {
          real = true
          i = digitAt
          while (i < length && isDigit(text.charCodeAt(i))) i++
        }
      }
      push(real ? 'real' : 'integer', start)
    } else if (c === 39 || c === 34) {
      // A name in single quotes, a string in double quotes: up to the same quote unescaped, on one line.
      i++
      for (;;) {
        if (i >= length || isLineEnd(text.charCodeAt(i))) {
          throw new SysmlSyntaxError(
            c === 39 ? 'This name in single quotes has no closing quote on its line.' : 'This string has no closing quote (") on its line.',
            text,
            start,
          )
        }
        const d = text.charCodeAt(i)
        if (d === 92) i += 2
        else if (d === c) {
          i++
          break
        } else i++
      }
      push(c === 39 ? 'name' : 'string', start)
    } else {
      const symbol = SYMBOLS[text[i]!]?.find((candidate) => text.startsWith(candidate, i))
      if (symbol === undefined) {
        const character = String.fromCodePoint(text.codePointAt(i)!)
        const hint = /\p{L}/u.test(character) ? ` A name with letters other than A to Z is written in single quotes, like 'Gerät'.` : ''
        throw new SysmlSyntaxError(`Unexpected character '${character}'.${hint}`, text, start)
      }
      i += symbol.length
      push('symbol', start)
    }
  }
  return tokens
}
