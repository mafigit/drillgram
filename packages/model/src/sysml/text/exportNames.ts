import { firstTokenOffsets } from './editor'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlTextEditor } from './editor'

// The names of an edited SysML v2 text that must still find what they found (SysML 3/10, #95). An
// edit can leave a name of the text pointing at nothing, or at another element: a box moved to
// another owner (its name no longer found from where it is written, or `Vehicles::Engine` no longer
// its place), a short name changed (`<V2>` for `<V1>`), a rename that an inherited member of the same
// name now hides. After the edits, each name of the text is read again, as SysML resolves it in the
// file (KerML 8.2.3.5: owned, inherited, imported, then outward), and one that no longer finds its
// element is written anew: the shortest name that finds it from there, a qualified one qualified,
// else from the top (`$::`). A name that found nothing before (the standard library's) stays.
// Only the first step of a chain is looked at: `engine.mass` follows `engine`.

/** Writes anew, in an editor's text, each name that no longer finds what it found in the text the editor was made from. */
export function keepNamesFound(before: SysmlTextDocument, editor: SysmlTextEditor): void {
  let after: SysmlTextDocument
  try {
    after = editor.document()
  } catch {
    // An edit left the text unreadable: nothing is found in it, and the export says so elsewhere.
    return
  }
  const where = editor.locator()
  const firsts = firstTokenOffsets(after.root)
  const elementsAt = new Map<number, SysmlTextElement[]>()
  const referencesAt = new Map<number, SysmlTextReference[]>()
  for (const element of after.all()) {
    const at = firsts.get(element.node)
    if (at !== undefined) elementsAt.set(at, [...(elementsAt.get(at) ?? []), element])
    for (const reference of element.references) {
      const from = firsts.get(reference.node)
      if (from !== undefined) referencesAt.set(from, [...(referencesAt.get(from) ?? []), reference])
    }
  }
  /** The element of the edited text that an element of the text before is now. */
  const now = (element: SysmlTextElement) => {
    const at = where(element.node)
    return at === undefined ? undefined : elementsAt.get(at)?.find((one) => one.metaclass === element.metaclass)
  }
  const edits: (() => void)[] = []
  for (const element of before.all()) {
    for (const reference of element.references) {
      const target = before.resolveSteps(reference)[0]
      if (target === undefined) continue
      const at = where(reference.node)
      const moved = at === undefined ? undefined : referencesAt.get(at)?.find((one) => one.node.kind === reference.node.kind && one.role === reference.role)
      const wanted = now(target)
      if (moved === undefined || wanted === undefined || after.resolveSteps(moved)[0] === wanted) continue
      const first = reference.path[0] ?? []
      const written = first[first.length - 1]
      const name = reference.global
        ? { names: nameOf(after, wanted), global: true }
        : after.nameFrom(moved, wanted, { qualified: first.length > 1, short: written !== undefined && written === target.shortName && written !== target.effectiveName })
      if (name === undefined || name.names.length === 0) continue
      edits.push(() => editor.setReferenceStart(reference, name.names, name.global))
    }
  }
  for (const edit of edits) edit()
}

/** The names of an element's owners and its own, from the top of the text. */
function nameOf(document: SysmlTextDocument, element: SysmlTextElement): string[] {
  const names: string[] = []
  for (let at: SysmlTextElement | undefined = element; at !== undefined; at = at.owner) {
    if (at.effectiveName === undefined) return []
    names.unshift(at.effectiveName)
  }
  return document.find(names) === element ? names : []
}
