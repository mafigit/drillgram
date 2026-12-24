import { describe, expect, it } from 'vitest'
import { keyInBar, keyOnCard, keyOnLine, keyPressed, lineToEnter } from '../keys'
import type { KeyPlace, KeyPress, KeyScene } from '../keys'

const does = (press: KeyPress | string, scene: KeyScene = {}, place: KeyPlace = {}) => keyPressed(typeof press === 'string' ? { key: press } : press, place, scene)
const CTRL = (key: string, more: Partial<KeyPress> = {}) => ({ key, mod: true, ...more })

describe('Escape', () => {
  it('leaves the first of what is open: the pick of a quiz, the icons, the flow, the form, the corner', () => {
    const all: KeyScene = { picking: true, icons: true, playing: 2, form: 'label', corner: true }
    expect(does('Escape', all)).toEqual({ deed: { do: 'stopPicking' }, taken: false })
    expect(does('Escape', { ...all, picking: false })).toEqual({ deed: { do: 'closeIcons' }, taken: false })
    expect(does('Escape', { playing: 2, form: 'label', corner: true })).toEqual({ deed: { do: 'play' }, taken: true })
    expect(does('Escape', { form: 'label', corner: true })).toEqual({ deed: { do: 'closeLabel' }, taken: false })
    expect(does('Escape', { form: 'card', corner: true })).toEqual({ deed: { do: 'closeCard' }, taken: false })
    expect(does('Escape', { form: 'adding', corner: true })).toEqual({ deed: { do: 'stopAdding' }, taken: false })
    expect(does('Escape', { corner: true })).toEqual({ deed: { do: 'closeCorner' }, taken: false })
    expect(does('Escape')).toEqual({ taken: false })
  })

  // What was opened last goes first; a panel in the corner may stand open all the while.
  it('stops an Arrange under way after a form is closed and before the panel in the corner is, on a locked workspace too', () => {
    expect(does('Escape', { arranging: true, form: 'card', corner: true }).deed).toEqual({ do: 'closeCard' })
    expect(does('Escape', { arranging: true, corner: true })).toEqual({ deed: { do: 'stopArranging' }, taken: true })
    expect(does('Escape', { arranging: true, locked: true })).toEqual({ deed: { do: 'stopArranging' }, taken: true })
    expect(does('Escape', { arranging: true }, { dialog: true })).toEqual({ taken: false })
    expect(does('Escape', { arranging: true }, { field: true })).toEqual({ taken: false })
  })

  it('lets go of the comment being placed or read before it stops or closes anything else, wherever the cursor is', () => {
    const open: KeyScene = { commenting: true, playing: 2, form: 'label', corner: true }
    expect(does('Escape', open)).toEqual({ deed: { do: 'leaveComment' }, taken: false })
    expect(does('Escape', open, { field: true, dialog: true })).toEqual({ deed: { do: 'leaveComment' }, taken: false })
    expect(does('Escape', { ...open, icons: true }).deed).toEqual({ do: 'closeIcons' })
    expect(does('Delete', { commenting: true, cards: 1 }).deed).toEqual({ do: 'deleteSelection' })
  })

  it('is a dialog’s own, a modal one’s and a field’s; the icons go wherever the cursor is', () => {
    expect(does('Escape', { form: 'card', corner: true }, { dialog: true })).toEqual({ taken: false })
    expect(does('Escape', { corner: true }, { field: true })).toEqual({ taken: false })
    expect(does('Escape', { corner: true }, { modal: true })).toEqual({ taken: false })
    expect(does('Escape', { icons: true }, { field: true, dialog: true }).deed).toEqual({ do: 'closeIcons' })
  })
})

