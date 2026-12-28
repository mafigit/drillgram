import { describe, expect, it } from 'vitest'
import { bringTogether } from '../bringTogether'
import type { Together } from '../bringTogether'
import { broughtNotice, OPEN_THE_COPY } from '../broughtNotice'
import type { WorkspaceEvent } from '../events'
import { AN_HOUR, ANYTHING, Side, streamOf, twoSides } from '../testing/twoSides'
import { ROOT_VIEW_ID as ROOT } from '../workspace'

// What a person is told after two logs were brought together (../broughtNotice.ts).

const add = (name: string, view = ROOT): WorkspaceEvent => ({ type: 'objectAdded', view, kind: 'box', name })
const rename = (object: string, name: string): WorkspaceEvent => ({ type: 'objectRenamed', object, name })
const remove = (object: string): WorkspaceEvent => ({ type: 'objectsRemoved', objects: [object] })
const connect = (from: string, to: string, label?: string): WorkspaceEvent => ({ type: 'connected', view: ROOT, from, to, ...(label !== undefined && { label }) })

function noticed(first: (side: Side) => unknown, second: (side: Side) => unknown, more: WorkspaceEvent[] = [], own?: boolean) {
  const shared = new Side('s').do(add('Shop'), add('Bank'), add('Mail'), ...more)
  const [one, other] = [new Side('f', shared.entries), new Side('g', shared.entries)]
  first(one)
  second(other)
  return broughtNotice(other.entries, bringTogether(one.entries, other.entries) as Together, own)
}

