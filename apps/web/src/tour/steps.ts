import type { Side } from '../spotlight/place'

// The tour (J63): what it says, what each step points at, and how it knows that what a step
// asks for was done. It is told on the example (the made-up bookshop), which it loads.

/** The box of the example the tour opens, and the card it shows connecting and moving on. */
export const TOUR_BOX = 'Web Shop'
const TOUR_CARD = 'Customer'
/** The flow of the example the tour shows (J13), and the box it is a view of. */
export const TOUR_FLOW = { box: 'Shop API', name: 'Checkout' }
/** The view of the Overview where the example shows frames inside frames (J79) and an infrastructure node. */
export const TOUR_DEPLOYMENT = 'Deployment'

/**
 * The diagrams of the example a step can be about: the Overview, the inside of the tour's box,
 * its flow and its deployment view.
 */
export type TourPlace = 'overview' | 'inside' | 'flow' | 'deployment'

/** What the tour knows of the editor: where it is and what was done in it. */
export type TourScene = {
  /** The diagram that is open: one of the tour's, or another one. */
  at: TourPlace | 'elsewhere'
  /** How many objects and connections the model has. */
  objects: number
  connections: number
  /** How many changes are in the log, and what the last one was. */
  changes: number
  lastChange?: string
  historyOpen: boolean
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
  /** What the step points at while nothing of `target` is on the page. */
  orElse?: string[]
  /**
   * Cards of the example the step asks to work on. On a phone, where the whole diagram is shown
   * small, the tour brings them near enough to do it.
   */
  near?: string[]
  /** The diagram the step is about: the tour opens it when the step begins. */
  at?: TourPlace
  /**
   * The whole diagram is shown when the step begins: one the canvas was not fitted to, a small
   * one opened after a large one (the flow, the deployment view).
   */
  whole?: boolean
  /**
   * The step is about the history: the tour opens it when the step begins. When the tour goes
   * on, it closes it and brings the diagram back to now.
   */
  history?: boolean
  /**
   * For a step that asks for something to be done: whether it was, since the step began
   * (`before`). The tour then goes on by itself.
   */
  done?: (now: TourScene, before: TourScene) => boolean
}

/** A card of the canvas, by the name of its object. */
const card = (name: string) => `.vue-flow__node[aria-label="${name}"]`
const button = (name: string) => `button[aria-label="${name}"]`
const TOOLBAR = '[role="toolbar"][aria-label="Diagram tools"]'
/** "Open" in the bar over the selected card, zoomed far out. */
const OPEN_SELECTED = '[role="toolbar"][aria-label="Selected card"] button[aria-label="Open"]'

/** A change of this kind was logged since the step began. */
const logged = (kind: string) => (now: TourScene, before: TourScene) => now.changes > before.changes && now.lastChange === kind

/**
 * The steps, in their order: a welcome, what the app can do, a goodbye. `browserOnly`: the app
 * runs without a server and keeps the diagrams in the browser. `agentSharing`: it can share a
 * workspace with an agent over MCP ("Connect agent", `agentSharingAvailable`).
 */
