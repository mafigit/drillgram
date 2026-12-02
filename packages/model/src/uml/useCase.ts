import type { UmlConnection } from './model'

// A use case diagram (UML 3/15) on the box model. An actor is a box with the metaclass `Actor`
// (drawn with the person's look when it is a person, else as a classifier with «actor»), a use
// case one with `UseCase` (drawn as an oval: the shape `circle`, which takes the card's width and
// height). The subject is the box the view is inside: its frame holds the use cases, its parts.
// An include and an extend are relationships, dashed with an open arrow at the target, and their
// keyword is their label; an extend may name the extension point it extends its use case at.

/**
 * What an include or an extend says on its line: its keyword, an extend's extension point after
 * it, "«extend» (Discount)"; a delegation connector (UML 8/15) «delegate». Nothing for any other relationship. `marks` are the guillemets, or
 * what a format writes for them (`<<`, `>>`).
 */
export function umlLineKeyword(uml: UmlConnection | undefined, marks: readonly [string, string] = ['«', '»']): string | undefined {
  if (uml?.metaclass === 'Connector' && uml.kind === 'delegation') return `${marks[0]}delegate${marks[1]}`
  if (uml?.metaclass !== 'Include' && uml?.metaclass !== 'Extend') return undefined
  const keyword = `${marks[0]}${uml.metaclass.toLowerCase()}${marks[1]}`
  return uml.metaclass === 'Extend' && uml.extensionPoint !== undefined ? `${keyword} (${uml.extensionPoint})` : keyword
}
