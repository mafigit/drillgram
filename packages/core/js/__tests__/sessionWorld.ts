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
//
// Here is what the specs of it share, session.spec.ts and session.*.spec.ts, a file for the tools of
// a kind, so that Vitest runs them side by side and shares them out between CI's jobs: both
// sessions, a call made in both (`inBoth`), a run of families (`runFamilies`). A file that imports
// it has the clock, the ids and the SysML worker of both set before its tests. The families several
// of them draw calls from are in sessionFamilies.ts.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, expect, vi } from 'vitest'
import { CARD, ROOT_VIEW_ID, breadcrumb, dayOf, diagramTitle, emptyWorkspace, record, startHistory, goTo, viewTitle } from '@drillgram/model'
import type { History, Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { runAgentTool } from '../../../../apps/web/src/lib/agentEditor'
import { parseAgentTool } from '../../../../apps/web/src/lib/agentTools'
import { memoryStore } from '../../../../apps/web/src/session/memoryStore'
import { sessionEditor } from '../../../../apps/web/src/session/editor'
import { openedOf } from '../../../../apps/web/src/session/session'
import type { Platform, Session } from '../../../../apps/web/src/session/session'
import { hiddenOf } from '../../../../apps/web/src/scene/reader'
import type { TagLens } from '../../../../apps/web/src/scene/reader'
import { LABEL_FONT, labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { displayListOf } from '../../../../apps/web/src/scene/drawing'
import { areaOf, partOf, wholeOf } from '../../../../apps/web/src/scene/part'
import { askedPart } from '../../../../apps/web/src/session/closeUp'
import { svgOf as listSvg } from '../../../../apps/web/src/export/svg'
import { facesUsed, parseFaces } from '../../../../apps/web/src/export/fonts'
import { fileName } from '../../../../apps/web/src/export/download'
import { canonical, firstDifference } from '../canonical'
import { loadLayoutEngine } from '../../../layout/js/index'
import type { LayoutEngine } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { ClientMeasure, Core, SessionPlatform, SessionShown, SessionState, ToolAnswer } from '../index'
import { clientCounting, coreMeasured, referenceMeasure } from './coreMeasure'
import type { CoreMeasured } from './coreMeasure'
import { drawnFor, picker } from './byName'
import { chains as runsOf, namesAlone } from './corpus'
import type { Chain } from './corpus'
import { chromium } from 'playwright-core'
import type { Browser, Page } from 'playwright-core'
import type { CardText } from '../index'
import { compareRooms, coreFits, probePage, probedFits } from './cardProbe'
import type { CardKind } from './cardProbe'
import { kindOf } from './cardKinds'
import { withSysmlWorker } from './sysmlWorker'
import { outsideClient, outsidePlatform, standInForTheOutside, withOutside } from './outside'
import type { Outside } from './outside'

export let core: Core
export let measured: CoreMeasured
/** The layout engine of the reference: the engine's own module, as the web app runs it. The core has it linked in. */
let engine: LayoutEngine
/** How often the reference had its engine arrange something, and how often that refused. */
export const arranged = { asked: 0, refused: 0 }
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
export const AT = '2026-12-21T12:00:00.000Z'
/** The day a decision is dated by (`dayOf(new Date())`, the client's own calendar), the same in both. */
export const TODAY = dayOf(new Date(AT))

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
export const roomed: CardText[] = []
/** So every card it asked of whether its text shows whole at a size a file gives it (`fitsAsTheWebApp`). */
export const fitted: { card: CardText; size: Size }[] = []
let probing: Promise<{ browser: Browser; page: Page }> | undefined

/** The cards sized since `from`, each once, compared with cardRoom.ts in Chromium. */
export async function roomsAsTheWebApp(from = 0) {
  probing ??= probePage(chromium)
  const { page } = await probing
  const cards = [...new Map(roomed.slice(from).map((card) => [JSON.stringify(card), card])).values()]
  return compareRooms(core, page, cards, kindOf)
}
/** The cards and sizes asked of since `from`, each once: how many show whole, and what cardRoom.ts's `cardFits` says otherwise in Chromium. */
export async function fitsAsTheWebApp(from = 0) {
  probing ??= probePage(chromium)
  const { page } = await probing
  const asked = [...new Map(fitted.slice(from).map((one) => [JSON.stringify([one.card, one.size]), one])).values()]
  // The session's client measures by the letter what no font of the core draws: asked again, the page does.
  const ours = await coreFits(core, page, asked)
  const there = await probedFits(page, asked.map(({ card, size }) => ({ card, sizes: [size] })))
  return { asked: asked.length, whole: ours.filter((fits) => fits === true).length, differ: asked.filter((_, i) => ours[i] !== there[i]![0]).map((one) => JSON.stringify(one).slice(0, 400)) }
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

/** What a tool said: its answer, or the words it threw; the core may also say it does not run it yet. */
export type Said = { answer: unknown } | { refused: string } | { unported: string }

/** What the client has and the reference's platform gets too: icon titles and pictures. */
interface Given {
  iconTitles: Record<string, string>
  icons: Record<string, string>
}

/**
 * The reference: a session over a store in memory, its lens, notes and lock settable as the
 * editor's are, measured with the core's widths (a label as labelSize.ts boxes it).
 */
export class Reference {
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
      cardFits: (card, size) => {
        const fits = core.text.cardFits(card as CardText, size, client)
        // Where the core does not lay the text out at a size, it asks as a session without a page does.
        if (typeof fits !== 'boolean') {
          const room = platform.cardRoom(card)
          return room.width <= size.width && room.height <= size.height
        }
        fitted.push({ card: card as CardText, size })
        return fits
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
      if (tool.name === 'export_diagram' && tool.args.format === 'svg') return { answer: this.svg(tool.args) }
      return { answer: JSON.parse(JSON.stringify(await runAgentTool(tool, this.editor, new AbortController().signal))) }
    } catch (error) {
      return { refused: (error as Error).message }
    } finally {
      fresh = undefined
    }
  }

  svg(part: Parameters<typeof askedPart>[3] = {}) {
    const workspace = this.editor.workspace()
    const icons = new Map(Object.entries(this.given.icons))
    const all = this.editor.exportScene()
    const asked = askedPart(workspace, this.editor.view().id, all, part)
    const shown = asked && partOf(all, this.measure, asked)
    const list = displayListOf(shown?.scene ?? all, { measure: this.measure, icons: new Set(icons.keys()), ...(shown && { area: shown.area }) })
    const [area, diagram_area] = [shown?.area ?? areaOf(all, this.measure, list), shown?.whole ?? wholeOf(all, this.measure)]
    const fonts = facesUsed(list, PAGE_FACES).map((face) => ({ name: face.name, weight: face.weight, range: face.range, url: faceUrl(face.file) }))
    return { file_name: fileName(viewTitle(workspace, this.editor.view().id), 'svg'), format: 'svg', area, diagram_area, text: listSvg(list, { fonts, icons }) }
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
      // No camera is set and nothing selected here: canvasSession.looks.spec.ts has those.
      camera: null,
      left: null,
      selection: { cards: [] },
    }
  }
}

/** The same start in both: a history, its cursor where it is. */
export function bothOf(history: History, client: ClientMeasure, outside?: Outside) {
  const reference = new Reference(history, client, outside)
  const opened = core.sessions.open({ history: { base: history.base, log: history.log, cursor: history.cursor, comments: history.comments } })
  if (typeof opened !== 'number') throw new Error(`the core does not open the history: ${JSON.stringify(opened)}`)
  // As the editor of a session without a tab calls a workspace nobody named (apps/web session/editor.ts `file`).
  core.sessions.set(opened, { name: 'Workspace' })
  return { reference, handle: opened }
}

standInForTheOutside()

export const coreSaid = (answer: ToolAnswer): Said => {
  if ('needs' in answer) throw new Error(`the core still needs widths: ${JSON.stringify(answer.needs)}`)
  if ('wants' in answer) throw new Error(`the core still wants: ${JSON.stringify(answer.wants)}`)
  return answer
}

/** How often a call was asked for widths before it was answered, by tool: each time with the session as it was. */
export const askedWidths = new Map<string, number>()

/**
 * A call of the core as a client makes it that measured none of its texts yet. The reference runs first and has the
 * core lay out the same cards, with the same client: the widths it gave are kept in the core, and until 2026-12-29
 * a tool that changed the session and then asked for one went unseen here. They are forgotten first; and whenever
 * widths are asked for, the session is as it was.
 */
async function fromNoWidths(handle: number, call: { name: string; args: unknown }, client: ClientMeasure, options: Parameters<Core['sessions']['toolLater']>[3], around: Parameters<Core['sessions']['toolLater']>[5]): Promise<Said> {
  const now = () => canonical(core.sessions.state(handle))
  core.text.forget()
  let before: string | undefined
  const measure: ClientMeasure = (runs) => {
    const there = now()
    before ??= there
    askedWidths.set(call.name, (askedWidths.get(call.name) ?? 0) + 1)
    return client(runs)
  }
  const state = core.sessions.state(handle)
  const said = coreSaid(await core.sessions.toolLater(handle, call.name, call.args, options, measure, around))
  if (before !== undefined) expect(before, `${call.name}: the session when it asks for widths`).toBe(canonical(state))
  if (!('answer' in said)) expect(now(), `${call.name}: the session after no answer`).toBe(canonical(state))
  return said
}

/** What a text of an agent's is called by in the arguments of the tools. */
const TEXT_KEYS = new Set(['name', 'label', 'technology', 'description', 'text', 'title', 'context', 'decision', 'consequences', 'meaning', 'state', 'group', 'tag'])
/** Signs no font of the core has: their widths are the client's. */
export const STRANGE = '≤ Ωμέγα'

/** A call with such signs at the end of its texts. */
function strangely(args: unknown): unknown {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return args
  return Object.fromEntries(Object.entries(args).map(([key, value]) => [key, TEXT_KEYS.has(key) && typeof value === 'string' && value.trim() !== '' ? `${value} ${STRANGE}` : value]))
}

/** A history from events, each recorded at the clock, refused ones passed over as a log does. */
export function historyOf(base: Workspace, events: readonly WorkspaceEvent[], by?: 'agent'): History {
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

export type { Chain }

/** Runs of cases in a test file of the corpus where each starts from what the one before left. */
export const chains = (): Chain[] => runsOf(2, 30)

/** Picks a chain by its name (byName.ts). */
export const oneChain = (from: readonly Chain[]) => picker(from, ({ name }) => name)

/** A call of a tool: its name and arguments. */
export type Call = { name: string; args: unknown } | { set: Partial<Pick<Reference, 'lens' | 'notesHidden' | 'locked' | 'given'>> }

export const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

/** A family's next call, from what the session shows now (and the reference's own reads, for ids it has no list of). */
export type FamilyOf = (random: () => number, ws: Workspace, open: string, length: number, reference: Reference) => Call
/** Changes a family's start gets besides the chain's, on the workspace where the history stands. */
export type Prepare = (random: () => number, ws: Workspace) => WorkspaceEvent[]

/** Some of a list, at least one where it has any, each once. */
export function someOf<T>(random: () => number, list: readonly T[], most = 3): T[] {
  const left = [...list]
  const out: T[] = []
  const count = 1 + Math.floor(random() * Math.min(most, Math.max(left.length, 1)))
  while (out.length < count && left.length > 0) out.push(left.splice(Math.floor(random() * left.length), 1)[0]!)
  return out
}

/** A place on the canvas: on the grid or off it, now and then out of bounds. */
export const placeOf = (random: () => number) => (random() < 0.05 ? { x: 2e6, y: 0 } : { x: Math.round(random() * 1200 - 200) + (random() < 0.3 ? 7 : 0), y: Math.round(random() * 800 - 100) })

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
export async function runFamilies<F extends string>(
  families: Record<F, FamilyOf>,
  seed: number,
  starts: number,
  prepare: Partial<Record<F, Prepare>> = {},
  /** Families that start from workspaces of their own, not the corpus's; what sees each answer compared, with the view open before; what a session finds outside itself. */
  { bases = {}, saw, outside }: { bases?: Partial<Record<F, readonly Chain[] | ((random: () => number) => Chain)>>; saw?: (name: string, answer: Record<string, unknown>, before: string, reference: Reference) => void; outside?: (random: () => number) => Outside } = {},
): Promise<Measured<F>> {
  const all = chains().filter(({ file }) => !namesAlone(file))
  expect(all.length, 'the corpus is recorded: pnpm corpus:record').toBeGreaterThan(500)
  // Each start draws from a stream of its own, and picks where it starts by the name of the chain.
  const names = Object.keys(families) as F[]
  const starting = Object.fromEntries(names.map((family) => {
    const from = bases[family] ?? all
    return [family, typeof from === 'function' ? from : oneChain(from)]
  })) as Record<F, (random: () => number) => Chain>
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
  for (let start = 0; start < starts; start++) {
    const family = names[start % names.length]!
    const random = drawnFor(`${seed} ${family} ${start}`)
    const strange = drawnFor(`${seed} ${family} ${start} strange`)
    const chain = starting[family](random)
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
        const drawn = families[family](random, now.workspace, now.view, now.length, reference)
        // Texts of an import are files: they stay as they are.
        const call = 'set' in drawn || strange() >= 0.15 || /^(import|compare)_/.test(drawn.name) ? drawn : { ...drawn, args: strangely(drawn.args) }
        const where = `${chain.file} start ${start} step ${step} ${JSON.stringify(call).slice(0, 200)}`
        if ('set' in call) {
          Object.assign(reference, call.set)
          core.sessions.set(handle, { lens: reference.lens, notesHidden: reference.notesHidden, locked: reference.locked, platform: { iconTitles: reference.given.iconTitles, icons: reference.given.icons, faces: FACES } })
          continue
        }
        if (step === 0) core.sessions.set(handle, { platform: { faces: FACES } })
        const ids = freshIds()
        const theirs = await reference.call(call.name, call.args, ids)
        const ours = await fromNoWidths(handle, call, client.measure, given(ids), around)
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

/** Both sessions from a workspace (and events after it), the same calls compared one by one. */
export async function inBoth(base: Workspace, events: readonly WorkspaceEvent[], calls: readonly (Call | ((said: Said[]) => Call))[], outside?: Outside) {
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
      const ours = await fromNoWidths(handle, call, client.measure, given(ids), around)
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
export const shop: WorkspaceEvent[] = [
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop', at: { x: 0, y: 0 } },
  { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Buyer', at: { x: 400, y: 0 } },
]
export const ids = () => historyOf(emptyWorkspace(), shop).states.at(-1)!.model.objects.map((o) => o.id)

/** A workspace written by hand: its boxes on the Overview, one beside the other, and views besides. */
export const handMade = (objects: Workspace['model']['objects'], views: Workspace['views'] = [], rest: Partial<Workspace> = {}): Workspace => {
  const empty = emptyWorkspace()
  const overview = empty.views.find((v) => v.id === ROOT_VIEW_ID)!
  const positions = Object.fromEntries(objects.map((o, i) => [o.id, { x: i * 300, y: 0 }]))
  return { ...empty, ...rest, model: { objects, connections: [] }, views: [{ ...overview, positions }, ...views] }
}
export type Answered = { answer: Record<string, unknown> }

/** What the core says it does not run: the call compared with nothing, the session as it was. */
export function coreUnported(base: Workspace, name: string, args: unknown): string {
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

/** The answer of a call, by what it said. */
export const answerOf = (said: Said | undefined) => (said as Answered).answer

/** The cards sized since `from` are the rooms cardRoom.ts gives them in Chromium, each kind named sized at least once. */
export async function expectWebAppRooms(from: number, kinds: readonly CardKind[]) {
  const { compared, unported, differ, slanted } = await roomsAsTheWebApp(from)
  expect([...differ, ...slanted], 'rooms the core gives otherwise than cardRoom.ts in Chromium').toEqual([])
  expect(Object.fromEntries(unported), 'cards the core did not size').toEqual({})
  for (const kind of kinds) expect(compared.get(kind) ?? 0, `cards of ${kind} sized`).toBeGreaterThan(0)
}

/** The tools of slice 3d (#119): OCL constraints written, changed and checked (UML 10/15). */
export const CONSTRAINT_TOOLS = ['add_constraint', 'edit_constraint', 'check_constraints'] as const

/** Whether a tool's answers are compared in the order of their keys as well. */
function inOrder(name: string): boolean {
  return name === 'create_view' || name === 'import_sysml' || name === 'import_diagram' || (CONSTRAINT_TOOLS as readonly string[]).includes(name)
}

/** What the user's other workspaces hold: people and systems alike in name, parts inside, one that cannot be read, two of one name. */
export const changeOf = (event: WorkspaceEvent, id = 0) => ({ id: `e-${id}`, type: 'change', at: AT, event })
export const boxAdded = (kind: string, name: string, x: number, details?: Record<string, unknown>, view: string = ROOT_VIEW_ID) => ({ type: 'objectAdded', view, kind, name, at: { x, y: 0 }, ...(details && { details }) }) as WorkspaceEvent
export const joined = (from: string, to: string, label?: string, technology?: string, view: string = ROOT_VIEW_ID) => ({ type: 'connected', view, from, to, ...(label !== undefined && { label }), ...(technology !== undefined && { technology }) }) as WorkspaceEvent
export const countUp = (of: Map<string, number>, key: string) => of.set(key, (of.get(key) ?? 0) + 1)
