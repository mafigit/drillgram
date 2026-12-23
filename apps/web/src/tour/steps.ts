import { CARD_SELECTOR } from '../components/canvas/things'
import type { Side } from '../spotlight/place'

// The tour (J63): what it says, what each step points at, and how it knows that what a step
// asks for was done. It is told on the example (the made-up bookshop), in a workspace of its
// own (#92): five short steps, the rest of the app is found where it is used.

/** The box of the example the tour opens, and the card it shows connecting. */
export const TOUR_BOX = 'Web Shop'
const TOUR_CARD = 'Customer'
/** The name of the workspace the tour makes of the example. */
export const TOUR_WORKSPACE = 'Bookshop example'

/** The diagrams of the example a step can be about: the Overview and the inside of the tour's box. */
export type TourPlace = 'overview' | 'inside'

/** What the tour knows of the editor: where it is and what was done in it. */
export type TourScene = {
  /** The diagram that is open: one of the tour's, or another one. */
  at: TourPlace | 'elsewhere'
  /** How many objects and connections the model has. */
  objects: number
  connections: number
  /** A connector's label is being typed: the tour waits for it before it goes on. */
  typing: boolean
}

export type TourStep = {
  id: string
  title: string
  text: string
  /** What it says where the screen is worked with a finger: no mouse, no keys. */
  touch?: string
  /**
   * What the step points at: CSS selectors, taken together when several are on the page. None:
   * the card stands in the middle of the screen, over a page that waits.
   */
  target?: string[]
  /** The side of the target the card goes to when it has room there. */
  side?: Side
  /** A card of the example the step selects when it begins, by its name. */
  select?: string
  /**
   * Cards of the example the step asks to work on, brought near enough to do it: on a phone, where
   * the whole diagram is shown small, or `everywhere`.
   */
  near?: {
    cards: string[]
    everywhere?: boolean
    /** On a wider screen (where `cards` are not brought near): these, at most at this zoom (J157). */
    wide?: string[]
    most?: number
  }
  /** The handle of the selected card is shown, big enough to take, however far out the diagram is. */
  handle?: boolean
  /** The diagram the step is about: the tour opens it when the step begins. */
  at?: TourPlace
  /**
   * For a step that asks for something to be done: whether it was, since the step began
   * (`before`). The tour then goes on by itself.
   */
  done?: (now: TourScene, before: TourScene) => boolean
}

/** A card of the canvas, by the name of its object. */
const card = (name: string) => `${CARD_SELECTOR}[aria-label="${name}"]`
const TOOLBAR = '[role="toolbar"][aria-label="Diagram tools"]'
/** The bar over the selected card, zoomed far out, with "Open" in it. */
const SELECTED_BAR = '[role="toolbar"][aria-label="Selected card"]'

/** The steps, in their order: a welcome, five steps, a goodbye. */
export const TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    title: 'Welcome to Drillgram',
    text: 'Architecture diagrams you can drill into. The tour is five short steps on a made-up bookshop, in a workspace of its own: yours stays as it is. You can end it at any step.',
  },
  {
    id: 'open',
    title: 'Boxes that open',
    text: `Every box holds a diagram of its own. "${TOUR_BOX}" is selected: press "Open" over it, or double-click it, to look inside.`,
    touch: `Every box holds a diagram of its own. "${TOUR_BOX}" is selected: press "Open" over it, or tap it twice, to look inside.`,
    // The card and the bar over it together: the tour's card covers neither (#92).
    target: [card(TOUR_BOX), SELECTED_BAR],
    select: TOUR_BOX,
    side: 'right',
    // The box with the people who use it and what it uses, far enough out (under 0.9) for the bar
    // over the selected card to say "Open".
    near: { cards: [TOUR_BOX], wide: [TOUR_CARD, TOUR_BOX, 'Order Management', 'Support Desk'], most: 0.85 },
    at: 'overview',
    done: (now) => now.at === 'inside',
  },
  {
    id: 'inside',
    title: 'Inside the box',
    text: `"${TOUR_BOX}" is now the frame around its parts. What it is connected to stands outside the frame. A dashed line with an open head is a connection of the box that no part of it has yet.`,
    target: ['[data-testid="boundary"]'],
    side: 'right',
    at: 'inside',
  },
  {
    id: 'back',
    title: 'The way back',
    text: 'The breadcrumb lists the boxes on the way down. A connection made in here also shows one level up, between the boxes that hold its ends. Press "Overview" to go back.',
    target: ['nav[aria-label="Breadcrumb"]'],
    at: 'inside',
    done: (now) => now.at === 'overview',
  },
  {
    id: 'add',
    title: 'Add a shape',
    text: 'Press "Add shape", pick one and give it a name. Shapes come in libraries: C4, flowcharts, tables, code, networks and the icons of the clouds.',
    target: [TOOLBAR],
    side: 'top',
    at: 'overview',
    done: (now, before) => now.objects > before.objects,
  },
  {
    id: 'connect',
    title: 'Connect two cards',
    text: `Drag from the round handle on the right of "${TOUR_CARD}" onto "${TOUR_BOX}", then type what the connection says. The line finds its own way around the cards.`,
    target: [card(TOUR_CARD)],
    side: 'away',
    select: TOUR_CARD,
    handle: true,
    near: { cards: [TOUR_CARD, TOUR_BOX], everywhere: true },
    at: 'overview',
    done: (now, before) => now.connections > before.connections,
  },
  {
    id: 'done',
    title: 'That is the tour',
    text: 'Start your own diagram: back to your workspace, as you left it. Or keep the bookshop as a workspace of its own to try things on. "More" in the top bar has the tour again.',
  },
]