describe('the notice after two logs were brought together', () => {
  it('is none, where everything came in and nothing was written over', () => {
    expect(noticed((f) => f.do(add('Store')), (g) => g.do(add('Queue')))).toBeUndefined()
  })

  it('leads with what was left out, each with what it did and why, and offers the copy', () => {
    expect(noticed((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store'), add('Queue')))).toEqual({
      title: '1 change was left out',
      says: 'It did not fit what was changed here in the meantime. The copy of the other side still has it.',
      leftOut: [{ entry: 'g1', says: 'Renamed "Shop" to "Store"', why: 'It is about "Store", which was deleted here.' }],
      open: 'Open as a workspace',
    })
    expect(OPEN_THE_COPY).toBe('Open as a workspace')
  })

  it('folds what was written over away, below what was left out', () => {
    const notice = noticed((f) => f.do(remove('Shop'), rename('Bank', 'Vault')), (g) => g.do(rename('Shop', 'Store'), rename('Bank', 'Safe')))!
    expect(notice.leftOut).toHaveLength(1)
    expect(notice.overwritten).toEqual({ title: '1 value was written over', says: ['The name of "Safe": "Vault" before, "Safe" now'] })
  })

  it('offers no copy where nothing was left out, as nothing is missing', () => {
    expect(noticed((f) => f.do(rename('Bank', 'Vault'), rename('Mail', 'Post')), (g) => g.do(rename('Bank', 'Safe'), rename('Mail', 'Letters')))).toEqual({
      title: '2 values were written over',
      says: 'Both sides changed them. What the other side says counts, and the history has both.',
      leftOut: [],
      overwritten: { title: '2 values were written over', says: ['The name of "Safe": "Vault" before, "Safe" now', 'The name of "Letters": "Post" before, "Letters" now'] },
    })
  })

  it('says of a place that it changed, not its numbers, and of an empty field that it was empty', () => {
    const move = (x: number): WorkspaceEvent => ({ type: 'objectsMoved', view: ROOT, moves: [{ object: 'Mail', to: { x, y: 0 } }] })
    const describe = (description: string): WorkspaceEvent => ({ type: 'objectEdited', object: 'Bank', name: 'Bank', details: { description } })
    const start = [describe('Old')]
    expect(noticed((f) => f.do(move(3000), describe('')), (g) => g.do(move(5000), describe('Holds money')), start)!.overwritten!.says).toEqual(['The place of "Mail"', 'The description of "Bank": empty before, "Holds money" now'])
  })

  it('says why in words for each reason', () => {
    const why = (first: (side: Side) => unknown, second: (side: Side) => unknown, start?: WorkspaceEvent[]) => noticed(first, second, start)!.leftOut.map((one) => one.why)
    expect(why((f) => f.do(connect('Mail', 'Shop', 'Sends')), (g) => g.do(remove('Shop')))).toEqual(['It would delete what was changed here: the line "Sends".'])
    expect(why((f) => f.do(rename('Shop', 'Store')), (g) => g.do({ type: 'objectEdited', object: 'Shop', name: 'Shop', details: { description: 'Sells' } }))).toEqual(['It would put back an old value of "Store", which was changed here.'])
    expect(why((f) => f.do(add('Store')), (g) => g.undo())).toEqual(['It goes back past what was changed here.'])
    expect(why((f) => f.do(remove('Shop')), (g) => g.do(add('Till', 'inside-Shop'), rename('Till', 'Desk')))[1]).toBe('It needs another change that was left out.')
  })

  // On a device what came from the repository goes first, so the changes left out are the reader's own.
  it('says to who made the second side that their own changes were left out, for what the repository has', () => {
    const own = (first: (side: Side) => unknown, second: (side: Side) => unknown, start?: WorkspaceEvent[]) => noticed(first, second, start, true)!
    const why = (...sides: Parameters<typeof own>) => own(...sides).leftOut.map((one) => one.why)
    expect(own((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store'), add('Queue')))).toEqual({
      title: '1 change was left out',
      says: 'It did not fit what was changed in the repository in the meantime. The copy of this workspace as it was still has it.',
      leftOut: [{ entry: 'g1', says: 'Renamed "Shop" to "Store"', why: 'It is about "Store", which was deleted in the repository.' }],
      open: 'Open as a workspace',
    })
    expect(own((f) => f.do(rename('Bank', 'Vault')), (g) => g.do(rename('Bank', 'Safe'))).says).toBe('Both sides changed them. What was changed here counts, and the history has both.')
    expect(why((f) => f.do(connect('Mail', 'Shop', 'Sends')), (g) => g.do(remove('Shop')))).toEqual(['It would delete what was changed in the repository: the line "Sends".'])
    expect(why((f) => f.do(rename('Shop', 'Store')), (g) => g.do({ type: 'objectEdited', object: 'Shop', name: 'Shop', details: { description: 'Sells' } }))).toEqual(['It would put back an old value of "Store", which was changed in the repository.'])
    expect(why((f) => f.do(add('Store')), (g) => g.undo())).toEqual(['It goes back past what was changed in the repository.'])
  })

  it('names steps in the history and comments as such', () => {
    const said = (text: string, object: string) => ({ type: 'started' as const, thread: 't', comment: 'c', view: ROOT, at: { x: 1, y: 2 }, author: 'Ann', text, card: { object, offset: { x: 0, y: 0 } } })
    expect(noticed((f) => f.do(add('Store')), (g) => g.undo())!.leftOut[0]!.says).toBe('A step in the history')
    expect(noticed((f) => f.do(remove('Shop')), (g) => g.say(said('Why?', 'Shop')))!.leftOut[0]!.says).toBe('A comment: "Why?"')
  })

  it('does not name what the other side had undone itself: nobody misses it', () => {
    expect(noticed((f) => f.do(remove('Shop')), (g) => g.do(rename('Shop', 'Store')).undo().do(add('Queue')))).toBeUndefined()
  })

  it('has words for anything two people do (random)', () => {
    let [notices, lines] = [0, 0]
    for (let seed = 0; seed < 1500; seed++) {
      const { first, second } = twoSides(streamOf(seed * 7919 + 1), { habits: seed % 2 ? AN_HOUR : ANYTHING })
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) continue
      const notice = broughtNotice(second.entries, answer)
      expect(notice === undefined, `seed ${seed}`).toBe(answer.overwritten.length === 0 && answer.leftOut.every((one) => one.noEffect))
      if (!notice) continue
      notices++
      expect(notice.leftOut.map((one) => one.entry)).toEqual(answer.leftOut.filter((one) => !one.noEffect).map((one) => one.entry))
      for (const line of [notice.title, notice.says, ...notice.leftOut.flatMap((one) => [one.says, one.why]), ...(notice.overwritten?.says ?? [])]) {
        lines++
        expect(line, `seed ${seed}`).toMatch(/^[A-Z0-9]/)
        expect(line, `seed ${seed}`).not.toMatch(/undefined|\[object|\n|  /)
      }
    }
    expect(Math.min(notices, lines)).toBeGreaterThan(300)
  })
})
