import type { Point } from '@drillgram/model'
import { ARROWS } from './cardFocus'
import type { Direction } from './cardFocus'

// What a key does on the canvas, by where the keyboard is, what is open and what is selected. The
// page asks (DiagramEditor.vue, useCanvasKeys.ts, lineFocus.ts) and does it. The camera marks have
// their own keys (cameraMarks.ts), which come first.

/** A key pressed; `mod`: Ctrl or Cmd is held. */
export interface KeyPress {
  key: string
  mod?: boolean
  alt?: boolean
  shift?: boolean
}

/** The key of an event of the page. */
export const pressOf = (event: KeyboardEvent): KeyPress => ({ key: event.key, mod: event.ctrlKey || event.metaKey, alt: event.altKey, shift: event.shiftKey })

/** Where the keyboard is. */
export interface KeyPlace {
  /** On nothing: the page itself, or a dialog that is going. */
  nowhere?: boolean
  /** In a field being typed in. */
  field?: boolean
  /** In a dialog that has the page wait behind it. */
  modal?: boolean
  /** In any dialog or menu: Escape is its own. */
  dialog?: boolean
  /** The line with the focus, itself and nothing on it. */
  line?: string
  /** The card with the focus, itself and nothing on it, and whether it opens. */
  card?: { id: string; opens: boolean }
}

/** What is open, what plays and what is selected. */
export interface KeyScene {
  /** A quiz waits for a card to be picked. */
  picking?: boolean
  /** The form of a line just drawn is on its way: what is typed is its label. */
  typedAhead?: boolean
  /** The icons of a card are open. */
  icons?: boolean
  /** A comment waits for its place on the canvas, or one is open (J17). */
  commenting?: boolean
  /** The step of the flow that plays, from 0. */
  playing?: number
  /** The form that is open: a line's label, a card's, a new card's. */
  form?: 'label' | 'card' | 'adding'
  /** The layout engine works on an Arrange. */
  arranging?: boolean
  /** A panel is open in the top right corner. */
  corner?: boolean
  /** There is a level above the open view. */
  up?: boolean
  /** Comments are taken here: not in a viewer, nor in a workspace that is only read. */
  comments?: boolean
  locked?: boolean
  /** The history is open at a change of the past: only undo and redo step from there. */
  past?: boolean
  /** How many cards are selected, and whether one of them can stand in a frame. */
  cards?: number
  groupable?: boolean
  /** An item of a sequence or a timing diagram is selected. */
  item?: boolean
}

export type KeyDeed =
  | { do: 'stopPicking' | 'closeIcons' | 'leaveComment' | 'closeLabel' | 'closeCard' | 'stopAdding' | 'closeCorner' }
  /** The label typed before its form came: let go, done, a letter less, a letter more. */
  | { do: 'leaveAhead' | 'commitAhead' | 'shortenAhead' }
  | { do: 'typeAhead'; text: string }
  | { do: 'search' | 'goUp' | 'comment' | 'undo' | 'redo' | 'duplicate' | 'group' | 'whyNoGroup' | 'arrange' | 'stopArranging' | 'addShape' }
  /** The flow goes to this step, or stops. */
  | { do: 'play'; to?: number }
  | { do: 'editLine' | 'deleteLine'; line: string }
  | { do: 'openCard'; card: string }
  /** Delete: the item of a sequence or timing diagram, else the selected cards, else the chosen line. */
  | { do: 'deleteItem' | 'deleteSelection' }

/** What a key does, if anything; `taken`: the browser does not get it too. */
export interface KeyAnswer {
  deed?: KeyDeed
  taken: boolean
}

const NOTHING: KeyAnswer = { taken: false }
const passed = (deed: KeyDeed): KeyAnswer => ({ deed, taken: false })
const taken = (deed: KeyDeed): KeyAnswer => ({ deed, taken: true })

