import type { InteractionLayout, Point, TimingLayout } from '@drillgram/model'
import { timingBoxes } from '../../scene/timingDrawing'
import type { SequenceLayout } from '../../scene/sequenceLayout'
import type { Box } from './geometry'

type Size = { width: number; height: number }

/** What a view draws beside its cards and frames that a fit is to show whole. */
export interface LabelsDrawn {
  interaction?: Pick<InteractionLayout, 'messages' | 'lifelines' | 'fragments'>
  timing?: TimingLayout
  sequence?: Pick<SequenceLayout, 'messages' | 'lifelines' | 'boundary'>
  /** The lines between cards, and where the engine put the label of each. */
  lines: readonly { id: string; label?: string }[]
  routes: ReadonlyMap<string, { labelAt?: Point }>
  /** The lines to the opened box's frame, the middle of the label of each. */
  frameLines: readonly { label?: string; labelX: number; labelY: number }[]
  labelSize: (text: string) => Size
}

/**
 * Where the labels of the lines are drawn, the lines to the frame's too: a fit shows them whole
 * (J13). Pure, so that the core has the same rule (packages/core src/canvas/labels.rs, #119).
 */
export function labelBoxesOf({ interaction, timing, sequence, lines, routes, frameLines, labelSize }: LabelsDrawn): Box[] {
  return [
    // A UML sequence diagram (J107): its labels, its lifelines and its fragments.
    ...(interaction?.messages.map((m) => m.labelBox) ?? []),
    ...(interaction?.lifelines.map((line) => ({ x: line.x, y: line.top, width: 1, height: line.bottom - line.top })) ?? []),
    ...(interaction?.fragments.map((fragment) => fragment.box) ?? []),
    // A UML timing diagram (J115): its bands, its labels and its axis.
    ...(timing ? timingBoxes(timing) : []),
    ...(timing?.messages.map((m) => m.labelBox) ?? []),
    // A sequence diagram (J97): its labels, and its lifelines, which reach below the cards.
    ...(sequence?.messages.map((m) => m.labelBox) ?? []),
    ...(sequence?.lifelines.map((line) => ({ x: line.x, y: line.top, width: 1, height: line.bottom - line.top })) ?? []),
    ...(sequence?.boundary ? [sequence.boundary] : []),
    ...lines.flatMap((line) => {
      const at = routes.get(line.id)?.labelAt
      return at && line.label ? [{ ...at, ...labelSize(line.label) }] : []
    }),
    ...frameLines.flatMap((line) => {
      if (!line.label) return []
      const size = labelSize(line.label)
      return [{ x: line.labelX - size.width / 2, y: line.labelY - size.height / 2, ...size }]
    }),
  ]
}
