// What a canvas is made of, as a test finds it (docs/agents/testing.md, "Which canvas"). The
// journeys ask the page object (pages/editor.ts) for what a person sees; the page object asks
// here, the only place that names the parts of a canvas. A second canvas is a second list of
// them, not a second journey. `src/lib/__tests__/journeysByMeaning.spec.ts` keeps it so.

import { PAINTED } from './asked.ts'

/** The parts of a canvas. Each is a CSS selector, but the last: a class. */
export type CanvasParts = {
  /** What shows the diagram: its box is all there is to see of it, its ground lies under the cards. */
  surface: string
  /** What the camera moves: the diagram, with all that is drawn in it. Its transform's scale says how large that is: 1 is its own size. */
  camera: string
  /** The empty canvas, where a press meets no card, line or panel. */
  empty: string
  /** What stands over the canvas at its edges and takes a press: the key, the zoom, the title row. */
  panel: string
  /** The row over the canvas with the view's title. */
  titleRow: string
  /** The surface while cards are drawn far out: name and kind alone. */
  far: string
  /** The surface while the labels of lines are drawn larger, as far out. */
  farLabels: string

  /** A card, with all that belongs to it. */
  card: string
  /** The name on a card. */
  cardName: string
  /** The shape a card is drawn as: its border and its ground. */
  shape: string
  /** The outline of a shape that is no rectangle: a cylinder, a diamond. */
  outline: string
  /** The words of a card under its name. */
  text: string
  /** Those of every card but a note, which is nothing but its words. */
  description: string
  /** A card whose words came as a drawing had them, at the drawing's size (J180). */
  drawnText: string
  /** The row of a card with its name, and what stands beside it. */
  nameRow: string
  /** The icon of a card. */
  icon: string
  /** A small part of a card's edge a line is drawn from. */
  handle: string
  /** The name on a frame around cards. */
  frameName: string

  /** A line, with its label. */
  line: string
  /** The line itself, an SVG path from its source to its target. */
  path: string
  /** The path of a line between a card and the frame of the opened box. */
  frameLinePath: string
  /** The label of such a line, with its ground. */
  frameLineLabel: string
  /** What a line's label says. */
  label: string
  /** The ground a label stands on: its box. */
  labelGround: string
  /** A label the selection of a card brought out, with its ground. */
  litLabel: string
  /** A label shown for the pointer over its line. */
  pointedLabel: string
  /** A label that waits: it has no room to be read. */
  waitingLabel: string
  /** The arrowhead of a line to the frame of the opened box. */
  boundaryArrow: string

  /** The picture that shows how cards and lines look, where it is not they themselves: each of them says in `data-for` what of it is its own (`data-piece`). */
  painting?: string
  /** A card as it is painted there. */
  drawnCard?: string

  /** The line a hand draws from a card, while it has it. */
  handLine: string
  /** The surface once a hand can move what is on it. */
  movable: string
  /** What is seen of a line's label, by the parts of a line as it is drawn; a painted one is elsewhere than the line a press finds. */
  drawnLine: string
  drawnLabel: string
  /** A label of a line to the frame of the opened box. */
  drawnFrameLabel: string
  drawnGround: string
  drawnPath: string
  /** The letters of a card's name as they are drawn, and of a frame's. */
  drawnName: string
  drawnFrameName: string
  /** The badge of a box with parts, a button. */
  badge: string

  /** The class of a card or a line that is selected. */
  selected: string
}