/** The step a key goes on or back in a flow that plays (J13). */
const FLOW_STEPS: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/** What a key pressed in the window does, wherever the keyboard is: the first of these that is its. */
export function keyPressed(press: KeyPress, place: KeyPlace, scene: KeyScene): KeyAnswer {
  const { key, mod = false, alt = false, shift = false } = press
  const plain = !mod && !alt
  // Escape leaves a quiz's pick mode (Tutorial 2/11), before anything else it would do.
  if (key === 'Escape' && scene.picking) return passed({ do: 'stopPicking' })

  // Typed while the form of a line drawn by "Connect to…" is on its way: its label.
  if (scene.typedAhead && place.nowhere && plain) {
    if (key === 'Escape') return taken({ do: 'leaveAhead' })
    if (key === 'Enter') return taken({ do: 'commitAhead' })
    if (key === 'Backspace') return taken({ do: 'shortenAhead' })
    return key.length === 1 ? taken({ do: 'typeAhead', text: key }) : NOTHING
  }
  // Escape leaves the icons, wherever the cursor is.
  if (key === 'Escape' && scene.icons) return passed({ do: 'closeIcons' })
  // Then the comment being placed or read, and nothing else: the list of comments stays (J17).
  if (key === 'Escape' && scene.commenting) return passed({ do: 'leaveComment' })
  // The search opens from anywhere, a field included.
  if (mod && key.toLowerCase() === 'k') return taken({ do: 'search' })
  // A modal dialog (the tour's welcome) has the keys while the page waits behind it.
  if (place.modal) return NOTHING
  // A field being typed in keeps its own undo and its own Delete.
  if (place.field) return NOTHING
  // Playing a flow (J13): the arrow keys go on and back, Escape stops. A locked workspace plays too.
  if (scene.playing !== undefined && plain) {
    if (key === 'Escape') return taken({ do: 'play' })
    const by = FLOW_STEPS[key]
    if (by !== undefined) return taken({ do: 'play', to: scene.playing + by })
  }
  // Escape closes the form that is open, wherever the cursor went (J127), then stops an Arrange
  // under way (J32), then closes the panel in the top right corner, as its button does; a dialog or
  // menu keeps its own.
  if (key === 'Escape' && !place.dialog) {
    if (scene.form) return passed({ do: ({ label: 'closeLabel', card: 'closeCard', adding: 'stopAdding' } as const)[scene.form] })
    if (scene.arranging) return taken({ do: 'stopArranging' })
    if (scene.corner) return passed({ do: 'closeCorner' })
  }
  // On the line with the focus (J37): Enter opens its form, Delete deletes it. The line itself, not its marker of hints.
  if (place.line !== undefined && plain) {
    if (key === 'Enter') return taken({ do: 'editLine', line: place.line })
    if (key === 'Delete' || key === 'Backspace') return taken({ do: 'deleteLine', line: place.line })
  }
  // Enter opens the card with the focus, Alt+↑ goes up a level: as the magnifier and the breadcrumb do.
  if (key === 'Enter' && plain && place.card?.opens) return taken({ do: 'openCard', card: place.card.id })
  if (key === 'ArrowUp' && alt && !mod) return scene.up ? taken({ do: 'goUp' }) : NOTHING
  // "C" places a comment (J17): that is no change, a locked workspace takes it too.
  if (scene.comments && plain && key.toLowerCase() === 'c') return passed({ do: 'comment' })
  // The other keys change the workspace.
  if (scene.locked) return NOTHING
  return changes(key.toLowerCase(), { mod, alt, shift }, scene)
}

