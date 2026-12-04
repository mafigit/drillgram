import type { View, Workspace } from '../diagram/workspace'
import { interactionMessages } from './interaction'
import type { Interaction } from './interaction'
import { interactionNotation } from './interactionViews'
import type { InteractionNotation } from './interactionViews'

// UML's interaction overview diagram (UML 2.5.1, 17.10; issue "UML 14/15", J116): an activity
// (J106) whose nodes are interactions. Its control nodes and flows are the activity's; its own
// nodes are boxes that stand for an interaction of the workspace (`Workspace.interactions`), each
// naming it by its id (`UmlElement.interaction`, a part of `ELEMENT_PARTS`):
//
// - an interaction use (`InteractionUse`), drawn as a frame with "ref" in its corner and the
//   interaction's name in it;
// - an inline interaction (`Interaction`), drawn as a frame with "sd" in its corner and the
//   interaction drawn small in it: a line per message.
//
// Either opens as any box does, but onto a view of the interaction it names, in the notation
// `OPENS_AS` gives its metaclass (a sequence diagram): the view there is, else one made the first
// time (interactionOverviewEvents.ts). A `ref` fragment of a sequence diagram (J107) names its
// interaction by the same id (`CombinedFragment.interaction`) and opens it the same way.
//
// Pure: the lists, where an interaction is drawn and the lines of an inline one. Nothing here
// imports the model at run time, so model.ts can take the lists.

/** The nodes of an interaction overview that stand for an interaction: an interaction use, an inline interaction. */
export const UML_INTERACTION_NODES = ['InteractionUse', 'Interaction'] as const
export type UmlInteractionNode = (typeof UML_INTERACTION_NODES)[number]

export function isInteractionNode(metaclass: unknown): metaclass is UmlInteractionNode {
  return typeof metaclass === 'string' && (UML_INTERACTION_NODES as readonly string[]).includes(metaclass)
}

/**
 * An inline interaction drawn small: a line per message, top to bottom, by the names of the
 * lifelines' boxes ("Shop → Customer: refund()"). The canvas, the SVG and PlantUML write these.
 */
export function inlineMessageLines(interaction: Interaction | undefined, nameOf: (object: string) => string): string[] {
  if (!interaction) return []
  return interactionMessages(interaction).map((message) => `${nameOf(message.from)} → ${nameOf(message.to)}: ${message.text}`)
}

/** The word in the corner of a node's frame: "ref" for an interaction use, "sd" for an inline interaction. */
export const INTERACTION_NODE_TAG: Record<UmlInteractionNode, string> = {
  InteractionUse: 'ref',
  Interaction: 'sd',
}

/**
 * The first view that draws an interaction in a notation (a sequence diagram: `umlSequence`), as
 * the editor draws it (`interactionNotation`: a view of an interaction in no notation of one is a
 * sequence diagram); none when no view does, or when there is no such interaction.
 */
export function viewOfInteraction(ws: Workspace, interactionId: string, notation: InteractionNotation): string | undefined {
  if (!Object.hasOwn(ws.interactions ?? {}, interactionId)) return undefined
  return ws.views.find((view: View) => view.interaction === interactionId && interactionNotation(view) === notation)?.id
}

/**
 * An interaction's name: that of the view that draws it as a sequence diagram, else of any view of
 * it (a communication or a timing diagram); none when no view shows it. What a node's form, a ref's
 * form and an import (#45) call an interaction, and what XMI writes as its name.
 */
export function interactionName(ws: Workspace, interactionId: string): string | undefined {
  const viewId = viewOfInteraction(ws, interactionId, 'umlSequence') ?? ws.views.find((view) => view.interaction === interactionId)?.id
  return ws.views.find((view) => view.id === viewId)?.name
}

/**
 * The interactions a node or a ref can name, each by its name (`interactionName`), in the order the
 * workspace keeps them; those no view shows are left out, as they cannot be told apart.
 */
export function namedInteractions(ws: Workspace): { id: string; name: string }[] {
  return Object.keys(ws.interactions ?? {}).flatMap((id) => {
    const name = interactionName(ws, id)
    return name === undefined ? [] : [{ id, name }]
  })
}

/**
 * The name of the interaction a ref's text refers to (UML 2.5.1, 17.7.4: `[attribute =]
 * interaction [(arguments)] [: return value]`): the text without the attribute its return value is
 * given to, the arguments and the return value, trimmed. A ref keeps its text as written; the model
 * has no place of its own for its arguments.
 */
export function refInteractionName(text: string): string {
  const named = text.replace(/^[^=():]*=(?!=)/, '')
  return named.split(/[(:]/)[0]!.trim()
}

/** The interaction a ref's text names (`interactionOfRef`), or why it names none. */
export type RefTarget = { interaction: string } | { why: string }

/**
 * The interaction of the workspace a ref of the text `text` names, as the ref in the interaction
 * `inside` (#45): the one interaction whose name (`interactionName`) is the name the text gives
 * (`refInteractionName`), exactly, case too. Else why none: no interaction or several have that
 * name, or the one it is in has it (a ref never names the interaction it is in: that would be the
 * interaction using itself, which nobody draws on purpose), or the text names nothing.
 */
export function interactionOfRef(ws: Workspace, text: string, inside: string | undefined): RefTarget {
  const name = refInteractionName(text)
  if (name === '') return { why: 'its text names no interaction' }
  if (inside !== undefined && interactionName(ws, inside) === name) return { why: `it is in the interaction called "${name}"` }
  const called = namedInteractions(ws).filter((one) => one.name === name)
  if (called.length === 1) return { interaction: called[0]!.id }
  return { why: called.length === 0 ? `no interaction is called "${name}"` : `${called.length} interactions are called "${name}"` }
}

/**
 * Why a ref of the text `text` in the interaction `inside` names no interaction (#45), for the
 * list of fragments and an agent: `interactionOfRef`'s reason, else (one interaction has its name,
 * but it was given its name only) "it was given its name only".
 */
export function whyRefNamesNone(ws: Workspace, text: string | undefined, inside: string | undefined): string {
  const target = interactionOfRef(ws, text ?? '', inside)
  return 'why' in target ? target.why : 'it was given its name only'
}
