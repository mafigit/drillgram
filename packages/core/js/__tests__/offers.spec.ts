// What "Add existing object" offers on a view (J48) in the core against the web's own list
// (apps/web session/offers.ts, which DiagramEditor.vue shows): `session_look`'s `placeable`, the
// boxes of the model the open view can take and where each stands, the Overview's first. On views
// of the corpus drawn by each case's own name, and by hand: a port, a sticky note, a deployment
// node and what is deployed in it, a view that is not there, two boxes of one name (#119).
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { placeableOffers } from '../../../../apps/web/src/session/offers'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core } from '../index'
import { among, drawnFor } from './byName'
import { corpusCases, namesAlone } from './corpus'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

/** What the web offers on the view a session has open, of the workspace with that view opened. */
function webOffers(handle: number) {
  const shown = core.sessions.shown(handle)
  return placeableOffers(shown.workspace as Workspace, shown.view).map(({ id, name, kind, where }) => ({ id, name, kind, where }))
}

/** Both on the view a session has open: the first difference, if any, and what the core offered. */
function compared(handle: number): { difference?: string; offered: number } {
  const ours = core.sessions.placeable(handle)
  if ('unported' in ours) return { difference: `unported: ${ours.unported}`, offered: 0 }
  const theirs = webOffers(handle)
  const difference = canonical(ours) === canonical(theirs) && JSON.stringify(ours) === JSON.stringify(theirs) ? undefined : (firstDifference(ours, theirs) ?? 'the order of keys')
  return { ...(difference !== undefined && { difference }), offered: ours.length }
}

describe('what a view can take of the model (#119)', () => {
  it('is what the web offers, on views of the corpus drawn by each case', () => {
    const seen = new Set<string>()
    let views = 0
    let offering = 0
    let inside = 0
    for (const { file, line } of corpusCases()) {
      if (namesAlone(file)) continue
      const key = line.slice(0, line.lastIndexOf(',"event":'))
      if (seen.has(key)) continue
      seen.add(key)
      if (!among(key, 0.1)) continue
      const random = drawnFor(`offers ${key}`)
      const { workspace } = JSON.parse(line) as { workspace: Workspace }
      const handle = core.sessions.open({ base: workspace })
      if (typeof handle !== 'number') continue
      try {
        for (const view of workspace.views.filter(() => random() < 0.5)) {
          core.sessions.set(handle, { view: view.id })
          const { difference, offered } = compared(handle)
          if (difference) expect.fail(`${file}, view ${view.id}: ${difference}`)
          views++
          if (offered > 0) offering++
          if (webOffers(handle).some((offer) => offer.where !== 'Overview')) inside++
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    // About half of what ran on 2026-12-23 (OFFER_COUNTS=<file> writes it there).
    if (process.env['OFFER_COUNTS']) writeFileSync(process.env['OFFER_COUNTS'], JSON.stringify({ views, offering, inside }))
    // Measured: 1277 views, 678 offering something, 489 a box from inside another.
    expect(views).toBeGreaterThan(630)
    expect(offering, 'views that offer something').toBeGreaterThan(330)
    expect(inside, 'views that offer a box from inside another').toBeGreaterThan(240)
    expect(core.sessions.kept()).toBe(0)
  })

  it('is what the web offers by hand: ports, notes, deployments, a view not there, two boxes of one name', () => {
    const handle = core.sessions.open() as number
    const tool = (name: string, args: unknown) => {
      const said = core.sessions.tool(handle, name, args, { at: '2026-12-23T10:00:00.000Z' })
      if (!('answer' in said)) throw new Error(`${name}: ${JSON.stringify(said)}`)
      return said.answer as Record<string, unknown>
    }
    const check = (what: string) => {
      const { difference } = compared(handle)
      expect(difference, what).toBeUndefined()
    }
    try {
      const shop = tool('add_box', { name: 'Web Shop', kind: 'softwareSystem' })['id'] as string
      tool('add_box', { name: 'Remember the bank', shape: 'stickyNote' })
      tool('add_box', { name: 'Twin' })
      tool('add_box', { name: 'Twin' })
      const server = tool('add_box', { name: 'Server', kind: 'deploymentNode' })['id'] as string
      tool('open_view', { inside_box_id: shop })
      const api = tool('add_box', { name: 'API', kind: 'container' })['id'] as string
      tool('add_port', { box_id: api, name: 'Orders in' })
      tool('open_view', { inside_box_id: api })
      tool('add_box', { name: 'Orders', kind: 'component' })
      check('inside a container: its port comes with it, the shop around')
      tool('open_view', { view_id: 'landscape' })
      check('the Overview: the parts from inside, the note, both twins')
      tool('open_view', { inside_box_id: server })
      check('inside a deployment node, nothing deployed yet')
      tool('place_box', { box_id: api })
      check('inside a deployment node, the API deployed')
      core.sessions.set(handle, { view: 'nowhere' })
      check('a view that is not there: the Overview')
      const offered = core.sessions.placeable(handle)
      expect(Array.isArray(offered) && offered.filter((offer) => offer.name === 'Twin').length, 'a twin is on the Overview already').toBe(0)
    } finally {
      core.sessions.free(handle)
    }
  })
})
