import { parseSysml } from './document'
import type { SysmlTextDocument, SysmlTextElement } from './document'

// The names of a view's filters found through the other SysML texts of the workspace (#103), as the
// text's own imports find them (`private import Lib::*;`): a metadata def of a library file, what
// specializes it, its defaults, a view def a view is typed by. SysML's packages at the top of each
// file are global, so the text is read again with the others after it, one document: the parser's
// own resolution then finds what the imports name. The text comes first, so each of its elements
// has the same path of member indexes there as in the text alone. Where the texts together do not
// read, the text alone is the context, as before.

/** The last contexts read, so that a view's filters and each of its exposes do not read them again. */
const READ: { texts: readonly string[]; document: SysmlTextDocument }[] = []

/** A text read with the other texts of the workspace after it; the text alone where there are none, or they do not read together. */
export function withContext(document: SysmlTextDocument, context: readonly string[] | undefined): SysmlTextDocument {
  const others = (context ?? []).filter((text) => text !== document.text)
  if (others.length === 0) return document
  const texts = [document.text, ...others]
  const known = READ.find((one) => one.texts.length === texts.length && one.texts.every((text, at) => text === texts[at]))
  if (known !== undefined) return known.document
  let read: SysmlTextDocument
  try {
    read = parseSysml(texts.join('\n'))
  } catch {
    read = document
  }
  READ.unshift({ texts, document: read })
  READ.length = Math.min(READ.length, 4)
  return read
}

/** The path of member indexes of an element in its document. */
export function pathOf(document: SysmlTextDocument, element: SysmlTextElement): number[] {
  const path: number[] = []
  for (let at: SysmlTextElement = element; ; at = at.owner!) {
    path.unshift((at.owner === undefined ? document.elements : at.owner.members).indexOf(at))
    if (at.owner === undefined) return path
  }
}

/** The element of a document at a path of member indexes. */
export function elementAt(document: SysmlTextDocument, path: readonly number[]): SysmlTextElement | undefined {
  let members = document.elements
  let found: SysmlTextElement | undefined
  for (const index of path) {
    found = members[index]
    if (found === undefined) return undefined
    members = found.members
  }
  return found
}

/** The element at the same place in another document of the same text (`withContext`); undefined for one of another text. */
export function samePlace(from: SysmlTextDocument, element: SysmlTextElement, to: SysmlTextDocument): SysmlTextElement | undefined {
  if (from === to) return element
  const path = pathOf(from, element)
  const own = to.elements.length >= from.elements.length ? from : to
  // Only the text's own elements, the first ones at the top, are at the same place in both.
  if (path[0]! >= own.elements.length) return undefined
  const found = elementAt(to, path)
  return found !== undefined && found.metaclass === element.metaclass && found.span.start === element.span.start ? found : undefined
}