describe('Delete', () => {
  it('deletes the line with the focus, else the item of a sequence or timing diagram, else the selection', () => {
    for (const key of ['Delete', 'Backspace']) {
      expect(does(key, { cards: 2, item: true }, { line: 'l' })).toEqual({ deed: { do: 'deleteLine', line: 'l' }, taken: true })
      expect(does(key, { item: true })).toEqual({ deed: { do: 'deleteItem' }, taken: false })
      expect(does(key, { cards: 2 })).toEqual({ deed: { do: 'deleteSelection' }, taken: false })
      // The chosen line is the page's to find.
      expect(does(key).deed).toEqual({ do: 'deleteSelection' })
    }
  })

  it('deletes nothing in a field, with another key held, of a locked workspace or in the past', () => {
    expect(does('Delete', { cards: 1 }, { field: true })).toEqual({ taken: false })
    expect(does({ key: 'Delete', alt: true }, { cards: 1 })).toEqual({ taken: false })
    expect(does(CTRL('Delete'), { cards: 1 })).toEqual({ taken: false })
    expect(does('Delete', { cards: 1, locked: true })).toEqual({ taken: false })
    expect(does('Delete', { cards: 1, past: true })).toEqual({ taken: false })
  })
})

describe('Enter', () => {
  it('opens the form of the line with the focus, and the card with the focus where it opens', () => {
    expect(does('Enter', {}, { line: 'l' })).toEqual({ deed: { do: 'editLine', line: 'l' }, taken: true })
    expect(does('Enter', { locked: true }, { card: { id: 'c', opens: true } })).toEqual({ deed: { do: 'openCard', card: 'c' }, taken: true })
    expect(does('Enter', {}, { card: { id: 'c', opens: false } })).toEqual({ taken: false })
    expect(does({ key: 'Enter', alt: true }, {}, { card: { id: 'c', opens: true } })).toEqual({ taken: false })
  })
})

describe('the other keys', () => {
  it('go on and back in a flow that plays, a locked one too', () => {
    expect(does('ArrowRight', { playing: 2, locked: true })).toEqual({ deed: { do: 'play', to: 3 }, taken: true })
    expect(does('ArrowUp', { playing: 0 })).toEqual({ deed: { do: 'play', to: -1 }, taken: true })
    expect(does({ key: 'ArrowUp', alt: true }, { playing: 0, up: true }).deed).toEqual({ do: 'goUp' })
    expect(does('Delete', { playing: 0, cards: 1 }).deed).toEqual({ do: 'deleteSelection' })
  })

  it('write the label of a line whose form is on its way', () => {
    const ahead = (press: KeyPress | string) => does(press, { typedAhead: true }, { nowhere: true })
    expect(ahead('x')).toEqual({ deed: { do: 'typeAhead', text: 'x' }, taken: true })
    expect(ahead('Backspace')).toEqual({ deed: { do: 'shortenAhead' }, taken: true })
    expect(ahead('Enter')).toEqual({ deed: { do: 'commitAhead' }, taken: true })
    expect(ahead('Escape')).toEqual({ deed: { do: 'leaveAhead' }, taken: true })
    expect(ahead('Shift')).toEqual({ taken: false })
    expect(ahead(CTRL('k')).deed).toEqual({ do: 'search' })
    expect(does('n', { typedAhead: true }).deed).toEqual({ do: 'addShape' })
  })

  it('search from anywhere but take a comment only where one may be written', () => {
    expect(does(CTRL('K'), { locked: true }, { field: true, modal: true })).toEqual({ deed: { do: 'search' }, taken: true })
    expect(does('C', { comments: true, locked: true })).toEqual({ deed: { do: 'comment' }, taken: false })
    expect(does('c')).toEqual({ taken: false })
  })

  it('go up a level where there is one', () => {
    expect(does({ key: 'ArrowUp', alt: true }, { up: true })).toEqual({ deed: { do: 'goUp' }, taken: true })
    expect(does({ key: 'ArrowUp', alt: true })).toEqual({ taken: false })
  })

  it('undo and redo, in the past too, not in a locked workspace', () => {
    expect(does(CTRL('z'), { past: true })).toEqual({ deed: { do: 'undo' }, taken: true })
    expect(does(CTRL('Z', { shift: true }))).toEqual({ deed: { do: 'redo' }, taken: true })
    expect(does(CTRL('y')).deed).toEqual({ do: 'redo' })
    expect(does(CTRL('z'), { locked: true })).toEqual({ taken: false })
  })

  it('duplicate and group what is selected', () => {
    expect(does(CTRL('d'), { cards: 1 })).toEqual({ deed: { do: 'duplicate' }, taken: true })
    expect(does(CTRL('d'))).toEqual({ taken: false })
    expect(does(CTRL('g'), { cards: 2, groupable: true })).toEqual({ deed: { do: 'group' }, taken: true })
    expect(does(CTRL('g'), { cards: 2 }).deed).toEqual({ do: 'whyNoGroup' })
    expect(does(CTRL('g'), { cards: 2, groupable: true, past: true })).toEqual({ taken: false })
    expect(does(CTRL('s'), { cards: 1 })).toEqual({ taken: false })
  })

  it('arrange with Shift, and add a shape', () => {
    expect(does({ key: 'A', shift: true })).toEqual({ deed: { do: 'arrange' }, taken: false })
    expect(does('a')).toEqual({ taken: false })
    expect(does('n')).toEqual({ deed: { do: 'addShape' }, taken: true })
    expect(does('/')).toEqual({ deed: { do: 'addShape' }, taken: true })
    expect(does({ key: 'n', alt: true })).toEqual({ taken: false })
  })
})

