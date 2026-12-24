import type { Point, Workspace } from '@drillgram/model'
import type { Placed } from '../../session/drag'
import type { TagLens } from '../../scene/reader'
import type { Piece } from '../../scene/picture'
import type { SceneInput } from '../../scene/scene'
import type { LineDropped, PictureHit } from '@drillgram/core'
import type { CanvasPlace } from '../../lib/onCanvas'
import type { ConnectionEdge, ObjectNode } from './types'

// How the editor (DiagramEditor.vue) and the canvas it stands on (PaintedCanvas.vue) speak to each
// other (#119).
//
// The canvas owns what a hand does on it: the camera, which card is under a press, what is held. The
// editor owns the workspace, what is selected and all that stands beside the diagram. What stands on
// the canvas, in its slot, finds the camera by `useCanvasSurface` (surface.ts).

/**
 * What of the picture waits to be drawn: nothing, something, or where something in sight stands. `flush`: no
 * more than the page still draws in this same go. Who measures what is drawn waits for that too; to say of it
 * that the canvas is busy would be on and off within a frame, which a screen reader reads out (J25).
 */
export type Waits = 'nothing' | 'flush' | 'some' | 'places'

/** What the canvas is given of the cards and lines, and of how they may be handled. */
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

/** The view as it is seen: the canvas makes its picture itself. */
export interface CanvasSeen {
  /** With the view opened in it. */
  workspace: Workspace
  view: string
  lens: TagLens
  notesHidden: boolean
  /** The rest of what the page's own picture takes, asked for only where the page draws. */
  input: () => SceneInput
  /** The routes the page's engine laid, of the lines and of those to the frame, of cards held for where they would land. */
  routes: SceneInput['routes']
  frameRoutes: SceneInput['frameRoutes']
  /** The icons there are: another one each time that is known better. */
  icons: unknown
}

/** What it is given for its picture. */
export interface PictureGiven {
  seen: CanvasSeen
  /** The core with the open log in it (lib/onCanvas.ts), once it is there. Without, nothing on the canvas can be moved. */
  place?: CanvasPlace
  /** Nor does it come any more. */
  gone?: boolean
  /** Told once the picture stands: that core comes after it. */
  isDrawn?: () => void
  icon: IconTold
  /** What the frame of an opened box says while nothing is inside. */
  empty?: string
  /** What of the pieces that are no card and no line of the view is chosen (a message, a line to the frame), and of a flow that is played: the step that is on, what steps back. By the pieces' ids. */
  marks?: CanvasMarked
  /** What moves by itself now; nothing: what is elsewhere stands there at once. */
  moves?: CanvasMoves
  /** The frames around cards that show how they are deleted: pointed at, or chosen. */
  framed?: ReadonlySet<string>
}
/** The cards move by themselves (cardMotion.ts), and the lines step back meanwhile: on the spot while they are arranged, then to their new places, as after a step in the history. */
export interface CanvasMoves {
  how: 'thinking' | 'gliding'
  by: 'arrange' | 'history'
  /** Where only some cards are arranged, which. */
  cards?: ReadonlySet<string>
}
export interface CanvasMarked {
  chosen?: string
  current?: string
  /** What is pointed at or chosen of the lines: far out their labels say all they can. */
  pointed?: readonly string[]
  faded: ReadonlySet<string>
}
/** What the page has of an icon: the URL of its picture, its title, how wide it is for its height. */
export interface IconTold {
  url: (name: string) => string | undefined
  title: (name: string) => string
  ratio: (name: string) => number | undefined
}

/**
 * What a press means that does more than select a card or a line: `of` and `thing` say what it is on,
 * `id` which piece of the picture. On a `part` of a card that has something to press ("open", "pin"), it
 * is for that. `twice`: a second press on the same, which is for what this says.
 */
export type CanvasPick = Pick<NonNullable<PictureHit['hit']>, 'thing' | 'part'> & { id: string; of: Piece['of']; twice?: NonNullable<PictureHit['hit']>['twice'] | true; at: { x: number; y: number } }

/** What the canvas tells. */
export interface CanvasTold {
  /** The cards with others selected or, while a hand has them, elsewhere. */
  'update:nodes': [nodes: ObjectNode[]]
  /** A line is chosen, or let go. */
  line: [id: string, chosen: boolean]
  /** The name of a frame around cards was pressed; `also`: beside what is selected. */
  frame: [id: string, also: boolean]
  /** A frame around cards is to be deleted, its cards stay: pressed on what stands on it (FrameTools.vue). */
  unframe: [id: string]
  /** The empty canvas was pressed. */
  ground: []
  /** A rubber band is being drawn, or was let go. */
  band: [drawn: boolean]
  /** A menu is asked for at a point of the window, on a card or on the empty canvas. */
  menu: [at: { x: number; y: number }, card?: string]
  /** A line was drawn from one card to another, or to itself: what it made, or why nothing. */
  drawn: [made: LineDropped]
  /** A press that does more than select (`CanvasPick`). Where each leads is the editor's to say. */
  pick: [on: CanvasPick]
  /** What is still to be drawn, while its picture is made and painted. */
  waits: [what: Waits]
  /** Where the one card in the hand would land; none: none is held any more, or several. The lines are laid for there. */
  lands: [card: Placed | undefined]
  /** The canvas moved cards that were in a hand, or they stayed: where they stood before. The editor says it (movedWords.ts). */
  moved: [before: ReadonlyMap<string, Point>]
  /** Other things stand on the canvas, or elsewhere: what is pressed there is another, and nobody has seen it yet. Of what comes in pieces (standing.ts), with the first and the last. */
  stands: []
  /** What is in sight is painted as it is at this zoom, after a step of it: names and labels may stand elsewhere. */
  settled: []
  /** The lit lines whose labels have no room far out, by the ids of their pieces: they wait. */
  waiting: [lines: ReadonlySet<string>]
  /** Why nothing came of what a hand did, in words. */
  refused: [why: string]
}

/** The keys that add a card to the selection: any of them, on any system; a learner tried Shift first (#57). */
export const ALSO_SELECT = ['Meta', 'Control', 'Shift']

/** What a screen reader is told of the keys on a card. */
export const CARD_KEYS = 'The arrow keys go to the next card that way; Shift and an arrow key move this one. Enter opens it, Space selects it, Tab goes on.'
