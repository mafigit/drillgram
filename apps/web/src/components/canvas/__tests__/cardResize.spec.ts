import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { triedOn } from '../../../lib/tried'
import { landedBox, leastSize, resizedCard, takesSize } from '../cardResize'
import type { CardText } from '../cardRoom'

// What a pull on a card's corner or side makes of it (J68): on the grid, never smaller than its
// text, and not into another card. Whether the text shows is said here: a page lays it out
// (e2e j68-resize-a-card.spec.ts).

const card: CardText = { name: 'Shop', kind: 'softwareSystem', icons: 0 }
const was = { x: 40, y: 40, width: 220, height: 120 }
const fits = (_: CardText, size: { width: number; height: number }) => size.width >= 180 && size.height >= 100
const root = ROOT_VIEW_ID

describe('leastSize', () => {
  it('is room for a short name and its kind, or the size of a card that is smaller', () => {
    expect(leastSize(was)).toEqual({ width: 100, height: 60 })
    expect(leastSize({ width: 40, height: 40 })).toEqual({ width: 40, height: 40 })
    expect(leastSize({ width: 120, height: 20 })).toEqual({ width: 100, height: 20 })
  })
})

describe('takesSize', () => {
  it('takes a step where the text shows, or where the card grows in both ways', () => {
    expect(takesSize(card, was, { width: 200, height: 100 }, fits)).toBe(true)
    expect(takesSize(card, was, { width: 160, height: 140 }, fits)).toBe(false)
    expect(takesSize(card, { width: 100, height: 60 }, { width: 120, height: 60 }, fits)).toBe(true)
  })
})

describe('landedBox', () => {
  it('puts the sides that moved on the grid and leaves the others', () => {
    expect(landedBox({ ...was, x: 45 }, { x: 45, y: 40, width: 251, height: 120 }, card, fits)).toEqual({ x: 45, y: 40, width: 255, height: 120 })
    expect(landedBox(was, { x: 27, y: 12, width: 233, height: 148 }, card, fits)).toEqual({ x: 20, y: 20, width: 240, height: 140 })
  })

  it('goes back out where the text does not show, the height first, on the side that was pulled', () => {
    expect(landedBox(was, { x: 40, y: 40, width: 140, height: 60 }, card, fits)).toEqual({ x: 40, y: 40, width: 180, height: 120 })
    expect(landedBox(was, { x: 120, y: 100, width: 140, height: 60 }, card, fits)).toEqual({ x: 80, y: 40, width: 180, height: 120 })
  })

  it('takes the size it had where the text never shows', () => {
    expect(landedBox(was, { x: 40, y: 40, width: 140, height: 60 }, card, () => false)).toEqual(was)
  })
})

describe('resizedCard', () => {
  const after = (...events: WorkspaceEvent[]): Workspace => events.reduce((ws, event) => applyEvent(ws, event), emptyWorkspace())
  const add = (name: string, x: number, details = {}): WorkspaceEvent => ({ type: 'objectAdded', view: root, kind: 'softwareSystem', name, at: { x, y: 40 }, details })
  const openedOn = (workspace: Workspace) => ({ workspace, view: workspace.views.find((view) => view.id === root)! })
  const two = openedOn(after(add('A', 40), add('B', 360)))
  const [a, b] = Object.keys(two.view.positions)
  const at = two.view.positions[a!]!
  const size = CARD
  const tried = (event: WorkspaceEvent, view: string) => triedOn(two.workspace, event, view)

  it('is one change, with its place where the top or the left side was pulled', () => {
    expect(resizedCard(two, a!, { ...at, width: 260, height: 160 }, fits, tried)).toEqual({ event: { type: 'cardResized', view: root, object: a, size: { width: 260, height: 160 } } })
    expect(resizedCard(two, a!, { x: at.x - 20, y: at.y, width: size.width + 20, height: size.height }, fits, tried)).toEqual({
      event: { type: 'cardResized', view: root, object: a, size: { width: size.width + 20, height: size.height }, to: { x: at.x - 20, y: at.y } },
    })
  })

  it('changes nothing where the card lies as it did, and nothing of a card that is not there', () => {
    expect(resizedCard(two, a!, { ...at, width: size.width + 4, height: size.height }, fits, tried)).toEqual({})
    expect(resizedCard(two, 'gone', { ...at, ...size }, fits, tried)).toEqual({})
  })

  it('asks of all that the card says whether it shows, its SysML too', () => {
    const sysml = { metaclass: 'PartUsage' as const }
    const part = openedOn(after({ type: 'objectAdded', view: root, kind: 'box', name: 'Engine', details: { sysml } }))
    const [id] = Object.keys(part.view.positions)
    const asked: CardText[] = []
    resizedCard(part, id!, { ...part.view.positions[id!]!, width: 200, height: 60 }, (one) => asked.push(one) > 0, (event, view) => triedOn(part.workspace, event, view))
    expect(asked[0]).toMatchObject({ name: 'Engine', sysml })
  })

  it('says why a card that would reach into another one keeps its size', () => {
    expect(b).toBeDefined()
    expect(resizedCard(two, a!, { ...at, width: 600, height: 120 }, fits, tried)).toEqual({ refused: '"A" would reach into another card at that size, so it keeps its size.' })
  })

  it('leaves a change that the log would refuse to the log, which says so', () => {
    const box = { ...at, width: 260, height: 160 }
    expect(resizedCard(two, a!, box, fits, () => ({ changed: true })).event).toMatchObject({ type: 'cardResized', object: a })
    expect(resizedCard(two, a!, box, fits, () => ({ changed: false }))).toEqual({ refused: expect.stringContaining('keeps its size') as string })
  })
})
