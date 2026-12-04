import { INTERACTION_NODE_TAG, inlineMessageLines, isInteractionNode, namedInteractions } from '@drillgram/model'
import type { UmlInteractionNode } from '@drillgram/model'

// The nodes of a UML interaction overview (J116) as the canvas, the form and the key draw them. Each
// is a frame with a word in its top left corner, as UML frames a diagram: "ref" for an interaction
// use, its interaction's name in the middle; "sd" for an inline interaction, its name in the
// corner beside "sd" and its interaction drawn small inside, a line per message ("Shop → Customer:
// refund()"), top to bottom. The control nodes and the flows are the activity's (activityNodes.ts).

/** The names the library, the form and the key give each node. */
export const INTERACTION_NODE_LABEL: Record<UmlInteractionNode, string> = {
  InteractionUse: 'Interaction Use',
  Interaction: 'Inline Interaction',
}

/** What each node is for, in one line, for the shape picker. */
export const INTERACTION_NODE_ABOUT: Record<UmlInteractionNode, string> = {
  InteractionUse: 'ref: an interaction drawn elsewhere; opens into its sequence diagram',
  Interaction: 'sd: an interaction drawn small in its frame; opens into its sequence diagram',
}

/** The word in the corner of a card's frame; none for a card that is no node of an interaction overview. */
export function frameTag(metaclass: string | undefined): string | undefined {
  return isInteractionNode(metaclass) ? INTERACTION_NODE_TAG[metaclass] : undefined
}

/** An inline interaction drawn small: the model's lines, which the SVG and PlantUML write too. */
export { inlineMessageLines }

/**
 * The interactions a node or a ref fragment can name, each by its name: the model's
 * (`namedInteractions`), which an import names a ref's interaction by too (#45).
 */
export { namedInteractions }

/** A node of an interaction overview as the key draws it, in a box 20 wide and 14 high: its frame, the pentagon in its corner; an inline interaction's messages as short lines. */
export function interactionNodeKeyParts(node: UmlInteractionNode): string[] {
  const frame = ['M1 1H19V13H1Z', 'M1 6H7L9 4V1']
  return node === 'Interaction' ? [...frame, 'M11 7H17M11 10H17'] : frame
}
