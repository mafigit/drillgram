import { constraintText } from '@drillgram/model'
import { renderMarkdown } from '@/lib/markdown'
import type { CardData } from '../../scene/cards'
import { drawnAsSysml } from './sysmlForm'
import { drawnAsClassifier, drawnAsObject } from './umlForm'

/** What is written on a card under its name, or on a note: Markdown made safe HTML, or the braces of an OCL constraint as they are written (UML 10/15). */
export type Written = { html: string } | { constraint: string }

/** A sticky note is its text alone, no name over it (J69): what it says, else its name. */
export function writtenOn({ name, description, uml }: CardData, isNote: boolean): Written | undefined {
  const constraint = constraintText(uml)
  if (constraint !== undefined) return { constraint }
  const said = description ?? (isNote ? name : undefined)
  return said ? { html: renderMarkdown(said) } : undefined
}

/** How it is written there (main.css `.canvas-text`): larger on a note, in the font of code, from the left in a box with rows, else in the middle. */
export function writtenLook(card: CardData, isNote: boolean): 'is-note' | 'is-code' | 'is-rows' | undefined {
  if (isNote) return 'is-note'
  const rows = card.shape === 'table' || drawnAsClassifier(card) || drawnAsObject(card) || drawnAsSysml(card)
  return rows ? 'is-rows' : card.kind === 'code' ? 'is-code' : undefined
}
