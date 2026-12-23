import type { Held } from '../../session/drag'
import type { ConnectionEdge, ObjectNode } from './types'

// How the editor (DiagramEditor.vue) and the canvas it stands on speak to each other (#119): one way
// for every canvas. There are two, a component each, picked in one place: Vue Flow's (FlowCanvas.vue)
// and the one that paints a picture (DisplayCanvas.vue, behind a build flag, lib/displayCanvas.ts).
// What only one of them needs is made in that one.
//
// A canvas owns what a hand does on it: the camera, which card is under a press, what is held. The
// editor owns the workspace, what is selected and all that stands beside the diagram. What stands on
// the canvas, in its slot, finds the camera by `useCanvasSurface` (surface.ts).

/** What a canvas is given. */
export interface CanvasGiven {
  /** The cards where they stand, and which of them are selected. */
  nodes: ObjectNode[]
  /** The lines: chosen, faded, showing which way they run. */
  edges: ConnectionEdge[]
  /** Nothing is changed here now: locked, or in the past. Looking and selecting go on. */
  frozen?: boolean
  /** No card is moved, though nothing is locked: a comment waits for its place. */
  still?: boolean
  /** Every press adds to the selection ("Select several"), as one with a key of `ALSO_SELECT` does. */
  several?: boolean
  minZoom: number
  maxZoom: number
}

/** What a canvas tells. */
export interface CanvasTold {
  /** The cards with others selected or, while a hand has them, elsewhere. */
  'update:nodes': [nodes: ObjectNode[]]
  /** A line is chosen, or let go. */
  line: [id: string, chosen: boolean]
  /** The name of a frame around cards was pressed; `also`: beside what is selected. */
  frame: [id: string, also: boolean]
  /** The empty canvas was pressed. */
  ground: []
  /** A rubber band is being drawn, or was let go. */
  band: [drawn: boolean]
  /** A menu is asked for at a point of the window, on a card or on the empty canvas. */
  menu: [at: { x: number; y: number }, card?: string]
  /** A line was drawn from one card to another, or to itself. */
  connect: [ends: { source: string; target: string }]
  /**
   * Vue Flow alone tells this and `dropped`, and both go with it: nothing else is to be built on them.
   * Cards are in the hand, `card` the one under it, and the editor works out where they land.
   */
  held: [card: string, cards: Held[]]
  dropped: [cards: Held[]]
}

/** The keys that add a card to the selection: any of them, on any system; a learner tried Shift first (#57). */
export const ALSO_SELECT = ['Meta', 'Control', 'Shift']

// What a screen reader is told of the keys on a card (Vue Flow's description, which said the arrow
// keys move it); both of its texts, as it shows one or the other.
const CARD_KEY_TEXT = 'The arrow keys go to the next card that way; Shift and an arrow key move this one. Enter opens it, Space selects it, Tab goes on.'
export const CARD_KEYS = { 'node.a11yDescription.default': CARD_KEY_TEXT, 'node.a11yDescription.keyboardDisabled': CARD_KEY_TEXT }
