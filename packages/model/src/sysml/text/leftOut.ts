import { SYSML_INHERITING } from './document'
import { sysmlQualifiedName } from './writer'
import type { SysmlResolution, SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'

// The lines of headers an import leaves out because their name finds nothing, though the text has a
// box so named (#119), in words for a person. It speaks only where the name can be found nowhere: a
// name may also come from outside the text, by what is inherited or imported from there (`:>> length`
// of a library's curve, while another box of the text has a length of its own). So a name is told
// where nothing on the way of its search (KerML 8.2.3.5) leads out of the text: the owners outward
// that are looked through before it, what they inherit, and what they import. Where a header on that
// way has itself a name that finds nothing, that one is told and not those that wait for it; in a
// ring of headers they wait for each other, and all of them are.

/** How many headers' lines left out are told one by one. */
const TOLD = 5

/** A header's name that found nothing, and the box it is written on by its owners' names and its own. */
export interface SysmlLostName {
  reference: SysmlTextReference
  on: string[]
}

/** What is unresolved on the way of a name's search: the headers' names, or `outside` where the way leads out of the text. */
type Above = ReadonlySet<SysmlTextReference> | 'outside'

/** The names lost that are told, a sentence each for the first few, then how many more. `boxes`: the elements of the text that are boxes. */
export function sysmlLeftOut(document: SysmlTextDocument, lost: readonly SysmlLostName[], boxes: Iterable<SysmlTextElement>): string[] {
  if (lost.length === 0) return []
  const declared = new Map<string, SysmlTextElement[]>()
  for (const box of boxes) for (const name of new Set([box.name, box.shortName])) if (name !== undefined) declared.set(name, [...(declared.get(name) ?? []), box])
  /** Whether each name of a reference is declared by a box that is not the element it is written on (`part engine :>> engine` of a library's part). */
  const isDeclared = (reference: SysmlTextReference) => reference.path.flat().every((name) => declared.get(name)?.some((box) => box !== reference.owner) === true)
  // Asked apart: what is asked here changes no answer the text gives later.
  const names = document.apart()
  const [near, far] = [new Map<SysmlTextReference, Above>(), new Map<SysmlTextReference, Above>()]
  const nextAbove = (reference: SysmlTextReference): Above => {
    const found = near.get(reference) ?? (isDeclared(reference) ? unresolvedAbove(document, names, reference) : 'outside')
    near.set(reference, found)
    return found
  }
  /** All that waits above a name: what is unresolved on its way, and on the way of each of those. */
  const above = (reference: SysmlTextReference): Above => {
    const known = far.get(reference)
    if (known !== undefined) return known
    const all = new Set<SysmlTextReference>()
    let isOutside = false
    for (const waiting = [reference]; waiting.length > 0 && !isOutside; ) {
      const next = nextAbove(waiting.pop()!)
      if (next === 'outside') isOutside = true
      else for (const one of next) {
        if (all.has(one)) continue
        all.add(one)
        waiting.push(one)
      }
    }
    const found = isOutside ? 'outside' : all
    far.set(reference, found)
    return found
  }
  /** Whether a name can be found nowhere, and nothing above it is unresolved but names that wait for it in turn. */
  const isTold = (reference: SysmlTextReference): boolean => {
    const others = above(reference)
    return others !== 'outside' && [...others].every((other) => {
      const around = above(other)
      return around !== 'outside' && around.has(reference)
    })
  }
  const told = lost
    .filter(({ reference }) => isTold(reference))
    .map(({ reference, on }) => `${sysmlQualifiedName(on)} refers to ${reference.text.replace(/\s+/g, ' ')}, which could not be found; the line was left out.`)
  return told.length <= TOLD ? told : [...told.slice(0, TOLD), `And ${told.length - TOLD} more.`]
}

/** The names left unresolved where a reference's is looked for: in the owners outward until one has its first name, then in what each name finds, and in all they inherit and import. */
function unresolvedAbove(document: SysmlTextDocument, names: SysmlResolution, reference: SysmlTextReference): Above {
  const unresolved = new Set<SysmlTextReference>()
  let isOutside = false
  /** A namespace (the top of the text for undefined), and all it inherits and imports. */
  const look = (from: SysmlTextElement | undefined, name: string, seen: Set<SysmlTextElement | undefined>): void => {
    for (const waiting = [from]; waiting.length > 0; ) {
      const namespace = waiting.pop()
      if (seen.has(namespace)) continue
      seen.add(namespace)
      const members = namespace?.members ?? document.elements
      // A name the text has and the reading does not find, and an alias of what is not in the text, count as outside.
      if (members.some((member) => (member.metaclass === 'Alias' ? member.name === name || member.shortName === name : member !== reference.owner && isCalledAs(member, name)))) isOutside = true
      for (const general of namespace?.references ?? []) {
        if (!SYSML_INHERITING.has(general.role) || general === reference) continue
        const found = names.resolve(general)
        if (found === undefined) unresolved.add(general)
        else waiting.push(found)
      }
      for (const member of members) {
        if (member.metaclass !== 'Import' && member.metaclass !== 'Expose') continue
        const target = member.references.find((one) => one.role === 'import')
        const found = target === undefined ? undefined : names.resolve(target)
        if (found === undefined) isOutside = true
        else waiting.push(found)
      }
    }
  }
  const [first, ...rest] = reference.path.flat()
  if (first === undefined) return 'outside'
  let found: SysmlTextElement | undefined
  const seen = new Set<SysmlTextElement | undefined>()
  for (let at = reference.global ? undefined : reference.owner.owner; ; at = at.owner) {
    look(at, first, seen)
    const member = names.member(at, first)
    found = member === reference.owner ? undefined : member
    if (found !== undefined || at === undefined) break
  }
  for (const name of rest) {
    if (found === undefined) break
    look(found, name, new Set())
    found = names.member(found, name)
  }
  return isOutside ? 'outside' : unresolved
}

/** Whether an element of no name of its own is called so by what it names (`perform steer;`, `variant steer;`), which the reading does not say of it. */
function isCalledAs(element: SysmlTextElement, name: string): boolean {
  return element.effectiveName === undefined && element.references.some((one) => one.role === 'referenceSubsetting' && one.path.at(-1)?.at(-1) === name)
}
