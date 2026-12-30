import { describe, expect, it, vi } from 'vitest'
import { canvasQuickMenu, cardQuickMenu, pickedShapes, ringShapes } from '../quickMenu'

// What the quick menu offers (J34). The canvas shows it (DiagramEditor.vue); the core's answer is
// compared with it (packages/core/js/__tests__/quickMenu.spec.ts).

const ICONS = [{ name: 'aws-aws-lambda', title: 'AWS Lambda', set: 'aws', licence: 'AWS' }]
const free = { existing: true, locked: false }

describe('the quick menu on the empty canvas', () => {
  it('offers the plain box before any shape was picked, and no existing object where there is none', () => {
    const menu = canvasQuickMenu(ringShapes([]), { existing: false, locked: false })
    expect(menu.map(({ key, says, disabled }) => ({ key, says, disabled }))).toEqual([
      { key: '0', says: 'Add box', disabled: undefined },
      { key: 'existing', says: 'Add existing object', disabled: true },
    ])
    expect(menu[0]!.shape).toMatchObject({ library: 'Basic', label: 'Box', add: { kind: 'box' } })
  })

  it('says a shape in sentence case and a product by its name; one no library has drops out', () => {
    const picked = [{ library: 'AWS', label: 'AWS Lambda' }, { library: 'C4', label: 'Software System' }, { library: 'C4', label: 'Gone' }]
    const menu = canvasQuickMenu(ringShapes(pickedShapes(picked, () => ICONS)), free)
    expect(menu.map((entry) => entry.says)).toEqual(['Add AWS Lambda', 'Add software system', 'Add existing object'])
    expect(menu.at(-1)!.disabled).toBe(false)
  })

  it('asks for the icons only when a shape of a cloud was picked', () => {
    const icons = vi.fn(() => ICONS)
    pickedShapes([{ library: 'Basic', label: 'Cloud' }], icons)
    expect(icons).not.toHaveBeenCalled()
    pickedShapes([{ library: 'AWS', label: 'AWS Lambda' }], icons)
    expect(icons).toHaveBeenCalledOnce()
  })

  it('offers nothing while locked', () => {
    expect(canvasQuickMenu(ringShapes([]), { existing: true, locked: true })).toEqual([])
  })
})

describe('the quick menu on a card', () => {
  const keys = (...of: Parameters<typeof cardQuickMenu>) => cardQuickMenu(...of).map((entry) => entry.key)

  it('offers what the bar over a selected card does, and Delete', () => {
    expect(keys({ opens: true }, false)).toEqual(['open', 'edit', 'icons', 'connect', 'delete'])
    expect(keys({ opens: false }, false)).toEqual(['edit', 'icons', 'connect', 'delete'])
    expect(keys({ shape: 'stickyNote' }, false)).toEqual(['edit', 'connect', 'delete'])
  })

  it('has "Open" alone while locked, and nothing for a card that is gone', () => {
    expect(keys({ opens: true }, true)).toEqual(['open'])
    expect(keys({ opens: false }, true)).toEqual([])
    expect(keys(undefined, false)).toEqual([])
  })
})
