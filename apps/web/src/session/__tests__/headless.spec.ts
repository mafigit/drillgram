import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { loadLayoutEngine } from 'tidy-layout'
import type { ArrangeRequest, LayoutEngine } from 'tidy-layout'
import { CARD, CARD_GAP, ROOT_VIEW_ID, applyEvent, cardSize, emptyWorkspace } from '@drillgram/model'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
import type { WorkspaceEvent } from '@drillgram/model'
import { answerPlantUml } from '../../lib/reading/plantuml'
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

  it('adds a box with the icon a shape of a cloud\'s library starts with, and makes a box one (J76, J122)', async () => {
    const { store, call } = headless()
    const said = (name: string) => store.workspace.value.model.objects.find((object) => object.name === name)
    await call('add_box', { name: 'Orders', shape: 'icon', icons: ['aws-aws-lambda'] })
    expect(said('Orders')).toMatchObject({ kind: 'box', shape: 'icon', icons: ['aws-aws-lambda'] })
    const files = (await call('add_box', { name: 'Files' }))['id'] as string
    expect(await call('change_box_kind', { box_id: files, kind: 'box', shape: 'icon', icon: 'aws-aws-lambda' })).toMatchObject({ id: files, shape: 'icon', icon: 'aws-aws-lambda', dropped: [] })
    // The same outline with another icon is another kind; with the same one it is that already.
    await call('change_box_kind', { box_id: files, kind: 'box', shape: 'icon', icon: 'postgresql' })
    expect(said('Files')).toMatchObject({ shape: 'icon', icons: ['postgresql'] })
    await expect(call('change_box_kind', { box_id: files, kind: 'box', shape: 'icon', icon: 'postgresql' })).rejects.toThrow('already')
    // An icon nobody has, and a custom one the workspace does not hold: nothing changes.
    const before = store.workspace.value
    for (const icon of ['nope', 'constructor']) {
      await expect(call('add_box', { name: 'No', icons: [icon] })).rejects.toThrow('Unknown icon. Use search_icons to find its name.')
      await expect(call('change_box_kind', { box_id: files, kind: 'box', shape: 'icon', icon })).rejects.toThrow('Unknown icon. Use search_icons to find its name.')
    }
    await expect(call('add_box', { name: 'No', icons: ['acme:vault'] })).rejects.toThrow('This workspace holds no icon acme:vault. set_box_icons brings one in from a library.')
    expect(store.workspace.value).toBe(before)
  })

  it('reads of the history what is asked for, and has no other change put in words', async () => {
    const asked: number[][] = []
    const store = memoryStore(emptyWorkspace())
    const { words } = store
    store.words = (from, to) => (asked.push([from, to]), words(from, to))
    const editor = sessionEditor(openSession(store), platform)
    const call = async (name: string, args: Record<string, unknown>) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
    for (const name of ['Shop', 'Bank', 'Mail', 'Till']) await call('add_box', { name, kind: 'softwareSystem' })
    const read = await call('read_history', { after: 1, limit: 2 })
    expect(read).toMatchObject({
      position: 4,
      total: 4,
      entries: [
        { position: 2, text: 'Added software system "Bank"' },
        { position: 3, text: 'Added software system "Mail"' },
      ],
    })
    expect(asked).toEqual([[1, 3]])
    expect(await call('read_history', { after: 3, limit: 50 })).toMatchObject({ entries: [{ position: 4, text: 'Added software system "Till"' }] })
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

  it('goes back to the view of the change undone, which the state it goes to does not have', async () => {
    const { store, session, call } = headless()
    const shop = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
    await call('open_view', { inside_box_id: shop })
    await call('add_box', { name: 'Till', at: { x: 40, y: 40 } })
    await call('open_view', { view_id: ROOT_VIEW_ID })
    await call('move_history', { action: 'undo' })
    expect(store.workspace.value.views.map((view) => view.id)).toEqual([ROOT_VIEW_ID])
    expect(session.viewId()).toBe(`inside-${shop}`)
  })

  it('checks a view that nobody opened yet, and says which one is not there', async () => {
    const { store, call } = headless()
    await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } })
    expect(await call('check_diagram', { view_id: 'inside-Shop' })).toMatchObject({ hints: [] })
    expect(store.workspace.value.views).toHaveLength(1)
    await expect(call('check_diagram', { view_id: 'inside-Nobody' })).rejects.toThrow('That view is not in this workspace.')
  })

  it('ignores a hint where it is and switches a rule set, as the panel of the hints does, and says what is left', async () => {
    const { store, call } = headless()
    const clerk = (await call('add_box', { name: 'Clerk', uml: { metaclass: 'Actor' }, at: { x: 0, y: 0 } }))['id'] as string
    const boss = (await call('add_box', { name: 'Boss', uml: { metaclass: 'Actor' }, at: { x: 400, y: 0 } }))['id'] as string
    const { hints } = (await call('check_diagram')) as { hints: { box_id: string }[] }
    expect(hints.map((hint) => hint.box_id)).toEqual([clerk, boss])
    const uml = (on: boolean) => [{ id: 'uml', name: 'UML', on }]
    expect(await call('ignore_hint', { rule: 'uml.actor-association', box_id: clerk })).toEqual({ rule_sets: uml(true), hints: [hints[1]] })
    expect(store.history.value.log.at(-1)).toMatchObject({ by: 'agent', event: { type: 'hintIgnored', hint: `uml.actor-association:object:${clerk}` } })
    expect(await call('switch_hints', { rule_set: 'uml', on: false })).toEqual({ rule_sets: uml(false), hints: [] })
    // Off, or ignored already: there is no such hint, and nothing is logged.
    const { length } = store.history.value.log
    await expect(call('ignore_hint', { rule: 'uml.actor-association', box_id: boss })).rejects.toThrow('There is no such hint now: check_diagram lists them, each with the view_id to give where it has one.')
    expect(await call('switch_hints', { rule_set: 'uml', on: false })).toEqual({ rule_sets: uml(false), hints: [] })
    await expect(call('switch_hints', { rule_set: 'c4', on: false })).rejects.toThrow('This workspace uses no rule set c4: check_diagram lists those it uses.')
    expect(store.history.value.log).toHaveLength(length)
    expect(await call('switch_hints', { rule_set: 'uml', on: true })).toEqual({ rule_sets: uml(true), hints: [hints[1]] })
    // Only an undo brings an ignored one back.
    await call('move_history', { action: 'go_to', position: 2 })
    expect(await call('check_diagram')).toEqual({ rule_sets: uml(true), hints })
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

  it('says how large every box is: the usual size once, and those of others by themselves (J201)', async () => {
    const { call } = headless()
    const shop = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
    await call('add_box', { name: 'Buyer', at: { x: 400, y: 0 } })
    expect(await call('read_diagram')).toMatchObject({ usual_size: CARD, sizes: {} })
    await call('resize_box', { box_id: shop, width: 300, height: 160 })
    expect(await call('read_diagram')).toMatchObject({ usual_size: CARD, sizes: { [shop]: { width: 300, height: 160 } } })
  })

  describe('a part of the open view as a picture (J201)', () => {
    async function shopAndBuyer() {
      const { call, ...rest } = headless()
      const add = async (name: string, x: number) => (await call('add_box', { name, kind: 'softwareSystem', at: { x, y: 0 } }))['id'] as string
      const ids = { shop: await add('Shop', 0), api: await add('Shop API', 400), buyer: await add('Buyer', 800) }
      return { ...rest, call, ids, svg: (part: object) => call('export_diagram', { format: 'svg', ...part }) }
    }

    it('is an area to the pixel, or boxes by name or id with a little room, and says what all of the diagram takes', async () => {
      const { svg, ids } = await shopAndBuyer()
      const diagram_area = { x: -24, y: -24, width: 1068, height: 168 }
      expect(await svg({ area: { x: 0, y: 0, ...CARD } })).toMatchObject({ area: { x: 0, y: 0, ...CARD }, diagram_area, text: expect.stringContaining('viewBox="0 0 220 120"') })
      expect(await svg({ boxes: ['shop'] })).toMatchObject({ area: { x: -24, y: -24, width: 292, height: 168 }, diagram_area })
      expect(await svg({ boxes: [ids.api, 'buy'] })).toMatchObject({ area: { x: 352, y: -24, width: 692, height: 168 } })
      // The whole: its title and its key as well.
      const whole = await svg({})
      expect(whole).toMatchObject({ area: { x: -32, y: -76, width: 1084 }, diagram_area })
      expect(whole['text']).toContain('KEY')
      expect((await svg({ boxes: ['shop'] }))['text']).not.toContain('KEY')
    })

    it('is of the frame too, by the name of the box the view is inside', async () => {
      const { call, svg, ids } = await shopAndBuyer()
      await call('open_view', { inside_box_id: ids.shop })
      await call('add_box', { name: 'Web', kind: 'container', at: { x: 0, y: 0 } })
      const { area, diagram_area } = (await svg({ boxes: ['Shop'] })) as { area: unknown; diagram_area: unknown }
      expect(area).toEqual(diagram_area)
      await expect(svg({ boxes: ['Buyer'] })).rejects.toThrow('"Buyer" is not on this view. find_usages says which views a box is on: open one of those.')
    })

    it('is refused in words where it is not to be told what is meant', async () => {
      const { call, svg, ids } = await shopAndBuyer()
      await expect(svg({ boxes: ['sho', 'Buyer'] })).rejects.toThrow(`2 boxes on this view fit "sho". Ask for the one you mean by its ID:\n- "Shop" (softwareSystem): ${ids.shop}\n- "Shop API" (softwareSystem): ${ids.api}`)
      await expect(svg({ boxes: ['Mailer'] })).rejects.toThrow('No box on this view fits "Mailer". read_diagram lists them.')
      await expect(svg({ boxes: ['Shop'], area: { x: 0, y: 0, width: 1, height: 1 } })).rejects.toThrow('Supply either boxes or an area, not both.')
      await expect(svg({ area: { x: 0, y: 0, width: 0, height: 10 } })).rejects.toThrow('area.width: Too small')
      await expect(svg({ area: { x: 2000, y: 0, width: 10, height: 10 } })).rejects.toThrow('This area is outside of the diagram, which takes x -24, y -24, width 1068, height 168.')
      await expect(call('export_diagram', { format: 'mermaid', boxes: ['Shop'] })).rejects.toThrow('Only a picture shows a part of the diagram: ask for png or svg, or leave out boxes and area.')
    })
  })

  it('waits with a picture and with XMI until the lines are laid, not with other text', async () => {
    const lines: ((here: boolean) => void)[] = []
    const editor = sessionEditor(openSession(memoryStore(emptyWorkspace())), { ...platform, linesLaid: () => new Promise<boolean>((resolve) => lines.push(resolve)) })
    const exported: string[] = []
    const call = async (format: string) => {
      const answer = await runAgentTool(await parseAgentTool({ name: 'export_diagram', args: { format } }), editor, new AbortController().signal)
      exported.push(answer['format'] as string)
    }
    await call('mermaid')
    expect([lines.length, exported]).toEqual([0, ['mermaid']])
    const xmi = call('xmi')
    await vi.waitFor(() => expect(lines).toHaveLength(1))
    expect(exported).toEqual(['mermaid'])
    lines[0]!(true)
    await xmi
    expect(exported).toEqual(['mermaid', 'xmi'])
    const svg = call('svg')
    await vi.waitFor(() => expect(lines).toHaveLength(2))
    lines[1]!(false)
    await expect(svg).rejects.toThrow('Another view was opened while the lines of this one were being laid. Export it again.')
  })

  it('stops waiting for the lines when the call is given up, and exports nothing', async () => {
    const lines: ((here: boolean) => void)[] = []
    let drawn = 0
    const editor = sessionEditor(openSession(memoryStore(emptyWorkspace())), { ...platform, linesLaid: () => new Promise<boolean>((resolve) => lines.push(resolve)) })
    const scene = editor.exportScene
    editor.exportScene = () => (drawn++, scene())
    const svg = await parseAgentTool({ name: 'export_diagram', args: { format: 'svg' } })
    const call = new AbortController()
    const exported = runAgentTool(svg, editor, call.signal)
    await vi.waitFor(() => expect(lines).toHaveLength(1))
    call.abort(new Error('The agent gave up'))
    // The lines are not there yet, and need not come.
    await expect(exported).rejects.toThrow('The agent gave up')
    lines[0]!(true)
    // The next call waits for itself, and is not held up by the one before.
    const next = runAgentTool(svg, editor, new AbortController().signal)
    await vi.waitFor(() => expect(lines).toHaveLength(2))
    lines[1]!(true)
    expect((await next)['text']).toContain('<svg')
    expect(drawn).toBe(1)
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

  describe('importing another tool’s file, read in place (#114)', () => {
    const named = (store: ReturnType<typeof memoryStore>) => store.workspace.value.model.objects.map((object) => object.name).sort()
    const importedOnce = (store: ReturnType<typeof memoryStore>) => {
      expect(store.history.value.log).toHaveLength(1)
      expect(store.history.value.log[0]).toMatchObject({ by: 'agent', event: { type: 'diagramImported', view: ROOT_VIEW_ID } })
    }

    it('brings PlantUML onto the open view as one change of the agent’s, and says what came', async () => {
      const { store, call } = headless()
      const answer = await call('import_diagram', { format: 'plantuml', text: '@startuml\ncomponent Shop\ncomponent Bank\nShop --> Bank : pays\n@enduml\n' })
      expect(answer).toMatchObject({ view_id: ROOT_VIEW_ID, report: expect.stringContaining('2') })
      importedOnce(store)
      expect(named(store)).toEqual(['Bank', 'Shop'])
      expect(store.workspace.value.model.connections).toEqual([expect.objectContaining({ label: 'pays' })])
    })

    it('says where PlantUML does not read in the words the page’s worker says, and changes nothing', async () => {
      const { store, call } = headless()
      const text = '@startuml\ncomponent Shop\nShop --> \n@enduml\n'
      const said = answerPlantUml(text)
      expect('error' in said && said.error).toMatch(/^Line \d+: /)
      await expect(call('import_diagram', { format: 'plantuml', text })).rejects.toThrow('error' in said ? said.error : 'read')
      expect(store.history.value.log).toHaveLength(0)
    })

    it('brings a draw.io diagram at its places, as large as it draws its boxes', async () => {
      const { store, call } = headless()
      const vertex = (id: string, value: string, x: number) => `<mxCell id="${id}" value="${value}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="40" width="${CARD.width + 40}" height="${CARD.height + 20}" as="geometry"/></mxCell>`
      const text = `<mxfile host="app.diagrams.net"><diagram id="p" name="Page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${vertex('a', 'Shop', 40)}${vertex('b', 'Bank', 400)}</root></mxGraphModel></diagram></mxfile>`
      const answer = await call('import_diagram', { format: 'drawio', text })
      expect(answer['view_id']).toBe(ROOT_VIEW_ID)
      expect(typeof answer['report']).toBe('string')
      importedOnce(store)
      expect(named(store)).toEqual(['Bank', 'Shop'])
      const view = store.workspace.value.views[0]!
      const [shop, bank] = ['Shop', 'Bank'].map((name) => store.workspace.value.model.objects.find((object) => object.name === name)!.id)
      expect(cardSize(view, shop!)).toEqual({ width: CARD.width + 40, height: CARD.height + 20 })
      expect(view.positions[bank!]!.x - view.positions[shop!]!.x).toBe(360)
    })

    it('brings an Excalidraw drawing as it is drawn', async () => {
      const { store, call } = headless()
      const element = (id: string, type: string, x: number, more: Record<string, unknown> = {}) => ({ id, type, x, y: 0, width: 160, height: 80, strokeColor: '#1e1e1e', backgroundColor: 'transparent', strokeStyle: 'solid', frameId: null, ...more })
      const text = JSON.stringify({
        type: 'excalidraw',
        version: 2,
        source: 'https://excalidraw.com',
        elements: [element('r1', 'rectangle', 0), element('t1', 'text', 20, { text: 'Shop', containerId: 'r1', width: 40, height: 25 }), element('r2', 'rectangle', 300), element('t2', 'text', 320, { text: 'Bank', containerId: 'r2', width: 40, height: 25 })],
        appState: {},
        files: {},
      })
      const answer = await call('import_diagram', { format: 'excalidraw', text })
      expect(typeof answer['report']).toBe('string')
      importedOnce(store)
      expect(store.history.value.log[0]!.event).toMatchObject({ asDrawn: true })
      expect(named(store)).toEqual(['Bank', 'Shop'])
    })

    it('brings XMI another session wrote, at the places it gives', async () => {
      const from = headless()
      await from.call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } })
      await from.call('add_box', { name: 'Bank', kind: 'softwareSystem', at: { x: 400, y: 0 } })
      const xmi = (await from.call('export_diagram', { format: 'xmi' }))['text'] as string
      const { store, call } = headless()
      const answer = await call('import_diagram', { format: 'xmi', text: xmi })
      expect(typeof answer['report']).toBe('string')
      importedOnce(store)
      expect(named(store)).toEqual(['Bank', 'Shop'])
    })

    it('opens a sequence diagram of its own for a sequence brought onto the Overview (#42)', async () => {
      const { store, session, call } = headless()
      const answer = await call('import_diagram', { format: 'mermaid', text: 'sequenceDiagram\n  Alice->>Bob: Hello\n' })
      expect(answer['view_id']).not.toBe(ROOT_VIEW_ID)
      expect(session.viewId()).toBe(answer['view_id'])
      expect(store.workspace.value.views.find((view) => view.id === answer['view_id'])?.interaction).toBeDefined()
    })

    it('brings SysML v2 text, each package’s members on the view inside it, and names the boxes it made', async () => {
      const { store, call } = headless()
      const answer = await call('import_sysml', { text: 'package Car {\n    part def Engine;\n    part engine : Engine;\n}\n' })
      importedOnce(store)
      const boxes = answer['boxes'] as { id: string; name: string }[]
      expect(boxes.map((box) => box.name).sort()).toEqual(['Car', 'Engine', 'engine'])
      expect(answer['kept']).toBe(0)
      const car = boxes.find((box) => box.name === 'Car')!
      expect(Object.keys(store.workspace.value.views[0]!.positions)).toEqual([car.id])
    })

    // A box may be named as what every object of JavaScript has (`toString`): places asked with its
    // id then found a function, and it stood at NaN (#119).
    it.each<[string, (name: string) => Record<string, unknown>]>([
      ['mermaid', (name) => ({ text: `flowchart LR\n  a[A] --> ${name}\n  ${name} --> b\n` })],
      ['mermaid', (name) => ({ text: `flowchart LR\n  subgraph ${name}\n  a --> b\n  end\n  ${name} --> c\n` })],
      ['d2', (name) => ({ text: `a -> ${name}: {class: ${name}}\n${name}.${name} -> ${name}.b\n` })],
      ['plantuml', (name) => ({ text: `@startuml\ncomponent ${name} {\n  port p\n}\ncomponent a <<${name}>>\na --> ${name}\nnote right of ${name} : x\n@enduml\n` })],
      ['drawio', (name) => ({ text: `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${['a', name].map((id, n) => `<mxCell id="${id}" value="${id}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="${n * 400}" y="40" width="320" height="200" as="geometry"/></mxCell>`).join('')}</root></mxGraphModel>` })],
      ['excalidraw', (name) => ({ text: JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: name, type: 'rectangle', x: 0, y: 0, width: 300, height: 200 }, { id: 't', type: 'text', text: 'Shop', containerId: name, x: 9, y: 9, width: 40, height: 25 }, { id: 'b', type: 'ellipse', x: 500, y: 0, width: 300, height: 200 }], files: {} }) })],
      [
        'xmi',
        (name) => ({
          text: `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20161101" xmlns:umldi="http://www.omg.org/spec/UML/20161101/UMLDI"><uml:Model xmi:type="uml:Model" xmi:id="m" name="M"><packagedElement xmi:type="uml:Class" xmi:id="${name}" name="A"/><packagedElement xmi:type="uml:Class" xmi:id="b" name="B"/><packagedElement xmi:type="uml:Class" xmi:id="c" name="C"/></uml:Model><umldi:UMLClassDiagram><ownedElement xmi:type="umldi:UMLShape" modelElement="${name}"><bounds x="1" y="2" width="300" height="200"/></ownedElement><ownedElement xmi:type="umldi:UMLShape" modelElement="b"><bounds x="700" y="2" width="300" height="200"/></ownedElement></umldi:UMLClassDiagram></xmi:XMI>`,
        }),
      ],
      ['sysml', (name) => ({ text: `package ${name} {\n    part ${name} {\n        port p;\n    }\n}\n` })],
    ])('brings a box in %s that is named as what every object has, as any other', async (format, args) => {
      const bring = async (name: string) => {
        const { store, call } = headless()
        const answer = format === 'sysml' ? await call('import_sysml', args(name)) : await call('import_diagram', { format, ...args(name) })
        for (const view of store.workspace.value.views) {
          for (const { x, y } of Object.values(view.positions)) expect(Number.isFinite(x) && Number.isFinite(y), name).toBe(true)
        }
        return JSON.stringify([answer, store.workspace.value])
      }
      for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
        // No box gets the id `__proto__`: it is `__proto__2`, and the one after it `__proto__3`.
        const other = `${name.replaceAll('__', '').slice(0, -1)}q`
        const numbered = (await bring(name)).replace(/__proto__(\d+)/g, (_, nth: string) => (nth === '2' ? '__proto__' : `__proto__${Number(nth) - 1}`))
        const twin = await bring(name.startsWith('__') ? `__${other}__` : other)
        expect(numbered).toBe(twin.replaceAll(other, name.replaceAll('__', '')))
      }
    })
  })

  describe('on a view that opening completes (#119)', () => {
    /** A session on the view inside a shop that its buyer and its bank come onto as it is opened: the workspace as stored does not have them there yet. */
    const inside = async (more: Partial<Platform> = {}) => {
      const store = memoryStore(emptyWorkspace())
      const session = openSession(store)
      const editor = sessionEditor(session, { ...platform, ...more })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      const shop = (await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } }))['id'] as string
      const buyer = (await call('add_box', { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } }))['id'] as string
      const bank = (await call('add_box', { name: 'Bank', kind: 'softwareSystem', at: { x: 0, y: 400 } }))['id'] as string
      await call('add_relationship', { from: buyer, to: shop, label: 'Buys' })
      await call('add_relationship', { from: shop, to: bank, label: 'Pays' })
      const { view } = await call('open_view', { inside_box_id: shop })
      const viewId = (view as { id: string }).id
      expect(store.workspace.value.views.find((one) => one.id === viewId)?.positions[buyer]).toBeUndefined()
      return { store, call, viewId, shop, buyer, bank }
    }

    it('brings a diagram there, beside what opening placed', async () => {
      const { store, call, viewId, buyer, bank } = await inside()
      expect(await call('import_diagram', { format: 'mermaid', text: 'flowchart LR\n  A --> B\n' })).toMatchObject({ view_id: viewId })
      const on = Object.keys(store.workspace.value.views.find((view) => view.id === viewId)!.positions)
      expect(on).toHaveLength(4)
      expect(on).toEqual(expect.arrayContaining([buyer, bank]))
    })

    it('brings SysML v2 text, sets an icon and arranges there too', async () => {
      const engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
      const sysml = await inside()
      expect((await sysml.call('import_sysml', { text: 'part wheel;' }))['boxes']).toEqual([expect.objectContaining({ name: 'wheel' })])
      const icons = await inside()
      expect(await icons.call('set_box_icons', { box_id: icons.shop, icons: ['postgresql'] })).toEqual({ changed: true })
      const arranged = await inside({ engine: () => engine })
      expect(await arranged.call('arrange_diagram')).toEqual({ view_id: arranged.viewId })
    })

    it('still says that the diagram changed when it did while the file was laid out', async () => {
      const engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
      const { store, call, viewId } = await inside({
        engine: () => engine,
        arrange: async (request) => {
          await store.dispatchSaved({ type: 'objectAdded', view: viewId, kind: 'container', name: 'Meanwhile' })
          return engine.arrange(request)
        },
      })
      await expect(call('import_diagram', { format: 'mermaid', text: 'flowchart LR\n  A --> B\n' })).rejects.toThrow('The diagram changed meanwhile. Import it again.')
      expect(store.workspace.value.model.objects.map((object) => object.name).sort()).toEqual(['Bank', 'Buyer', 'Meanwhile', 'Shop'])
    })
  })

  describe('with the layout engine of the platform', () => {
    let engine: LayoutEngine
    beforeAll(async () => {
      engine = await loadLayoutEngine(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/layout/pkg/tidy_layout.wasm')))
    })
    const withEngine = () => {
      const store = memoryStore(emptyWorkspace())
      const session = openSession(store)
      const editor = sessionEditor(session, { ...platform, engine: () => engine })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      return { store, session, call }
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

    // A drawing's cards keep the sizes they have there (J180, J182). The engine moves cards by whole
    // pixels, and takes two for too near each other that stand off by less for it.
    it('arranges cards whose sizes are parts of a pixel, each as large as it was', async () => {
      const store = memoryStore(emptyWorkspace())
      const asked: number[][] = []
      const arrange = async (request: ArrangeRequest) => {
        asked.push(request.cards.flatMap(({ width, height }) => [width, height]))
        return engine.arrange(request)
      }
      const editor = sessionEditor(openSession(store), { ...platform, engine: () => engine, arrange })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      const sizes = [[222.4287, 138.7948], [221.1071, 158.2251], [230.5, 149]] as const
      const boxes = sizes.map(([width, height], at) => `<mxCell id="b${at}" value="Box ${at}" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="${at * 90}" y="${at * 170}" width="${width}" height="${height}" as="geometry"/></mxCell>`)
      const text = `<mxfile><diagram id="p" name="Page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${boxes.join('')}</root></mxGraphModel></diagram></mxfile>`
      await call('import_diagram', { format: 'drawio', text })
      const cards = () => {
        const view = store.workspace.value.views[0]!
        return ['Box 0', 'Box 1', 'Box 2'].map((name) => store.workspace.value.model.objects.find((object) => object.name === name)!.id).map((id) => ({ ...view.positions[id]!, ...cardSize(view, id) }))
      }
      expect(await call('arrange_diagram')).toEqual({ view_id: ROOT_VIEW_ID })
      expect(store.history.value.log.at(-1)).toMatchObject({ event: { type: 'viewArranged' } })
      expect(cards().map(({ width, height }) => [width, height])).toEqual(sizes)
      for (const [i, a] of cards().entries()) {
        for (const b of cards().slice(i + 1)) expect(Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height)).toBeGreaterThanOrEqual(CARD_GAP)
      }
      // A second time changes nothing.
      const changes = store.history.value.log.length
      await call('arrange_diagram')
      expect(store.history.value.log).toHaveLength(changes)
      asked.pop()
      // Given the engine as large as the next half pixel; what is on one is asked as it is.
      expect(asked).toEqual([[222.5, 139, 221.5, 158.5, 230.5, 149]])
    })

    it('arranges a part and what stands in it, each part staying in its owner', async () => {
      const { store, session, call } = withEngine()
      const text = `part def Rig {
    part tank { out port fuelOut; }
    part powertrain {
        part engine { in port inlet; out port shaft; }
        part gearbox { in port input; }
        connect engine.shaft to gearbox.input;
    }
    part wheels;
    connect tank.fuelOut to powertrain.engine.inlet;
    connect powertrain.gearbox to wheels;
}
`
      await call('import_sysml', { text })
      const idOf = (name: string) => store.workspace.value.model.objects.find((object) => object.name === name)!.id
      await call('open_view', { inside_box_id: idOf('Rig') })
      const view_id = session.viewId()
      await call('set_view_notation', { notation: 'sysmlInterconnection' })
      await call('place_box', { box_id: idOf('engine') })
      await call('place_box', { box_id: idOf('gearbox') })
      const boxes = () => {
        const view = store.workspace.value.views.find((one) => one.id === view_id)!
        return Object.fromEntries(['tank', 'powertrain', 'engine', 'gearbox', 'wheels'].map((name) => [name, { ...view.positions[idOf(name)]!, ...cardSize(view, idOf(name)) }]))
      }
      const [before, log] = [boxes(), store.history.value.log.length]
      await call('arrange_diagram')
      expect(store.history.value.log).toHaveLength(log + 1)
      const after = boxes()
      expect(after).not.toEqual(before)
      const within = (inner: (typeof after)[string], outer: (typeof after)[string]) =>
        inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height
      for (const part of ['engine', 'gearbox']) expect(within(after[part]!, after['powertrain']!), part).toBe(true)
      for (const other of ['tank', 'wheels']) expect(within(after[other]!, after['powertrain']!), other).toBe(false)
      // As the engine lays it out: a second time changes nothing.
      await call('arrange_diagram')
      expect(store.history.value.log).toHaveLength(log + 1)
    })

    it('says so when the diagram did change while it was arranged, or another view was opened', async () => {
      const store = memoryStore(emptyWorkspace())
      const session = openSession(store)
      let meanwhile = async () => {}
      const editor = sessionEditor(session, { ...platform, engine: () => engine, arrange: async (request) => (await meanwhile(), engine.arrange(request)) })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, new AbortController().signal)
      const shop = (await call('add_box', { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } }))['id'] as string
      const buyer = (await call('add_box', { name: 'Buyer', kind: 'person', at: { x: 900, y: 700 } }))['id'] as string
      await call('add_relationship', { from: buyer, to: shop, label: 'Buys from' })
      meanwhile = async () => store.dispatch({ type: 'objectRenamed', object: shop, name: 'Bookshop' })
      await expect(call('arrange_diagram')).rejects.toThrow('The diagram changed while it was arranged. Try again.')
      meanwhile = () => session.navigate(`inside-${shop}`)
      await expect(call('arrange_diagram')).rejects.toThrow('The diagram changed while it was arranged. Try again.')
      expect(store.history.value.log.some((entry) => entry.event.type === 'viewArranged')).toBe(false)
    })

    // The cards inside, the frame among its siblings, the box around among the rest: a stage each.
    it('ends in whichever stage of the engine an Arrange is given up, and changes nothing', async () => {
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const store = memoryStore(emptyWorkspace())
      const session = openSession(store)
      let given = new AbortController()
      let [asked, giveUpAt] = [0, 0]
      const editor = sessionEditor(session, {
        ...platform,
        engine: () => engine,
        arrange: async (request, signal) => {
          if (++asked !== giveUpAt) return engine.arrange(request)
          given.abort(new Error('Given up'))
          signal!.throwIfAborted()
          return engine.arrange(request)
        },
      })
      const call = async (name: string, args: Record<string, unknown> = {}) => runAgentTool(await parseAgentTool({ name, args }), editor, given.signal)
      const box = async (name: string, kind: string) => (await call('add_box', { name, kind }))['id'] as string
      const uses = (from: string, to: string) => call('add_relationship', { from, to, label: 'Uses' })
      const [buyer, shop] = [await box('Buyer', 'person'), await box('Shop', 'softwareSystem')]
      await uses(buyer, shop)
      await call('open_view', { inside_box_id: shop })
      const [web, api] = [await box('Web', 'container'), await box('API', 'container')]
      await uses(web, api)
      await uses(buyer, web)
      await call('open_view', { inside_box_id: web })
      await uses(await box('List', 'component'), await box('Cart', 'component'))
      const was = store.workspace.value
      for (giveUpAt of [1, 2, 3]) {
        asked = 0
        given = new AbortController()
        await expect(call('arrange_diagram')).rejects.toThrow('Given up')
        expect(asked).toBe(giveUpAt)
        expect(store.workspace.value).toBe(was)
      }
      // Not told as a failure of the engine, after which the cards outside would stay.
      expect(warned).not.toHaveBeenCalled()
      ;[asked, giveUpAt, given] = [0, 0, new AbortController()]
      await call('arrange_diagram')
      expect(asked).toBe(3)
      expect(store.workspace.value).not.toBe(was)
      warned.mockRestore()
    })

    it('ends an import that is given up while the engine lays it out: nothing comes in', async () => {
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      for (const [name, args] of [
        ['import_diagram', { format: 'mermaid', text: 'flowchart LR\n  A --> B\n' }],
        ['import_sysml', { text: 'part car { part engine; part gearbox; connect engine to gearbox; }' }],
      ] as const) {
        const store = memoryStore(emptyWorkspace())
        const given = new AbortController()
        const asked = vi.fn()
        const editor = sessionEditor(openSession(store), {
          ...platform,
          engine: () => engine,
          arrange: async (request, signal) => {
            asked()
            given.abort(new Error('Given up'))
            signal!.throwIfAborted()
            return engine.arrange(request)
          },
        })
        await expect(runAgentTool(await parseAgentTool({ name, args }), editor, given.signal)).rejects.toThrow('Given up')
        expect(asked).toHaveBeenCalledTimes(1)
        expect(store.history.value.log).toHaveLength(0)
      }
      expect(warned).not.toHaveBeenCalled()
      warned.mockRestore()
    })

    it('lays out a flowchart it imports with the engine, right of what is there and clear of it', async () => {
      const { store, call } = withEngine()
      const shop = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
      await call('import_diagram', { format: 'mermaid', text: 'flowchart LR\n  A[Order] --> B[Pay]\n  A --> C[Ship]\n  B --> D[Done]\n  C --> D\n' })
      expect(store.history.value.log.at(-1)).toMatchObject({ by: 'agent', event: { type: 'diagramImported' } })
      const view = store.workspace.value.views[0]!
      const ids = Object.keys(view.positions)
      expect(ids).toHaveLength(5)
      const boxes = ids.map((id) => ({ id, ...view.positions[id]!, ...cardSize(view, id) }))
      for (const [i, a] of boxes.entries()) {
        for (const b of boxes.slice(i + 1)) expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
      }
      const right = view.positions[shop]!.x + cardSize(view, shop).width
      for (const box of boxes.filter((box) => box.id !== shop)) expect(box.x).toBeGreaterThan(right)
      // Laid out by the engine, not in the row the import falls back to: Pay and Ship one above the other.
      const at = (name: string) => view.positions[store.workspace.value.model.objects.find((object) => object.name === name)!.id]!
      expect(at('Pay').x).toBe(at('Ship').x)
      expect(at('Pay').y).not.toBe(at('Ship').y)
    })

    it('refuses a selection of one box, and a view with one card', async () => {
      const { call } = withEngine()
      const shop = (await call('add_box', { name: 'Shop', at: { x: 0, y: 0 } }))['id'] as string
      await expect(call('arrange_diagram')).rejects.toThrow('Arrange needs a diagram with cards and an idle layout engine.')
      await expect(call('arrange_diagram', { box_ids: [shop] })).rejects.toThrow('Choose at least two boxes')
    })
  })
})
