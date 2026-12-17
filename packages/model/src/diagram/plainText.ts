// A drawing's text (Excalidraw, draw.io, Miro: J180, J182, J67) is plain: what it says is what is
// shown. A box's description is Markdown (lib/markdown.ts in the app: CommonMark, tables,
// strikethrough, links found in the text, a line break a line break). So the readers write a
// drawing's text with what Markdown would take for a mark escaped: "# of Reads" stays a line, not
// a heading; "1. Users" a line, not a list. Only what could be a mark is escaped, so that the text
// stays readable where it is edited.

/** Marks anywhere in a line: emphasis, code, links, strikethrough, tables, HTML, and the escape itself. */
const INLINE = /[\\`*_[\]<>~|]/g
/** An ampersand that would start an entity ("&amp;", "&#38;"); another shows as it is. */
const ENTITY = /&(?=#?[A-Za-z0-9]+;)/g
/** What starts a heading, a quote or a list, or is a rule, at the start of a line. */
const LINE_START = /^(#|>|[-+](?=\s|$)|[-+](?=[-+\s]*$))/
/** A number that starts an ordered list. */
const ORDERED = /^(\d{1,9})([.)])(?=\s|$)/

/** A plain text as Markdown that shows as that very text, line for line. */
export function markdownOfPlainText(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(INLINE, '\\$&').replace(ENTITY, '\\&').replace(LINE_START, '\\$1').replace(ORDERED, '$1\\$2'))
    .join('\n')
}
