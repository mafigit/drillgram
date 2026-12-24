// How the page finds what stands on the canvas (DisplayCanvas.vue), whose cards and lines are the
// elements of CanvasThings.vue. The rules of the keyboard, the focus and the bar over a card go by
// these. Each carries the id of what it stands for as `data-id`.

/** The canvas itself, the element whose edges are its own. */
export const CANVAS_SELECTOR = '.display-canvas'
/** What the camera moves: its transform is the view. */
export const CAMERA_SELECTOR = '.canvas-camera'
export const CARD_SELECTOR = '.canvas-card'
/** What holds the cards. */
export const CARDS_SELECTOR = '.canvas-cards'
export const LINE_SELECTOR = '.canvas-line'
/** The label of a line, as large as it is seen and pressed: where it is painted, far out elsewhere than its element stands. */
export const LABEL_SELECTOR = ':is(.canvas-message .canvas-label-hit, .canvas-painting :is([data-of=line], [data-of=frameLine]) rect[data-part=label])'
/** The labels brought out to be read, of the lines at a selected card. */
export const LIT_LABEL_SELECTOR = `.is-far-labels .canvas-painting .is-flowing ${LABEL_SELECTOR}`
/** The letters of the names of cards, where they are seen. */
const NAME_SELECTOR = '.canvas-painting [data-of=card] [data-part=title]'
/** Those of all cards but this one. */
export function otherNames(canvas: ParentNode, card: Element): Element[] {
  const painted = card.getAttribute('data-for')
  return [...canvas.querySelectorAll(NAME_SELECTOR)].filter((name) => name.closest('[data-piece]')?.getAttribute('data-piece') !== painted)
}

/** A card on the page, by its id. */
export const cardOf = (id: string, within: ParentNode = document) => within.querySelector<HTMLElement>(`${CARD_SELECTOR}[data-id="${CSS.escape(id)}"]`) ?? undefined

/** The bare canvas and what stands on it, not what lies over them: a panel, the minimap. */
export const GROUND_SELECTOR = '[data-testid="canvas-pane"]'

/** What the canvas paints that is no element for each thing: it says nothing and takes no press. */
export const PAINTING_SELECTOR = '.canvas-painting'
