import type { UmlConnection, UmlConnectionMetaclass } from './model'

// A use case diagram (UML 3/15) on the box model. An actor is a box with the metaclass `Actor`
// (drawn with the person's look when it is a person, else as a classifier with «actor»), a use
// case one with `UseCase` (drawn as an oval: the shape `circle`, which takes the card's width and
// height). The subject is the box the view is inside: its frame holds the use cases, its parts.
// An include and an extend are relationships, dashed with an open arrow at the target, and their
// keyword is their label; an extend may name the extension point it extends its use case at.

/**
 * The keyword a connection of a metaclass says on its line: an include's and an extend's (UML
 * 3/15), a profile application's (UML 15/15).
 */
export const LINE_KEYWORD: Readonly<Partial<Record<UmlConnectionMetaclass, string>>> = {
  Include: 'include',
  Extend: 'extend',
  ProfileApplication: 'apply',
}

/**
 * What a connection says on its line for what it is (`LINE_KEYWORD`): its keyword, an extend's
 * extension point after it, "«extend» (Discount)". Nothing for any other relationship. `marks` are
 * the guillemets, or what a format writes for them (`<<`, `>>`).
 */
export function umlLineKeyword(uml: UmlConnection | undefined, marks: readonly [string, string] = ['«', '»']): string | undefined {
  const word = uml ? LINE_KEYWORD[uml.metaclass] : undefined
  if (!uml || word === undefined) return undefined
  const keyword = `${marks[0]}${word}${marks[1]}`
  return uml.metaclass === 'Extend' && uml.extensionPoint !== undefined ? `${keyword} (${uml.extensionPoint})` : keyword
}
