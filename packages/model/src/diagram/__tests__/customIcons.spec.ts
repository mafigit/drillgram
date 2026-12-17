import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { MAX_ICONS_EVENT, MAX_WORKSPACE_ICONS, customIcon, iconsImportProblem, isIconName } from '../customIcons'
import { MAX_ICON_SVG } from '../svgIcon'
import type { IconSetDetails } from '../customIcons'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { record, startHistory, undo } from '../history'
import { ROOT_VIEW_ID, addObject, emptyWorkspace, parseWorkspace, serializeWorkspace, setObjectIcons, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// Custom icon sets (#104): a workspace holds the icons put into it one by one, each named
// `<prefix>:<name>`, so they go wherever the workspace goes. Whole sets stay in a library.

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`
const ACME: IconSetDetails = { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }
const BILLING = svg('M0 0h24v24H0z')
const SHIPPING = svg('M2 2h20v20H2z')

function shop(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Billing')
  return addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Shipping')
}
const imported = (icons: Record<string, string>, set: IconSetDetails = ACME): WorkspaceEvent => ({ type: 'iconsImported', set, icons })
const iconsOf = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)?.icons

describe('icon names', () => {
  it('are a built-in name, or a prefix and a name, each of lower-case letters, digits and hyphens', () => {
    for (const name of ['postgresql', 'gcp-cloud-optimization-ai---fleet-routing-api', 'acme:billing', 'ph:house-bold', 'a1:b2']) expect(isIconName(name), name).toBe(true)
    for (const name of ['', 'Acme:billing', 'acme:', ':billing', 'acme:bill:ing', 'acme billing', '-acme:x', 'acme:-x', 1, undefined]) expect(isIconName(name), String(name)).toBe(false)
  })
})

describe('iconsImported', () => {
  it('puts the set\'s details and its icons into the workspace, which then knows them by name', () => {
    const ws = applyEvent(shop(), imported({ billing: BILLING, shipping: SHIPPING }))
    expect(ws.iconSets).toEqual([{ ...ACME, icons: { billing: BILLING, shipping: SHIPPING } }])
    expect(customIcon(ws, 'acme:billing')).toEqual({ set: ws.iconSets![0], name: 'billing', svg: BILLING })
    expect(customIcon(ws, 'acme:nothing')).toBeUndefined()
    expect(customIcon(ws, 'postgresql')).toBeUndefined()
    expect(describeEvent(shop(), imported({ billing: BILLING, shipping: SHIPPING }))).toBe('Brought 2 icons of the set "Acme symbols" into the workspace')
    expect(describeEvent(shop(), imported({ billing: BILLING }))).toBe('Brought the icon acme:billing into the workspace')
  })

  it('adds to a set the workspace holds; an icon it holds with the same picture changes nothing', () => {
    const once = applyEvent(shop(), imported({ billing: BILLING }))
    const twice = applyEvent(once, imported({ billing: BILLING, shipping: SHIPPING }))
    expect(twice.iconSets?.[0]?.icons).toEqual({ billing: BILLING, shipping: SHIPPING })
    expect(applyEvent(twice, imported({ billing: BILLING }))).toBe(twice)
    expect(applyEvent(twice, imported({}))).toBe(twice)
  })

  it('refuses another picture under a name the workspace holds, and another set under its prefix', () => {
    const ws = applyEvent(shop(), imported({ billing: BILLING }))
    expect(iconsImportProblem(ws, ACME, { billing: SHIPPING })).toBe('The workspace holds another picture under the name acme:billing.')
    expect(applyEvent(ws, imported({ billing: SHIPPING, shipping: SHIPPING }))).toBe(ws)
    const other = { ...ACME, licence: 'MIT' }
    expect(iconsImportProblem(ws, other, { shipping: SHIPPING })).toBe('The workspace holds another set with the prefix "acme": Acme symbols, Own work, by Acme Ltd.')
    expect(applyEvent(ws, imported({ shipping: SHIPPING }, other))).toBe(ws)
  })

  it('refuses names, prefixes and pictures that are not in their form, and the prefixes of the built-in sets', () => {
    const problem = (set: IconSetDetails, icons: Record<string, string>) => iconsImportProblem(shop(), set, icons)
    expect(problem({ ...ACME, prefix: 'Acme' }, { billing: BILLING })).toBe('"Acme" is no prefix of an icon set: lower-case letters, digits and hyphens.')
    expect(problem({ ...ACME, prefix: 'aws' }, { billing: BILLING })).toBe('The prefix "aws" is that of one of the app\'s own sets.')
    expect(problem({ ...ACME, name: ' ' }, { billing: BILLING })).toBe('An icon set needs a name.')
    expect(problem(ACME, { 'Billing Service': BILLING })).toBe('"Billing Service" is no name of an icon: lower-case letters, digits and hyphens.')
    expect(problem(ACME, { billing: '<svg><script/></svg>' })).toBe('The icon acme:billing is no cleaned SVG.')
    const large = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${'M0 0'.repeat(MAX_ICON_SVG / 4)}"/></svg>`
    expect(problem(ACME, { billing: large })).toBe('The icon acme:billing is no cleaned SVG.')
    for (const [set, icons] of [[{ ...ACME, prefix: 'Acme' }, { billing: BILLING }], [ACME, { billing: '<svg/>' }]] as const) {
      expect(applyEvent(shop(), imported(icons, set))).toEqual(shop())
    }
  })

  it('refuses an import larger than 256 KB, and icons over 2 MB in one workspace', () => {
    const big = (i: number) => svg(`M${i} 0${'h1'.repeat(15_000)}`)
    const many = Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`i${i}`, big(i)]))
    expect(Object.values(many).reduce((sum, text) => sum + text.length, 0)).toBeGreaterThan(MAX_ICONS_EVENT)
    expect(iconsImportProblem(shop(), ACME, many)).toBe('These icons are larger than 256 KB together: bring fewer at a time.')
    let ws = shop()
    for (let n = 0; ; n++) {
      const icons = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`n${n}-${i}`, big(n * 8 + i)]))
      const problem = iconsImportProblem(ws, ACME, icons)
      if (problem) {
        expect(problem).toBe('The icons of the workspace would be larger than 2 MB together.')
        break
      }
      ws = applyEvent(ws, imported(icons))
    }
    const held = ws.iconSets!.flatMap((set) => Object.values(set.icons)).reduce((sum, text) => sum + text.length, 0)
    expect(held).toBeLessThanOrEqual(MAX_WORKSPACE_ICONS)
    expect(held).toBeGreaterThan(MAX_WORKSPACE_ICONS - 8 * 32_000)
  })

  it('stays through every other change, and an import with a pick is one change, one undo', () => {
    let history = startHistory(shop())
    const pick: WorkspaceEvent = {
      type: 'changesApplied',
      label: 'Gave Billing the icon acme:billing',
      events: [imported({ billing: BILLING }), { type: 'objectIconsSet', object: 'Billing', icons: ['acme:billing'] }],
    }
    history = record(history, pick, '2026-12-17T10:00:00Z')
    let ws = history.states[history.cursor]!
    expect(iconsOf(ws, 'Billing')).toEqual(['acme:billing'])
    history = record(history, { type: 'objectRenamed', object: 'Billing', name: 'Invoices' }, '2026-12-17T10:01:00Z')
    expect(history.states[history.cursor]!.iconSets).toEqual(ws.iconSets)
    history = undo(undo(history))
    ws = history.states[history.cursor]!
    expect(ws.iconSets).toBeUndefined()
    expect(iconsOf(ws, 'Billing')).toBeUndefined()
  })
})

