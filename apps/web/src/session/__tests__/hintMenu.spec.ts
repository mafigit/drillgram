import { describe, expect, it } from 'vitest'
import { applyEvent, checkWorkspace, emptyWorkspace, addObject, ROOT_VIEW_ID, ruleSetsOf } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { hintsMenu } from '../hintMenu'

const menuOf = (ws: Workspace, locked = false) => hintsMenu(checkWorkspace(ws), ruleSetsOf(ws), locked)
/** The systems "Shop" and "Bank" in C4, neither with a description. */
const shop = (() => {
  const ws = ['Shop', 'Bank'].reduce((made, name) => addObject(made, ROOT_VIEW_ID, 'softwareSystem', name), emptyWorkspace())
  return { ...ws, views: ws.views.map((view) => ({ ...view, notation: 'c4' as const })) }
})()

describe('the panel of the hints (J87)', () => {
  it('ignores a hint of one box alone, and switches a rule set off and on, by the events it offers', () => {
    const menu = menuOf(shop)
    expect([menu.says, menu.count, menu.none]).toEqual(['2 hints', '2 hints', undefined])
    const [first] = menu.hints
    expect(first!.ignore!.event).toEqual({ type: 'hintIgnored', hint: 'c4.description:object:Shop' })
    const ignored = applyEvent(shop, first!.ignore!.event)
    expect(menuOf(ignored).hints.map((hint) => hint.element.id)).toEqual(['Bank'])
    expect(menuOf(ignored).says).toBe('1 hint')

    const off = applyEvent(ignored, menu.ruleSets[0]!.event!)
    expect(menuOf(off)).toMatchObject({ says: 'Hints off', count: '0 hints', none: 'The rules are off: switch them on to see the hints.' })
    const on = applyEvent(off, menuOf(off).ruleSets[0]!.event!)
    // What was ignored stays so.
    expect(menuOf(on).hints.map((hint) => hint.element.id)).toEqual(['Bank'])
  })

  it('offers nothing to change on a diagram that is only looked at, and says all the same', () => {
    const menu = menuOf(shop, true)
    expect(menu.says).toBe('2 hints')
    expect(menu.hints.every((hint) => !hint.ignore && !hint.edit && hint.go !== '')).toBe(true)
    expect(menu.ruleSets).toEqual([{ id: 'c4', name: 'C4', on: true, says: 'C4 rules', about: 'Switch the C4 rules off for this workspace' }])
  })
})
