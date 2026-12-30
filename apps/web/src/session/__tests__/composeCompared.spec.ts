import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, composeDrift, emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { composeCompared } from '../composeCompared'

const FILE = 'services:\n  api:\n    image: acme/api:2\n  mailer:\n    image: acme/mailer:1\n    labels: [com.drillgram.description=Sends mails]\n'
const panel = (ws: Workspace, text?: string, locked = false) => composeCompared(ws, 'Shop', { text, read: composeDrift, locked })!
/** The system "Shop", never opened, with "API" of the image of last month. */
const shop = applyEvent(addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop'), { type: 'objectAdded', view: 'inside-Shop', kind: 'container', name: 'API', details: { technology: 'acme/api:1' } })

describe('the panel that compares a box with a Docker Compose file (J100)', () => {
  it('fixes each difference by the event it offers, until the file and the model agree', () => {
    expect(panel(shop)).toEqual({ title: 'Compare with Docker Compose: Shop', lists: [] })
    const before = panel(shop, FILE)
    expect(before.lists.map((list) => [list.title, list.entries.map((entry) => [entry.says, entry.about ?? entry.technology, entry.fix?.about])])).toEqual([
      ['Not in the model', [['mailer', 'acme/mailer:1', 'Add mailer']]],
      ['Different', [['API', 'acme/api:1 in the model, acme/api:2 in the file', 'Update API']]],
    ])
    const fixed = before.lists.flatMap((list) => list.entries).reduce((ws, entry) => applyEvent(ws, entry.fix!.event), shop)
    expect(panel(fixed, FILE)).toEqual({ title: 'Compare with Docker Compose: Shop', none: 'The file and the model agree.', lists: [] })
    expect(fixed.model.objects.find((box) => box.name === 'mailer')).toMatchObject({ kind: 'container', parent: 'Shop', technology: 'acme/mailer:1', description: 'Sends mails' })
  })

  it('offers nothing to change while the workspace is locked, says what is wrong at its line, and goes with its box', () => {
    const entries = panel(shop, FILE, true).lists.flatMap((list) => list.entries)
    expect(entries).toHaveLength(2)
    expect(entries.every((entry) => !entry.fix)).toBe(true)
    expect(panel(shop, 'services:\n  web: nginx\n')).toEqual({ title: 'Compare with Docker Compose: Shop', problem: 'Line 2: The service web is no map', lists: [] })
    expect(composeCompared(shop, 'gone', { text: FILE, read: composeDrift, locked: false })).toBeNull()
  })
})
