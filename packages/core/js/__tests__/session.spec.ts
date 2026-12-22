// The session and its commands in the core (#119, stage 2.6 of #105) against the reference:
// apps/web's `sessionEditor` over `memoryStore` (#114), the agent's tools run by `runAgentTool`.
// A session is a history, the open view, the reader's lens, notes hidden and locked; the tools
// answer on it in the reference's words, byte for byte. The reference is measured with the core's
// own widths (coreMeasure.ts), so that what depends on the size of text compares exactly, and lays
// out with the layout engine's own module, where the core has the engine linked in.
//
// The check: sequences of tool calls, from the corpus's chains of changes made into histories and
// seeded at random by family, run on a session in the core and on the reference; after each call
// the answer, the workspace, the history's place and the open view compared, every family above a
// floor. Then each tool by hand at least once, with its refusals, and that the core runs every tool
// the reference has.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { BOX_SHAPES, CARD, DECISION_STATUSES, ELEMENT_KINDS, EXAMPLES, FILL_COLOURS, GROUP_STYLES, INTERACTION_OPERATORS, LINE_COLOURS, MESSAGE_KINDS, PSEUDOSTATE_KINDS, ROOT_VIEW_ID, SYSML_METACLASSES, UML_METACLASSES, VIEW_NOTATIONS, applyEvent, breadcrumb, combinedFragments, dayOf, diagramOfView, diagramTitle, emptyWorkspace, interactionMessages, interactionOfView, record, startHistory, goTo, viewTitle, checkWorkspace, hintKey, nestedCards, xmiFormat } from '@drillgram/model'
import type { History, Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { parseSysml, readSysmlDiagram, sysmlLayoutText } from '@drillgram/model/sysml-text'
import { runAgentTool } from '../../../../apps/web/src/lib/agentEditor'
import { agentTools, parseAgentTool } from '../../../../apps/web/src/lib/agentTools'
import { memoryStore } from '../../../../apps/web/src/session/memoryStore'
import { sessionEditor } from '../../../../apps/web/src/session/editor'
import { openedOf } from '../../../../apps/web/src/session/session'
import type { Platform, Session } from '../../../../apps/web/src/session/session'
import { hiddenOf } from '../../../../apps/web/src/scene/reader'
import type { TagLens } from '../../../../apps/web/src/scene/reader'
import { LABEL_FONT, labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { svgOf as listSvg } from '../../../../apps/web/src/export/svg'
import { facesUsed, parseFaces } from '../../../../apps/web/src/export/fonts'
import { fileName } from '../../../../apps/web/src/export/download'
import { keyList } from '../../../../apps/web/src/export/key'
import { canonical, firstDifference } from '../canonical'
import { loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { ClientMeasure, Core, SessionPlatform, SessionShown, SessionState, ToolAnswer, ToolOptions } from '../index'
import { clientCounting, coreMeasured, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'
import { corpusCases, namesAlone } from './corpus'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import type { CardText } from '../index'
import { compareRooms, probePage } from './cardProbe'
import type { CardKind } from './cardProbe'
import { kindOf, markdownOf, sysmlOf, umlOf } from './cardKinds'
import { broken as brokenText, corpusViews, filterOf, importedViews, namesOf, piecesOf, placedText, sysmlTexts } from './sysmlTexts'
import { asked, withSysmlWorker } from './sysmlWorker'
import { broken, maker, recordedOcl, vocabulary, written } from './oclTexts'
import { heldSet, outsideClient, outsidePlatform, standInForTheOutside, withOutside } from './outside'
import type { OtherWorkspace, Outside, OutsideSet } from './outside'
import { flatWorld, framedWorld, nestedWorld, ruledIn } from './arrangeWorlds'
import { madeText, recordedTexts } from './mermaidTexts'
import type { Kind } from './mermaidTexts'
import { madeD2 } from './d2Texts'
import { madeCompose } from './composeTexts'
import { PUML_KINDS, madePlantUml, recordedPlantUml } from './plantumlTexts'
import { recordedDrawings } from './drawingTexts'
import { madeExcalidraw } from './excalidrawTexts'
import { madeDrawio } from './drawioTexts'
import { laidOut as laidOutXmi, madeXmi, recordedXmi } from './xmiTexts'
import techIcons from 'virtual:tech-icons'
import { library } from '../../../../apps/web/tech-icons.vite'
import { ICON_NAMES, iconifyText, libraries, svgText } from './pictures'
import { composeText } from './composeFiles'
import { sysmlLineWorld, sysmlWorld, umlLineWorld, umlWorld, worldOf } from './worlds'

let core: Core
let measured: CoreMeasured
/** The layout engine of the reference: the engine's own module, as the web app runs it. The core has it linked in. */
let engine: LayoutEngine
/** How often the reference had its engine arrange something, and how often that refused. */
const arranged = { asked: 0, refused: 0 }
beforeAll(async () => {
  const loaded = await loadLayoutEngine(await readFile(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  engine = {
    ...loaded,
    arrange: (request) => {
      arranged.asked++
      try {
        return loaded.arrange(request)
      } catch (error) {
        arranged.refused++
        throw error
      }
    },
  }
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
})

// The reference asks a worker what a SysML view's filters say (sysmlWorker.ts: the app's own, on this thread).
withSysmlWorker()

/** The clock of every change a tool makes, in both. */
const AT = '2026-12-21T12:00:00.000Z'
/** The day a decision is dated by (`dayOf(new Date())`, the client's own calendar), the same in both. */
const TODAY = dayOf(new Date(AT))

/**
 * The reference dates a decision by the clock and names what a comment makes by
 * `crypto.randomUUID` (agentEditor.ts): the clock stands at AT here, and each call is given fresh
 * ids of its own, which the reference takes in turn and the core is given alike (`ids`).
 */
let fresh: string[] | undefined
let freshMade = 0
beforeAll(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(AT) })
  const randomUUID = globalThis.crypto.randomUUID.bind(globalThis.crypto)
  vi.spyOn(globalThis.crypto, 'randomUUID').mockImplementation(() => {
    // Outside a call of the reference (the core's own default ids), the real ones.
    if (fresh === undefined) return randomUUID()
    const next = fresh.shift()
    if (next === undefined) throw new Error('the reference asked for more fresh ids than a call is given')
    return next as ReturnType<typeof crypto.randomUUID>
  })
})
afterAll(async () => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  await (await probing)?.browser.close()
})

/**
 * Every card the reference's platform sized. The reference sizes a card with the core's own
 * cardRoom (the page's cardRoom.ts needs a page), so comparing the two sessions says nothing of the
 * room itself: `roomsAsTheWebApp` then holds the core's room of each card to apps/web's cardRoom.ts
 * in Chromium, with the app's stylesheet (cardProbe.ts, as textBrowser.spec.ts does).
 */
const roomed: CardText[] = []
let probing: Promise<{ browser: Browser; page: Page }> | undefined

/** The cards sized since `from`, each once, compared with cardRoom.ts in Chromium. */
async function roomsAsTheWebApp(from = 0) {
  probing ??= probePage(chromium)
  const { page } = await probing
  const cards = [...new Map(roomed.slice(from).map((card) => [JSON.stringify(card), card])).values()]
  return compareRooms(core, page, cards, kindOf)
}
/** Two fresh ids for a call, shaped as crypto.randomUUID's and never the same twice. */
function freshIds(): string[] {
  freshMade += 2
  return [freshMade - 2, freshMade - 1].map((n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`)
}
/** What the core is given besides the arguments: the clock, the day and the call's fresh ids. */
const given = (ids: readonly string[]) => ({ at: AT, day: TODAY, ids })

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
  readonly session: Session

  constructor(start: Workspace | History, client: ClientMeasure, readonly outside: Outside = {}) {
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
        roomed.push(card as CardText)
        const room = core.text.cardRoom(card, client)
        // Where the core does not lay the text out it says so, and nothing is compared; else it had no
        // need of the room (a change refused before its cards are sized), which then says nothing.
        if ('unported' in room) return CARD
        // The page's cardRoom gives CARD itself for a card of its size, which addBoxEvent keeps no size for.
        return room.width === CARD.width && room.height === CARD.height ? CARD : (room as Size)
      },
      labelSize: (text) => labelBox(this.measure(text, LABEL_FONT)),
      engine: () => engine,
      iconTitle: (name) => this.given.iconTitles[name] ?? name,
      ...outsidePlatform(outside, this.store.workspace),
    }
    this.session = session
    this.editor = sessionEditor(session, platform)
  }

  /**
   * A tool as the reference runs it. SVG is the one exception: `svgOf` (export/download.ts) needs
   * a page (canvas to measure, `document.fonts`, `fetch` for icons and font files), so the honest
   * equivalent is what it does with them: the display list of the scene, measured with the core's
   * widths, written by export/svg.ts with the faces its texts use and the pictures the client has.
   */
  async call(name: string, args: unknown, ids: readonly string[] = []): Promise<Said> {
    fresh = [...ids]
    withOutside(this.outside)
    try {
      const tool = await parseAgentTool({ name, args })
      if (tool.name === 'export_diagram' && tool.args.format === 'svg') return { answer: this.svg() }
      return { answer: JSON.parse(JSON.stringify(await runAgentTool(tool, this.editor, new AbortController().signal))) }
    } catch (error) {
      return { refused: (error as Error).message }
    } finally {
      fresh = undefined
    }
  }

  svg() {
    const workspace = this.editor.workspace()
    const icons = new Map(Object.entries(this.given.icons))
    const list = displayListOf(this.editor.exportScene(), { measure: this.measure, icons: new Set(icons.keys()) })
    const fonts = facesUsed(list, PAGE_FACES).map((face) => ({ name: face.name, weight: face.weight, range: face.range, url: faceUrl(face.file) }))
    return { file_name: fileName(viewTitle(workspace, this.editor.view().id), 'svg'), format: 'svg', text: listSvg(list, { fonts, icons }) }
  }

  state(): Omit<SessionState, 'undoFloor'> {
    const history = this.store.history.value
    return { view: this.view, cursor: history.cursor, length: history.log.length, log: history.log, comments: [...history.comments], workspace: this.store.workspace.value }
  }

  /** What a client shows around the open view: the workspace with it opened, its titles, the way down to it, how the reader looks at it. */
  shown(): SessionShown {
    const { workspace, view } = openedOf(this.session)
    const hidden = hiddenOf(workspace, this.lens)
    return {
      workspace,
      view: view.id,
      title: diagramTitle(workspace, view.id),
      name: viewTitle(workspace, view.id),
      breadcrumb: breadcrumb(workspace, view.id),
      lens: this.lens,
      notesHidden: this.notesHidden,
      locked: this.locked,
      hidden: workspace.model.objects.map((object) => object.id).filter((id) => hidden.has(id)),
      // No camera is set and nothing selected here: canvasSession.spec.ts has those.
      camera: null,
      left: null,
      selection: { cards: [] },
    }
  }
}

/** The same start in both: a history, its cursor where it is. */
function bothOf(history: History, client: ClientMeasure, outside?: Outside) {
  const reference = new Reference(history, client, outside)
  const opened = core.sessions.open({ history: { base: history.base, log: history.log, cursor: history.cursor, comments: history.comments } })
  if (typeof opened !== 'number') throw new Error(`the core does not open the history: ${JSON.stringify(opened)}`)
  return { reference, handle: opened }
}

standInForTheOutside()

const coreSaid = (answer: ToolAnswer): Said => {
  if ('needs' in answer) throw new Error(`the core still needs widths: ${JSON.stringify(answer.needs)}`)
  if ('wants' in answer) throw new Error(`the core still wants: ${JSON.stringify(answer.wants)}`)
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
/** Changes a family's start gets besides the chain's, on the workspace where the history stands. */
type Prepare = (random: () => number, ws: Workspace) => WorkspaceEvent[]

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
 * with the rooms of every kind of card ported (slice 3c: boxes 1200, lines 1200, tags 1121, groups
 * 1200, views 1200, editArguments 1200, of 1200 each; no sequence ends early, tags has calls that
 * only set the lens): never lowered; raised as slices port more.
 */
const EDIT_FLOORS: Record<Edit, number> = { boxes: 1180, lines: 1180, tags: 1100, groups: 1180, views: 1180, editArguments: 1180 }

/** A path with its list positions left out: where differences of one kind gather. */
const pathKind = (said: string) => said.split(':')[0]!.replace(/\[\d+\]/g, '[]')

/** What a seeded run of families measured: calls compared by family, what the core did not run, what differed. */
interface Measured<F extends string> {
  compared: Map<F, number>
  /** Calls the core answered (not refused), by tool. */
  answered: Map<string, number>
  unported: Map<string, number>
  report: string
  /** What the session showed after a call: how often inside a box, with boxes hidden, looked at another way. */
  shown: { compared: number; inside: number; hidden: number; anew: number }
}

/** Seeded sequences of calls, each start one family's: after each call the answer and the session compared. */
async function runFamilies<F extends string>(
  families: Record<F, FamilyOf>,
  seed: number,
  starts: number,
  prepare: Partial<Record<F, Prepare>> = {},
  /** Families that start from workspaces of their own, not the corpus's; what sees each answer compared, with the view open before; what a session finds outside itself. */
  { bases = {}, saw, outside }: { bases?: Partial<Record<F, readonly Chain[]>>; saw?: (name: string, answer: Record<string, unknown>, before: string, reference: Reference) => void; outside?: (random: () => number) => Outside } = {},
): Promise<Measured<F>> {
  const all = chains().filter(({ file }) => !namesAlone(file))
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
  const shown = { compared: 0, inside: 0, hidden: 0, anew: 0 }
  const names = Object.keys(families) as F[]
  for (let start = 0; start < starts; start++) {
    const family = names[start % names.length]!
    const chain = pick(random, bases[family] ?? all)
    let history = historyOf(chain.base, chain.events)
    history = goTo(history, Math.floor(random() * (history.log.length + 1)))
    // Some families start from more of what they work on: changes the model makes, recorded after the cursor.
    for (const event of prepare[family]?.(random, history.states[history.cursor]!) ?? []) {
      try {
        history = record(history, event, AT)
      } catch {
        // The model refuses it: the start goes without.
      }
    }
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(history, client.measure, outside?.(random))
    const around = outsideClient(reference.outside)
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
        const ids = freshIds()
        const theirs = await reference.call(call.name, call.args, ids)
        const ours = coreSaid(await core.sessions.toolLater(handle, call.name, call.args, given(ids), client.measure, around))
        if ('unported' in ours) {
          unported.set(ours.unported, (unported.get(ours.unported) ?? 0) + 1)
          break
        }
        compared.set(family, (compared.get(family) ?? 0) + 1)
        if ('answer' in ours) answered.set(call.name, (answered.get(call.name) ?? 0) + 1)
        if ('answer' in ours && 'answer' in theirs) saw?.(call.name, ours.answer as Record<string, unknown>, now.view, reference)
        if (canonical(ours) !== canonical(theirs)) differs(`${family} ${call.name}`, firstDifference(ours, theirs) ?? '$', where)
        // The tools of constraints, create_view and the imports answer in the reference's order of keys too (canonical sorts them).
        else if (inOrder(call.name) && JSON.stringify(ours) !== JSON.stringify(theirs)) differs(`${family} ${call.name}`, `the order of keys: ${JSON.stringify(ours).slice(0, 300)}`, where)
        const state = core.sessions.state(handle, now.length)
        const { log, ...rest } = reference.state()
        const said = { ...state, log: [] as unknown[] }
        const want = { ...rest, log: [] as unknown[] }
        delete (said as Partial<SessionState>).undoFloor
        if (canonical(said) !== canonical(want)) differs(`${family} state after ${call.name}`, firstDifference(said, want) ?? '$', where)
        if (canonical(state.log) !== canonical(log.slice(now.length))) differs(`${family} log after ${call.name}`, firstDifference(state.log, log.slice(now.length)) ?? '$', where)
        // What an import writes to the log is in the reference's order of keys too: its places are lists of them.
        else if (/^import_/.test(call.name) && JSON.stringify(state.log) !== JSON.stringify(log.slice(now.length))) differs(`${family} log after ${call.name}`, `the order of keys: ${JSON.stringify(state.log).slice(0, 2000)} not ${JSON.stringify(log.slice(now.length)).slice(0, 2000)}`, where)
        const [seen, meant] = [core.sessions.shown(handle), reference.shown()]
        if (canonical(seen) !== canonical(meant)) differs(`${family} shown after ${call.name}`, firstDifference(seen, meant) ?? '$', where)
        shown.compared++
        if (meant.breadcrumb.length > 1) shown.inside++
        if (meant.hidden.length > 0) shown.hidden++
        if (meant.workspace !== reference.store.workspace.value) shown.anew++
      }
    } finally {
      core.sessions.free(handle)
    }
  }
  const report = [...differing].map(([kind, { count, first }]) => `${count}× ${kind}\n    ${first}`).join('\n')
  return { compared, answered, unported, report, shown }
}

/** Boxes given tags of two groups, for a lens to focus on and hide: hardly a workspace of the corpus has any. */
const tagged: Prepare = (random, ws) =>
  ws.model.objects
    .filter(() => random() < 0.5)
    .slice(0, 6)
    .map((object) => {
      const [group, tag] = pick(random, [['Team', 'Red'], ['Team', 'Blue'], ['Stage', 'Now']] as const)
      return { type: 'objectTagged', object: object.id, group, tag } as WorkspaceEvent
    })

describe('the session in the core against sessionEditor (#119)', () => {
  it('runs seeded sequences of tool calls on the corpus\'s histories as the reference does', async () => {
    const { compared, unported, report, shown } = await runFamilies(FAMILIES, 119, 840, { lens: tagged })
    console.log(`session shown: ${JSON.stringify(shown)}`)
    console.log(`session: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    // Every family compared often enough to say something; set from what was measured on 2026-12-21.
    const families = Object.keys(FAMILIES) as Family[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(FLOORS)) expect(compared.get(family as Family), family).toBeGreaterThan(floor)
    // What the session shows was compared inside boxes, with boxes hidden and on views opened anew
    // (about half of what was measured on 2026-12-22).
    expect(shown.inside, 'shown inside a box').toBeGreaterThan(450)
    expect(shown.hidden, 'shown with boxes hidden').toBeGreaterThan(120)
    expect(shown.anew, 'shown on a view opened anew').toBeGreaterThan(400)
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
 * The fewest calls compared per family, a tenth below what was measured on 2026-12-22 (navigate
 * 1400, history 1400, workspace 1400, lens 895, export 647, arguments 1400; lens and export stop
 * at an export the core does not write yet), as every new test of the model moves the draws: a tool
 * that stops being ported, or a family that stops being drawn, fails here. Never lowered; raised as slices port more.
 */
const FLOORS: Record<Family, number> = { navigate: 1350, history: 1350, workspace: 1350, lens: 800, export: 580, arguments: 1350 }

/** Both sessions from a workspace (and events after it), the same calls compared one by one. */
async function inBoth(base: Workspace, events: readonly WorkspaceEvent[], calls: readonly (Call | ((said: Said[]) => Call))[], outside?: Outside) {
  const client = clientCounting(measured)
  const { reference, handle } = bothOf(historyOf(base, events), client.measure, outside)
  const around = outsideClient(reference.outside)
  core.sessions.set(handle, { platform: { faces: FACES } })
  const said: Said[] = []
  try {
    for (const next of calls) {
      // A call may name what an earlier one made (a comment thread's fresh id).
      const call = typeof next === 'function' ? next(said) : next
      if ('set' in call) {
        Object.assign(reference, call.set)
        core.sessions.set(handle, { lens: reference.lens, notesHidden: reference.notesHidden, locked: reference.locked, platform: { iconTitles: reference.given.iconTitles, icons: reference.given.icons, faces: FACES } })
        continue
      }
      const ids = freshIds()
      const theirs = await reference.call(call.name, call.args, ids)
      const ours = coreSaid(await core.sessions.toolLater(handle, call.name, call.args, given(ids), client.measure, around))
      expect(ours, `${call.name} ${JSON.stringify(call.args)}`).toEqual(theirs)
      expect(canonical(ours), `${call.name}: the answer, byte for byte`).toBe(canonical(theirs))
      if (inOrder(call.name)) expect(JSON.stringify(ours), `${call.name}: the order of its keys`).toBe(JSON.stringify(theirs))
      const state = core.sessions.state(handle)
      const want = reference.state()
      expect(canonical(state.workspace)).toBe(canonical(want.workspace))
      expect(state.view).toBe(reference.view)
      expect([state.cursor, state.length], `${call.name}: where the history is`).toEqual([want.cursor, want.length])
      expect(canonical(state.log), `${call.name}: the log`).toBe(canonical(want.log))
      expect(canonical(state.comments), `${call.name}: the comments`).toBe(canonical(want.comments))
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

  it('shows the open view: the workspace with it opened, its titles, the way down to it, the lens and what it hides (#116)', () => {
    const team = { id: 'team', name: 'Team', tags: [{ id: 'red', name: 'Red' }, { id: 'blue', name: 'Blue' }] } as NonNullable<Workspace['tags']>[number]
    const base = handMade(
      [
        { id: 'shop', name: 'Shop', kind: 'softwareSystem', external: false, tags: ['red'] },
        { id: 'mail', name: 'Mail', kind: 'softwareSystem', external: true, tags: ['blue'] },
        { id: 'web', name: 'Web', kind: 'container', external: false, parent: 'shop' },
      ] as Workspace['model']['objects'],
      [],
      { tags: [team] },
    )
    const start = startHistory(base)
    const { reference, handle } = bothOf(start, () => [])
    try {
      const first = core.sessions.shown(handle)
      expect(canonical(first)).toBe(canonical(reference.shown()))
      expect(first).toMatchObject({ view: ROOT_VIEW_ID, name: 'Overview', breadcrumb: [{ viewId: ROOT_VIEW_ID, label: 'Overview' }], lens: { focus: [], hidden: [] }, notesHidden: false, locked: false, hidden: [] })
      // Inside the shop, whose view is made as it is opened; focused on the blue ones, looked through the teams.
      const settings = { view: 'inside-shop', lens: { focus: ['blue', 'gone'], hidden: [], perspective: 'team' }, notesHidden: true, locked: true }
      reference.view = settings.view
      Object.assign(reference, { lens: settings.lens, notesHidden: true, locked: true })
      core.sessions.set(handle, settings)
      const inside = core.sessions.shown(handle)
      expect(canonical(inside)).toBe(canonical(reference.shown()))
      expect(inside).toMatchObject({ view: 'inside-shop', name: 'Shop', breadcrumb: [{ label: 'Overview' }, { viewId: 'inside-shop', label: 'Shop' }], lens: settings.lens, notesHidden: true, locked: true, hidden: ['shop', 'web'] })
      // A view that is not there is the Overview, and says so.
      reference.view = 'gone'
      core.sessions.set(handle, { view: 'gone' })
      expect(core.sessions.shown(handle).view).toBe(ROOT_VIEW_ID)
      expect(canonical(core.sessions.shown(handle))).toBe(canonical(reference.shown()))
    } finally {
      core.sessions.free(handle)
    }
    expect(() => core.sessions.shown(handle), 'a session let go').toThrow(`no session ${handle}`)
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

  it('refuses to resize a card into a box that opening the view places', async () => {
    // The Overview as stored has two cards; opening it places the third beside them (syncView).
    const two = handMade([{ id: 'A', kind: 'person', name: 'Customer' }, { id: 'S', kind: 'softwareSystem', name: 'Shop' }] as Workspace['model']['objects'])
    const base = { ...two, model: { ...two.model, objects: [...two.model.objects, { id: 'O', kind: 'softwareSystem', name: 'Order' }] as Workspace['model']['objects'] } }
    const said = await inBoth(base, [], [
      { name: 'resize_box', args: { box_id: 'S', width: 600, height: 120 } },
      { name: 'read_history', args: {} },
      { name: 'resize_box', args: { box_id: 'S', width: 240, height: 140 } },
      { name: 'resize_box', args: { box_id: 'S', width: 600, height: 120 } },
    ])
    // Once a change is stored, the view is as opening it leaves it.
    for (const n of [0, 3]) expect(said[n]).toEqual({ refused: 'At that size the card would reach into another card or a frame; it keeps its size.' })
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

/** The tools of slice 3a (#119): comments, decisions, stereotypes, a constraint deleted, the model's reads. */
const ABOUT_TOOLS = [
  'read_comments', 'add_comment', 'reply_to_comment', 'resolve_comment', 'delete_comment',
  'list_decisions', 'read_decision', 'add_decision', 'edit_decision', 'link_decision', 'unlink_decision', 'supersede_decision', 'delete_decision',
  'define_stereotype', 'apply_stereotype', 'delete_constraint',
  'read_model_graph', 'read_dependency_matrix', 'read_requirements',
] as const

/** What a box is in UML, given whole: classifiers with compartments, signs, refinements and names that fail, text to trim. */
const UML_GIVEN: unknown[] = [
  { metaclass: 'Class', attributes: [{ name: ' id ', type: 'Integer', visibility: 'private', isReadOnly: true }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Integer', direction: 'in' }], returnType: 'Boolean', isQuery: false }] },
  { metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Pseudostate', kind: 'choice' }, { metaclass: 'Pseudostate' }, { metaclass: 'State', kind: 'fork' },
  { metaclass: 'InitialNode' }, { metaclass: 'ForkNode' }, { metaclass: 'ActivityFinalNode' }, { metaclass: 'FinalState' }, { metaclass: 'DecisionNode', isAbstract: false },
  { metaclass: 'InteractionUse', interaction: 'nope' }, { metaclass: 'InteractionUse', interaction: ' bad id! ' }, { metaclass: 'Interaction', interaction: ` ${'i'.repeat(201)} ` },
  { metaclass: 'Interface', stereotypes: [' «entity» ', 'Service'], taggedValues: { Entity: { table: ' orders ' }, ' 1 ': { ' b ': 'c' } } },
  { metaclass: 'Interface', stereotypes: [''], taggedValues: { '': {} } },
  { metaclass: 'Nope' }, { metaclass: 'Class', isAbstract: 'yes' }, { metaclass: 'Enumeration', literals: ['A', ' B ', 'A'] }, { metaclass: 'Class', literals: Array(201).fill('x') },
  { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '1' }, { feature: '' }] },
  { metaclass: 'Profile', applied: true }, { metaclass: 'Constraint' }, { metaclass: 'Property', type: ' Engine ', multiplicity: '0..*', provided: ['IOrder'], required: [] },
  { metaclass: 'Port', multiplicity: '', extra: 'dropped' }, { metaclass: 'Component', visibility: 'secret' }, { metaclass: 'Stereotype', attributes: [{ name: 'table', type: 'String' }] },
  null, 'Class', [], {},
]
/** What a box is in SysML v2, given whole. */
const SYSML_GIVEN: unknown[] = [
  { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }], ports: [{ name: 'fuelIn', type: 'FuelPort', direction: 'in', isConjugated: true }] },
  { metaclass: 'RequirementUsage', shortName: ' R1 ', doc: 'The car shall stop.', subject: { name: 'v', type: 'Vehicle' }, require: [{ expression: 'mass <= 2000' }, { name: 'c', expression: '' }] },
  { metaclass: 'RequirementDefinition', stakeholders: [{ name: 'se', type: 'Systems Engineer' }], concerns: [{ name: '' }], frames: ['noise'] },
  { metaclass: 'StartNode' }, { metaclass: 'DoneNode' }, { metaclass: 'ForkNode' }, { metaclass: 'PortUsage', direction: 'out', type: '~FuelPort' },
  { metaclass: 'ActionUsage', parameters: [{ name: 'fuel', direction: 'in', type: 'Fuel' }], isParallel: true },
  { metaclass: 'StateUsage', entry: 'action ignite', do: '', exit: 'x'.repeat(201) },
  { metaclass: 'ConnectionUsage', flows: [{ from: 'a', to: 'b', item: 'Fuel' }, { from: 'a' }] },
  { metaclass: 'ConstraintUsage', expression: ' mass <= 2000 ' }, { metaclass: 'PartUsage', multiplicity: '4', direction: 'sideways' },
  { metaclass: 'Nope' }, { metaclass: 'UseCaseUsage', objective: 'Get there', subject: { name: '' } }, null, 5,
]
/** What a relationship is in UML, given whole. */
const UML_LINES: unknown[] = [
  { metaclass: 'Association', source: { multiplicity: '1', role: ' buyer ', navigable: true, aggregation: 'composite' }, target: { multiplicity: '0..*' } },
  { metaclass: 'Generalization' }, { metaclass: 'Transition', trigger: 'pay', guard: 'ok', effect: 'ship' }, { metaclass: 'ControlFlow', guard: 'else', interrupting: true },
  { metaclass: 'PackageImport', visibility: 'private' }, { metaclass: 'Connector', kind: 'assembly' }, { metaclass: 'Link', association: 'Owns' },
  { metaclass: 'Nope' }, { metaclass: 'Association', source: { aggregation: 'none' } }, { metaclass: 'Extend', extensionPoint: '' }, null,
]
/** What a relationship is in SysML v2, given whole. */
const SYSML_LINES: unknown[] = [
  { metaclass: 'Satisfy' }, { metaclass: 'Verify' }, { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'a.b', targetChain: 'c.d', type: 'FuelFlow' },
  { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', isReversed: true }, { kind: 'wave' }] },
  { metaclass: 'Transition', trigger: 'go', guard: ' ok ', effect: 'do it' }, { metaclass: 'Require', multiplicity: '0..*' },
  { metaclass: 'AllocationDefinition', sourceEnd: 'logical', targetEnd: 'physical' }, { metaclass: 'Nope' }, { metaclass: 'Dependency', type: '' }, null,
]

/** The ids of the comment threads the session holds now. */
const threadsOf = (reference: Reference) => reference.store.comments.value.map((thread) => thread.id)

/** The families of slice 3a, mixed with the reads and moves of slices 1 and 2. */
const ABOUT = {
  /** Comments on boxes and at points, replied to, resolved, reopened, deleted and read (J17). */
  comments: (random, ws, open, _length, reference) => {
    const { box } = around(random, ws, open)
    const threads = threadsOf(reference)
    const thread = () => (threads.length > 0 && random() < 0.85 ? pick(random, threads) : 'thread-nope')
    const said = () => pick(random, ['Why is this here?', '  padded  ', '', '   ', 'x'.repeat(4001), 'x'.repeat(4000), 'Ümlaut 𝒳', 'Line one\nline two'])
    const roll = random()
    if (roll < 0.3) {
      const args: Record<string, unknown> = { text: said() }
      const where = random()
      if (where < 0.55) args['box_id'] = box()
      else if (where < 0.9) args['at'] = placeOf(random)
      else if (where < 0.95) Object.assign(args, { box_id: box(), at: placeOf(random) })
      return { name: 'add_comment', args }
    }
    if (roll < 0.45) return { name: 'reply_to_comment', args: { thread_id: thread(), text: said() } }
    if (roll < 0.58) return { name: 'resolve_comment', args: { thread_id: thread(), resolved: random() < 0.92 ? random() < 0.6 : 'yes' } }
    if (roll < 0.65) return { name: 'delete_comment', args: { thread_id: thread() } }
    if (roll < 0.82) return { name: 'read_comments', args: random() < 0.9 ? {} : { extra: 1 } }
    if (roll < 0.9) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Architecture decisions recorded, edited, linked to boxes and relationships, superseded, deleted, listed and read (J101). */
  decisions: (random, ws, open) => {
    const { cards, all, box } = around(random, ws, open)
    const numbers = (ws.decisions ?? []).map((d) => d.number)
    const number = (): unknown => (numbers.length > 0 && random() < 0.85 ? pick(random, numbers) : pick(random, [99, 0, 1.5, -1, 100_001, '1']))
    const lines = ws.model.connections.map((c) => c.id)
    const about = (args: Record<string, unknown>) => {
      if (random() < 0.5) args['box_ids'] = cards.length > 0 && random() < 0.9 ? someOf(random, cards) : someOf(random, [...all, 'nobody'])
      if (random() < 0.3) args['relationship_ids'] = lines.length > 0 && random() < 0.85 ? someOf(random, lines) : ['c-nope']
      return args
    }
    const sections = (args: Record<string, unknown>) => {
      for (const key of ['context', 'decision', 'consequences']) {
        if (random() < 0.4) args[key] = pick(random, ['We will use Postgres.', '', '  padded  ', '**Markdown** text\n\n- one\n- two', 'x'.repeat(20_001)])
      }
      return args
    }
    const roll = random()
    if (roll < 0.22) {
      const args = sections({ title: pick(random, ['Use Postgres', '  Padded title  ', '', 'Ümlaut 𝒳', 'x'.repeat(201), 'Line\nbreak', 'Use Postgres']) })
      if (random() < 0.3) args['status'] = pick(random, [...DECISION_STATUSES, 'nope'])
      return { name: 'add_decision', args: about(args) }
    }
    if (roll < 0.36) {
      const args = sections({ number: number() })
      if (random() < 0.3) args['title'] = pick(random, ['Renamed', ' Spaced ', ''])
      if (random() < 0.2) args['date'] = pick(random, ['2026-01-02', '2026-13-45', '26-1-2', ' 2026-01-02', 'x', 20260102])
      if (random() < 0.3) args['status'] = pick(random, [...DECISION_STATUSES, 'nope'])
      return { name: 'edit_decision', args }
    }
    if (roll < 0.46) return { name: random() < 0.6 ? 'link_decision' : 'unlink_decision', args: random() < 0.1 ? { number: number() } : about({ number: number() }) }
    if (roll < 0.53) {
      const first = number()
      return { name: 'supersede_decision', args: { number: first, by: random() < 0.15 ? first : number() } }
    }
    if (roll < 0.58) return { name: 'delete_decision', args: { number: number() } }
    if (roll < 0.7) return { name: 'list_decisions', args: random() < 0.6 ? {} : { status: pick(random, [...DECISION_STATUSES, 'nope']) } }
    if (roll < 0.8) return { name: 'read_decision', args: { number: number() } }
    if (roll < 0.86) return { name: 'read_workspace', args: {} }
    if (roll < 0.9) return { name: 'read_history', args: { after: 0, limit: 100 } }
    if (roll < 0.94) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** OCL constraints deleted, and boxes that are none (UML 10/15). */
  constraints: (random, ws, open) => {
    const { box } = around(random, ws, open)
    const notes = ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint')
    const roll = random()
    if (roll < 0.35) return { name: 'delete_constraint', args: { constraint_id: notes.length > 0 && random() < 0.8 ? pick(random, notes).id : box() } }
    if (roll < 0.42) return { name: 'delete_constraint', args: { constraint_id: pick(random, ['nobody', '', 5]) } }
    if (roll < 0.57) return { name: 'read_workspace', args: {} }
    if (roll < 0.67) {
      const parents = notes.flatMap((note) => (note.parent === undefined ? [] : [note.parent]))
      return { name: 'open_view', args: parents.length > 0 && random() < 0.6 ? { inside_box_id: pick(random, parents) } : { view_id: pick(random, ws.views).id } }
    }
    if (roll < 0.75) return { name: 'read_history', args: {} }
    if (roll < 0.82) return { name: 'change_box_kind', args: { box_id: box(), kind: 'box', uml: { metaclass: 'Constraint' } } }
    if (roll < 0.88) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Stereotypes defined in profiles and applied to UML elements with tagged values, and the hints about them (UML 15/15). */
  stereotypes: (random, ws, open) => {
    const { view, all, box } = around(random, ws, open)
    const uml = ws.model.objects.filter((o) => o.uml !== undefined).map((o) => o.id)
    const elsewhere = uml.filter((id) => !Object.hasOwn(view.positions, id))
    const roll = random()
    if (roll < 0.28) {
      const args: Record<string, unknown> = {
        profile: pick(random, ['Persistence', ' Persistence ', 'Cloud', '', 'x'.repeat(201)]),
        name: pick(random, ['Entity', ' Entity ', 'Service', '«Entity»', '']),
        extends: pick(random, [['Class'], ['Class', 'Interface'], ['Component'], ['Nope'], [], ['Class', 'Class'], [''], Array(21).fill('Class')]),
      }
      if (random() < 0.5) args['tags'] = pick(random, [[{ name: 'table', type: 'String' }], [{ name: 'rows', type: 'Integer', defaultValue: '0' }, { name: 'audited', type: 'Boolean' }], [{ name: '' }], [{ name: 'x', visibility: 'nope' }], [{ name: 'ratio', type: 'Real' }, { name: 'most', type: 'UnlimitedNatural' }]])
      return { name: 'define_stereotype', args }
    }
    if (roll < 0.62) {
      const target = uml.length > 0 && random() < 0.85 ? (elsewhere.length > 0 && random() < 0.8 ? pick(random, elsewhere) : pick(random, uml)) : box()
      const args: Record<string, unknown> = { box_id: target, stereotype: pick(random, ['Entity', '«Entity»', '<<Service>>', ' << Entity >> ', 'Free', '', '«»', '«a»b»', 'Service']) }
      if (random() < 0.6) args['tagged_values'] = pick(random, [{ table: 'orders' }, { rows: '12' }, { rows: 'many' }, { audited: 'yes' }, { table: '' }, { nope: 'x' }, { '': 'x' }, { table: 'x'.repeat(201) }, { ' rows ': ' 7 ' }, { ratio: '1e3' }, { most: '*' }, { 2: 'two', 1: 'one' }])
      return { name: 'apply_stereotype', args }
    }
    if (roll < 0.72) return { name: 'read_workspace', args: {} }
    if (roll < 0.8) return { name: 'edit_box', args: { box_id: pick(random, [...all.filter((id) => !Object.hasOwn(view.positions, id)), 'nobody']), uml: { metaclass: pick(random, ['Class', 'Interface', 'Stereotype', 'Profile']) } } }
    if (roll < 0.92) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** The model as a graph, a dependency matrix and the grid of requirements (J98, SysML 5/10). */
  modelReads: (random, ws, open) => {
    const { all, box } = around(random, ws, open)
    const roll = random()
    if (roll < 0.25) return { name: 'read_model_graph', args: random() < 0.95 ? {} : { extra: true } }
    if (roll < 0.55) return { name: 'read_dependency_matrix', args: random() < 0.3 ? {} : { inside_box_id: pick(random, [...all, 'nobody', '']) } }
    if (roll < 0.75) return { name: 'read_requirements', args: {} }
    if (roll < 0.82) return { name: 'move_box_into', args: { box_id: box(), ...(random() < 0.7 && { into_box_id: pick(random, [...all, 'nobody']) }) } }
    if (roll < 0.88) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    if (roll < 0.94) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** What a box or a relationship is in UML or SysML v2, given whole; a box's kind changed to any metaclass (J89, J140). */
  umlSysmlData: (random, ws, open) => {
    const { view, all, box } = around(random, ws, open)
    const elsewhere = all.filter((id) => !Object.hasOwn(view.positions, id))
    const target = () => (elsewhere.length > 0 && random() < 0.6 ? pick(random, elsewhere) : box())
    const lines = ws.model.connections.map((c) => c.id)
    const roll = random()
    if (roll < 0.14) return { name: 'add_box', args: { name: pick(random, ['Start', 'Pay', 'Order']), ...(random() < 0.6 ? { uml: pick(random, UML_GIVEN) } : { sysml: pick(random, SYSML_GIVEN) }), ...(random() < 0.6 && { at: placeOf(random) }) } }
    if (roll < 0.38) return { name: 'edit_box', args: { box_id: target(), ...(random() < 0.55 ? { uml: pick(random, UML_GIVEN) } : { sysml: pick(random, SYSML_GIVEN) }), ...(random() < 0.1 && { name: 'Renamed' }) } }
    if (roll < 0.5) return { name: 'add_relationship', args: { from: box(), to: box(), ...(random() < 0.5 ? { uml: pick(random, UML_LINES) } : { sysml: pick(random, SYSML_LINES) }), ...(random() < 0.3 && { label: 'Pays' }) } }
    if (roll < 0.62) {
      const both = random() < 0.15
      return { name: 'edit_relationship', args: { relationship_id: lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope', ...(both || random() < 0.5 ? { uml: pick(random, UML_LINES) } : {}), ...(both || random() < 0.5 ? { sysml: pick(random, SYSML_LINES) } : {}), ...(random() < 0.2 && { label: 'Pays' }) } }
    }
    if (roll < 0.8) {
      const args: Record<string, unknown> = { box_id: target(), kind: pick(random, KINDS) }
      if (random() < 0.6) args['uml'] = { metaclass: pick(random, [...UML_METACLASSES, 'Nope']), ...(random() < 0.25 && { kind: pick(random, [...PSEUDOSTATE_KINDS, 'nope']) }) }
      if (random() < 0.4) args['sysml'] = { metaclass: pick(random, [...SYSML_METACLASSES, 'Nope']), ...(random() < 0.1 && { name: 'extra' }) }
      if (random() < 0.05) args['uml'] = pick(random, [null, 'Class', {}])
      return { name: 'change_box_kind', args }
    }
    if (roll < 0.88) return { name: 'read_workspace', args: {} }
    if (roll < 0.95) return { name: 'open_view', args: random() < 0.5 ? { view_id: pick(random, ws.views).id } : { inside_box_id: box() } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 3a refuse, mixed with ones they take: the new tools, and UML and SysML given whole. */
  aboutArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(501), 'x'.repeat(4001), 5, -1, 0, 1.5, 100_001, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, { '': 'x' }, { a: 5 }, { a: { b: 5 } }, '2026-01-02', 'proposed', 'superseded']
    const name = pick(random, [...ABOUT_TOOLS, 'add_box', 'edit_box', 'add_relationship', 'edit_relationship', 'change_box_kind', 'add_comments', 'List_decisions'])
    const keys = ['text', 'box_id', 'at', 'thread_id', 'resolved', 'status', 'number', 'title', 'context', 'decision', 'consequences', 'date', 'box_ids', 'relationship_ids', 'by', 'profile', 'name', 'extends', 'tags', 'stereotype', 'tagged_values', 'constraint_id', 'inside_box_id', 'kind', 'from', 'to', 'relationship_id', 'uml', 'sysml', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'Entity', 'accepted', 'box', 1, 2, true, ['Class'], { x: 0, y: 0 }, { table: 'orders' }, [{ name: 'rows', type: 'Integer' }], { metaclass: 'Class' }, { metaclass: 'Satisfy' }, { metaclass: 'Pseudostate', kind: 'initial' }, { metaclass: 'Association', source: { navigable: 'no' } }]) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
type About = keyof typeof ABOUT

/** What a start of a family of slice 3a gets besides its chain: decisions, constraints, UML elements and profiles, requirements. */
const ABOUT_STARTS: Partial<Record<About, Prepare>> = {
  decisions: (random, ws) => {
    const top = Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {})
    return Array.from({ length: Math.floor(random() * 3) }, (_, i): WorkspaceEvent => ({ type: 'decisionAdded', title: `Seeded ${i + 1}`, date: '2026-01-0' + (i + 1), ...(top.length > 0 && { boxes: someOf(random, top) }) }) as WorkspaceEvent)
  },
  constraints: (random, ws) => {
    const overview = ws.views.find((one) => one.id === ROOT_VIEW_ID)
    const boxes = Object.keys(overview?.positions ?? {}).filter((id) => ws.model.objects.find((o) => o.id === id)?.shape !== 'stickyNote')
    const lines = overview?.connections ?? []
    const specification = () => pick(random, ['inv: self.age >= 0', 'context Order inv: total > 0', 'inv adult: age >= 18', 'inv: (', ''])
    const events: WorkspaceEvent[] = []
    for (let i = 0; i < 1 + Math.floor(random() * 3); i++) {
      if (lines.length > 0 && random() < 0.3) events.push({ type: 'constraintAdded', view: ROOT_VIEW_ID, connection: pick(random, lines), specification: specification() } as WorkspaceEvent)
      else if (boxes.length > 0) events.push({ type: 'constraintAdded', view: ROOT_VIEW_ID, object: pick(random, boxes), specification: specification(), ...(random() < 0.3 && { name: 'Named' }) } as WorkspaceEvent)
    }
    return events
  },
  stereotypes: (random, ws) => {
    const events: WorkspaceEvent[] = []
    for (const object of ws.model.objects) {
      if (object.shape !== 'stickyNote' && object.uml === undefined && random() < 0.4) events.push({ type: 'objectEdited', object: object.id, name: object.name, details: { uml: { metaclass: pick(random, ['Class', 'Interface', 'Component', 'Actor']) } } } as WorkspaceEvent)
    }
    if (random() < 0.6) events.push({ type: 'stereotypeDefined', profile: 'Persistence', stereotype: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }] } as WorkspaceEvent)
    if (random() < 0.3) events.push({ type: 'stereotypeDefined', profile: 'Cloud', stereotype: 'Service', extends: ['Component'] } as WorkspaceEvent)
    return events
  },
  modelReads: (random, ws) => {
    const events: WorkspaceEvent[] = []
    for (const object of ws.model.objects) {
      if (random() < 0.25) events.push({ type: 'objectEdited', object: object.id, name: object.name, details: { sysml: { metaclass: pick(random, ['RequirementUsage', 'RequirementDefinition', 'PartUsage']), shortName: 'R1', doc: 'The shop shall sell.' } } } as WorkspaceEvent)
    }
    for (const connection of ws.model.connections) {
      if (random() < 0.4) events.push({ type: 'connectionTyped', connection: connection.id, sysml: { metaclass: pick(random, ['Satisfy', 'Verify', 'Dependency']) } } as WorkspaceEvent)
    }
    return events
  },
}

/**
 * The fewest calls compared per family of slice 3a, a little below what was measured on
 * 2026-12-21 with the rooms of every kind of card ported (slice 3c: 1000 of 1000 in each family;
 * before it stereotypes 659 and umlSysmlData 708 stopped at a card of UML or SysML): never
 * lowered; raised as slices port more.
 */
const ABOUT_FLOORS: Record<About, number> = { comments: 980, decisions: 980, constraints: 980, stereotypes: 980, modelReads: 980, umlSysmlData: 980, aboutArguments: 980 }

describe('the session in the core against sessionEditor, slice 3a (#119)', () => {
  it('runs seeded sequences of comments, decisions, stereotypes, constraints, the model\'s reads and UML and SysML given whole, mixed with slices 1 and 2, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(ABOUT, 1193, 700, ABOUT_STARTS)
    console.log(`session about: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session about answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(ABOUT) as About[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(ABOUT_FLOORS)) expect(compared.get(family as About), family).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused; so did each tool whose UML and SysML it now takes.
    expect([...ABOUT_TOOLS, 'add_box', 'edit_box', 'add_relationship', 'edit_relationship', 'change_box_kind'].filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/** The answer of a call, by what it said. */
const answerOf = (said: Said | undefined) => (said as Answered).answer

describe('each tool of slice 3a by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent

  it('comments on a box and at a point, replies, resolves, reopens and deletes, out of undo\'s reach (J17)', async () => {
    const thread = (said: Said[]) => answerOf(said[0])['id'] as string
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_comment', args: { text: ' Why two? ', box_id: s } },
      { name: 'add_comment', args: { text: 'Here', at: { x: 40.5, y: 400 } } },
      { name: 'read_comments', args: {} },
      (said) => ({ name: 'reply_to_comment', args: { thread_id: thread(said), text: ' Because. ' } }),
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: true } }),
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: true } }),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_comments', args: {} },
      (said) => ({ name: 'resolve_comment', args: { thread_id: thread(said), resolved: false } }),
      (said) => ({ name: 'delete_comment', args: { thread_id: thread(said) } }),
      { name: 'read_comments', args: {} },
      { name: 'add_comment', args: { text: 'Both', box_id: s, at: { x: 0, y: 0 } } },
      { name: 'add_comment', args: { text: 'None' } },
      { name: 'add_comment', args: { text: '   ', box_id: 'nobody' } },
      { name: 'add_comment', args: { text: 'x', box_id: 'nobody' } },
      { name: 'add_comment', args: { text: 'x'.repeat(4001), at: { x: 0, y: 0 } } },
      { name: 'reply_to_comment', args: { thread_id: 'nope', text: 'x' } },
      { name: 'resolve_comment', args: { thread_id: 'nope', resolved: 'yes' } },
      { name: 'delete_comment', args: { thread_id: 'nope' } },
    ])
    expect(said[0]).toEqual({ answer: { id: thread(said), view: ROOT_VIEW_ID, box_id: s } })
    expect(said[1]).toEqual({ answer: { id: expect.any(String), view: ROOT_VIEW_ID } })
    expect((answerOf(said[2])['threads'] as unknown[]).length).toBe(2)
    expect(said[4]).toEqual({ answer: { changed: true } })
    expect(said[5]).toEqual({ answer: { changed: false } })
    expect(said[11]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: Supply either a box ID or a point.' })
    expect(said[12]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: Supply either a box ID or a point.' })
    expect(said[13]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: text: Too small: expected string to have >=1 characters' })
    expect(said[14]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_comment: text: Too big: expected string to have <=4000 characters' })
    expect(said[16]).toEqual({ refused: 'Unknown comment thread: nope.' })
    expect(said[17]).toEqual({ refused: 'Input validation error: Invalid arguments for tool resolve_comment: resolved: Invalid input: expected boolean, received string' })
    expect(said[18]).toEqual({ refused: 'Unknown comment thread: nope.' })
  })

  it('comments on a card of a view inside a box at its middle, whatever its size', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, { type: 'cardResized', view: ROOT_VIEW_ID, object: s, size: { width: 300, height: 200 } } as WorkspaceEvent], [
      { name: 'add_comment', args: { text: 'Big', box_id: s } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_comment', args: { text: 'Inside', at: { x: -5, y: 1e6 } } },
      { name: 'add_comment', args: { text: 'Gone', box_id: b } },
      { name: 'read_comments', args: {} },
    ])
    expect((answerOf(said[4])['threads'] as { at: unknown }[])[0]!.at).toEqual({ x: 150, y: 100 })
  })

  it('records decisions about boxes and relationships, edits, links, supersedes, deletes, lists and reads them (J101)', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, line], [
      { name: 'add_decision', args: { title: ' Use Postgres ', context: 'We need a store.', decision: 'We will use Postgres.', box_ids: [s], relationship_ids: ['c1'] } },
      { name: 'add_decision', args: { title: 'Use a queue', status: 'accepted' } },
      { name: 'list_decisions', args: {} },
      { name: 'list_decisions', args: { status: 'accepted' } },
      { name: 'read_decision', args: { number: 1 } },
      { name: 'edit_decision', args: { number: 1, title: 'Use PostgreSQL', date: '2026-01-02', consequences: '', status: 'deprecated' } },
      { name: 'edit_decision', args: { number: 1 } },
      { name: 'link_decision', args: { number: 2, box_ids: [b] } },
      { name: 'unlink_decision', args: { number: 1, box_ids: [s], relationship_ids: ['c1'] } },
      { name: 'supersede_decision', args: { number: 1, by: 2 } },
      { name: 'read_decision', args: { number: 2 } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'delete_decision', args: { number: 2 } },
      { name: 'add_decision', args: { title: 'Third' } },
      { name: 'read_decision', args: { number: 2 } },
      { name: 'supersede_decision', args: { number: 3, by: 3 } },
      { name: 'supersede_decision', args: { number: 3, by: 9 } },
      { name: 'link_decision', args: { number: 3 } },
      { name: 'link_decision', args: { number: 3, box_ids: ['nobody'] } },
      { name: 'add_decision', args: { title: 'X', relationship_ids: ['c-nope'] } },
      { name: 'edit_decision', args: { number: 3, date: '2026-1-2' } },
      { name: 'add_decision', args: { title: '', status: 'superseded' } },
      { name: 'list_decisions', args: { status: 'nope' } },
      { name: 'delete_decision', args: { number: 0 } },
      { name: 'edit_decision', args: { number: 9, title: 'X' } },
      { name: 'link_decision', args: { number: 3, box_ids: [s, s] } },
      { name: 'unlink_decision', args: { number: 1.5, relationship_ids: [] } },
      // Neither is there: the one superseded is looked for first.
      { name: 'supersede_decision', args: { number: 8, by: 9 } },
    ])
    expect(said[0]).toEqual({ answer: { number: 1, adr: 'ADR-001', title: 'Use Postgres', status: 'proposed', date: TODAY, context: 'We need a store.', decision: 'We will use Postgres.', consequences: '', box_ids: [s], relationship_ids: ['c1'], supersedes: [] } })
    expect(said[10]).toMatchObject({ answer: { number: 2, supersedes: [1] } })
    expect(said[14]).toMatchObject({ answer: { number: 3, adr: 'ADR-003' } })
    expect(said[15]).toEqual({ refused: 'Unknown decision: 2. list_decisions names them.' })
    expect(said[16]).toEqual({ refused: 'A decision cannot supersede itself.' })
    expect(said[17]).toEqual({ refused: 'Unknown decision: 9. list_decisions names them.' })
    expect(said[18]).toEqual({ refused: 'Input validation error: Invalid arguments for tool link_decision: Supply box IDs or relationship IDs.' })
    expect(said[19]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[20]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[21]).toEqual({ refused: 'Input validation error: Invalid arguments for tool edit_decision: date: Invalid string: must match pattern /^\\d{4}-\\d{2}-\\d{2}$/' })
    expect(said[22]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_decision: title: Too small: expected string to have >=1 characters, status: Invalid option: expected one of "proposed"|"accepted"|"deprecated"' })
    expect(said[23]).toEqual({ refused: 'Input validation error: Invalid arguments for tool list_decisions: status: Invalid option: expected one of "proposed"|"accepted"|"deprecated"|"superseded"' })
    expect(said[24]).toEqual({ refused: 'Input validation error: Invalid arguments for tool delete_decision: number: Too small: expected number to be >=1' })
    expect(said.at(-1)).toEqual({ refused: 'Unknown decision: 8. list_decisions names them.' })
  })

  /** A profile not applied to the workspace, its stereotype extending Class, and a class beside it. */
  const profiled = (): Workspace => {
    const ws = handMade([
      { id: 'P', kind: 'box', name: 'Persistence', shape: 'folder', uml: { metaclass: 'Profile' } },
      { id: 'E', kind: 'box', name: 'Entity', parent: 'P', uml: { metaclass: 'Stereotype', attributes: [{ name: 'rows', type: 'Integer' }, { name: 'ratio', type: 'Real' }, { name: 'audited', type: 'Boolean' }, { name: 'most', type: 'UnlimitedNatural' }] } },
      { id: 'M', kind: 'box', name: 'Class', parent: 'P', uml: { metaclass: 'Metaclass' } },
      { id: 'O', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
      { id: 'I', kind: 'box', name: 'Payment', uml: { metaclass: 'Interface' } },
      { id: 'N', kind: 'box', name: 'Plain' },
    ] as Workspace['model']['objects'])
    const overview = ws.views[0]!
    return { ...ws, model: { ...ws.model, connections: [{ id: 'x1', from: 'E', to: 'M', uml: { metaclass: 'Extension' } }] as Workspace['model']['connections'] }, views: [{ ...overview, positions: { P: { x: 0, y: 0 }, O: { x: 300, y: 0 }, I: { x: 600, y: 0 }, N: { x: 900, y: 0 } } }] }
  }

  it('defines stereotypes in profiles and applies them with tagged values, saying the hints about them (UML 15/15)', async () => {
    const said = await inBoth(profiled(), [], [
      { name: 'define_stereotype', args: { profile: ' Cloud ', name: 'Service', extends: ['Component', 'Class'], tags: [{ name: 'region', type: 'String' }, { name: 'nodes', type: 'Integer', defaultValue: '3' }] } },
      { name: 'define_stereotype', args: { profile: 'Cloud', name: 'Service', extends: ['Component', 'Class'] } },
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Interface'] } },
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: '«Entity»', tagged_values: { rows: 'many', ratio: '1e3', audited: 'yes', most: '*', nope: 'x' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: ' << Audited >> ' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Audited', tagged_values: { ' 2 ': ' b ', 1: 'a' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '' } } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Free' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: '«a»b»' } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Service' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'apply_stereotype', args: { box_id: 'nobody', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'N', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: '', tagged_values: { '': 'x', a: 5 } } },
      { name: 'define_stereotype', args: { profile: 'P', name: '', extends: [] } },
      { name: 'define_stereotype', args: { profile: 'P', name: 'S', extends: ['Class'], tags: [{ name: 'x', visibility: 'nope' }] } },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, profile: { name: 'Cloud', applied: true }, stereotype: { name: 'Service', extends: ['Component', 'Class'] } } })
    expect(said[1]).toMatchObject({ answer: { changed: false } })
    const hints = answerOf(said[4])['hints'] as string[]
    expect(hints.join('\n')).toContain('which is no Integer')
    expect(hints.join('\n')).toContain('which has no tag nope')
    expect(hints.join('\n')).toContain('which is applied neither to the workspace nor to a box it stands in')
    expect(answerOf(said[5])['hints']).toContain("Class 'Order' has the stereotype «Audited», which extends Interface only: UML applies a stereotype to an instance of a metaclass it extends")
    expect(said[13]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[14]).toEqual({ refused: 'Box N is no UML element: give it a metaclass first (edit_box with uml).' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool apply_stereotype: stereotype: Too small: expected string to have >=1 characters, tagged_values.: Invalid key in record, tagged_values.a: Invalid input: expected string, received number' })
    expect(said[16]).toEqual({ refused: 'Input validation error: Invalid arguments for tool define_stereotype: name: Too small: expected string to have >=1 characters, extends: Too small: expected array to have >=1 items' })
  })

  it('names a box in the hints as the palette does, reads signed numbers as fitting, and leaves out the hints the workspace ignores', async () => {
    const base = profiled()
    const withPart = { ...base, model: { ...base.model, objects: [...base.model.objects, { id: 'W', kind: 'box', name: 'Wheel', uml: { metaclass: 'Property' } }] as Workspace['model']['objects'] } }
    const said = await inBoth(withPart, [{ type: 'hintIgnored', hint: 'uml.stereotype-metaclass:object:O' } as WorkspaceEvent], [
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Interface'] } },
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'apply_stereotype', args: { box_id: 'W', stereotype: 'Entity' } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '-3', ratio: '+.5e-2', most: '12' } } },
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Audited', tagged_values: { nope: '1' } } },
    ])
    const profileHint = (called: string, name: string) => `${called} has the stereotype «${name}» of the profile 'Persistence', which is applied neither to the workspace nor to a box it stands in`
    expect(answerOf(said[2])['hints']).toEqual([
      "Part 'Wheel' has the stereotype «Entity», which extends Class only: UML applies a stereotype to an instance of a metaclass it extends",
      profileHint("Part 'Wheel'", 'Entity'),
    ])
    expect(answerOf(said[3])['hints']).toEqual([profileHint("Class 'Order'", 'Entity')])
    // Its stereotype extends no Class, which the workspace says to leave unsaid; the tag it has not is said.
    expect(answerOf(said[4])['hints']).toEqual([
      "Class 'Order' says nope = 1 for «Audited», which has no tag nope",
      profileHint("Class 'Order'", 'Entity'),
      profileHint("Class 'Order'", 'Audited'),
    ])
  })

  it('applies a stereotype to a box on the open view, its card of UML sized anew as cardRoom.ts sizes it', async () => {
    const from = roomed.length
    const said = await inBoth(profiled(), [], [
      { name: 'apply_stereotype', args: { box_id: 'O', stereotype: 'Entity', tagged_values: { rows: '12' } } },
      { name: 'apply_stereotype', args: { box_id: 'I', stereotype: 'Entity' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true } })
    await expectWebAppRooms(from, ['uml'])
  })

  it('deletes an OCL constraint and its note, refusing a box that is no constraint (UML 10/15)', async () => {
    const base = applyEvent(historyOf(emptyWorkspace(), shop).states.at(-1)!, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: self.age >= 0' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(base, [], [
      { name: 'read_workspace', args: {} },
      { name: 'delete_constraint', args: { constraint_id: s } },
      { name: 'delete_constraint', args: { constraint_id: 'nobody' } },
      { name: 'delete_constraint', args: { constraint_id: '' } },
      { name: 'delete_constraint', args: { constraint_id: note } },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
    expect(said[1]).toEqual({ refused: `Box ${s} is no constraint. read_diagram lists the boxes with uml metaclass Constraint.` })
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[4]).toEqual({ answer: { changed: true } })
  })

  it('reads the model as a graph and as a dependency matrix, its parts\' relationships one level up (J98)', async () => {
    const server: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'deploymentNode', name: 'Server', at: { x: 0, y: 400 } } as WorkspaceEvent
    const events = [...shop, { type: 'objectAdded', view: `inside-${s}`, kind: 'container', name: 'Web app', details: { technology: 'Vue', description: 'The shop', external: false }, at: { x: 0, y: 0 } } as WorkspaceEvent, server]
    const after = historyOf(emptyWorkspace(), events).states.at(-1)!
    const app = after.model.objects.find((o) => o.name === 'Web app')!.id
    const node = after.model.objects.find((o) => o.name === 'Server')!.id
    const said = await inBoth(emptyWorkspace(), [...events, { type: 'connected', view: `inside-${s}`, from: b, to: app, label: 'Uses', technology: 'HTTPS' } as WorkspaceEvent, line, { type: 'objectPlaced', view: `inside-${node}`, object: app } as WorkspaceEvent], [
      { name: 'read_model_graph', args: {} },
      { name: 'read_dependency_matrix', args: {} },
      { name: 'read_dependency_matrix', args: { inside_box_id: s } },
      { name: 'read_dependency_matrix', args: { inside_box_id: node } },
      { name: 'read_dependency_matrix', args: { inside_box_id: 'nobody' } },
      { name: 'read_dependency_matrix', args: { inside_box_id: '' } },
    ])
    expect(answerOf(said[0])['nodes']).toHaveLength(4)
    expect(answerOf(said[1])['scope']).toEqual({ box_id: null, title: 'Overview' })
    expect(said[4]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool read_dependency_matrix: inside_box_id: Too small: expected string to have >=1 characters' })
  })

  it('reads the grid of requirements: an owner before what is nested in it, with what satisfies and verifies it (SysML 5/10)', async () => {
    const empty = emptyWorkspace()
    const overview = empty.views.find((v) => v.id === ROOT_VIEW_ID)!
    const objects = [
      { id: 'R', kind: 'box', name: 'Safety', sysml: { metaclass: 'RequirementDefinition', shortName: 'R1', doc: 'The car shall stop.' } },
      { id: 'G', kind: 'box', name: 'Group', parent: 'R' },
      { id: 'R2', kind: 'box', name: 'Brakes', parent: 'G', sysml: { metaclass: 'RequirementUsage' } },
      { id: 'R3', kind: 'box', name: 'Lights', parent: 'R', sysml: { metaclass: 'RequirementUsage', doc: 'Lit.' } },
      { id: 'P', kind: 'box', name: 'Brake', sysml: { metaclass: 'PartUsage' } },
      { id: 'T', kind: 'box', name: 'Test', sysml: { metaclass: 'VerificationCaseUsage' } },
    ] as Workspace['model']['objects']
    const connections = [
      { id: 'c1', from: 'P', to: 'R2', sysml: { metaclass: 'Satisfy' } },
      { id: 'c2', from: 'T', to: 'R', sysml: { metaclass: 'Verify' } },
      { id: 'c3', from: 'P', to: 'R', sysml: { metaclass: 'Dependency' } },
      { id: 'c4', from: 'T', to: 'R2', sysml: { metaclass: 'Satisfy' } },
    ] as Workspace['model']['connections']
    const ws: Workspace = { ...empty, model: { objects, connections }, views: [{ ...overview, positions: { R: { x: 0, y: 0 }, P: { x: 300, y: 0 }, T: { x: 600, y: 0 } } }] }
    const said = await inBoth(ws, [], [{ name: 'read_requirements', args: {} }, { name: 'read_requirements', args: { extra: 1 } }])
    expect((answerOf(said[0])['requirements'] as { box_id: string }[]).map((row) => row.box_id)).toEqual(['R', 'R2', 'R3'])
  })

  it('takes what a box is in UML or SysML v2 given whole, tidied as the model keeps it, and refuses it in zod\'s words', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'create_view', args: { name: 'Elsewhere' } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'Class', attributes: [{ name: ' id ', type: 'Integer', visibility: 'private', isStatic: false }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Integer', direction: 'in' }], returnType: 'Boolean' }], stereotypes: [' «entity» '], taggedValues: { Entity: { table: ' orders ' } }, extra: 1 } } },
      { name: 'edit_box', args: { box_id: b, sysml: { metaclass: 'PartDefinition', shortName: ' P1 ', attributes: [{ name: 'mass', type: 'Real' }], doc: 'A part.' } } },
      { name: 'read_workspace', args: {} },
      { name: 'edit_box', args: { box_id: s, uml: null } },
      { name: 'edit_box', args: { box_id: b, sysml: null, uml: { metaclass: 'Actor' } } },
      { name: 'add_box', args: { name: 'Start', uml: { metaclass: 'Pseudostate', kind: 'initial' }, at: { x: 0, y: 300 } } },
      { name: 'add_box', args: { name: 'Go', sysml: { metaclass: 'StartNode' } } },
      { name: 'add_box', args: { name: 'Fork', uml: { metaclass: 'ForkNode' }, sysml: null } },
      { name: 'add_box', args: { name: 'X', uml: { metaclass: 'Pseudostate' } } },
      { name: 'add_box', args: { name: 'X', uml: { metaclass: 'State', kind: 'initial' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'InteractionUse', interaction: 'nope' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'InteractionUse', interaction: 'bad id!' } } },
      { name: 'edit_box', args: { box_id: s, uml: { metaclass: 'Nope', attributes: [{ name: '' }], taggedValues: { '': {} } } } },
      { name: 'edit_box', args: { box_id: s, sysml: { metaclass: 'PartUsage', direction: 'sideways', flows: [{ from: 'a' }] } } },
      { name: 'edit_box', args: { box_id: s, uml: 'Class', sysml: [] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: uml: A Pseudostate needs its kind, and only a Pseudostate has one.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_box: uml: A Pseudostate needs its kind, and only a Pseudostate has one.' })
    expect(said[11]).toEqual({ refused: 'Unknown interaction: nope. Make one with create_interaction.' })
    expect(said[12]).toMatchObject({ refused: expect.stringContaining('uml.interaction: Invalid string: must match pattern /^[A-Za-z0-9_-]+$/') })
    expect(said[13]).toMatchObject({ refused: expect.stringContaining('uml.metaclass: Invalid option: expected one of "Class"|') })
  })

  it('draws and changes relationships that are UML or SysML v2, given whole', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: b, to: s, uml: { metaclass: 'Association', source: { multiplicity: '1', role: ' buyer ', navigable: true, aggregation: 'composite' }, target: { multiplicity: '0..*' } } } },
      { name: 'add_relationship', args: { from: s, to: b, label: 'Satisfies', sysml: { metaclass: 'Satisfy' }, uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Generalization' } } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Generalization' } } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', sysml: { metaclass: 'FlowUsage', item: 'Fuel', sourceChain: 'a.b' }, uml: null } },
      { name: 'edit_relationship', args: { relationship_id: 'c2', sysml: null, label: 'Plain' } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', uml: { metaclass: 'Transition', trigger: 'pay', guard: ' ok ', effect: 'ship' }, sysml: { metaclass: 'Transition', trigger: 'go' } } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'add_relationship', args: { from: b, to: s, uml: { metaclass: 'Nope', source: { aggregation: 'none' } } } },
      { name: 'edit_relationship', args: { relationship_id: 'c1', sysml: { metaclass: 'ConnectionUsage', flows: [{ kind: 'wave' }] } } },
    ])
    expect(said[0]).toMatchObject({ answer: { id: 'c1', uml: { metaclass: 'Association' } } })
    expect(said[3]).toEqual({ answer: { changed: false } })
    expect(said[9]).toMatchObject({ refused: expect.stringContaining('uml.source.aggregation: Invalid option: expected one of "shared"|"composite"') })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool edit_relationship: sysml.flows.0.kind: Invalid option: expected one of "flow"|"message"' })
  })

  it('changes the kind of a box to any metaclass of UML or SysML, refusing one that is none in zod\'s words', async () => {
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Nope' } } },
      { name: 'change_box_kind', args: { box_id: s, kind: 'box', sysml: { metaclass: 'PartUsage', name: 'x' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Pseudostate', kind: 'nope' } } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: 'Class' } },
      { name: 'change_box_kind', args: { box_id: b, kind: 'box', uml: { metaclass: 'Interaction' } } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ refused: expect.stringContaining('uml.metaclass: Invalid option: expected one of "Class"|') })
    expect(said[1]).toMatchObject({ answer: { id: s, sysml: { metaclass: 'PartUsage' } } })
    expect(said[2]).toMatchObject({ refused: expect.stringContaining('uml.kind: Invalid option: expected one of "initial"|') })
    expect(said[3]).toEqual({ refused: 'Input validation error: Invalid arguments for tool change_box_kind: uml: Invalid input: expected object, received string' })
  })
})

/** The tools of slice 3b (#119): flows, sequence and timing diagrams with their fragments, a state's regions. */
const STORY_TOOLS = [
  'create_flow', 'add_flow_step', 'edit_flow_step', 'move_flow_step', 'delete_flow_step', 'set_flow_style',
  'create_interaction', 'add_message', 'edit_message', 'move_message', 'delete_message', 'add_fragment', 'edit_fragment', 'delete_fragment',
  'add_state_change', 'edit_state_change', 'delete_state_change', 'add_time_constraint', 'delete_time_constraint', 'set_timeline', 'add_region',
] as const

/** The interaction the open view shows (agentEditor's `interactionOpen`), its messages, fragments, lifelines and the ids of what a timing diagram adds. */
function storyOf(random: () => number, ws: Workspace, open: string) {
  const near = around(random, ws, open)
  const shown = interactionOfView(ws, near.view.id)
  const messages = shown ? interactionMessages(shown).map((m) => m.id) : []
  const fragments = shown ? combinedFragments(shown) : []
  const lifelines = shown ? shown.lifelines.map((l) => l.object) : []
  const interactions = Object.keys(ws.interactions ?? {})
  const sequences = ws.views.filter((one) => one.interaction !== undefined).map((one) => one.id)
  const message = () => (messages.length > 0 && random() < 0.9 ? pick(random, messages) : 'm-nope')
  const fragment = () => (fragments.length > 0 && random() < 0.9 ? pick(random, fragments).id : 'f-nope')
  const end = () => (lifelines.length > 0 && random() < 0.75 ? pick(random, lifelines) : near.box())
  const lines = ws.model.connections.map((c) => c.id)
  const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
  return { ...near, shown, messages, fragments, lifelines, interactions, sequences, message, fragment, end, line }
}

/** Mostly one of what a schema takes, now and then one it refuses. */
const mostly = <T, U>(random: () => number, good: readonly T[], bad: readonly U[], odds = 0.12): T | U => (random() < odds ? pick(random, bad) : pick(random, good))
/** A time on a timing diagram's axis: whole and not, 0, now and then below 0 or past its most. */
const timeOf = (random: () => number) => mostly(random, [0, 1, 2.5, 3, 5, 10, 40], [-1, 1e9 + 1, '3'])
/** What a message says, and the operations it may call. */
const messageText = (random: () => number) => mostly(random, ['order()', ' pay ', 'Ümlaut 𝒳', 'ok'], ['', '   ', 'x'.repeat(1001)])
const operationOf = (random: () => number) => mostly(random, ['pay', 'ship', ' pay ', 'nope', ''], ['x'.repeat(201)])

/** A message as add_message gets it: its ends, kind and text, and now and then all else it takes. */
function messageArgs(random: () => number, story: ReturnType<typeof storyOf>): Record<string, unknown> {
  const args: Record<string, unknown> = { from: story.end(), to: story.end(), kind: random() < 0.95 ? pick(random, MESSAGE_KINDS) : 'nope', text: messageText(random) }
  if (random() < 0.2) args['operation'] = operationOf(random)
  if (random() < 0.15) args['relationship_id'] = story.line()
  if (random() < 0.25) args['position'] = mostly(random, [1, 2, story.messages.length + 1, story.messages.length + 3], [0, 10_001, 1.5])
  if (random() < 0.2) {
    args['fragment_id'] = story.fragment()
    if (random() < 0.7) args['operand'] = pick(random, [1, 2, 3, 0])
  } else if (random() < 0.03) args['operand'] = 1
  if (random() < 0.15) args['at'] = timeOf(random)
  return args
}

/** The families of slice 3b, mixed with the reads and moves of slices 1 to 3a. */
const STORIES = {
  /** Flows made, their steps added along relationships, edited, moved, deleted, their style set (J13, J97). */
  flows: (random, ws, open) => {
    const { view, cards, all, box } = around(random, ws, open)
    const flows = ws.views.filter((one) => one.flow !== undefined).map((one) => one.id)
    const steps = (view.flow?.steps ?? []).map((one) => one.id)
    const step = () => (steps.length > 0 && random() < 0.9 ? pick(random, steps) : 's-nope')
    const lines = ws.model.connections.map((c) => c.id)
    const line = () => (lines.length > 0 && random() < 0.9 ? pick(random, lines) : 'c-nope')
    const roll = random()
    if (view.flow === undefined && flows.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, flows) } }
    if (roll < 0.1) {
      return { name: 'create_flow', args: { name: mostly(random, ['Checkout', ' Pay an order ', 'Ümlaut 𝒳'], ['', 'x'.repeat(201)]), ...(random() < 0.3 && { inside_box_id: random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' }) } }
    }
    if (roll < 0.4) {
      const args: Record<string, unknown> = { relationship_id: line(), text: mostly(random, ['Places an order', '  Pays  ', 'Reads 𝒳'], ['', 'x'.repeat(1001)]) }
      if (random() < 0.3) args['technology'] = pick(random, ['HTTPS', ' gRPC ', '', 'x'.repeat(201)])
      if (random() < 0.3) args['reverse'] = random() < 0.95 ? random() < 0.7 : 'yes'
      if (random() < 0.3) args['position'] = mostly(random, [1, 2, steps.length + 1, steps.length + 4], [0, 10_001, 1.5])
      return { name: 'add_flow_step', args }
    }
    if (roll < 0.52) {
      const args: Record<string, unknown> = { step_id: step() }
      if (random() < 0.5) args['text'] = mostly(random, ['Orders', ' Spaced '], ['', 'x'.repeat(1001)])
      if (random() < 0.4) args['technology'] = pick(random, ['JSON', '', ' Kafka '])
      if (random() < 0.3) args['reverse'] = random() < 0.5
      return { name: 'edit_flow_step', args }
    }
    if (roll < 0.62) return { name: 'move_flow_step', args: { step_id: step(), position: mostly(random, [1, 2, 3, steps.length, steps.length + 2], [0, 10_001, 2.5]) } }
    if (roll < 0.7) return { name: 'delete_flow_step', args: { step_id: step() } }
    if (roll < 0.78) return { name: 'set_flow_style', args: { style: mostly(random, ['collaboration', 'sequence', 'sequence'], ['nope']) } }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.9 && cards.length >= 2) return { name: 'add_relationship', args: { from: box(), to: box(), label: 'Calls' } }
    if (roll < 0.95) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Sequence diagrams made, messages added, edited, moved and deleted, calling operations; communication diagrams of them (J107, J112). */
  interactions: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const { cards, all } = story
    const roll = random()
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    if (roll < 0.1) {
      const args: Record<string, unknown> = { name: mostly(random, ['Checkout', ' Pay ', 'Ümlaut 𝒳'], ['', 'x'.repeat(201)]) }
      if (random() < 0.25) args['inside_box_id'] = random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody'
      if (random() < 0.6) args['lifeline_box_ids'] = random() < 0.9 ? someOf(random, cards.length > 0 ? cards : [...all, 'nobody']) : ['nobody']
      if (random() < 0.3) args['notation'] = pick(random, ['umlSequence', 'sysmlSequence', 'nope'])
      return { name: 'create_interaction', args }
    }
    if (roll < 0.4) return { name: 'add_message', args: messageArgs(random, story) }
    if (roll < 0.54) {
      const args: Record<string, unknown> = { message_id: story.message() }
      if (random() < 0.3) args['kind'] = pick(random, [...MESSAGE_KINDS, 'nope'])
      if (random() < 0.25) args['from'] = story.end()
      if (random() < 0.25) args['to'] = story.end()
      if (random() < 0.4) args['text'] = messageText(random)
      if (random() < 0.2) args['operation'] = operationOf(random)
      if (random() < 0.15) args['relationship_id'] = random() < 0.4 ? '' : story.line()
      if (random() < 0.1) args['at'] = timeOf(random)
      return { name: 'edit_message', args }
    }
    if (roll < 0.63) return { name: 'move_message', args: { message_id: story.message(), position: mostly(random, [1, 2, 3, story.messages.length, story.messages.length + 2], [0, 10_001]) } }
    if (roll < 0.69) return { name: 'delete_message', args: { message_id: story.message() } }
    if (roll < 0.75) {
      const shown = story.interactions.length > 0 && random() < 0.85 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!'])
      return { name: 'create_view', args: { name: mostly(random, ['Talk', ' Who talks '], ['']), interaction_id: shown, ...(random() < 0.3 && { notation: pick(random, ['umlCommunication', 'umlTiming']) }) } }
    }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.93) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Timing diagrams: views of an interaction along time, state changes, constraints, how a band is drawn, messages at a time (J115). */
  timing: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const { view } = story
    const timings = ws.views.filter((one) => one.interaction !== undefined && one.notation === 'umlTiming').map((one) => one.id)
    const lifeline = () => (story.lifelines.length > 0 && random() < 0.85 ? pick(random, story.lifelines) : story.box())
    const changes = (story.shown?.stateChanges ?? []).map((one) => one.id)
    const change = () => (changes.length > 0 && random() < 0.9 ? pick(random, changes) : 'sc-nope')
    const constraints = (story.shown?.timeConstraints ?? []).map((one) => one.id)
    const roll = random()
    if (view.notation !== 'umlTiming' && timings.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, timings) } }
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    if (roll < 0.08) {
      const shown = story.interactions.length > 0 && random() < 0.85 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!'])
      return { name: 'create_view', args: { name: mostly(random, ['Over time', ' Timing '], ['']), interaction_id: shown, notation: mostly(random, ['umlTiming', 'umlTiming', 'umlCommunication'], ['nope']) } }
    }
    if (roll < 0.34) return { name: 'add_state_change', args: { lifeline_id: lifeline(), at: timeOf(random), state: mostly(random, ['Idle', ' Busy ', 'Done'], ['', 'x'.repeat(201)]) } }
    if (roll < 0.46) {
      const args: Record<string, unknown> = { state_change_id: change() }
      if (random() < 0.6) args['at'] = timeOf(random)
      if (random() < 0.5) args['state'] = mostly(random, ['Waiting', ' Idle '], [''])
      return { name: 'edit_state_change', args }
    }
    if (roll < 0.52) return { name: 'delete_state_change', args: { state_change_id: change() } }
    if (roll < 0.64) {
      const from = timeOf(random)
      return { name: 'add_time_constraint', args: { lifeline_id: lifeline(), from, ...(random() < 0.6 && { to: random() < 0.85 && typeof from === 'number' ? from + mostly(random, [0, 1, 3], [-1]) : timeOf(random) }), text: mostly(random, ['{t..t+3}', ' {0..5} '], ['', 'x'.repeat(201)]) } }
    }
    if (roll < 0.7) return { name: 'delete_time_constraint', args: { constraint_id: constraints.length > 0 && random() < 0.9 ? pick(random, constraints) : 'tc-nope' } }
    if (roll < 0.78) return { name: 'set_timeline', args: { lifeline_id: lifeline(), style: mostly(random, ['state', 'value', 'value'], ['nope']) } }
    if (roll < 0.83) return { name: 'add_message', args: { ...messageArgs(random, story), at: timeOf(random) } }
    if (roll < 0.86) return { name: 'edit_message', args: { message_id: story.message(), at: timeOf(random) } }
    if (roll < 0.93) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Combined fragments put around messages, refs naming interactions, edited and deleted; messages into their operands and moved between them. */
  fragments: (random, ws, open) => {
    const story = storyOf(random, ws, open)
    const roll = random()
    if (story.shown === undefined && story.sequences.length > 0 && roll < 0.6) return { name: 'open_view', args: { view_id: pick(random, story.sequences) } }
    const guard = () => mostly(random, ['paid', ' else ', ''], ['x'.repeat(201)])
    const refersTo = () => (story.interactions.length > 0 && random() < 0.8 ? pick(random, story.interactions) : pick(random, ['nope', 'bad id!', ' padded ']))
    if (roll < 0.3) {
      const operator = random() < 0.95 ? pick(random, INTERACTION_OPERATORS) : 'nope'
      const args: Record<string, unknown> = { operator }
      if (operator !== 'ref' || random() < 0.1) {
        const left = [...story.messages]
        args['operands'] = Array.from({ length: pick(random, [1, 1, 2, 3, 0]) }, () => ({
          ...(random() < 0.5 && { guard: guard() }),
          message_ids: random() < 0.9 ? left.splice(0, Math.floor(random() * 3)) : [story.message()],
        }))
      }
      if (operator === 'ref' ? random() < 0.9 : random() < 0.05) args['text'] = mostly(random, ['Pay', ' Ship it '], ['', 'x'.repeat(201)])
      if (random() < 0.3) args['covers'] = random() < 0.85 && story.lifelines.length > 0 ? someOf(random, story.lifelines) : ['nobody']
      if (operator === 'ref' && random() < 0.5) args['interaction_id'] = refersTo()
      return { name: 'add_fragment', args }
    }
    if (roll < 0.48) {
      const id = story.fragment()
      const found = story.fragments.find((one) => one.id === id)
      const args: Record<string, unknown> = { fragment_id: id }
      if (random() < 0.3) args['operator'] = pick(random, [...INTERACTION_OPERATORS, 'nope'])
      if (random() < 0.35) args['guards'] = Array.from({ length: (found?.operands.length ?? 1) + (random() < 0.85 ? 0 : 1) }, guard)
      if (random() < 0.25) args['text'] = pick(random, ['Pays', '', ' Ships '])
      if (random() < 0.2) args['covers'] = random() < 0.85 && story.lifelines.length > 0 ? someOf(random, story.lifelines) : ['nobody']
      if (random() < 0.2) args['interaction_id'] = random() < 0.3 ? '' : refersTo()
      return { name: 'edit_fragment', args }
    }
    if (roll < 0.55) return { name: 'delete_fragment', args: { fragment_id: story.fragment() } }
    if (roll < 0.68) return { name: 'add_message', args: { ...messageArgs(random, story), fragment_id: story.fragment(), operand: pick(random, [1, 1, 2, 3]) } }
    if (roll < 0.77) return { name: 'move_message', args: { message_id: story.message(), position: pick(random, [1, 2, 3, story.messages.length, 0]) } }
    if (roll < 0.86) return { name: 'read_diagram', args: {} }
    if (roll < 0.93) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Regions of a composite state of a state machine: frames on the view inside it around its own states (J105). */
  regions: (random, ws, open) => {
    const { view, all, box, boxes } = around(random, ws, open)
    const composites = ws.model.objects.filter((one) => ws.model.objects.some((inner) => inner.parent === one.id)).map((one) => one.id)
    const composite = () => (composites.length > 0 && random() < 0.85 ? pick(random, composites) : box())
    const roll = random()
    if (roll < 0.45) {
      const id = composite()
      const own = ws.model.objects.filter((one) => one.parent === id).map((one) => one.id)
      const objects = own.length > 0 && random() < 0.8 ? someOf(random, own) : random() < 0.8 ? boxes() : pick(random, [[], ['nobody'], [...own, ...own]])
      return { name: 'add_region', args: { box_id: id, box_ids: objects, ...(random() < 0.5 && { name: mostly(random, ['Left', ' Right '], ['', 'x'.repeat(201)]) }) } }
    }
    if (roll < 0.6) return { name: 'open_view', args: { inside_box_id: composite() } }
    if (roll < 0.7) return { name: 'read_diagram', args: {} }
    if (roll < 0.77) return { name: 'ungroup_boxes', args: { box_ids: boxes() } }
    const frames = (view.groups ?? []).map((one) => one.id)
    if (roll < 0.84 && frames.length > 0) return { name: 'delete_group', args: { group_id: pick(random, frames) } }
    if (roll < 0.9) return { name: 'add_box', args: { name: pick(random, ['Waiting', 'Paid']), kind: 'box', at: placeOf(random) } }
    if (roll < 0.95) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** SysML v2 views made with their data and the boxes they expose, and moved into boxes (SysML 8/10): create_view as slice 2 left it out. */
  sysmlViews: (random, ws, open) => {
    const { cards, all, box, boxes } = around(random, ws, open)
    const made = ws.views.filter((one) => one.sysml !== undefined).map((one) => one.id)
    const target = () => (made.length > 0 && random() < 0.85 ? pick(random, made) : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const roll = random()
    if (roll < 0.3) {
      const sysml = pick(random, [
        {}, { metaclass: 'ViewDefinition' }, { expose: cards.length > 0 ? someOf(random, cards) : ['nobody'] }, { expose: boxes() },
        { type: 'StandardViewDefinitions::InterconnectionView' }, { render: ' Views::asTreeDiagram ' }, { filters: [] }, { filters: ['@SysML::PartUsage'] },
        { doc: ' About the parts ', aliases: ['Eng for Car::engine'] }, { doc: null }, { viewpoints: ['satisfy requirement s : Structure;'] },
        { metaclass: 'Nope' }, { expose: [] }, { type: '' }, { metaclass: 'ViewUsage', expose: all.slice(0, 2), render: 'Views::asInterconnectionDiagram' },
      ])
      return { name: 'create_view', args: { name: mostly(random, ['Structure', ' Parts '], ['', 'x'.repeat(201)]), sysml, ...(random() < 0.2 && { copy: random() < 0.5 }) } }
    }
    if (roll < 0.47) return { name: 'create_view', args: { view_id: target(), inside_box_id: random() < 0.25 ? '' : random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.52) return { name: 'create_view', args: { view_id: target(), ...(random() < 0.5 ? { sysml: { doc: 'x' } } : { name: 'Both' }) } }
    if (roll < 0.62) return { name: 'place_box', args: { box_id: random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.72) return { name: 'read_diagram', args: {} }
    if (roll < 0.79) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.92) return { name: 'open_view', args: { view_id: made.length > 0 && random() < 0.6 ? pick(random, made) : pick(random, ws.views).id } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  },
  /** Arguments the schemas of slice 3b refuse, mixed with ones they take. */
  storyArguments: (random) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(201), 'x'.repeat(501), 'x'.repeat(1001), 5, -1, 0, 1.5, 10_001, 1e9 + 1, 1e300, true, [], [''], ['a', 'a'], {}, { x: 1 }, 'nope', 'bad id!']
    const name = pick(random, [...STORY_TOOLS, 'create_view', 'add_messages', 'Create_flow'])
    const keys = ['name', 'inside_box_id', 'relationship_id', 'text', 'technology', 'reverse', 'position', 'step_id', 'style', 'lifeline_box_ids', 'notation', 'from', 'to', 'kind', 'operation', 'fragment_id', 'operand', 'at', 'message_id', 'operator', 'operands', 'covers', 'interaction_id', 'guards', 'lifeline_id', 'state', 'state_change_id', 'constraint_id', 'box_id', 'box_ids', 'sysml', 'view_id', 'copy', 'context_of', 'extra']
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.12) args[key] = random() < 0.4 ? pick(random, ['landscape', 'Checkout', 'sync', 'alt', 'ref', 'sequence', 'value', 'umlTiming', 'sysmlSequence', 1, 2, 3, true, ['a'], [{ message_ids: [] }], [{ guard: 'ok', message_ids: ['m1'] }], { expose: ['a'] }, { metaclass: 'ViewDefinition' }]) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
type Story = keyof typeof STORIES

/** The boxes standing on the Overview by themselves, no sticky notes. */
const topBoxes = (ws: Workspace) => Object.keys(ws.views.find((one) => one.id === ROOT_VIEW_ID)?.positions ?? {}).filter((id) => {
  const found = ws.model.objects.find((o) => o.id === id)
  return found !== undefined && found.shape !== 'stickyNote'
})

/** Events applied as the model applies them, refused ones passed over: what a start is after them. */
function appliedAll(ws: Workspace, events: readonly WorkspaceEvent[]): Workspace {
  let now = ws
  for (const event of events) {
    try {
      now = applyEvent(now, event)
    } catch {
      // The model refuses it, as `record` will.
    }
  }
  return now
}

/** A relationship between two boxes of the Overview, where it has two and now and then. */
function seededLine(random: () => number, ws: Workspace): WorkspaceEvent[] {
  const top = topBoxes(ws)
  if (top.length < 2 || random() < 0.4) return []
  const [from, to] = someOf(random, top, 2)
  return to === undefined ? [] : [{ type: 'connected', view: ROOT_VIEW_ID, from, to, label: 'Seeded' } as WorkspaceEvent]
}

/** A sequence diagram on the Overview with lifelines and messages, a class with operations now and then, and fragments around them. */
function seededInteraction(random: () => number, ws: Workspace, fragments: number): WorkspaceEvent[] {
  const top = topBoxes(ws)
  const events: WorkspaceEvent[] = [...seededLine(random, ws)]
  if (top.length > 0 && random() < 0.5) {
    const holder = pick(random, top)
    events.push({ type: 'objectEdited', object: holder, name: ws.model.objects.find((o) => o.id === holder)!.name, details: { uml: { metaclass: 'Class', operations: [{ name: 'pay' }, { name: 'ship' }] } } } as WorkspaceEvent)
  }
  events.push({ type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Seeded talk', lifelines: top.length > 0 ? someOf(random, top, 3) : [] } as WorkspaceEvent)
  const after = appliedAll(ws, events)
  const view = after.views.at(-1)!
  const shown = interactionOfView(after, view.id)
  if (shown === undefined) return events
  const lifelines = shown.lifelines.map((l) => l.object)
  if (lifelines.length > 0) {
    for (let i = 0; i < Math.floor(random() * 5); i++) {
      events.push({ type: 'messageAdded', view: view.id, kind: pick(random, MESSAGE_KINDS.filter((k) => k !== 'create' && k !== 'destroy')), from: pick(random, lifelines), to: pick(random, lifelines), text: `seeded ${i + 1}` } as WorkspaceEvent)
    }
  }
  const messages = interactionMessages(interactionOfView(appliedAll(ws, events), view.id) ?? shown).map((m) => m.id)
  for (let i = 0; i < fragments && messages.length > 0; i++) {
    events.push({ type: 'fragmentAdded', view: view.id, operator: pick(random, ['alt', 'opt', 'loop']), operands: [{ guard: 'seeded', messages: messages.splice(0, 1 + Math.floor(random() * 2)) }] } as WorkspaceEvent)
  }
  if (random() < 0.3) events.push({ type: 'fragmentAdded', view: view.id, operator: 'ref', operands: [], text: 'Seeded talk' } as WorkspaceEvent)
  return events
}

/** What a start of a family of slice 3b gets besides its chain: a flow with steps, a sequence or a timing diagram, a composite state. */
const STORY_STARTS: Partial<Record<Story, Prepare>> = {
  flows: (random, ws) => {
    const events = seededLine(random, ws)
    if (random() < 0.2) return events
    events.push({ type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Seeded flow' } as WorkspaceEvent)
    const after = appliedAll(ws, events)
    const flow = after.views.at(-1)!
    if (flow.flow === undefined) return events
    for (const connection of after.model.connections.filter(() => random() < 0.5).slice(0, 4)) {
      events.push({ type: 'flowStepAdded', view: flow.id, connection: connection.id, text: 'Seeded step', ...(random() < 0.3 && { reverse: true }) } as WorkspaceEvent)
    }
    return events
  },
  interactions: (random, ws) => seededInteraction(random, ws, 0),
  fragments: (random, ws) => seededInteraction(random, ws, 1 + Math.floor(random() * 2)),
  timing: (random, ws) => {
    const events = seededInteraction(random, ws, 0)
    const after = appliedAll(ws, events)
    const sequence = after.views.find((one) => one.interaction !== undefined && one.notation === undefined)
    if (sequence === undefined || random() < 0.15) return events
    events.push({ type: 'viewAdded', view: sequence.id, name: 'Seeded timing', copy: false, interaction: sequence.interaction!, notation: 'umlTiming' } as WorkspaceEvent)
    const timing = appliedAll(after, events.slice(-1)).views.at(-1)!
    const lifelines = interactionOfView(after, sequence.id)?.lifelines.map((l) => l.object) ?? []
    for (let i = 0; i < Math.floor(random() * 4) && lifelines.length > 0; i++) {
      events.push({ type: 'stateChangeAdded', view: timing.id, lifeline: pick(random, lifelines), at: i * 5, state: pick(random, ['Idle', 'Busy']) } as WorkspaceEvent)
    }
    if (lifelines.length > 0 && random() < 0.5) events.push({ type: 'timeConstraintAdded', view: timing.id, lifeline: lifelines[0]!, from: 0, to: 5, text: '{0..5}' } as WorkspaceEvent)
    return events
  },
  regions: (random, ws) => {
    // A composite state on the Overview with states inside it, on the view inside it (J105).
    const added: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Seeded state', at: { x: -2000, y: -2000 } } as WorkspaceEvent
    const after = appliedAll(ws, [added])
    const composite = after.model.objects.at(-1)
    if (composite === undefined || after === ws) return []
    const inside = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i): WorkspaceEvent => ({ type: 'objectAdded', view: `inside-${composite.id}`, kind: 'box', name: `State ${i + 1}`, at: { x: i * 300, y: 0 } }) as WorkspaceEvent)
    return [added, ...inside]
  },
  sysmlViews: (random, ws) => {
    const top = topBoxes(ws)
    if (random() < 0.3) return []
    return [{ type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Seeded parts', copy: false, sysml: { metaclass: 'ViewUsage' }, expose: top.length > 0 ? someOf(random, top) : [] } as WorkspaceEvent]
  },
}

/**
 * The fewest calls compared per family of slice 3b, a little below what was measured on
 * 2026-12-22 (1000 of 1000 in each, no sequence ends early): never lowered.
 */
const STORY_FLOORS: Record<Story, number> = { flows: 980, interactions: 980, timing: 980, fragments: 980, regions: 980, sysmlViews: 980, storyArguments: 980 }

describe('the session in the core against sessionEditor, slice 3b (#119)', () => {
  it('runs seeded sequences of flows, sequence and timing diagrams, fragments, regions and SysML views, mixed with the slices before, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(STORIES, 1194, 700, STORY_STARTS)
    console.log(`session stories: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session stories answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(STORIES) as Story[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(STORY_FLOORS)) expect(compared.get(family as Story), family).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused; so did create_view, which now makes SysML views and views of interactions.
    expect([...STORY_TOOLS, 'create_view'].filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('each tool of slice 3b by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s, label: 'Buys from' } as WorkspaceEvent
  const shopped = historyOf(emptyWorkspace(), [...shop, line]).states.at(-1)!
  const c = shopped.model.connections[0]!.id
  /** The Shop a class with operations, the Buyer one more box that is no lifeline. */
  const classy: WorkspaceEvent[] = [
    ...shop, line,
    { type: 'objectEdited', object: s, name: 'Shop', details: { uml: { metaclass: 'Class', operations: [{ name: 'pay' }, { name: 'ship' }] } } } as WorkspaceEvent,
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Bank', at: { x: 800, y: 0 } } as WorkspaceEvent,
  ]
  const bank = historyOf(emptyWorkspace(), classy).states.at(-1)!.model.objects.find((o) => o.name === 'Bank')!.id
  const idOf = (said: Said[], at: number) => answerOf(said[at])['id'] as string
  const OPEN_FLOW = 'Open a flow first (create_flow, or open_view with its ID): steps belong to flows.'
  const OPEN_SEQUENCE = 'Open a sequence diagram first (create_interaction, or open_view with its ID), or a communication diagram of one: messages and fragments belong to interactions.'

  it('makes flows, adds, edits, moves and deletes their steps and sets their style, refusing a step that cannot be one (J13, J97)', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, line], [
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Orders' } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'create_flow', args: { name: ' Checkout ' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: ' Places an order ', technology: ' HTTPS ' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Confirms', reverse: true, position: 1 } },
      { name: 'add_flow_step', args: { relationship_id: 'c-nope', text: 'x' } },
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3), technology: '' } }),
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3), text: ' Orders ', reverse: true } }),
      (said) => ({ name: 'edit_flow_step', args: { step_id: idOf(said, 3) } }),
      { name: 'edit_flow_step', args: { step_id: 's-nope', text: 'x' } },
      (said) => ({ name: 'move_flow_step', args: { step_id: idOf(said, 3), position: 1 } }),
      (said) => ({ name: 'move_flow_step', args: { step_id: idOf(said, 3), position: 99 } }),
      { name: 'move_flow_step', args: { step_id: 's-nope', position: 1 } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'set_flow_style', args: { style: 'sequence' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'delete_flow_step', args: { step_id: idOf(said, 4) } }),
      (said) => ({ name: 'delete_flow_step', args: { step_id: idOf(said, 4) } }),
      { name: 'create_flow', args: { name: 'Inside', inside_box_id: s } },
      { name: 'add_flow_step', args: { relationship_id: c, text: 'Buys' } },
      { name: 'create_flow', args: { name: 'X', inside_box_id: 'nobody' } },
      { name: 'create_flow', args: { name: '' } },
      { name: 'add_flow_step', args: { relationship_id: c, text: '', position: 0 } },
      { name: 'set_flow_style', args: { style: 'nope' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: OPEN_FLOW })
    expect(said[1]).toEqual({ refused: OPEN_FLOW })
    expect(said[2]).toMatchObject({ answer: { name: 'Checkout', kind: 'flow', style: 'collaboration' } })
    expect(said[3]).toMatchObject({ answer: { number: 1, relationship_id: c, from: b, to: s, text: 'Places an order', technology: 'HTTPS' } })
    expect(said[4]).toMatchObject({ answer: { number: 1, from: s, to: b, reverse: true } })
    expect(said[5]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[9]).toEqual({ refused: 'Unknown step on this flow: s-nope.' })
    expect(said[14]).toEqual({ answer: expect.objectContaining({ view: expect.objectContaining({ style: 'sequence' }) }) })
    expect(said[16]).toEqual({ answer: { changed: true } })
    expect(said[17]).toEqual({ refused: `Unknown step on this flow: ${idOf(said, 4)}.` })
    expect(said[19]).toEqual({ refused: 'That relationship cannot be a step here: on a flow inside a box, neither end may be that box or a box around it.' })
    expect(said[20]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[21]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_flow: name: Too small: expected string to have >=1 characters' })
    expect(said[22]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_flow_step: text: Too small: expected string to have >=1 characters, position: Too small: expected number to be >=1' })
  })

  it('makes sequence diagrams and adds, edits, moves and deletes their messages, calling the operations of the receiver\'s class (J107)', async () => {
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'create_interaction', args: { name: ' Checkout ', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: ' order() ' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok', position: 1 } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'pay', operation: ' pay ', relationship_id: c } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'x', operation: 'nope' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'x', operation: 'pay' } },
      { name: 'add_message', args: { from: b, to: 'nobody', kind: 'async', text: 'x' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', relationship_id: 'c-nope' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', fragment_id: 'f-nope' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'x', operand: 1 } },
      { name: 'add_message', args: { from: b, to: bank, kind: 'create', text: 'new' } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), text: 'Orders', kind: 'async', operation: 'ship' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 4), operation: '', relationship_id: '' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), from: 'nobody' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), operation: 'nope' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), relationship_id: 'c-nope' } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2), to: b, from: s } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 2) } }),
      { name: 'edit_message', args: { message_id: 'm-nope', text: 'x' } },
      (said) => ({ name: 'move_message', args: { message_id: idOf(said, 2), position: 1 } }),
      (said) => ({ name: 'move_message', args: { message_id: idOf(said, 2), position: 99 } }),
      { name: 'move_message', args: { message_id: 'm-nope', position: 1 } },
      (said) => ({ name: 'delete_message', args: { message_id: idOf(said, 3) } }),
      (said) => ({ name: 'delete_message', args: { message_id: idOf(said, 3) } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'create_view', args: { name: ' Who talks ', interaction_id: answerOf(said[1])['interaction_id'] } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'shipped' } }),
      { name: 'create_view', args: { name: 'Talk', interaction_id: 'nope' } },
      { name: 'create_view', args: { name: 'Talk', notation: 'umlTiming' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'In the shop', inside_box_id: s, notation: 'sysmlSequence' } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'Plain', notation: 'umlSequence' } },
      { name: 'create_interaction', args: { name: 'X', lifeline_box_ids: ['nobody'] } },
      { name: 'create_interaction', args: { name: 'X', inside_box_id: 'nobody' } },
      { name: 'create_interaction', args: { name: 'X', notation: 'umlTiming', lifeline_box_ids: [s, s] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: OPEN_SEQUENCE })
    expect(said[1]).toMatchObject({ answer: { name: 'Checkout', kind: 'interaction', interaction_id: expect.any(String) } })
    expect(said[2]).toMatchObject({ answer: { number: 1, kind: 'sync', from: b, to: s, text: 'order()' } })
    expect(said[3]).toMatchObject({ answer: { number: 1, kind: 'reply', from: s, to: b } })
    expect(said[4]).toMatchObject({ answer: { operation: 'pay', relationship_id: c } })
    expect(said[5]).toEqual({ refused: `Box ${s} has no operation nope: its operations are pay, ship.` })
    expect(said[6]).toEqual({ refused: `Box ${b} has no operation pay: give it a UML class with operations first (edit_box uml).` })
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[8]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[9]).toEqual({ refused: 'Unknown fragment on this sequence diagram: f-nope.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_message: Supply operand with fragment_id.' })
    expect(said[17]).toMatchObject({ answer: { from: s, to: b } })
    expect(said[19]).toEqual({ refused: 'Unknown message on this sequence diagram: m-nope.' })
    expect(said[24]).toEqual({ refused: `Unknown message on this sequence diagram: ${idOf(said, 3)}.` })
    expect(said[26]).toMatchObject({ answer: { name: 'Who talks', kind: 'interaction', notation: 'umlCommunication' } })
    expect(said[29]).toMatchObject({ refused: expect.stringContaining('Unknown interaction: nope. The interactions are ') })
    expect(said[30]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: Supply notation with interaction_id.' })
    expect(said[35]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('puts combined fragments around messages, refs naming interactions, edits and deletes them (J107, J116)', async () => {
    const messages = (said: Said[]) => ((answerOf(said[4])['interaction'] as { messages: { id: string }[] }).messages).map((m) => m.id)
    const fragmentAt = (said: Said[], at: number) => idOf(said, at)
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok' } },
      { name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'pay' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_fragment', args: { operator: 'alt', operands: [{ guard: ' paid ', message_ids: [messages(said)[0]] }, { guard: 'else', message_ids: [messages(said)[1]] }] } }),
      (said) => ({ name: 'add_fragment', args: { operator: 'loop', operands: [{ message_ids: [messages(said)[2]] }], covers: [b] } }),
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: ['m-nope'] }] } },
      (said) => ({ name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [messages(said)[0]] }, { message_ids: [messages(said)[0]] }] } }),
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [] }], covers: ['nobody'] } },
      { name: 'add_fragment', args: { operator: 'opt', operands: [{ message_ids: [] }] } },
      { name: 'add_fragment', args: { operator: 'ref', text: ' Pay ' } },
      { name: 'add_fragment', args: { operator: 'ref', text: 'Pay', interaction_id: 'nope' } },
      (said) => ({ name: 'add_fragment', args: { operator: 'ref', text: 'Checkout', interaction_id: answerOf(said[0])['interaction_id'], covers: [s] } }),
      { name: 'add_fragment', args: { operator: 'ref' } },
      { name: 'add_fragment', args: { operator: 'alt' } },
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'refund', fragment_id: fragmentAt(said, 5), operand: 2 } }),
      (said) => ({ name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'x', fragment_id: fragmentAt(said, 5), operand: 3 } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), guards: ['', ' otherwise '] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), guards: ['x'] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), operator: 'ref' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), interaction_id: 'nope' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 5), interaction_id: answerOf(said[0])['interaction_id'] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 11), interaction_id: answerOf(said[0])['interaction_id'], text: 'Again' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 13), interaction_id: '' } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 6), operator: 'par', covers: [b, s] } }),
      (said) => ({ name: 'edit_fragment', args: { fragment_id: fragmentAt(said, 6) } }),
      { name: 'edit_fragment', args: { fragment_id: 'f-nope', text: 'x' } },
      (said) => ({ name: 'move_message', args: { message_id: messages(said)[2], position: 1 } }),
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'delete_fragment', args: { fragment_id: fragmentAt(said, 5) } }),
      (said) => ({ name: 'delete_fragment', args: { fragment_id: fragmentAt(said, 5) } }),
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[5]).toMatchObject({ answer: { operator: 'alt', operands: [{ guard: 'paid' }, { guard: 'else' }] } })
    expect(said[7]).toEqual({ refused: 'Unknown message on this sequence diagram: m-nope.' })
    expect(said[8]).toEqual({ refused: 'Name each message in one operand only.' })
    expect(said[9]).toEqual({ refused: 'Box nobody is no lifeline here.' })
    expect(said[12]).toMatchObject({ refused: expect.stringContaining('Unknown interaction: nope.') })
    expect(said[14]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_fragment: A ref names the interaction it refers to in text.' })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_fragment: A ref has text and no operands; every other operator has operands.' })
    expect(said[17]).toEqual({ refused: `Fragment ${fragmentAt(said, 5)} has 2 operands.` })
    expect(said[19]).toEqual({ refused: 'Give a guard for each of its 2 operands, in order.' })
    expect(said[20]).toEqual({ refused: 'A ref stays a ref, and nothing else becomes one: delete_fragment and add_fragment instead.' })
    expect(said[22]).toEqual({ refused: 'Only a ref names an interaction.' })
    expect(said[27]).toEqual({ refused: 'Unknown fragment on this sequence diagram: f-nope.' })
    expect(said[31]).toEqual({ refused: `Unknown fragment on this sequence diagram: ${fragmentAt(said, 5)}.` })
  })

  it('draws a timing diagram of an interaction: state changes, constraints, bands and messages at a time (J115)', async () => {
    const interaction = (said: Said[]) => answerOf(said[0])['interaction_id'] as string
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      (said) => ({ name: 'create_view', args: { name: ' Over time ', interaction_id: interaction(said), notation: 'umlTiming' } }),
      { name: 'add_state_change', args: { lifeline_id: b, at: 0, state: ' Idle ' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Busy' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Busy' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 5, state: 'Waiting' } },
      { name: 'add_state_change', args: { lifeline_id: 'nobody', at: 1, state: 'x' } },
      { name: 'add_state_change', args: { lifeline_id: bank, at: 1, state: 'x' } },
      { name: 'add_state_change', args: { lifeline_id: b, at: -1, state: 'x' } },
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), at: 0 } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), at: 7.5 } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), state: 'Waiting' } }),
      (said) => ({ name: 'edit_state_change', args: { state_change_id: idOf(said, 4), state: ' Done ', at: 7.5 } }),
      { name: 'edit_state_change', args: { state_change_id: 'sc-nope', at: 1 } },
      (said) => ({ name: 'delete_state_change', args: { state_change_id: idOf(said, 3) } }),
      (said) => ({ name: 'delete_state_change', args: { state_change_id: idOf(said, 3) } }),
      { name: 'add_time_constraint', args: { lifeline_id: b, from: 0, to: 5, text: ' {t..t+3} ' } },
      { name: 'add_time_constraint', args: { lifeline_id: b, from: 5, to: 1, text: 'x' } },
      { name: 'add_time_constraint', args: { lifeline_id: s, from: 2, text: '{2}' } },
      { name: 'add_time_constraint', args: { lifeline_id: bank, from: 2, text: '{2}' } },
      (said) => ({ name: 'delete_time_constraint', args: { constraint_id: idOf(said, 17) } }),
      (said) => ({ name: 'delete_time_constraint', args: { constraint_id: idOf(said, 17) } }),
      { name: 'set_timeline', args: { lifeline_id: s, style: 'value' } },
      { name: 'set_timeline', args: { lifeline_id: s, style: 'value' } },
      { name: 'set_timeline', args: { lifeline_id: bank, style: 'state' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'shipped', at: 3 } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 26), at: 4.5 } }),
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'add_state_change', args: { lifeline_id: b, at: 1, state: 'x' } },
      { name: 'delete_time_constraint', args: { constraint_id: 'tc-nope' } },
      { name: 'set_timeline', args: { lifeline_id: b, style: 'value' } },
      (said) => ({ name: 'create_view', args: { name: 'From the Overview', interaction_id: interaction(said), notation: 'umlTiming' } }),
      { name: 'read_diagram', args: {} },
      { name: 'delete_time_constraint', args: { constraint_id: 'tc-nope' } },
      { name: 'read_history', args: {} },
    ])
    expect(said[2]).toMatchObject({ answer: { name: 'Over time', kind: 'interaction', notation: 'umlTiming' } })
    expect(said[3]).toEqual({ answer: { id: expect.any(String), lifeline_id: b, at: 0, state: 'Idle' } })
    expect(said[5]).toEqual(said[4])
    expect(said[7]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[8]).toEqual({ refused: `Box ${bank} is no lifeline here: add_message with it, or place_box, makes it one.` })
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_state_change: at: Too small: expected number to be >=0' })
    expect(said[10]).toEqual({ refused: `Box ${b} already changes its state at 0: edit or delete that state change.` })
    expect(said[14]).toEqual({ refused: 'Unknown state change here: sc-nope. read_diagram lists the state_changes.' })
    expect(said[18]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_time_constraint: to is not before from.' })
    expect(said[22]).toEqual({ refused: `Unknown constraint here: ${idOf(said, 17)}. read_diagram lists the time_constraints.` })
    expect(said[23]).toEqual({ answer: { lifeline_id: s, style: 'value' } })
    expect(said[30]).toEqual({ refused: OPEN_SEQUENCE })
  })

  it('adds regions to a composite state, around its own states on the view inside it (J105)', async () => {
    const composite: WorkspaceEvent[] = [
      ...shop,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Waiting', at: { x: 0, y: 0 } } as WorkspaceEvent,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Paid', at: { x: 400, y: 0 } } as WorkspaceEvent,
      { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Shipped', at: { x: 800, y: 0 } } as WorkspaceEvent,
    ]
    const inner = historyOf(emptyWorkspace(), composite).states.at(-1)!.model.objects.filter((o) => o.parent === s).map((o) => o.id)
    const said = await inBoth(emptyWorkspace(), composite, [
      { name: 'add_region', args: { box_id: s, box_ids: [inner[0]] } },
      { name: 'add_region', args: { box_id: s, name: ' Right ', box_ids: [inner[1], inner[2]] } },
      { name: 'add_region', args: { box_id: s, box_ids: [b] } },
      { name: 'add_region', args: { box_id: b, box_ids: [s] } },
      { name: 'add_region', args: { box_id: 'nobody', box_ids: [inner[0]] } },
      { name: 'add_region', args: { box_id: s, box_ids: [] } },
      { name: 'add_region', args: { box_id: s, name: '', box_ids: [inner[0], inner[0]] } },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'read_diagram', args: {} },
      { name: 'add_region', args: { box_id: s, name: 'Again', box_ids: [inner[0]] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { id: expect.any(String), name: 'Region 1', members: [inner[0]] } })
    expect(said[1]).toMatchObject({ answer: { name: 'Right', members: [inner[1], inner[2]] } })
    const holds = 'A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).'
    expect(said[2]).toEqual({ refused: holds })
    expect(said[3]).toEqual({ refused: holds })
    expect(said[4]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[5]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_region: box_ids: Too small: expected array to have >=1 items' })
  })

  it('makes SysML v2 views exposing boxes and moves them into boxes; a view of an interaction; refuses in the reference\'s words (SysML 8/10)', async () => {
    const noted: WorkspaceEvent[] = [...shop, line, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Note' }, at: { x: 0, y: 400 } } as WorkspaceEvent]
    const note = historyOf(emptyWorkspace(), noted).states.at(-1)!.model.objects.find((o) => o.shape === 'stickyNote')!.id
    const said = await inBoth(emptyWorkspace(), noted, [
      { name: 'create_view', args: { name: ' Structure ', sysml: { expose: [s, b] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Defs', copy: true, sysml: { metaclass: 'ViewDefinition', type: ' Base ', render: 'Views::asTreeDiagram', doc: ' About ', aliases: ['A for B'], viewpoints: ['satisfy requirement s : S;'], filters: [] } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Empty', sysml: {} } },
      { name: 'create_view', args: { name: 'S', sysml: { expose: ['nobody'] } } },
      { name: 'create_view', args: { name: 'S', sysml: { metaclass: 'Nope' } } },
      { name: 'create_view', args: { name: 'S', sysml: { doc: null, expose: [s, s] } } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: s } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: s } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: '' } }),
      { name: 'create_view', args: { view_id: ROOT_VIEW_ID, inside_box_id: s } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: 'nobody' } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: note } }),
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), name: 'Both' } }),
      { name: 'create_view', args: { view_id: 'nowhere', inside_box_id: '' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toMatchObject({ answer: { name: 'Structure', kind: 'view', sysml: { metaclass: 'ViewUsage' } } })
    expect(said[6]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[7]).toMatchObject({ refused: expect.stringContaining('sysml.metaclass: Invalid option: expected one of "ViewUsage"|"ViewDefinition"') })
    expect(said[8]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: sysml.expose: Use each ID once.' })
    expect(said[9]).toMatchObject({ answer: { changed: true, scope: s } })
    expect(said[10]).toMatchObject({ answer: { changed: false, scope: s } })
    expect(said[12]).toEqual({ refused: 'landscape is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[13]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[14]).toMatchObject({ refused: expect.stringContaining('cannot move there: only an added SysML view moves, into a box that is no port or sticky note.') })
    expect(said[15]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: Supply view_id with sysml or inside_box_id alone: it changes that SysML view.' })
  })

  it('takes the first operand when none is named, refuses an empty operation, and takes only lifelines and own states where they belong', async () => {
    const said = await inBoth(emptyWorkspace(), classy, [
      { name: 'create_interaction', args: { name: 'Checkout', lifeline_box_ids: [b, s] } },
      { name: 'add_message', args: { from: b, to: s, kind: 'sync', text: 'order()' } },
      { name: 'add_message', args: { from: s, to: b, kind: 'reply', text: 'ok' } },
      { name: 'read_diagram', args: {} },
      (said) => ({ name: 'add_fragment', args: { operator: 'alt', operands: [{ message_ids: [idOf(said, 1)] }, { message_ids: [idOf(said, 2)] }] } }),
      (said) => ({ name: 'add_message', args: { from: b, to: s, kind: 'async', text: 'more', fragment_id: idOf(said, 4) } }),
      { name: 'add_message', args: { from: s, to: b, kind: 'async', text: 'plain', operation: '' } },
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 1), to: bank } }),
      (said) => ({ name: 'edit_message', args: { message_id: idOf(said, 1), from: bank } }),
      { name: 'read_history', args: {} },
    ])
    expect(said[5]).toMatchObject({ answer: { text: 'more', fragment_id: idOf(said, 4), operand: 1 } })
    expect(said[6]).toEqual({ refused: 'Input validation error: Invalid arguments for tool add_message: operation: Too small: expected string to have >=1 characters' })
    const lifeline = `Box ${bank} is no lifeline here: add_message with it, or place_box, makes it one.`
    expect(said[7]).toEqual({ refused: lifeline })
    expect(said[8]).toEqual({ refused: lifeline })

    // On the view inside the Shop: the Buyer placed there, no state of the Shop's, and Deep, a state
    // inside the state Waiting placed there too: inside the Shop, but no state of its own.
    const waitingAdded: WorkspaceEvent[] = [...shop, { type: 'objectAdded', view: `inside-${s}`, kind: 'box', name: 'Waiting', at: { x: 0, y: 0 } } as WorkspaceEvent]
    const waiting = historyOf(emptyWorkspace(), waitingAdded).states.at(-1)!.model.objects.find((o) => o.name === 'Waiting')!.id
    const deepAdded: WorkspaceEvent[] = [...waitingAdded, { type: 'objectAdded', view: `inside-${waiting}`, kind: 'box', name: 'Deep', at: { x: 0, y: 0 } } as WorkspaceEvent]
    const deep = historyOf(emptyWorkspace(), deepAdded).states.at(-1)!.model.objects.find((o) => o.name === 'Deep')!.id
    const placed: WorkspaceEvent[] = [
      ...deepAdded,
      { type: 'objectPlaced', view: `inside-${s}`, object: b, at: { x: 400, y: 0 } } as WorkspaceEvent,
      { type: 'objectPlaced', view: `inside-${s}`, object: deep, at: { x: 800, y: 0 } } as WorkspaceEvent,
    ]
    const there = historyOf(emptyWorkspace(), placed).states.at(-1)!
    expect(Object.keys(there.views.find((v) => v.id === `inside-${s}`)!.positions)).toEqual([waiting, b, deep])
    const regions = await inBoth(emptyWorkspace(), placed, [
      { name: 'add_region', args: { box_id: s, box_ids: [waiting, b] } },
      { name: 'add_region', args: { box_id: s, box_ids: [waiting, deep] } },
      { name: 'add_region', args: { box_id: s, box_ids: [deep] } },
      { name: 'add_region', args: { box_id: s, box_ids: [waiting] } },
      { name: 'read_history', args: {} },
    ])
    const holds = 'A region holds states inside the box, on the view inside it: add them there first (open_view with inside_box_id).'
    expect(regions.slice(0, 3)).toEqual([{ refused: holds }, { refused: holds }, { refused: holds }])
    expect(regions[3]).toMatchObject({ answer: { name: 'Region 1', members: [waiting] } })
  })

  it('says the boxes of a SysML view in the order of Object.keys, and takes a long doc up to its limit', async () => {
    const ws = handMade([{ id: 'b', kind: 'box', name: 'B' }, { id: '10', kind: 'box', name: 'Ten' }, { id: '2', kind: 'box', name: 'Two' }])
    const said = await inBoth(ws, [], [
      { name: 'create_view', args: { name: 'Numbered', sysml: { expose: ['b', '10', '2'] } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      (said) => ({ name: 'create_view', args: { view_id: idOf(said, 0), inside_box_id: 'b' } }),
      { name: 'create_view', args: { name: 'Long', sysml: { doc: 'x'.repeat(20_000) } } },
      { name: 'create_view', args: { name: 'Longer', sysml: { doc: 'x'.repeat(20_001) } } },
      { name: 'read_history', args: {} },
    ])
    // The view moved into b shows what is in b no more: b itself is off it.
    expect(said[2]).toMatchObject({ answer: { changed: true, scope: 'b', boxes: ['2', '10'] } })
    expect(said[3]).toMatchObject({ answer: { name: 'Long', sysml: { doc: 'x'.repeat(20_000) } } })
    expect(said[4]).toMatchObject({ refused: expect.stringContaining('sysml.doc: Too big') })
  })
})

/** headless.spec.ts's cases that start with add_box (#114), on the core too: the same calls in both, compared after each. */
/** The cards sized since `from` are the rooms cardRoom.ts gives them in Chromium, each kind named sized at least once. */
async function expectWebAppRooms(from: number, kinds: readonly CardKind[]) {
  const { compared, unported, differ } = await roomsAsTheWebApp(from)
  expect(differ, 'rooms the core gives otherwise than cardRoom.ts in Chromium').toEqual([])
  expect(Object.fromEntries(unported), 'cards the core did not size').toEqual({})
  for (const kind of kinds) expect(compared.get(kind) ?? 0, `cards of ${kind} sized`).toBeGreaterThan(0)
}

/** A card's text: Markdown of a few blocks, or a plain one long enough to wrap. */
const cardText = (random: () => number) => (random() < 0.6 ? markdownOf(random) : pick(random, DESCRIPTIONS.slice(0, -1)))
/** The columns of a table, as add_box takes them: some with a type or a key, now and then none. */
const columnsOf = (random: () => number) =>
  Array.from({ length: Math.floor(random() * 7) }, (_, i) => ({ name: `${pick(random, ['id', 'total', 'created_at', 'customer_id', 'Ümlaut'])}${i}`, ...(random() < 0.5 && { type: pick(random, ['int', 'text', 'uuid']) }), ...(random() < 0.3 && { key: pick(random, ['primary', 'foreign', 'unique']) }) }))

/** A card of a kind as add_box gets it (slice 3c): Markdown, a UML classifier with its compartments, a SysML part, a code element, a table. */
function cardArgs(random: () => number): Record<string, unknown> {
  const args: Record<string, unknown> = { name: pick(random, ['Order', 'Payment Service', 'Order Fulfilment Service Gateway', 'Ümlaut café', 'Stock']), ...(random() < 0.7 && { at: placeOf(random) }) }
  const text = () => (random() < 0.6 ? { description: cardText(random) } : {})
  switch (pick(random, ['markdown', 'uml', 'sysml', 'code', 'table'] as const)) {
    case 'markdown':
      return { ...args, kind: pick(random, ['container', 'component', 'box', 'softwareSystem']), description: markdownOf(random) }
    case 'uml':
      return { ...args, kind: pick(random, ['box', 'component', 'code']), uml: umlOf(random), ...text() }
    case 'sysml':
      return { ...args, kind: 'box', sysml: sysmlOf(random), ...text() }
    case 'code':
      return { ...args, kind: 'code', ...(random() < 0.8 && { technology: pick(random, ['Go struct', 'Rust trait', 'Python class', 'Java interface', '']) }), ...text() }
    case 'table':
      return { ...args, kind: pick(random, ['container', 'component']), shape: 'table', columns: columnsOf(random), ...text() }
  }
}

/** The families of slice 3c: cards of every kind added, edited, resized, made another kind and stereotyped, mixed with the slices before. */
/** Cards of every kind added, their text, data and columns edited, resized, of another kind, stereotyped. */
const cardsFamily: FamilyOf = (random, ws, open) => {
  const { box } = around(random, ws, open)
  const roll = random()
  if (roll < 0.3) return { name: 'add_box', args: cardArgs(random) }
  if (roll < 0.45) {
    const args: Record<string, unknown> = { box_id: box() }
    if (random() < 0.6) args['description'] = cardText(random)
    if (random() < 0.2) args['name'] = pick(random, ['Order', 'Order Fulfilment Service Gateway Of The Shop', 'a'])
    if (random() < 0.2) args['uml'] = random() < 0.9 ? umlOf(random) : null
    if (random() < 0.15) args['sysml'] = random() < 0.9 ? sysmlOf(random) : null
    if (random() < 0.15) args['columns'] = columnsOf(random)
    if (random() < 0.1) args['shape'] = pick(random, ['table', '', 'cylinder'])
    if (random() < 0.1) args['technology'] = pick(random, ['Go struct', '', 'Rust'])
    return { name: 'edit_box', args }
  }
  if (roll < 0.6) return { name: 'resize_box', args: { box_id: box(), width: pick(random, [220, 240, 300, 600]), height: pick(random, [120, 140, 160, 200, 260, 480]) } }
  if (roll < 0.72) {
    const into = random()
    const args = into < 0.35 ? { uml: { metaclass: pick(random, ['Class', 'Interface', 'Enumeration', 'InstanceSpecification', 'Component']) } } : into < 0.65 ? { sysml: { metaclass: pick(random, ['PartUsage', 'PartDefinition', 'ActorUsage', 'UseCaseUsage', 'RequirementUsage']) } } : into < 0.85 ? { shape: 'table' } : {}
    return { name: 'change_box_kind', args: { box_id: box(), kind: into >= 0.85 ? 'code' : pick(random, ['box', 'component', 'container']), ...args } }
  }
  if (roll < 0.76) return { name: 'define_stereotype', args: { profile: 'Persistence', name: pick(random, ['Entity', 'Service']), extends: ['Class', 'Interface', 'Component'], ...(random() < 0.5 && { tags: [{ name: 'table', type: 'String' }] }) } }
  if (roll < 0.84) return { name: 'apply_stereotype', args: { box_id: box(), stereotype: pick(random, ['Entity', 'Service']), ...(random() < 0.4 && { tagged_values: { table: pick(random, ['orders', 'a long name of a table of orders']) } }) } }
  if (roll < 0.88) return { name: 'duplicate_boxes', args: { box_ids: [box()] } }
  if (roll < 0.94) return { name: 'read_diagram', args: {} }
  return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
}

const CARDS = {
  cards: cardsFamily,
  /** The calls of cards, now and then one of the families before that edits boxes or what they are. */
  cardsMixed: (random, ws, open, length, reference) => {
    const roll = random()
    const before: FamilyOf = roll < 0.65 ? EDITS.boxes : roll < 0.75 ? EDITS.lines : roll < 0.85 ? ABOUT.stereotypes : ABOUT.umlSysmlData
    if (roll < 0.5) return cardsFamily(random, ws, open, length, reference)
    if (roll < 0.95) return before(random, ws, open, length, reference)
    return FAMILIES.navigate(random, ws, open)
  },
} satisfies Record<string, FamilyOf>
type Cards = keyof typeof CARDS

/** Cards of each kind on the Overview at a start, with no size yet, for the calls to edit, resize and stereotype. */
const CARD_STARTS: Partial<Record<Cards, Prepare>> = {
  cards: (random) =>
    Array.from({ length: 1 + Math.floor(random() * 3) }, (_, i): WorkspaceEvent => {
      const { name, kind, at, ...details } = cardArgs(random)
      return { type: 'objectAdded', view: ROOT_VIEW_ID, kind: kind ?? 'box', name: `${name as string} ${i}`, details, at: (at as { x: number; y: number } | undefined) ?? { x: 1400 + i * 300, y: 900 } } as unknown as WorkspaceEvent
    }),
}

/**
 * The fewest calls compared per family of slice 3c, well below 2026-12-22's (cards 1790, cardsMixed
 * 2335, of 3200 each), as each new test of the model moves the draws: never lowered. A sequence stops where a
 * card's text is one the core does not lay out (textBrowser.spec.ts lists what): mostly Markdown
 * that markdown-it reads otherwise than the core's reader (a link found in plain text next to
 * marks, ~~ between marks), a text slanted or bold in a font the core does not draw, code in a
 * code element's text.
 */
const CARD_FLOORS: Record<Cards, number> = { cards: 1530, cardsMixed: 1980 }

describe('the session in the core against sessionEditor, slice 3c (#119)', () => {
  it('runs seeded sequences that add, edit, resize, change and stereotype cards of every kind, mixed with the slices before, as the reference does, each room as cardRoom.ts gives it', async () => {
    const from = roomed.length
    const { compared, answered, unported, report } = await runFamilies(CARDS, 1195, 640, CARD_STARTS)
    console.log(`session cards: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session cards answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    const families = Object.keys(CARDS) as Cards[]
    expect(Object.fromEntries(compared), 'calls compared per family').toEqual(Object.fromEntries(families.map((family) => [family, expect.any(Number)])))
    for (const [family, floor] of Object.entries(CARD_FLOORS)) expect(compared.get(family as Cards), family).toBeGreaterThan(floor)
    for (const tool of ['add_box', 'edit_box', 'resize_box', 'change_box_kind', 'apply_stereotype', 'duplicate_boxes']) expect(answered.get(tool) ?? 0, tool).toBeGreaterThan(10)
    const { compared: rooms, differ } = await roomsAsTheWebApp(from)
    console.log(`session cards: rooms compared with cardRoom.ts by kind ${JSON.stringify(Object.fromEntries(rooms))}`)
    expect(differ, 'rooms the core gives otherwise than cardRoom.ts in Chromium').toEqual([])
    for (const [kind, floor] of Object.entries(CARD_ROOM_FLOORS)) expect(rooms.get(kind as CardKind) ?? 0, kind).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/**
 * The fewest cards of each kind the family sized, compared with cardRoom.ts, some below what was
 * measured on 2026-12-22 (plain 223, markdown 153, uml 203, sysml 163, code 90, table 189).
 */
const CARD_ROOM_FLOORS: Record<CardKind, number> = { plain: 195, markdown: 132, uml: 176, sysml: 140, code: 75, table: 163 }

describe('each kind of card by hand, placed, resized and added (#119, slice 3c)', () => {
  const MARKDOWN = '# Orders\n\nTakes the **orders** and pays them, *each* once:\n\n- by card\n- by `invoice`, sent at night\n  1. checked\n  2. paid\n\n> never twice\n\n```\nlet paid = true\n```\n\n---\n\n- [x] shipped'
  const CLASS = { metaclass: 'Class', attributes: [{ name: 'id', type: 'int', visibility: 'private' }, { name: 'total', type: 'Money [0..1]' }, { name: 'veryLongAttributeNameThatRunsOnAndOn', type: 'List<Order>' }], operations: [{ name: 'pay', parameters: [{ name: 'amount', type: 'Money' }], returnType: 'void' }, { name: 'cancel' }] }
  const PART = { metaclass: 'PartUsage', type: 'Engine', attributes: [{ name: 'mass', type: 'Real' }, { name: 'power', type: 'Real' }], ports: [{ name: 'fuel', type: 'FuelPort' }] }
  /** A card of each kind, on the Overview side by side, as a workspace written by hand. */
  const cards = () =>
    handMade([
      { id: 'M', kind: 'container', name: 'Orders', description: MARKDOWN },
      { id: 'C', kind: 'box', name: 'Order', uml: CLASS },
      { id: 'S', kind: 'box', name: 'engine', sysml: PART },
      { id: 'K', kind: 'code', name: 'OrderRepository', technology: 'Go struct', description: 'id: int\n---\nsave(o Order): error' },
      { id: 'T', kind: 'container', name: 'orders', shape: 'table', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total', type: 'int' }, { name: 'customer_id', key: 'foreign' }] },
      { id: 'N', kind: 'box', name: 'Plain' },
    ] as Workspace['model']['objects'])

  it('adds a card of each kind at the height its text needs', async () => {
    const from = roomed.length
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'add_box', args: { name: 'Orders', kind: 'container', description: MARKDOWN, at: { x: 0, y: 0 } } },
      { name: 'add_box', args: { name: 'Order', kind: 'box', uml: CLASS, at: { x: 300, y: 0 } } },
      { name: 'add_box', args: { name: 'Payment', kind: 'box', uml: { metaclass: 'Interface', stereotypes: ['service'], operations: [{ name: 'pay' }] } } },
      { name: 'add_box', args: { name: 'first', kind: 'box', uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'id', value: '1' }, { feature: 'total', value: '20 EUR' }] } } },
      { name: 'add_box', args: { name: 'Kind', kind: 'box', uml: { metaclass: 'Enumeration', literals: ['RED', 'GREEN', 'BLUE', 'A_VERY_LONG_LITERAL_OF_THE_ENUMERATION'] } } },
      { name: 'add_box', args: { name: 'engine', kind: 'box', sysml: PART, at: { x: 600, y: 0 } } },
      { name: 'add_box', args: { name: 'driver', kind: 'box', sysml: { metaclass: 'ActorUsage' } } },
      { name: 'add_box', args: { name: 'drive', kind: 'box', sysml: { metaclass: 'UseCaseUsage', subject: { name: 'vehicle', type: 'Vehicle' }, objective: 'get there' } } },
      { name: 'add_box', args: { name: 'OrderRepository', kind: 'code', technology: 'Go struct', description: 'id: int\ntotal: Money\nitems: Item[]\n---\nsave(o Order): error\nfind(id int): Order', at: { x: 900, y: 0 } } },
      { name: 'add_box', args: { name: 'a_name_of_a_piece_of_code_that_wraps_anywhere_in_its_row', kind: 'code', technology: 'Rust trait' } },
      { name: 'add_box', args: { name: 'orders', kind: 'container', shape: 'table', columns: [{ name: 'id', type: 'uuid', key: 'primary' }, { name: 'total' }, { name: 'customer_id', key: 'foreign' }, { name: 'created_at' }, { name: 'paid_at' }], at: { x: 1200, y: 0 } } },
      { name: 'add_box', args: { name: 'empty', kind: 'container', shape: 'table' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 12)) expect(one).toMatchObject({ answer: expect.anything() })
    // Each grew past the least card: its room is cardRoom.ts's, not the card's own size.
    const read = answerOf(said[12]) as { boxes: { id: string; name: string }[]; sizes: Record<string, Size> }
    const height = (name: string) => read.sizes[read.boxes.find((box) => box.name === name)!.id]?.height ?? CARD.height
    expect(['Orders', 'Order', 'engine', 'OrderRepository', 'orders'].map((name) => [name, height(name) > CARD.height])).toEqual([['Orders', true], ['Order', true], ['engine', true], ['OrderRepository', true], ['orders', true]])
    await expectWebAppRooms(from, ['markdown', 'uml', 'sysml', 'code', 'table'])
  })

  it('resizes a card of each kind, no smaller than its text needs', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      ...['M', 'C', 'S', 'K', 'T', 'N'].flatMap((id) => [
        { name: 'resize_box', args: { box_id: id, width: 220, height: 120 } },
        { name: 'resize_box', args: { box_id: id, width: 240, height: 480 } },
        { name: 'resize_box', args: { box_id: id, width: 260, height: 140 } },
      ]),
      { name: 'read_diagram', args: {} },
    ])
    expect(said.at(-1)).toMatchObject({ answer: expect.anything() })
    // A resize asks no room: the card takes the size it is given where that fits.
    await expectWebAppRooms(from, [])
  })

  it('edits a card of each kind, its card growing and shrinking with its text, data and columns', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'edit_box', args: { box_id: 'M', description: `${MARKDOWN}\n\n${MARKDOWN}` } },
      { name: 'edit_box', args: { box_id: 'M', description: '**bold** only' } },
      { name: 'edit_box', args: { box_id: 'C', uml: { ...CLASS, attributes: [...CLASS.attributes, { name: 'createdAt', type: 'Date' }, { name: 'items', type: 'List<Item>' }] } } },
      { name: 'edit_box', args: { box_id: 'C', description: 'An order of the shop, paid once and shipped when it is paid.' } },
      { name: 'edit_box', args: { box_id: 'C', uml: { metaclass: 'Class' } } },
      { name: 'edit_box', args: { box_id: 'S', sysml: { ...PART, attributes: [...PART.attributes, { name: 'torque', type: 'Real' }] } } },
      { name: 'edit_box', args: { box_id: 'K', description: '- a list\n- in a code element\n\n**bold**' } },
      { name: 'edit_box', args: { box_id: 'K', name: 'a_name_of_a_piece_of_code_that_wraps_anywhere_in_its_row', technology: '' } },
      { name: 'edit_box', args: { box_id: 'T', columns: Array.from({ length: 12 }, (_, i) => ({ name: `column_${i}` })) } },
      { name: 'edit_box', args: { box_id: 'T', columns: [] } },
      { name: 'edit_box', args: { box_id: 'N', description: MARKDOWN } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 11)) expect(one).toEqual({ answer: { changed: true } })
    await expectWebAppRooms(from, ['markdown', 'uml', 'sysml', 'code', 'table'])
  })

  it('changes the kind of a box into a class, a part, a code element and a table, keeping its size, sized anew by its next edit', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'change_box_kind', args: { box_id: 'M', kind: 'box', uml: { metaclass: 'Class' } } },
      { name: 'change_box_kind', args: { box_id: 'N', kind: 'box', sysml: { metaclass: 'PartDefinition' } } },
      { name: 'change_box_kind', args: { box_id: 'C', kind: 'code' } },
      { name: 'change_box_kind', args: { box_id: 'S', kind: 'container', shape: 'table' } },
      { name: 'change_box_kind', args: { box_id: 'T', kind: 'component', sysml: { metaclass: 'ActorUsage' } } },
      { name: 'change_box_kind', args: { box_id: 'K', kind: 'box', uml: { metaclass: 'InstanceSpecification' } } },
      { name: 'read_workspace', args: {} },
      ...['M', 'N', 'C', 'S', 'T', 'K'].map((id) => ({ name: 'edit_box', args: { box_id: id, description: 'Takes the orders of the shop and pays them through the bank, then ships them.' } })),
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 6)) expect(one).toMatchObject({ answer: expect.anything() })
    // A kind change asks no room: the card keeps its size until its text is edited.
    expect(roomed.length).toBeGreaterThan(from)
    await expectWebAppRooms(from, ['uml', 'sysml', 'code', 'table'])
  })

  it('applies a stereotype to a class on the open view, its card grown by the keyword and the tagged values', async () => {
    const from = roomed.length
    const said = await inBoth(cards(), [], [
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Entity', extends: ['Class'], tags: [{ name: 'table', type: 'String' }, { name: 'rows', type: 'Integer' }] } },
      { name: 'apply_stereotype', args: { box_id: 'C', stereotype: 'Entity', tagged_values: { table: 'orders of the shop, kept for ten years', rows: '12' } } },
      { name: 'define_stereotype', args: { profile: 'Persistence', name: 'Audited', extends: ['Class'] } },
      { name: 'apply_stereotype', args: { box_id: 'C', stereotype: 'Audited' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 4)) expect(one).toMatchObject({ answer: expect.anything() })
    await expectWebAppRooms(from, ['uml'])
  })

  it('sizes cards whose text ends on the edge of a line or a step as cardRoom.ts does', async () => {
    // Each found where a change to the room went unseen by the cases above (2026-12-21): the
    // keywords' line of 12.59375 px with lines of Geist Mono under it, a code element's icons
    // that overlap by 8 px each after the first, a task's box of 12 px, and a line in the font
    // the browser falls back to that is wider than the room by less than 1/64 px and still fits.
    const coded = handMade([{ id: 'R', kind: 'code', name: 'OrderFulfilmentSer', icons: ['aws-lambda', 'aws-s3', 'aws-sqs'] }] as Workspace['model']['objects'])
    const from = roomed.length
    const said = await inBoth(coded, [], [
      { name: 'add_box', args: { name: 'Order', kind: 'code', uml: { metaclass: 'Class', stereotypes: ['entity'], attributes: [{ name: 'a0' }, { name: 'a1' }], operations: [{ name: 'op0' }] }, description: '# A\n\na\nb\nc\nd\ne\nf\ng\nh' } },
      { name: 'edit_box', args: { box_id: 'R', description: 'a\nb\nc' } },
      { name: 'add_box', args: { name: 'Shop', kind: 'box', description: 'a\nb\nc\n- [ ] Reads every invoice once checks its' } },
      { name: 'add_box', args: { name: 'Shop', kind: 'container', shape: 'table', columns: ['created_at1', 'id', '3', '5', 'created_at'].map((name) => ({ name })), description: 'bank xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx Ümlaut Москва Ümlaut café the Москва long-lived bank Αθήνα' } },
      { name: 'read_diagram', args: {} },
    ])
    for (const one of said.slice(0, 4)) expect(one).toMatchObject({ answer: expect.anything() })
    await expectWebAppRooms(from, ['uml', 'code', 'markdown', 'table'])
  })

  it('says it does not size a card whose text the core does not lay out, the session left as it was', () => {
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', description: 'See ![the plan](/plan.png)' })).toContain('a picture')
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', kind: 'code', description: 'calls `pay()` once' })).toContain('code in a code element')
    expect(coreUnported(emptyWorkspace(), 'add_box', { name: 'A', description: 'to **Αθήνα**' })).toContain('slanted or bold')
  })
})

/** The tools of slice 3d (#119): OCL constraints written, changed and checked (UML 10/15). */
const CONSTRAINT_TOOLS = ['add_constraint', 'edit_constraint', 'check_constraints'] as const

/** Whether a tool's answers are compared in the order of their keys as well. */
function inOrder(name: string): boolean {
  return name === 'create_view' || name === 'import_sysml' || name === 'import_diagram' || (CONSTRAINT_TOOLS as readonly string[]).includes(name)
}

/** What a check of the session said, counted: by outcome, and every key a result, a call or a check had. */
interface Checked {
  outcomes: Record<string, number>
  keys: Record<string, number>
  parses: Record<string, number>
}
const checkedNow = (): Checked => ({ outcomes: {}, keys: {}, parses: {} })
const countIn = (of: Record<string, number>, key: string) => (of[key] = (of[key] ?? 0) + 1)
function sawConstraints(into: Checked) {
  return (name: string, answer: Record<string, unknown>) => {
    if (name === 'check_constraints') {
      for (const check of answer['constraints'] as Record<string, unknown>[]) {
        for (const key of Object.keys(check)) countIn(into.keys, key)
        for (const key of Object.keys((check['context'] ?? {}) as object)) countIn(into.keys, `context.${key}`)
        for (const result of check['results'] as Record<string, unknown>[]) {
          countIn(into.outcomes, String(result['outcome']))
          for (const key of Object.keys(result)) countIn(into.keys, `result.${key}`)
          for (const key of Object.keys((result['call'] ?? {}) as object)) countIn(into.keys, `call.${key}`)
        }
      }
    } else if ('parses' in answer) countIn(into.parses, String(answer['parses']))
  }
}

const recordedConstraints = recordedOcl()
/** The workspaces the model's own tests check, each a start: classes, objects with slots, profiles, sequence diagrams. */
const CHECKED: Chain[] = recordedConstraints.flatMap((one) => one.workspaces.map((base, at): Chain => ({ file: `${one.file} ${at}`, base, events: [] })))
const SPECIFICATIONS = [...new Set(recordedConstraints.filter((one) => one.workspaces.length > 0).flatMap((one) => one.documents))].filter((text) => text.length < 1500)

/** An OCL text for a constraint: one of the model's tests, one made from the grammar with the workspace's names, or one of these broken. */
function specificationOf(random: () => number, ws: Workspace): string {
  const roll = random()
  if (roll < 0.35) return pick(random, SPECIFICATIONS)
  const make = maker(random, vocabulary(ws), random() < 0.3)
  if (roll < 0.75) return written(random, make.document(1 + Math.floor(random() * 3)))
  if (roll < 0.87) return broken(random, make.document(2))
  return pick(random, ['inv: self.age >= 0', '  inv padded: true  ', 'inv: (', '', '   ', 'x'.repeat(5001), '-- only a comment', "inv 𝒳: true", 'inv a: true\ninv b: false', 'def: twice : Integer = 2', 'context Nobody inv: true', "inv: 'Straße'.toUpper() = 'STRASSE'"])
}

const constraintsFamily: FamilyOf = (random, ws, open) => {
  const { view, box } = around(random, ws, open)
  const notes = ws.model.objects.filter((o) => o.uml?.metaclass === 'Constraint').map((o) => o.id)
  const note = () => (notes.length > 0 && random() < 0.92 ? pick(random, notes) : box())
  const lines = ws.model.connections.map((c) => c.id)
  const roll = random()
  if (roll < 0.22) {
    const args: Record<string, unknown> = { specification: specificationOf(random, ws) }
    if (random() < 0.25) args['name'] = pick(random, ['Adult', '  Padded  ', '', 'x'.repeat(201), 'Ümlaut 𝒳'])
    const where = random()
    if (where < 0.65) args['box_id'] = box()
    else if (where < 0.95) args['relationship_id'] = view.connections.length > 0 && random() < 0.8 ? pick(random, view.connections) : pick(random, [...lines, 'c-nope'])
    else if (where < 0.98) Object.assign(args, { box_id: box(), relationship_id: 'c-nope' })
    return { name: 'add_constraint', args }
  }
  if (roll < 0.4) {
    const args: Record<string, unknown> = { constraint_id: note() }
    if (random() < 0.85) args['specification'] = specificationOf(random, ws)
    if (random() < 0.3) args['name'] = pick(random, ['Adult', '  Padded  ', '', 'Again'])
    return { name: 'edit_constraint', args }
  }
  if (roll < 0.7) return { name: 'check_constraints', args: random() < 0.65 ? {} : { constraint_id: note() } }
  // What the constraints are about, changed by the slices before.
  if (roll < 0.78) {
    const objects = ws.model.objects.filter((o) => (o.uml?.slots?.length ?? 0) > 0 || (o.uml?.attributes?.length ?? 0) > 0 || (o.uml?.operations?.length ?? 0) > 0)
    if (objects.length === 0) return { name: 'check_constraints', args: {} }
    const one = pick(random, objects)
    const uml = structuredClone(one.uml!) as NonNullable<typeof one.uml>
    if (uml.slots?.length) pick(random, uml.slots).value = pick(random, ['0', '-1', '30', '"Ann"', 'true', '1.5', 'x', '70'])
    else if (uml.attributes?.length) Object.assign(pick(random, uml.attributes), random() < 0.6 ? { type: pick(random, ['Integer', 'String', 'Real', 'Boolean']) } : { name: 'renamed' })
    else uml.operations = uml.operations!.slice(1)
    return { name: 'edit_box', args: { box_id: one.id, uml } }
  }
  if (roll < 0.86) {
    const { interactions, sequences, messages, fragment } = storyOf(random, ws, open)
    if (interactions.length === 0) return { name: 'read_diagram', args: {} }
    if (messages.length === 0 && sequences.length > 0) return { name: 'open_view', args: { view_id: pick(random, sequences) } }
    if (messages.length > 0 && random() < 0.6) return { name: 'edit_message', args: { message_id: pick(random, messages), text: pick(random, ['withdraw(30)', 'withdraw: 70', 'pay()', 'ship(1, 2)', 'balance']) } }
    if (messages.length > 0 && random() < 0.7) return { name: 'delete_message', args: { message_id: pick(random, messages) } }
    return { name: 'delete_fragment', args: { fragment_id: fragment() } }
  }
  if (roll < 0.88) return { name: 'delete_constraint', args: { constraint_id: note() } }
  if (roll < 0.9) return { name: 'delete_boxes', args: { box_ids: [box()] } }
  if (roll < 0.95) return { name: 'open_view', args: random() < 0.6 ? { view_id: pick(random, ws.views).id } : { inside_box_id: box() } }
  return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
}

/** The families of slice 3d: on the workspaces the model's tests check, on the corpus's histories, and their arguments. */
const CONSTRAINTS = {
  checkedModels: constraintsFamily,
  checkedCorpus: constraintsFamily,
  constraintArguments: (random, ws) => {
    const odd = [undefined, null, '', ' ', 'x'.repeat(201), 'x'.repeat(501), 'x'.repeat(5001), 5, -1, true, [], ['a'], {}, { x: 1 }]
    const name = pick(random, [...CONSTRAINT_TOOLS, ...CONSTRAINT_TOOLS, 'Add_constraint', 'check_constraint'])
    const keys = ['box_id', 'relationship_id', 'constraint_id', 'specification', 'name', 'extra']
    const ids = [...ws.model.objects.map((o) => o.id), ...ws.model.connections.map((c) => c.id)]
    const args: Record<string, unknown> = {}
    for (const key of keys) {
      if (random() < 0.4) args[key] = random() < 0.6 ? pick(random, key.endsWith('_id') && ids.length > 0 ? ids : ['inv: true', 'inv: self.size > 0', ' inv x: 1 = 1 ', 'inv: (']) : pick(random, odd)
    }
    return { name, args: random() < 0.05 ? pick(random, odd) : args }
  },
} satisfies Record<string, FamilyOf>
type Constraints = keyof typeof CONSTRAINTS

const CONSTRAINT_STARTS: Partial<Record<Constraints, Prepare>> = {
  checkedCorpus: (random, ws) => [...ABOUT_STARTS.stereotypes!(random, ws), ...ABOUT_STARTS.constraints!(random, ws)],
  constraintArguments: (random, ws) => ABOUT_STARTS.constraints!(random, ws),
}

/**
 * The fewest calls compared per family of slice 3d, a little below what was measured on 2026-12-22
 * (4988 of 5000 and more: two sequences end early), and the fewest results by outcome in the answers
 * compared (holds 2261, breaks 545, undecided 2418) and texts written that parse or do not, with room
 * for what every new workspace the model's tests check moves in the draws: never lowered.
 */
const CONSTRAINT_FLOORS: Record<Constraints, number> = { checkedModels: 4960, checkedCorpus: 4960, constraintArguments: 4960 }
const OUTCOME_FLOORS = { holds: 1850, breaks: 370, undecided: 1250 }
const PARSE_FLOORS = { true: 1000, false: 300 }

describe('the session in the core against sessionEditor, slice 3d (#119)', () => {
  it('runs seeded sequences that write, change and check OCL constraints, mixed with the slices before, as the reference does', async () => {
    const checked = checkedNow()
    const { compared, answered, unported, report } = await runFamilies(CONSTRAINTS, 1196, 1500, CONSTRAINT_STARTS, { bases: { checkedModels: CHECKED }, saw: sawConstraints(checked) })
    console.log(`session constraints: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session constraints answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(checked)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(CONSTRAINT_FLOORS)) expect(compared.get(family as Constraints), family).toBeGreaterThan(floor)
    for (const [outcome, floor] of Object.entries(OUTCOME_FLOORS)) expect(checked.outcomes[outcome], outcome).toBeGreaterThan(floor)
    for (const [parses, floor] of Object.entries(PARSE_FLOORS)) expect(checked.parses[parses], `parses: ${parses}`).toBeGreaterThan(floor)
    // Each tool of the slice did its work at least once, not only refused.
    expect(CONSTRAINT_TOOLS.filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

describe('each tool of slice 3d by hand, with its refusals (#119)', () => {
  const [shopId, buyerId] = ids()
  const s = shopId!
  const b = buyerId!
  const line = { type: 'connected', view: ROOT_VIEW_ID, from: b, to: s } as WorkspaceEvent
  const start = () => historyOf(emptyWorkspace(), [...shop, line]).states.at(-1)!
  const NOT_A_CONSTRAINT = (id: string) => ({ refused: `Box ${id} is no constraint. read_diagram lists the boxes with uml metaclass Constraint.` })
  const invalid = (tool: string, said: string) => ({ refused: `Input validation error: Invalid arguments for tool ${tool}: ${said}` })

  it('adds a constraint to a box and to a relationship, saying whether its OCL parses, and refuses what it cannot be on (UML 10/15, #42)', async () => {
    const base = start()
    const c = base.model.connections[0]!.id
    const noted = applyEvent(base, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: true' } as WorkspaceEvent)
    const note = noted.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(noted, [], [
      { name: 'add_constraint', args: { box_id: s, specification: '  inv adult: self.age >= 18  ' } },
      { name: 'add_constraint', args: { relationship_id: c, specification: 'inv: self.memberEnd->size() = 2', name: '  Two ends  ' } },
      { name: 'add_constraint', args: { box_id: b, specification: 'inv: (1 +\n  2' } },
      { name: 'add_constraint', args: { box_id: 'nobody', specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: note, specification: 'inv: true' } },
      { name: 'add_constraint', args: { relationship_id: 'c-nope', specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, relationship_id: c, specification: 'inv: true' } },
      { name: 'add_constraint', args: { specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, specification: '   ' } },
      { name: 'add_constraint', args: { box_id: s, specification: 'x'.repeat(5001) } },
      { name: 'add_constraint', args: { box_id: s } },
      { name: 'add_constraint', args: { box_id: s, specification: 'inv: true', name: '' } },
      { name: 'add_constraint', args: { box_id: s, specification: `inv: '${'𝒳'.repeat(4992)}'` } },
      { name: 'read_history', args: {} },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'add_constraint', args: { relationship_id: c, specification: 'inv: true' } },
      { name: 'add_constraint', args: { box_id: s, specification: 'inv: true' } },
    ])
    expect(answerOf(said[0])).toEqual({ changed: true, id: expect.any(String), name: 'adult', box_id: s, specification: 'inv adult: self.age >= 18', parses: true })
    expect(answerOf(said[1])).toEqual({ changed: true, id: expect.any(String), name: 'Two ends', relationship_id: c, specification: 'inv: self.memberEnd->size() = 2', parses: true })
    expect(answerOf(said[2])).toMatchObject({ changed: true, box_id: b, parses: false, problem: { line: 2, column: expect.any(Number), message: expect.any(String) } })
    expect(said[3]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[4]).toEqual({ refused: 'A constraint goes on a box that is no sticky note.' })
    expect(said[5]).toEqual({ refused: 'Unknown relationship: c-nope.' })
    expect(said[6]).toEqual(invalid('add_constraint', 'Supply a box_id or a relationship_id, not both.'))
    expect(said[7]).toEqual(invalid('add_constraint', 'Supply a box_id or a relationship_id, not both.'))
    for (const at of [8, 9, 10, 11]) expect(said[at]).toHaveProperty('refused')
    expect(answerOf(said[12])).toMatchObject({ changed: true, parses: true })
    expect(said[16]).toEqual({ refused: `Relationship ${c} is not shown on this view.` })
    expect(said[17]).toEqual({ refused: `Box ${s} is not on this view.` })
  })

  it('changes a constraint\'s OCL, its name or both, named by its text where no name is given, and refuses a box that is none', async () => {
    const base = applyEvent(start(), { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: self.age >= 0' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const said = await inBoth(base, [], [
      { name: 'edit_constraint', args: { constraint_id: note, specification: ' inv adult: self.age >= 18 ' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: ' Grown up ' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: 'Grown up' } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: 'inv: )', name: 'Broken' } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: `inv: ${'1 + '.repeat(40)}1 > 0` } },
      { name: 'edit_constraint', args: { constraint_id: s, name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: 'nobody', name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: note } },
      { name: 'edit_constraint', args: { constraint_id: note, specification: '' } },
      { name: 'edit_constraint', args: { name: 'x' } },
      { name: 'edit_constraint', args: { constraint_id: note, name: 'x'.repeat(201) } },
      { name: 'read_history', args: {} },
    ])
    expect(answerOf(said[0])).toEqual({ changed: true, id: note, name: 'adult', box_id: s, specification: 'inv adult: self.age >= 18', parses: true })
    expect(answerOf(said[1])).toMatchObject({ changed: true, name: 'Grown up', specification: 'inv adult: self.age >= 18' })
    expect(answerOf(said[2]), 'nothing changed: said all the same').toMatchObject({ changed: false, name: 'Grown up', parses: true })
    expect(answerOf(said[3])).toMatchObject({ changed: true, name: 'Broken', parses: false, problem: { line: 1, column: 6 } })
    expect((answerOf(said[4])['name'] as string).length).toBe(80)
    expect(said[5]).toEqual(NOT_A_CONSTRAINT(s))
    expect(said[6]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[7]).toEqual(invalid('edit_constraint', 'Supply a specification or a name.'))
    for (const at of [8, 9, 10]) expect(said[at]).toHaveProperty('refused')
  })

  it('writes a constraint whose box has no OCL or no place of its own yet', async () => {
    const note = { id: 'n', kind: 'box', shape: 'stickyNote', name: 'Rule', uml: { metaclass: 'Constraint' } }
    const base = handMade([{ id: 'a', kind: 'box', name: 'A' }, note] as Workspace['model']['objects'])
    const said = await inBoth(base, [], [
      { name: 'edit_constraint', args: { constraint_id: 'n', name: 'Named' } },
      { name: 'check_constraints', args: {} },
      { name: 'edit_constraint', args: { constraint_id: 'n', specification: 'context A inv: true' } },
      { name: 'check_constraints', args: { constraint_id: 'n' } },
    ])
    expect(answerOf(said[0])).toMatchObject({ id: 'n', name: 'Named', specification: '' })
    expect(answerOf(said[0])).not.toHaveProperty('box_id')
  })

  it('checks every workspace the model\'s own tests check, all of it and each constraint alone, with every field an answer can have', async () => {
    const checked = checkedNow()
    const saw = sawConstraints(checked)
    for (const { base } of CHECKED) {
      const notes = base.model.objects.filter((o) => o.uml?.metaclass === 'Constraint').map((o) => o.id)
      const said = await inBoth(base, [], [{ name: 'check_constraints', args: {} }, ...notes.map((id) => ({ name: 'check_constraints', args: { constraint_id: id } }))])
      const all = answerOf(said[0])
      saw('check_constraints', all)
      // Each alone says what it says among all.
      expect(said.slice(1).flatMap((one) => answerOf(one)['constraints'])).toEqual(all['constraints'])
    }
    const RESULT = ['box_id', 'relationship_id', 'name', 'clause', 'invariant', 'derives', 'clause_kind', 'clause_name', 'operation', 'initial', 'call', 'outcome', 'reason', 'said', 'derived', 'initial_value', 'determines']
    const keys = [
      'id', 'name', 'specification', 'context', 'problem', 'unchecked', 'conflicts', 'results', 'context.box_id', 'context.relationship_id', 'context.name', 'context.level',
      ...RESULT.map((key) => `result.${key}`), ...['interaction_id', 'message_id', 'text', 'via', 'gate'].map((key) => `call.${key}`),
    ]
    expect(keys.filter((key) => !(key in checked.keys)), 'fields no answer had').toEqual([])
    expect(Object.keys(checked.outcomes).sort()).toEqual(['breaks', 'holds', 'undecided'])
  }, 120_000)

  it('refuses to check a box that is no constraint, and checks a workspace that has none', async () => {
    const said = await inBoth(start(), [], [
      { name: 'check_constraints', args: {} },
      { name: 'check_constraints', args: { constraint_id: s } },
      { name: 'check_constraints', args: { constraint_id: 'nobody' } },
      { name: 'check_constraints', args: { constraint_id: '' } },
      { name: 'check_constraints' as const, args: undefined },
    ])
    expect(said[0]).toEqual({ answer: { constraints: [] } })
    expect(said[1]).toEqual(NOT_A_CONSTRAINT(s))
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
  })

  it('checks again what a change of the model, undone and done again, makes of it', async () => {
    const object = (id: string, name: string, uml: object) => ({ id, kind: 'box', name, uml }) as Workspace['model']['objects'][number]
    const base = handMade([
      object('c', 'Person', { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] }),
      object('ann', 'Ann', { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '30' }] }),
    ])
    const with30 = { name: 'check_constraints', args: {} }
    const said = await inBoth(applyEvent(base, { type: 'constraintAdded', view: ROOT_VIEW_ID, object: 'c', specification: 'inv adult: self.age >= 18' } as WorkspaceEvent), [], [
      with30,
      { name: 'edit_box', args: { box_id: 'ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '7' }] } } },
      with30,
      { name: 'move_history', args: { action: 'undo' } },
      with30,
      { name: 'move_history', args: { action: 'redo' } },
      with30,
    ])
    const outcome = (at: number) => ((answerOf(said[at])['constraints'] as { results: { outcome: string }[] }[])[0]!.results.map((one) => one.outcome))
    expect([0, 2, 4, 6].map(outcome)).toEqual([['holds'], ['breaks'], ['holds'], ['breaks']])
  })

  it('leaves the session as it was where a text goes deeper than the core reads', () => {
    const base = applyEvent(start(), { type: 'constraintAdded', view: ROOT_VIEW_ID, object: s, specification: 'inv: true' } as WorkspaceEvent)
    const note = base.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!.id
    const deep = `inv: ${'('.repeat(1500)}true${')'.repeat(1500)}`
    expect(coreUnported(base, 'add_constraint', { box_id: s, specification: deep })).toMatch(/^OCL /)
    expect(coreUnported(base, 'edit_constraint', { constraint_id: note, specification: deep })).toMatch(/^OCL /)
    // A refusal comes first, as in the reference, which parses only what it wrote down.
    expect(coreUnported(base, 'add_constraint', { box_id: 'nobody', specification: deep })).toBe('not unported: {"refused":"Box nobody is not on this view."}')
    expect(coreUnported(base, 'edit_constraint', { constraint_id: s, specification: deep })).toMatch(/is no constraint/)
    const kept = structuredClone(base)
    kept.model.objects.find((o) => o.id === note)!.uml!.specification = deep
    expect(coreUnported(kept, 'check_constraints', {})).toMatch(/^OCL /)
  })
})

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

describe('the tools of the session (#119)', () => {
  it('are the reference\'s, each of them, in its order: a new one of the web app\'s is ported with it', () => {
    expect(core.sessions.ported()).toEqual(Object.keys(agentTools))
  })
})

describe('SysML views with filters, and their data changed after they are made (SysML 8/10, #119)', () => {
  /** What a filter of a workspace may name: metadata and features of its SysML texts, and SysML's metaclasses. */
  const known = new Map<string, ReturnType<typeof namesOf>>()
  const vocabularyOf = (ws: Workspace) => {
    const texts = (ws.sysmlSources ?? []).map(({ text }) => {
      if (!known.has(text)) {
        try {
          known.set(text, namesOf(parseSysml(text)))
        } catch {
          known.set(text, { names: [], features: [] })
        }
      }
      return known.get(text)!
    })
    return { names: [...texts.flatMap((one) => one.names), 'SysML::PartUsage', 'SysML::PartDefinition', 'SysML::Usage', 'Safety'], features: [...texts.flatMap((one) => one.features), 'isMandatory'] }
  }
  /** What the seeded edits did, seen in the reference's log: views filtered, boxes a filter took off or brought, views with boxes left undecided. */
  const did = { filtered: 0, off: 0, brought: 0, undecided: 0 }
  const seen = new WeakSet<object>()
  const look = (reference: Reference) => {
    const { log, cursor, states } = reference.store.history.value
    const entry = log[cursor - 1]
    if (entry === undefined || seen.has(entry) || entry.event.type !== 'viewSysmlSet') return
    seen.add(entry)
    const { view, filtered } = entry.event
    if (filtered === undefined) return
    const cards = (ws: Workspace | undefined) => Object.keys(ws?.views.find((one) => one.id === view)?.positions ?? {})
    const [before, after] = [cards(states[cursor - 1]), cards(states[cursor])]
    did.filtered++
    if (before.some((id) => !after.includes(id))) did.off++
    if (after.some((id) => !before.includes(id))) did.brought++
    if (filtered.undecided !== undefined) did.undecided++
  }

  const views: FamilyOf = (random, ws, open, _length, reference) => {
    look(reference)
    const { cards, all, box, boxes } = around(random, ws, open)
    const made = ws.views.filter((one) => one.sysml !== undefined)
    const target = () => (made.length > 0 && random() < 0.95 ? pick(random, made).id : pick(random, [...ws.views.map((one) => one.id), 'nowhere']))
    const { names, features } = vocabularyOf(ws)
    const written = made.flatMap((one) => one.sysml?.filters ?? [])
    const filter = () => {
      const roll = random()
      if (roll < 0.35) return pick(random, ['@SysML::PartUsage', '@SysML::Usage', 'not (@SysML::PartUsage)', '@SysML::PartDefinition or @SysML::PartUsage', 'true', 'false', ' @Safety ', 'istype SysML::ActionUsage'])
      if (roll < 0.55 && written.length > 0) return pick(random, written)
      return filterOf(random, names, features)
    }
    const filters = () => Array.from({ length: pick(random, [0, 1, 1, 1, 2]) }, filter)
    const data = () => ({
      ...(random() < 0.55 && { filters: filters() }),
      ...(random() < 0.15 && { viewpoints: [mostly(random, ['satisfy requirement s : Structure;', 'satisfy r;', ' viewpoint v : V; '], ['part p;', 'satisfy r; satisfy s;', 'satisfy'])] }),
      ...(random() < 0.15 && { aliases: [mostly(random, ['Eng for Car::engine', ' E  for x ', '<E> Eng for x'], ['E', 'for for for', 'E for x; alias F for y'])] }),
      ...(random() < 0.2 && { type: pick(random, ['StandardViewDefinitions::InterconnectionView', 'StandardViewDefinitions::ActionFlowView', ' Base ', "'My view'"]) }),
      ...(random() < 0.2 && { render: pick(random, ['Views::asTreeDiagram', 'Views::asInterconnectionDiagram', 'asElementTable']) }),
      ...(random() < 0.2 && { doc: pick(random, [null, ' About ', '', 'Two\nlines']) }),
      ...(random() < 0.12 && { metaclass: pick(random, ['ViewDefinition', 'ViewUsage']) }),
    })
    const roll = random()
    if (roll < 0.22) {
      const expose = random() < 0.8 && cards.length > 0 ? someOf(random, random() < 0.6 ? cards : all, 5) : random() < 0.5 ? undefined : boxes()
      return { name: 'create_view', args: { name: mostly(random, ['Structure', ' Parts '], [''], 0.03), sysml: { ...data(), ...(expose !== undefined && { expose }), filters: filters() }, ...(random() < 0.1 && { copy: true }) } }
    }
    if (roll < 0.62) return { name: 'create_view', args: { view_id: target(), sysml: { ...data(), ...(random() < 0.03 && { expose: boxes() }) }, ...(random() < 0.12 && { inside_box_id: random() < 0.3 ? '' : random() < 0.9 && all.length > 0 ? pick(random, all) : 'nobody' }) } }
    if (roll < 0.68) return { name: 'open_view', args: { view_id: target() } }
    if (roll < 0.74) return { name: 'place_box', args: { box_id: all.length > 0 ? pick(random, all) : 'nobody' } }
    if (roll < 0.78) return { name: 'remove_boxes_from_view', args: { box_ids: boxes() } }
    if (roll < 0.83) return { name: 'edit_box', args: { box_id: box(), ...(random() < 0.5 ? { name: pick(random, ['Engine', 'Renamed']) } : { sysml: random() < 0.2 ? null : { metaclass: pick(random, ['PartUsage', 'PartDefinition', 'ActionUsage']) } }) } }
    if (roll < 0.89) return { name: 'read_diagram', args: {} }
    if (roll < 0.91) return { name: 'delete_boxes', args: { box_ids: [box()] } }
    return { name: 'move_history', args: { action: random() < 0.6 ? 'undo' : 'redo' } }
  }

  /** Arguments of a SysML view the schema refuses, mixed with ones it takes. */
  const viewArguments: FamilyOf = (random, ws) => {
    const odd = [null, '', ' ', 'x'.repeat(201), 'x'.repeat(5001), 5, true, [], [''], [' '], ['x'.repeat(201)], [5], ['a', 'a'], {}, 'nope', '@SysML::PartUsage', ['@SysML::PartUsage'], ['('], ['satisfy r;'], ['E for x'], 'ViewUsage', 'ViewDefinition']
    const sysml: Record<string, unknown> = {}
    for (const key of ['metaclass', 'expose', 'type', 'render', 'filters', 'viewpoints', 'doc', 'aliases', 'extra']) if (random() < 0.22) sysml[key] = pick(random, odd)
    const made = ws.views.filter((one) => one.sysml !== undefined).map((one) => one.id)
    const args: Record<string, unknown> = { sysml }
    if (made.length > 0 && random() < 0.6) args['view_id'] = pick(random, made)
    else args['name'] = 'Parts'
    for (const key of ['name', 'copy', 'context_of', 'interaction_id', 'notation', 'view_id', 'inside_box_id']) if (random() < 0.03) args[key] = pick(random, odd)
    return { name: 'create_view', args }
  }

  const VIEWS = { importedTexts: views, corpusSysml: views, corpusHistories: views, viewArguments } satisfies Record<string, FamilyOf>
  type Views = keyof typeof VIEWS
  /** The fewest calls compared per family, and the fewest edits that did each thing, below what was measured on 2026-12-22 (3600 of 3600 in each family; 2658 views filtered, 808 lost a box, 87 got one, 673 have one undecided), what comes by luck well below: never lowered. */
  const VIEW_FLOORS: Record<Views, number> = { importedTexts: 3580, corpusSysml: 3580, corpusHistories: 3580, viewArguments: 3580 }
  const DID_FLOORS = { filtered: 2100, off: 660, brought: 50, undecided: 510 }

  it('runs seeded sequences that make SysML views with filters and change their data, on the texts of the reference\'s tests imported and on the corpus, as the reference does', async () => {
    const start = (file: string) => (base: Workspace, at: number): Chain => ({ file: `${file} ${at}`, base, events: [] })
    const before = asked.count
    const bases = { importedTexts: importedViews(seeded(1198)).map(start('imported')), corpusSysml: corpusViews().map(start('corpus')) }
    const { compared, answered, unported, report } = await runFamilies(VIEWS, 1197, 1440, { corpusHistories: STORY_STARTS.sysmlViews!, viewArguments: STORY_STARTS.sysmlViews! }, { bases })
    console.log(`session SysML views: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session SysML views answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; the worker asked ${asked.count - before} times; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(VIEW_FLOORS)) expect(compared.get(family as Views), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what as keyof typeof did], what).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  const CAR = [
    'package Car {',
    '    metadata def Safety {',
    '        attribute isMandatory : Boolean;',
    '    }',
    '    part engine {',
    '        @Safety {',
    '            isMandatory = true;',
    '        }',
    '    }',
    '    part seat {',
    '        @Safety {',
    '            isMandatory = false;',
    '        }',
    '    }',
    '    part radio;',
    '    view safe {',
    '        expose Car::*;',
    '        filter @Safety;',
    '    }',
    '}',
    '',
  ].join('\n')
  /** The car on the Overview, imported, with what its parts, its package and its view are named by. */
  const car = () => {
    const read = readSysmlDiagram(CAR)
    const base = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places } as WorkspaceEvent)
    const named = (name: string) => base.model.objects.find((one) => one.name === name)!.id
    return { base, engine: named('engine'), seat: named('seat'), radio: named('radio'), pack: named('Car'), safe: base.views.find((one) => one.sysml !== undefined)! }
  }
  const boxesOf = (said: Said | undefined) => [...(answerOf(said)['boxes'] as string[])].sort()

  it('makes a view with filters: a box they leave out is not on it, one they cannot say of stays, and what does not read makes no view', async () => {
    const { base, engine, seat, radio } = car()
    const unread = (filter: string) => ({ refused: `The filter '${filter}' does not read as a SysML expression, as written after filter: @Safety and (as Safety).isMandatory` })
    const expose = [engine, seat, radio]
    const said = await inBoth(base, [], [
      { name: 'create_view', args: { name: 'Mandatory', sysml: { expose, filters: ['@Car::Safety and (as Car::Safety).isMandatory'] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Undecided', sysml: { expose, filters: ['@Car::Safety', 'somebody::knows'] } } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Nothing', sysml: { metaclass: 'ViewDefinition', filters: ['@SysML::PartUsage'], doc: 'About' } } },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'S', sysml: { expose, filters: ['@Safety', ' @Safety and '] } } },
      { name: 'create_view', args: { name: 'S', sysml: { expose: ['nobody'], filters: ['('] } } },
      { name: 'create_view', args: { name: 'S', sysml: { filters: [''] } } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'move_history', args: { action: 'redo' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect((answerOf(said[1])['boxes'] as { id: string }[]).map((one) => one.id)).toEqual([engine])
    expect((answerOf(said[4])['boxes'] as { id: string }[]).map((one) => one.id).sort()).toEqual([engine, seat].sort())
    expect(said[6]).toMatchObject({ answer: { name: 'Nothing', sysml: { metaclass: 'ViewDefinition', filters: ['@SysML::PartUsage'], doc: 'About' } } })
    expect(said[8]).toEqual(unread('@Safety and'))
    expect(said[9]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[10]).toEqual({ refused: 'Input validation error: Invalid arguments for tool create_view: sysml.filters.0: Too small: expected string to have >=1 characters' })
  })

  it('changes a view\'s filters: boxes they leave out go, boxes its text exposes come back, and a change that changes nothing says so', async () => {
    const { base, engine, seat, radio, safe } = car()
    const edit = (sysml: object) => ({ name: 'create_view', args: { view_id: safe.id, sysml } })
    const said = await inBoth(base, [], [
      edit({ filters: ['(as Safety).isMandatory'] }),
      edit({ filters: [] }),
      edit({ filters: ['@Safety', '@SysML::PartUsage'] }),
      edit({ filters: ['@Safety', '@SysML::PartUsage'] }),
      edit({ filters: ['not (@Safety)'] }),
      edit({ filters: ['@Nobody'] }),
      edit({}),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'open_view', args: { view_id: safe.id } },
      { name: 'remove_boxes_from_view', args: { box_ids: [radio] } },
      edit({ filters: ['true'] }),
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
    ])
    expect(boxesOf(said[0])).toEqual([engine])
    expect(boxesOf(said[1])).toEqual(expect.arrayContaining([engine, seat, radio]))
    expect(boxesOf(said[2])).toEqual([engine, seat].sort())
    expect(said[3]).toMatchObject({ answer: { changed: false } })
    expect(boxesOf(said[4])).toEqual(expect.arrayContaining([radio]))
    expect(boxesOf(said[4])).not.toContain(engine)
    expect(said[6]).toMatchObject({ answer: { changed: false } })
  })

  it('changes a view\'s viewpoints, type, rendering, doc, aliases and metaclass, each alone and together, with a move', async () => {
    const { base, engine, pack, safe } = car()
    const edit = (sysml: object, more: object = {}) => ({ name: 'create_view', args: { view_id: safe.id, sysml, ...more } })
    const empty = applyEvent(base, { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Empty', copy: false, sysml: { metaclass: 'ViewUsage', type: 'Base' }, expose: [] } as WorkspaceEvent)
    const bare = empty.views.at(-1)!.id
    const said = await inBoth(empty, [], [
      edit({ viewpoints: ['satisfy requirement s : Structure;', ' viewpoint v : V; '] }),
      edit({ type: 'StandardViewDefinitions::InterconnectionView' }),
      edit({ render: 'Views::asTreeDiagram' }),
      edit({ doc: ' About ' }),
      edit({ doc: null }),
      edit({ doc: null }),
      edit({ aliases: ['Eng for Car::engine', ' E2 for engine '] }),
      edit({ metaclass: 'ViewUsage' }),
      edit({ metaclass: 'ViewDefinition' }),
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewDefinition' } } },
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewDefinition', filters: ['true'], viewpoints: [], type: 'T', render: 'R', doc: 'D', aliases: ['A for B'] } } },
      { name: 'create_view', args: { view_id: bare, sysml: { metaclass: 'ViewUsage' } } },
      // Changed by its data alone, by the move alone, by both, by neither.
      edit({ doc: 'x' }, { inside_box_id: safe.scope ?? '' }),
      edit({ doc: 'x' }, { inside_box_id: engine }),
      edit({ doc: 'y' }, { inside_box_id: '' }),
      edit({ doc: 'y' }, { inside_box_id: '' }),
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
      { name: 'create_view', args: { view_id: bare, inside_box_id: pack } },
    ])
    expect(said[0]).toMatchObject({ answer: { changed: true, sysml: { viewpoints: ['satisfy requirement s : Structure;', 'viewpoint v : V;'] } } })
    expect(said.slice(1, 8).map((one) => answerOf(one)['changed'])).toEqual([true, true, true, true, false, true, false])
    expect(said[8]).toEqual({ refused: 'A view def exposes nothing in SysML 2.0: take the boxes off the view "safe" first, or keep it a view.' })
    expect(said[9]).toMatchObject({ answer: { changed: true, sysml: { metaclass: 'ViewDefinition', type: 'Base' } } })
    expect(said.slice(12, 16).map((one) => answerOf(one)['changed'])).toEqual([true, true, true, false])
  })

  it('refuses a change of a view in the reference\'s words and order, and changes nothing', async () => {
    const { base, engine, safe } = car()
    const edit = (sysml: object, more: object = {}) => ({ name: 'create_view', args: { view_id: safe.id, sysml, ...more } })
    const noted = applyEvent(base, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Note', details: { shape: 'stickyNote', description: 'Note' }, at: { x: 0, y: 2000 } } as WorkspaceEvent)
    const note = noted.model.objects.find((one) => one.shape === 'stickyNote')!.id
    const viewpoint = (text: string) => ({ refused: `The viewpoint '${text}' does not read as one statement: satisfy requirement s : Structure;` })
    const alias = (text: string) => ({ refused: `The alias '${text}' does not read as SysML writes one after alias: Eng for Car::engine` })
    const said = await inBoth(noted, [], [
      { name: 'create_view', args: { view_id: ROOT_VIEW_ID, sysml: { doc: 'x' } } },
      { name: 'create_view', args: { view_id: 'nowhere', sysml: { filters: ['('] } } },
      edit({ expose: [engine], filters: ['('] }, { inside_box_id: 'nobody' }),
      edit({ expose: [engine], filters: ['('] }, { inside_box_id: note }),
      edit({ expose: [engine], filters: ['('], metaclass: 'ViewDefinition' }),
      edit({ filters: ['('], metaclass: 'ViewDefinition' }),
      edit({ filters: ['true', '('], viewpoints: ['part p;'], aliases: ['E'] }),
      edit({ viewpoints: ['satisfy r;', 'part p;'], aliases: ['E'] }),
      edit({ viewpoints: ['satisfy r; satisfy s;'] }),
      edit({ viewpoints: ['satisfy'] }),
      edit({ aliases: ['E for x', 'E'] }),
      edit({ aliases: ['E for x; alias F for y'] }),
      edit({ aliases: ['E for x { }'] }),
      edit({ aliases: ['<E> Eng for x'] }),
      edit({ type: '' }),
      edit({ doc: 'x'.repeat(100_001) }),
      edit({ aliases: ['x'.repeat(201)] }),
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'landscape is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[1]).toEqual({ refused: 'nowhere is no SysML view: create_view with a name and sysml makes one.' })
    expect(said[2]).toEqual({ refused: 'Unknown box: nobody.' })
    expect(said[3]).toEqual({ refused: 'safe cannot move there: only an added SysML view moves, into a box that is no port or sticky note.' })
    expect(said[4]).toEqual({ refused: 'expose names the boxes of a new view: place_box and remove_boxes_from_view change the boxes on this one.' })
    expect(said[5]).toMatchObject({ refused: expect.stringMatching(/^A view def exposes nothing/) })
    expect(said[6]).toMatchObject({ refused: expect.stringMatching(/^The filter '\(' does not read/) })
    expect(said.slice(7, 14)).toEqual([viewpoint('part p;'), viewpoint('satisfy r; satisfy s;'), viewpoint('satisfy'), alias('E'), alias('E for x; alias F for y'), alias('E for x { }'), alias('<E> Eng for x')])
    for (const one of said.slice(14, 17)) expect(one).toMatchObject({ refused: expect.stringMatching(/^Input validation error/) })
  })

  it('takes the words of a filter, a viewpoint and an alias in UTF-16, as the reference counts them', async () => {
    const { base, safe } = car()
    await inBoth(base, [], [
      ...["'😀 é' for x", "é for x", "'a' for 'b\\'c'"].map((text) => ({ name: 'create_view', args: { view_id: safe.id, sysml: { aliases: [text] } } })),
      ...["@'😀'", '@😀', "@Safety /* 😀 */ and (as Safety).'isMandatory'"].map((text) => ({ name: 'create_view', args: { view_id: safe.id, sysml: { filters: [text] } } })),
    ])
  })

  it('says it does not work out a view over more texts of SysML than the reference keeps read, and leaves the session as it was, nothing made', () => {
    // The reference joins the texts the boxes came from and keeps the last four so read, over all
    // it was ever asked (READ in filterContext.ts): with five its answer depends on what came before.
    let base = car().base
    for (let n = 0; n < 4; n++) {
      const { diagram, places } = readSysmlDiagram(`part other${n};`)
      base = applyEvent(base, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram, places } as WorkspaceEvent)
    }
    const boxes = ['engine', 'other0', 'other1', 'other2', 'other3'].map((name) => base.model.objects.find((one) => one.name === name)!.id)
    expect(coreUnported(base, 'create_view', { name: 'All', sysml: { expose: boxes, filters: ['@Safety'] } })).toContain('more than 4 SysML texts')
  })
})

// Slice 4 of #119: the examples of the catalogue (J90), landscapes gathered from other workspaces
// (J99), the rules of the notations (J87), icons (J7, #104) and Docker Compose files (J100).

/** The families of the earlier slices, one of them for a call between those of slice 4. */
const EARLIER = [...Object.values(EDITS), ...Object.values(ABOUT), ...Object.values(STORIES)] as readonly FamilyOf[]
const earlier: FamilyOf = (...asked) => pick(asked[0], EARLIER)(...asked)

/** What the user's other workspaces hold: people and systems alike in name, parts inside, one that cannot be read, two of one name. */
const changeOf = (event: WorkspaceEvent, id = 0) => ({ id: `e-${id}`, type: 'change', at: AT, event })
const TEAM = (name: string, events: WorkspaceEvent[]) => ({ name, log: events.map(changeOf) })
const boxAdded = (kind: string, name: string, x: number, details?: Record<string, unknown>, view: string = ROOT_VIEW_ID) => ({ type: 'objectAdded', view, kind, name, at: { x, y: 0 }, ...(details && { details }) }) as WorkspaceEvent
const joined = (from: string, to: string, label?: string, technology?: string, view: string = ROOT_VIEW_ID) => ({ type: 'connected', view, from, to, ...(label !== undefined && { label }), ...(technology !== undefined && { technology }) }) as WorkspaceEvent

/** The other workspaces, made anew for each session: a team's log changes under it (`TEAM_NEWS`). */
const otherWorkspaces = (): OtherWorkspace[] => [
  { id: 'w-pay', ...TEAM('Payments team', [boxAdded('person', 'Buyer', 0, { description: 'Buys books' }), boxAdded('softwareSystem', 'Payments', 400), boxAdded('softwareSystem', 'Bank', 800, { external: true }), joined('Buyer', 'Payments', 'Pays', 'HTTPS'), joined('Payments', 'Bank', 'Charges')]) },
  { id: 'w-shop', ...TEAM('Retail team', [boxAdded('softwareSystem', 'Shop', 0), boxAdded('person', ' buyer ', 400), boxAdded('container', 'Web app', 0, undefined, 'inside-Shop'), boxAdded('box', 'Not gathered', 800), joined('buyer', 'Webapp', 'Buys with')]) },
  { id: 'w-empty', name: 'Empty', log: [] },
  { id: 'w-twin', ...TEAM('Payments team', [boxAdded('softwareSystem', 'Ledger', 0)]) },
  { id: 'w-gone', name: 'Gone' },
  { id: 'w-lost', name: 'Löst & fünd' },
]
/** Changes a team makes to its workspace while the session goes on. */
const TEAM_NEWS: WorkspaceEvent[] = [
  { type: 'objectEdited', object: 'Payments', name: 'Payment service', details: { description: 'Takes the money' } } as WorkspaceEvent,
  boxAdded('softwareSystem', 'Fraud', 1200),
  { type: 'objectsRemoved', objects: ['Bank'] } as WorkspaceEvent,
  { type: 'objectsRemoved', objects: ['Payments'] } as WorkspaceEvent,
]

const EXAMPLE_IDS = EXAMPLES.map((example) => example.id)

/** The families of slice 4a, mixed with those of the slices before. */
const BRINGS = {
  /** Examples loaded into an empty workspace and onto views of every kind, undone and loaded again. */
  examples: (random, ws, open, length, reference) => {
    const roll = random()
    const small = ws.model.objects.length < 150
    if (roll < (small ? 0.4 : 0.04)) return { name: 'load_example', args: random() < 0.25 ? {} : { example: pick(random, random() < 0.93 ? EXAMPLE_IDS : ['nope', '', null, 5, 'Bookshop']) } }
    if (roll < 0.5) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.58) return { name: 'open_view', args: { inside_box_id: around(random, ws, open).box() } }
    if (roll < 0.63) return { name: 'create_view', args: { context_of: around(random, ws, open).box() } }
    if (roll < 0.68) return { name: 'create_flow', args: { name: 'Checkout' } }
    if (roll < 0.72) return { name: 'delete_boxes', args: { box_ids: ws.model.objects.filter((o) => o.parent === undefined).slice(0, 100).map((o) => o.id) } }
    if (roll < 0.78) return { name: 'read_diagram', args: {} }
    if (roll < 0.86) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return earlier(random, ws, open, length, reference)
  },
  /** Landscapes gathered by name and by id, their sources changed, brought up to date, boxes of them edited here. */
  landscapes: (random, ws, open, length, reference) => {
    const others = reference.outside.workspaces!
    const roll = random()
    if (roll < 0.28) {
      const readable = others.filter((one) => one.log)
      const asked = someOf(random, random() < 0.85 ? readable : others, 3).map((one) => (random() < 0.5 ? one.id : random() < 0.8 ? one.name : ` ${one.name} `))
      if (random() < 0.1) asked.push(pick(random, ['Nobody', '', ' ', 'x'.repeat(201), 'payments team']))
      return { name: 'gather_workspaces', args: { workspaces: random() < 0.96 ? asked : pick(random, [[], 'Payments team', Array(51).fill('Empty'), undefined]) } }
    }
    if (roll < 0.42) return { name: 'update_from_sources', args: random() < 0.95 ? {} : { extra: 1 } }
    if (roll < 0.62) {
      // The team works on: its next answer is another.
      const team = pick(random, others.filter((one) => one.log))
      if (random() < 0.12) delete team.log
      else team.log!.push(changeOf(pick(random, TEAM_NEWS)))
      return { name: 'update_from_sources', args: {} }
    }
    if (roll < 0.7) return { name: 'read_workspace', args: {} }
    if (roll < 0.76) return { name: 'delete_boxes', args: { box_ids: [around(random, ws, open).box()] } }
    if (roll < 0.84) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>
type Brings = keyof typeof BRINGS

/** Half the starts of the examples from an empty workspace, one of them with a view opened by name. */
const BRING_STARTS: Partial<Record<Brings, Prepare>> = {
  examples: (random, ws) => (random() < 0.5 ? [{ type: 'objectsRemoved', objects: ws.model.objects.map((o) => o.id) } as WorkspaceEvent] : []),
}
const BRING_TOOLS = ['load_example', 'gather_workspaces', 'update_from_sources'] as const
/** The fewest calls compared per family, a little below what was measured on 2026-12-22 (examples 1497, landscapes 1500, of 1500 each): never lowered. */
const BRING_FLOORS: Record<Brings, number> = { examples: 1470, landscapes: 1480 }

describe('the session in the core against sessionEditor, slice 4a: examples and landscapes (#119)', () => {
  it('runs seeded sequences of examples loaded and landscapes gathered, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(BRINGS, 1196, 300, BRING_STARTS, { outside: () => ({ workspaces: otherWorkspaces() }) })
    console.log(`session brings: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session brings answered: ${JSON.stringify(Object.fromEntries([...answered].filter(([tool]) => (BRING_TOOLS as readonly string[]).includes(tool))))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(BRING_FLOORS)) expect(compared.get(family as Brings), family).toBeGreaterThan(floor)
    expect(BRING_TOOLS.filter((tool) => !answered.has(tool)), 'tools never answered').toEqual([])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/** The id an answer gives what it made. */
const madeId = (said: Said[], n: number) => (said[n] as Answered).answer['id'] as string

describe('each tool of slice 4a by hand, with its refusals (#119)', () => {
  const [s, b] = ids() as [string, string]

  it('loads each example into an empty workspace, the bookshop where none is named', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'load_example', args: {} },
      { name: 'read_diagram', args: {} },
      ...EXAMPLE_IDS.flatMap((example): Call[] => [
        { name: 'move_history', args: { action: 'go_to', position: 0 } },
        { name: 'load_example', args: { example } },
        { name: 'read_history', args: {} },
      ]),
    ])
    expect(said[0]).toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    expect((said[1] as Answered).answer['elements']).not.toEqual([])
    // Each is a set of its own, and a log keeps which one it loaded, in which edition.
    expect(new Set(said.slice(4).filter((_, i) => i % 3 === 0).map((one) => canonical(one))).size).toBe(EXAMPLE_IDS.length)
  })

  it('fills an empty workspace whatever view is open, and says the view that was', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'create_view', args: { name: 'Mine' } },
      { name: 'load_example', args: { example: 'aws-serverless' } },
      { name: 'read_diagram', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'create_flow', args: { name: 'Nothing yet' } },
      { name: 'load_example', args: { example: 'bookshop' } },
      { name: 'read_diagram', args: {} },
    ])
    expect(said[1]).toEqual({ answer: { view_id: madeId(said, 0) } })
    expect(said[1]).not.toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    expect(said[5]).toMatchObject({ answer: { view_id: expect.any(String) } })
  })

  it('adds an example beside what is there: on the Overview, twice, inside a box and inside a deployment node', async () => {
    await inBoth(emptyWorkspace(), [...shop, boxAdded('deploymentNode', 'Cloud', 800)], [
      { name: 'load_example', args: { example: 'gcp-gke' } },
      { name: 'load_example', args: {} },
      { name: 'load_example', args: {} },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: s } },
      { name: 'load_example', args: { example: 'aws-three-tier' } },
      { name: 'read_diagram', args: {} },
      { name: 'open_view', args: { inside_box_id: 'Cloud' } },
      { name: 'load_example', args: { example: 'gcp-analytics' } },
      { name: 'read_diagram', args: {} },
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('loads no example onto a flow, a System Context view or a drawing of an interaction, and none it does not know', async () => {
    const said = await inBoth(emptyWorkspace(), [...shop, joined(b, s, 'Buys')], [
      { name: 'create_flow', args: { name: 'Checkout' } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { context_of: s } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_interaction', args: { name: 'Sequence', lifeline_box_ids: [b, s] } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Timing', interaction_id: 'interaction-1', notation: 'umlTiming' } },
      { name: 'load_example', args: {} },
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      { name: 'create_view', args: { name: 'Communication', interaction_id: 'interaction-1', notation: 'umlCommunication' } },
      { name: 'load_example', args: {} },
      { name: 'load_example', args: { example: 'nope' } },
      { name: 'load_example', args: { example: null } },
      { name: 'load_example', args: 5 },
    ])
    const flow = { refused: 'An example goes onto a diagram of boxes, not a flow or a System Context view. Open another view.' }
    const drawing = (what: string) => ({ refused: `An example goes onto a diagram of boxes: a ${what} draws an interaction, its cards are its lifelines. Open another view.` })
    expect(said[1]).toEqual(flow)
    expect(said[4]).toEqual(flow)
    expect(said[7]).toEqual(drawing('sequence diagram'))
    expect(said[10]).toEqual(drawing('timing diagram'))
    expect(said[13]).toEqual(drawing('communication diagram'))
    expect(said[14]).toEqual({ refused: `Input validation error: Invalid arguments for tool load_example: example: Invalid option: expected one of ${EXAMPLE_IDS.map((id) => `"${id}"`).join('|')}` })
    expect(said[16]).toEqual({ refused: 'Input validation error: Invalid arguments for tool load_example: Invalid input: expected object, received number' })
  })

  it('gathers other workspaces by id, by name and padded, the first of a name, and brings their news in', async () => {
    const outside = { workspaces: otherWorkspaces() }
    const news = (event: WorkspaceEvent, call: Call) => () => {
      outside.workspaces[0]!.log!.push(changeOf(event))
      return call
    }
    const update: Call = { name: 'update_from_sources', args: {} }
    const said = await inBoth(emptyWorkspace(), [boxAdded('person', 'BUYER', 0), boxAdded('softwareSystem', 'Own', 400)], [
      update,
      { name: 'gather_workspaces', args: { workspaces: [' Payments team '] } },
      { name: 'gather_workspaces', args: { workspaces: ['Payments team'] } },
      { name: 'gather_workspaces', args: { workspaces: ['w-twin', 'w-shop', 'Empty'] } },
      { name: 'read_workspace', args: {} },
      { name: 'read_diagram', args: {} },
      update,
      news(TEAM_NEWS[0]!, update),
      news(TEAM_NEWS[1]!, update),
      news(TEAM_NEWS[2]!, update),
      { name: 'read_history', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'read_diagram', args: {} },
    ], outside)
    expect(said[0]).toEqual({ refused: 'Nothing was gathered from another workspace yet: use gather_workspaces.' })
    expect(said[1]).toMatchObject({ answer: { sources: [{ workspace: 'w-pay', name: 'Payments team' }], boxes: [{ name: 'Buyer' }, { name: 'Payments' }, { name: 'Bank', external: true }] } })
    expect(said[2]).toEqual({ answer: { changed: false } })
    // The boxes of the workspaces asked for now, those of the one gathered before left out unless they share them.
    expect(((said[3] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).not.toContain('Payments')
    expect(((said[3] as Answered).answer['sources'] as unknown[]).length).toBe(3)
    expect(said[6]).toEqual({ answer: { changed: false } })
    expect(((said[7] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).toContain('Payment service')
    expect(((said[9] as Answered).answer['boxes'] as { name: string }[]).map((one) => one.name)).not.toContain('Bank')
  })

  it('refuses a workspace that is none, names the others, and says which could not be read', async () => {
    const outside = { workspaces: otherWorkspaces() }
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'gather_workspaces', args: { workspaces: ['Payments team', 'Nobody'] } },
      { name: 'gather_workspaces', args: { workspaces: ['payments team'] } },
      { name: 'gather_workspaces', args: { workspaces: ['Gone', 'w-pay', 'w-lost'] } },
      { name: 'read_history', args: {} },
      { name: 'gather_workspaces', args: { workspaces: ['w-pay'] } },
      () => {
        delete outside.workspaces[0]!.log
        return { name: 'update_from_sources', args: {} }
      },
      { name: 'gather_workspaces', args: { workspaces: [] } },
      { name: 'gather_workspaces', args: { workspaces: ['  ', 'x'.repeat(201)] } },
      { name: 'gather_workspaces', args: { workspaces: Array(51).fill('') } },
      { name: 'gather_workspaces', args: {} },
    ], outside)
    const names = 'Payments team, Retail team, Empty, Payments team, Gone, Löst & fünd'
    expect(said[0]).toEqual({ refused: `Unknown workspace: Nobody. The others are: ${names}.` })
    expect(said[1]).toEqual({ refused: `Unknown workspace: payments team. The others are: ${names}.` })
    expect(said[2]).toEqual({ refused: 'Could not read Gone, Löst & fünd: it is gone, or no longer shared with you.' })
    expect(said[5]).toEqual({ refused: 'Could not read Payments team: it is gone, or no longer shared with you.' })
    expect(said[6]).toEqual({ refused: 'Input validation error: Invalid arguments for tool gather_workspaces: workspaces: Too small: expected array to have >=1 items' })
    expect(said[9]).toEqual({ refused: 'Input validation error: Invalid arguments for tool gather_workspaces: workspaces: Invalid input: expected array, received undefined' })
  })

  it('knows no other workspace where the client has none, and reads none it cannot', async () => {
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'gather_workspaces', args: { workspaces: ['A'] } }])
    expect(said[0]).toEqual({ refused: 'Unknown workspace: A. The others are: none.' })
    const linked = historyOf(emptyWorkspace(), [{ type: 'workspacesGathered', view: ROOT_VIEW_ID, sources: [{ workspace: 'w-1', name: 'Team', boxes: [{ id: 'A', kind: 'person', name: 'A' }], relationships: [] }] } as WorkspaceEvent]).states.at(-1)!
    expect((await inBoth(linked, [], [{ name: 'update_from_sources', args: {} }]))[0]).toEqual({ refused: 'Could not read Team: it is gone, or no longer shared with you.' })
  })

  it('says what it wants of the client before it changes anything, one round after the other', () => {
    const handle = core.sessions.open()
    if (typeof handle !== 'number') throw new Error('no session')
    try {
      const ask = (options: ToolOptions) => core.sessions.tool(handle, 'gather_workspaces', { workspaces: ['Team'] }, { at: AT, ...options })
      const workspaces = [{ id: 'w-1', name: 'Team' }]
      expect(ask({})).toEqual({ wants: [{ want: 'workspaces' }] })
      expect(ask({ workspaces })).toEqual({ wants: [{ want: 'landscapes', chosen: [{ workspace: 'w-1', name: 'Team' }] }] })
      expect(core.sessions.state(handle).length).toBe(0)
      const sources = [{ workspace: 'w-1', name: 'Team', boxes: [{ id: 'A', kind: 'person', name: 'A' }], relationships: [] }]
      expect(ask({ workspaces, landscapes: { sources, unread: [] } })).toMatchObject({ answer: { sources: [{ workspace: 'w-1', name: 'Team' }] } })
      expect(core.sessions.state(handle).length).toBe(1)
    } finally {
      core.sessions.free(handle)
    }
  })
})

// Slice 4b: the rules of the notations (J87), `check_diagram`.

/** Every rule of C4, UML and SysML the reference has, but the one that OCL decides. */
const RULES = [
  'c4.relationship-label', 'c4.relationship-technology', 'c4.technology', 'c4.description', 'c4.deployment-only', 'c4.outside', 'c4.directly-connected',
  'uml.generalization-cycle', 'uml.multiplicity', 'uml.abstract-operation', 'uml.interface-attribute', 'uml.duplicate-feature', 'uml.composite-multiplicity',
  'uml.use-case-subject', 'uml.actor-association', 'uml.actor-association-end', 'uml.use-case-association', 'uml.include-extend',
  'uml.port-owner', 'uml.provided-interface', 'uml.connector-end', 'uml.assembly-interfaces', 'uml.delegation-border',
  'uml.instance-classifier', 'uml.slot-feature', 'uml.slot-value', 'uml.link-end', 'uml.link-association', 'uml.device',
  'uml.interaction-node', 'uml.control-node-flows', 'uml.decision-guards',
  'uml.stereotype-metaclass', 'uml.tagged-value', 'uml.profile-applied', 'uml.profile-metaclass',
  'sysml.library-name', 'sysml.name-not-found', 'sysml.typing-kind', 'sysml.multiplicity', 'sysml.redefinition', 'sysml.specialization-cycle',
  'sysml.connection-end', 'sysml.connection-chain', 'sysml.flow-item', 'sysml.requirement-end', 'sysml.include-end', 'sysml.actor-owner', 'sysml.case-typing',
  'sysml.transition-end', 'sysml.succession-end', 'sysml.perform-action', 'sysml.filter-undecided',
] as const
/** The rules OCL decides: its own, and UML's of a stereotype's constraints. */
const OCL_RULES = ['ocl.syntax', 'ocl.context', 'ocl.unchecked', 'ocl.definition', 'ocl.invariant', 'ocl.undecided', 'ocl.derive', 'ocl.init', 'ocl.precondition', 'ocl.postcondition', 'uml.stereotype-constraint'] as const
interface HintSaid {
  rule: string
  rule_set: string
  severity: string
  box_id?: string
  relationship_id?: string
  view_id?: string
  message: string
}
interface RulesSaid {
  rule_sets: { id: string; name: string; on: boolean }[]
  hints: HintSaid[]
}
const checkedOf = (said: Said | undefined) => (said as Answered).answer as unknown as RulesSaid

/** The families of slice 4b, mixed with those of the slices before: the workspace changes, and is checked again. */
const CHECKS = {
  checks: (random, ws, open, length, reference) => {
    const roll = random()
    if (roll < 0.35) return { name: 'check_diagram', args: {} }
    if (roll < 0.55) return { name: 'check_diagram', args: { view_id: pick(random, [...ws.views.map((v) => v.id), ...ws.views.map((v) => v.id), ...ws.model.objects.slice(0, 5).map((o) => `inside-${o.id}`), 'nowhere']) } }
    if (roll < 0.58) return { name: 'check_diagram', args: pick(random, [{ view_id: '' }, { view_id: 5 }, { view_id: 'x'.repeat(501) }, { extra: 1 }, null]) }
    if (roll < 0.68) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    if (roll < 0.74) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    if (roll < 0.86) {
      const { box } = around(random, ws, open)
      return { name: 'edit_box', args: { box_id: box(), ...(random() < 0.5 ? { uml: umlWorld(random, false) } : { sysml: sysmlWorld(random) }) } }
    }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>

/** What the boxes of a start are in UML and in SysML v2, relationships between them, rule sets off and hints ignored. */
const CHECK_STARTS: Partial<Record<keyof typeof CHECKS, Prepare>> = {
  checks: (random, ws) => {
    const events: WorkspaceEvent[] = []
    const inUml = random() < 0.5
    for (const object of ws.model.objects) {
      if (object.shape === 'stickyNote' || random() < 0.3) continue
      events.push({ type: 'objectEdited', object: object.id, name: object.name, details: inUml ? { uml: umlWorld(random, false) } : { sysml: sysmlWorld(random) } } as unknown as WorkspaceEvent)
    }
    for (let i = 0; i < 6; i++) {
      const [from, to] = someOf(random, topBoxes(ws), 2)
      if (to !== undefined) events.push({ type: 'connected', view: ROOT_VIEW_ID, from, to, ...(inUml ? { uml: umlLineWorld(random) } : { sysml: sysmlLineWorld(random) }) } as unknown as WorkspaceEvent)
    }
    const after = appliedAll(ws, events)
    if (random() < 0.2) events.push({ type: 'hintsSwitched', ruleSet: pick(random, ['c4', 'uml', 'sysml', 'ocl']), on: false })
    for (const hint of checkWorkspace(after)) if (random() < 0.05) events.push({ type: 'hintIgnored', hint: hintKey(hint) })
    return events
  },
}
/** The fewest calls compared, a little below what was measured on 2026-12-22 (2799 of 2800), and the fewest checks answered, well below (1483), as they come by luck: never lowered. */
const CHECK_FLOOR = 2770
const CHECKS_ANSWERED = 1160
/** The fewest checks of seeded workspaces compared, and the fewest workspaces that show each rule. */
const WORLDS = 35_900
const RULE_FLOOR = 25

describe('the session in the core against sessionEditor, slice 4b: the rules of the notations (#119)', () => {
  it('checks seeded workspaces of C4, UML and SysML v2, whole and view by view, as the reference does, every rule among them', async () => {
    const random = seeded(1197)
    const seen = new Map<string, number>()
    let checked = 0
    const unported = new Map<string, number>()
    for (let world = 0; world < 12_000; world++) {
      const ws = worldOf(random, random() < 0.15)
      const client = clientCounting(measured)
      const { reference, handle } = bothOf(startHistory(ws), client.measure)
      try {
        const views = [undefined, pick(random, ws.views).id, `inside-${pick(random, ws.model.objects).id}`]
        const rules = new Set<string>()
        for (const view of views) {
          const args = view === undefined ? {} : { view_id: view }
          const ours = coreSaid(core.sessions.tool(handle, 'check_diagram', args, { at: AT }))
          if ('unported' in ours) {
            unported.set(ours.unported, (unported.get(ours.unported) ?? 0) + 1)
            break
          }
          const theirs = await reference.call('check_diagram', args)
          if (canonical(ours) !== canonical(theirs)) expect.fail(`world ${world} ${JSON.stringify(args)}: ${firstDifference(ours, theirs)}\n${JSON.stringify(ws)}`)
          checked++
          if ('answer' in ours) for (const hint of checkedOf(ours).hints) rules.add(hint.rule)
        }
        for (const rule of rules) seen.set(rule, (seen.get(rule) ?? 0) + 1)
      } finally {
        core.sessions.free(handle)
      }
    }
    console.log(`session worlds: ${checked} checked; not ported: ${JSON.stringify(Object.fromEntries(unported))}; workspaces by rule: ${JSON.stringify(Object.fromEntries([...seen].sort((a, b) => a[1] - b[1])))}`)
    expect(checked).toBeGreaterThan(WORLDS)
    expect(RULES.filter((rule) => (seen.get(rule) ?? 0) < RULE_FLOOR), 'rules seen too seldom').toEqual([])
    expect([...seen.keys()].filter((rule) => !([...RULES, ...OCL_RULES] as readonly string[]).includes(rule)), 'rules RULES does not name').toEqual([])
    expect(Object.fromEntries(unported)).toEqual({})
  }, 600_000)

  it('runs seeded sequences that change workspaces and check them, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(CHECKS, 1198, 280, CHECK_STARTS)
    console.log(`session checks: ${JSON.stringify(Object.fromEntries(compared))} calls compared, ${answered.get('check_diagram')} checks answered; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('checks')).toBeGreaterThan(CHECK_FLOOR)
    expect(answered.get('check_diagram')).toBeGreaterThan(CHECKS_ANSWERED)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})

/** Why the core stops where the reference answers in its engine's words (ocl.spec.ts). */
const NO_ITEM = "OCL that reads an iterator's variable no item is given to, which the reference answers in its engine's words"
/** How a hint of OCL's says what it is about; each must have been said and compared. */
const OCL_WORDS: Record<string, RegExp> = {
  'does not parse': /^Constraint '.*' does not parse at line \d+, column \d+: /s,
  'no context': /has no context: stick it/,
  'not checked': /^Constraint '.*' is not checked: /s,
  'a definition not read': /a definition may not take the name/,
  'an invariant without a name': / breaks an invariant of /,
  'an invariant by its name': / breaks the invariant \S+ of /,
  'an invariant after a call': / after the call /,
  'a precondition at a call': / precondition( \S+)? of .* at the call /s,
  'a postcondition at a call': / postcondition( \S+)? of .* at the call /s,
  'a body': / the body of /,
  'a call through a ref': / in ref /,
  'a derivation': /, but .* derives /s,
  'a derivation undecided': / cannot be checked against the derivation of /,
  'an initial value': / the initial value .*: /s,
  'a relationship': /^(Association|Link|Relationship|Dependency|Generalization) '/,
  'a stereotype': / of «/,
}
/**
 * The fewest checks, a little below what was measured on 2026-12-22, and the fewest hints by rule:
 * about half of what 24 rounds give, since the rare ones come by luck (a derivation's, one or two a
 * round) and every workspace the model's tests check anew moves the draws. Never lowered.
 */
const OCL_RULE_FLOORS: Record<(typeof OCL_RULES)[number], number> = { 'ocl.syntax': 700, 'ocl.context': 120, 'ocl.unchecked': 300, 'ocl.definition': 65, 'ocl.invariant': 315, 'ocl.undecided': 3000, 'ocl.derive': 14, 'ocl.init': 12, 'ocl.precondition': 220, 'ocl.postcondition': 76, 'uml.stereotype-constraint': 54 }
const OCL_CHECKS = 11_900
const OCL_CALLS = 2580

describe('check_diagram with OCL (#119)', () => {
  it('says of the constraints of the workspaces the model tests check, and of others written into them, what the reference says', async () => {
    const random = seeded(1200)
    const rules = new Map<string, number>()
    const words = new Map<string, number>()
    const unported = new Map<string, number>()
    let checked = 0
    for (let round = 0; round < 24; round++) {
      for (const { file, base } of CHECKED) {
        const ws = structuredClone(base)
        // First as they are, then with other texts.
        if (round > 0) {
          for (const o of ws.model.objects) if (o.uml?.metaclass === 'Constraint' && random() < 0.6) o.uml = { ...o.uml, specification: specificationOf(random, ws) }
          if (random() < 0.15) ws.hints = { off: ['ocl'] }
        }
        const client = clientCounting(measured)
        const { reference, handle } = bothOf(startHistory(ws), client.measure)
        try {
          for (const args of [{}, { view_id: pick(random, ws.views).id }]) {
            // The core first: some texts never end in the reference (ocl.spec.ts).
            const ours = coreSaid(core.sessions.tool(handle, 'check_diagram', args, { at: AT }))
            if ('unported' in ours) {
              countUp(unported, ours.unported)
              continue
            }
            const theirs = await reference.call('check_diagram', args)
            if (canonical(ours) !== canonical(theirs)) expect.fail(`${file}, round ${round} ${JSON.stringify(args)}: ${firstDifference(ours, theirs)}\n${JSON.stringify(ws)}`)
            checked++
            for (const { rule, message } of checkedOf(ours).hints) {
              if (!(OCL_RULES as readonly string[]).includes(rule)) continue
              countUp(rules, rule)
              for (const [what, said] of Object.entries(OCL_WORDS)) if (said.test(message)) countUp(words, what)
            }
          }
        } finally {
          core.sessions.free(handle)
        }
      }
    }
    console.log(`session OCL hints: ${checked} checked; not ported: ${JSON.stringify(Object.fromEntries(unported))}; ${JSON.stringify(Object.fromEntries(rules))}; ${JSON.stringify(Object.fromEntries(words))}`)
    expect([...unported.keys()].filter((why) => why !== NO_ITEM)).toEqual([])
    expect(checked).toBeGreaterThan(OCL_CHECKS)
    for (const [rule, floor] of Object.entries(OCL_RULE_FLOORS)) expect(rules.get(rule) ?? 0, rule).toBeGreaterThanOrEqual(floor)
    expect(Object.keys(OCL_WORDS).filter((what) => !words.has(what)), 'words never said').toEqual([])
  }, 600_000)

  it('runs seeded sequences that write and change constraints and what they are about, and check the diagram', async () => {
    const family: FamilyOf = (...now) => {
      const call = constraintsFamily(...now)
      return 'name' in call && call.name === 'check_constraints' ? { name: 'check_diagram', args: {} } : call
    }
    const { compared, answered, unported, report } = await runFamilies({ hinted: family }, 1201, 260, {}, { bases: { hinted: CHECKED } })
    console.log(`session OCL hints in sequences: ${compared.get('hinted')} calls compared, ${answered.get('check_diagram')} checks answered; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('hinted')).toBeGreaterThan(OCL_CALLS)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)
})
const countUp = (of: Map<string, number>, key: string) => of.set(key, (of.get(key) ?? 0) + 1)

/** A workspace of these boxes on the Overview (its notation, where said), with these relationships. */
const ruled = (objects: unknown[], lines: unknown[] = [], views: Workspace['views'] = [], rest: Partial<Workspace> = {}, notation?: string): Workspace => {
  const made = handMade(objects as Workspace['model']['objects'], views, rest)
  const connections = lines.map((line, i) => ({ id: `r${i + 1}`, ...(line as object) })) as Workspace['model']['connections']
  return { ...made, model: { ...made.model, connections }, views: made.views.map((v) => (v.id === ROOT_VIEW_ID ? { ...v, connections: connections.map((c) => c.id), ...(notation !== undefined && { notation }) } : v)) as Workspace['views'] }
}
const u = (id: string, metaclass: string, rest: object = {}, more: object = {}) => ({ id, kind: 'box', name: id, uml: { metaclass, ...rest }, ...more })
const y = (id: string, metaclass: string, rest: object = {}, more: object = {}) => ({ id, kind: 'box', name: id, sysml: { metaclass, ...rest }, ...more })
const ul = (from: string, to: string, metaclass: string, rest: object = {}, more: object = {}) => ({ from, to, uml: { metaclass, ...rest }, ...more })
const yl = (from: string, to: string, metaclass: string, rest: object = {}) => ({ from, to, sysml: { metaclass, ...rest } })
const onView = (id: string, boxes: readonly string[], rest: object = {}) => ({ id, positions: Object.fromEntries(boxes.map((b, i) => [b, { x: i * 300, y: 0 }])), connections: [], ...rest }) as unknown as Workspace['views'][number]

/** The check of a workspace, in both; what it says, `rule element` each. */
async function hintsOf(ws: Workspace, args: object = {}): Promise<HintSaid[]> {
  const [said] = await inBoth(ws, [], [{ name: 'check_diagram', args }])
  return checkedOf(said).hints
}
const about = (hints: readonly HintSaid[]) => hints.map((h) => `${h.rule} ${h.box_id ?? h.relationship_id}${h.view_id === undefined ? '' : ` on ${h.view_id}`}`)

describe('check_diagram by hand, each rule with what it passes over, and its refusals (#119)', () => {
  it('names the rule sets in use, checks one view, refuses a view that is none, and what is no view id', async () => {
    const ws = ruled(
      [{ id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'W', kind: 'container', name: 'W', parent: 'S' }, u('Order', 'Class', { attributes: [{ name: 'a', multiplicity: 'x' }] }), y('car', 'PartUsage', { type: 'nope' }), { id: 'plain', kind: 'box', name: 'plain' }],
      [], [onView('added', ['Order', 'S'], { name: 'Added', notation: 'umlClass' })], {}, 'c4',
    )
    const said = await inBoth(ws, [], [
      { name: 'check_diagram', args: {} },
      { name: 'check_diagram', args: { view_id: 'added' } },
      { name: 'check_diagram', args: { view_id: ROOT_VIEW_ID } },
      { name: 'check_diagram', args: { view_id: 'inside-S' } },
      { name: 'check_diagram', args: { view_id: 'inside-nobody' } },
      { name: 'check_diagram', args: { view_id: 'nowhere' } },
      { name: 'check_diagram', args: { view_id: '' } },
      { name: 'check_diagram', args: { view_id: 5 } },
      { name: 'check_diagram', args: { view: 'added' } },
      { name: 'open_view', args: { view_id: 'inside-S' } },
      { name: 'check_diagram', args: {} },
    ])
    expect(checkedOf(said[0]).rule_sets).toEqual([{ id: 'c4', name: 'C4', on: true }, { id: 'uml', name: 'UML', on: true }, { id: 'sysml', name: 'SysML', on: true }])
    expect(checkedOf(said[1]).hints.map((h) => h.box_id)).toEqual(['S', 'Order'])
    expect(said.slice(4, 6)).toEqual([{ refused: 'That view is not in this workspace.' }, { refused: 'That view is not in this workspace.' }])
    expect(said.slice(6, 9).map((one) => 'refused' in one)).toEqual([true, true, false])
    // Nothing of a notation, nothing to check.
    expect((await inBoth(emptyWorkspace(), [], [{ name: 'check_diagram', args: {} }]))[0]).toEqual({ answer: { rule_sets: [], hints: [] } })
  })

  it('leaves out what a rule set switched off says and the hints ignored, each where it is', async () => {
    const boxes = [{ id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'N', kind: 'infrastructureNode', name: 'N' }, u('A', 'Actor'), u('B', 'Actor')]
    const inside = onView('v-S', ['N'], { scope: 'S' })
    const all = await hintsOf(ruled(boxes, [], [inside], {}, 'c4'))
    expect(about(all)).toEqual(['c4.description S', 'c4.description N', `c4.deployment-only N on ${ROOT_VIEW_ID}`, 'c4.deployment-only N on v-S', 'uml.actor-association A', 'uml.actor-association B'])
    const ignored = ['c4.deployment-only:object:N@v-S', 'uml.actor-association:object:B', 'c4.description:connection:S', 'c4.deployment-only:object:N']
    expect(about(await hintsOf(ruled(boxes, [], [inside], { hints: { ignored } }, 'c4')))).toEqual(['c4.description S', 'c4.description N', `c4.deployment-only N on ${ROOT_VIEW_ID}`, 'uml.actor-association A'])
    const said = await inBoth(ruled(boxes, [], [inside], { hints: { off: ['c4', 'nope'] } }, 'c4'), [], [{ name: 'check_diagram', args: {} }])
    expect(checkedOf(said[0]).rule_sets).toEqual([{ id: 'c4', name: 'C4', on: false }, { id: 'uml', name: 'UML', on: true }])
    expect(about(checkedOf(said[0]).hints)).toEqual(['uml.actor-association A', 'uml.actor-association B'])
  })

  it('checks C4: labels and protocols, technologies, descriptions, parts of what they are parts of, deployment and who is connected', async () => {
    const boxes = [
      { id: 'S', kind: 'softwareSystem', name: 'Shop', description: 'Sells' }, { id: 'W', kind: 'container', name: 'Web', parent: 'S', description: 'Pages', technology: ' ' }, { id: 'A', kind: 'container', name: 'API', parent: 'S', description: 'x', technology: 'Go' },
      { id: 'C', kind: 'component', name: 'Cart', parent: 'W', description: 'x', technology: 'Vue' }, { id: 'L', kind: 'component', name: 'Lost', parent: 'S', description: 'x', technology: 'Vue' }, { id: 'O', kind: 'container', name: 'Out', description: 'x', technology: 'Go' },
      { id: 'P', kind: 'person', name: 'Buyer', description: 'x' }, { id: 'Q', kind: 'person', name: 'Clerk', description: 'x' }, { id: 'D', kind: 'deploymentNode', name: 'Host', description: 'x' }, { id: 'X', kind: 'box', name: 'Any' },
    ]
    const ws = ruled(boxes, [{ from: 'W', to: 'A', label: 'Calls' }, { from: 'P', to: 'C', label: ' ' }, { from: 'P', to: 'X' }, { from: 'A', to: 'W', label: 'Answers', technology: 'HTTPS' }],
      [onView('in-S', ['W', 'A', 'P', 'Q', 'L'], { scope: 'S' }), onView('in-D', ['D'], { scope: 'D' }), onView('deploy', ['D', 'W'], { name: 'Live' }), onView('walk', ['D', 'P'], { name: 'Checkout', flow: { steps: [] } })], {}, 'c4')
    const hints = await hintsOf(ws)
    expect(about(hints)).toEqual([
      'c4.relationship-label r2', 'c4.relationship-technology r1', 'c4.technology W',
      `c4.deployment-only D on ${ROOT_VIEW_ID}`, 'c4.deployment-only D on walk', 'c4.outside L', 'c4.outside O', 'c4.directly-connected Q on in-S',
    ])
    expect(hints.at(-1)!.message).toBe("Person 'Clerk' is connected to nothing on 'Shop': a Container diagram shows only the people and software systems directly connected to it")
    // Drawn as any shapes, C4 says nothing (J128).
    expect(await hintsOf(ruled(boxes))).toEqual([])
  })

  it('checks a class diagram: cycles, multiplicities, abstract operations, interfaces, features told apart, composites', async () => {
    const hints = await hintsOf(ruled([
      u('A', 'Class', { attributes: [{ name: 'x', multiplicity: '[ 1..2 ]' }, { name: 'x', multiplicity: '5..2' }, { name: 'y', multiplicity: '0' }, { name: 'z', multiplicity: 'many' }], operations: [{ name: 'pay', isAbstract: true }, { name: 'pay' }, { name: 'pay', parameters: [{ name: 'a', type: 'Integer', multiplicity: '1..2..3' }] }, { name: 'pay', parameters: [{ name: 'b', direction: 'in', type: 'Integer' }] }] }),
      u('B', 'Class', { isAbstract: true, operations: [{ name: 'go', isAbstract: true }] }), u('C', 'Class'), u('Self', 'DataType'), u('Below', 'Class'),
      u('I', 'Interface', { attributes: [{ name: 'k' }, { name: 'max', isStatic: true }, { name: 'min', isReadOnly: true }] }),
    ], [
      ul('A', 'B', 'Generalization'), ul('B', 'C', 'Generalization'), ul('C', 'A', 'Generalization'), ul('Self', 'Self', 'Generalization'), ul('Below', 'A', 'Generalization'),
      ul('A', 'I', 'Association', { source: { multiplicity: '1..*', aggregation: 'composite' }, target: { multiplicity: '1', aggregation: 'composite' } }), ul('A', 'C', 'Association', { source: { multiplicity: '2' }, target: { multiplicity: '2..1', aggregation: 'shared' } }),
      ul('A', 'C', 'Association', { target: { aggregation: 'composite', multiplicity: '0..1' } }), ul('A', 'C', 'Association', { target: { aggregation: 'composite', multiplicity: '2' } }), ul('A', 'C', 'Association', { target: { aggregation: 'composite' } }),
    ]))
    expect(about(hints)).toEqual([
      'uml.generalization-cycle A', 'uml.generalization-cycle B', 'uml.generalization-cycle C', 'uml.generalization-cycle Self',
      'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity A', 'uml.multiplicity r7',
      'uml.abstract-operation A', 'uml.interface-attribute I', 'uml.duplicate-feature A', 'uml.duplicate-feature A', 'uml.duplicate-feature A',
      'uml.composite-multiplicity r6', 'uml.composite-multiplicity r9',
    ])
    expect(hints[0]!.message).toBe("Class 'A' is its own ancestor, through 'B' and 'C': UML allows no cycle of generalizations")
    expect(hints[3]!.message).toBe("Data Type 'Self' is its own ancestor: UML allows no cycle of generalizations")
  })

  it('checks a use case diagram: the subject, who takes part, what may be associated, included and extended', async () => {
    const hints = await hintsOf(ruled([
      { id: 'Shop', kind: 'softwareSystem', name: 'Shop' }, u('Buy', 'UseCase', {}, { parent: 'Shop' }), u('Pay', 'UseCase', {}, { parent: 'Shop' }), u('Free', 'UseCase'), u('Other', 'UseCase'),
      u('Buyer', 'Actor'), u('Clerk', 'Actor'), u('Boss', 'Actor'), u('Idle', 'Actor'), u('Round', 'Actor'), u('Trip', 'Actor'), u('C', 'Component'), u('I', 'Interface'),
    ], [
      ul('Buyer', 'Buy', 'Association'), ul('Clerk', 'Buyer', 'Generalization'), ul('Boss', 'Clerk', 'Generalization'), ul('Round', 'Trip', 'Generalization'), ul('Trip', 'Round', 'Generalization'),
      ul('Buyer', 'Clerk', 'Association'), ul('I', 'Buyer', 'Association'), ul('Buyer', 'C', 'Association'), ul('Buy', 'Pay', 'Association'), ul('Free', 'Other', 'Association'), ul('Buy', 'Free', 'Association'),
      ul('Buy', 'Pay', 'Include'), ul('Buy', 'C', 'Include'), ul('I', 'C', 'Extend'),
    ], [onView('uses', ['Buy', 'Buyer'], { name: 'Uses', notation: 'umlUseCase' }), onView('in-Shop', ['Buy', 'Pay'], { scope: 'Shop', notation: 'umlUseCase' }), onView('classes', ['Buy'], { name: 'Classes', notation: 'umlClass' })]))
    expect(about(hints).filter((h) => !h.includes('cycle'))).toEqual([
      'uml.use-case-subject Buy on uses', 'uml.use-case-subject Free', 'uml.use-case-subject Other',
      'uml.actor-association Idle', 'uml.actor-association Round', 'uml.actor-association Trip',
      'uml.actor-association-end r6', 'uml.actor-association-end r7', 'uml.use-case-association r9', 'uml.include-extend r13', 'uml.include-extend r14',
    ])
    expect(hints.at(-1)!.message).toBe("Extend 'I' to 'C' joins Interface 'I' and Component 'C', which are no use cases: UML's extend joins two use cases")
  })

  it('checks ports, interfaces and connectors: owners, ends, assemblies and delegations', async () => {
    const hints = await hintsOf(ruled([
      u('Shop', 'Component', { provided: ['ISell', 'Loose'], required: ['Class', 'IPay'] }), u('Bank', 'Component', { provided: ['IPay'] }), u('ISell', 'Interface'), u('Class', 'Class'),
      u('p', 'Port', {}, { parent: 'Shop' }), u('lost', 'Port'), u('odd', 'Port', {}, { parent: 'ISell' }), u('part', 'Property', {}, { parent: 'Shop' }), u('q', 'Port', {}, { parent: 'part' }), { id: 'box', kind: 'box', name: 'box' }, u('onBox', 'Port', {}, { parent: 'box' }),
      u('far', 'Property', {}, { parent: 'Bank' }), u('A', 'Actor'),
    ], [
      ul('Shop', 'Bank', 'Connector', { kind: 'assembly' }), ul('Bank', 'Shop', 'Connector', { kind: 'assembly' }), ul('Shop', 'Shop', 'Connector', { kind: 'assembly' }), ul('A', 'ISell', 'Connector'), ul('p', 'A', 'Connector'),
      ul('p', 'part', 'Connector', { kind: 'delegation' }), ul('q', 'p', 'Connector', { kind: 'delegation' }), ul('p', 'far', 'Connector', { kind: 'delegation' }), ul('lost', 'lost', 'Connector', { kind: 'delegation' }),
    ]))
    expect(about(hints).filter((h) => !h.includes('actor'))).toEqual([
      'uml.port-owner lost', 'uml.port-owner odd', 'uml.provided-interface Shop', 'uml.connector-end r4', 'uml.connector-end r5', 'uml.assembly-interfaces r3',
      'uml.delegation-border r8', 'uml.delegation-border r9',
    ])
    expect(hints.find((h) => h.relationship_id === 'r3')!.message).toBe("Connector 'Shop' to 'Shop' is an assembly of 'Shop', which requires 'Class' and 'IPay', and 'Shop', which provides 'ISell' and 'Loose': UML's assembly joins an interface required to the same interface provided")
  })

  it('checks objects, their slots by the types of their attributes, links and devices', async () => {
    const slots = (...said: [string, string?][]) => ({ slots: said.map(([feature, value]) => ({ feature, ...(value !== undefined && { value }) })) })
    const hints = await hintsOf(ruled([
      u('Thing', 'Class', { attributes: [{ name: 'n', type: 'Integer' }, { name: 'r', type: 'Real' }, { name: 'b', type: 'Boolean' }, { name: 's', type: 'String' }, { name: 'm', type: 'UnlimitedNatural' }, { name: 'o', type: 'Order' }] }),
      u('Order', 'Class', { attributes: [{ name: 'id', type: 'Integer' }] }), u('Bag', 'Package'), u('Far', 'Class'),
      u('a', 'InstanceSpecification', { classifier: 'Order', ...slots(['id', '4.5'], ['n', '+3'], ['r', '.5e-3'], ['b', 'yes'], ['s', 'any'], ['m', '*'], ['o', 'any'], ['nope', '1'], ['n', 'null'], ['r']) }),
      u('b', 'InstanceSpecification', { classifier: 'Thing', ...slots(['n', '+3'], ['r', '5.'], ['b', 'true'], ['m', '-1']) }), u('c', 'InstanceSpecification', { classifier: 'Bag' }), u('d', 'InstanceSpecification', { classifier: 'nope' }), u('e', 'InstanceSpecification'),
      u('h', 'Node', { stereotypes: ['device'] }), u('i', 'Class', { stereotypes: ['x', 'device'] }),
    ], [
      ul('Order', 'Thing', 'Generalization'), ul('Thing', 'Far', 'Association', {}, { label: 'owns' }), ul('Thing', 'Thing', 'Association', {}, { label: 'knows' }), ul('a', 'b', 'Link'), ul('a', 'b', 'Link', { association: 'nope' }),
      ul('a', 'b', 'Link', { association: 'owns' }), ul('b', 'a', 'Link', { association: 'knows' }), ul('a', 'c', 'Link', { association: 'owns' }), ul('a', 'Order', 'Link'), ul('Far', 'Order', 'Link'),
    ]))
    expect(about(hints)).toEqual([
      'uml.instance-classifier c', 'uml.instance-classifier d', 'uml.slot-feature a', 'uml.slot-feature a', 'uml.slot-feature a', 'uml.slot-value a', 'uml.slot-value a', 'uml.slot-value b',
      'uml.link-end r9', 'uml.link-end r10', 'uml.link-association r4', 'uml.link-association r5', 'uml.link-association r6', 'uml.device i',
    ])
    expect(hints[5]!.message).toBe("Object 'a' has 'id = 4.5', which is no Integer, the type of 'id': UML wants a value of the attribute's type")
  })

  it('checks an interaction overview and the flows of an activity', async () => {
    const flow = (from: string, to: string, guard?: string) => ul(from, to, 'ControlFlow', guard === undefined ? {} : { guard })
    const hints = await hintsOf(ruled(
      [u('there', 'InteractionUse', { interaction: 'interaction-1' }), u('gone', 'Interaction', { interaction: 'interaction-9' }), u('new', 'InteractionUse'), u('start', 'InitialNode'), u('end', 'ActivityFinalNode'), u('stop', 'FlowFinalNode'), u('fork', 'ForkNode'), u('join', 'JoinNode'), u('merge', 'MergeNode'), u('if', 'DecisionNode'), u('one', 'DecisionNode')],
      [flow('new', 'start'), flow('end', 'new'), flow('stop', 'new'), flow('stop', 'fork'), flow('end', 'fork'), flow('join', 'new'), ul('join', 'there', 'ObjectFlow'), flow('merge', 'new'), flow('merge', 'there'), flow('merge', 'gone'), flow('if', 'new', 'ok'), flow('if', 'there'), flow('if', 'gone'), flow('one', 'new'), flow('one', 'there', 'ok'), ul('one', 'gone', 'Dependency')],
      [], { interactions: { 'interaction-1': { lifelines: [], fragments: [] } } } as unknown as Partial<Workspace>))
    expect(about(hints)).toEqual([
      'uml.interaction-node gone', 'uml.interaction-node new', 'uml.control-node-flows start', 'uml.control-node-flows end', 'uml.control-node-flows stop', 'uml.control-node-flows fork', 'uml.control-node-flows join', 'uml.control-node-flows merge', 'uml.decision-guards if',
    ])
    expect(hints[7]!.message).toBe("Merge Node 'merge' has 3 flows going out: UML's merge gives one flow out; a decision chooses between several")
  })

  it('checks profiles: metaclasses extended, tagged values, where a profile is applied, metaclasses UML has', async () => {
    const hints = await hintsOf(ruled([
      u('Store', 'Profile'), u('Entity', 'Stereotype', { attributes: [{ name: 'rows', type: 'Integer' }, { name: 'table', type: 'String' }] }, { parent: 'Store' }), u('Bare', 'Stereotype'), u('Class', 'Metaclass'), u('Interface', 'Metaclass'), u('Klass', 'Metaclass'),
      u('Order', 'Class', { stereotypes: ['Entity', 'free'], taggedValues: { Entity: { rows: ' 4 ', table: 'orders', nope: '1' }, free: { x: 'y' } } }), u('Line', 'Actor', { stereotypes: ['Entity', 'Bare'], taggedValues: { Entity: { rows: 'x', 7: 'z', 2: 'y' } } }),
    ], [ul('Entity', 'Class', 'Extension'), ul('Entity', 'Interface', 'Extension'), ul('Order', 'Store', 'ProfileApplication')]))
    expect(about(hints).filter((h) => !h.includes('actor'))).toEqual([
      'uml.stereotype-metaclass Line', 'uml.stereotype-metaclass Line', 'uml.tagged-value Order', 'uml.tagged-value Line', 'uml.tagged-value Line', 'uml.tagged-value Line', 'uml.profile-applied Line', 'uml.profile-metaclass Klass',
    ])
    expect(hints.filter((h) => h.rule === 'uml.tagged-value').map((h) => h.message)).toEqual([
      "Class 'Order' says nope = 1 for «Entity», which has no tag nope", "Actor 'Line' says 2 = y for «Entity», which has no tag 2", "Actor 'Line' says 7 = z for «Entity», which has no tag 7", "Actor 'Line' says rows = x for «Entity», which is no Integer",
    ])
  })

  it('checks the names SysML types by: found, of the standard library, imported from it, of nothing, of the wrong kind', async () => {
    const hints = await hintsOf(ruled([
      y('Vehicles', 'Package', { unmapped: ['private import ISQBase::MassValue;', 'import SI::*;', 'import Time::**;'] }), y('Engine', 'PartDefinition', { shortName: 'E1', attributes: [{ name: 'mass', type: 'Real' }, { name: 'power', type: 'nope' }], ports: [{ name: 'in', type: 'Engine' }] }, { parent: 'Vehicles' }),
      y('a', 'PartUsage', { type: 'Vehicles::Engine' }), y('b', 'PartUsage', { type: "'Vehicles'::E1" }), y('c', 'PartUsage', { type: 'Wrong::Engine' }), y('d', 'PartUsage', { type: 'ISQ::MassValue' }), y('e', 'PartUsage', { type: 'MassValue' }),
      y('f', 'PartUsage', { type: 'MassValue' }, { parent: 'Vehicles' }), y('g', 'PartUsage', { type: 'second' }, { parent: 'Vehicles' }), y('h', 'PartUsage', { type: 'x::second' }, { parent: 'Vehicles' }), y('i', 'PartUsage', { type: 'a' }), y('j', 'PortUsage', { type: 'Engine' }), y('k', 'ItemUsage', { type: 'Engine' }), y('l', 'AttributeUsage'),
      y('m', 'PartUsage', { type: 'min', origin: { source: 's1', path: [0] } }), y('n', 'PartUsage', { type: 'min' }),
    ], [yl('l', 'Engine', 'FeatureTyping'), yl('a', 'Engine', 'FeatureTyping'), yl('l', 'Engine', 'Dependency')], [], { sysmlSources: [{ id: 's1', text: '', unmapped: ['import ISQSpaceTime::min;'] }] } as unknown as Partial<Workspace>))
    expect(hints.map((h) => `${h.box_id ?? h.relationship_id}: ${h.message}`)).toEqual([
      "Engine: Attribute 'mass' of Part def 'Engine' is typed by 'Real', from the standard library (ScalarValues), not checked",
      "Engine: Attribute 'power' of Part def 'Engine' is typed by 'nope', from the standard library (SI or Time), not checked",
      "c: Part 'c' is typed by 'Wrong::Engine', which is not found: nothing in the workspace has that name",
      "d: Part 'd' is typed by 'ISQ::MassValue', from the standard library (ISQ), not checked",
      "e: Part 'e' is typed by 'MassValue', which is not found: nothing in the workspace has that name",
      "f: Part 'f' is typed by 'MassValue', from the standard library (ISQBase), not checked",
      "g: Part 'g' is typed by 'second', from the standard library (SI or Time), not checked",
      "h: Part 'h' is typed by 'x::second', which is not found: nothing in the workspace has that name",
      "m: Part 'm' is typed by 'min', from the standard library (ISQSpaceTime), not checked",
      "n: Part 'n' is typed by 'min', which is not found: nothing in the workspace has that name",
      "Engine: Port 'in' of Part def 'Engine' is typed by Part def 'Engine': SysML types a port by a port definition",
      "i: Part 'i' is typed by Part 'a', a usage: SysML types a usage by a definition",
      "j: Port 'j' is typed by Part def 'Engine': SysML types a port by a port definition",
      "r1: Attribute 'l' is typed by Part def 'Engine': SysML types an attribute by an attribute definition",
    ])
  })

  it('checks SysML multiplicities, redefinitions and cycles of specializations', async () => {
    const hints = await hintsOf(ruled([
      y('Car', 'PartDefinition', { attributes: [{ name: 'w', multiplicity: '5..2' }, { name: 'n', multiplicity: 'n' }], ports: [{ name: 'p', multiplicity: '1 .. 2 .. 3' }] }), y('wheel', 'PartUsage', { multiplicity: '1 .. *' }, { parent: 'Car' }),
      y('Sports', 'PartDefinition', {}, { parent: undefined }), y('big', 'PartUsage', {}, { parent: 'Sports' }), y('Van', 'PartDefinition'), y('load', 'PartUsage', {}, { parent: 'Van' }), y('free', 'PartUsage'), y('typed', 'PartUsage', { type: 'Car' }), y('own', 'PartUsage', {}, { parent: 'typed' }), y('Def', 'PartDefinition'),
    ], [
      yl('Sports', 'Car', 'Specialization'), yl('big', 'wheel', 'Redefinition'), yl('load', 'wheel', 'Redefinition'), yl('free', 'wheel', 'Redefinition'), yl('own', 'wheel', 'Redefinition'), yl('load', 'free', 'Redefinition'), yl('Def', 'wheel', 'Redefinition'),
      yl('Car', 'Def', 'Specialization'), yl('Def', 'Sports', 'Subsetting'),
    ]))
    expect(about(hints)).toEqual(['sysml.multiplicity Car', 'sysml.multiplicity Car', 'sysml.redefinition r3', 'sysml.redefinition r4', 'sysml.redefinition r6', 'sysml.specialization-cycle Car', 'sysml.specialization-cycle Sports', 'sysml.specialization-cycle Def'])
    expect(hints[2]!.message).toBe("Part 'load' of Part def 'Van' redefines Part 'wheel' of Part def 'Car', which Part def 'Van' does not inherit: SysML redefines a feature of what the owner specializes")
  })

  it('checks the ends of connections, the chains they were written with and what flows carry', async () => {
    const hints = await hintsOf(ruled([
      y('Car', 'PartDefinition'), y('engine', 'PartUsage', { type: 'Engine' }, { parent: 'Car' }), y('Engine', 'PartDefinition', { ports: [{ name: 'row' }] }), y('inlet', 'PortUsage', { type: 'FuelPort' }, { parent: 'Engine' }), y('tank', 'PartUsage', {}, { parent: 'Car' }), y('out', 'PortUsage', { type: 'FuelPort', isConjugated: true }, { parent: 'tank' }),
      y('FuelPort', 'PortDefinition'), y('fuel', 'ItemUsage', { type: 'Fuel' }, { parent: 'FuelPort' }), y('Fuel', 'ItemDefinition'), y('Petrol', 'ItemDefinition'), y('Water', 'ItemDefinition'), y('FuelFlow', 'FlowDefinition'), y('moved', 'PartUsage', {}, { parent: 'Car' }), y('loose', 'PartUsage'), y('fuelPort', 'PortUsage', { type: 'FuelPort' }, { parent: 'tank' }),
    ], [
      yl('Petrol', 'Fuel', 'Specialization'),
      yl('tank', 'engine', 'ConnectionUsage'), yl('tank', 'inlet', 'ConnectionUsage'), yl('tank', 'Engine', 'InterfaceUsage'), yl('tank', 'loose', 'BindingConnectorAsUsage'),
      yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'car.tank.out', targetChain: 'car.engine.inlet' }), yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'tank.moved', targetChain: 'engine.loose.x' }), yl('tank', 'engine', 'ConnectionUsage', { sourceChain: 'tank.nobody', targetChain: 'engine.row' }), yl('engine', 'tank', 'ConnectionUsage', { sourceChain: 'other.moved', targetChain: 'tank.fuel' }),
      yl('fuelPort', 'tank', 'FlowUsage', { item: 'Fuel', type: 'FuelFlow' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'f : Petrol[1]', type: 'Fuel' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'Water', type: 'nope' }), yl('fuelPort', 'tank', 'SuccessionFlowUsage', { item: 'nope', sourceChain: 'tank.other' }), yl('fuelPort', 'tank', 'FlowUsage', { item: 'Water', sourceChain: 'tank.fuelPort.x' }),
      yl('fuelPort', 'tank', 'ConnectionUsage', { flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'flow', item: 'Water' }, { kind: 'message', item: 'Water', type: 'nope' }] }),
    ]))
    expect(about(hints)).toEqual([
      'sysml.connection-end r3', 'sysml.connection-end r3', 'sysml.connection-end r4', 'sysml.connection-end r4', 'sysml.connection-end r5', 'sysml.connection-chain r7', 'sysml.connection-chain r7',
      'sysml.flow-item r11', 'sysml.flow-item r12', 'sysml.flow-item r12', 'sysml.flow-item r13', 'sysml.flow-item r15', 'sysml.flow-item r15',
    ])
    expect(hints.slice(5, 7).map((h) => h.message)).toEqual([
      "Connection 'tank' to 'engine' starts at tank.moved, but Part 'moved' no longer stands in what Part 'tank' is: it moved to Part def 'Car'. SysML v2 text cuts the end to tank",
      "Connection 'tank' to 'engine' ends at engine.loose.x, but Part 'loose' no longer stands in what Part 'engine' is: it moved to the top. SysML v2 text starts the end anew at Part 'loose'",
    ])
  })

  it('lets a satisfy, a verify and a derivation end at each kind of requirement, a concern and a viewpoint too', async () => {
    const kinds = ['RequirementDefinition', 'RequirementUsage', 'ConcernDefinition', 'ConcernUsage', 'ViewpointDefinition', 'ViewpointUsage'] as const
    const lines = kinds.flatMap((kind) => [yl('car', kind, 'Satisfy'), yl('car', kind, 'Verify'), yl(kind, kind === 'ConcernUsage' ? 'RequirementUsage' : 'ConcernUsage', 'Derivation')])
    const hints = await hintsOf(ruled([y('car', 'PartUsage'), ...kinds.map((kind) => y(kind, kind))], lines))
    expect(about(hints).filter((one) => one.startsWith('sysml.requirement-end'))).toEqual([])
  })

  it('checks where requirements, cases, transitions, successions and performs end, and what they are typed by', async () => {
    const hints = await hintsOf(ruled([
      y('car', 'PartUsage'), y('R', 'RequirementUsage'), y('View', 'ViewpointDefinition'), y('K', 'ConstraintUsage'), y('Drive', 'UseCaseDefinition', { subject: { name: 'v', type: 'R' } }), y('Park', 'UseCaseUsage', { type: 'Study' }), y('Study', 'AnalysisCaseDefinition', { subject: { name: 's', type: 'Seat' } }), y('Seat', 'ItemDefinition'),
      y('driver', 'ActorUsage', { type: 'Seat' }, { parent: 'Drive' }), y('ghost', 'ActorUsage', { type: 'car' }), y('spec', 'ActorUsage', {}, { parent: 'R' }), y('test', 'VerificationCaseUsage', { type: 'Study' }),
      y('On', 'StateUsage'), y('begin', 'StartNode'), y('steer', 'ActionUsage'), y('Turn', 'ActionDefinition'), y('fork', 'ForkNode'),
      y('p1', 'PerformActionUsage'), y('p2', 'PerformActionUsage', { performs: 'car.steer' }), y('p3', 'PerformActionUsage', { performs: 'car' }), y('p4', 'PerformActionUsage', { performs: 'nope', type: 'steer' }), y('p5', 'PerformActionUsage', { type: 'Turn' }), y('p6', 'PerformActionUsage', { performs: 'Drive', type: 'Seat' }), y('p7', 'PerformActionUsage', { performs: 'ISQ::x' }),
    ], [
      yl('car', 'R', 'Satisfy'), yl('car', 'View', 'Satisfy'), yl('R', 'car', 'Satisfy'), yl('test', 'K', 'Verify'), yl('R', 'View', 'Derivation'), yl('car', 'car', 'Derivation'), yl('Drive', 'Park', 'Include'), yl('Study', 'Park', 'Include'),
      yl('begin', 'On', 'Transition'), yl('On', 'steer', 'Transition'), yl('steer', 'fork', 'Succession'), yl('car', 'On', 'Succession'),
    ]))
    expect(about(hints)).toEqual([
      'sysml.requirement-end r3', 'sysml.requirement-end r4', 'sysml.requirement-end r6', 'sysml.requirement-end r6', 'sysml.include-end r8', 'sysml.actor-owner ghost',
      'sysml.case-typing Drive', 'sysml.case-typing Park', 'sysml.case-typing ghost', 'sysml.case-typing test', 'sysml.transition-end r10', 'sysml.succession-end r12',
      'sysml.perform-action p1', 'sysml.perform-action p3', 'sysml.perform-action p4', 'sysml.perform-action p4', 'sysml.perform-action p6',
    ])
  })

  it('says a filter that was not evaluated on its view, and leaves out what parts have from their definitions (J152)', async () => {
    const undecided = [{ box: 'a', filter: '@Safety', why: 'no name Safety' }, { box: 'gone', filter: 'x', why: 'y' }, { box: 'a__q', filter: 'x', why: 'y' }]
    const ws = ruled([
      y('Def', 'PartDefinition'), y('q', 'PortUsage', { type: 'nope' }, { parent: 'Def' }), y('a', 'PartUsage', { type: 'Def' }), y('a__q', 'PortUsage', { type: 'nope', inherited: 'q' }, { parent: 'a' }), y('b', 'PartUsage'),
    ], [yl('a__q', 'b', 'ConnectionUsage'), yl('a__q', 'b', 'FlowUsage', { item: 'nope', inherited: 'r9' })], [onView('v', ['a', 'a__q', 'b'], { name: 'Safe', sysml: { metaclass: 'ViewUsage', undecided } }), onView('w', ['a'], { sysml: { undecided } })])
    const hints = await hintsOf(ws)
    expect(about(hints)).toEqual(['sysml.name-not-found q', 'sysml.filter-undecided a on v', 'sysml.filter-undecided a on w'])
    expect(hints[1]!.message).toBe("The filter '@Safety' of the view 'Safe' is not evaluated for Part 'a' (no name Safety): it stays on the view")
    expect(hints[2]!.message).toContain("of the view 'view'")
    expect(about(await hintsOf(ws, { view_id: 'v' }))).toEqual(['sysml.filter-undecided a on v'])
  })

  it('checks OCL constraints where its rule set is on, and a stereotype\'s constraints with UML\'s', async () => {
    const constrained = [u('A', 'Class'), u('inv', 'Constraint', { specification: 'inv: self.name = \'B\'' }, { parent: 'A' }), u('Class', 'Metaclass'), u('all', 'Constraint', { specification: 'inv short: self.name.size() > 9' }, { parent: 'Class' })]
    const on = await hintsOf(ruled(constrained))
    expect(about(on)).toEqual(['ocl.invariant A'])
    expect(on[0]).toMatchObject({ severity: 'warning', message: "Class 'A' breaks the invariant short of Metaclass 'Class': self.name.size() > 9" })
    const [off] = await inBoth(ruled(constrained, [], [], { hints: { off: ['ocl'] } }), [], [{ name: 'check_diagram', args: {} }])
    expect(off).toEqual({ answer: { rule_sets: [{ id: 'uml', name: 'UML', on: true }, { id: 'ocl', name: 'OCL', on: false }], hints: [] } })
  })

  it('checks a stereotype\'s constraint on the boxes that have it, with the stereotype\'s own definitions and none of the metaclass\'s', async () => {
    const without = { hints: { off: ['ocl'] } }
    const entity = (specification?: string) => [u('Class', 'Metaclass'), u('Entity', 'Stereotype', { attributes: [{ name: 'rows', type: 'Integer' }] }), u('rule', 'Constraint', specification === undefined ? {} : { specification }, { parent: 'Entity' })]
    const extension = [ul('Entity', 'Class', 'Extension')]
    const marked = u('A', 'Class', { stereotypes: ['Entity'], taggedValues: { Entity: { rows: '0' } } })
    const said = async (specification: string | undefined, more: unknown[] = [marked], rest: Partial<Workspace> = without) => (await hintsOf(ruled([...entity(specification), ...more], extension, [], rest))).filter((hint) => hint.rule === 'uml.stereotype-constraint').map((hint) => `${hint.severity} ${hint.box_id}: ${hint.message}`)
    expect(await said('inv filled: self.rows > 0')).toEqual(["warning A: Class 'A' breaks the invariant filled of «Entity»: self.rows > 0"])
    expect(await said('inv: self.nope > 0')).toEqual([expect.stringMatching(/^info A: Class 'A' cannot be checked against an invariant of «Entity», self\.nope > 0: /)])
    // OCL's own rule set, where it is on, leaves them to UML's.
    expect(await said('inv: self.rows > 0', [marked], {})).toHaveLength(1)
    // Whatever context the text names, and each of them.
    expect(await said('context Entity inv one: self.rows > 0\ncontext Class inv two: self.rows > 1')).toEqual([expect.stringContaining('the invariant one of'), expect.stringContaining('the invariant two of')])
    // A definition of the stereotype is read; one of the metaclass is not laid over its instances.
    expect(await said('def: twice : Integer = self.rows * 2\ninv: self.twice > 0')).toEqual([expect.stringContaining('breaks an invariant of «Entity»: self.twice > 0')])
    const big = u('big', 'Constraint', { specification: 'context Class def: big : Boolean = true' })
    expect(await said('inv: self.base_Class.big', [marked, big])).toEqual([expect.stringMatching(/^info A: /)])
    // No box has the stereotype, the constraint says nothing or does not parse, or UML's rules are off: nothing to say.
    expect(await said('inv: self.rows > 0', [u('A', 'Class')])).toEqual([])
    expect(await said(undefined)).toEqual([])
    expect(await said('inv: (')).toEqual([])
    expect(await said('inv: self.rows > 0', [marked], { hints: { off: ['ocl', 'uml'] } })).toEqual([])
  })

  it('names a call reached through refs in refs by each of them, the innermost first', async () => {
    const message = { id: 'm', kind: 'sync', from: 'ann', to: 'acc', text: 'withdraw(200)' }
    const ref = (at: number) => ({ id: `r${at}`, operator: 'ref', operands: [], text: `Next ${at}`, interaction: `i${at + 1}` })
    const interactions = Object.fromEntries([[ref(0)], [ref(1)], [message]].map((fragments, at) => [`i${at}`, { lifelines: [{ object: 'ann' }, { object: 'acc' }], fragments }])) as unknown as Workspace['interactions']
    const hints = await hintsOf(ruled([
      u('Account', 'Class', { attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }] }] }),
      u('acc', 'InstanceSpecification', { classifier: 'Account', slots: [{ feature: 'balance', value: '100' }] }), u('ann', 'InstanceSpecification'),
      u('Enough', 'Constraint', { specification: 'context Account::withdraw(amount : Integer) pre: amount <= balance' }, { parent: 'Account' }),
    ], [], [], { interactions: interactions! }))
    expect(hints.map((hint) => hint.message).filter((said) => said.includes('Next 0'))).toEqual([expect.stringMatching(/ at the call withdraw\(200\) in ref Next 1 in ref Next 0: amount <= balance$/)])
  })

  it('stops at the core\'s limits with a reason, as the tools of constraints do', () => {
    const deep = `inv: ${'('.repeat(140)}true${')'.repeat(140)}`
    expect(coreUnported(ruled([u('A', 'Class'), u('inv', 'Constraint', { specification: deep }, { parent: 'A' })]), 'check_diagram', {})).toMatch(/^OCL /)
  })

  it('looks for a type among the imports of owners that run round, each owner once', async () => {
    const lib = { unmapped: ['import ISQ::*;'] }
    // The text whose imports count is that of the last owner before the round closes, whichever box is asked.
    const from = (id: string) => ({ origin: { source: id } })
    const sources = { sysmlSources: [{ id: 't1', unmapped: ['import SI::*;'] }, { id: 't2', unmapped: ['import ScalarValues::*;'] }] } as unknown as Partial<Workspace>
    const typed = async (objects: unknown[], lines: unknown[], rest: Partial<Workspace> = {}) => (await hintsOf(ruled(objects, lines, [], rest))).map((hint) => hint.message).filter((said) => said.includes("'nope'"))
    const [found, missing] = [(library: string) => expect.stringContaining(`from the standard library (${library})`), expect.stringContaining('is not found')]
    expect(await typed([y('A', 'PartDefinition'), y('b', 'PartUsage', { type: 'nope' }, { parent: 'A' })], [yl('b', 'A', 'FeatureMembership')])).toEqual([missing])
    expect(await typed([y('A', 'PartDefinition', lib), y('b', 'PartUsage', { type: 'nope' }, { parent: 'A' })], [yl('b', 'A', 'FeatureMembership')])).toEqual([found('ISQ')])
    // A box that owns itself, and three in a round with the box asked outside of it.
    expect(await typed([y('A', 'PartUsage', { type: 'nope', ...lib })], [yl('A', 'A', 'FeatureMembership')])).toEqual([found('ISQ')])
    const three = [yl('A', 'B', 'FeatureMembership'), yl('B', 'C', 'FeatureMembership'), yl('C', 'A', 'FeatureMembership')]
    expect(await typed([y('A', 'PartUsage', from('t1')), y('B', 'PartUsage', from('t2')), y('C', 'PartUsage'), y('d', 'PartUsage', { type: 'nope' }, { parent: 'A' })], three, sources)).toEqual([found('ScalarValues')])
  })
})

// Slice 4c: icons, the app's own (J7) and custom ones (#104).

const importSet = (set: OutsideSet, names: readonly string[]) => {
  const { icons, ...details } = heldSet(set, names)
  return { type: 'iconsImported', set: details, icons } as WorkspaceEvent
}
const APP_ICONS = techIcons.map((icon) => icon.name)

/** The families of slice 4c, mixed with those of the slices before. */
const ICONS = {
  /** Icons searched, put on cards from everywhere they can be had, brought in by the agent, undone and put on again. */
  icons: (random, ws, open, length, reference) => {
    const roll = random()
    const { browser, space } = reference.outside.icons as Required<NonNullable<Outside['icons']>>
    const held = (ws.iconSets ?? []).flatMap((set) => Object.keys(set.icons).map((name) => `${set.prefix}:${name}`))
    const listed = [...browser, ...space].flatMap((set) => Object.keys(set.icons).map((name) => `${set.prefix}:${name}`))
    if (roll < 0.24) {
      const query = () => pick(random, ['acme', 'ACME', ' lion ', 'a', 'post', 'Amazon', 'aws', ':', 'ledger', 'k8s', 'é', 'team:crown', 'nothing has this', '12', ...pick(random, APP_ICONS).split('-')])
      const args = { query: query(), ...(random() < 0.5 && { limit: pick(random, [1, 2, 5, 50]) }) }
      return { name: 'search_icons', args: random() < 0.93 ? args : pick(random, [{}, { query: '' }, { query: '  ' }, { query: 5 }, { query: 'x'.repeat(201) }, { query: 'a', limit: 0 }, { query: 'a', limit: 51 }, { query: 'a', limit: 1.5 }, { query: 'a', limit: 'x' }]) }
    }
    if (roll < 0.52) {
      const from = pick(random, [APP_ICONS, APP_ICONS, listed, listed, listed, held.length > 0 ? held : listed, ['nope', 'acme:nope', 'nobody:billing', 'acme:constructor', 'constructor']])
      const icons = random() < 0.1 ? [] : random() < 0.94 ? [pick(random, from)] : pick(random, [['a', 'b'], ['A'], ['a:b:c'], [':a'], ['a:'], ['-a'], [5], ['a'.repeat(201)], 'acme:billing', undefined, [''], ['a\n']])
      return { name: 'set_box_icons', args: { box_id: around(random, ws, open).box(), icons } }
    }
    if (roll < 0.7) {
      const set = pick(random, [undefined, { prefix: 'mine', name: 'Mine', licence: 'MIT' }, { prefix: 'mine', name: ' Mine ', licence: 'MIT', author: ' ' }, { prefix: 'mine', name: 'Mine', licence: 'Own work' }, { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }, { prefix: 'aws', name: 'Aws', licence: 'MIT' }])
      if (random() < 0.4) return { name: 'import_icons', args: { ...(set && { set }), iconify: iconifyText(random) } }
      const names = someOf(random, ICON_NAMES, 4)
      return { name: 'import_icons', args: { ...((set ?? random() < 0.5) && { set: set ?? { prefix: 'mine', name: 'Mine', licence: 'MIT' } }), icons: names.map((name) => ({ name, svg: random() < 0.5 ? `<svg viewBox="0 0 9 9"><path d="M${Math.floor(random() * 3)} 0h1"/></svg>` : svgText(random) })) } }
    }
    if (roll < 0.74) {
      // Somebody adds to a library while the session goes on: its next answer is another.
      const set = pick(random, [...browser, ...space])
      set.icons[`new-${Object.keys(set.icons).length}`] = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1"/></svg>'
      return { name: 'search_icons', args: { query: 'new-', limit: 50 } }
    }
    if (roll < 0.84) return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
    if (roll < 0.88) return { name: 'read_diagram', args: {} }
    return earlier(random, ws, open, length, reference)
  },
} satisfies Record<string, FamilyOf>
/** Half the workspaces hold some icons of a set the libraries have as well, a few of one they do not. */
const ICON_STARTS: Partial<Record<keyof typeof ICONS, Prepare>> = {
  icons: (random) => {
    const { browser, space } = libraries()
    return [
      ...(random() < 0.5 ? [importSet(pick(random, [browser[0]!, space[0]!]), ['billing'])] : []),
      ...(random() < 0.3 ? [importSet(browser[1]!, ['lion'])] : []),
      ...(random() < 0.3 ? [importSet({ prefix: 'own', name: 'Zebra', licence: 'MIT', icons: { crown: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0h1"/></svg>' } }, ['crown'])] : []),
    ]
  },
}
const ICON_TOOLS = ['search_icons', 'set_box_icons', 'import_icons'] as const
/** The fewest calls compared, a little below what was measured on 2026-12-22 (3299 of 3300), and the fewest each tool answered, well below (880, 528, 243), as they come by luck: never lowered. */
const ICON_FLOOR = 3280
const ICON_ANSWERS: Record<(typeof ICON_TOOLS)[number], number> = { search_icons: 690, set_box_icons: 375, import_icons: 200 }
/** Why a picture does not come, as svgIcon.ts and iconFiles.ts say it, and the fewest seeded calls that say each. */
const SKIPPED = ['This is no SVG.', 'It declares entities of its own', 'Nothing of it can be shown', 'It has no size', 'Another file makes the same name', 'It has no picture.', 'It is turned or mirrored', 'Its name is not lower-case'] as const
const SKIPPED_FLOOR = 180
const PICTURES = 3700
const APP_PICTURES = 6000

/** Each of these calls on a session of its own, nothing in it, in both; what the core said. */
async function eachAlone(calls: Iterable<{ name: string; args: unknown }>, seen: (said: Said) => void): Promise<number> {
  let compared = 0
  for (const call of calls) {
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(startHistory(emptyWorkspace()), client.measure)
    try {
      const theirs = await reference.call(call.name, call.args)
      const ours = coreSaid(await core.sessions.toolLater(handle, call.name, call.args, { at: AT }, client.measure, {}))
      if (canonical(ours) !== canonical(theirs)) expect.fail(`call ${compared} ${firstDifference(ours, theirs)}\n${JSON.stringify(call.args)}`)
      const [now, want] = [core.sessions.state(handle).workspace, reference.state().workspace]
      if (canonical(now) !== canonical(want)) expect.fail(`call ${compared}, the workspace: ${firstDifference(now, want)}\n${JSON.stringify(call.args)}`)
      compared++
      seen(ours)
    } finally {
      core.sessions.free(handle)
    }
  }
  return compared
}

describe('the session in the core against sessionEditor, slice 4c: icons (#119)', () => {
  it('runs seeded sequences of icons searched, picked and brought in, mixed with the earlier slices, as the reference does', async () => {
    const { compared, answered, unported, report } = await runFamilies(ICONS, 1199, 330, ICON_STARTS, { outside: () => ({ icons: libraries() }) })
    console.log(`session icons: ${JSON.stringify(Object.fromEntries(compared))} calls compared; answered: ${JSON.stringify(Object.fromEntries(ICON_TOOLS.map((tool) => [tool, answered.get(tool)])))}; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect(compared.get('icons')).toBeGreaterThan(ICON_FLOOR)
    for (const tool of ICON_TOOLS) expect(answered.get(tool), tool).toBeGreaterThan(ICON_ANSWERS[tool])
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  it('cleans seeded pictures, files and sets of Iconify\'s, as the reference does, and says what it left out in its words', async () => {
    const random = seeded(1200)
    const calls = function* () {
      for (let call = 0; call < 6000; call++) {
        const set = { prefix: 'mine', name: 'Mine', licence: 'MIT' }
        yield { name: 'import_icons', args: random() < 0.4 ? { ...(random() < 0.5 && { set }), iconify: iconifyText(random) } : { set, icons: someOf(random, ICON_NAMES, 5).map((name) => ({ name, svg: svgText(random) })) } }
      }
    }
    const said = new Map<string, number>()
    let brought = 0
    const compared = await eachAlone(calls(), (ours) => {
      const text = JSON.stringify(ours)
      for (const why of SKIPPED) if (text.includes(why)) said.set(why, (said.get(why) ?? 0) + 1)
      if ('answer' in ours) brought += ((ours as Answered).answer['icons'] as string[]).length
    })
    console.log(`session pictures: ${compared} calls compared, ${brought} pictures brought in; left out: ${JSON.stringify(Object.fromEntries(said))}`)
    expect(brought).toBeGreaterThan(PICTURES)
    expect(SKIPPED.filter((why) => (said.get(why) ?? 0) < SKIPPED_FLOOR), 'reasons seen too seldom').toEqual([])
  }, 600_000)

  it('cleans every picture of the app\'s own library as the reference does', async () => {
    const { file } = library()
    const icons = [...file].map(([name, path]) => ({ name, svg: readFileSync(path, 'utf8') })).filter(({ svg }) => svg.length <= 200_000)
    const calls = function* () {
      for (let at = 0; at < icons.length; ) {
        const batch: typeof icons = []
        for (let size = 0; at < icons.length && batch.length < 200 && size + icons[at]!.svg.length <= 256 * 1024; at++) (batch.push(icons[at]!), (size += icons[at]!.svg.length))
        yield { name: 'import_icons', args: { set: { prefix: 'app', name: 'App', licence: 'MIT' }, icons: batch } }
      }
    }
    let brought = 0
    await eachAlone(calls(), (ours) => void ('answer' in ours && (brought += ((ours as Answered).answer['icons'] as string[]).length)))
    console.log(`session library: ${icons.length} pictures of the app's cleaned alike, ${brought} brought in`)
    expect(brought).toBeGreaterThan(APP_PICTURES)
  }, 600_000)
})

describe('each tool of slice 4c by hand, with its refusals (#119)', () => {
  const box = [boxAdded('softwareSystem', 'Shop', 0)]
  const Shop = 'Shop'
  const svg = (inside: string, root = 'viewBox="0 0 24 24"') => `<svg xmlns="http://www.w3.org/2000/svg" ${root}>${inside}</svg>`
  const path = svg('<path d="M0 0h1"/>')
  const mine = { prefix: 'mine', name: 'Mine', licence: 'Own work' }
  const found = (said: Said | undefined) => (said as Answered).answer['icons'] as { name: string; where: string; set: string; licence: string; author?: string }[]
  const refusedAs = (said: Said | undefined) => (said as { refused: string }).refused
  const set = (icon: string | undefined, box_id = Shop) => ({ name: 'set_box_icons', args: { box_id, icons: icon === undefined ? [] : [icon] } })

  it('finds icons by name and title: custom ones first, each where it can be had, the workspace\'s details before a library\'s', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing', '12'])]
    const search = (query: string, limit?: number) => ({ name: 'search_icons', args: { query, ...(limit !== undefined && { limit }) } })
    const said = await inBoth(emptyWorkspace(), events, [search('acme:', 50), search('LION'), search('Postgresql', 50), search('gone'), search('nothing has this'), search('a', 50), search('a')], outside)
    expect(found(said[0]).map(({ name, where, set, author }) => [name, where, set, author])).toEqual([
      ['acme:12', 'workspace', 'Acme symbols', 'Acme Ltd'], ['acme:billing', 'workspace', 'Acme symbols', 'Acme Ltd'], ['acme:gone', 'browser', 'Acme symbols', 'Acme Ltd'],
      ['acme:ledger', 'browser', 'Acme symbols', 'Acme Ltd'], ['acme:safe', 'browser', 'Acme symbols', 'Acme Ltd'],
    ])
    expect(found(said[1]).map((icon) => icon.name).slice(0, 2)).toEqual(['zoo:aws-lion', 'zoo:lion'])
    expect(found(said[2])).toContainEqual({ ...techIcons.find((icon) => icon.name === 'postgresql'), where: 'app' })
    expect(found(said[3]).map(({ name, where }) => [name, where])).toEqual([['acme:gone', 'browser'], ['team:gone', 'space']])
    expect(found(said[4])).toEqual([])
    // By the sets' names, whatever their case: "10 marks", "Acme symbols" and, by prefix after it, "acme Symbols", "Team & friends".
    expect([...new Set(found(said[5]).filter((icon) => icon.name.includes(':')).map((icon) => icon.name.split(':')[0]))]).toEqual(['ten', 'acme', 'zoo', 'team'])
    expect([found(said[5]).length, found(said[6]).length]).toEqual([50, 20])
  })

  it('has the app\'s icons alone where the client has no custom ones, and refuses what is no query', async () => {
    const said = await inBoth(emptyWorkspace(), [...box, importSet(libraries().browser[0]!, ['billing'])], [
      { name: 'search_icons', args: { query: 'acme:billing' } }, set('acme:billing'), set('acme:ledger'),
      { name: 'search_icons', args: { query: ' ' } }, { name: 'search_icons', args: { query: 'a', limit: 0.5 } }, { name: 'search_icons', args: undefined },
    ])
    expect(said[0]).toEqual({ answer: { icons: [] } })
    expect(said[1]).toEqual({ answer: { changed: true } })
    expect(refusedAs(said[2])).toBe('Unknown icon. Use search_icons to find its name.')
    expect(said.slice(3).every((one) => 'refused' in one)).toBe(true)
  })

  it('puts sets in the order of their names as a reader\'s language has it, and says where it does not know it', async () => {
    const named = (names: string[]): { icons: NonNullable<Outside['icons']> } => ({ icons: { browser: names.map((name, i) => ({ prefix: `s${9 - i}`, name, licence: 'MIT', icons: { lion: path } })) } })
    const search = { name: 'search_icons', args: { query: 'lion', limit: 50 } }
    const order = async (names: string[]) => found((await inBoth(emptyWorkspace(), [], [search], named(names)))[0]).filter((icon) => icon.name.includes(':')).map((icon) => icon.set)
    expect(await order(['b', 'B', 'a-b', 'ab', 'a b', '_a', '(a)', '10', '9', 'A', 'a.b', '$', 'z'])).toEqual(['_a', '(a)', '$', '10', '9', 'A', 'a b', 'a-b', 'a.b', 'ab', 'B', 'b', 'z'])
    expect(await order(['Zebra', 'Ämter', 'Beta', 'Élan', 'Eber'])).toEqual(['Ämter', 'Beta', 'Eber', 'Élan', 'Zebra'])
    // Sets named in another script: ICU's order of its letters is not in the core.
    const empty = core.sessions.open() as number
    const asked = coreSaid(await core.sessions.toolLater(empty, 'search_icons', { query: 'lion' }, { at: AT }, clientCounting(measured).measure, outsideClient(named(['日本', 'Иконки', 'a']))))
    core.sessions.free(empty)
    expect(asked).toEqual({ unported: 'the order of icon sets by names the core cannot compare as ICU does' })
  })

  it('puts an icon of the app\'s, one the workspace holds and one of a library on a card, each as one change, and takes it off', async () => {
    const outside = { icons: libraries() }
    const events = [...box, importSet(libraries().browser[0]!, ['billing'])]
    const said = await inBoth(emptyWorkspace(), events, [
      set('postgresql'), set('postgresql'), set('acme:billing'), set('zoo:lion'), set('acme:safe'), set('team:crown'), set(undefined), set('acme:ledger'), { name: 'move_history', args: { action: 'undo' } }, { name: 'read_workspace', args: {} },
    ], outside)
    expect(said.slice(0, 7)).toEqual([true, false, true, true, true, true, true].map((changed) => ({ answer: { changed } })))
    // Both libraries have the set and this browser's alone the icon: the reference asks the space's for it.
    expect(refusedAs(said[7])).toBe('Unknown icon. Use search_icons to find its name.')
  })

  it('sets and imports icons on a view that opening completes', async () => {
    const inside = { name: 'open_view', args: { inside_box_id: Shop } }
    const files = { name: 'import_icons', args: { set: mine, icons: [{ name: 'a', svg: path }] } }
    const said = await inBoth(emptyWorkspace(), box, [
      inside, set('postgresql'), set('nope'), set(undefined), files, { name: 'import_icons', args: { icons: files.args.icons } }, { name: 'search_icons', args: { query: 'postgresql' } },
      // A change made on it keeps the view.
      { name: 'add_box', args: { name: 'Web app', kind: 'container', at: { x: 0, y: 0 } } }, set('postgresql'), files,
    ])
    expect([1, 3, 4].map((n) => said[n])).toEqual([{ answer: { changed: true } }, { answer: { changed: true } }, { answer: { icons: ['mine:a'] } }])
    expect([refusedAs(said[2]), refusedAs(said[5])]).toEqual(['Unknown icon. Use search_icons to find its name.', 'Name the set: give set with its prefix, name and licence.'])
    // The icon it has by then is in already.
    expect(said.slice(8)).toEqual([{ answer: { changed: true } }, { answer: { changed: false } }])
  })

  it('refuses an icon that is none, one that is gone, one of a set nobody has, a box that is none and what is no name', async () => {
    const said = await inBoth(emptyWorkspace(), box, [
      set('nope'), set('acme:nope'), set('acme:gone'), set('nobody:billing'), set('postgresql', 'nobody'), set('constructor'), set('acme:constructor'),
      { name: 'set_box_icons', args: { box_id: Shop, icons: ['a', 'b'] } }, { name: 'set_box_icons', args: { box_id: Shop, icons: ['A'] } }, { name: 'set_box_icons', args: { box_id: Shop } },
    ], { icons: libraries() })
    expect(said.slice(0, 7).map(refusedAs)).toEqual([...Array(4).fill('Unknown icon. Use search_icons to find its name.'), expect.stringContaining('nobody'), ...Array(2).fill('Unknown icon. Use search_icons to find its name.')])
    expect(refusedAs(said[8])).toContain('must match pattern')
  })

  it('takes no icon of a library the workspace has no room or no name for', async () => {
    const crooked = (icons: Record<string, string>, details: Partial<OutsideSet> = {}): Outside => ({ icons: { browser: [{ prefix: 'odd', name: 'Odd', licence: 'MIT', ...details, icons }] } })
    const long = 'n'.repeat(81)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set(`odd:${long}`)], crooked({ [long]: path })))[0])).toBe(`"${long}" is no name of an icon: lower-case letters, digits and hyphens.`)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: '<svg/>' })))[0])).toBe('The icon odd:a is no cleaned SVG.')
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: path }, { name: ' ' })))[0])).toBe('An icon set needs a name.')
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('odd:a')], crooked({ a: path }, { name: `x${'n'.repeat(120)}` })))[0])).toBe(`What the set "x${'n'.repeat(120)}" says of itself is too long.`)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set('aws:a')], crooked({ a: path }, { prefix: 'aws' })))[0])).toBe('The prefix "aws" is that of one of the app\'s own sets.')
    const wide = 'p'.repeat(41)
    expect(refusedAs((await inBoth(emptyWorkspace(), box, [set(`${wide}:a`)], crooked({ a: path }, { prefix: wide })))[0])).toBe(`"${wide}" is no prefix of an icon set: lower-case letters, digits and hyphens.`)
  })

  it('brings icons in by name and as a set of Iconify\'s, with what it left out and why', async () => {
    const files = [{ name: 'b', svg: path }, { name: 'a--b', svg: path }, { name: '7', svg: svg('<circle r="4" fill="red" onclick="x()"/>', 'width="16px" height="16"') }, { name: 'a-b', svg: path }, { name: 'bad', svg: 'words' }]
    const iconify = JSON.stringify({ prefix: 'demo', info: { name: 'Demo', license: { title: 'MIT' }, author: { name: 'Studio' } }, width: 24, icons: { b: { body: '<path d="M0 0h1"/>' }, '7': { body: '<script/>' }, turned: { body: '<path/>', rotate: 1 }, 'Bad Name': {}, none: {} } })
    const said = await inBoth(emptyWorkspace(), box, [
      { name: 'import_icons', args: { set: mine, icons: files } }, { name: 'import_icons', args: { set: mine, icons: files.slice(0, 1) } }, set('mine:7'),
      { name: 'import_icons', args: { iconify } }, { name: 'import_icons', args: { set: { ...mine, author: ' ' }, iconify } }, { name: 'read_workspace', args: {} }, { name: 'move_history', args: { action: 'undo' } },
    ])
    expect(said[0]).toEqual({ answer: { icons: ['mine:7', 'mine:b'], skipped: ['a--b.svg: Another file makes the same name, a-b.', 'a-b.svg: Another file makes the same name, a-b.', 'bad.svg: This is no SVG.'] } })
    expect(said[1]).toEqual({ answer: { changed: false } })
    expect(said[3]).toEqual({ answer: { icons: ['demo:b'], skipped: ['7: Nothing of it can be shown once it is cleaned.', 'turned: It is turned or mirrored, which the import does not take.', 'Bad Name: Its name is not lower-case letters, digits and hyphens.', 'none: It has no picture.'] } })
    expect(said[4]).toEqual({ refused: 'The workspace holds another picture under the name mine:b.' })
  })

  it('refuses a set that is not named, one the workspace holds under other words, one of the app\'s and icons that cannot be cleaned', async () => {
    const one = [{ name: 'a', svg: path }]
    const by = (args: object) => ({ name: 'import_icons', args })
    const said = await inBoth(emptyWorkspace(), [importSet({ ...mine, author: 'Me', icons: { a: path } }, ['a'])], [
      by({ icons: one }), by({ set: mine, icons: one }), by({ set: { ...mine, author: 'Me' }, icons: [{ name: 'a', svg: svg('<path d="M9 9"/>') }] }), by({ set: { ...mine, prefix: 'aws' }, icons: one }),
      by({ set: mine, icons: [{ name: 'a', svg: 'words' }, { name: 'b', svg: svg('') }] }), by({ iconify: 'words' }), by({ iconify: '{"prefix":"A","icons":{}}' }), by({ iconify: '{"prefix":"a","icons":{"a":{"body":"<path/>"}}}' }),
      by({ set: { ...mine, prefix: 'other' }, icons: [{ name: 'n'.repeat(81), svg: path }] }),
      by({}), by({ icons: one, iconify: '{}' }), by({ set: mine, icons: [...one, ...one] }), by({ set: mine, icons: [] }), by({ set: { ...mine, prefix: 'A' }, icons: [{ name: 'B', svg: '' }] }), by({ set: { prefix: 'a' }, icons: one }),
    ])
    expect(said.slice(0, 9).map(refusedAs)).toEqual([
      'Name the set: give set with its prefix, name and licence.', 'The workspace holds another set with the prefix "mine": Mine, Own work, by Me.', 'The workspace holds another picture under the name mine:a.',
      'The prefix "aws" is that of one of the app\'s own sets.', 'No icon could be cleaned. a.svg: This is no SVG. b.svg: Nothing of it can be shown once it is cleaned.',
      'set.json: This is no Iconify set: it has no prefix and no icons.', 'set.json: Its prefix "A" is not lower-case letters, digits and hyphens.', 'Name the set: give set with its prefix, name and licence.',
      `"${'n'.repeat(81)}" is no name of an icon: lower-case letters, digits and hyphens.`,
    ])
    expect(refusedAs(said[9])).toContain('Give icons or iconify, one of them.')
    expect(refusedAs(said[10])).toContain('Give icons or iconify, one of them.')
    expect(refusedAs(said[11])).toContain('Use each name once.')
    expect(said.slice(12).every((one) => 'refused' in one)).toBe(true)
  })

  it('keeps to the room there is: 32 KB an icon, 256 KB a call, 2 MB a workspace', async () => {
    // As wide as an icon may be to the byte, and one more.
    const shell = svg('<path d=""/>').length
    const drawn = (length: number, seed = 'M') => svg(`<path d="${seed}${'1'.repeat(length - shell - seed.length)}"/>`)
    const by = (icons: { name: string; svg: string }[], prefix = 'mine') => ({ name: 'import_icons', args: { set: { ...mine, prefix }, icons } })
    const many = (count: number, seed: string) => Array.from({ length: count }, (_, i) => ({ name: `i${i}`, svg: drawn(32 * 1024, seed) }))
    const said = await inBoth(emptyWorkspace(), box, [
      by([{ name: 'most', svg: drawn(32 * 1024) }]), by([{ name: 'more', svg: drawn(32 * 1024 + 1) }]), by(many(9, 'M')), by([{ name: 'a', svg: `<svg viewBox="0 0 1 1">${'\u{1f600}'.repeat(131_000)}<path/></svg>` }]),
      ...Array.from({ length: 8 }, (_, i) => by(many(8, 'M'), `set${i}`)),
    ])
    expect(said[0]).toEqual({ answer: { icons: ['mine:most'] } })
    expect(said[1]).toEqual({ refused: 'No icon could be cleaned. more.svg: It is larger than 32 KB once cleaned.' })
    expect(refusedAs(said[2])).toContain('Send at most 256 KB of icons a call.')
    expect(said[3]).toEqual({ answer: { icons: ['mine:a'] } })
    // 32 KB held and 7 times 256 KB: the eighth is too much.
    expect(said.slice(4).map((one) => ('refused' in one ? one.refused : 'came'))).toEqual([...Array(7).fill('came'), 'The icons of the workspace would be larger than 2 MB together.'])
  })

  it('says what of a set of Iconify\'s it cannot read as JavaScript does, and of a picture nested as deep as no editor nests', () => {
    const unread = (iconify: string) => coreUnported(emptyWorkspace(), 'import_icons', { iconify })
    const icons = '"icons":{"a":{"body":"<path/>"}}'
    expect(unread(`{"prefix":"a","width":1e999,${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(unread(`{"prefix":"a","info":{"name":"\\ud800"},${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(unread(`{"prefix":"a","x":${'['.repeat(200)}${']'.repeat(200)},${icons}}`)).toBe('a set of icons that says a number or a text the core cannot read as JavaScript does')
    expect(coreUnported(emptyWorkspace(), 'import_icons', { set: mine, icons: [{ name: 'a', svg: svg(`${'<g>'.repeat(2000)}<path/>`) }] })).toBe('a picture whose elements stand more than 500 deep in each other')
  })

  it('wants the app\'s icons once and keeps them for every session, and a library\'s sets and one picture only where it needs them', () => {
    const handle = core.sessions.open({ history: historyOf(emptyWorkspace(), box) }) as number
    const asked = (name: string, args: unknown, options: ToolOptions = {}) => core.sessions.tool(handle, name, args, { at: AT, ...options })
    const appIcons = [{ name: 'lion', title: 'Lion', set: 'brands', licence: 'MIT' }]
    const iconSets = [{ place: 'browser' as const, sets: [{ prefix: 'zoo', name: 'Zoo', licence: 'MIT', names: ['lion'] }] }]
    try {
      const before = core.sessions.state(handle).length
      const wants = asked('search_icons', { query: 'lion' })
      // Another test may have given the app's icons already: then only the sets are wanted.
      expect([[{ want: 'appIcons' }, { want: 'iconSets' }], [{ want: 'iconSets' }]]).toContainEqual((wants as { wants: unknown }).wants)
      expect(asked('search_icons', { query: 'lion' }, { appIcons, iconSets })).toEqual({ answer: { icons: [{ name: 'zoo:lion', title: 'lion', where: 'browser', set: 'Zoo', licence: 'MIT' }, { ...appIcons[0], where: 'app' }] } })
      expect(asked('search_icons', { query: 'lion' }, { iconSets: null })).toEqual({ answer: { icons: [{ ...appIcons[0], where: 'app' }] } })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] })).toEqual({ wants: [{ want: 'iconSets' }] })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets })).toEqual({ wants: [{ want: 'iconPicture', place: 'browser', prefix: 'zoo', name: 'lion' }] })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:tiger'] }, { iconSets })).toEqual({ refused: 'Unknown icon. Use search_icons to find its name.' })
      expect(asked('set_box_icons', { box_id: 'nobody', icons: ['zoo:lion'] })).toHaveProperty('refused')
      expect(core.sessions.state(handle).length).toBe(before)
      expect(asked('set_box_icons', { box_id: Shop, icons: ['lion'] })).toEqual({ answer: { changed: true } })
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets, iconPictures: { 'zoo:lion': null } })).toHaveProperty('refused')
      expect(asked('set_box_icons', { box_id: Shop, icons: ['zoo:lion'] }, { iconSets, iconPictures: { 'zoo:lion': path } })).toEqual({ answer: { changed: true } })
    } finally {
      core.sessions.free(handle)
    }
  })
})

// Slice 4d: a Docker Compose file against the containers of a box (J100).

/**
 * The fewest seeded files the core answers or refuses as the reference does, the fewest it answers, and
 * a ceiling for what it leaves of the 10,000 written as people write them: measured on 2026-12-22
 * 12,975 of 20,000, 9413 and 427. The rest are files broken or odd on purpose.
 */
const COMPOSE_FILES = 12_850
const COMPOSE_ANSWERED = 9_300
const COMPOSE_LEFT = 440

/** A software system with containers that a file's services may be, and one of another kind. */
const composed = () => {
  const inside = (id: string, name: string, technology?: string, kind = 'container') => ({ id, kind, name, parent: 'shop', ...(technology !== undefined && { technology }) })
  return handMade([
    { id: 'shop', kind: 'softwareSystem', name: 'Shop' }, inside('web', 'Web', 'build: ./web'), inside('api', 'api', 'acme/shop-api:1.3'), inside('order', 'Order API', 'Vue 3'), inside('ride', 'Ride API', 'postgres:16'),
    inside('mail', 'Mail Sender', 'acme/mailer:2'), inside('cache', 'cache'), inside('spa', 'Single-page app', 'Vue 3'), inside('odd', '12', ' Redis '), inside('part', 'db', 'postgres:16', 'component'), { id: 'empty', kind: 'softwareSystem', name: 'Empty' },
  ] as Workspace['model']['objects'])
}
const REAL_FILES = ['compose.yaml', 'apps/web/src/tutorials/c4/compose.yaml'].map((file) => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8'))

describe('the session in the core against sessionEditor, slice 4d: Compose files (#119)', () => {
  it('compares seeded Compose files with a system\'s containers as the reference does, or says that it cannot read them', async () => {
    const random = seeded(1201)
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(startHistory(composed()), client.measure)
    const count = { answered: 0, refused: 0, left: 0, leftOfPlain: 0 }
    const words = new Map<string, number>()
    try {
      for (let file = 0; file < 20_000; file++) {
        const odd = file % 2 === 0
        const args = { box_id: random() < 0.95 ? 'shop' : 'empty', text: composeText(random, !odd) || '#' }
        const ours = coreSaid(core.sessions.tool(handle, 'compare_with_compose', args, { at: AT }))
        if ('unported' in ours) {
          count.left++
          if (!odd) count.leftOfPlain++
          continue
        }
        const theirs = await reference.call('compare_with_compose', args)
        if (canonical(ours) !== canonical(theirs)) expect.fail(`file ${file}: ${firstDifference(ours, theirs)}\n${args.text}`)
        if ('answer' in ours) count.answered++
        else {
          count.refused++
          const said = ours.refused.replace(/^Line \d+: /, '').replace(/The service [^]*? (is|depends)/, 'The service … $1').replace(/on [^]*, which/, 'on …, which')
          words.set(said, (words.get(said) ?? 0) + 1)
        }
      }
    } finally {
      core.sessions.free(handle)
    }
    console.log(`session compose: ${JSON.stringify(count)}; refused: ${JSON.stringify(Object.fromEntries(words))}`)
    expect(count.answered).toBeGreaterThan(COMPOSE_ANSWERED)
    expect(count.answered + count.refused).toBeGreaterThan(COMPOSE_FILES)
    // Of the files written as people write them the core leaves few.
    expect(count.leftOfPlain).toBeLessThan(COMPOSE_LEFT)
    expect([...words.keys()].sort()).toEqual(['"services" is a map of services', 'A Compose file has "services": none was found', 'A Compose file is a map with "services"', 'A service has no name', 'The service … depends on …, which the file does not have', 'The service … is no map', 'The service … is there twice'])
  }, 600_000)
})

describe('compare_with_compose by hand, with its refusals (#119)', () => {
  const compare = (text: unknown, box_id = 'shop') => ({ name: 'compare_with_compose', args: { box_id, text } })
  const refusedAs = (said: Said | undefined) => (said as { refused: string }).refused
  const file = `name: shop
services:
  web:
    build: ./web
    depends_on: [api]
  api:
    image: ghcr.io/acme/shop-api:1.4@sha256:0123456789abcdef
    labels:
      org.opencontainers.image.description: Serves the shop
    links:
      - "cache:redis"
  db:
    image: docker.io/library/postgres:16
    volumes:
      - data:/var/lib/postgresql/data
  cache:
    image: redis:latest
    labels:
      - com.drillgram.description=Keeps sessions
volumes:
  data: {}
`

  it('lists services missing from the model, containers the file does not have, and differing images', async () => {
    const said = await inBoth(composed(), [], [compare(file), compare(file, 'empty')])
    expect(said[0]).toEqual({ answer: { box_id: 'shop', differences: [
      { kind: 'differing', box: 'api', name: 'api', model: 'acme/shop-api:1.3', file: 'acme/shop-api:1.4' }, { kind: 'missing', service: 'db', technology: 'postgres:16' }, { kind: 'differing', box: 'cache', name: 'cache', file: 'redis' },
      { kind: 'extra', box: 'ride', name: 'Ride API', technology: 'postgres:16' }, { kind: 'extra', box: 'mail', name: 'Mail Sender', technology: 'acme/mailer:2' },
    ] } })
    expect((said[1] as Answered).answer['differences']).toHaveLength(4)
  })

  it('reads the Compose files of this repository, and what an anchor, a merge key and a block text give', async () => {
    const merged = 'x-base: &base\n  image: node:22\n  labels: &labels\n    com.drillgram.description: Shared\nservices:\n  worker:\n    <<: *base\n    command: |\n      run: it\n\n        # and that\n  api:\n    labels: *labels\n    <<: [*base]\n    image: acme/shop-api:1.3\n'
    const said = await inBoth(composed(), [], [...REAL_FILES.map((text) => compare(text)), compare(merged)])
    expect(said.map((one) => 'answer' in one)).toEqual([true, true, true])
    expect((said[2] as Answered).answer['differences']).toContainEqual({ kind: 'missing', service: 'worker', technology: 'node:22', description: 'Shared' })
  })

  it('names the first unknown service in the order JavaScript has the keys of a map, numbers first', async () => {
    const said = await inBoth(composed(), [], [compare('services:\n  web:\n    depends_on:\n      queue: {}\n      12: {}\n      7: {}\n'), compare('services:\n  web:\n    depends_on: [queue, 12, 7]\n')])
    expect(said.map(refusedAs)).toEqual(['Line 2: The service web depends on 7, which the file does not have', 'Line 2: The service web depends on queue, which the file does not have'])
  })

  it('takes this machine\'s registry off an image, as one with a dot or a port, and no folder', async () => {
    const images = ['localhost/acme/a:1', 'localhost:5000/b', 'ghcr.io/c', 'acme/d', 'localhosts/e']
    const said = await inBoth(composed(), [], [compare(`services:\n${images.map((image, at) => `  s${at}:\n    image: ${image}\n`).join('')}`, 'empty')])
    const missing = (said[0] as { answer: { differences: { technology: string }[] } }).answer.differences
    expect(missing.map((one) => one.technology)).toEqual(['acme/a:1', 'b', 'c', 'acme/d', 'localhosts/e'])
  })

  it('refuses what is no Compose file, naming the line, a box that is none and what is no text', async () => {
    const said = await inBoth(composed(), [], [
      compare('# nothing\n'), compare('\n- a\n'), compare('words'), compare('version: "3"\n'), compare('services:\n  - web\n'), compare('services:\n  web: nginx\n'), compare('services:\n  true:\n'),
      compare('services:\n  web:\n  api:\n  web:\n'), compare('services:\n  web:\n    depends_on: [db]\n'), compare(file, 'nobody'), compare(''), compare(5), { name: 'compare_with_compose', args: {} },
    ])
    expect(said.slice(0, 10).map(refusedAs)).toEqual([
      'Line 1: A Compose file is a map with "services"', 'Line 2: A Compose file is a map with "services"', 'Line 1: A Compose file is a map with "services"', 'Line 1: A Compose file has "services": none was found', 'Line 2: "services" is a map of services',
      'Line 2: The service web is no map', 'Line 2: A service has no name', 'Line 4: The service web is there twice', 'Line 2: The service web depends on db, which the file does not have', 'Unknown box: nobody.',
    ])
    expect(said.slice(10).every((one) => 'refused' in one)).toBe(true)
  })

  it('reads the lines people write in Compose files, and names the few it leaves', async () => {
    const lines = [
      'A: "a\\nb"', '- 8080:80', '- "8080:80"', '- ${HOME}/x:/y:ro', '- A=${B:-c}', '- --port=80', '- a=b # said', 'A: ${B:-c}', 'A: ${B:?must be set}', 'A: http://a:80/x?y=1#z', "A: 'it''s'", 'A: a, b', 'A: [a, b]', 'A: {a: b}',
      'A: ["CMD", "curl -f http://x || exit 1"]', 'A: ["CMD-SHELL", "pg_isready -U $${U}"]', 'A: ~', 'A: postgres://u:p@h/d', 'A: --port=80 --x', 'A: 0755', 'A: 2024-01-01', 'A: x  y', 'A: /x/[a-z]*', 'A: Host(`x.y`) && P("a")', 'A: 50%', 'A: <x>',
      'A: |\n        a: b\n        # c', 'A: >-\n        a\n        b', 'A:\n        - a\n        - b: c\n          d: e',
    ]
    const leaves = ['A: !reset null', '- a\n        b', 'A: *', 'A: @x', 'A: %x', 'A: a: b']
    const text = (line: string) => `services:\n  a:\n    image: x:1\n    foo:\n      ${line}\n`
    const left = (line: string) => !coreUnported(composed(), 'compare_with_compose', { box_id: 'shop', text: text(line) }).startsWith('not unported')
    expect(lines.filter(left)).toEqual([])
    const said = await inBoth(composed(), [], lines.map((line) => compare(text(line))))
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(leaves.filter(left)).toEqual(leaves)
  })

  it('says what of YAML it does not read, and guesses nothing', () => {
    const left = (text: string) => coreUnported(composed(), 'compare_with_compose', { box_id: 'shop', text })
    for (const text of ['services:\n  web:\n    image: a\n      b\n', 'services: {web: {image: a},\n}\n', 'services:\n  web:\n    image: !x a\n', 'services:\n\tweb:\n', 'services:\n  web:\n    <<: *nobody\n', 'services: [a', 'a: b: c\n', 'services:\n   web:\n  api:\n', '%YAML 1.2\n---\nservices:\n', 'services:\n  web:\n    image: |\n      nginx\n', 'services:\n  web:\n    command: |\n          \n      run\n']) {
      expect(left(text), JSON.stringify(text)).toMatch(/^a Compose file with .+, which the core does not read: line \d+$/)
    }
  })
})

describe('SysML v2 text brought onto a view (J141, J150, #119)', () => {
  // The reader of the reference here is the app's own for a session with no page (`inPlaceReaders`
  // of session/readers.ts); the cards a text places nowhere are arranged by the engine in both.
  const texts = sysmlTexts().filter((text) => text.length < 6000)
  const pieces = piecesOf(texts.slice(0, 400).map((text) => ({ text, kerml: false })))

  const texted = (random: () => number) => {
    const text = pick(random, texts)
    const roll = random()
    if (roll < 0.08) return brokenText(random, { text, kerml: false }, pieces).text
    if (roll < 0.16) return text
    return placedText(random, text, roll < 0.4 ? 1 : 0)
  }
  const imports: FamilyOf = (random, ws, open) => {
    const { all, box, boxes } = around(random, ws, open)
    const roll = random()
    if (roll < 0.5) {
      if (random() < 0.8) return { name: 'import_sysml', args: { text: texted(random) } }
      const names = ['a.sysml', 'B.sysml', 'src/b.sysml', '😀.sysml']
      const files = Array.from({ length: 1 + Math.floor(random() * 3) }, (_, n) => ({ name: names[n]!, text: random() < 0.6 ? texted(random) : pick(random, pieces) }))
      return { name: 'import_sysml', args: { files } }
    }
    if (roll < 0.62) return { name: 'open_view', args: random() < 0.6 && all.length > 0 ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.7) return { name: 'add_box', args: { name: 'Beside', kind: pick(random, ['box', 'container', 'person']), at: { x: 20 * Math.floor(random() * 60), y: 20 * Math.floor(random() * 40) } } }
    if (roll < 0.76) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.8) return { name: 'edit_box', args: { box_id: box(), name: pick(random, ['Engine', 'Renamed']) } }
    if (roll < 0.9) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes. */
  const importArguments: FamilyOf = (random) => {
    const odd = [undefined, null, '', ' ', 5, [], {}, 'part a;', 'part a', '😀', [{ name: 'a.sysml', text: 'part a;' }], [{ name: 'a.sysml', text: 'part a;' }, { name: 'a.sysml', text: '' }], [{ name: '', text: '' }], [{ name: 'x'.repeat(501), text: '' }], [{ text: 'part a;' }], [{ name: 'a' }], [{ name: 'b.sysml', text: 'part b' }, { name: 'a.sysml', text: 'part a;' }], [{ name: 'a.sysml', text: '', more: 1 }], ['part a;'], 'x'.repeat(2_000_001)]
    const args: Record<string, unknown> = {}
    for (const key of ['text', 'files', 'extra']) if (random() < 0.6) args[key] = pick(random, odd)
    return { name: 'import_sysml', args: random() < 0.03 ? undefined : args }
  }

  const IMPORTS = { ontoNothing: imports, ontoCorpus: imports, ontoViews: imports, importArguments } satisfies Record<string, FamilyOf>
  type Imports = keyof typeof IMPORTS
  /**
   * Every call of the four families is compared (3000 each) since the engine is in the core. Of what the
   * imports did, about four fifths of what was measured on 2026-12-22 (3354 imports made 12051 boxes, 8669 of
   * them in others, and kept 4840 members as text), and half of the 629 times the engine was asked, which a
   * new text of the model's tests moves most: never lowered.
   */
  const IMPORT_FLOORS: Record<Imports, number> = { ontoNothing: 2980, ontoCorpus: 2980, ontoViews: 2980, importArguments: 2980 }
  const DID_FLOORS = { imports: 2700, boxes: 9600, nested: 6900, kept: 3850, arranged: 310 }
  it('runs seeded sequences that import SysML texts and folders of them, among other changes, as the reference does', async () => {
    const did = { boxes: 0, imports: 0, kept: 0, nested: 0, arranged: -arranged.asked }
    const bases = { ontoNothing: [{ file: 'nothing', base: emptyWorkspace(), events: [] }], ontoViews: importedViews(seeded(141)).map((base, at): Chain => ({ file: `imported ${at}`, base, events: [] })) }
    const { compared, answered, unported, report } = await runFamilies(IMPORTS, 141, 1200, {}, {
      bases,
      saw: (name, answer) => {
        if (name !== 'import_sysml') return
        const boxes = answer['boxes'] as { parent?: string }[]
        did.imports++
        did.boxes += boxes.length
        did.nested += boxes.filter((one) => one.parent !== undefined).length
        did.kept += answer['kept'] as number
      },
    })
    did.arranged += arranged.asked
    console.log(`session imports of SysML: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session imports of SysML answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(IMPORT_FLOORS)) expect(compared.get(family as Imports), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what as keyof typeof did], what).toBeGreaterThan(floor)
    expect(Object.fromEntries(unported), 'texts not brought').toEqual({})
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 600_000)

  const layout = (views: Record<string, [string, number, number, number, number][]>) =>
    `\n${sysmlLayoutText(Object.entries(views).map(([view, boxes]) => ({ view, boxes: boxes.map(([element, x, y, width, height]) => ({ element, x, y, width, height })) })))}\n`
  const positionsOf = (state: Workspace, view: string = ROOT_VIEW_ID) => state.views.find((one) => one.id === view)!.positions

  it('brings a text onto an empty view and one with cards: each box as large as it needs, right of what is there, on the first free place', async () => {
    const one = 'part def Engine {\n    part piston : Piston[4];\n    attribute mass : Real;\n}\n'
    const two = 'package Car {\n    part engine;\n    part seat;\n}\npart wheel;\n' + layout({ Overview: [['Car', 0, 0, 200, 100], ['wheel', 300, 20, 10, 10]], Car: [['Car::engine', 5, 5, 160, 80], ['Car::seat', 5, 400, 160, 80]] })
    const close = 'part a;\npart b;\npart c;\n' + layout({ Overview: [['a', 0, 0, 100, 60], ['b', 60, 10, 100, 60], ['c', 10, 50, 100, 60]] })
    await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: one } },
      { name: 'read_diagram', args: {} },
      { name: 'import_sysml', args: { text: two } },
      { name: 'import_sysml', args: { text: close } },
      { name: 'import_sysml', args: { text: two } },
      { name: 'read_diagram', args: {} },
      { name: 'move_history', args: { action: 'undo' } },
      { name: 'import_sysml', args: { text: one } },
      { name: 'read_workspace', args: {} },
      { name: 'read_history', args: {} },
    ])
    // A card far below on the right pushes the block down to the first free place.
    await inBoth(emptyWorkspace(), [
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'A', at: { x: 0, y: 500 } } as WorkspaceEvent,
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'B', at: { x: 300, y: -40 } } as WorkspaceEvent,
      { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'C', at: { x: 160, y: 80 } } as WorkspaceEvent,
    ], [{ name: 'import_sysml', args: { text: close } }, { name: 'import_sysml', args: { text: two } }, { name: 'read_diagram', args: {} }])
  })

  it('puts the one box the layout leaves out beside the placed ones, level with the highest, and makes a card as tall as its ports need', async () => {
    const ports = (n: number) => `part def Hub {\n${Array.from({ length: n }, (_, at) => `    ${at % 2 === 0 ? 'in' : 'out'} port p${at} : Plug;\n`).join('')}}\nport def Plug;\n`
    await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: `part a;\npart b;\npart c;${layout({ Overview: [['a', 10, 300, 100, 60], ['c', 400, 220, 500, 60]] })}` } },
      ...[1, 2, 3, 8, 9].map((n) => ({ name: 'import_sysml', args: { text: ports(n) + layout({ Overview: [['Hub', 0, 0, 100, 60]], Hub: [['Hub::p0', -20, 30, 24, 24]] }) } })),
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: {} },
    ])
  })

  it('brings the views of a text with the boxes they expose placed, and the text itself, which a second text finds names in', async () => {
    const car = 'package Car {\n    metadata def Safety { attribute isMandatory : Boolean; }\n    part engine { @Safety { isMandatory = true; } }\n    part seat;\n    view safe {\n        expose Car::*;\n        filter @Safety;\n    }\n}\n' + layout({ Overview: [['Car', 0, 0, 200, 100]], Car: [['Car::engine', 0, 0, 160, 80], ['Car::seat', 300, 0, 160, 80], ['Car::Safety', 600, 0, 160, 80]], 'Car::safe': [['Car::engine', 40, 40, 200, 90]] })
    const more = 'package More {\n    part radio { @Car::Safety { isMandatory = false; } }\n    view all {\n        expose More::*;\n        filter @Car::Safety;\n    }\n}\n'
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { text: car } }, { name: 'import_sysml', args: { text: more } }, { name: 'read_workspace', args: {} }, { name: 'read_diagram', args: {} }])
    expect(answerOf(said[0])['boxes']).toEqual(expect.arrayContaining([expect.objectContaining({ name: 'engine', metaclass: 'PartUsage' })]))
  })

  it('brings a text written by the export with what the diagram draws beyond SysML: kinds, frames, shapes and their sizes', async () => {
    const drawn = sysmlTexts().filter((text) => /metadata DiagramBox/.test(text) && text.length < 6000)
    expect(drawn.length).toBeGreaterThan(20)
    let brought = 0
    for (const text of drawn.slice(0, 60)) {
      const placed = placedText(seeded(7), text)
      brought++
      await inBoth(emptyWorkspace(), shop, [{ name: 'import_sysml', args: { text: placed } }, { name: 'read_diagram', args: {} }])
    }
    expect(brought).toBeGreaterThan(20)
  })

  it('brings a text on its own that grows round its middle, and as many characters as the tool takes however many bytes they are', async () => {
    const drawn = (shape: string) => `part a;\npart words;\npart c;\npackage DiagramLayouts {\n    metadata def DiagramLayout;\n    metadata DiagramBox { element = "words"; id = "words"; kind = "box"; description = "${'What a box says of itself. '.repeat(20)}"; ${shape} }\n    metadata DiagramLayout { viewName = "Overview"; boxes = (("a", 0, 0, 200, 100), ("words", 500, 300, 2, 2), ("c", 1000, 600, 200, 100)); }\n}\n`
    const at = async (shape: string) => {
      const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { text: drawn(shape) } }, { name: 'read_diagram', args: {} }])
      return (answerOf(said[1])['positions'] as Record<string, { x: number; y: number }>)['words']!
    }
    const [card, words] = [await at(''), await at('shape = "text";')]
    // As wide as every card is, so it moves up alone, by half of what it grew.
    expect([words.x, words.y < card.y], JSON.stringify([card, words])).toEqual([card.x, true])
    const long = `part a; //${'😀'.repeat(600_000)}`
    const said = await inBoth(emptyWorkspace(), [], [{ name: 'import_sysml', args: { files: [{ name: 'a.sysml', text: long }] } }])
    expect(said[0]).toHaveProperty('answer')
  })

  it('refuses in the reference\'s words and order, and brings nothing', async () => {
    const file = (name: string, text = '') => ({ name, text })
    const both = 'Input validation error: Invalid arguments for tool import_sysml: '
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'import_sysml', args: {} },
      { name: 'import_sysml', args: { text: 'part a;', files: [file('a')] } },
      { name: 'import_sysml', args: { text: '' } },
      { name: 'import_sysml', args: { text: 'x'.repeat(2_000_001) } },
      { name: 'import_sysml', args: { files: [] } },
      { name: 'import_sysml', args: { files: [file('')] } },
      { name: 'import_sysml', args: { files: [file('a', 'x'.repeat(1_000_001)), file('b', '😀'.repeat(500_000))] } },
      { name: 'import_sysml', args: { files: [file('a'), file('b'), file('a')] } },
      { name: 'import_sysml', args: { files: Array.from({ length: 2001 }, (_, n) => file(`f${n}`)) } },
      { name: 'import_sysml', args: { text: 'part a' } },
      { name: 'import_sysml', args: { text: 'package P {\n  part 😀;\n}' } },
      { name: 'import_sysml', args: { files: [file('b.sysml', 'part b;'), file('a.sysml', 'part a;\npart ;;')] } },
      { name: 'import_sysml', args: { files: [file('b.sysml', '}'), file('a.sysml', 'package P {')] } },
      { name: 'import_sysml', args: { text: ' ' } },
      { name: 'import_sysml', args: { text: 'import A::*;' } },
      { name: 'import_sysml', args: { files: [file('a.sysml')] } },
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: `${both}Supply either text or files.` })
    expect(said[1]).toEqual({ refused: `${both}Supply either text or files.` })
    expect(said[6]).toEqual({ refused: `${both}The files hold more than 2,000,000 characters together.` })
  })

  it('brings a text onto a view that opening completes', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: 'part car { part engine; }' } },
      { name: 'add_box', args: { name: 'Driver', at: { x: 600, y: 40 } } },
      (before) => ({ name: 'add_relationship', args: { from: answerOf(before[1])['id'], to: 'car', label: 'drives' } }),
      { name: 'import_sysml', args: { text: 'part wheel;' } },
      // The driver comes onto the view inside the car as it is opened.
      { name: 'open_view', args: { inside_box_id: 'car' } },
      { name: 'import_sysml', args: { text: 'part piston;' } },
      { name: 'import_sysml', args: { text: 'part a;\npart b;' } },
      { name: 'import_sysml', args: { text: 'part piston' } },
      { name: 'add_box', args: { name: 'Beside', at: { x: 0, y: 0 } } },
      { name: 'import_sysml', args: { text: 'part piston;' } },
      { name: 'read_history', args: {} },
    ])
    for (const n of [3, 5, 6]) expect(said[n]).toHaveProperty('answer')
    expect(said[7]).toMatchObject({ refused: expect.stringMatching(/^Line 1, column 12: /) })
  })

  it('brings boxes in boxes, each on the view inside the one around it, however deep', async () => {
    await inBoth(emptyWorkspace(), [], [120, 40].map((deep) => ({ name: 'import_sysml', args: { text: `${'part a { '.repeat(deep)}part b;${' }'.repeat(deep)}` } })))
  })

  it('arranges the cards of a view that a text places nowhere: on the open view, inside a box, on a view, with lines between what is in them, and beside those it places', async () => {
    const text = (said: string) => ({ name: 'import_sysml', args: { text: said } })
    const hub = (names: readonly string[]) => `part def Hub { ${names.map((name) => `port ${name} : Plug;`).join(' ')} }`
    const said = await inBoth(emptyWorkspace(), shop, [
      text('part a;\npart b;'),
      { name: 'move_history', args: { action: 'undo' } },
      text('package P { part a; part b; part c; }'),
      text('part a { part b; }\npart c;\nview v { expose a; expose a::b; expose c; }'),
      // Lines between parts of the cards are lines between the cards, each pair once.
      text('part a { part x; part y; }\npart b { part z; }\npart c;\nconnection : A connect a::x to b::z;\nconnection : B connect a::y to b;\nconnection : C connect b to a;\nconnect c to c;'),
      // Lines only between what is in them, which bring the third card before the second.
      text('part a { part x; }\npart b;\npart c { part y { part z; } }\nconnect a.x to c.y.z;'),
      // Some with a place, the rest beside them.
      text(`part a;\npart b;\npart c;\npart d;\nconnect c to d;${layout({ Overview: [['a', 0, 40, 200, 100], ['b', 300, 0, 600, 300]] })}`),
      // Room for the names of ports, the longest of them; a name of one port or none.
      text(`${hub(['a', 'theVeryLongNameOfAPortThatNeedsItsRoom', 'b'])}\n${hub(['c']).replace('Hub', 'Small')}\nport def Plug;\npart hub : Hub;`),
      { name: 'read_diagram', args: {} },
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    // On the grid of the places the engine gives: none lies on another.
    const places = Object.entries(answerOf(said[8])['positions'] as Record<string, { x: number; y: number }>)
    expect(new Set(places.map(([, at]) => `${at.x} ${at.y}`)).size).toBe(places.length)
  })

  it('arranges ports alone at the top of a text as cards, with the lines between them and what these say', async () => {
    for (const text of [
      'port one;\nport two;\nport three;\ninterface : Plug connect one to two;\nflow of Fuel from two to three;\nconnect one to three;\nconnect three to one;\nport def Plug;',
      'port one;\nport two;',
      'port one;\nport two;\nport three;\nport four;\nport five;\nconnection takesTheOrdersOfTheShop connect one to five;',
      'port four;',
    ]) {
      for (const before of [[], shop]) {
        const said = await inBoth(emptyWorkspace(), before, [{ name: 'import_sysml', args: { text } }, { name: 'read_diagram', args: {} }])
        expect(said.filter((one) => !('answer' in one)), text).toEqual([])
      }
    }
  })

  it('asks for the widths of names no font of the core draws before it arranges, and brings the text once', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: "part 'Ωμέγα';\npart 'Иконки' { part 'Чай' { attribute 'Ω' : Real; } part b; }\nconnect 'Ωμέγα' to 'Иконки';" } },
      { name: 'read_history', args: {} },
    ])
    expect(answerOf(said[1])['total']).toBe(1)
  })
})

describe('arrange_diagram, with the layout engine linked into the core (#119)', () => {
  /** As many cards as are arranged at once here: the engine takes seconds for some thirty, in both. */
  const FEW = 14
  /** What the open view had that Arrange has a rule for, at the last arrange asked. */
  let ruled: string[] = []
  const seen: Record<string, number> = {}

  /** The open view arranged, whole or some of it; other views opened, cards moved, framed and stuck, and changes undone between. */
  const arranges: FamilyOf = (random, ws, open, _length, reference) => {
    const { view, cards, all, box, boxes } = around(random, ws, open)
    const roll = random()
    const inside = random() < 0.6 && cards.length > 0
    if (roll < 0.2 || (cards.length < 2 && roll < 0.6)) {
      // The view there is most to say of, now and then: the sessions open on the Overview.
      if (random() < 0.5) return { name: 'open_view', args: { view_id: [...ws.views].sort((a, b) => ruledIn(ws, b).length - ruledIn(ws, a).length)[0]!.id } }
      return { name: 'open_view', args: inside ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    }
    if (roll < 0.74) {
      const args: Record<string, unknown> = {}
      if (random() < 0.3) args['short_paths'] = random() < 0.6
      if (cards.length > FEW || random() < 0.35) args['box_ids'] = random() < 0.9 ? someOf(random, cards, FEW - 2) : [...someOf(random, cards), 'nobody']
      ruled = [...ruledIn(ws, view), ...(args['box_ids'] ? ['a selection'] : []), ...((args['short_paths'] ?? reference.outside.shortPaths) === true ? ['short lines'] : []), ...(reference.lens.hidden.length + reference.lens.focus.length > 0 ? ['a lens'] : [])]
      return { name: 'arrange_diagram', args }
    }
    if (roll < 0.8) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.84) return { name: 'group_boxes', args: { box_ids: boxes(), name: 'Frame' } }
    if (roll < 0.87) return { name: 'add_port', args: { box_id: view.scope !== undefined && random() < 0.4 ? view.scope : box(), name: 'port' } }
    if (roll < 0.9) return { name: 'add_box', args: { name: 'Note', kind: 'box', shape: random() < 0.6 ? 'stickyNote' : 'cylinder', description: 'Ask', at: placeOf(random) } }
    if (roll < 0.92) return { name: 'place_box', args: { box_id: pick(random, all.length > 0 ? all : ['nobody']), at: placeOf(random) } }
    if (roll < 0.95) {
      const tags = (ws.tags ?? []).flatMap((group) => group.tags.map((tag) => tag.id))
      return { set: { lens: { focus: [], hidden: tags.filter(() => random() < 0.3) }, notesHidden: random() < 0.4, locked: random() < 0.4 } }
    }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes, on every kind of view. */
  const arrangeArguments: FamilyOf = (random, ws, open) => {
    const { cards } = around(random, ws, open)
    if (random() < 0.2) return { name: 'open_view', args: { view_id: pick(random, ws.views).id } }
    const few = cards.slice(0, 5)
    const one = few[0] ?? 'nobody'
    const odd = [undefined, null, [], [''], ['nobody'], ['nobody', 'nobody'], few.slice(0, 1), [one, one], [one, 'nobody'], 'a', 5, true, {}, few, [...few, 5]]
    const args: Record<string, unknown> = {}
    if (cards.length > 8 || random() < 0.8) args['box_ids'] = pick(random, cards.length > 8 ? odd.slice(1) : odd)
    if (random() < 0.5) args['short_paths'] = pick(random, [undefined, null, true, false, 0, 'yes', [], {}])
    if (random() < 0.1) args['extra'] = 1
    return { name: 'arrange_diagram', args: random() < 0.03 && cards.length <= 8 ? undefined : args }
  }

  const ARRANGES = { flat: arranges, framed: arranges, nested: arranges, corpus: arranges, sysmlTexts: arranges, stories: arranges, arrangeArguments } satisfies Record<string, FamilyOf>
  type Arranges = keyof typeof ARRANGES
  /**
   * Below what was measured on 2026-12-22: 1930 to 2000 calls a family, none left out. Of what the arranged
   * views had in them, half: 4059 arranges, 1528 with notes, 1703 with notes stuck to a box, 1436 with short
   * lines, 477 of a frame and its neighbours, 128 with the box around, 1130 of a selection, 248 with parts in
   * parts, 162 with parts in those, 1162 with frames, 345 with frames in frames, 266 with lanes, 100 with a
   * frame that holds nothing, 23 of a flow, 34 of an interaction. Never lowered.
   */
  const ARRANGE_FLOORS: Record<Arranges, number> = { flat: 1850, framed: 1850, nested: 1850, corpus: 1850, sysmlTexts: 1850, stories: 1850, arrangeArguments: 1950 }
  const RULE_FLOORS: Record<string, number> = {
    'notes': 760, 'stuck': 850, 'short lines': 720, 'a frame and neighbours': 240, 'the box around': 64, 'a selection': 560, 'parts in parts': 120, 'parts in parts in parts': 80,
    'frames': 580, 'frames in frames': 170, 'lanes': 130, 'a frame with nothing in it': 50, 'a flow': 11, 'an interaction': 17,
  }

  it('runs seeded sequences that arrange diagrams, whole and in part, among other changes, as the reference does', async () => {
    const made = (world: (random: () => number) => Workspace, seed: number, name: string) => {
      const random = seeded(seed)
      return Array.from({ length: 400 }, (_, at): Chain => ({ file: `${name} ${at}`, base: world(random), events: [] }))
    }
    const bases = {
      flat: made(flatWorld, 1311, 'flat'),
      framed: made(framedWorld, 1312, 'framed'),
      nested: made(nestedWorld, 1313, 'nested'),
      sysmlTexts: [...importedViews(seeded(1314)), ...corpusViews()].map((base, at): Chain => ({ file: `text ${at}`, base, events: [] })),
    }
    const before = { ...arranged }
    const stories: Prepare = (random, ws) => pick(random, [STORY_STARTS.flows!, STORY_STARTS.interactions!, STORY_STARTS.timing!])(random, ws)
    const { compared, answered, unported, report } = await runFamilies(ARRANGES, 131, 1400, { stories }, {
      bases,
      outside: (random) => (random() < 0.6 ? { shortPaths: random() < 0.4 } : {}),
      saw: (name) => {
        if (name === 'arrange_diagram') for (const one of ruled) seen[one] = (seen[one] ?? 0) + 1
      },
    })
    console.log(`session arranges: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session arranges answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; of these with ${JSON.stringify(seen)}; the engine asked ${arranged.asked - before.asked} times, refusing ${arranged.refused - before.refused}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    for (const [family, floor] of Object.entries(ARRANGE_FLOORS)) expect(compared.get(family as Arranges), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(RULE_FLOORS)) expect(seen[what], what).toBeGreaterThan(floor)
    expect(answered.get('arrange_diagram'), 'arranged, not refused').toBeGreaterThan(2000)
    expect(Object.fromEntries(unported), 'nothing of it is not ported').toEqual({})
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 900_000)
  /** A flow of the shop in a style, a sequence and a timing diagram, each a view of its own: their ids. */
  const drawn = (events: readonly WorkspaceEvent[]) => historyOf(emptyWorkspace(), events).states.at(-1)!.views.map((view) => view.id)
  const arrange = (args: Record<string, unknown> = {}) => ({ name: 'arrange_diagram', args })
  const open = (view: string) => ({ name: 'open_view', args: { view_id: view } })

  it('refuses in the reference\'s words and order, and changes nothing', async () => {
    const [shopId, buyerId] = ids() as [string, string]
    const line = { type: 'connected', view: ROOT_VIEW_ID, from: buyerId, to: shopId, label: 'Buys' } as WorkspaceEvent
    const interaction = { type: 'viewAdded', view: ROOT_VIEW_ID, name: 'Told', copy: false } as WorkspaceEvent
    const flow = { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Buying' } as WorkspaceEvent
    const flowId = drawn([...shop, line, flow]).at(-1)!
    const said = await inBoth(emptyWorkspace(), [...shop, line, flow, interaction], [
      arrange({ box_ids: [shopId] }),
      arrange({ box_ids: ['nobody'] }),
      arrange({ box_ids: [shopId, 'nobody'] }),
      arrange({ box_ids: [shopId, shopId] }),
      arrange({ box_ids: [] }),
      arrange({ box_ids: 'all', short_paths: 1 }),
      open(flowId),
      arrange(),
      { name: 'set_flow_style', args: { style: 'sequence' } },
      arrange(),
      arrange({ box_ids: [shopId] }),
      { name: 'create_interaction', args: { name: 'Buying' } },
      arrange(),
      (before) => ({ name: 'create_view', args: { name: 'Timed', interaction_id: answerOf(before[11])['interaction_id'], notation: 'umlTiming' } }),
      arrange({ short_paths: true }),
      { name: 'create_view', args: { name: 'Empty' } },
      arrange(),
      { name: 'place_box', args: { box_id: shopId } },
      arrange(),
      arrange({ box_ids: [shopId, shopId] }),
      { name: 'read_history', args: {} },
    ])
    expect(said[0]).toEqual({ refused: 'Choose at least two boxes to arrange a selection.' })
    expect(said[2]).toEqual({ refused: 'Box nobody is not on this view.' })
    expect(said[9]).toEqual({ refused: 'A flow drawn as a sequence lays itself out: set_flow_style collaboration to arrange its cards.' })
    expect(said[10]).toEqual({ refused: expect.stringContaining('is not on this view') })
    expect(said[12]).toEqual({ refused: 'A sequence diagram lays itself out: its lifelines stand in their order, its messages in theirs.' })
    expect(said[14]).toEqual({ refused: 'A timing diagram lays itself out: its lifelines are bands in their order, along its time axis.' })
    expect(said[16]).toEqual({ refused: 'Arrange needs a diagram with cards and an idle layout engine.' })
    expect(said[18]).toEqual(said[16])
  })

  it('arranges a view that opening completes', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      { name: 'import_sysml', args: { text: 'part car { part engine; }' } },
      { name: 'add_box', args: { name: 'Driver', at: { x: 600, y: 40 } } },
      (before) => ({ name: 'add_relationship', args: { from: answerOf(before[1])['id'], to: 'car', label: 'drives' } }),
      { name: 'open_view', args: { inside_box_id: 'car' } },
      arrange(),
      arrange({ box_ids: ['nobody', 'engine'] }),
      { name: 'add_box', args: { name: 'Beside', at: { x: 0, y: 0 } } },
      arrange(),
    ])
    for (const n of [4, 7]) expect(said[n]).toHaveProperty('answer')
  })

  it('leaves every part in its owner\'s card where parts stand in parts, and comes to rest', async () => {
    const random = seeded(1313)
    const seen = { nested: 0, moved: 0, again: 0, still: 0 }
    for (let n = 0; n < 90; n++) {
      const base = nestedWorld(random)
      const view = base.views.at(-1)!
      const holds = nestedCards(base, view)
      if (holds.size === 0 || Object.keys(view.positions).length > FEW) continue
      seen.nested++
      const args = { short_paths: false }
      const said = await inBoth(base, [], [open(view.id), { name: 'read_diagram', args: {} }, ...Array.from({ length: 3 }, () => [arrange(args), { name: 'read_diagram', args: {} }]).flat()])
      const [before, once, twice, thrice] = [1, 3, 5, 7].map((at) => answerOf(said[at]) as { positions: Record<string, { x: number; y: number }>; sizes: Record<string, Size> })
      const boxOf = (id: string) => ({ ...once!.positions[id]!, ...(once!.sizes[id] ?? CARD) })
      for (const [part, owner] of holds) {
        const [a, b] = [boxOf(part), boxOf(owner)]
        expect(a.x >= b.x && a.y >= b.y && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height, `${n}: ${part} in ${owner}`).toBe(true)
      }
      if (canonical(before!.positions) !== canonical(once!.positions)) seen.moved++
      if (canonical(once!.positions) !== canonical(twice!.positions)) seen.again++
      if (canonical(twice!.positions) !== canonical(thrice!.positions)) seen.still++
    }
    console.log(`session arranges parts in parts: ${JSON.stringify(seen)}`)
    // Measured on 2026-12-22: 41 views with parts in parts, 39 of them moved, 2 again by a second press:
    // a container whose port goes elsewhere on its border, made shorter, is given the engine with other
    // room around it. By a third press none.
    expect(seen.nested, 'views with parts in parts').toBeGreaterThan(35)
    expect(seen.moved, 'arranged, not left as they were').toBeGreaterThan(33)
    expect(seen.again, 'moved by a second press').toBeLessThan(3)
    expect(seen.still, 'moved by a third press').toBe(0)
  }, 120_000)

  it('says the engine\'s own words where it refuses, and leaves the cards around a frame or a boundary where they stand', async () => {
    const words = 'no seed keeps every two cards 20 apart'
    const refusals = async (base: Workspace, view: string) => {
      const before = arranged.refused
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        return { said: await inBoth(base, [], [...(view === ROOT_VIEW_ID ? [] : [open(view)]), arrange({ short_paths: false }), { name: 'read_diagram', args: {} }]), refused: arranged.refused - before, warned: warned.mock.calls.map((call) => String(call[0])) }
      } finally {
        warned.mockRestore()
      }
    }
    // Three boxes whose heights are no whole numbers, and a line.
    const three = { a: { width: 240, height: 234.8 }, b: { width: 260, height: 141.7 }, c: { width: 260, height: 179.1 } }
    const flat = (ids: readonly string[], rest: Partial<Workspace['views'][number]> = {}): Workspace => {
      const base = handMade(ids.map((id) => ({ id, kind: 'box', name: id })))
      return { ...base, model: { ...base.model, connections: [{ id: 'c1', from: 'a', to: 'c' }] }, views: [{ ...base.views[0]!, sizes: three, connections: ['c1'], ...rest }] }
    }
    const alone = await refusals(flat(['a', 'b', 'c']), ROOT_VIEW_ID)
    expect(alone).toMatchObject({ said: [{ refused: words }, {}], refused: 1 })
    // The same three in a frame, with a card beside it.
    const framed = await refusals(flat(['a', 'b', 'c', 'd'], { groups: [{ id: 'g1', name: 'Three', members: ['a', 'b', 'c'] }] }), ROOT_VIEW_ID)
    expect(framed).toMatchObject({ said: [{ refused: words }, {}], refused: 1 })

    /** A box opened with one card in it and two around it, which the engine refuses to put around the frame, the frame's siblings or its boundary. */
    const opened = (deep: boolean, siblings: boolean, [a, x, y]: readonly [number, number][]) => {
      const other = { kind: siblings ? 'container' : 'person', ...(siblings && { parent: 'S' }) }
      const objects = [
        { id: 'S', kind: 'softwareSystem', name: 'S' }, { id: 'C', kind: 'container', name: 'C', parent: 'S' }, { id: 'a', kind: deep ? 'component' : 'container', name: 'a', parent: deep ? 'C' : 'S' },
        { id: 'x', name: 'x', ...other }, { id: 'y', name: 'y', ...other },
      ] as Workspace['model']['objects']
      const size = ([width, height]: [number, number]) => ({ width, height })
      const view = { id: deep ? 'inside-C' : 'inside-S', scope: deep ? 'C' : 'S', positions: { a: { x: 0, y: 0 }, x: { x: 800, y: 0 }, y: { x: 1400, y: 0 } }, sizes: { a: size(a!), x: size(x!), y: size(y!) }, connections: ['c1'] }
      return { ...emptyWorkspace(), model: { objects, connections: [{ id: 'c1', from: 'a', to: 'y' }] }, views: [emptyWorkspace().views[0]!, view] }
    }
    const frame = 'The layout engine could not lay out the cards around the frame:'
    expect(await refusals(opened(false, false, [[160, 76.6], [220, 126.1], [280, 158.3]]), 'inside-S')).toMatchObject({ said: [{}, { answer: {} }, {}], refused: 1, warned: [frame] })
    expect(await refusals(opened(true, true, [[120, 70.6], [200, 120.1], [220, 177.8]]), 'inside-C')).toMatchObject({ said: [{}, { answer: {} }, {}], refused: 1, warned: [frame] })
    expect(await refusals(opened(true, false, [[180, 71.8], [240, 98.4], [260, 119.6]]), 'inside-C')).toMatchObject({ said: [{}, { answer: {} }, {}], refused: 1, warned: ['The layout engine could not lay out the cards around the boundary:'] })
  })

  it('wants the user\'s own choice of short lines where the argument is missing, after every refusal, and before it changes anything', () => {
    const [shopId, buyerId] = ids() as [string, string]
    // A card far off, so that Arrange has something to change.
    const far = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Far', at: { x: 3000, y: 2000 } } as WorkspaceEvent
    const events = [...shop, far, { type: 'connected', view: ROOT_VIEW_ID, from: buyerId, to: shopId, label: '供应' } as WorkspaceEvent]
    const { reference, handle } = bothOf(historyOf(emptyWorkspace(), events), clientCounting(measured).measure)
    try {
      const tool = (args: unknown, options: Partial<ToolOptions> = {}) => core.sessions.tool(handle, 'arrange_diagram', args, { at: AT, ...options })
      const before = core.sessions.state(handle)
      expect(tool({})).toEqual({ wants: [{ want: 'shortPaths' }] })
      expect(tool({ box_ids: [shopId] })).toEqual({ refused: 'Choose at least two boxes to arrange a selection.' })
      // Then the width of what a line says, where no font of the core draws it.
      expect(tool({}, { shortPaths: true })).toEqual({ needs: [['label', '供应']] })
      expect(tool({ short_paths: false })).toEqual({ needs: [['label', '供应']] })
      expect(core.sessions.state(handle)).toEqual(before)
      expect(reference.state().length).toBe(before.length)
    } finally {
      core.sessions.free(handle)
    }
  })

  it('makes loose notes clear of the cards arranged under them and of each other, each in its turn', async () => {
    const note = (name: string, x: number): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, details: { shape: 'stickyNote' }, at: { x, y: 460 } }) as WorkspaceEvent
    const box = (name: string, x: number, y: number): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name, at: { x, y } }) as WorkspaceEvent
    // Four cards far apart come together in a column over the first note, which then takes the place of the second.
    const boxes = [box('A', 0, 0), box('B', 900, 0), box('C', 0, 900), box('D', 900, 900), note('One', 0), note('Two', -180)]
    const said = await inBoth(emptyWorkspace(), boxes, [{ name: 'read_diagram', args: {} }, arrange({ short_paths: false }), { name: 'read_diagram', args: {} }])
    const [before, after] = [said[0], said[2]].map((one) => answerOf(one)['positions'] as Record<string, { x: number; y: number }>)
    const moved = Object.keys(after!).filter((id) => /One|Two/.test(id) && JSON.stringify(before![id]) !== JSON.stringify(after![id]))
    expect([moved.length, after!['One']], JSON.stringify([before, after])).toEqual([2, before!['Two']])
  })

  it('takes a client that has no such choice as one that has not chosen, and the argument before the choice', async () => {
    const random = seeded(77)
    const placesOf = async (outside: Outside, args: Record<string, unknown>, base: Workspace) => {
      const said = await inBoth(base, [], [arrange(args), { name: 'read_diagram', args: {} }], outside)
      return JSON.stringify(answerOf(said[1])['positions'])
    }
    let differ = 0
    for (let n = 0; n < 24; n++) {
      const base = flatWorld(random)
      if (Object.keys(base.views[0]!.positions).length < 5) continue
      const [long, short] = [await placesOf({}, {}, base), await placesOf({ shortPaths: true }, {}, base)]
      expect(await placesOf({ shortPaths: true }, { short_paths: false }, base)).toBe(long)
      expect(await placesOf({ shortPaths: false }, { short_paths: true }, base)).toBe(short)
      if (long !== short) differ++
    }
    expect(differ, 'diagrams the choice makes another of').toBeGreaterThan(1)
  })

  it('says that a diagram beyond the bounds is not arranged, before the engine is asked, and leaves the session as it was', () => {
    const boxes = (count: number, width = 100, apart = 200) => {
      const base = handMade(Array.from({ length: count }, (_, at) => ({ id: `b${at}`, kind: 'box', name: `Box ${at}` })))
      const view = base.views[0]!
      const each = <T,>(of: (at: number) => T) => Object.fromEntries(Array.from({ length: count }, (_, at) => [`b${at}`, of(at)]))
      return { ...base, views: [{ ...view, positions: each((at) => ({ x: at * apart, y: 0 })), sizes: each(() => ({ width, height: 60 })) }] }
    }
    const why = (base: Workspace, args: Record<string, unknown> = {}) => coreUnported(base, 'arrange_diagram', { short_paths: false, ...args })
    expect(why(boxes(101))).toBe('101 cards for the layout engine at once: the core asks it for 100 at most')
    expect(why(boxes(2, 60_000, 70_000))).toMatch(/^cards 120000 px long together/)
    expect(why(boxes(2, 100, 20_000_000))).toMatch(/too far out for the layout engine/)
    // Some of the cards of such a diagram are arranged.
    const some = core.sessions.open({ base: boxes(101) }) as number
    expect(core.sessions.tool(some, 'arrange_diagram', { short_paths: false, box_ids: ['b0', 'b7', 'b99'] }, { at: AT })).toHaveProperty('answer')
    core.sessions.free(some)
  })
})

describe('import_diagram: a diagram as text or another tool\'s file brought onto a view (#119)', () => {
  // What each text reads as is held to the reference in the imports*.spec.ts; here, what becomes of
  // it: where its cards go, what the engine is asked, the view that opens, the change and its words.
  const imported = (format: string, text: string) => ({ name: 'import_diagram', args: { format, text } })
  const BOXES_PER_IMPORT = 14
  /** The texts the tests of the model and the web app read and the journeys open, those short enough. */
  const short = (texts: readonly string[]) => texts.filter((text) => text.length < 6000)
  let readBefore: ReturnType<typeof readThere> | undefined
  const readThere = () => ({
    texts: recordedTexts().filter(([, text]) => text.length < 6000),
    plantuml: short(recordedPlantUml()),
    excalidraw: short(recordedDrawings('excalidraw')),
    drawio: short(recordedDrawings('drawio')),
    xmi: short(recordedXmi()),
  })
  const known = () => (readBefore ??= readThere())
  /** What our own export writes of a view, every other one with where its boxes stand; none of one it refuses in words. */
  const written = (random: () => number, ws: Workspace): string | undefined => {
    try {
      const diagram = diagramOfView(ws, pick(random, ws.views).id)
      return xmiFormat.serialize(random() < 0.5 ? laidOutXmi(diagram) : diagram)
    } catch {
      return undefined
    }
  }
  type Texts = (random: () => number, ws: Workspace) => [format: string, text: string]
  /** Boxes in boxes with ports on them, some with a place in the file and some without, near each other and far. */
  const packed: Texts = (random) => {
    const shapes: string[] = []
    const ends: string[] = []
    let made = 0
    const placed = (id: string, large: number) => {
      const size = random() < 0.7 ? `width="${Math.floor(random() * large) + 10}" height="${Math.floor(random() * large) + 10}"` : ''
      if (random() < 0.8) shapes.push(at(id, Math.floor(random() * 900) - 100, Math.floor(random() * 700) - 100, size))
    }
    const boxesIn = (depth: number): string =>
      Array.from({ length: 1 + Math.floor(random() * 4) }, () => {
        const id = `${pick(random, ['Shop', 'Bank', 'Order'])}${made++}`
        ends.push(id)
        placed(id, depth === 0 ? 500 : 200)
        if (depth < 2 && random() < 0.5) return uml('Package', id, boxesIn(depth + 1))
        if (random() < 0.4) return uml('Class', id, random() < 0.3 ? wide : '')
        const ports = Array.from({ length: Math.floor(random() * 4) }, () => `port${made++}`)
        for (const port of ports) placed(port, 12)
        ends.push(...ports)
        return uml('Component', id, ports.map((port) => `<ownedAttribute xmi:type="uml:Port" xmi:id="${port}" name="${port}"/>`).join(''))
      }).join('')
    const model = boxesIn(0)
    const lines = Array.from({ length: Math.floor(random() * 5) }, (_, line) => `<packagedElement xmi:type="uml:Dependency" xmi:id="line${line}" client="${pick(random, ends)}" supplier="${pick(random, ends)}"/>`)
    return ['xmi', (xmi(model + lines.join(''), random() < 0.8 ? umldi(shapes.join('')) : '').args as { text: string }).text]
  }
  const mermaid = (kinds: readonly Kind[]): Texts => (random) => ['mermaid', madeText(random, pick(random, kinds), random() < 0.2)]
  const TEXTS: Record<string, Texts> = {
    mermaid: mermaid(['c4', 'flowchart', 'class', 'state']),
    interactions: (random) => {
      const roll = random()
      if (roll < 0.5) return mermaid(['sequence', 'communication'])(random, emptyWorkspace())
      if (roll < 0.7) return ['plantuml', madePlantUml(random, pick(random, ['sequence', 'timing']), random() < 0.2)]
      return ['d2', madeD2(random, 'sequence')]
    },
    d2: (random) => ['d2', madeD2(random, pick(random, ['people', 'own', 'wild']))],
    compose: (random) => ['compose', madeCompose(random, random() < 0.9 ? 'people' : 'formed')],
    plantuml: (random) => ['plantuml', random() < 0.3 ? pick(random, known().plantuml) : madePlantUml(random, pick(random, PUML_KINDS), random() < 0.2)],
    excalidraw: (random) => ['excalidraw', random() < 0.3 ? pick(random, known().excalidraw) : madeExcalidraw(random, random() < 0.2)],
    drawio: (random) => ['drawio', random() < 0.3 ? pick(random, known().drawio) : madeDrawio(random, random() < 0.2)],
    xmi: (random, ws) => {
      if (random() < 0.3) return packed(random, ws)
      const own = random() < 0.4 ? written(random, ws) : undefined
      return ['xmi', own ?? (random() < 0.5 ? pick(random, known().xmi) : madeXmi(random, random() < 0.2))]
    },
    recorded: (random) => pick(random, known().texts),
  }
  const FORMATS = ['mermaid', 'd2', 'compose', 'xmi', 'excalidraw', 'drawio', 'plantuml']
  /** Texts too large for the engine to lay out while many are compared: it takes seconds for some thirty cards. */
  const fits = ([format, text]: readonly [string, string], seldom: boolean) => {
    const read = format === 'xmi' ? core.imports.xmi(text, false) : core.imports.read(format, text)
    if ('unported' in read) return seldom
    if (!('read' in read)) return true
    const { elements, layout, interaction } = read.read.diagram as { elements: { inside?: string }[]; layout?: unknown; interaction?: unknown }
    const placed = layout !== undefined || interaction !== undefined || ('places' in read.read && Object.keys(read.read.places).length > 0)
    return placed ? elements.length < 60 : elements.filter((one) => one.inside === undefined).length <= BOXES_PER_IMPORT
  }
  const bring = (random: () => number, texts: Texts, ws: Workspace): Call => {
    let made = texts(random, ws)
    while (!fits(made, random() < 0.05)) made = texts(random, ws)
    const [format, text] = made
    // Now and then named as another format than it is.
    return imported(random() < 0.06 ? pick(random, FORMATS) : format, text)
  }
  const imports = (texts: Texts): FamilyOf => (random, ws, open) => {
    const { box, boxes, all, cards } = around(random, ws, open)
    const roll = random()
    if (roll < 0.52) return bring(random, texts, ws)
    if (roll < 0.66) return { name: 'open_view', args: random() < 0.6 && all.length > 0 ? { inside_box_id: box() } : { view_id: pick(random, ws.views).id } }
    if (roll < 0.74) return { name: 'add_box', args: { name: 'Beside', kind: pick(random, ['box', 'softwareSystem', 'container', 'person']), at: placeOf(random) } }
    if (roll < 0.78) return { name: 'delete_boxes', args: { box_ids: boxes() } }
    if (roll < 0.82) return { name: 'move_boxes', args: { moves: (cards.length > 0 ? someOf(random, cards) : ['nobody']).map((id) => ({ box_id: id, ...placeOf(random) })) } }
    if (roll < 0.91) return { name: 'read_diagram', args: {} }
    return { name: 'move_history', args: { action: random() < 0.7 ? 'undo' : 'redo' } }
  }

  /** Arguments the schema refuses, mixed with ones it takes. */
  const importArguments: FamilyOf = (random) => {
    const texts = [undefined, null, '', ' ', 5, [], {}, 'flowchart LR\n A --> B', 'graph', '```mermaid\n```', '```', 'a -> b', '@startuml\n@enduml', '<xml/>', '{}', 'part a;', '😀', 'x'.repeat(2_000_001), 'services:\n  web:\n']
    const args: Record<string, unknown> = {}
    if (random() < 0.9) args['format'] = random() < 0.8 ? pick(random, FORMATS) : pick(random, [undefined, null, '', 'Mermaid', 'sysml', 5, ['d2']])
    if (random() < 0.9) args['text'] = pick(random, texts)
    if (random() < 0.1) args['extra'] = true
    return { name: 'import_diagram', args: random() < 0.03 ? undefined : args }
  }

  const FAMILY = {
    mermaid: imports(TEXTS['mermaid']!), interactions: imports(TEXTS['interactions']!), d2: imports(TEXTS['d2']!), compose: imports(TEXTS['compose']!), plantuml: imports(TEXTS['plantuml']!),
    excalidraw: imports(TEXTS['excalidraw']!), drawio: imports(TEXTS['drawio']!), xmi: imports(TEXTS['xmi']!), recorded: imports(TEXTS['recorded']!), importArguments,
  } satisfies Record<string, FamilyOf>
  type Brought = keyof typeof FAMILY
  /**
   * Below what was measured on 2026-12-22: 1382 to 1500 calls a family of 1500, a sequence ending where
   * the core leaves a text. Of what the 4385 imports did, about half. Never lowered.
   */
  const IMPORT_FLOORS: Record<Brought, number> = { mermaid: 1400, interactions: 1400, d2: 1400, compose: 1400, plantuml: 1400, excalidraw: 1300, drawio: 1300, xmi: 1350, recorded: 1400, importArguments: 1350 }
  const DID_FLOORS: Record<string, number> = {
    imports: 2200, arranged: 1000, 'an interaction into the open view': 100, 'an interaction on a view of its own': 280, 'without a report': 110, 'as drawn': 530,
    'sizes kept': 650, 'places on views inside boxes': 70, 'notes on cards': 100, 'loose notes': 110, ports: 120,
  }
  /** Why the core leaves a call: the text's reader, or the room of a card whose text it does not lay out. */
  const LEFT: RegExp[] = [
    /^the room of /, /half (?:a|of a) character/, /^YAML with /, /^YAML too deep in one another$/, /^a key of YAML /, /JavaScript (?:refuses|throws) in its own words$/,
  ]

  it('runs seeded sequences that import diagrams of every format, among other changes, as the reference does', async () => {
    const did: Record<string, number> = { arranged: -arranged.asked, refused: -arranged.refused }
    const count = (what: string) => (did[what] = (did[what] ?? 0) + 1)
    const nothing: Chain = { file: 'nothing', base: emptyWorkspace(), events: [] }
    const corpus = chains()
    // Half onto an empty workspace, half onto the corpus's; interactions onto the drawings of others too.
    const told = corpus.filter(({ base }) => base.views.some((view) => view.interaction !== undefined))
    const bases = Object.fromEntries(Object.keys(FAMILY).map((family) => [family, Array.from({ length: 400 }, (_, at) => (at % 2 === 0 ? nothing : corpus[(at * 37) % corpus.length]!))])) as Record<Brought, Chain[]>
    bases.interactions = Array.from({ length: 400 }, (_, at) => (at % 4 === 0 ? nothing : told[(at * 37) % told.length]!))
    const stories: Prepare = (random, ws) => pick(random, [STORY_STARTS.interactions!, STORY_STARTS.timing!])(random, ws)
    const { compared, answered, unported, report } = await runFamilies(FAMILY, 1141, 1500, { interactions: stories }, {
      bases,
      saw: (name, answer, before, reference) => {
        if (name !== 'import_diagram') return
        count('imports')
        if (answer['report'] === undefined) count('without a report')
        const { log, view } = reference.state()
        const event = (log[log.length - 1] as { event: unknown }).event as { type: string; diagram: { elements: { inside?: string; attachedTo?: string; shape?: string }[]; interaction?: unknown }; places?: Record<string, { width?: number }>; inside?: object; asDrawn?: boolean }
        if (event.diagram.interaction !== undefined) return void count(view === before ? 'an interaction into the open view' : 'an interaction on a view of its own')
        if (event.asDrawn) count('as drawn')
        if (event.inside) count('places on views inside boxes')
        if (Object.values(event.places ?? {}).some((place) => place.width !== undefined)) count('sizes kept')
        const notes = event.diagram.elements.filter((one) => one.shape === 'stickyNote')
        if (notes.some((one) => one.attachedTo !== undefined)) count('notes on cards')
        if (notes.some((one) => one.attachedTo === undefined)) count('loose notes')
        if (event.diagram.elements.some((one) => one.attachedTo !== undefined && one.shape !== 'stickyNote')) count('ports')
      },
    })
    did['arranged']! += arranged.asked
    did['refused']! += arranged.refused
    console.log(`session imports: ${JSON.stringify(Object.fromEntries(compared))} calls compared; not ported: ${JSON.stringify(Object.fromEntries(unported))}`)
    console.log(`session imports answered: ${JSON.stringify(Object.fromEntries([...answered].sort()))}; ${JSON.stringify(did)}`)
    expect(report, 'calls whose answer or session differs (core ≠ reference)').toBe('')
    expect([...unported.keys()].filter((why) => !LEFT.some((one) => one.test(why))), 'left for reasons that are not known').toEqual([])
    for (const [family, floor] of Object.entries(IMPORT_FLOORS)) expect(compared.get(family as Brought), family).toBeGreaterThan(floor)
    for (const [what, floor] of Object.entries(DID_FLOORS)) expect(did[what], what).toBeGreaterThan(floor)
    expect(core.sessions.kept(), 'every session freed').toBe(0)
  }, 900_000)

  const sequence = (title: string, ...lines: string[]) => imported('mermaid', `sequenceDiagram\n  title ${title}\n${lines.map((line) => `  ${line}\n`).join('')}`)
  const excalidraw = (...elements: Record<string, unknown>[]) => imported('excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, source: 'https://excalidraw.com', elements, appState: {}, files: {} }))
  const shape = (id: string, type: string, x: number, y: number, width: number, height: number, rest: Record<string, unknown> = {}) => ({ id, type, x, y, width, height, ...rest })
  const read = { name: 'read_diagram', args: {} }
  type Places = Record<string, { x: number; y: number }>
  const placesIn = (said: Said | undefined) => answerOf(said)['positions'] as Places

  it('lays a flowchart out with the engine, right of the cards that are there, its notes on their cards and under the block', async () => {
    const states = 'stateDiagram-v2\n  Open --> Paid: pays\n  Paid --> Sent\n  note right of Paid: By card\n  note left of Paid: Or by bank\n  note right of Sent: Track it\n'
    const said = await inBoth(emptyWorkspace(), shop, [
      imported('mermaid', 'flowchart LR\n  A[Order] -->|asks a long question first| B[Pay]\n  A --> C[Ship]\n  B --> D[Done]\n  C --> D\n  C --> D\n  D --> D\n'),
      read,
      imported('mermaid', states),
      // Notes on nothing stand in a row under the cards.
      imported('mermaid', 'classDiagram\n  class Order\n  class Line\n  Order *-- Line : has\n  note "One"\n  note "Two"\n  note for Order "Three"\n'),
      // Boxes in boxes: a line between them is one between the cards.
      imported('mermaid', 'flowchart TB\n  subgraph one\n    a --> b\n  end\n  subgraph two\n    c\n  end\n  b -->|over| c\n  a --> c\n'),
      imported('mermaid', 'flowchart LR\n  Alone\n'),
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(Object.keys(answerOf(said[0]))).toEqual(['view_id', 'report'])
    const right = Math.max(...Object.entries(placesIn(said[1])).slice(0, 2).map(([, at]) => at.x)) + CARD.width
    expect(Object.values(placesIn(said[1])).slice(2).every((at) => at.x > right)).toBe(true)
  })

  it('brings notes alone, a note where the file has it, and nothing over what is there', async () => {
    await inBoth(emptyWorkspace(), [], [
      excalidraw(shape('n', 'rectangle', 0, 0, 160, 160, { customData: { x: 1 } }), shape('t', 'text', 300, 10, 100, 20, { text: 'Words alone', originalText: 'Words alone', fontSize: 16 })),
      imported('mermaid', 'classDiagram\n  note "Alone"\n'),
      imported('mermaid', 'classDiagram\n  note "One"\n  note "Two"\n'),
      read,
    ])
  })

  it('brings a drawing as it is drawn: each card where it stands and as large, one in another on the view inside it, larger only for its text', async () => {
    const label = (id: string, of: string, text: string) => shape(id, 'text', 0, 0, 80, 20, { text, originalText: text, containerId: of, fontSize: 16 })
    const drawing = excalidraw(
      shape('a', 'rectangle', 100, 100, 300, 200, { boundElements: [{ type: 'text', id: 'at' }] }), label('at', 'a', 'Shop'),
      shape('b', 'ellipse', 390, 100, 40, 30, { boundElements: [{ type: 'text', id: 'bt' }] }), label('bt', 'b', `Bank\n${'that takes the money of the orders '.repeat(12)}`),
      shape('w', 'text', 100, 400, 50, 20, { text: `Words\n${'on their own, long enough to need more room '.repeat(6)}`, originalText: 'Words', fontSize: 16 }),
      shape('l', 'arrow', 400, 200, 100, 0, { points: [[0, 0], [100, 0]], startBinding: { elementId: 'a' }, endBinding: { elementId: 'b' } }),
      shape('f', 'freedraw', 600, 600, 50, 50, { points: [[0, 0], [25, 50], [50, 0]] }),
    )
    const cell = (id: string, value: string, x: number, y: number, width: number, height: number, style = 'rounded=1;', parent = '1') => `<mxCell id="${id}" value="${value}" style="${style}" vertex="1" parent="${parent}"><mxGeometry x="${x}" y="${y}" width="${width}" height="${height}" as="geometry"/></mxCell>`
    const page = (cells: string) => `<mxfile host="app.diagrams.net"><diagram id="p" name="Page"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram></mxfile>`
    const drawio = page(cell('a', 'Shop', 40, 40, 200, 100) + cell('b', 'Bank', 200, 60, 200, 100) + cell('s', 'Lane', 600, 0, 400, 300, 'swimlane;') + cell('c', 'In it', 20, 40, 100, 60, 'rounded=0;', 's'))
    const said = await inBoth(emptyWorkspace(), shop, [
      drawing,
      read,
      imported('drawio', drawio),
      // Named as another format, a file is read as what it is.
      imported('mermaid', drawio),
      { name: 'import_diagram', args: { format: 'd2', text: (drawing.args as { text: string }).text } },
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(Object.values(placesIn(said[1]))).toHaveLength(6)
  })

  const umldi = (shapes: string) => `<umldi:UMLClassDiagram xmi:type="umldi:UMLClassDiagram" xmi:id="d">${shapes}</umldi:UMLClassDiagram>`
  const at = (element: string, x: number, y: number, size = '') => `<ownedElement xmi:type="umldi:UMLShape" modelElement="${element}"><bounds x="${x}" y="${y}" ${size}/></ownedElement>`
  const xmi = (model: string, layout = '') => imported('xmi', `<xmi:XMI xmlns:xmi="http://www.omg.org/spec/XMI/20131001" xmlns:uml="http://www.omg.org/spec/UML/20131001" xmlns:umldi="http://www.omg.org/spec/UML/20131001/UMLDI"><uml:Model xmi:id="m" name="M">${model}</uml:Model>${layout}</xmi:XMI>`)
  const uml = (type: string, id: string, inside = '') => `<packagedElement xmi:type="uml:${type}" xmi:id="${id}" name="${id}">${inside}</packagedElement>`
  const wide = '<ownedAttribute name="aVeryLongNameOfAnAttribute" visibility="private"/>'.repeat(14)

  it('brings XMI at the places the file has, spread as far as the cards need, those it has none for under them, and what is in a package on the view inside it', async () => {
    const many = uml('Class', 'a', wide) + uml('Class', 'b') + uml('Class', 'c') + uml('Class', 'd') + uml('Component', 'e', '<ownedAttribute xmi:type="uml:Port" xmi:id="p" name="p"/><ownedAttribute xmi:type="uml:Port" xmi:id="q" name="q"/>')
    const packed = uml('Package', 'one', uml('Class', 'x', wide) + uml('Class', 'y') + uml('Class', 'z')) + uml('Package', 'two', uml('Class', 'u') + uml('UseCase', 'v'))
    const sizes = 'width="120" height="40"'
    const said = await inBoth(emptyWorkspace(), shop, [
      xmi(many, umldi(at('a', 0, 0, sizes) + at('b', 100, 10, sizes) + at('c', 110, 90) + at('p', 118, 20, 'width="10" height="10"'))),
      read,
      xmi(packed, umldi(at('one', 0, 0, 'width="500" height="300"') + at('two', 600, 0, 'width="300" height="300"') + at('x', 40, 40, sizes) + at('y', 460, 90, 'width="400" height="200"') + at('u', 620, 60))),
      { name: 'open_view', args: { inside_box_id: 'one' } },
      read,
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      // None has a place: laid out by the engine, a port on its box.
      xmi(`${many}<packagedElement xmi:type="uml:Dependency" xmi:id="l" client="p" supplier="b"/><packagedElement xmi:type="uml:Dependency" xmi:id="k" client="a" supplier="q"/>`),
      read,
    ])
    expect(said.every((one) => 'answer' in one)).toBe(true)
    // As far from each other in the package as in the file, from the start of its view.
    const inside = placesIn(said[4])
    expect([inside['x'], inside['y']]).toEqual([{ x: 40, y: 40 }, { x: 460, y: 90 }])
  })

  it('spreads the boxes of a file by a quarter at a time, four times as far apart at most, and what is stuck on another not at all', async () => {
    const pair = (x: number, y: number) => [uml('Class', 'a') + uml('Class', 'b'), umldi(at('a', 0, 0) + at('b', x, y))] as const
    for (const [x, y] of [[200, 0], [204, 0], [220, 0], [240, 0], [150, 0], [60, 0], [55, 0], [1, 1], [0, 100], [0, 125], [0, 35], [0, 0], [-90, 40]] as const) await inBoth(emptyWorkspace(), [], [xmi(...pair(x, y)), read])
  })

  it('brings boxes, ports, notes and lifelines named as what every object of JavaScript has as any others', async () => {
    const drawioBox = (id: string, x: number) => `<mxCell id="${id}" value="${id}" style="rounded=1;" vertex="1" parent="1"><mxGeometry x="${x}" y="40" width="320" height="200" as="geometry"/></mxCell>`
    for (const name of ['toString', 'constructor', 'hasOwnProperty', '__proto__']) {
      const texts = [
        ['mermaid', `flowchart LR\n  a[A] --> ${name}\n  ${name} --> b[${name}]\n`],
        ['mermaid', `flowchart LR\n  subgraph ${name}\n  a --> b\n  end\n  ${name} --> c\n`],
        ['mermaid', `sequenceDiagram\n  ${name}->>B: x\n  Note over ${name}: y\n`],
        ['d2', `a -> ${name}: {class: ${name}}\n${name}.${name} -> ${name}.b\n`],
        ['compose', `services:\n  ${name}:\n    image: x\n  web:\n    depends_on: [${name}]\n`],
        ['plantuml', `@startuml\ncomponent ${name} {\n  port p\n}\ncomponent a <<${name}>> {\n  port constructor\n}\na --> ${name}\nnote right of ${name} : x\n@enduml\n`],
        ['drawio', `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${drawioBox('a', 0)}${drawioBox(name, 400)}</root></mxGraphModel>`],
        ['excalidraw', JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: name, type: 'rectangle', x: 0, y: 0, width: 300, height: 200 }, { id: 't', type: 'text', text: name, containerId: name, x: 9, y: 9, width: 40, height: 25 }], files: {} })],
      ] as const
      const calls = texts.flatMap(([format, text]) => [{ name: 'open_view', args: { view_id: ROOT_VIEW_ID } }, imported(format, text), read])
      const placed = xmi(uml('Class', name) + uml('Class', 'b') + uml('Class', 'c'), umldi(at(name, 1, 2) + at('b', 700, 2)))
      const said = await inBoth(emptyWorkspace(), [], [...calls, { name: 'open_view', args: { view_id: ROOT_VIEW_ID } }, placed, read])
      // `__proto__:` is no service to the package that reads YAML.
      expect(said.filter((one) => !('answer' in one)).length, name).toBeLessThanOrEqual(name === '__proto__' ? 1 : 0)
    }
  })

  it('puts a sequence diagram into the one that is open, else on a view of its own, which opens, as the timing and communication diagrams', async () => {
    const timing = '@startuml\nrobust "Web" as W\nconcise "User" as U\n@0\nW is Idle\nU is Waiting\n@100\nW is Busy\n@enduml\n'
    const interaction = xmi('<packagedElement xmi:type="uml:Interaction" xmi:id="i" name="Paying"><lifeline xmi:id="l" name="Buyer"/><lifeline xmi:id="k" name="Shop"/><message xmi:id="n" name="pay" sendEvent="s" receiveEvent="r"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="s" covered="l" message="n"/><fragment xmi:type="uml:MessageOccurrenceSpecification" xmi:id="r" covered="k" message="n"/></packagedElement>')
    const said = await inBoth(emptyWorkspace(), shop, [
      sequence('Buying', 'Buyer->>Shop: order', 'Shop-->>Buyer: thanks'),
      read,
      sequence('sd Again', 'Buyer->>Bank: pay', 'loop often', 'Bank->>Shop: paid', 'end'),
      interaction,
      // A participant that is there already, and nothing more: it changes nothing but is taken.
      sequence('Nothing', 'participant Buyer'),
      imported('plantuml', timing),
      read,
      imported('plantuml', timing),
      { name: 'open_view', args: { view_id: ROOT_VIEW_ID } },
      interaction,
      imported('plantuml', '@startuml\nAlice -> Bob : hi\nref over Alice, Bob : Buying\n@enduml\n'),
      read,
      { name: 'read_workspace', args: {} },
    ])
    const views = said.map((one) => ('answer' in one ? answerOf(one)['view_id'] : undefined))
    expect(views[0]).not.toBe(ROOT_VIEW_ID)
    expect([views[2], views[3], views[4]]).toEqual([views[0], views[0], views[0]])
    expect(views[5]).not.toBe(views[0])
    expect(views[7]).toBe(views[5])
    expect(new Set([ROOT_VIEW_ID, views[0], views[5], views[9]]).size).toBe(4)
  })

  it('brings a communication diagram as our export writes it into one that is open, else onto a view of its own', async () => {
    const random = seeded(44)
    const texts = Array.from({ length: 40 }, () => madeText(random, 'communication', false)).filter((text) => {
      const answer = core.imports.read('mermaid', text)
      return 'read' in answer && (answer.read.diagram as { notation?: string }).notation === 'umlCommunication'
    })
    expect(texts.length).toBeGreaterThan(5)
    const said = await inBoth(emptyWorkspace(), [], [...texts.slice(0, 4).map((text) => imported('mermaid', text)), sequence('Told', 'A->>B: x'), imported('mermaid', texts[4]!), read])
    const views = said.slice(0, 6).map((one) => answerOf(one)['view_id'])
    expect(new Set(views.slice(0, 4)).size).toBe(1)
    expect(new Set(views.slice(3)).size).toBe(3)
  })

  it('brings an overview with the interactions its nodes name beside it, laid out by the lines between its own boxes', async () => {
    const node = (id: string, refers: string) => `<node xmi:type="uml:CallBehaviorAction" xmi:id="${id}" name="${id}" behavior="${refers}"/>`
    const told = (id: string, ...names: string[]) => `<packagedElement xmi:type="uml:Interaction" xmi:id="${id}" name="${id}">${names.map((name) => `<lifeline xmi:id="${id}${name}" name="${name}"/>`).join('')}</packagedElement>`
    const flow = (id: string, from: string, to: string) => `<edge xmi:type="uml:ControlFlow" xmi:id="${id}" source="${from}" target="${to}"/>`
    const said = await inBoth(emptyWorkspace(), shop, [
      xmi(`<packagedElement xmi:type="uml:Activity" xmi:id="o" name="Overview">${node('first', 'i1')}${node('second', 'i2')}${node('third', 'i1')}${flow('e1', 'first', 'second')}${flow('e2', 'second', 'third')}</packagedElement>${told('i1', 'Buyer', 'New', 'Newer')}${told('i2', 'Bank')}`),
      read,
      { name: 'read_workspace', args: {} },
    ])
    expect(answerOf(said[0])['view_id']).toBe(ROOT_VIEW_ID)
  })

  it('brings a Compose file\'s services, on the Overview in a system of its own, and says no report', async () => {
    const compose = imported('compose', 'name: books\nservices:\n  web:\n    image: nginx:1\n    depends_on: [api, db]\n  api:\n    build: ./api\n    links: [db]\n  db:\n    image: postgres:16\n')
    const said = await inBoth(emptyWorkspace(), shop, [
      compose,
      read,
      { name: 'open_view', args: { inside_box_id: ids()[0] } },
      // A view no change made yet.
      compose,
      { name: 'add_box', args: { name: 'Mail', kind: 'container', at: { x: 0, y: 0 } } },
      compose,
      read,
    ])
    expect(said[0]).toEqual({ answer: { view_id: ROOT_VIEW_ID } })
    for (const n of [3, 5]) expect(answerOf(said[n])).toEqual({ view_id: `inside-${ids()[0]}` })
    // A drawing named so has one.
    const [named] = await inBoth(emptyWorkspace(), [], [imported('compose', '@startuml\ncomponent A\n@enduml\n')])
    expect(answerOf(named)).toHaveProperty('report')
  })

  it('refuses in the reference\'s words and order, and brings nothing', async () => {
    const wrong = 'Input validation error: Invalid arguments for tool import_diagram: '
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'import_diagram', args: {} },
      imported('mermaid', ''),
      imported('sysml', 'part a;'),
      imported('mermaid', 'x'.repeat(2_000_001)),
      imported('mermaid', ' \n'),
      imported('d2', '```mermaid\n```'),
      imported('xmi', ' '),
      imported('mermaid', 'part def Engine;\n'),
      imported('mermaid', 'services:\n  web:\n    image: a\n'),
      imported('mermaid', 'flowchart LR\n  A -->\n'),
      imported('mermaid', 'sequenceDiagram\n  Alice->>\n'),
      imported('compose', 'services:\n  web:\n    depends_on: [db]\n'),
      imported('d2', 'a -> {\n'),
      imported('plantuml', '@startuml\n!include <C4/C4_Context>\nPerson(a, "A")\n@enduml\n'),
      imported('plantuml', '@startuml\ncomponent Shop\nShop --> \n@enduml\n'),
      imported('drawio', '<mxfile><diagram>'),
      imported('excalidraw', '{"type":"excalidraw","elements":[]}'),
      imported('excalidraw', 'nothing'),
      imported('xmi', '<xmi:XMI'),
      imported('xmi', '<a/>'),
      { name: 'read_history', args: {} },
      // Of a deployment nothing goes onto a flow.
      { name: 'create_flow', args: { name: 'Buying' } },
      imported('mermaid', 'C4Deployment\n  Deployment_Node(a, "A") {\n    Container(b, "B")\n  }\n'),
    ])
    expect(said.flatMap((one, n) => ('answer' in one ? [n] : []))).toEqual([20, 21])
    expect(said[0]).toEqual({ refused: expect.stringMatching(`^${wrong}format: `) })
    expect(said[4]).toEqual({ refused: 'The text is empty: there is nothing to import.' })
    expect(said[7]).toEqual({ refused: 'This is SysML v2 text: import it as SysML v2.' })
    expect(said[9]).toEqual({ refused: expect.stringMatching(/^Line 2: /) })
    expect(said[22]).toEqual({ refused: 'Nothing of this diagram fits here: its containers or components need a system or container to live in. Open the diagram inside one, or frame them in the file.' })
    expect(answerOf(said[20])['total']).toBe(2)
  })

  it('brings a diagram onto a view that opening completes, and a sequence diagram beside it', async () => {
    const [shopId, buyerId] = ids() as [string, string]
    const said = await inBoth(emptyWorkspace(), shop, [
      { name: 'add_relationship', args: { from: buyerId, to: shopId, label: 'Buys' } },
      // The buyer comes onto the view inside the shop as it is opened.
      { name: 'open_view', args: { inside_box_id: shopId } },
      imported('mermaid', 'flowchart LR\n  A --> B\n'),
      imported('mermaid', 'flowchart LR\n  A -->\n'),
      sequence('Inside', 'Web->>Bank: pay'),
      { name: 'open_view', args: { inside_box_id: shopId } },
      imported('mermaid', 'flowchart LR\n  A --> B\n'),
      read,
    ])
    expect(said[3]).toEqual({ refused: expect.stringMatching(/^Line 2: /) })
    for (const n of [2, 4, 6]) expect(said[n]).toHaveProperty('answer')
  })

  it('asks for the widths of texts no font of the core draws before it brings anything, and brings it once', async () => {
    const said = await inBoth(emptyWorkspace(), [], [
      imported('mermaid', 'flowchart LR\n  A["Ωμέγα"] -->|"Чай и кофе"| B["Иконки"]\n'),
      imported('mermaid', 'classDiagram\n  class Order {\n    +Ωμέγα: int\n  }\n'),
      xmi(uml('Class', 'a', '<ownedAttribute name="Ωμέγα"/>'), umldi(at('a', 0, 0, 'width="120" height="40"'))),
      { name: 'read_history', args: {} },
    ])
    expect(answerOf(said[3])['total']).toBe(3)
  })

  it('says what it leaves, and leaves the session as it was: a file the reader leaves, more cards than the engine is asked', () => {
    const left = (format: string, text: string) => coreUnported(emptyWorkspace(), 'import_diagram', { format, text })
    expect(left('compose', 'services:\n  web:\n    image: !!binary a\n')).toMatch(/YAML/)
    expect(left('mermaid', `flowchart LR\n${Array.from({ length: 101 }, (_, n) => `  a${n} --> a${n + 1}\n`).join('')}`)).toMatch(/^102 cards for the layout engine at once/)
  })

  it('brings a drawing of thousands of boxes at once, clear of the cards that are there', async () => {
    const cells = Array.from({ length: 3000 }, (_, n) => `<mxCell id="c${n}" value="Box ${n}" vertex="1" parent="1"><mxGeometry x="${(n % 60) * 130}" y="${Math.floor(n / 60) * 70}" width="120" height="60" as="geometry"/></mxCell>`).join('')
    const text = `<mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel>`
    const handle = core.sessions.open() as number
    try {
      core.sessions.tool(handle, 'add_box', { name: 'There', at: { x: 0, y: 0 } }, { at: AT })
      const from = performance.now()
      const said = core.sessions.tool(handle, 'import_diagram', { format: 'drawio', text }, { at: AT })
      const took = performance.now() - from
      console.log(`session imports: 3,000 boxes of a drawing in ${took.toFixed(0)} ms`)
      expect(said).toHaveProperty('answer')
      expect(took).toBeLessThan(5000)
      expect(core.sessions.state(handle).workspace.model.objects).toHaveLength(3001)
    } finally {
      core.sessions.free(handle)
    }
  })
})