describe('objectIconsSet with a custom icon', () => {
  it('puts an icon the workspace holds on a card, and changes nothing for one it does not hold', () => {
    const ws = applyEvent(shop(), imported({ billing: BILLING }))
    expect(iconsOf(setObjectIcons(ws, 'Billing', ['acme:billing']), 'Billing')).toEqual(['acme:billing'])
    expect(setObjectIcons(ws, 'Billing', ['acme:shipping'])).toBe(ws)
    expect(setObjectIcons(shop(), 'Billing', ['acme:billing'])).toEqual(shop())
    // A built-in name, as ever.
    expect(iconsOf(setObjectIcons(ws, 'Billing', ['postgresql']), 'Billing')).toEqual(['postgresql'])
  })

  it('may give a card an icon the workspace holds even when no card carries it any more', () => {
    let ws = applyEvent(shop(), imported({ billing: BILLING }))
    ws = setObjectIcons(setObjectIcons(ws, 'Billing', ['acme:billing']), 'Billing', [])
    expect(ws.iconSets?.[0]?.icons).toEqual({ billing: BILLING })
    expect(iconsOf(setObjectIcons(ws, 'Shipping', ['acme:billing']), 'Shipping')).toEqual(['acme:billing'])
  })
})

describe('iconSetRemoved', () => {
  it('takes the set and its icons out; the cards keep the names, which the editor shows as a placeholder', () => {
    let ws = applyEvent(shop(), imported({ billing: BILLING }))
    ws = setObjectIcons(ws, 'Billing', ['acme:billing'])
    const removed: WorkspaceEvent = { type: 'iconSetRemoved', prefix: 'acme' }
    expect(describeEvent(ws, removed)).toBe('Removed the icon set "Acme symbols" from the workspace')
    const after = applyEvent(ws, removed)
    expect(after.iconSets).toBeUndefined()
    expect(iconsOf(after, 'Billing')).toEqual(['acme:billing'])
    expect(customIcon(after, 'acme:billing')).toBeUndefined()
    expect(applyEvent(after, removed)).toBe(after)
    expect(() => validateWorkspace(after)).not.toThrow()
  })
})

