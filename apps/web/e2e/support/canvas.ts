// What the canvas is made of, as a test finds it (docs/agents/testing.md, "Parts of the canvas"). The
// journeys ask the page object (pages/editor.ts) for what a person sees; the page object asks
// here, the only place that names the parts of the canvas.
// `src/lib/__tests__/journeysByMeaning.spec.ts` keeps it so.

/**
 * The canvas that paints a view's picture (DisplayCanvas.vue, #105): the editor's (PaintedCanvas.vue, #119),
 * and the viewer's. A card and a line are elements over the painting (CanvasThings.vue), where a
 * press, the keyboard and a screen reader find them; how they look is in the painting, which a journey
 * asks by its test id, `painting`. Each part is a CSS selector, but the last: a class.
 */
export const CANVAS = {
  /** What shows the diagram: its box is all there is to see of it, its ground lies under the cards. */
  surface: '.display-canvas',
  /** What the camera moves: the diagram, with all that is drawn in it. Its transform's scale says how large that is: 1 is its own size. */
  camera: '.canvas-camera',
  /** The empty canvas, where a press meets no card, line or panel. */
  empty: '[data-testid=canvas-pane]',
  /** What stands over the canvas at its edges and takes a press: the key, the zoom, the title row. */
  panel: '.canvas-panel:not(.pointer-events-none)',
  /** The row over the canvas with the view's title. */
  titleRow: '.view-title-panel',
  /** The surface while cards are drawn far out: name and kind alone. */
  far: '.display-canvas.is-far',
  /** The surface while the labels of lines are drawn larger, as far out. */
  farLabels: '.display-canvas.is-far-labels',

  /** A card, with all that belongs to it. */
  card: '.canvas-card',
  /** The name on a card. */
  cardName: '[data-card-name]:not([data-piece])',
  /** The card itself: as large as what is painted of it, and with its words. */
  shape: '.canvas-card',
  /** The words of a card under its name. */
  text: '.canvas-text',
  /** Those of every card but a note, which is nothing but its words. */
  description: '.canvas-text:not(.is-note)',
  /** A card whose words came as a drawing had them, at the drawing's size (J180). */
  drawnText: '.has-drawn-text',
  /** A small part of a card's edge a line is drawn from. */
  handle: '.canvas-connect',

  /** A line, with its label. */
  line: '.canvas-line',
  /** The line itself, an SVG path from its source to its target. */
  path: 'path.canvas-line-hit',
  /** The path of a line between a card and the frame of the opened box. */
  frameLinePath: '[data-testid=boundary-relationship] path.canvas-line-hit',
  /** The label of such a line, with its ground. */
  frameLineLabel: '[data-testid=boundary-relationship] .canvas-label-hit',
  /** What a line's label says. */
  label: '.canvas-label-words',
  /** The ground a label stands on: its box. */
  labelGround: '.canvas-label-hit',
  /** A label the selection of a card brought out, with its ground. */
  litLabel: '.is-far-labels .canvas-painting .is-flowing rect[data-part=label]',

  /** The picture that shows how cards and lines look: each of them says in `data-for` what of it is its own (`data-piece`). */
  painting: '[data-testid=painting]',
  /** A card as it is painted there. */
  drawnCard: '.canvas-painting [data-of=card]',

  /** The line a hand draws from a card, while it has it. */
  handLine: '[data-testid=hand-line]',
  /** The surface once a hand can move what is on it: the core that does it comes once the diagram is drawn. */
  movable: '.display-canvas[data-movable]',
  /** What is seen of a line's label, by the parts of a line as it is drawn; which is elsewhere than the line a press finds. */
  drawnLine: '.canvas-painting [data-of=line]',
  drawnLabel: 'text[data-part=label]',
  /** A label of a line to the frame of the opened box. */
  drawnFrameLabel: '.canvas-painting [data-of=frameLine] text[data-part=label]',
  /** Such a line that is chosen, as the painting marks it. */
  chosenFrameLine: '.canvas-painting [data-of=frameLine].is-chosen',
  drawnGround: 'rect[data-part=label]',
  drawnPath: ':scope > path',
  /** The letters of a card's name as they are drawn, and of a frame's. */
  drawnName: '.canvas-painting [data-of=card] [data-part=title]',
  drawnFrameName: '.canvas-painting [data-of=group] text[data-part=title]',
  /** The badge of a box with parts, a button. */
  badge: '.canvas-open.has-parts',

  /** The class of a card or a line that is selected. */
  selected: 'selected',
}
