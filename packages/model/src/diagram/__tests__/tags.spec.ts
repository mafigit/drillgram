import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError } from '../model'
import { applyEvent, describeEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { removeTag, removeTagGroup, renameTag, renameTagGroup, tagObject, taggedWith, tagsOf, untagObject } from '../tags'
import { ROOT_VIEW_ID, addObject, emptyWorkspace, parseWorkspace, removeObjects, serializeWorkspace, validateWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// Tags (J12): boxes carry tags, each in a group; a box has one tag of a group at most, as a
// perspective shows one value of its group on a card ("Ownership: Team A").

function shop(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payment Service')
  return addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Warehouse')
}
const names = (ws: Workspace, id: string) => tagsOf(ws, id).map(({ group, tag }) => `${group.name}: ${tag.name}`)

describe('tags', () => {
  it('makes a new group and a new tag by their names, and finds them again by name', () => {
    let ws = tagObject(shop(), 'PaymentService', 'Compliance', 'PCI')
    expect(ws.tags).toEqual([{ id: 'g1', name: 'Compliance', tags: [{ id: 't1', name: 'PCI' }] }])
    expect(ws.model.objects.find((o) => o.id === 'PaymentService')?.tags).toEqual(['t1'])
    // The same names, however written, are the same group and tag.
    ws = tagObject(ws, 'OnlineShop', ' compliance ', 'pci')
    expect(ws.tags).toHaveLength(1)
    expect(taggedWith(ws, 't1')).toEqual(['OnlineShop', 'PaymentService'])
    ws = tagObject(ws, 'OnlineShop', 'Ownership', 'Team A')
    expect(names(ws, 'OnlineShop')).toEqual(['Compliance: PCI', 'Ownership: Team A'])
  })

  it('gives a box one tag of a group at most: another one takes its place', () => {
    let ws = tagObject(shop(), 'OnlineShop', 'Ownership', 'Team A')
    ws = tagObject(ws, 'OnlineShop', 'Ownership', 'Team B')
    expect(names(ws, 'OnlineShop')).toEqual(['Ownership: Team B'])
    // The tag it had stays, for other boxes.
    expect(ws.tags?.[0]?.tags.map((tag) => tag.name)).toEqual(['Team A', 'Team B'])
    expect(tagObject(ws, 'OnlineShop', 'Ownership', 'Team B')).toBe(ws)
  })

  it('refuses an empty name and a box that is not there', () => {
    const ws = shop()
    expect(tagObject(ws, 'OnlineShop', ' ', 'PCI')).toBe(ws)
    expect(tagObject(ws, 'OnlineShop', 'Compliance', '')).toBe(ws)
    expect(tagObject(ws, 'Nowhere', 'Compliance', 'PCI')).toBe(ws)
  })

  it('takes a tag off a box, renames and deletes tags and groups', () => {
    let ws = tagObject(shop(), 'OnlineShop', 'Ownership', 'Team A')
    ws = tagObject(ws, 'PaymentService', 'Ownership', 'Team B')
    ws = tagObject(ws, 'PaymentService', 'Compliance', 'PCI')
    expect(names(untagObject(ws, 'OnlineShop', 't1'), 'OnlineShop')).toEqual([])
    expect(untagObject(ws, 'Warehouse', 't1')).toBe(ws)

    const renamed = renameTag(ws, 't1', 'Storefront')
    expect(names(renamed, 'OnlineShop')).toEqual(['Ownership: Storefront'])
    // Not to a name its group has already, nor to nothing.
    expect(renameTag(ws, 't1', 'team b')).toBe(ws)
    expect(renameTag(ws, 't1', ' ')).toBe(ws)
    expect(renameTagGroup(ws, 'g1', 'Compliance')).toBe(ws)
    expect(renameTagGroup(ws, 'g1', 'Team')?.tags?.[0]?.name).toBe('Team')

    const withoutTag = removeTag(ws, 't2')
    expect(names(withoutTag, 'PaymentService')).toEqual(['Compliance: PCI'])
    const withoutGroup = removeTagGroup(ws, 'g1')
    expect(withoutGroup.tags?.map((group) => group.name)).toEqual(['Compliance'])
    expect(names(withoutGroup, 'OnlineShop')).toEqual([])
    expect(withoutGroup.model.objects.find((o) => o.id === 'OnlineShop')).not.toHaveProperty('tags')
    // The last group gone, the workspace has no tags at all.
    expect(removeTagGroup(removeTagGroup(ws, 'g1'), 'g2')).not.toHaveProperty('tags')
  })

  it('keeps the tags of a box over its edits, and they go with it when it is deleted', () => {
    const tagged = tagObject(shop(), 'OnlineShop', 'Ownership', 'Team A')
    const events: WorkspaceEvent[] = [
      { type: 'objectEdited', object: 'OnlineShop', name: 'Shop', details: { description: 'Sells' } },
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' },
      { type: 'objectsRemoved', objects: ['Warehouse'] },
    ]
    const ws = events.reduce(applyEvent, tagged)
    expect(names(ws, 'OnlineShop')).toEqual(['Ownership: Team A'])
    expect(ws.tags).toEqual(tagged.tags)
    expect(taggedWith(removeObjects(tagged, ['OnlineShop']), 't1')).toEqual([])
  })

  it('is changed by events, which say what they did', () => {
    const steps: WorkspaceEvent[] = [
      { type: 'objectTagged', object: 'PaymentService', group: 'Compliance', tag: 'PCI' },
      { type: 'objectTagged', object: 'OnlineShop', group: 'Ownership', tag: 'Team A' },
      { type: 'tagRenamed', tag: 't2', name: 'Storefront' },
      { type: 'tagGroupRenamed', group: 'g2', name: 'Team' },
      { type: 'objectUntagged', object: 'OnlineShop', tag: 't2' },
      { type: 'tagRemoved', tag: 't2' },
      { type: 'tagGroupRemoved', group: 'g1' },
    ]
    const said: string[] = []
    let ws = shop()
    for (const event of steps) {
      said.push(describeEvent(ws, event))
      const next = applyEvent(ws, event)
      expect(next).not.toBe(ws)
      ws = next
    }
    expect(said).toEqual([
      'Tagged "Payment Service" PCI (Compliance)',
      'Tagged "Online Shop" Team A (Ownership)',
      'Renamed the tag Team A to "Storefront"',
      'Renamed the tag group Ownership to "Team"',
      'Took the tag Storefront off "Online Shop"',
      'Deleted the tag Storefront',
      'Deleted the tag group Compliance',
    ])
    expect(ws.tags).toEqual([{ id: 'g2', name: 'Team', tags: [] }])
  })

  it('is kept over a reload, and a workspace whose tags make no sense is refused', () => {
    const ws = tagObject(tagObject(shop(), 'OnlineShop', 'Ownership', 'Team A'), 'OnlineShop', 'Compliance', 'PCI')
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    const objects = (tags: string[]) => ws.model.objects.map((o) => (o.id === 'OnlineShop' ? { ...o, tags } : o))
    const broken: Workspace[] = [
      { ...ws, model: { ...ws.model, objects: objects(['t9']) } },
      { ...ws, model: { ...ws.model, objects: objects(['t1', 't1']) } },
      { ...ws, model: { ...ws.model, objects: objects([]) } },
      { ...ws, tags: [] },
      { ...ws, tags: [{ id: 'g1', name: ' ', tags: [] }] },
      { ...ws, tags: [...ws.tags!, { id: 'g1', name: 'Again', tags: [] }] },
      { ...ws, tags: [{ ...ws.tags![0]!, tags: [{ id: 't1', name: 'A' }, { id: 't3', name: 'a' }] }, ws.tags![1]!] },
      { ...ws, tags: [{ ...ws.tags![0]!, tags: [...ws.tags![0]!.tags, { id: 't2', name: 'Twice' }] }, ws.tags![1]!] },
    ]
    for (const wrong of broken) expect(() => validateWorkspace(wrong), JSON.stringify(wrong.tags)).toThrow(DiagramFormatError)
    // Two tags of one group on a box.
    const two = tagObject(ws, 'PaymentService', 'Ownership', 'Team B')
    const both = { ...two, model: { ...two.model, objects: two.model.objects.map((o) => (o.id === 'OnlineShop' ? { ...o, tags: ['t1', 't3', 't2'] } : o)) } }
    expect(() => validateWorkspace(both)).toThrow(DiagramFormatError)
  })

  it('gives a valid workspace after any events about tags and boxes', () => {
    const boxes = ['OnlineShop', 'PaymentService', 'Warehouse', 'Nowhere']
    const event = fc.oneof(
      fc.record({ type: fc.constant('objectTagged' as const), object: fc.constantFrom(...boxes), group: fc.constantFrom('A', 'B', 'a'), tag: fc.constantFrom('x', 'y', 'X', ' ') }),
      fc.record({ type: fc.constant('objectUntagged' as const), object: fc.constantFrom(...boxes), tag: fc.constantFrom('t1', 't2', 't3') }),
      fc.record({ type: fc.constant('tagRenamed' as const), tag: fc.constantFrom('t1', 't2', 't3'), name: fc.constantFrom('x', 'z', '') }),
      fc.record({ type: fc.constant('tagRemoved' as const), tag: fc.constantFrom('t1', 't2', 't3') }),
      fc.record({ type: fc.constant('tagGroupRenamed' as const), group: fc.constantFrom('g1', 'g2'), name: fc.constantFrom('A', 'C') }),
      fc.record({ type: fc.constant('tagGroupRemoved' as const), group: fc.constantFrom('g1', 'g2') }),
      fc.record({ type: fc.constant('objectsRemoved' as const), objects: fc.constantFrom(['Warehouse'], ['OnlineShop']) }),
      fc.record({ type: fc.constant('objectsCopied' as const), view: fc.constant(ROOT_VIEW_ID), copies: fc.constant([{ object: 'PaymentService' }]) }),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 15 }), (events) => {
        const ws = (events as WorkspaceEvent[]).reduce(applyEvent, shop())
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
      }),
    )
  })
})
