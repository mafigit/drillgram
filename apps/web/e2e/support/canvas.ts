// What a canvas is made of, as a test finds it (docs/agents/testing.md, "Which canvas"). The
// journeys ask the page object (pages/editor.ts) for what a person sees; the page object asks
// here, the only place that names the parts of a canvas. A second canvas is a second list of
// them, not a second journey. `src/lib/__tests__/journeysByMeaning.spec.ts` keeps it so.

/** The parts of a canvas. Each is a CSS selector, but the last two: a class and a property. */
export type CanvasParts = {
  /** What shows the diagram: its box is all there is to see of it, its ground lies under the cards. */
  surface: string
  /** What the camera moves: the diagram, with all that is drawn in it. */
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

  /** The class of a card or a line that is selected. */
  selected: string
  /** The property of the surface that says how large the diagram is drawn: 1 is its own size. */
  zoom: string
}

/** The canvas the editor and the viewer have today: Vue Flow, with a card and a line a component each. */
const VUE_FLOW: CanvasParts = {
  surface: '.vue-flow',
  camera: '.vue-flow__viewport',
  // The display list of the viewer (support/viewer.ts) has one element for it.
  empty: '.vue-flow__pane, [data-testid=canvas-pane]',
  panel: '.vue-flow__panel:not(.pointer-events-none)',
  titleRow: '.view-title-panel',
  far: '.vue-flow.is-far',
  farLabels: '.vue-flow.is-far-labels',

  card: '.vue-flow__node',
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
  label: '.vue-flow__edge-text',
  labelGround: '.vue-flow__edge-textbg',
  litLabel: '.edge-label.is-lit .vue-flow__edge-textwrapper',
  pointedLabel: '.edge-label.is-pointed',
  waitingLabel: '.edge-label:not(.is-legible) .vue-flow__edge-text',
  boundaryArrow: '#boundary-arrow path',

  selected: 'selected',
  zoom: '--zoom',
}

/** The canvas the journeys are played on: the one place that says so. */
export const TODAYS_CANVAS: CanvasParts = VUE_FLOW