export function tourSteps(browserOnly: boolean, agentSharing = false): TourStep[] {
  return [
    {
      id: 'welcome',
      title: 'Welcome to Drillgram',
      text: 'Architecture diagrams you can drill into. This tour shows what the app can do, on a made-up bookshop. It takes about four minutes, and you can end it at any step.',
    },
    {
      id: 'open',
      title: 'Boxes that open',
      text: `Every box holds a diagram of its own. "${TOUR_BOX}" is selected: press "Open" over it, or double-click it, to look inside.`,
      touch: `Every box holds a diagram of its own. "${TOUR_BOX}" is selected: press "Open" over it, or tap it twice, to look inside.`,
      target: [OPEN_SELECTED],
      orElse: [card(TOUR_BOX)],
      select: TOUR_BOX,
      side: 'right',
      near: [TOUR_BOX],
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
      id: 'views',
      title: 'Several views of one box',
      text: 'A box can have more views than this one. The plus adds one, for a deployment say, with cards and a layout of its own. "New flow" beside it tells a use case as numbered steps along the connections.',
      target: ['[data-tour="views"]'],
      side: 'right',
      at: 'inside',
    },
    {
      id: 'flow',
      title: 'Tell a flow',
      text: `"${TOUR_FLOW.name}" is a flow of "${TOUR_FLOW.box}", C4's dynamic diagram: numbered steps, each along a connection of the model with a text of its own, a reply going back. "Play flow" goes through them one by one, and the export writes the flow as a sequence diagram.`,
      target: ['aside[aria-label="Flow"]'],
      side: 'left',
      at: 'flow',
      whole: true,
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
      text: 'Shapes come in libraries: a plain box, C4 with its Infrastructure Node for deployment views, flowcharts, tables, code, a Network, and the icons of AWS, Azure, Google Cloud, Kubernetes and Cloudflare. Press "Add shape", pick one and give it a name. "Sticky note" adds a note that sticks to the shape it is let go on. "Comment" pins a remark to the canvas or a card, for the others to answer.',
      target: [TOOLBAR],
      side: 'top',
      at: 'overview',
      done: (now, before) => now.objects > before.objects,
    },
    {
      id: 'existing',
      title: 'Add an existing object',
      text: 'A box is one object, however many diagrams show it. "Add existing object" puts one from anywhere in the model here too: renamed or connected on one diagram, it is on all of them. The deployment view of the bookshop shows the containers of the Web Shop so.',
      target: [button('Add existing object')],
      side: 'top',
      at: 'overview',
    },
    {
      id: 'connect',
      title: 'Connect two cards',
      text: 'Drag from the round handle on the right side of a card onto another card, then type what the connection says. The line finds its own way around the cards. A double-click on its label changes the label, technology and colour, or deletes the line.',
      touch: 'Drag from the round handle on the right side of a card onto another card, then type what the connection says. The line finds its own way around the cards. A double tap on its label changes the label, technology and colour, or deletes the line.',
      target: [card(TOUR_CARD)],
      side: 'away',
      near: [TOUR_CARD, TOUR_BOX],
      at: 'overview',
      done: (now, before) => now.connections > before.connections,
    },
    {
      id: 'move',
      title: 'Move a card',
      text: 'Drag a card. It moves on a grid, shows where it will land and snaps to a free place. Guide lines show when it lines up with another card. Drag a corner or a side of a selected card to make it larger or smaller.',
      target: [card(TOUR_CARD)],
      side: 'away',
      near: [TOUR_CARD],
      at: 'overview',
      done: logged('objectsMoved'),
    },
    {
      id: 'arrange',
      title: 'Arrange',
      text: 'One press lays out the whole diagram. With several cards selected, it arranges only those. Press "Arrange".',
      target: [button('Arrange')],
      done: logged('viewArranged'),
    },
    {
      id: 'history',
      title: 'Undo and redo',
      text: 'Every change is logged with its time. Undo and Redo step through the log, one change at a time. Press "History" to see all of it.',
      target: [button('Undo'), button('Redo'), button('History')],
      done: (now, before) => now.historyOpen && !before.historyOpen,
    },
    {
      id: 'timeline',
      title: 'The history',
      text: 'Every change with its time, the newest last. Drag the timeline or press a change: the diagram shows itself as it was then, and a card that moved glides back. The tour brings you back to now.',
      target: ['aside[aria-label="History"]'],
      side: 'left',
      history: true,
    },
    {
      id: 'search',
      title: 'Find anything',
      text: 'The search finds a box by its title on any diagram, however deep, and takes you to it. Ctrl or Cmd with K opens it.',
      touch: 'The search finds a box by its title on any diagram, however deep, and takes you to it.',
      target: [button('Search')],
    },
    {
      id: 'card',
      title: 'Work on a card',
      text: 'A click on a card keeps it and what it connects to clear, and fades the rest. Its corner has buttons to edit it, give it a colour or icons, and copy it. A double-click writes its text, in Markdown.',
      touch: 'A tap on a card keeps it and what it connects to clear, and fades the rest. Its corner has buttons to edit it, give it a colour or icons, and copy it. A double tap writes its text, in Markdown.',
      target: [card(TOUR_BOX)],
      side: 'away',
      near: [TOUR_BOX],
      at: 'overview',
    },
    {
      id: 'select',
      title: 'Select several cards',
      text: 'Ctrl or Cmd with a click adds a card to the selection, and Shift with a drag draws a frame around several. The bar then offers to put them in a group with a name, or to delete them.',
      touch: '"Select several" in the bar holds the selection open: each tap adds a card or takes it out. The bar then offers to put them in a group with a name, or to delete them.',
      target: [TOOLBAR],
      side: 'top',
    },
    {
      id: 'frames',
      title: 'Frames inside frames',
      text: 'Select cards and press "Group" to put them in a frame. Say what it is, a "Deployment Node" say, and draw it plain or as AWS, Google Cloud, Azure or Kubernetes draw theirs. Frames stand inside frames. Here the bookshop runs in AWS, behind a load balancer: C4\'s Infrastructure Node, which stands on deployment views only.',
      target: ['[data-testid="card-group"][data-style="k8sCluster"]'],
      side: 'bottom',
      at: 'deployment',
      whole: true,
    },
    {
      id: 'canvas',
      title: 'The canvas',
      text: 'Scroll to move, pinch or scroll with Ctrl to zoom. A right-click on the canvas opens a quick menu. These buttons zoom, fit the diagram to the screen and list the keyboard shortcuts. To look without changing anything, lock it in "More" in the top bar.',
      touch: 'Drag the empty canvas to move it, pinch to zoom. These buttons zoom and fit the diagram to the screen; with a keyboard at hand, one more lists its shortcuts. To look without changing anything, lock it in "More" in the top bar.',
      target: [button('Zoom out'), button('Zoom in'), button('Fit to screen'), button('Keyboard shortcuts')],
      side: 'top',
      at: 'overview',
    },
    {
      id: 'files',
      title: 'The File menu',
      text: 'What goes in and out of the workspace. Export saves the open diagram as SVG, PNG, Mermaid or D2, or for the viewer: read-only, as a page of your own or embedded in one. Import reads Mermaid and D2, pasted or from a file, and Miro boards: copied, or as their PDF. Clear, set apart at the end, empties the workspace.',
      target: [button('File')],
    },
    {
      id: 'theme',
      title: 'Themes',
      text: '"More" holds the themes: Light, Dark, two Solarized and two Catppuccin. The one you choose is kept in this browser.',
      target: [button('More')],
    },
    {
      id: 'share',
      title: 'Work together',
      text: browserOnly
        ? 'Share, in the File menu, shares this workspace under a link. Whoever opens it changes the diagrams with you, each sees what the others do as they do it, and where their pointers are. The browsers talk to each other directly.'
        : 'Share, in the File menu, gives people a role in this workspace. Whoever of them has it open works in it with you: each sees what the others do as they do it, and where their pointers are. The browsers talk to each other directly.',
      target: [button('File')],
    },
    // Where the app shares a workspace with an agent: the button for it is there (J7).
    ...(agentSharing
      ? [
          {
            id: 'agent',
            title: 'Work with an agent',
            text: '"Connect agent" shares this workspace with an AI agent over MCP: Claude, Codex or Claude Code get an address and a key, and read and change the diagrams with you. While one is connected, "Agent connected" stands under the top bar.',
            target: [button('Connect agent'), button('Agent sharing active')],
          } satisfies TourStep,
        ]
      : []),
    {
      id: 'keep',
      title: 'Where your diagrams are',
      text: `${
        browserOnly
          ? 'In this browser, on this device, and nowhere else: export what you want to keep.'
          : 'On the server: every browser you sign in to has them.'
      } This menu names the open workspace and leads to the others; you can have as many as you like. It also saves a workspace as a file, to keep it or to open it in another browser.`,
      target: ['button[aria-label^="Workspace: "]'],
    },
    {
      id: 'done',
      title: 'That is the tour',
      text: 'The bookshop stays here to try things on. For a clean start, empty the workspace with File, then "Clear workspace", or make a new one. An empty workspace offers the tour again.',
    },
  ]
}