/** The canvas of the viewer that ships, and of the editor for one release more where a build asks for it: Vue Flow, with a card and a line a component each. */
export const VUE_FLOW: CanvasParts = {
  surface: '.vue-flow',
  camera: '.vue-flow__viewport',
  empty: '.vue-flow__pane',
  panel: '.vue-flow__panel:not(.pointer-events-none)',
  titleRow: '.view-title-panel',
  far: '.vue-flow.is-far',
  farLabels: '.vue-flow.is-far-labels',

  card: '.vue-flow__node',
  cardName: '[data-card-name]',
  shape: '.object-card',
  outline: '.card-shape-outline',
  text: '.card-text',
  description: '.object-card:not(.is-note) .card-text',
  drawnText: '.has-drawn-text',
  nameRow: '.card-name-row',
  icon: '.card-icon',
  handle: '.vue-flow__handle',
  frameName: '.card-group-name',

  line: '.vue-flow__edge',
  path: 'path.vue-flow__edge-path',
  frameLinePath: '[data-testid=boundary-connector]',
  frameLineLabel: '[data-testid=boundary-relationship]',
  label: '.vue-flow__edge-text',
  labelGround: '.vue-flow__edge-textbg',
  litLabel: '.edge-label.is-lit .vue-flow__edge-textwrapper',
  pointedLabel: '.edge-label.is-pointed',
  waitingLabel: '.edge-label:not(.is-legible) .vue-flow__edge-text',
  boundaryArrow: '#boundary-arrow path',

  handLine: '.vue-flow__connection',
  movable: '.vue-flow',
  drawnLine: '[data-testid="relationship"]',
  drawnLabel: '.vue-flow__edge-text',
  drawnFrameLabel: '[data-testid="boundary-relationship"]',
  drawnGround: '.vue-flow__edge-textbg',
  drawnPath: 'path.vue-flow__edge-path',
  drawnName: '[data-card-name]',
  drawnFrameName: '.card-group-name',
  badge: 'button:has([data-testid="has-parts"])',

  selected: 'selected',
}

/**
 * A part a canvas does not have: no selector, so that whoever asks for it fails with these words. One
 * that finds nothing would pass where a journey expects there to be none.
 */
const none = (why: string) => `:not-on-this-canvas("${why}")`
const AS_PAINTED = 'painted, no element of its card or its line'
const NOT_YET = 'not there yet (#105)'

/**
 * The canvas that paints a view's picture (DisplayCanvas.vue, #105): the editor's (PaintedCanvas.vue, #119),
 * and the viewer's where it is built with `VITE_DISPLAY_CANVAS`. A card and a line are elements over the painting (CanvasThings.vue), where a
 * press, the keyboard and a screen reader find them; how they look is in the painting, which a journey
 * asks by its test id, `painting`. What is not there yet is named so.
 */
export const DISPLAY_LIST: CanvasParts = {
  surface: '.display-canvas',
  camera: '.canvas-camera',
  empty: '[data-testid=canvas-pane]',
  panel: '.vue-flow__panel:not(.pointer-events-none)',
  titleRow: '.view-title-panel',
  far: '.display-canvas.is-far',
  farLabels: '.display-canvas.is-far-labels',

  card: '.canvas-card',
  cardName: '[data-card-name]:not([data-piece])',
  // The card itself: as large as what is painted of it, and with its words.
  shape: '.canvas-card',
  outline: none(AS_PAINTED),
  text: '.canvas-text',
  description: '.canvas-text:not(.is-note)',
  drawnText: '.has-drawn-text',
  nameRow: none(AS_PAINTED),
  icon: none(AS_PAINTED),
  handle: '.canvas-connect',
  frameName: none('the name is all there is to press of a frame'),

  line: '.canvas-line',
  path: 'path.canvas-line-hit',
  frameLinePath: '[data-testid=boundary-relationship] path.canvas-line-hit',
  frameLineLabel: '[data-testid=boundary-relationship] .canvas-label-hit',
  label: '.canvas-label-words',
  labelGround: '.canvas-label-hit',
  litLabel: '.is-far-labels .canvas-painting .is-flowing rect[data-part=label]',
  pointedLabel: none(NOT_YET),
  waitingLabel: none(NOT_YET),
  boundaryArrow: none(AS_PAINTED),

  painting: '[data-testid=painting]',
  handLine: '[data-testid=hand-line]',
  // The core that does it comes once the diagram is drawn.
  movable: '.display-canvas[data-movable]',
  drawnCard: '.canvas-painting [data-of=card]',
  drawnLine: '.canvas-painting [data-of=line]',
  drawnLabel: 'text[data-part=label]',
  drawnFrameLabel: '.canvas-painting [data-of=frameLine] text[data-part=label]',
  drawnGround: 'rect[data-part=label]',
  drawnPath: ':scope > path',
  drawnName: '.canvas-painting [data-of=card] [data-part=title]',
  drawnFrameName: '.canvas-painting [data-of=group] text[data-part=title]',
  badge: '.canvas-open.has-parts',

  selected: 'selected',
}

/** All there are. */
export const CANVASES = [VUE_FLOW, DISPLAY_LIST]

/** The canvas the journeys are played on: the one place that says so. */
export const TODAYS_CANVAS: CanvasParts = PAINTED ? DISPLAY_LIST : VUE_FLOW
