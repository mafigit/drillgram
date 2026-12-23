import { constraintText, instanceTitle, sysmlTitle, typedName } from '@drillgram/model'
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

const letters = (text: string) => text.replace(/\s/g, '')

/**
 * The title painted on a card as `said`, with its words whole: one that is too long for its line is
 * painted on two, and nothing there says that it is one. What the card may be titled is its name, or
 * that with the type of a usage, a part or an object.
 */
export function titleSaid(said: string, card: Pick<CardData, 'name' | 'uml' | 'sysml'>): string {
  return [card.name, sysmlTitle(card.name, card.sysml), typedName(card.name, card.uml), instanceTitle(card)].find((title) => letters(title) === letters(said)) ?? said
}
