import { constraintText, isActivityNode, isControlNode, isPort, sysmlSign } from '@drillgram/model'
import type { CardData } from '../../scene/cards'
import { drawnAsSysml } from './sysmlForm'
import { drawnAsClassifier, drawnAsObject } from './umlForm'

/** What a second press on a card is for: its diagram, its name or its text in place, its form. */
export type PressedTwice = 'open' | 'rename' | 'write' | 'form'

/**
 * What a double-click or a double tap on a card does, on its `name` or elsewhere on it, but not on
 * a button, a link or a field of its own. The core's `hit` says the same (packages/core
 * src/display/hit.rs).
 */
export function pressedTwice(data: CardData, on: { name: boolean; locked: boolean }): PressedTwice | undefined {
  const { uml, sysml } = data
  const vertex = uml?.metaclass === 'Pseudostate' || uml?.metaclass === 'FinalState'
  // A box with parts opens (J123); its name and text are written in its form ("Edit").
  if (data.opens && data.parts > 0 && !vertex) return 'open'
  if (on.locked) return undefined
  // Gathered from another workspace (J99): its name and text are written there; the form says so.
  if (data.linkedFrom !== undefined) return 'form'
  if (on.name) return 'rename'
  // A table's columns are written in its form, and so are a UML classifier's compartments and what
  // has a notation of its own, where that is what is drawn. An OCL constraint's text is written in
  // its form too, which says where it does not parse (UML 10/15).
  const control = (isActivityNode(uml?.metaclass) && isControlNode(uml?.metaclass)) || (!uml && sysmlSign(sysml?.metaclass) !== undefined)
  const notation = !data.shape && (drawnAsClassifier(data) || drawnAsObject(data) || (!isPort(data) && drawnAsSysml(data)) || control)
  return data.shape === 'table' || notation || constraintText(uml) !== undefined ? 'form' : 'write'
}
