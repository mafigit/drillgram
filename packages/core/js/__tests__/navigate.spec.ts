// Moving through the views and reading a workspace's file in the core against the reference (#115):
// `drillDown` and `breadcrumb` (workspace.ts), `readWorkspaceFile` (workspaceFile.ts), which the
// apps ask the core for. Every view of every workspace of the corpus: from it into each box placed
// on it, its breadcrumb and that of the view opened. Files written from the corpus's workspaces,
// and files that are none.
import { readFile } from 'node:fs/promises'
import { WorkspaceFileError, breadcrumb, drillDown, readWorkspaceFile, writeWorkspaceFile } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { corpusCases } from './corpus'

let core: Core

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** The workspaces of the corpus, each once, that the core reads as they are. */
function workspaces(): Workspace[] {
  const seen = new Set<string>()
  const found: Workspace[] = []
  for (const { line } of corpusCases()) {
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    const text = canonical(workspace)
    if (seen.has(text)) continue
    seen.add(text)
    found.push(workspace)
  }
  return found
}

/** The reference's answer to a drill-down, as the core gives it. */
function drilledByModel(ws: Workspace, from: string, box: string): { none: true } | { workspace: Workspace; viewId: string } {
  const opened = drillDown(ws, from, box)
  return opened === undefined ? { none: true } : { workspace: opened.workspace, viewId: opened.viewId }
}

/** The reference's answer to reading a file, as the core gives it. */
function readByModel(text: string) {
  try {
    return readWorkspaceFile(text)
  } catch (error) {
    if (error instanceof WorkspaceFileError) return { refused: error.message }
    throw error
  }
}

describe('moving through the views in the core against the reference (#115)', { timeout: 600_000 }, () => {
  it('drills into the boxes of every view and gives every breadcrumb as the reference does', () => {
    const all = workspaces()
    let drills = 0
    let trails = 0
    let opened = 0
    for (const [n, ws] of all.entries()) {
      // What a drill-down gives depends on the box and the name of the view it starts from: each
      // such pair once, at most a dozen a workspace, from the boxes of each view in a seeded order.
      const pick = seeded(n + 1)
      const done = new Set<string>()
      for (const view of ws.views) {
        const trail = core.breadcrumb({ workspace: ws, view: view.id })
        const difference = firstDifference(trail, breadcrumb(ws, view.id))
        if (difference) expect.fail(`breadcrumb of ${view.id}: ${difference}`)
        trails++
        const placed = Object.keys(view.positions)
        const chosen = [...new Set([placed[0], placed.at(-1), placed[Math.floor(pick() * placed.length)]])].filter((id): id is string => id !== undefined)
        for (const box of chosen) {
          const pair = `${view.name ?? ''}\u0000${box}`
          if (done.has(pair) || done.size >= 12) continue
          done.add(pair)
          const answer = core.drillDown({ workspace: ws, view: view.id, box })
          if ('unported' in answer) continue
          const expected = drilledByModel(ws, view.id, box)
          const differs = firstDifference(answer, expected)
          if (differs) expect.fail(`drill from ${view.id} into ${box}: ${differs}`)
          drills++
          if ('viewId' in expected) {
            opened++
            const down = core.breadcrumb({ workspace: expected.workspace, view: expected.viewId })
            const off = firstDifference(down, breadcrumb(expected.workspace, expected.viewId))
            if (off) expect.fail(`breadcrumb after drilling into ${box}: ${off}`)
          }
        }
      }
    }
    console.log('navigation:', { workspaces: all.length, trails, drills, opened })
    // The corpus is recorded on every run: with none, nothing was compared.
    expect(all.length).toBeGreaterThan(1000)
    expect(opened).toBeGreaterThan(1000)
  })

  it('opens onto nothing from a view that is not there, and into nothing that is no box', () => {
    const ws = workspaces().find((one) => one.model.objects.length > 0)!
    const box = ws.model.objects[0]!.id
    expect(core.drillDown({ workspace: ws, view: 'nowhere', box })).toEqual({ none: true })
    expect(core.drillDown({ workspace: ws, view: ws.views[0]!.id, box: 'no-such-box' })).toEqual(drilledByModel(ws, ws.views[0]!.id, 'no-such-box'))
    expect(core.breadcrumb({ workspace: ws, view: 'nowhere' })).toEqual(breadcrumb(ws, 'nowhere'))
  })
})