/** The keys that change the workspace. */
function changes(key: string, { mod, alt, shift }: { mod: boolean; alt: boolean; shift: boolean }, scene: KeyScene): KeyAnswer {
  if (mod && key === 'z') return taken({ do: shift ? 'redo' : 'undo' })
  if (mod && key === 'y') return taken({ do: 'redo' })
  // Viewing the past (J149): undo and redo step along the log as ever; nothing else changes it.
  if (scene.past) return NOTHING
  if (mod) {
    if (!scene.cards) return NOTHING
    // Copy the selection: before the browser takes the key for a bookmark.
    if (key === 'd') return taken({ do: 'duplicate' })
    // Group the selection; with only cards from outside the frame selected, say why not.
    return key === 'g' ? taken({ do: scene.groupable ? 'group' : 'whyNoGroup' }) : NOTHING
  }
  if (alt) return NOTHING
  // A message or fragment of a sequence diagram (J107), a state change, message or constraint of a
  // timing diagram (J115), else the selected cards.
  if (key === 'delete' || key === 'backspace') return passed({ do: scene.item ? 'deleteItem' : 'deleteSelection' })
  // The same as the button: canvas/shortcuts.ts lists the keys for the legend. Not A alone: a
  // letter that changes the whole diagram is too easily pressed by mistake (WCAG 2.1.4).
  if (key === 'a' && shift) return passed({ do: 'arrange' })
  return key === 'n' || key === '/' ? taken({ do: 'addShape' }) : NOTHING
}

/** How far Shift and an arrow key move a card, in px of the diagram: a step of the grid. */
export const KEY_STEP = 20

/** What a key does on a card (J174): into the bar over it, the card moved, or on to the next card that way. */
export type CardKey = { do: 'bar' } | { do: 'move'; by: Point } | { do: 'go'; direction: Direction }

/**
 * What a key does with the keyboard on a card or on something on it. `on`: on the card itself;
 * `last`: on its last stop of Tab; `bar`: the bar is drawn over it; `playing`: a flow has the
 * arrow keys (J13).
 */
export function keyOnCard({ key, mod, alt, shift }: KeyPress, o: { on: boolean; last: boolean; bar: boolean; playing: boolean }): CardKey | undefined {
  if (mod || alt) return undefined
  // Tab from the card (its last stop) into the bar over it.
  if (key === 'Tab') return !shift && o.bar && o.last ? { do: 'bar' } : undefined
  const direction = ARROWS[key]
  if (!direction || !o.on || o.playing) return undefined
  if (!shift) return { do: 'go', direction }
  const by = { left: { x: -KEY_STEP, y: 0 }, right: { x: KEY_STEP, y: 0 }, up: { x: 0, y: -KEY_STEP }, down: { x: 0, y: KEY_STEP } }[direction]
  return { do: 'move', by }
}

const LINE_STEPS: Record<string, number> = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }

/** What a key does on a line, the one at `at` of `count`: Tab out of the canvas, Shift and Tab back to what stands before the lines, the arrow keys to the next line or the one before. */
export function keyOnLine({ key, mod, alt, shift }: KeyPress, at: number, count: number): { do: 'back' | 'leave' } | { do: 'line'; to: number } | undefined {
  if (mod || alt || at < 0) return undefined
  if (key === 'Tab') return { do: shift ? 'back' : 'leave' }
  const step = shift ? undefined : LINE_STEPS[key]
  return step === undefined ? undefined : { do: 'line', to: Math.max(0, Math.min(count - 1, at + step)) }
}

/** The line the keyboard comes to: the one left `last`, while it is there; else, coming from before the lines (`forward`), the first, from behind them the last. */
export function lineToEnter(lines: readonly string[], last: string | undefined, forward: boolean): number | undefined {
  const at = last === undefined ? -1 : lines.indexOf(last)
  if (at >= 0) return at
  return lines.length === 0 ? undefined : forward ? 0 : lines.length - 1
}

/** What a key does in the bar over a card, not in a menu of it: on to the lines, back to its card, or along its buttons (`alongToolbar`). */
export function keyInBar({ key, mod, alt, shift }: KeyPress): 'lines' | 'card' | 'along' | undefined {
  if (mod || alt) return undefined
  return key === 'Tab' ? (shift ? 'card' : 'lines') : 'along'
}
