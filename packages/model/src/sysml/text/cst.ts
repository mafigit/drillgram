// The concrete syntax tree of a SysML v2 text (SysML 2/10). It is lossless: every token of the
// text is in it once, in order, whitespace and notes included, so printing an untouched tree gives
// the text back byte for byte, and a writer (SysML 3/10) can replace the text of one element and
// leave every other character where it was.
//
// - A token is a slice of the text: its kind, its text and where it starts.
// - A node is a production of the grammar (an element, a name, an expression) with its children,
//   tokens and nodes, in the order of the text. Whitespace and notes before a node's first token
//   and after its last belong to the node around it, so a node's span runs from its first token
//   to its last.

export type SysmlTokenKind =
  /** A reserved word of SysML: `part`, `def`, `import`. */
  | 'keyword'
  /** A basic name (`Vehicle`) or one in single quotes (`'Front Wheel'`). */
  | 'name'
  /** `:>`, `;`, `{` and the other symbols. */
  | 'symbol'
  /** In double quotes. */
  | 'string'
  | 'integer'
  /** `1.5`, `.5`, `2E10`. */
  | 'real'
  /** A regular comment, `/* … *\/`: the body of a comment or documentation, part of the model. */
  | 'comment'
  /** Spaces, tabs, form feeds and line ends. */
  | 'whitespace'
  /** A note, `// …` or `//* … *\/`: not part of the model. */
  | 'note'

export interface SysmlToken {
  kind: SysmlTokenKind
  text: string
  /** From 0, into the text. */
  offset: number
}

export type SysmlChild = SysmlNode | SysmlToken

export interface SysmlNode {
  /** The production: for an element, its metaclass (`PartUsage`); else what it is (`QualifiedName`, `OperatorExpression`). */
  kind: string
  children: SysmlChild[]
  /** From 0: where its first token starts. */
  offset: number
  /** Where its last token ends. */
  end: number
  /** Set on the node of an element (`PartUsage`), not on the syntax inside one (`QualifiedName`, the `Subsetting` of `:> x`). */
  element?: true
}

/** A stretch of the text, from `start` up to, not including, `end`. */
export interface SysmlSpan {
  start: number
  end: number
}

export function isSysmlToken(child: SysmlChild): child is SysmlToken {
  return (child as SysmlToken).text !== undefined
}

/** Whitespace and notes: kept, but not part of the model. */
export function isTrivia(token: SysmlToken): boolean {
  return token.kind === 'whitespace' || token.kind === 'note'
}

/** The text of a node or a token, as it was read: the whole text for the root. */
export function printSysml(child: SysmlChild): string {
  if (isSysmlToken(child)) return child.text
  const parts: string[] = []
  collect(child, parts)
  return parts.join('')
}

function collect(node: SysmlNode, parts: string[]): void {
  for (const child of node.children) {
    if (isSysmlToken(child)) parts.push(child.text)
    else collect(child, parts)
  }
}

/** Every token under a node, in order, trivia included. */
export function sysmlTokens(node: SysmlNode): SysmlToken[] {
  const tokens: SysmlToken[] = []
  const walk = (current: SysmlNode) => {
    for (const child of current.children) {
      if (isSysmlToken(child)) tokens.push(child)
      else walk(child)
    }
  }
  walk(node)
  return tokens
}

/** The direct children of a node that are nodes. */
export function childNodes(node: SysmlNode): SysmlNode[] {
  return node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
}

/** The direct children of a node that are tokens and not trivia. */
export function childTokens(node: SysmlNode): SysmlToken[] {
  return node.children.filter((child): child is SysmlToken => isSysmlToken(child) && !isTrivia(child))
}

/** The span of a node or a token. */
export function sysmlSpan(child: SysmlChild): SysmlSpan {
  return isSysmlToken(child) ? { start: child.offset, end: child.offset + child.text.length } : { start: child.offset, end: child.end }
}

/** The value of a name token: a name in single quotes without its quotes and escapes. */
export function nameValue(token: SysmlToken): string {
  const text = token.text
  if (text.charCodeAt(0) !== 39) return text
  return unescape(text.slice(1, -1))
}

/** The value of a string token, without its quotes and escapes. */
export function stringValue(token: SysmlToken): string {
  return unescape(token.text.slice(1, -1))
}

const ESCAPES: Record<string, string> = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', v: '\v' }

function unescape(text: string): string {
  if (!text.includes('\\')) return text
  return text.replace(/\\(.)/gs, (_, c: string) => ESCAPES[c] ?? c)
}

/** The body of a regular comment, `/* … *\/`, as KerML reads it: without the delimiters and the stars that start its lines. */
export function commentBody(token: SysmlToken): string {
  const inner = token.text.slice(2, -2)
  const lines = inner.split(/\r\n|\r|\n/)
  const out = lines.map((line, index) => (index === 0 ? line : line.replace(/^[ \t\f]*\*(?!\/) ?/, '')))
  return out.join('\n').trim()
}
