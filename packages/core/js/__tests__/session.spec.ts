// The session and its commands in the core (#119, stage 2.6 of #105) against the reference:
// apps/web's `sessionEditor` over `memoryStore` (#114), the agent's tools run by `runAgentTool`.
// A session is a history, the open view, the reader's lens, notes hidden and locked; the tools
// answer on it in the reference's words, byte for byte. The reference is measured with the core's
// own widths (coreMeasure.ts), so that what depends on the size of text compares exactly.
//
// The check: sequences of tool calls, from the corpus's chains of changes made into histories and
// seeded at random by family, run on a session in the core and on the reference; after each call
// the answer, the workspace, the history's place and the open view compared, every family above a
// floor. Then each tool by hand at least once, with its refusals, and the ratchet of the tools the
// core cannot run yet (sessionNotPorted.json), which only shrinks.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { beforeAll, describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, record, startHistory, goTo, viewTitle } from '@drillgram/model'
import type { History, Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { runAgentTool } from '../../../../apps/web/src/lib/agentEditor'
import { agentTools, parseAgentTool } from '../../../../apps/web/src/lib/agentTools'
import { memoryStore } from '../../../../apps/web/src/session/memoryStore'
import { sessionEditor } from '../../../../apps/web/src/session/editor'
import type { Platform, Session } from '../../../../apps/web/src/session/session'
import type { TagLens } from '../../../../apps/web/src/scene/reader'
import { LABEL_FONT, labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { svgOf as listSvg } from '../../../../apps/web/src/export/svg'
import { facesUsed, parseFaces } from '../../../../apps/web/src/export/fonts'
import { fileName } from '../../../../apps/web/src/export/download'
import { canonical, firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { ClientMeasure, Core, SessionPlatform, SessionState, ToolAnswer } from '../index'
import { clientCounting, coreMeasured, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'
import { corpusCases } from './corpus'
import sessionNotPorted from './sessionNotPorted.json'

let core: Core
let measured: CoreMeasured
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

/** The clock of every change a tool makes, in both. */
const AT = '2026-12-21T12:00:00.000Z'

/** The faces of the page's fonts (#118), each file given a short stand-in for its `data:` URL. */
const PAGE_FACES = parseFaces(readFileSync(new URL('../../../../apps/web/src/assets/fonts/fonts.css', import.meta.url), 'utf8'))
const faceUrl = (file: string) => `data:font/woff2;base64,${file}`
const FACES: SessionPlatform['faces'] = PAGE_FACES.map(({ family, name, weight, range, file }) => ({ family, name, weight, range, url: faceUrl(file) }))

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

/** What a tool said: its answer, or the words it threw; the core may also say it does not run it yet. */
type Said = { answer: unknown } | { refused: string } | { unported: string }

/** What the client has and the reference's platform gets too: icon titles and pictures. */
interface Given {
  iconTitles: Record<string, string>
  icons: Record<string, string>
}

/**
 * The reference: a session over a store in memory, its lens, notes and lock settable as the
 * editor's are, measured with the core's widths (a label as labelSize.ts boxes it).
 */
class Reference {
  readonly store: ReturnType<typeof memoryStore>
  view = ROOT_VIEW_ID
  lens: TagLens = { focus: [], hidden: [] }
  notesHidden = false
  locked = false
  given: Given = { iconTitles: {}, icons: {} }
  readonly measure: (text: string, font: string) => number
  readonly editor: ReturnType<typeof sessionEditor>

  constructor(start: Workspace | History, client: ClientMeasure) {
    this.store = memoryStore(start, () => AT)
    this.measure = referenceMeasure(core, measured, client)
    const session: Session = {
      store: this.store,
      viewId: () => this.view,
      navigate: async (id) => {
        this.view = id
      },
      lens: () => this.lens,
      notesHidden: () => this.notesHidden,
      locked: () => this.locked,
    }
    const platform: Platform = {
      cardRoom: (card) => {
        const room = core.text.cardRoom(card, client)
        if ('unported' in room) throw new Error(`cardRoom: ${room.unported}`)
        return room as Size
      },
      labelSize: (text) => labelBox(this.measure(text, LABEL_FONT)),
      engine: () => undefined,
      iconTitle: (name) => this.given.iconTitles[name] ?? name,
    }
    this.editor = sessionEditor(session, platform)
  }

  /**
   * A tool as the reference runs it. SVG is the one exception: `svgOf` (export/download.ts) needs
   * a page (canvas to measure, `document.fonts`, `fetch` for icons and font files), so the honest
   * equivalent is what it does with them: the display list of the scene, measured with the core's
   * widths, written by export/svg.ts with the faces its texts use and the pictures the client has.
   */
  async call(name: string, args: unknown): Promise<Said> {
    try {
      const tool = await parseAgentTool({ name, args })
      if (tool.name === 'export_diagram' && tool.args.format === 'svg') return { answer: this.svg() }
      return { answer: JSON.parse(JSON.stringify(await runAgentTool(tool, this.editor, new AbortController().signal))) }
    } catch (error) {
      return { refused: (error as Error).message }
    }
  }

  svg() {
    const workspace = this.editor.workspace()
    const icons = new Map(Object.entries(this.given.icons))
    const list = displayListOf(this.editor.exportScene(), { measure: this.measure, icons: new Set(icons.keys()) })
    const fonts = facesUsed(list, PAGE_FACES).map((face) => ({ name: face.name, weight: face.weight, range: face.range, url: faceUrl(face.file) }))
    return { file_name: fileName(viewTitle(workspace, this.editor.view().id), 'svg'), format: 'svg', text: listSvg(list, { fonts, icons }) }
  }

  state(): Omit<SessionState, 'comments' | 'undoFloor'> {
    const history = this.store.history.value
    return { view: this.view, cursor: history.cursor, length: history.log.length, log: history.log, workspace: this.store.workspace.value }
  }
}

/** The same start in both: a history, its cursor where it is. */
function bothOf(history: History, client: ClientMeasure) {
  const reference = new Reference(history, client)
  const opened = core.sessions.open({ history: { base: history.base, log: history.log, cursor: history.cursor, comments: history.comments } })
  if (typeof opened !== 'number') throw new Error(`the core does not open the history: ${JSON.stringify(opened)}`)
  return { reference, handle: opened }
}

const coreSaid = (answer: ToolAnswer): Said => {
  if ('needs' in answer) throw new Error(`the core still needs widths: ${JSON.stringify(answer.needs)}`)
  return answer
}

/** A history from events, each recorded at the clock, refused ones passed over as a log does. */
function historyOf(base: Workspace, events: readonly WorkspaceEvent[], by?: 'agent'): History {
  let history = startHistory(base)
  for (const event of events) {
    try {
      history = record(history, event, AT, by)
    } catch {
      // The reference throws on it: no change, as `replay` passes over it.
    }
  }
  return history
}

interface Chain {
  file: string
  base: Workspace
  events: WorkspaceEvent[]
}

/** Runs of cases in a test file of the corpus where each starts from what the one before left (as history.spec.ts). */
function chains(): Chain[] {
  const byFile = new Map<string, { workspace: Workspace; event: WorkspaceEvent }[]>()
  for (const { file, line } of corpusCases()) {
    const list = byFile.get(file) ?? []
    list.push(JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent })
    byFile.set(file, list)
  }
  const found: Chain[] = []
  for (const [file, cases] of byFile) {
    let chain: Chain | undefined
    let left = ''
    for (const { workspace, event } of cases) {
      const text = JSON.stringify(workspace)
      if (!chain || text !== left) {
        if (chain && chain.events.length >= 2) found.push(chain)
        chain = { file, base: workspace, events: [] }
      }
      chain.events.push(event)
      try {
        left = JSON.stringify(applyEvent(workspace, event))
      } catch {
        left = text
      }
      if (chain.events.length >= 30) {
        found.push(chain)
        chain = undefined
      }
    }
    if (chain && chain.events.length >= 2) found.push(chain)
  }
  return found
}

/** A call of a tool: its name and arguments. */
type Call = { name: string; args: unknown } | { set: Partial<Pick<Reference, 'lens' | 'notesHidden' | 'locked' | 'given'>> }

const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** The families of calls (the issue's slices name more later): each makes the next call from what the session shows now. */
const FAMILIES = {
  /** Views opened by id and by the box they are inside, ids that are none, then read. */
  navigate: (random: () => number, ws: Workspace, open: string): Call => {
    const view = ws.views.find((one) => one.id === open) ?? ws.views[0]!
    const boxes = Object.keys(view.positions)
    const roll = random()
    if (roll < 0.3) return { name: 'read_diagram', args: {} }
    if (roll < 0.55) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.85 && boxes.length > 0) return { name: 'open_view', args: { inside_box_id: pick(random, boxes) } }
    if (roll < 0.9) return { name: 'open_view', args: { inside_box_id: pick(random, ws.model.objects.map((o) => o.id).concat('nobody')) } }
    return { name: 'open_view', args: { view_id: pick(random, ['nowhere', 'landscape', ` ${view.id}`]) } }
  },
  /** Travel in the history and read it. */
  history: (random: () => number, _ws: Workspace, _open: string, length: number): Call => {
    const roll = random()
    if (roll < 0.25) return { name: 'move_history', args: { action: 'undo' } }
    if (roll < 0.4) return { name: 'move_history', args: { action: 'redo' } }
    if (roll < 0.65) return { name: 'move_history', args: { action: 'go_to', position: Math.floor(random() * (length + 4)) - 1 } }
    if (roll < 0.9) return { name: 'read_history', args: random() < 0.3 ? {} : { after: Math.floor(random() * (length + 2)), limit: 1 + Math.floor(random() * 30) } }
    return { name: 'read_diagram', args: {} }
  },
  /** The whole workspace read, a view opened, read again. */
  workspace: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    if (roll < 0.5) return { name: 'read_workspace', args: {} }
    if (roll < 0.75) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'read_diagram', args: {} }
  },
  /** The reader's lens (J12), sticky notes hidden (J69) and the lock (J66), then read and drawn. */
  lens: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    const tags = (ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
    if (roll < 0.35) {
      const some = () => tags.filter(() => random() < 0.3).concat(random() < 0.1 ? ['no-such-tag'] : [])
      const perspective = random() < 0.5 ? undefined : pick(random, [...(ws.tags ?? []).map((group) => group.id), 'no-such-group'])
      return { set: { lens: { focus: some(), hidden: some(), ...(perspective !== undefined && { perspective }) }, notesHidden: random() < 0.4, locked: random() < 0.4 } }
    }
    if (roll < 0.6) return { name: 'read_diagram', args: {} }
    if (roll < 0.8) return { name: 'export_diagram', args: { format: 'svg' } }
    return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
  },
  /** The diagram drawn as SVG, the icons' titles and pictures as the client has them. */
  export: (random: () => number, ws: Workspace): Call => {
    const roll = random()
    if (roll < 0.15) {
      const names = [...new Set(ws.model.objects.flatMap((o) => o.icons ?? []))]
      const some = names.filter(() => random() < 0.6)
      return { set: { given: { iconTitles: Object.fromEntries(some.map((name) => [name, `${name} & title`])), icons: Object.fromEntries(some.filter(() => random() < 0.7).map((name) => [name, `data:image/svg+xml;base64,${name}`])) } } }
    }
    if (roll < 0.6) return { name: 'export_diagram', args: { format: 'svg' } }
    if (roll < 0.7) return { name: 'export_diagram', args: { format: pick(random, ['mermaid', 'd2', 'plantuml', 'png', 'xmi', 'sysml', 'markdown', 'svgz']) } }
    return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
  },
  /** Arguments the schemas refuse, and tools that are none. */
  arguments: (random: () => number): Call => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 5, -1, 1.5, 1e300, -1e300, true, [], ['a'], {}, { length: 0 }]
    const name = pick(random, ['read_diagram', 'read_workspace', 'open_view', 'read_history', 'move_history', 'export_diagram', 'nope', 'Read_diagram', '__proto__', 'toString', 'constructor'])
    const keys = ['view_id', 'inside_box_id', 'after', 'limit', 'action', 'position', 'format', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) if (random() < 0.3) args[key] = random() < 0.4 ? pick(random, ['landscape', 'undo', 'redo', 'go_to', 'svg', 0, 3]) : pick(random, odd)
    return { name, args: random() < 0.1 ? pick(random, odd) : args }
  },
} as const
type Family = keyof typeof FAMILIES

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

