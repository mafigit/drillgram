import { mermaidFrontMatter } from './mermaidFrontMatter'

// What every kind of Mermaid diagram may say the same way: directives (`%%{init: …}%%`), on one
// line or over several, anywhere before or in the diagram; and the markup of a label: HTML tags,
// Markdown and Mermaid's entity codes (`#quot;`, `#9829;`). A reader takes the directives out,
// counted, and reads a label without its markup, a `<br>` as a new line.

/** The text with Mermaid's directives blanked (their lines keep their numbers), and how many there were. */
export function withoutDirectives(text: string): { body: string; directives: number } {
  let directives = 0
  const body = text.replace(/%%\{[\s\S]*?\}%%/g, (found) => {
    directives++
    return found.replace(/[^\n]/g, '')
  })
  return { body, directives }
}

/**
 * The first statement of a Mermaid text, which names its kind: after a Markdown fence, a front
 * matter, directives and comments. `''` when there is none.
 */
export function mermaidFirstStatement(text: string): string {
  const unfenced = text.replace(/^\s*```\s*mermaid[^\n]*\n/, '')
  const { body } = withoutDirectives(mermaidFrontMatter(unfenced).body)
  return body.split('\n').map((line) => line.trim()).find((line) => line !== '' && !line.startsWith('%%') && !line.startsWith('```')) ?? ''
}

/** The word a Mermaid text starts with, its kind: `flowchart`, `sequenceDiagram`, `pie`. */
export function mermaidKind(text: string): string {
  return mermaidFirstStatement(text).split(/[\s;]/)[0] ?? ''
}

/** A line without the comment (`%%`) at its end, after a space; `%%` in double quotes is text. */
export function withoutComment(line: string): string {
  let quoted = false
  for (let at = 0; at < line.length - 1; at++) {
    if (line[at] === '"') quoted = !quoted
    else if (!quoted && line[at] === '%' && line[at + 1] === '%' && (at === 0 || /\s/.test(line[at - 1]!))) return line.slice(0, at)
  }
  return line
}

/** HTML's and Mermaid's names of characters that a label may hold by name (`#quot;`, `&amp;`). */
const NAMED: Record<string, string> = {
  quot: '"',
  amp: '&',
  lt: '<',
  gt: '>',
  apos: "'",
  nbsp: ' ',
  hearts: '♥',
  copy: '©',
  reg: '®',
  trade: '™',
  deg: '°',
  euro: '€',
  hellip: '…',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  times: '×',
  middot: '·',
  bull: '•',
  rarr: '→',
  larr: '←',
  harr: '↔',
  uarr: '↑',
  darr: '↓',
}

/** A character by its code or name, as `#35;`, `#quot;`, `&#35;` and `&quot;` say it; the text as it is when it names none. */
function character(said: string, code: string): string {
  if (/^\d+$/.test(code)) return Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : said
  if (/^x[0-9a-f]+$/i.test(code)) return Number.parseInt(code.slice(1), 16) <= 0x10ffff ? String.fromCodePoint(Number.parseInt(code.slice(1), 16)) : said
  return NAMED[code.toLowerCase()] ?? said
}

/** The HTML tags a label may be marked up with, taken out; a line break is a new line instead. */
const TAGS = /<\/?(?:b|i|u|s|em|strong|span|sub|sup|small|big|code|font|p|div|a|mark|del|ins|center|h[1-6])(?:\s[^<>]*)?\/?>/gi

/** Markdown's bold and slanted text (`**bold**`, `__bold__`, `*it*`, `_it_`), its marks taken out; a mark inside a word is text. */
function withoutMarkdown(text: string): string {
  return text
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '$1')
    .replace(/(?<![\p{L}\p{N}_])__(?=\S)([\s\S]*?\S)__(?![\p{L}\p{N}_])/gu, '$1')
    .replace(/(?<![\p{L}\p{N}*])\*(?![\s*])([^*\n]*?[^\s*])?\*(?![\p{L}\p{N}*])/gu, (found, inner: string | undefined) => inner ?? found)
    .replace(/(?<![\p{L}\p{N}_])_(?![\s_])([^_\n]*?[^\s_])?_(?![\p{L}\p{N}_])/gu, (found, inner: string | undefined) => inner ?? found)
}

/**
 * A label of a Mermaid diagram as plain text: a `<br>` a new line, other HTML tags and Markdown's
 * marks taken out, characters by code or name (`#quot;`, `#9829;`, `&amp;`) as themselves.
 */
export function mermaidLabel(text: string): string {
  const plain = withoutMarkdown(text.replace(/<br\s*\/?>/gi, '\n').replace(TAGS, ''))
  return plain.replace(/[#&](#?)(\d+|x[0-9a-f]+|[a-z]+);/gi, (said, hash: string, code: string) => (said.startsWith('&') && hash === '' && /^\d|^x[0-9a-f]+$/i.test(code) ? said : character(said, code)))
}
