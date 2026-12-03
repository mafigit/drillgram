import type { View } from '../diagram/workspace'

// The drawings of an interaction: a view that names an interaction of the workspace
// (`View.interaction`) is an arrangement of it, and its notation says which one. A sequence
// diagram (J107) puts its lifelines side by side and its messages in rows, a communication
// diagram (J112) puts them as boxes with numbered links, a timing diagram (J115) as bands along
// a time axis. Each is one more view of the same interaction: an edit in one is in all.

/** The notations that draw an interaction, the first the one a new interaction is drawn in. */
export const INTERACTION_NOTATIONS = ['umlSequence', 'umlCommunication', 'umlTiming'] as const
export type InteractionNotation = (typeof INTERACTION_NOTATIONS)[number]

/** What each drawing is called, in the history and in what is said to an agent. */
export const INTERACTION_DIAGRAM: Record<InteractionNotation, string> = {
  umlSequence: 'sequence diagram',
  umlCommunication: 'communication diagram',
  umlTiming: 'timing diagram',
}

export function isInteractionNotation(value: unknown): value is InteractionNotation {
  return typeof value === 'string' && (INTERACTION_NOTATIONS as readonly string[]).includes(value)
}

/** How a view of an interaction is drawn: by its notation, as a sequence diagram in any other. None for a view of no interaction. */
export function interactionNotation(view: View | undefined): InteractionNotation | undefined {
  if (view?.interaction === undefined) return undefined
  return isInteractionNotation(view.notation) ? view.notation : 'umlSequence'
}
