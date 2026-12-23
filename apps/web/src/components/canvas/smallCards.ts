import { isActivityNode, isControlNode, isPort, sysmlSign } from '@drillgram/model'
import type { CardData } from '../../scene/cards'

/** A card drawn as the sign of a control node (J106) or a SysML junction: a bar, a diamond, a dot. */
export const isControl = ({ uml, sysml, shape }: CardData) => !shape && ((isActivityNode(uml?.metaclass) && isControlNode(uml?.metaclass)) || (!uml && sysmlSign(sysml?.metaclass) !== undefined))

/** The class of a card too small to hold its tools at its top edge: where they stand then main.css says (`.card-tools`). */
export function smallOf(data: CardData | undefined): 'is-sign' | 'is-port' | 'is-uml-control' | undefined {
  if (!data) return undefined
  if (data.uml?.metaclass === 'Pseudostate' || data.uml?.metaclass === 'FinalState') return 'is-sign'
  if (isPort(data)) return 'is-port'
  return isControl(data) ? 'is-uml-control' : undefined
}