describe('a saved workspace with custom icons', () => {
  it('is read back as it was written', () => {
    let ws = applyEvent(shop(), imported({ billing: BILLING, shipping: SHIPPING }))
    ws = setObjectIcons(ws, 'Billing', ['acme:billing'])
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('is refused when a set or an icon is not in its form: a file made by hand does not get past', () => {
    const base = applyEvent(shop(), imported({ billing: BILLING }))
    const set = base.iconSets![0]!
    for (const iconSets of [
      [{ ...set, icons: { billing: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><script/></svg>' } }],
      [{ ...set, icons: { 'Not A Name': BILLING } }],
      [{ ...set, prefix: 'aws' }],
      [{ ...set, licence: 3 }],
      [set, set],
      'acme',
    ]) {
      expect(() => validateWorkspace({ ...base, iconSets } as unknown as Workspace)).toThrow()
    }
    // A card may carry a custom name the workspace does not hold (its set was removed).
    const card = setObjectIcons(base, 'Billing', ['acme:billing'])
    expect(() => validateWorkspace({ ...card, iconSets: undefined })).not.toThrow()
  })
})

describe('any import, whatever it brings', () => {
  it('gives a workspace that validateWorkspace takes', () => {
    const name = fc.constantFrom('billing', 'shipping', 'Bad Name', 'x', 'a-b')
    const picture = fc.constantFrom(BILLING, SHIPPING, '<svg><script/></svg>', svg('M1 1h1'))
    const set = fc.record({
      prefix: fc.constantFrom('acme', 'aws', 'Acme', 'ph'),
      name: fc.constantFrom('Acme symbols', 'Other', ''),
      licence: fc.constantFrom('Own work', 'MIT'),
    })
    fc.assert(
      fc.property(fc.array(fc.tuple(set, fc.dictionary(name, picture, { maxKeys: 3 })), { maxLength: 5 }), (imports) => {
        let ws = shop()
        for (const [details, icons] of imports) ws = applyEvent(ws, imported(icons, details))
        validateWorkspace(ws)
      }),
      { numRuns: 200 },
    )
  })
})