describe('the session in the core against sessionEditor (#119)', () => {
  it('runs seeded sequences of tool calls on the corpus\'s histories as the reference does', async () => {
    const all = chains()
    expect(all.length, 'the corpus is recorded: pnpm corpus:record').toBeGreaterThan(500)
    const random = seeded(119)
    const compared = new Map<Family, number>()
    const unported = new Map<string, number>()
    const differing = new Map<string, { count: number; first: string }>()
    const differs = (kind: string, said: string, where: string) => {
      const key = `${kind} ${pathKind(said)}`
      const entry = differing.get(key) ?? { count: 0, first: `${where}: ${said}` }
      entry.count++
      differing.set(key, entry)
    }
    const families = Object.keys(FAMILIES) as Family[]
    const STARTS = 600
    for (let start = 0; start < STARTS; start++) {
      const chain = pick(random, all)
      const family = families[start % families.length]!
      let history = historyOf(chain.base, chain.events)
      history = goTo(history, Math.floor(random() * (history.log.length + 1)))
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(history, client.measure)
      try {
        for (let step = 0; step < 10; step++) {
          const now = reference.state()
          const call = FAMILIES[family](random, now.workspace, now.view, now.length)
          const where = `${chain.file} start ${start} step ${step} ${JSON.stringify(call).slice(0, 200)}`
          if ('set' in call) {
            Object.assign(reference, call.set)
            core.sessions.set(handle, { lens: reference.lens, notesHidden: reference.notesHidden, locked: reference.locked, platform: { iconTitles: reference.given.iconTitles, icons: reference.given.icons, faces: FACES } })
            continue
          }
          if (step === 0) core.sessions.set(handle, { platform: { faces: FACES } })
          const theirs = await reference.call(call.name, call.args)
          const ours = coreSaid(core.sessions.tool(handle, call.name, call.args, { at: AT }, client.measure))
          if ('unported' in ours) {
            unported.set(ours.unported, (unported.get(ours.unported) ?? 0) + 1)
            break
          }
          compared.set(family, (compared.get(family) ?? 0) + 1)
          if (canonical(ours) !== canonical(theirs)) differs(`${family} ${call.name}`, firstDifference(ours, theirs) ?? '$', where)
          const state = core.sessions.state(handle, now.length)
          const { log, ...rest } = reference.state()
          const said = { ...state, log: [] as unknown[] }
          const want = { ...rest, log: [] as unknown[] }
          delete (said as Partial<SessionState>).comments
          delete (said as Partial<SessionState>).undoFloor
          if (canonical(said) !== canonical(want)) differs(`${family} state after ${call.name}`, firstDifference(said, want) ?? '$', where)
          if (canonical(state.log) !== canonical(log.slice(now.length))) differs(`${family} log after ${call.name}`, firstDifference(state.log, log.slice(now.length)) ?? '$', where)
        }
      } finally {
        core.sessions.free(handle)
      }
    }
    console.log(`session: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    // Every family compared often enough to say something; set from what was measured on 2026-12-21.
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(FLOORS)) expect(compared.get(family as Family), family).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/**
 * The fewest calls compared per family, a little below what was measured on 2026-12-21 (navigate
 * 1000, history 972, workspace 1000, lens 639, export 565, arguments 987): a tool that stops being
 * ported, or a family that stops being drawn, fails here. Never lowered; raised as slices port more.
 */
const FLOORS: Record<Family, number> = { navigate: 950, history: 920, workspace: 950, lens: 600, export: 530, arguments: 930 }

describe('each tool of slice 1 by hand, with its refusals (#119)', () => {
  /** Both sessions from a workspace (and events after it), the same calls compared one by one. */
  async function inBoth(base: Workspace, events: readonly WorkspaceEvent[], calls: readonly Call[]) {
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(historyOf(base, events), client.measure)
    core.sessions.set(handle, { platform: { faces: FACES } })
    const said: Said[] = []
    try {
      for (const call of calls) {
        if ('set' in call) {
          Object.assign(reference, call.set)
          core.sessions.set(handle, { lens: reference.lens, notesHidden: reference.notesHidden, locked: reference.locked, platform: { iconTitles: reference.given.iconTitles, icons: reference.given.icons, faces: FACES } })
          continue
        }
        const theirs = await reference.call(call.name, call.args)
        const ours = coreSaid(core.sessions.tool(handle, call.name, call.args, { at: AT }, client.measure))
        expect(ours, `${call.name} ${JSON.stringify(call.args)}`).toEqual(theirs)
        expect(canonical(core.sessions.state(handle).workspace)).toBe(canonical(reference.state().workspace))
        expect(core.sessions.state(handle).view).toBe(reference.view)
        said.push(ours)
      }
    } finally {
      core.sessions.free(handle)
    }
    return said
  }
  const shop: WorkspaceEvent[] = [
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop', at: { x: 0, y: 0 } },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Buyer', at: { x: 400, y: 0 } },
  ]
  const ids = () => historyOf(emptyWorkspace(), shop).states.at(-1)!.model.objects.map((o) => o.id)

  it('opens a view by its id and the view inside a box, and refuses what is not there', async () => {
    const [shopId] = ids()
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'open_view', args: { inside_box_id: shopId } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'open_view', args: { view_id: 'nowhere' } },
      { name: 'open_view', args: { inside_box_id: 'nobody' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID, inside_box_id: shopId } },
      { name: 'open_view', args: {} },
      { name: 'open_view', args: { view_id: 'v'.repeat(500) } },
      { name: 'open_view', args: { view_id: 'v'.repeat(501) } },
    ])
    expect(said.at(-6)).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said.at(-5)).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said.at(-3)).toEqual({ refused: 'Input validation error: Invalid arguments for tool open_view: Supply either a view ID or a box ID.' })
    expect(said.at(-2)).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said.at(-1)).toEqual({ refused: 'Input validation error: Invalid arguments for tool open_view: view_id: Too big: expected string to have <=500 characters' })
  })

  /** A workspace written by hand: its boxes on the Overview, one beside the other, and views besides. */
  const handMade = (objects: Workspace['model']['objects'], views: Workspace['views'] = [], rest: Partial<Workspace> = {}): Workspace => {
    const empty = emptyWorkspace()
    const overview = empty.views.find((v) => v.id === ROOT_VIEW_ID)!
    const positions = Object.fromEntries(objects.map((o, i) => [o.id, { x: i * 300, y: 0 }]))
    return { ...empty, ...rest, model: { objects, connections: [] }, views: [{ ...overview, positions }, ...views] }
  }
  type Answered = { answer: Record<string, unknown> }

  it('tells apart ids that differ only in case, as the formats read them', async () => {
    const ws = handMade([{ id: 'Shop', kind: 'box', name: 'Shop' }, { id: 'shop', kind: 'box', name: 'shop' }])
    const said = await inBoth(ws, [], [{ name: 'read_diagram', args: {} }])
    expect(((said[0] as Answered).answer['elements'] as { id: string }[]).map((e) => e.id)).toEqual(['Shop', 'shop2'])
  })

  it('reads the frames of a view in a UML notation outer ones first', async () => {
    const ws = handMade([{ id: 'A', kind: 'box', name: 'A' }, { id: 'B', kind: 'box', name: 'B' }])
    const overview = ws.views[0]!
    ws.views[0] = { ...overview, notation: 'umlClass', groups: [{ id: 'inner', name: 'Inner', parent: 'outer', members: ['A'] }, { id: 'outer', name: 'Outer', members: ['A', 'B'] }] }
    const said = await inBoth(ws, [], [{ name: 'read_diagram', args: {} }])
    expect(((said[0] as Answered).answer['frames'] as { id: string }[]).map((f) => f.id)).toEqual(['outer', 'inner'])
  })

  it('reads the interactions a sequence diagram\'s refs name, and those their refs name in turn', async () => {
    const lifelines = [{ object: 'A' }, { object: 'B' }]
    const ref = (id: string, text: string, interaction: string) => ({ id, operator: 'ref', text, interaction, covers: ['A', 'B'], operands: [{ fragments: [] }] })
    const sequence = (id: string, name: string, interaction: string) => ({ id, name, positions: { A: { x: 0, y: 0 }, B: { x: 300, y: 0 } }, connections: [], interaction, notation: 'umlSequence' as const })
    const ws = handMade(
      [{ id: 'A', kind: 'box', name: 'A' }, { id: 'B', kind: 'box', name: 'B' }],
      [sequence('one', 'One', 'i1'), sequence('two', 'Two', 'i2'), sequence('three', 'Three', 'i3')],
      {
        interactions: {
          i1: { lifelines, fragments: [ref('r1', 'Two', 'i2')] },
          i2: { lifelines, fragments: [ref('r2', 'Three', 'i3')] },
          i3: { lifelines, fragments: [{ id: 'm1', kind: 'sync', from: 'A', to: 'B', text: 'hello' }] },
        },
      } as Partial<Workspace>,
    )
    const said = await inBoth(ws, [], [
      { name: 'open_view', args: { view_id: 'one' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(Object.keys((said[1] as Answered).answer['referred'] as object).sort()).toEqual(['i2', 'i3'])
  })

  it('lists every node a box is deployed in', async () => {
    const inside = (node: string) => ({ id: `in-${node}`, scope: node, positions: { C: { x: 0, y: 0 } }, connections: [], deployed: ['C'] })
    const ws = handMade(
      [{ id: 'N1', kind: 'deploymentNode', name: 'Node one' }, { id: 'N2', kind: 'deploymentNode', name: 'Node two' }, { id: 'C', kind: 'container', name: 'Api' }],
      [inside('N1'), inside('N2')],
    )
    const said = await inBoth(ws, [], [
      { name: 'read_workspace', args: {} },
      { name: 'read_diagram', args: {} },
    ])
    const api = ((said[0] as Answered).answer['boxes'] as { id: string; deployed_in?: string[] }[]).find((box) => box.id === 'C')
    expect(api?.deployed_in).toEqual(['N1', 'N2'])
  })

  it('opens a node of an interaction overview onto its sequence diagram, made the first time as the agent\'s change', async () => {
    const node: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Checkout', at: { x: 0, y: 0 }, details: { uml: { metaclass: 'InteractionUse' } } } as WorkspaceEvent
    const base = applyEvent(emptyWorkspace(), node)
    const id = base.model.objects[0]!.id
    const said = await inBoth(base, [], [
      { name: 'open_view', args: { inside_box_id: id } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { view: { kind: 'interaction' } } })
    expect(said[2]).toMatchObject({ answer: { total: 1 } })
  })

  it('reads the diagram with its key and the workspace, under a lens, with notes hidden and locked', async () => {
    const tagged: WorkspaceEvent[] = [...shop, { type: 'objectTagged', object: ids()[0]!, group: 'Team', tag: 'Red' } as WorkspaceEvent]
    await inBoth(emptyWorkspace(), tagged, [
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: null },
      { set: { lens: { focus: ['nothing'], hidden: [] }, notesHidden: true, locked: true } },
      { name: 'read_diagram', args: {} },
      { name: 'read_diagram', args: 'x' },
      { name: 'read_workspace', args: [] },
    ])
  })

  it('reads the history and travels in it, refusing a place that is none', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'read_history', args: {} },
      { name: 'read_history', args: { after: 1, limit: 1 } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'move_history', args: { action: 'go_to', position: 2 } },
      { name: 'move_history', args: { action: 'go_to', position: 3 } },
      { name: 'move_history', args: { action: 'go_to' } },
      { name: 'read_history', args: { after: -1, limit: 1.5 } },
    ])
    expect(said[2]).toEqual({ answer: { position: 1, total: 2 } })
    expect(said[4]).toEqual({ refused: 'No history entry at that position.' })
    expect(said[7]).toEqual({ refused: 'No history entry at that position.' })
  })

  it('goes back in the history and forward again (headless.spec.ts, its boxes added as a log)', async () => {
    await inBoth(emptyWorkspace(), shop, [
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('exports the open view as SVG, with the faces its texts use and the pictures of its icons', async () => {
    const iconic: WorkspaceEvent[] = [...shop, { type: 'objectIconsSet', object: ids()[0]!, icons: ['aws'] } as WorkspaceEvent]
    const said = await inBoth(emptyWorkspace(), iconic, [
      { name: 'export_diagram', args: { format: 'svg' } },
      { set: { given: { iconTitles: { aws: 'Amazon & Co' }, icons: { aws: 'data:image/svg+xml;base64,QQ==' } } } },
      { name: 'export_diagram', args: { format: 'svg' } },
      { name: 'export_diagram', args: { format: 'bmp' } },
    ])
    expect(said[0]).toMatchObject({ answer: { file_name: 'overview.svg', format: 'svg' } })
    expect((said[1] as { answer: { text: string } }).answer.text).toContain('href="data:image/svg+xml;base64,QQ=="')
  })

  it('says it does not run what is not ported yet, and refuses a tool that is none in the reference\'s words', () => {
    const handle = core.sessions.open() as number
    try {
      expect(core.sessions.tool(handle, 'export_diagram', { format: 'mermaid' }, { at: AT })).toMatchObject({ unported: expect.stringContaining('mermaid') })
      expect(core.sessions.tool(handle, 'nope', {}, { at: AT })).toEqual({ refused: 'Tool nope not found' })
      for (const name of sessionNotPorted) expect(core.sessions.tool(handle, name, {}, { at: AT }), name).toEqual({ unported: `the tool ${name} is not ported` })
    } finally {
      core.sessions.free(handle)
    }
  })
})

describe('the ratchet of the tools (#119)', () => {
  it('lists exactly the tools of the reference the core does not run yet', () => {
    const ported = new Set(core.sessions.ported())
    expect([...sessionNotPorted].sort()).toEqual(Object.keys(agentTools).filter((name) => !ported.has(name)).sort())
  })

  it('runs no tool the reference does not know', () => {
    expect(core.sessions.ported().filter((name) => !(name in agentTools))).toEqual([])
  })
})
