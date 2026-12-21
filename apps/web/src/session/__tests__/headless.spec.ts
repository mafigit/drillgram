import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { loadLayoutEngine } from 'tidy-layout'
import type { LayoutEngine } from 'tidy-layout'
import { CARD, ROOT_VIEW_ID, applyEvent, cardSize, emptyWorkspace } from '@drillgram/model'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
import type { WorkspaceEvent } from '@drillgram/model'
import { runAgentTool } from '../../lib/agentEditor'
import { parseAgentTool } from '../../lib/agentTools'
import { memoryStore } from '../memoryStore'
import { openSession } from '../session'
import type { Platform } from '../session'
import { sessionEditor } from '../editor'

// The agent's tools on a workspace with no editor and no page (#114): a session in memory, the
// commands as plain functions of it and of what the client measures with (`Platform`).

/** Measured as the scene corpus measures (#112): no page, every card its usual size. */
const platform: Platform = {
  cardRoom: () => CARD,
  labelSize: (text) => ({ width: text.length * 7 + 12, height: 22 }),
  engine: () => undefined,
}

function headless() {
  const store = memoryStore(emptyWorkspace())
  const session = openSession(store)
  const editor = sessionEditor(session, platform)
  const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
  return { store, session, editor, call }
}

describe('a session with no editor (#114)', () => {
  it('adds a box as the editor does: on the open view, logged as the agent’s', async () => {
    const { store, call } = headless()
    const answer = await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 100, y: 60 } })
    expect(answer).toMatchObject({ name: 'Shop', kind: 'softwareSystem' })
    const shop = store.workspace.value.model.objects.find((object) => object.name === 'Shop')!
    expect(answer['id']).toBe(shop.id)
    const overview = store.workspace.value.views.find((view) => view.id === ROOT_VIEW_ID)!
    expect(overview.positions[shop.id]).toEqual({ x: 100, y: 60 })
    expect(store.history.value.log.at(-1)).toMatchObject({ by: 'agent', event: { type: 'objectAdded', view: ROOT_VIEW_ID } })
  })

  it('places a box asked for nowhere in particular on the grid, as the editor without a canvas does', async () => {
    const { store, call } = headless()
    await call('add_box', { name: 'Shop' })
    const event = store.history.value.log.at(-1)!.event as Extract<WorkspaceEvent, { type: 'objectAdded' }>
    expect(event.at).toBeUndefined()
    expect(Object.keys(store.workspace.value.views.find((view) => view.id === ROOT_VIEW_ID)!.positions)).toHaveLength(1)
  })

  it('edits, connects and reads the diagram, with the key of what is on it', async () => {
    const { call } = headless()
    const shop = (await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } }))['id'] as string
    const buyer = (await call('add_box', { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } }))['id'] as string
    expect(await call('edit_box', { box_id: shop, name: 'Bookshop', description: 'Sells books' })).toEqual({ changed: true })
    await call('add_relationship', { from: buyer, to: shop, label: 'Buys from' })
    const read = await call('read_diagram')
    expect(read['boxes']).toEqual(expect.arrayContaining([expect.objectContaining({ id: shop, name: 'Bookshop', description: 'Sells books' })]))
    expect(read['connections']).toEqual([expect.objectContaining({ from: buyer, to: shop, label: 'Buys from' })])
    expect(read['key']).toEqual(expect.arrayContaining([expect.objectContaining({ label: 'Person' }), expect.objectContaining({ label: 'Software System' })]))
  })

  it('grows a card whose new text needs more room, as the platform measures it', async () => {
    const store = memoryStore(emptyWorkspace())
    const tall = { width: CARD.width, height: CARD.height + 80 }
    const editor = sessionEditor(openSession(store), { ...platform, cardRoom: (card) => (card.description ? tall : CARD) })
    const call = async (name: string, args: Record<string, unknown>) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
    const id = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
    await call('edit_box', { box_id: id, description: 'A long text' })
    expect(cardSize(store.workspace.value.views[0]!, id)).toEqual(tall)
  })

  it('opens the view inside a box, and works there', async () => {
    const { session, call } = headless()
    const shop = (await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } }))['id'] as string
    const opened = await call('open_view', { inside_box_id: shop })
    expect(opened['view']).toMatchObject({ scope: shop })
    expect(session.viewId()).not.toBe(ROOT_VIEW_ID)
    await call('add_box', { name: 'Web app', kind: 'container', at: { x: 0, y: 0 } })
    expect((await call('read_diagram'))['boxes']).toEqual([expect.objectContaining({ name: 'Web app', parent: shop })])
  })

  it('duplicates beside the originals, clear of each other', async () => {
    const { store, call } = headless()
    const a = (await call('add_box', { name: 'A', at: { x: 0, y: 0 } }))['id'] as string
    const b = (await call('add_box', { name: 'B', at: { x: 0, y: 200 } }))['id'] as string
    await call('duplicate_boxes', { box_ids: [a, b] })
    const positions = store.workspace.value.views[0]!.positions
    const copies = Object.keys(positions).filter((id) => id !== a && id !== b)
    expect(copies).toHaveLength(2)
    for (const id of copies) expect(positions[id]!.x).toBeGreaterThan(CARD.width)
  })

  it('goes back in the history and forward again', async () => {
    const { store, call } = headless()
    await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } })
    await call('add_box', { name: 'Buyer', at: { x: 400, y: 0 } })
    expect(await call('move_history', { action: 'undo' })).toEqual({ position: 1, total: 2 })
    expect(store.workspace.value.model.objects.map((object) => object.name)).toEqual(['Shop'])
    await call('move_history', { action: 'redo' })
    expect(store.workspace.value.model.objects).toHaveLength(2)
  })

  it('exports the open view as text, from what the view draws', async () => {
    const { call } = headless()
    const shop = (await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } }))['id'] as string
    const buyer = (await call('add_box', { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } }))['id'] as string
    await call('add_relationship', { from: buyer, to: shop, label: 'Buys from' })
    const exported = await call('export_diagram', { format: 'mermaid' })
    expect(exported['text']).toContain('Buys from')
    const xmi = await call('export_diagram', { format: 'xmi' })
    // What the view draws goes with the model (#42): each card where it stands.
    expect(xmi['text']).toContain(`modelElement="${shop}"`)
  })

  it('refuses to change what a SysML part has from its definition, as the editor does (J152)', async () => {
    const read = readSysmlDiagram('part def Engine {\n    part piston : Piston;\n}\npart def Piston;\npart engine : Engine;\n')
    const store = memoryStore(applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places }))
    const editor = sessionEditor(openSession(store), platform)
    const copy = store.workspace.value.model.objects.find((object) => object.sysml?.inherited !== undefined)!
    const tool = await parseAgentTool({ name: 'edit_box', args: { box_id: copy.id, name: 'rod' } })
    await expect(runAgentTool(tool, editor, new AbortController().signal)).rejects.toThrow('has from its definition "Engine": change it there.')
    expect(store.history.value.log).toHaveLength(0)
  })

  describe('with the layout engine of the platform', () => {
    let engine: LayoutEngine
    beforeAll(async () => {
      engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
    })
    const withEngine = () => {
      const store = memoryStore(emptyWorkspace())
      const editor = sessionEditor(openSession(store), { ...platform, engine: () => engine })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      return { store, call }
    }

    it('arranges the cards of the view as one change of the agent’s, clear of each other', async () => {
      const { store, call } = withEngine()
      // All on one spot that the model moves each to the nearest free place from.
      const ids: string[] = []
      for (const name of ['Shop', 'Buyer', 'Bank', 'Stock']) ids.push((await call('add_box', { name, at: { x: 0, y: 0 } }))['id'] as string)
      await call('add_relationship', { from: ids[1], to: ids[0], label: 'Buys from' })
      await call('add_relationship', { from: ids[0], to: ids[2], label: 'Is paid through' })
      await call('add_relationship', { from: ids[0], to: ids[3], label: 'Reads' })
      const before = store.history.value.log.length
      expect(await call('arrange_diagram')).toEqual({ view_id: ROOT_VIEW_ID })
      expect(store.history.value.log).toHaveLength(before + 1)
      expect(store.history.value.log.at(-1)).toMatchObject({ by: 'agent', event: { type: 'viewArranged', view: ROOT_VIEW_ID } })
      const view = store.workspace.value.views[0]!
      const boxes = ids.map((id) => ({ ...view.positions[id]!, ...cardSize(view, id) }))
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
      }
      // The engine gives the same answer for the same diagram: a second time changes nothing.
      await call('arrange_diagram')
      expect(store.history.value.log).toHaveLength(before + 1)
    })

    it('refuses a selection of one box, and a view with one card', async () => {
      const { call } = withEngine()
      const shop = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
      await expect(call('arrange_diagram')).rejects.toThrow('Arrange needs a diagram with cards and an idle layout engine.')
      await expect(call('arrange_diagram', { box_ids: [shop] })).rejects.toThrow('Choose at least two boxes')
    })
  })
})
