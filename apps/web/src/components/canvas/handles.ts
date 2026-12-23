import type { Piece } from '../../scene/picture'

// What a piece of a painted picture is to a hand, the keyboard and a screen reader. The painting
// itself (painter.ts) says nothing and takes no press; over it DisplayCanvas.vue has an element for
// each piece its `handle` gives one, in sight or not, with the piece's `data-`. It is an element of
// its own and not the painted one, which is made anew with another level of detail and is gone out of
// sight, and the focus with it.
//
// What a press means its point says, not the element that caught it: a frame around cards has only
// its name to press.

export interface Handle {
  /** What it is, as ARIA has it. Unsaid: its words alone, as a frame's. */
  role?: 'group' | 'button' | 'img'
  /** What it is called. */
  label?: string
  /** The keyboard comes to it. Which one is the stop of Tab the rules of the keyboard say (cardFocus.ts, lineFocus.ts). */
  tab?: true
  /** It takes the pointer. */
  pointer?: true
}

/** Which pieces have one, and what. */
export type HandleOf = (piece: Piece) => Handle | undefined

/** For reading a diagram, as Vue Flow's canvas has them: a card, a line, the frames and the names of groups. */
export const handleToRead: HandleOf = ({ of, name, data }) => {
  switch (of) {
    case 'card':
    case 'note':
    case 'port':
      return { role: 'group', label: name, tab: true, pointer: true }
    case 'line':
      // One lifted from inside its cards is changed there: read, and no button.
      return data?.lifted === undefined ? { role: 'button', label: name, tab: true, pointer: true } : { role: 'img', label: name, pointer: true }
    case 'frameLine':
      return { role: 'img', label: name, pointer: true }
    case 'group':
      return { role: 'button', label: name, tab: true, pointer: true }
    case 'frame':
    case 'enclosing':
      return {}
    default:
      return undefined
  }
}
