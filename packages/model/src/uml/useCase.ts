import { CONNECTION_KEYWORD } from './model'
import type { UmlConnection } from './model'

// A use case diagram (UML 3/15) on the box model. An actor is a box with the metaclass `Actor`
// (drawn with the person's look when it is a person, else as a classifier with «actor»), a use
// case one with `UseCase` (drawn as an oval: the shape `circle`, which takes the card's width and
// height). The subject is the box the view is inside: its frame holds the use cases, its parts.
// An include and an extend are relationships, dashed with an open arrow at the target, and their
// keyword is their label; an extend may name the extension point it extends its use case at.

/**
 * What a relationship says on its line before its label, for the canvas and every export: its
 * keyword (`CONNECTION_KEYWORD`, the one table of them: «include», «manifest», «apply», …), an
 * extend's extension point after it, "«extend» (Discount)"; a private package import is an
 * «access» (J110), a delegation connector says «delegate» (J109); a link names its association
 * (J110), without guillemets: it is a name. Nothing for any other relationship. `marks` are the
 * guillemets, or what a format writes for them (`<<`, `>>`).
 */
export function umlLineKeyword(uml: UmlConnection | undefined, marks: readonly [string, string] = ['«', '»']): string | undefined {
  if (!uml) return undefined
  if (uml.metaclass === 'Link') return uml.association
  const word =
    uml.metaclass === 'PackageImport' && uml.visibility === 'private' ? 'access'
    : uml.metaclass === 'Connector' && uml.kind === 'delegation' ? 'delegate'
    : CONNECTION_KEYWORD[uml.metaclass]
  if (word === undefined) return undefined
  const keyword = `${marks[0]}${word}${marks[1]}`
  return uml.metaclass === 'Extend' && uml.extensionPoint !== undefined ? `${keyword} (${uml.extensionPoint})` : keyword
}
