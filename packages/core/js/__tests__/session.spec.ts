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
import { BOX_SHAPES, CARD, ELEMENT_KINDS, FILL_COLOURS, GROUP_STYLES, LINE_COLOURS, ROOT_VIEW_ID, VIEW_NOTATIONS, applyEvent, emptyWorkspace, record, startHistory, goTo, viewTitle } from '@drillgram/model'
import type { History, Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { readSysmlDiagram } from '@drillgram/model/sysml-text'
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
import { keyList } from '../../../../apps/web/src/export/key'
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
        // The page's cardRoom gives CARD itself for a card of its size, which addBoxEvent keeps no size for.
        return room.width === CARD.width && room.height === CARD.height ? CARD : (room as Size)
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

/** A family's next call, from what the session shows now (and the reference's own reads, for ids it has no list of). */
type FamilyOf = (random: () => number, ws: Workspace, open: string, length: number, reference: Reference) => Call

/** Text an agent may send: plain, padded, empty, blank, too long, beyond ASCII, over lines. */
const TEXTS = ['Shop', '  Web app  ', 'Payments', 'Ümlaut café', 'Order 𝒳', 'a b', '', '   ', 'x'.repeat(201), 'Line one\nline two', 'Stock', 'ﬁle ½']
/** What a card says: nothing, plain, long enough to wrap, padded, Markdown now and then, too long. */
const DESCRIPTIONS = ['', 'Sells books', 'Takes the orders and pays them through the bank, then ships the books to the buyer by post.', '  padded text  ', 'Two\n\nparagraphs', 'A well-known, long-lived service — the oldest one', '**bold**', 'x'.repeat(20_001)]
const KINDS = [...ELEMENT_KINDS, 'nope'] as const
const SHAPES = [...BOX_SHAPES, '', 'blob'] as const

/** Some of a list, at least one where it has any, each once. */
function someOf<T>(random: () => number, list: readonly T[], most = 3): T[] {
  const left = [...list]
  const out: T[] = []
  const count = 1 + Math.floor(random() * Math.min(most, Math.max(left.length, 1)))
  while (out.length < count && left.length > 0) out.push(left.splice(Math.floor(random() * left.length), 1)[0]!)
  return out
}

/** A place on the canvas: on the grid or off it, now and then out of bounds. */
const placeOf = (random: () => number) => (random() < 0.05 ? { x: 2e6, y: 0 } : { x: Math.round(random() * 1200 - 200) + (random() < 0.3 ? 7 : 0), y: Math.round(random() * 800 - 100) })

/** The open view, its cards, the model's boxes and a box an agent names: mostly on the view, now and then elsewhere or none. */
function around(random: () => number, ws: Workspace, open: string) {
  const view = ws.views.find((one) => one.id === open) ?? ws.views.find((one) => one.id === ROOT_VIEW_ID) ?? ws.views[0]!
  const cards = Object.keys(view.positions)
  const all = ws.model.objects.map((o) => o.id)
  const box = () => (cards.length > 0 && random() < 0.85 ? pick(random, cards) : pick(random, [...all, 'nobody']))
  const boxes = () => (cards.length > 0 && random() < 0.9 ? someOf(random, cards) : someOf(random, [...all, 'nobody']))
  return { view, cards, all, box, boxes }
}

/** A box as add_box gets it: a name and a kind, text, an outline and a place, each now and then. */
function boxArgs(random: () => number): Record<string, unknown> {
  const args: Record<string, unknown> = { name: random() < 0.85 ? pick(random, ['Shop', 'Web app', 'Payments', 'Bank', 'Stock', '  Queue  ']) : pick(random, TEXTS) }
  if (random() < 0.8) args['kind'] = random() < 0.95 ? pick(random, ELEMENT_KINDS) : 'nope'
  if (random() < 0.4) args['description'] = pick(random, DESCRIPTIONS)
  if (random() < 0.25) args['technology'] = pick(random, ['Go', '  Rust  ', '', 'x'.repeat(201)])
  if (random() < 0.15) args['external'] = random() < 0.9 ? random() < 0.5 : 'yes'
  if (random() < 0.25) args['shape'] = pick(random, SHAPES)
  if (random() < 0.05) args['instances'] = pick(random, ['1..10', '', '3'])
  if (random() < 0.7) args['at'] = placeOf(random)
  return args
}

/** The families of slice 2: boxes and lines, mixed with slice 1's reads and moves. */
const EDITS = {
  /** Boxes added, edited, placed, sized, moved, moved into others, deleted, copied, of another kind, coloured, ported. */
  boxes: (random, ws, open) => {
    const { view, cards, all, box, boxes } = around(random, ws, open)
    const roll = random()
    if (roll < 0.2) return { name: 'add_box', args: boxArgs(random) }
    if (roll < 0.3) {
      const args: Record<string, unknown> = { box_id: box() }
      if (random() < 0.4) args['name'] = pick(random, TEXTS)
      if (random() < 0.6) args['description'] = pick(random, DESCRIPTIONS)
      if (random() < 0.2) args['technology'] = pick(random, ['Go', '', '  Java  '])
      if (random() < 0.15) args['shape'] = pick(random, SHAPES)
      if (random() < 0.1) args['external'] = random() < 0.5
      if (random() < 0.05) args['instances'] = pick(random, ['2', ''])
      return { name: 'edit_box', args }
    }
    if (roll < 0.36) return { name: 'place_box', args: { box_id: pick(random, [...all, 'nobody']), ...(random() < 0.5 && { at: placeOf(random) }) } }
    if (roll < 0.42) return { name: 'resize_box', args: { box_id: box(), width: pick(random, [220, 240, 300, 600, 40, 39, 5001, 260.5]), height: pick(random, [120, 160, 200, 480, 40, 39]) } }
    if (roll < 0.5) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.55) return { name: 'move_box_into', args: { box_id: box(), ...(random() < 0.7 && { into_box_id: pick(random, [...all, 'nobody']) }) } }
    if (roll < 0.6) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.66) return { name: 'duplicate_boxes', args: { box_ids: boxes() } }
    if (roll < 0.72) {
      return { name: 'change_box_kind', args: { box_id: box(), kind: pick(random, KINDS), ...(random() < 0.3 && { shape: pick(random, BOX_SHAPES) }), ...(random() < 0.2 && { technology: pick(random, ['Go', '', '  Rust  ']) }) } }
    }
    if (roll < 0.77) return { name: 'set_box_color', args: { box_id: box(), color: pick(random, [...FILL_COLOURS, null, 'black']) } }
    if (roll < 0.81) {
      const owner = view.scope !== undefined && random() < 0.25 ? view.scope : box()
      return { name: 'add_port', args: { box_id: owner, name: pick(random, ['api', ' in ', 'out', '']), ...(random() < 0.5 && { at: placeOf(random) }), ...(random() < 0.3 && { uml: { type: 'Api', multiplicity: ' 1..* ', provided: ['IOrder'], required: [] } }) } }
    }
    if (roll < 0.85) return { name: 'find_usages', args: { box_id: pick(random, [...all, 'nobody']) } }
    if (roll < 0.9) return { name: 'open_view', args: random() < 0.6 && cards.length > 0 ? { inside_box_id: pick(random, cards) } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.95) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Relationships drawn, labelled, coloured, dashed, deleted. */
  lines: (random, ws, open) => {
    const { view, cards, box } = around(random, ws, open)
    const lines = [...view.connections, ...ws.model.connections.map((c) => c.id)]
    const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
    const roll = random()
    if (roll < 0.3) {
      const from = box()
      const to = random() < 0.1 ? from : box()
      return { name: 'add_relationship', args: { from, to, ...(random() < 0.6 && { label: pick(random, ['Uses', '  Reads from  ', '', 'x'.repeat(201), 'Pays 𝒳']) }), ...(random() < 0.3 && { technology: pick(random, ['HTTPS', '', ' gRPC ']) }) } }
    }
    if (roll < 0.45) {
      const args: Record<string, unknown> = { relationship_id: line() }
      if (random() < 0.7) args['label'] = pick(random, ['Calls', '', ' Sends ', 'x'.repeat(201)])
      if (random() < 0.4) args['technology'] = pick(random, ['JSON', '', 'Kafka'])
      if (random() < 0.08) args['uml'] = null
      if (random() < 0.05) args['sysml'] = null
      return { name: 'edit_relationship', args }
    }
    if (roll < 0.55) return { name: 'set_relationship_color', args: { relationship_id: line(), color: pick(random, [...LINE_COLOURS, null, 'grey']) } }
    if (roll < 0.65) return { name: 'set_relationship_line', args: { relationship_id: line(), line: pick(random, ['solid', 'dashed', 'dotted', 'wavy']) } }
    if (roll < 0.73) return { name: 'delete_relationships', args: { relationship_ids: lines.length > 0 ? someOf(random, lines) : ['c-nope'] } }
    if (roll < 0.83) return { name: 'read_diagram', args: {} }
    if (roll < 0.9 || cards.length < 2) return { name: 'add_box', args: boxArgs(random) }
    if (roll < 0.95) return { name: 'read_history', args: { after: 0, limit: 100 } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Tags given and taken, renamed and deleted, with their groups (J12). */
  tags: (random, ws, open) => {
    const { box } = around(random, ws, open)
    const groups = ws.tags ?? []
    const tags = groups.flatMap((group) => group.tags.map((tag) => tag.id))
    const tag = () => (tags.length > 0 && random() < 0.9 ? pick(random, tags) : 'tag-nope')
    const group = () => (groups.length > 0 && random() < 0.9 ? pick(random, groups).id : 'group-nope')
    const roll = random()
    if (roll < 0.35) return { name: 'tag_box', args: { box_id: box(), group: pick(random, ['Team', 'Ownership', ' Team ', 'Layer', '', 'Ümlaut']), tag: pick(random, ['Red', 'Blue', ' Red ', 'A', '', 'x'.repeat(201)]) } }
    if (roll < 0.47) return { name: 'untag_box', args: { box_id: box(), tag_id: tag() } }
    if (roll < 0.57) return { name: 'rename_tag', args: { tag_id: tag(), name: pick(random, ['Green', ' Blue ', 'Red', '']) } }
    if (roll < 0.65) return { name: 'rename_tag_group', args: { group_id: group(), name: pick(random, ['Owners', ' Team ', 'Layer', '']) } }
    if (roll < 0.72) return { name: 'delete_tag', args: { tag_id: tag() } }
    if (roll < 0.77) return { name: 'delete_tag_group', args: { group_id: group() } }
    if (roll < 0.88) return { name: 'read_workspace', args: {} }
    if (roll < 0.94) return { set: { lens: { focus: tags.filter(() => random() < 0.3), hidden: tags.filter(() => random() < 0.2) } } }
    return { name: 'read_diagram', args: {} }
  },
  /** Frames around boxes, edited, nested, taken away; sticky notes stuck on boxes and taken off (J69). */
  groups: (random, ws, open) => {
    const { view, cards, box, boxes } = around(random, ws, open)
    const frames = (view.groups ?? []).map((group) => group.id)
    const frame = () => (frames.length > 0 && random() < 0.9 ? pick(random, frames) : 'g-nope')
    const notes = cards.filter((id) => ws.model.objects.find((o) => o.id === id)?.shape === 'stickyNote')
    const roll = random()
    if (roll < 0.28) {
      const args: Record<string, unknown> = { box_ids: boxes() }
      if (random() < 0.7) args['name'] = pick(random, ['Frame', 'Cloud', ' Frame ', '', 'x'.repeat(201)])
      if (random() < 0.4 || args['name'] === undefined) args['style'] = random() < 0.9 ? pick(random, GROUP_STYLES) : 'nope'
      if (random() < 0.2) args['description'] = pick(random, ['Our part', '', ' padded '])
      if (random() < 0.2) args['color'] = pick(random, LINE_COLOURS)
      if (random() < 0.2) args['opacity'] = pick(random, [0, 10, 55, 100, 101, 2.5])
      if (random() < 0.05) delete args['name'], delete args['style']
      return { name: 'group_boxes', args }
    }
    if (roll < 0.42) {
      const args: Record<string, unknown> = { group_id: frame() }
      if (random() < 0.4) args['name'] = pick(random, ['Renamed', ' Frame ', ''])
      if (random() < 0.2) args['description'] = pick(random, ['About it', ''])
      if (random() < 0.25) args['style'] = pick(random, [...GROUP_STYLES, '', 'nope'])
      if (random() < 0.25) args['color'] = pick(random, [...LINE_COLOURS, ''])
      if (random() < 0.2) args['opacity'] = pick(random, [0, 30, 100])
      if (random() < 0.3) args['parent_group_id'] = random() < 0.8 && frames.length > 0 ? pick(random, [...frames, '']) : 'g-nope'
      return { name: 'edit_group', args }
    }
    if (roll < 0.5) return { name: 'ungroup_boxes', args: { box_ids: boxes() } }
    if (roll < 0.56) return { name: 'delete_group', args: { group_id: frame() } }
    if (roll < 0.66) return { name: 'add_box', args: { name: 'Note', kind: 'box', shape: 'stickyNote', description: pick(random, ['Remember the bank', '# Title\nmore', '', '- a list item']), at: placeOf(random) } }
    if (roll < 0.76) return { name: 'attach_note', args: { note_id: notes.length > 0 && random() < 0.85 ? pick(random, notes) : box(), box_id: box() } }
    if (roll < 0.82) return { name: 'detach_note', args: { note_id: notes.length > 0 && random() < 0.85 ? pick(random, notes) : box() } }
    if (roll < 0.94) return { name: 'read_diagram', args: {} }
    return { name: 'export_diagram', args: { format: 'svg' } }
  },
  /** Views made, renamed, deleted; boxes left off and shown again, taken off a view; notation, boundary, the key's meanings (J92). */
  views: (random, ws, open, _length, reference) => {
    const { view, cards, box, boxes } = around(random, ws, open)
    const named = ws.views.filter((one) => one.name !== undefined).map((one) => one.id)
    const anyView = () => (random() < 0.8 && named.length > 0 ? pick(random, named) : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const roll = random()
    if (roll < 0.14) return { name: 'create_view', args: { name: pick(random, ['Deployment', ' Payments ', 'Ümlaut', '', 'x'.repeat(201)]), ...(random() < 0.5 && { copy: random() < 0.6 }) } }
    if (roll < 0.19) {
      const top = Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {})
      return { name: 'create_view', args: { context_of: top.length > 0 && random() < 0.8 ? pick(random, top) : box() } }
    }
    if (roll < 0.26) return { name: 'rename_view', args: { view_id: anyView(), name: pick(random, ['Renamed', ' Spaced ', '', 'Ümlaut']) } }
    if (roll < 0.31) return { name: 'delete_view', args: { view_id: anyView() } }
    if (roll < 0.39) return { name: 'leave_off_view', args: { box_ids: boxes() } }
    if (roll < 0.45) return { name: 'show_on_view_again', args: { box_id: (view.leftOff ?? []).length > 0 && random() < 0.8 ? pick(random, view.leftOff!) : box() } }
    if (roll < 0.52) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.59) return { name: 'set_view_notation', args: { notation: pick(random, [...VIEW_NOTATIONS, 'none', 'c4', 'c4', 'none', 'uml']) } }
    if (roll < 0.64) return { name: 'set_enclosing_boundary', args: { shown: random() < 0.95 ? random() < 0.5 : 'yes' } }
    if (roll < 0.74) {
      const entries = keyList(reference.editor.diagramKey()).map((entry) => entry.id)
      return { name: 'set_key_meaning', args: { entry_id: entries.length > 0 && random() < 0.9 ? pick(random, entries) : 'kind:nope', meaning: pick(random, ['Changes in this release', '', '  Async via Kafka  ', 'x'.repeat(301)]) } }
    }
    if (roll < 0.86) {
      // A box that stands in another: the view inside it has a boundary to draw (J96).
      const nested = ws.model.objects.filter((one) => one.parent !== undefined && ws.model.objects.some((parent) => parent.id === one.parent)).map((one) => one.id)
      if (nested.length > 0 && random() < 0.3) return { name: 'open_view', args: { inside_box_id: pick(random, nested) } }
      return { name: 'open_view', args: random() < 0.7 ? { view_id: anyView() } : { inside_box_id: cards.length > 0 ? pick(random, cards) : 'nobody' } }
    }
    if (roll < 0.93) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 2 refuse, mixed with ones they take. */
  editArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 5, -1, 1.5, 39, 5001, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, 'none', 'solid']
    const name = pick(random, [...EDIT_TOOLS, 'add_boxes', 'Edit_box'])
    const keys = ['box_id', 'box_ids', 'name', 'kind', 'description', 'technology', 'instances', 'external', 'shape', 'columns', 'at', 'width', 'height', 'color', 'note_id', 'tag_id', 'group', 'tag', 'group_id', 'moves', 'from', 'to', 'label', 'relationship_id', 'relationship_ids', 'line', 'style', 'opacity', 'parent_group_id', 'view_id', 'copy', 'context_of', 'notation', 'shown', 'entry_id', 'meaning', 'into_box_id', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'box', 'red', 'dashed', 'c4', 0, 300, true, [{ box_id: 'a', x: 0, y: 0 }], [{ name: 'id', key: 'primary' }]]) : pick(random, odd)
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
type Edit = keyof typeof EDITS

/** The tools of slice 2 (#119): boxes and lines. */
const EDIT_TOOLS = [
  'add_box', 'edit_box', 'delete_boxes', 'set_box_color', 'resize_box', 'attach_note', 'detach_note', 'add_port', 'tag_box', 'untag_box', 'rename_tag',
  'delete_tag', 'rename_tag_group', 'delete_tag_group', 'leave_off_view', 'show_on_view_again', 'remove_boxes_from_view', 'place_box', 'duplicate_boxes',
  'move_boxes', 'add_relationship', 'edit_relationship', 'set_relationship_color', 'set_relationship_line', 'delete_relationships', 'group_boxes',
  'edit_group', 'ungroup_boxes', 'delete_group', 'create_view', 'set_key_meaning', 'set_enclosing_boundary', 'set_view_notation', 'rename_view',
  'delete_view', 'move_box_into', 'change_box_kind', 'find_usages',
] as const

/**
 * The fewest calls compared per family of slice 2, a little below what was measured on 2026-12-21
 * (boxes 1022, lines 1146, tags 1126, groups 1200, views 1200, editArguments 1200; a sequence ends
 * at the first call the core does not run, mostly the room of a card whose text the core's layout
 * does not measure yet): never lowered; raised as slices port more.
 */
const EDIT_FLOORS: Record<Edit, number> = { boxes: 960, lines: 1080, tags: 1060, groups: 1140, views: 1140, editArguments: 1140 }

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

/** What a seeded run of families measured: calls compared by family, what the core did not run, what differed. */
interface Measured<F extends string> {
  compared: Map<F, number>
  /** Calls the core answered (not refused), by tool. */
  answered: Map<string, number>
  unported: Map<string, number>
  report: string
}

/** Seeded sequences of calls, each start one family's: after each call the answer and the session compared. */
async function runFamilies<F extends string>(families: Record<F, FamilyOf>, seed: number, starts: number): Promise<Measured<F>> {
  const all = chains()
  expect(all.length, 'the corpus is recorded: pnpm corpus:record').toBeGreaterThan(500)
  const random = seeded(seed)
  const compared = new Map<F, number>()
  const answered = new Map<string, number>()
  const unported = new Map<string, number>()
  const differing = new Map<string, { count: number; first: string }>()
  const differs = (kind: string, said: string, where: string) => {
    const key = `${kind} ${pathKind(said)}`
    const entry = differing.get(key) ?? { count: 0, first: `${where}: ${said}` }
    entry.count++
    differing.set(key, entry)
  }
  const names = Object.keys(families) as F[]
  for (let start = 0; start < starts; start++) {
    const chain = pick(random, all)
    const family = names[start % names.length]!
    let history = historyOf(chain.base, chain.events)
    history = goTo(history, Math.floor(random() * (history.log.length + 1)))
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(history, client.measure)
    try {
      for (let step = 0; step < 10; step++) {
        const now = reference.state()
        const call = families[family](random, now.workspace, now.view, now.length, reference)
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
        if ('answer' in ours) answered.set(call.name, (answered.get(call.name) ?? 0) + 1)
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
  const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
  return { compared, answered, unported, report }
}

describe('the session in the core against sessionEditor (#119)', () => {
  it('runs seeded sequences of tool calls on the corpus\'s histories as the reference does', async () => {
    const { compared, unported, report } = await runFamilies(FAMILIES, 119, 600)
    console.log(`session: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    // Every family compared often enough to say something; set from what was measured on 2026-12-21.
    const families = Object.keys(FAMILIES) as Family[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(FLOORS)) expect(compared.get(family as Family), family).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('runs seeded sequences of the tools of boxes and lines, mixed with slice 1\'s, as the reference does (slice 2)', async () => {
    const { compared, answered, unported, report } = await runFamilies(EDITS, 1192, 720)
    console.log(`session edits: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session edits answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(EDITS) as Edit[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(EDIT_FLOORS)) expect(compared.get(family as Edit), family).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused.
    expect(EDIT_TOOLS.filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/**
 * The fewest calls compared per family, a little below what was measured on 2026-12-21 (navigate
 * 1000, history 972, workspace 1000, lens 639, export 565, arguments 987): a tool that stops being
 * ported, or a family that stops being drawn, fails here. Never lowered; raised as slices port more.
 */
const FLOORS: Record<Family, number> = { navigate: 950, history: 920, workspace: 950, lens: 600, export: 530, arguments: 930 }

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
      expect(canonical(ours), `${call.name}: the answer, byte for byte`).toBe(canonical(theirs))
      const state = core.sessions.state(handle)
      const want = reference.state()
      expect(canonical(state.workspace)).toBe(canonical(want.workspace))
      expect(state.view).toBe(reference.view)
      expect([state.cursor, state.length], `${call.name}: where the history is`).toEqual([want.cursor, want.length])
      expect(canonical(state.log), `${call.name}: the log`).toBe(canonical(want.log))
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

/** A workspace written by hand: its boxes on the Overview, one beside the other, and views besides. */
const handMade = (objects: Workspace['model']['objects'], views: Workspace['views'] = [], rest: Partial<Workspace> = {}): Workspace => {
  const empty = emptyWorkspace()
  const overview = empty.views.find((v) => v.id === ROOT_VIEW_ID)!
  const positions = Object.fromEntries(objects.map((o, i) => [o.id, { x: i * 300, y: 0 }]))
  return { ...empty, ...rest, model: { objects, connections: [] }, views: [{ ...overview, positions }, ...views] }
}
type Answered = { answer: Record<string, unknown> }

describe('each tool of slice 1 by hand, with its refusals (#119)', () => {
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

  it('tells apart ids that differ only in case, as the formats read them', async () => {
    const ws = handMade([{ id: 'Shop', kind: 'box', name: 'Shop' }, { id: 'shop', kind: 'box', name: 'shop' }])
    const said = await inBoth(ws, [], [{ name: 'read_diagram', args: {} }])
    expect(((said[0] as Answered).answer['elements'] as { id: string }[]).map((e) => e.id)).toEqual(['Shop', 'shop2'])
  })

  it('measures an id in characters as zod does, not in UTF-16 units', async () => {
    const astral = '😀'.repeat(300)
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'open_view', args: { view_id: astral } },
      { name: 'open_view', args: { view_id: '😀'.repeat(501) } },
    ])
    expect(said[0]).toEqual({ refused: 'That view or box is not in this workspace.' })
    expect(said[1]).toMatchObject({ refused: expect.stringContaining('view_id: Too big: expected string to have <=500 characters') })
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

/** What the core says it does not run: the call compared with nothing, the session as it was. */
function coreUnported(base: Workspace, name: string, args: unknown): string {
  const opened = core.sessions.open({ history: { base, log: [], cursor: 0, comments: [] } })
  if (typeof opened !== 'number') throw new Error('no session')
  try {
    const said = core.sessions.tool(opened, name, args, { at: AT })
    expect(core.sessions.state(opened).length).toBe(0)
    return 'unported' in said ? said.unported : `not unported: ${JSON.stringify(said)}`
  } finally {
    core.sessions.free(opened)
  }
}

describe('each tool of slice 2 by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  /** The Shop and the Buyer, and a container inside the Shop with a component inside it. */
  const nested: WorkspaceEvent[] = [
    ...shop,
    { type: 'objectAdded', view: `inside-${s}`, kind: 'container', name: 'Web app', at: { x: 0, y: 0 } } as WorkspaceEvent,
  ]
  const inner = () => historyOf(emptyWorkspace(), nested).states.at(-1)!.model.objects.find((o) => o.name === 'Web app')!.id

  it('adds boxes of every kind, at a place on the grid and off it, and nowhere, as the editor does', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 100, y: 60 } } },
      { name: 'add_box', args: { name: '  Buyer  ', kind: 'person', at: { x: 407, y: 13 } } },
      { name: 'add_box', args: { name: 'Bank' } },
      { name: 'add_box', args: { name: 'Db', kind: 'container', technology: ' Postgres ', shape: 'cylinder', at: { x: 0, y: 300 } } },
      { name: 'add_box', args: { name: 'Mail', kind: 'softwareSystem', external: true, description: 'Sends the mail of the shop to every buyer who ordered, each morning at six.', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'x', kind: 'box', shape: 'stickyNote', description: '# Remember\nthe **bank**', at: { x: 600, y: 300 } } },
      { name: 'add_box', args: { name: 'Node', kind: 'deploymentNode', instances: '1..3' } },
      { name: 'add_box', args: { name: 'Edge', kind: 'infrastructureNode', shape: '' } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'add_box', args: { name: '' } },
      { name: 'add_box', args: { name: 'A', kind: 'nope', at: { x: 2e6, y: 0 } } },
      { name: 'add_box', args: { name: 'A', shape: 'blob', technology: 'x'.repeat(201), external: 'yes' } },
      { name: 'add_box', args: { name: 'A', columns: [{ name: '' }, 4] } },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Shop', kind: 'softwareSystem' } })
    expect(said[1]).toMatchObject({ answer: { name: 'Buyer', kind: 'person' } })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: name: Too small: expected string to have >=1 characters' })
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', uml: { metaclass: 'Class' } })).toContain('uml')
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', shape: 'table', columns: [{ name: 'id' }], description: 'Rows' })).toContain('table')
  })

  it('edits a box, its card growing and shrinking with its text, and refuses a box that is none', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'edit_box', args: { box_id: s, name: 'Bookshop', description: 'Sells books, takes the orders, pays them through the bank and ships them to the buyer in the morning.' } },
      { name: 'read_diagram', args: {} },
      { name: 'edit_box', args: { box_id: s, description: '' } },
      { name: 'edit_box', args: { box_id: s, technology: 'Go' } },
      { name: 'edit_box', args: { box_id: s, technology: '' } },
      { name: 'edit_box', args: { box_id: s, shape: 'stickyNote', description: '- first\n- second' } },
      { name: 'edit_box', args: { box_id: b } },
      { name: 'edit_box', args: { box_id: 'nobody', name: 'A' } },
      { name: 'edit_box', args: { box_id: s, uml: null } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ answer: { changed: true } })
    expect(said[6]).toEqual({ answer: { changed: false } })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('refuses to change what a SysML part has from its definition, as the editor does (J152, headless.spec.ts)', async () => {
    const read = readSysmlDiagram('part def Engine {\n    part piston : Piston;\n}\npart def Piston;\npart engine : Engine;\n')
    const base = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places } as WorkspaceEvent)
    const copy = base.model.objects.find((object) => object.sysml?.inherited !== undefined)!
    const said = await inBoth(base, [], [
      { name: 'set_box_color', args: { box_id: copy.id, color: 'blue' } },
      { name: 'tag_box', args: { box_id: copy.id, group: 'Team', tag: 'Red' } },
      { name: 'delete_boxes', args: { box_ids: [copy.id] } },
      { name: 'open_view', args: { inside_box_id: copy.parent! } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ refused: expect.stringContaining('has from its definition "Engine": change it there.') })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('change it there.') })
  })

  it('deletes boxes and colours them, refusing ids that are none or named twice', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_box_color', args: { box_id: s, color: null } },
      { name: 'set_box_color', args: { box_id: s, color: 'black' } },
      { name: 'set_box_color', args: { box_id: s } },
      { name: 'delete_boxes', args: { box_ids: [s, s] } },
      { name: 'delete_boxes', args: { box_ids: [] } },
      { name: 'delete_boxes', args: { box_ids: [s, 'nobody'] } },
      { name: 'delete_boxes', args: { box_ids: [s] } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
    ])
    expect(said[1]).toEqual({ answer: { changed: false } })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids: Use each ID once.' })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('resizes a card where it fits and refuses one that would reach into another card', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'resize_box', args: { box_id: s, width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 600, height: 200 } },
      { name: 'resize_box', args: { box_id: 'nobody', width: 300, height: 200 } },
      { name: 'resize_box', args: { box_id: s, width: 39, height: 5001 } },
      { name: 'resize_box', args: { box_id: s, width: 240.5, height: 120 } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[2]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
    expect(said[3]).toEqual({ refused: 'Box nobody is not on this view.' })
  })

  it('resizes a card inside the frame of the opened box only where the frame stays clear of the boxes around it', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c, label: 'Uses' } },
      { name: 'read_diagram', args: {} },
      { name: 'resize_box', args: { box_id: c, width: 400, height: 400 } },
      { name: 'resize_box', args: { box_id: c, width: 2000, height: 120 } },
      { name: 'resize_box', args: { box_id: c, width: 220, height: 140 } },
    ])
    expect(said[0]).toMatchObject({ answer: { view: { scope: s } } })
  })

  it('keeps the top of the frame of the opened box, room for its name, clear of a box above it', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      // The view keeps the Buyer, a neighbour, above the frame: at y 148, the Web app at y 400.
      { name: 'move_boxes', args: { moves: [{ box_id: c, x: 400, y: 400 }, { box_id: b, x: 400, y: 210 }] } },
      { name: 'read_diagram', args: {} },
      // The frame reaches 72 px above its card (FRAME.top): the Buyer grown to 180 px comes into its gap, to 160 px it does not.
      { name: 'resize_box', args: { box_id: b, width: 220, height: 180 } },
      { name: 'resize_box', args: { box_id: b, width: 220, height: 160 } },
    ])
    expect(said[1]).toEqual({ answer: { changed: true } })
    expect((said[2] as Answered).answer['positions']).toEqual({ [c]: { x: 400, y: 400 }, [b]: { x: 400, y: 148 } })
    expect(said[3]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
    expect(said[4]).toEqual({ answer: { changed: true } })
  })

  it('moves boxes where they fit, refusing places that do not and a box named twice', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 400 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 10, y: 410 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 400, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 0 }, { box_id: s, x: 0, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [{ box_id: 'nobody', x: 0, y: 0 }] } },
      { name: 'move_boxes', args: { moves: [] } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 2e6, y: 1.5 }] } },
    ])
    expect(said[2]).toEqual({ refused: 'The requested positions do not fit on this view.' })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool move_boxes: moves: Use each box ID once.' })
  })

  it('sticks a sticky note on a box and takes it off, refusing what is no note', async () => {
    const note: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Remember' }, at: { x: 0, y: 300 } } as WorkspaceEvent
    const n = historyOf(emptyWorkspace(), [...shop, note]).states.at(-1)!.model.objects.at(-1)!.id
    const said = await inBoth(emptyWorkspace(), [...shop, note], [
      { name: 'detach_note', args: { note_id: n } },
      { name: 'attach_note', args: { note_id: n, box_id: s } },
      { name: 'attach_note', args: { note_id: n, box_id: s } },
      { name: 'move_boxes', args: { moves: [{ box_id: s, x: 0, y: 600 }] } },
      { name: 'read_diagram', args: {} },
      { name: 'detach_note', args: { note_id: n } },
      { name: 'attach_note', args: { note_id: s, box_id: b } },
      { name: 'attach_note', args: { note_id: n, box_id: n } },
      { name: 'attach_note', args: { note_id: n, box_id: 'nobody' } },
      { name: 'detach_note', args: { note_id: 'nobody' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'That sticky note is not stuck on a box.' })
    expect(said[6]).toEqual({ refused: `Box ${s} is no sticky note.` })
    expect(said[7]).toEqual({ refused: 'A sticky note sticks on a box that is no sticky note.' })
  })

  it('adds ports to a box and to the frame of the opened box, refusing a note', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_port', args: { box_id: s, name: 'api' } },
      { name: 'add_port', args: { box_id: s, name: ' in ', at: { x: 0, y: 60 }, uml: { type: ' Api ', multiplicity: '1..*', provided: ['IOrder'], required: [' IPay '] } } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_port', args: { box_id: s, name: 'out', at: { x: 500, y: 500 } } },
      { name: 'read_diagram', args: {} },
      { name: 'add_port', args: { box_id: b, name: 'x' } },
      { name: 'add_port', args: { box_id: 'nobody', name: 'x' } },
      { name: 'add_port', args: { box_id: s, name: '', uml: { type: '', provided: 'IOrder' } } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'api', box_id: s } })
    expect(said[5]).toEqual({ refused: `Box ${b} is not on this view.` })
  })

  it('tags boxes, renames and deletes tags and their groups (J12)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'tag_box', args: { box_id: s, group: ' Team ', tag: ' Red ' } },
      { name: 'tag_box', args: { box_id: b, group: 'Team', tag: 'Blue' } },
      { name: 'tag_box', args: { box_id: s, group: 'Team', tag: 'Blue' } },
      { name: 'tag_box', args: { box_id: s, group: 'Layer', tag: 'Edge' } },
      { name: 'read_workspace', args: {} },
      { name: 'rename_tag', args: { tag_id: 't1', name: 'Green' } },
      { name: 'rename_tag_group', args: { group_id: 'g1', name: 'Layer' } },
      { name: 'rename_tag_group', args: { group_id: 'g1', name: 'Owners' } },
      { name: 'untag_box', args: { box_id: s, tag_id: 't2' } },
      { name: 'untag_box', args: { box_id: s, tag_id: 'nope' } },
      { name: 'delete_tag', args: { tag_id: 't1' } },
      { name: 'delete_tag_group', args: { group_id: 'g2' } },
      { name: 'delete_tag', args: { tag_id: 'nope' } },
      { name: 'delete_tag_group', args: { group_id: 'nope' } },
      { name: 'tag_box', args: { box_id: 'nobody', group: 'A', tag: 'B' } },
      { name: 'tag_box', args: { box_id: s, group: '', tag: 'x'.repeat(201) } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, box_id: s, tags: [{ group: 'Team', tag: 'Red' }] } })
    expect(said[9]).toEqual({ refused: 'Unknown tag: nope. read_workspace lists tag_groups with their tag IDs.' })
    expect(said[13]).toEqual({ refused: 'Unknown group of tags: nope. read_workspace lists tag_groups.' })
  })

  it('leaves boxes off a view and shows them again, and takes boxes off an added view (J71, J91)', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent], [
      { name: 'leave_off_view', args: { box_ids: [b] } },
      { name: 'read_diagram', args: {} },
      { name: 'show_on_view_again', args: { box_id: b } },
      { name: 'show_on_view_again', args: { box_id: b } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c } },
      { name: 'leave_off_view', args: { box_ids: [b] } },
      { name: 'leave_off_view', args: { box_ids: [c] } },
      { name: 'remove_boxes_from_view', args: { box_ids: [c] } },
      { name: 'create_view', args: { name: 'Only the app', copy: true } },
      { name: 'remove_boxes_from_view', args: { box_ids: [c] } },
      { name: 'read_diagram', args: {} },
      { name: 'leave_off_view', args: { box_ids: ['nobody'] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ answer: { left_off: [b] } })
    expect(said[3]).toEqual({ refused: `Box ${b} is not left off this view. read_diagram lists left_off.` })
    expect(said[8]).toEqual({ refused: 'This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.' })
  })

  it('takes off a deployment node\'s first view only the instances deployed in it (J91)', async () => {
    const server: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Server', at: { x: 0, y: 400 } } as WorkspaceEvent
    const node = historyOf(emptyWorkspace(), [...shop, server]).states.at(-1)!.model.objects.at(-1)!.id
    const said = await inBoth(emptyWorkspace(), [...shop, server], [
      { name: 'open_view', args: { inside_box_id: node } },
      { name: 'place_box', args: { box_id: s } },
      { name: 'add_box', args: { name: 'Disk', kind: 'infrastructureNode' } },
      { name: 'read_diagram', args: {} },
      { name: 'remove_boxes_from_view', args: { box_ids: [s, 'Disk'] } },
      { name: 'remove_boxes_from_view', args: { box_ids: [s] } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { id: s } })
    expect(said[4]).toEqual({ refused: 'This is the first view of its scope: use delete_boxes here, or take off only boxes deployed in this node.' })
    expect(said[5]).toEqual({ answer: { changed: true } })
  })

  it('places a box on another view, duplicates boxes beside their originals and moves a box into another (J121)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'create_view', args: { name: 'Sales' } },
      { name: 'place_box', args: { box_id: s, at: { x: 40, y: 40 } } },
      { name: 'place_box', args: { box_id: s } },
      { name: 'place_box', args: { box_id: b } },
      { name: 'place_box', args: { box_id: 'nobody' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'duplicate_boxes', args: { box_ids: [s, b] } },
      { name: 'duplicate_boxes', args: { box_ids: ['nobody'] } },
      { name: 'move_box_into', args: { box_id: b, into_box_id: s } },
      { name: 'move_box_into', args: { box_id: b, into_box_id: s } },
      { name: 'move_box_into', args: { box_id: s, into_box_id: b } },
      { name: 'move_box_into', args: { box_id: b } },
      { name: 'move_box_into', args: { box_id: s } },
      { name: 'move_box_into', args: { box_id: 'nobody' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[2]).toEqual({ refused: 'That box is already on this view or cannot be placed here.' })
    expect(said[9]).toEqual({ refused: `Box ${b} cannot move into ${s}: not into itself, a box inside it, or the box it stands in already.` })
    expect(said[12]).toEqual({ refused: `Box ${s} cannot move out to the top: it stands there already.` })
  })

  it('draws relationships, labels them right after (one change), colours and dashes them and deletes them', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: b, to: s } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', label: ' Buys from ', technology: 'HTTPS' } },
      { name: 'read_history', args: {} },
      { name: 'add_relationship', args: { from: s, to: s, label: 'Retries' } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', label: '' } },
      { name: 'edit_relationship', args: { relationship_id: 'c2' } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', label: 'Pays', sysml: null } },
      { name: 'set_relationship_color', args: { relationship_id: 'c1', color: 'red' } },
      { name: 'set_relationship_color', args: { relationship_id: 'c1', color: null } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'dashed' } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'solid' } },
      { name: 'read_diagram', args: {} },
      { name: 'add_relationship', args: { from: b, to: 'nobody' } },
      { name: 'edit_relationship', args: { relationship_id: 'nope', label: 'x' } },
      { name: 'set_relationship_line', args: { relationship_id: 'c1', line: 'wavy' } },
      { name: 'delete_relationships', args: { relationship_ids: ['c1', 'nope'] } },
      { name: 'delete_relationships', args: { relationship_ids: ['c1', 'c2'] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: 'c1', from: b, to: s } })
    expect(said[13]).toEqual({ refused: 'These boxes cannot be connected on this view. Check the diagram and their IDs.' })
    expect(said[14]).toEqual({ refused: 'Unknown relationship: nope.' })
    expect(coreUnported(emptyWorkspace(), 'add_relationship', { from: 'a', to: 'b', uml: { metaclass: 'Association' } })).toContain('uml')
  })

  it('groups boxes in frames, edits and nests them, takes boxes out and deletes frames', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'group_boxes', args: { box_ids: [s, b], name: ' Ours ', description: 'What we run', color: 'teal' } },
      { name: 'group_boxes', args: { box_ids: [s], style: 'awsRegion', opacity: 40 } },
      { name: 'read_diagram', args: {} },
      { name: 'edit_group', args: { group_id: 'g1', parent_group_id: 'g2' } },
      { name: 'edit_group', args: { group_id: 'g2', name: 'Region one', style: '', color: '', opacity: 0, parent_group_id: '' } },
      { name: 'edit_group', args: { group_id: 'nope' } },
      { name: 'edit_group', args: { group_id: 'g1', parent_group_id: 'nope' } },
      { name: 'ungroup_boxes', args: { box_ids: [s] } },
      { name: 'delete_group', args: { group_id: 'g1' } },
      { name: 'delete_group', args: { group_id: 'g1' } },
      { name: 'group_boxes', args: { box_ids: [s] } },
      { name: 'group_boxes', args: { box_ids: ['nobody'], name: 'X' } },
      { name: 'group_boxes', args: { box_ids: [s], name: 'X', opacity: 101, style: 'nope' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toMatchObject({ answer: { name: 'Region', style: 'awsRegion' } })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool group_boxes: Supply a name or a style.' })
    expect(said[11]).toEqual({ refused: 'These boxes cannot all be grouped on this view.' })
  })

  it('makes views and System Context views, renames and deletes them, and sets their notation and boundary', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), nested, [
      { name: 'create_view', args: { name: ' Sales ', copy: true } },
      { name: 'rename_view', args: { view_id: 'view-1', name: 'Selling' } },
      { name: 'set_view_notation', args: { notation: 'umlClass' } },
      { name: 'set_view_notation', args: { notation: 'none' } },
      { name: 'set_view_notation', args: { notation: 'c4' } },
      { name: 'delete_view', args: { view_id: 'view-1' } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'create_view', args: { context_of: c } },
      { name: 'rename_view', args: { view_id: ROOT_VIEW_ID, name: 'X' } },
      { name: 'delete_view', args: { view_id: 'nowhere' } },
      { name: 'create_view', args: {} },
      { name: 'create_view', args: { name: 'A', context_of: s } },
      { name: 'create_view', args: { name: 'A', inside_box_id: s } },
      { name: 'open_view', args: { inside_box_id: c } },
      { name: 'set_enclosing_boundary', args: { shown: false } },
      { name: 'set_enclosing_boundary', args: { shown: true } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'set_enclosing_boundary', args: { shown: true } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Sales', kind: 'view' } })
    expect(said[9]).toMatchObject({ refused: expect.stringContaining('does not stand on the Overview by itself') })
    expect(said[10]).toEqual({ refused: 'Choose an added view. Its first view cannot be renamed or deleted.' })
    expect(said[19]).toEqual({ refused: 'Open the view inside a box that stands in another box: only there is a box around to draw.' })
    expect(coreUnported(historyOf(emptyWorkspace(), shop).states.at(-1)!, 'create_view', { name: 'A', sysml: {} })).toContain('sysml')
  })

  it('says what an entry of the key means, and takes it off (J92)', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'set_box_color', args: { box_id: s, color: 'blue' } },
      { name: 'set_key_meaning', args: { entry_id: 'kind:person', meaning: ' The buyers ' } },
      { name: 'set_key_meaning', args: { entry_id: 'fill:blue', meaning: 'Changes in this release' } },
      { name: 'read_diagram', args: {} },
      { name: 'set_key_meaning', args: { entry_id: 'kind:person', meaning: '' } },
      { name: 'set_key_meaning', args: { entry_id: 'kind:nope', meaning: 'x' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { id: 'kind:person', label: 'Person', meaning: 'The buyers' } })
    expect(said[5]).toEqual({ refused: 'The key of this diagram has no entry kind:nope: read_diagram lists its entries.' })
  })

  it('changes the kind of a box, saying what it dropped, and refuses in the model\'s words (#58, J122)', async () => {
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'objectEdited', object: s, name: 'Shop', details: { technology: 'Go', external: true } } as WorkspaceEvent], [
      { name: 'change_box_kind', args: { box_id: s, kind: 'box' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'container', shape: 'cylinder', technology: ' Postgres ' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'container', shape: 'cylinder', technology: 'Postgres' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'person', shape: 'cylinder' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', shape: 'stickyNote' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'person', technology: 'Go' } },
      { name: 'change_box_kind', args: { box_id: 'nobody', kind: 'box' } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'nope' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'person' } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: s, kind: 'box', dropped: ['"external"'] } })
    expect(said[8]).toMatchObject({ answer: { id: b, kind: 'person', dropped: ['its technology "Postgres"'] } })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('already') })
    expect(said[4]).toMatchObject({ refused: expect.stringContaining('holds 1 box, and a sticky note holds none.') })
    expect(said[6]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('changes a box into a UML or SysML element by its metaclass, a pseudostate with its kind', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Class' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate', kind: 'initial' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartDefinition' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartUsage' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', uml: { metaclass: 'Class' }, sysml: { metaclass: 'PartUsage' } } },
      { name: 'read_history', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: b, kind: 'box', uml: { metaclass: 'Class' } } })
    expect(said[3]).toMatchObject({ answer: { id: s, sysml: { metaclass: 'PartDefinition' } } })
    // A metaclass the core cannot check in zod's words is not ported, nor anything else given with it.
    expect(coreUnported(emptyWorkspace(), 'change_box_kind', { box_id: 'A', kind: 'box', uml: { metaclass: 'Nope' } })).toContain('uml')
    expect(coreUnported(emptyWorkspace(), 'change_box_kind', { box_id: 'A', kind: 'box', sysml: { metaclass: 'PartUsage', name: 'x' } })).toContain('sysml')
  })

  it('says in the history all a kind change dropped, the last after "and"', async () => {
    const node: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Host', details: { technology: 'Linux', instances: '2' }, at: { x: 0, y: 400 } } as WorkspaceEvent
    const said = await inBoth(emptyWorkspace(), [node], [
      { name: 'change_box_kind', args: { box_id: 'Host', kind: 'box' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { dropped: ['its technology "Linux"', 'its instances "2"'] } })
    expect(JSON.stringify(said[1])).toContain('without its technology \\"Linux\\" and its instances \\"2\\"')
  })

  it('names a sticky note by its first line cut at 80, and measures texts in characters as zod does', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'x', shape: 'stickyNote', description: `> ${'Remember the bank. '.repeat(6)}\nmore`, at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'é'.repeat(200) } },
      { name: 'add_box', args: { name: '😀'.repeat(200) } },
      { name: 'add_box', args: { name: '😀'.repeat(201) } },
      { name: 'delete_boxes', args: { box_ids: ['a', 'a', 5] } },
      { name: 'delete_boxes', args: { box_ids: ['a', 'a', ''] } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[1]).toMatchObject({ answer: { name: 'é'.repeat(200) } })
    expect(said[2]).toMatchObject({ answer: { name: '😀'.repeat(200) } })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: name: Too big: expected string to have <=200 characters' })
    expect(said[4]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids.2: Invalid input: expected string, received number' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_boxes: box_ids.2: Too small: expected string to have >=1 characters, box_ids: Use each ID once.' })
    expect(JSON.stringify(said[6])).toContain(`"${'Remember the bank. '.repeat(4)}Reme"`)
  })

  it('finds where a box is used: its views, relationships, flows and deployments (J88)', async () => {
    const c = inner()
    const said = await inBoth(emptyWorkspace(), [...nested, { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s, label: 'Buys' } as WorkspaceEvent], [
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_relationship', args: { from: b, to: c, label: 'Uses' } },
      { name: 'find_usages', args: { box_id: s } },
      { name: 'find_usages', args: { box_id: c } },
      { name: 'find_usages', args: { box_id: b } },
      { name: 'find_usages', args: { box_id: 'nobody' } },
    ])
    expect(said[2]).toMatchObject({ answer: { box: { id: s, name: 'Shop', kind: 'softwareSystem' } } })
    expect(said[5]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('names the file of a view titled beyond ASCII as the reference does, its letters decomposed (NFKD)', async () => {
    const titles = ['Café Größe', 'ﬁnance ½ ²', '東京 map', '🙂 shop 🙂', 'İstanbul Ǆemal', 'Ångström — naïve', 'ＦＵＬＬ ｗｉｄｔｈ', 'Ⅻ ℌ ㎏', '한국어', 'ᾅ ǖ ṩ', '😀😀', 'Zalgo z̷̢a̶l̴g̵o', 'Σίσυφος']
    const calls: Call[] = titles.flatMap((name) => [
      { name: 'create_view', args: { name } },
      { name: 'export_diagram', args: { format: 'svg' } },
    ])
    const said = await inBoth(emptyWorkspace(), shop, calls)
    const names = said.filter((one, i) => i % 2 === 1).map((one) => (one as { answer: { file_name: string } }).answer.file_name)
    // An added view of the Overview is titled "Overview: <its name>".
    expect(names).toEqual(titles.map((title) => fileName(`Overview: ${title}`, 'svg')))
    expect(names.slice(0, 3)).toEqual(['overview-cafe-gro-e.svg', 'overview-finance-1-2-2.svg', 'overview-map.svg'])
    expect(fileName('😀 東京 ²', 'svg')).toBe('2.svg')
  })
})

/** headless.spec.ts's cases that start with add_box (#114), on the core too: the same calls in both, compared after each. */
describe('a session with no editor, on the core (headless.spec.ts, #119)', () => {
  it('adds a box as the editor does: on the open view, logged as the agent\'s', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 100, y: 60 } } }])
    expect(said[0]).toMatchObject({ answer: { name: 'Shop', kind: 'softwareSystem' } })
  })

  it('places a box asked for nowhere in particular on the grid', async () => {
    await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop' } }, { name: 'read_diagram', args: {} }])
  })

  it('edits, connects and reads the diagram, with the key of what is on it', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'read_workspace', args: {} },
    ])
    const [shopAt, buyerAt] = [(said[0] as Answered).answer['id'], (said[1] as Answered).answer['id']]
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'edit_box', args: { box_id: shopAt, name: 'Bookshop', description: 'Sells books' } },
      { name: 'add_relationship', args: { from: buyerAt, to: shopAt, label: 'Buys from' } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('grows a card whose new text needs more room, as the core measures it', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'edit_box', args: { box_id: 'Shop', description: 'A long text' } },
    ])
    const id = (said[0] as Answered).answer['id']
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'edit_box', args: { box_id: id, description: 'A long text that needs a second line, and a third, and more lines still, as the card grows with it to hold all of it.' } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('opens the view inside a box, and works there', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } }])
    const id = (said[0] as Answered).answer['id']
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'open_view', args: { inside_box_id: id } },
      { name: 'add_box', args: { name: 'Web app', kind: 'container', at: { x: 0, y: 0 } } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('duplicates beside the originals, clear of each other', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'A', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'B', at: { x: 0, y: 200 } } },
    ])
    const [a, b] = said.map((one) => (one as Answered).answer['id'])
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'A', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'B', at: { x: 0, y: 200 } } },
      { name: 'duplicate_boxes', args: { box_ids: [a, b] } },
      { name: 'read_diagram', args: {} },
    ])
  })

  it('goes back in the history and forward again', async () => {
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', at: { x: 400, y: 0 } } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('connects what it added and exports the view as SVG (mermaid and XMI are not ported yet)', async () => {
    await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Shop', kind: 'softwareSystem', at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Buyer', kind: 'person', at: { x: 400, y: 0 } } },
      { name: 'read_workspace', args: {} },
      { name: 'export_diagram', args: { format: 'svg' } },
    ])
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
