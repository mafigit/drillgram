import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { WorkspaceInfo } from '../api'
import { favourites, inSpace, matching, openedSaid, otherOwners, ownedBy, recent, sorted, spacesOf } from '../homeLists'

// The lists of Home (J132): what comes first, what a search finds, how a time is said.

let made = 0
function workspace(name: string, change: Partial<WorkspaceInfo> = {}): WorkspaceInfo {
  made++
  return { id: `w${made}`, name, role: 'owner', createdAt: `2026-01-0${made % 9 || 1}T09:00:00.000Z`, openedAt: null, starred: false, ...change }
}
const names = (list: readonly WorkspaceInfo[]) => list.map((one) => one.name)

describe('recent', () => {
  it('puts the one opened last first, and those never opened after them, the newest first', () => {
    const list = [
      workspace('Old, never', { createdAt: '2026-01-01T09:00:00.000Z' }),
      workspace('Opened first', { openedAt: '2026-01-05T09:00:00.000Z' }),
      workspace('New, never', { createdAt: '2026-01-03T09:00:00.000Z' }),
      workspace('Opened last', { openedAt: '2026-01-06T09:00:00.000Z' }),
    ]
    expect(names(recent(list))).toEqual(['Opened last', 'Opened first', 'New, never', 'Old, never'])
  })

  it('keeps every workspace once, and none opened after one never opened', () => {
    const when = fc.option(fc.date({ min: new Date('2025-01-01'), max: new Date('2027-01-01'), noInvalidDate: true }).map((at) => at.toISOString()), { nil: null })
    fc.assert(
      fc.property(fc.array(fc.record({ name: fc.string({ maxLength: 8 }), openedAt: when, createdAt: when.map((at) => at ?? '2026-01-01T09:00:00.000Z') })), (made) => {
        const list = made.map((one, at) => ({ ...one, id: `w${at}`, role: 'owner' as const, starred: false }))
        const result = recent(list)
        expect(result.map((one) => one.id).sort()).toEqual(list.map((one) => one.id).sort())
        const firstNever = result.findIndex((one) => one.openedAt === null)
        if (firstNever >= 0) expect(result.slice(firstNever).every((one) => one.openedAt === null)).toBe(true)
        for (let at = 1; at < result.length; at++) {
          const [before, after] = [result[at - 1]!, result[at]!]
          if (before.openedAt !== null && after.openedAt !== null) expect(Date.parse(before.openedAt)).toBeGreaterThanOrEqual(Date.parse(after.openedAt))
        }
      }),
    )
  })
})

describe('sorted', () => {
  const list = [
    workspace('tram network', { createdAt: '2026-01-03T09:00:00.000Z' }),
    workspace('Harbour map', { createdAt: '2026-01-02T09:00:00.000Z', openedAt: '2026-01-04T09:00:00.000Z' }),
    workspace('Workspace 10', { createdAt: '2026-01-01T09:00:00.000Z' }),
    workspace('Workspace 9', { createdAt: '2025-12-01T09:00:00.000Z' }),
  ]
  it('by name, without case, numbers as numbers', () => {
    expect(names(sorted(list, 'name'))).toEqual(['Harbour map', 'tram network', 'Workspace 9', 'Workspace 10'])
  })
  it('by when they were made, the newest first', () => {
    expect(names(sorted(list, 'created'))).toEqual(['tram network', 'Harbour map', 'Workspace 10', 'Workspace 9'])
  })
  it('by when they were opened, as "Recently opened"', () => {
    expect(names(sorted(list, 'opened'))).toEqual(names(recent(list)))
  })
})

describe('matching', () => {
  const list = [workspace('Tram network'), workspace('Harbour map'), workspace('Café Müller')]
  it('finds a part of the name, in any case and without accents', () => {
    expect(names(matching(list, 'tram'))).toEqual(['Tram network'])
    expect(names(matching(list, ' MAP '))).toEqual(['Harbour map'])
    expect(names(matching(list, 'cafe mul'))).toEqual(['Café Müller'])
  })
  it('finds nothing for nothing typed, or for what no name holds', () => {
    expect(matching(list, '  ')).toEqual([])
    expect(matching(list, 'zzz')).toEqual([])
  })
})

describe('owners', () => {
  const list = [
    workspace('Mine'),
    workspace('Ada’s', { role: 'viewer', owner: 'Ada' }),
    workspace('Ben’s', { role: 'editor', owner: 'Ben' }),
    workspace('Ada’s too', { role: 'editor', owner: 'Ada' }),
  ]
  it('names the owners of those shared with the user, each once', () => {
    expect(otherOwners(list)).toEqual(['Ada', 'Ben'])
  })
  it('filters by owner', () => {
    expect(names(ownedBy(list, { anyone: true }))).toHaveLength(4)
    expect(names(ownedBy(list, { you: true }))).toEqual(['Mine'])
    expect(names(ownedBy(list, { owner: 'Ada' }))).toEqual(['Ada’s', 'Ada’s too'])
  })
})

describe('spaces', () => {
  // With a server (J133): a workspace is in one space or in none.
  const platform = { id: 's1', name: 'Platform' }
  const apps = { id: 's2', name: 'apps' }
  const list = [
    workspace('Checkout', { space: platform }),
    workspace('Mine', { space: null }),
    workspace('Store', { space: apps }),
    workspace('Payments', { space: { ...platform } }),
    workspace('Without a server'),
  ]

  it('names the spaces of the workspaces, each once, by name', () => {
    expect(spacesOf(list)).toEqual([apps, platform])
  })

  it('filters by space, or those in none', () => {
    expect(names(inSpace(list, { any: true }))).toEqual(names(list))
    expect(names(inSpace(list, { space: 's1' }))).toEqual(['Checkout', 'Payments'])
    expect(names(inSpace(list, { none: true }))).toEqual(['Mine', 'Without a server'])
  })
})

describe('favourites', () => {
  it('are the starred ones, the one opened last first', () => {
    const list = [workspace('A', { starred: true }), workspace('B'), workspace('C', { starred: true, openedAt: '2026-01-04T09:00:00.000Z' })]
    expect(names(favourites(list))).toEqual(['C', 'A'])
  })
})

describe('openedSaid', () => {
  const now = Date.parse('2026-03-10T12:00:00.000Z')
  const ago = (ms: number) => new Date(now - ms).toISOString()
  it.each([
    [null, 'Not opened yet'],
    [ago(-86_400_000), 'Opened just now'],
    [ago(20_000), 'Opened just now'],
    [ago(60_000), 'Opened 1 minute ago'],
    [ago(5 * 60_000), 'Opened 5 minutes ago'],
    [ago(3 * 3_600_000), 'Opened 3 hours ago'],
    [ago(30 * 3_600_000), 'Opened yesterday'],
    [ago(3 * 86_400_000), 'Opened 3 days ago'],
    ['2026-01-02T09:00:00.000Z', 'Opened on 2 Jan 2026'],
  ])('%s is said "%s"', (at, said) => {
    expect(openedSaid(at, now)).toBe(said)
  })
})
