import { cardSize, flowSequence, flowStyle, holdsCard, interactionLayout, interactionNotation, interactionOfView, sysmlEventMarks, sysmlLifelineEventsOf, timingLayout } from '@drillgram/model'
import type { InteractionLayout, SysmlEventMark, TimingLayout, View, Workspace } from '@drillgram/model'
import type { LabelSize } from './frames'
import { sequenceLayout } from './sequenceLayout'
import type { SequenceLayout } from './sequenceLayout'

// The layouts of a view (#112): where a flow drawn as a sequence diagram (J97), a sequence diagram
// (J107) and a timing diagram (J115) put their cards, lifelines and messages, and SysML's event
// occurrences on the lifelines. Worked out from the workspace and the view, never kept; the sizes
// of the labels come in as `labelSize`, the one thing a platform measures.

function viewOf(ws: Workspace, viewId: string): View {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) throw new Error(`layouts: no view ${viewId}`)
  return view
}

/**
 * The flow `viewId` as a sequence diagram: where its cards stand, their lifelines, its steps and
 * the boundary of its box around the cards inside it. None unless the flow is drawn as one.
 */
export function sequenceOfView(ws: Workspace, viewId: string, labelSize: LabelSize): SequenceLayout | undefined {
  const view = viewOf(ws, viewId)
  if (flowStyle(view) !== 'sequence') return undefined
  const told = flowSequence(ws, viewId)
  if (!told) return undefined
  const scoped = view.scope !== undefined
  return sequenceLayout(
    {
      participants: told.participants.map((p) => ({ id: p.id, size: cardSize(view, p.id), inside: scoped && holdsCard(ws, viewId, p.id) })),
      messages: told.messages.map((m) => ({
        id: String(m.number),
        from: m.from,
        to: m.to,
        label: `${m.number}. ${m.text}${m.technology ? ` [${m.technology}]` : ''}`,
        reply: m.reply,
      })),
    },
    labelSize,
  )
}

/** The lifelines of the interaction `viewId` shows whose cards are on it, each with its card's size. */
function lifelinesOn(ws: Workspace, viewId: string, notation: 'umlSequence' | 'umlTiming') {
  const view = viewOf(ws, viewId)
  const interaction = interactionNotation(view) === notation ? interactionOfView(ws, viewId) : undefined
  if (!interaction) return undefined
  const lifelines = interaction.lifelines.filter((l) => Object.hasOwn(view.positions, l.object))
  return { lifelines: lifelines.map((l) => ({ id: l.object, size: cardSize(view, l.object) })), interaction }
}

/** The sequence diagram `viewId` laid out; none unless the view is drawn as one. */
export function interactionLaidOf(ws: Workspace, viewId: string, labelSize: LabelSize): InteractionLayout | undefined {
  const input = lifelinesOn(ws, viewId, 'umlSequence')
  return input && interactionLayout(input, labelSize)
}

/** The timing diagram `viewId` laid out; none unless the view is drawn as one. */
export function timingLaidOf(ws: Workspace, viewId: string, labelSize: LabelSize): TimingLayout | undefined {
  const input = lifelinesOn(ws, viewId, 'umlTiming')
  return input && timingLayout(input, labelSize)
}

/**
 * SysML v2's event occurrences its messages start and end at, on their lifelines (SysML 7/10), for
 * the sequence diagram `viewId` laid out as `laid`; on a SysML sequence view also those no message
 * meets, as each lifeline's box declares them.
 */
export function interactionEventsOf(ws: Workspace, viewId: string, laid: InteractionLayout | undefined): SysmlEventMark[] {
  const interaction = interactionOfView(ws, viewId)
  if (!laid || !interaction) return []
  // Those of the parts nested in a lifeline that are no lifelines of their own too (#103).
  const lifelines = new Set(interaction.lifelines.map((lifeline) => lifeline.object))
  const declared = viewOf(ws, viewId).notation === 'sysmlSequence' ? (lifeline: string) => sysmlLifelineEventsOf(ws.model.objects, lifeline, lifelines) : undefined
  return sysmlEventMarks(interaction, laid, declared)
}