describe('a key on a card', () => {
  const on = { on: true, last: true, bar: false, playing: false }

  it('goes to the next card that way, or moves this one with Shift, not while a flow plays', () => {
    expect(keyOnCard({ key: 'ArrowLeft' }, on)).toEqual({ do: 'go', direction: 'left' })
    expect(keyOnCard({ key: 'ArrowDown', shift: true }, on)).toEqual({ do: 'move', by: { x: 0, y: 20 } })
    expect(keyOnCard({ key: 'ArrowLeft' }, { ...on, playing: true })).toBeUndefined()
    expect(keyOnCard({ key: 'ArrowLeft' }, { ...on, on: false })).toBeUndefined()
    expect(keyOnCard({ key: 'ArrowLeft', alt: true }, on)).toBeUndefined()
    expect(keyOnCard({ key: 'x' }, on)).toBeUndefined()
  })

  it('goes from its last stop of Tab into the bar over it', () => {
    expect(keyOnCard({ key: 'Tab' }, { ...on, on: false, bar: true })).toEqual({ do: 'bar' })
    expect(keyOnCard({ key: 'Tab' }, on)).toBeUndefined()
    expect(keyOnCard({ key: 'Tab' }, { ...on, last: false, bar: true })).toBeUndefined()
    expect(keyOnCard({ key: 'Tab', shift: true }, { ...on, bar: true })).toBeUndefined()
  })
})

describe('a key on a line', () => {
  it('goes along the lines and stops at the first and the last', () => {
    expect(keyOnLine({ key: 'ArrowDown' }, 0, 3)).toEqual({ do: 'line', to: 1 })
    expect(keyOnLine({ key: 'ArrowRight' }, 2, 3)).toEqual({ do: 'line', to: 2 })
    expect(keyOnLine({ key: 'ArrowUp' }, 0, 3)).toEqual({ do: 'line', to: 0 })
    expect(keyOnLine({ key: 'ArrowLeft', shift: true }, 1, 3)).toBeUndefined()
    expect(keyOnLine({ key: 'ArrowLeft' }, -1, 3)).toBeUndefined()
  })

  it('leaves them with Tab, forward or back', () => {
    expect(keyOnLine({ key: 'Tab' }, 1, 3)).toEqual({ do: 'leave' })
    expect(keyOnLine({ key: 'Tab', shift: true }, 1, 3)).toEqual({ do: 'back' })
    expect(keyOnLine({ key: 'Tab', mod: true }, 1, 3)).toBeUndefined()
  })

  it('comes to the line left last, else to the first, from behind to the last', () => {
    expect(lineToEnter(['a', 'b', 'c'], 'b', true)).toBe(1)
    expect(lineToEnter(['a', 'b', 'c'], 'gone', true)).toBe(0)
    expect(lineToEnter(['a', 'b', 'c'], undefined, false)).toBe(2)
    expect(lineToEnter([], 'a', true)).toBeUndefined()
  })
})

describe('a key in the bar over a card', () => {
  it('goes on to the lines or back to the card, else along the bar', () => {
    expect(keyInBar({ key: 'Tab' })).toBe('lines')
    expect(keyInBar({ key: 'Tab', shift: true })).toBe('card')
    expect(keyInBar({ key: 'ArrowRight' })).toBe('along')
    expect(keyInBar({ key: 'Tab', alt: true })).toBeUndefined()
  })
})
