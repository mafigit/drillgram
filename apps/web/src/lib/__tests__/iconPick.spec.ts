import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, describeEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { catalogueSets, iconPick } from '../iconPick'

// Picking a custom icon (#104): an icon of a library is copied into the workspace and put on the
// card as one change; one the workspace holds is only put on it.

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`
const ACME = { prefix: 'acme', name: 'Acme symbols', licence: 'Own work' }
const shop = (): Workspace => addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Billing')
/** What a change would say, as the workspace's log says it. */
const says = (ws: Workspace) => (event: WorkspaceEvent) => describeEvent(ws, event)

describe('iconPick', () => {
  it('copies an icon of a library in and puts it on the card, as one change', () => {
    const pick = iconPick(shop(), 'Billing', ['acme:billing'], says(shop()), { details: ACME, svg: svg('M0 0h1') })
    if ('problem' in pick) throw new Error(pick.problem)
    expect(pick).toEqual({
      type: 'changesApplied',
      label: 'Changed the icons of "Billing"',
      events: [
        { type: 'iconsImported', set: ACME, icons: { billing: svg('M0 0h1') } },
        { type: 'objectIconsSet', object: 'Billing', icons: ['acme:billing'] },
      ],
    })
    const ws = applyEvent(shop(), pick)
    expect(ws.model.objects[0]?.icons).toEqual(['acme:billing'])
    expect(describeEvent(shop(), pick)).toBe('Changed the icons of "Billing"')
  })

  it('only puts an icon the workspace holds, an icon of the app, or none on the card', () => {
    const held = applyEvent(shop(), { type: 'iconsImported', set: ACME, icons: { billing: svg('M0 0h1') } })
    expect(iconPick(held, 'Billing', ['acme:billing'], says(held))).toEqual({ type: 'objectIconsSet', object: 'Billing', icons: ['acme:billing'] })
    expect(iconPick(shop(), 'Billing', ['postgresql'], says(shop()))).toEqual({ type: 'objectIconsSet', object: 'Billing', icons: ['postgresql'] })
    expect(iconPick(held, 'Billing', [], says(held))).toEqual({ type: 'objectIconsSet', object: 'Billing', icons: [] })
  })

  it('says why an icon cannot come', () => {
    const held = applyEvent(shop(), { type: 'iconsImported', set: ACME, icons: { billing: svg('M0 0h1') } })
    // A name the workspace holds is its own picture: the picker shows that one, never a library's.
    expect(iconPick(held, 'Billing', ['acme:billing'], says(held), { details: ACME, svg: svg('M5 5h1') })).toEqual({ type: 'objectIconsSet', object: 'Billing', icons: ['acme:billing'] })
    expect(iconPick(held, 'Billing', ['acme:shipping'], says(held), { details: { ...ACME, licence: 'MIT' }, svg: svg('M5 5h1') })).toEqual({
      problem: 'The workspace holds another set with the prefix "acme": Acme symbols, Own work.',
    })
    expect(iconPick(shop(), 'Billing', ['acme:billing'], says(shop()))).toEqual({ problem: 'The picture of acme:billing is not here yet. Try again in a moment.' })
  })
})

describe('catalogueSets', () => {
  it('makes one tab of a set wherever it is, the workspace\'s icons marked as held', () => {
    const workspace = [{ ...ACME, icons: { billing: svg('M0 0h1') } }]
    const sets = catalogueSets(workspace, [
      { place: 'browser', sets: [{ ...ACME, names: ['billing', 'shipping'] }, { prefix: 'demo', name: 'Demo', licence: 'MIT', names: ['dot'] }] },
      { place: 'space', sets: [{ prefix: 'zed', name: 'Zed', licence: '', names: ['z'] }, { ...ACME, names: ['billing'] }] },
    ])
    expect(sets).toEqual([
      { ...ACME, names: ['billing', 'shipping'], held: ['billing'], places: ['workspace', 'browser', 'space'] },
      { prefix: 'demo', name: 'Demo', licence: 'MIT', names: ['dot'], held: [], places: ['browser'] },
      { prefix: 'zed', name: 'Zed', licence: '', names: ['z'], held: [], places: ['space'] },
    ])
  })
})