describe('reading a workspace’s file in the core against the reference (#115)', () => {
  const at = '2026-12-21T10:00:00.000Z'
  const change = (n: number, event: unknown) => ({ id: `e${n}`, type: 'change', at, event })

  it('reads the files of the corpus’s workspaces as the reference does', () => {
    let read = 0
    for (const [n, ws] of workspaces().slice(0, 400).entries()) {
      const entries = [
        change(1, { type: 'workspaceLoaded', workspace: ws }),
        { id: 'c1', type: 'comment', at, event: { type: 'commentAdded', id: 't1', view: ws.views[0]?.id ?? 'overview', at: { x: 1, y: 2 }, text: 'Looks right?' } },
        { id: 'w1', type: 'wentTo', at, position: 0 },
        { id: 'r1', type: 'restored', at, position: 1 },
      ]
      const text = writeWorkspaceFile(`Workspace ${n}`, entries, at)
      const differs = firstDifference(core.readWorkspaceFile(text), readByModel(text))
      if (differs) expect.fail(`file ${n}: ${differs}`)
      read++
    }
    expect(read).toBeGreaterThan(100)
  })

  /** A file's head with these fields, and its entries. */
  const file = (head: Record<string, unknown>, entries: unknown[] = []) => JSON.stringify({ format: 'drillgram-workspace', version: 1, name: 'Shop', ...head, entries })

  it.each([
    ['not JSON', '{"format": "drillgram-workspace",'],
    ['empty', ''],
    ['JSON but no object', '[1, 2]'],
    ['null', 'null'],
    ['another format', file({ format: 'something-else' })],
    ['no format', JSON.stringify({ version: 1, entries: [] })],
    ['entries no list', JSON.stringify({ format: 'drillgram-workspace', version: 1, entries: {} })],
    ['a newer version', file({ version: 2 })],
    ['a version as text', file({ version: '1' })],
    ['no version', JSON.stringify({ format: 'drillgram-workspace', entries: [] })],
    ['an older version', file({ version: 0 })],
    ['a version between', file({ version: 0.5 })],
    ['a negative version', file({ version: -3 })],
    ['no name', JSON.stringify({ format: 'drillgram-workspace', version: 1, entries: [] })],
    ['a name of blanks', file({ name: ' \t ﻿　 ' })],
    ['a name with blanks around', file({ name: '   Book shop \n' })],
    ['a name with a blank JavaScript keeps', file({ name: '\u0085Shop\u0085' })],
    ['a name as a number', file({ name: 42 })],
    ['a long name', file({ name: 'x'.repeat(250) })],
    ['a long name of astral letters', file({ name: '😀'.repeat(250) })],
    ['a name cut inside a family', file({ name: `${'a'.repeat(198)}👨‍👩‍👧` })],
    ['an entry of every kind', file({}, [
      change(1, { type: 'objectAdded', view: 'overview', kind: 'box', name: 'A' }),
      { id: 'c', type: 'comment', at, event: { type: 'commentAdded' } },
      { id: 'w', type: 'wentTo', at: 'whenever', position: 3 },
      { id: 'r', type: 'restored', position: 0 },
    ])],
    ['entries that are none', file({}, [
      null, 3, 'text', [], {},
      { type: 'change', at, event: { type: 'x' } },
      { id: 7, type: 'change', at, event: { type: 'x' } },
      { id: 'a', type: 'change', event: { type: 'x' } },
      { id: 'a', type: 'change', at: 5, event: { type: 'x' } },
      { id: 'a', type: 'change', at, event: [] },
      { id: 'a', type: 'change', at, event: { type: 5 } },
      { id: 'a', type: 'change', at, event: null },
      { id: 'a', type: 'wentTo', position: -1 },
      { id: 'a', type: 'wentTo', position: 1.5 },
      { id: 'a', type: 'wentTo', position: '2' },
      { id: 'a', type: 'restored' },
      { id: 'a', type: 'somethingNew', at },
    ])],
    ['positions written as decimals', '{"format":"drillgram-workspace","version":1,"entries":[{"id":"a","type":"wentTo","position":2.0},{"id":"b","type":"restored","position":1e2},{"id":"c","type":"wentTo","position":-0}]}'],
    ['a clear in the middle', file({}, [change(1, { type: 'objectAdded' }), { id: 'x', type: 'cleared', at }, change(2, { type: 'objectRemoved' })])],
    ['a clear at the end', file({}, [change(1, { type: 'objectAdded' }), { id: 'x', type: 'cleared' }])],
    ['two clears', file({}, [{ type: 'cleared' }, change(1, {}), { type: 'cleared', id: 3 }, change(2, { type: 'b' })])],
    ['a clear that is no entry', file({}, [change(1, { type: 'a' }), { type: 'cleared', at: 5 }, change(2, { type: 'b' })])],
    ['the same key twice', '{"format":"other","format":"drillgram-workspace","version":1,"name":"A","name":"B","entries":[]}'],
    ['blanks around the JSON', `\n\t ${file({})} \r\n`],
  ])('reads a file with %s as the reference does', (_what, text) => {
    const answer = core.readWorkspaceFile(text)
    expect(canonical(answer)).toBe(canonical(readByModel(text)))
  })

  it('says what it does not take: a number beyond a double, a lone surrogate, which the reference reads', () => {
    const huge = '{"format":"drillgram-workspace","version":1e400,"entries":[]}'
    expect(readByModel(huge)).toHaveProperty('refused')
    expect(core.readWorkspaceFile(huge)).toHaveProperty('unported')
    const lone = '{"format":"drillgram-workspace","version":1,"name":"\\ud800","entries":[]}'
    expect(readByModel(lone)).toHaveProperty('name')
    expect(core.readWorkspaceFile(lone)).toHaveProperty('unported')
    const trailing = '{"format":"drillgram-workspace","version":1,"name":"\\udc00 x","entries":[]}'
    expect(readByModel(trailing)).toHaveProperty('name')
    expect(core.readWorkspaceFile(trailing)).toHaveProperty('unported')
    // A broken escape the reference refuses too.
    const broken = '{"format":"drillgram-workspace","version":1,"name":"\\u12x4","entries":[]}'
    expect(core.readWorkspaceFile(broken)).toEqual(readByModel(broken))
  })
})
