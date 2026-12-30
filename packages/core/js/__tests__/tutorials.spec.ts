// The agent's tools of the tutorials in the core (#119, slice 5; src/session/lesson.rs) against the
// web app's own: `runAgentTool` on `useLesson`, over a store in memory, its bookmarks in a stand-in
// for the browser's storage. After every call the answer, the workspace, its log with who made each
// change, the open view, the panel, the preview and the bookmarks are compared.
//
// The learner's own moves in the lesson (Next, Back, an answer, a step of the outline, Close) are
// the client's: the reference makes them, and the core is told as a client tells it, by the
// bookmarks it brings with the next call. The check the lesson runs by itself 150 ms after a change
// is held back, since the core checks when it is asked: `watched` plays the same with it run.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { CARD, ROOT_VIEW_ID, applyEvent, emptyWorkspace, partStart, startHistory, stepAt, walkCourse } from '@drillgram/model'
import type { History, Nav, Quiz, QuizAnswer, Size, StepPlace, Workspace, WorkspaceEvent } from '@drillgram/model'
import { runAgentTool } from '../../../../apps/web/src/lib/agentEditor'
import type { AgentEditor } from '../../../../apps/web/src/lib/agentEditor'
import { parseAgentTool } from '../../../../apps/web/src/lib/agentTools'
import { memoryStore } from '../../../../apps/web/src/session/memoryStore'
import { sessionEditor } from '../../../../apps/web/src/session/editor'
import { LABEL_FONT, labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import { keyList } from '../../../../apps/web/src/export/key'
import { useLesson } from '../../../../apps/web/src/composables/useLesson'
import type { Lesson } from '../../../../apps/web/src/composables/useLesson'
import type { Bookmark } from '../../../../apps/web/src/tutorials/bookmark'
import { COURSES } from '../../../../apps/web/src/tutorials/catalogue'
import { fixtureTutorial } from '../../../../apps/web/src/tutorials/fixture/course'
import { c4Tutorial } from '../../../../apps/web/src/tutorials/c4/course'
import { loadLayoutEngine } from '../../../layout/js/index'
import { courseFile } from '../courses'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core, TextRole, TutorialsTold } from '../index'
import { clientCounting, coreMeasured, referenceMeasure } from './coreMeasure'
import { pick, seeded } from './courseEdits'
import type { Random } from './courseEdits'
import { drawnFor } from './byName'
import { courseShown } from '../../../../apps/web/src/session/courseCards'
import { lessonShown } from '../../../../apps/web/src/session/lessonShown'
import type { LessonOpen, LessonShown } from '../../../../apps/web/src/session/lessonShown'
import { quizAnswer, quizDraft, quizPressed } from '../../../../apps/web/src/session/quizShown'
import type { QuizDraft, QuizPress } from '../../../../apps/web/src/session/quizShown'
import { bookmarkOf } from '../../../../apps/web/src/tutorials/bookmark'
import { courseAfter } from '../../../../apps/web/src/tutorials/catalogue'

// What the lesson's modules ask of the page as they load.
vi.hoisted(() => {
  globalThis.addEventListener ??= () => {}
})
// The user's list of workspaces needs a page and a server: here it is empty but while a lesson is shown (`lessonsShown`).
const others = vi.hoisted(() => ({ value: [] as { id: string; name: string; role: string }[] }))
vi.mock('../../../../apps/web/src/composables/useWorkspaces', () => ({ useWorkspaces: () => ({ workspaces: others }), withLog: async () => { throw new Error('no other workspace is made here') } }))

/** The clock of every change, in both. */
const AT = '2026-12-21T12:00:00.000Z'
/** The workspace that is open. */
const HERE = 'workspace-1'
const KEY = 'drillgram.tutorials'

let core: Core
let measured: ReturnType<typeof coreMeasured>
let file: unknown
let fileAsked = 0
const kept = new Map<string, string>()
/** The layout engine of the reference, its own module: the core has it linked in. */
let engine: Awaited<ReturnType<typeof loadLayoutEngine>>
beforeAll(async () => {
  engine = await loadLayoutEngine(await readFile(new URL('../../../layout/pkg/tidy_layout.wasm', import.meta.url)))
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  measured = coreMeasured(core)
  file = await courseFile()
  vi.stubGlobal('window', { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) } })
  // The lesson watches where the learner is to check by itself, which `worked` never tells it.
  const warn = console.warn
  vi.spyOn(console, 'warn').mockImplementation((...said: unknown[]) => (String(said[0]).includes('Invalid watch source') ? undefined : warn(...said)))
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'], now: new Date(AT) })
})
afterAll(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
beforeEach(() => kept.clear())

/** What is under way in the reference and nobody waits for (a view that opens) comes to its end. */
const settled = async () => {
  for (let turn = 0; turn < 3; turn++) await new Promise((done) => setImmediate(done))
}
type Said = { answer: unknown } | { refused: string } | { unported: string }
type Bookmarks = Record<string, Bookmark>
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const PREVIEWS = ['none', 'greyscale', 'protanopia', 'deuteranopia', 'tritanopia']

/** A value worked out each time it is read, in the place of a computed one: nothing here waits for it to change. */
const worked = <T>(value: () => T) => ({
  get value() {
    return value()
  },
})

/** The web app's tab: the lesson beside the canvas and the agent's tools on it. */
class Reference {
  store: ReturnType<typeof memoryStore>
  view = ROOT_VIEW_ID
  panel?: string
  preview = 'none'
  editor!: AgentEditor
  lesson!: Lesson
  fits = 0

  constructor(start: Workspace | History) {
    const store = memoryStore(start, () => AT)
    // Saving takes longer than a view takes to open, as in the browser.
    this.store = { ...store, dispatchSaved: async (event, by) => { store.dispatch(event, by); await settled(); return true } }
    this.open()
  }

  /** The tab opened, or loaded again. */
  open() {
    const client = clientCounting(measured)
    const measure = referenceMeasure(core, measured, client.measure)
    const editor = sessionEditor(
      { store: this.store, viewId: () => this.view, navigate: async (id) => void (this.view = id), lens: () => ({ focus: [], hidden: [] }), notesHidden: () => false, locked: () => false },
      {
        cardRoom: (card: unknown) => {
          const room = core.text.cardRoom(card as never, client.measure) as Size
          return room.width === CARD.width && room.height === CARD.height ? CARD : room
        },
        labelSize: (text: string) => labelBox(measure(text, LABEL_FONT)),
        engine: () => engine,
        iconTitle: (name: string) => name,
      } as never,
    )
    const nav = (): Nav => ({ view: editor.view().id, ...(this.panel !== undefined && { panel: this.panel }), ...(this.preview !== 'none' && { preview: this.preview }) }) as Nav
    const keyEntries = () => keyList(editor.diagramKey()).map(({ id, words }) => ({ id, words }))
    this.lesson = useLesson({
      store: this.store,
      workspace: HERE,
      router: { push: async () => {} },
      nav: worked(nav),
      keyEntries: worked(keyEntries),
      go: (to: Partial<Nav>) => this.go(to),
      closePanel: () => (this.panel = undefined),
      fit: () => void this.fits++,
    } as unknown as Parameters<typeof useLesson>[0])
    this.editor = Object.assign(editor, { tutorials: { lesson: this.lesson, workspace: HERE } })
  }

  /** `lessonGo` of DiagramEditor.vue: the router opens a view after a while, a panel opens at once after it. */
  private async go(to: Partial<Nav>) {
    if (to.view && to.view !== this.editor.view().id) {
      await new Promise((done) => setImmediate(done))
      this.view = to.view
    }
    if (to.panel === 'none') this.panel = undefined
    else if (['hints', 'history', 'tags', 'decisions'].includes(to.panel!)) this.panel = to.panel
    if (PREVIEWS.includes(to.preview!)) this.preview = to.preview!
  }

  async call(name: string, args: unknown): Promise<Said> {
    try {
      const tool = await parseAgentTool({ name, args })
      return { answer: plain(await runAgentTool(tool, this.editor, new AbortController().signal)) }
    } catch (error) {
      return { refused: (error as Error).message }
    } finally {
      await settled()
    }
  }

  bookmarks = (): Bookmarks => JSON.parse(kept.get(KEY) ?? '{}') as Bookmarks
}

/** A client of the core: it keeps the bookmarks, shows what the core says and tells it what is open. */
class Client {
  handle: number
  bookmarks: Bookmarks = {}
  panel?: string
  preview = 'none'
  /** Told to show the diagram whole, since the two were compared last. */
  fit = false

  constructor(start: Workspace | History) {
    this.handle = this.opened(start)
  }
  opened(start: Workspace | History): number {
    const history = 'log' in start ? start : startHistory(start)
    const handle = core.sessions.open({ history: { base: history.base, log: history.log, cursor: history.cursor, comments: history.comments } })
    if (typeof handle !== 'number') throw new Error(JSON.stringify(handle))
    return handle
  }
  /** The tab loaded again: a session of its own on the same history, the view, panel and preview as they were. */
  reload(history: History) {
    const { view } = core.sessions.state(this.handle)
    core.sessions.free(this.handle)
    this.handle = this.opened(history)
    core.sessions.set(this.handle, { view } as never)
  }

  async call(name: string, args: unknown): Promise<Said> {
    const answer = await core.sessions.toolLater(this.handle, name, args, { at: AT, day: AT.slice(0, 10) }, clientCounting(measured).measure, {
      tutorials: () => ({ workspace: HERE, bookmarks: plain(this.bookmarks), ...(this.panel !== undefined && { panel: this.panel }), ...(this.preview !== 'none' && { preview: this.preview }) }),
      courses: () => {
        fileAsked++
        return file
      },
    })
    if ('unported' in answer) return answer
    const { tutorials, ...said } = answer
    if (tutorials) this.show(tutorials)
    return said
  }

  /** What the core leaves a client to do. */
  private show(told: TutorialsTold) {
    if (told.fit) this.fit = true
    // Kept as the web app does (`keepBookmark`), which leaves out what is no bookmark.
    if (told.bookmark) this.bookmarks = { ...Object.fromEntries(Object.entries(this.bookmarks).filter(([, one]) => Array.isArray(one?.finished))), [told.bookmark.course as string]: told.bookmark as unknown as Bookmark }
    if (told.view !== undefined && told.view !== core.sessions.state(this.handle).view) throw new Error(`told to open ${told.view}, which the session is not at`)
    if (told.panel !== undefined) this.panel = told.panel === 'none' ? undefined : told.panel
    if (told.preview !== undefined) this.preview = told.preview
  }
}

/** What was compared: calls by tool, refusals by their words, moves of the learner's. */
const counted = { calls: {} as Record<string, number>, refused: new Map<string, number>(), moves: {} as Record<string, number>, plays: 0 }
const count = (of: Record<string, number>, what: string) => void (of[what] = (of[what] ?? 0) + 1)

const rightAnswer = (quiz: Quiz, ws: Workspace): QuizAnswer => {
  if (quiz.type === 'choose') return { type: 'choose', chosen: quiz.options.filter((option) => option.right).map((option) => option.id) }
  if (quiz.type === 'sort') return { type: 'sort', groups: Object.fromEntries(quiz.cards.map((card) => [card.id, card.group])) }
  if (quiz.type === 'order') return { type: 'order', order: quiz.items.map((item) => item.id) }
  return { type: 'pick', picked: [...quiz.right(ws)] }
}

/** The lessons shown on both: what of a panel was there, by its name. */
const shownCount = { panels: 0, presses: 0, answers: 0, parts: {} as Record<string, number> }
const counting = (shown: LessonShown) => {
  const there = (what: string, is: unknown) => is && count(shownCount.parts, what)
  const { outline, end, step, foot } = shown
  there('outline', outline)
  there('a jump asked', outline?.asks)
  for (const [words, name] of [[' opens a new', 'jump: new'], [' opens your workspace', 'jump: own there'], [" opens the course's", 'jump: there'], [' replaces your own', 'jump: own here'], [' replaces the diagram', 'jump: here']] as const) there(name, outline?.asks?.says.includes(words))
  there('end', end)
  there('end, all done', end?.done)
  there('end, the next course', end?.buttons.some((button) => button.course))
  there('pair again', step?.pairAgain)
  there('why', step?.checks.some((check) => check.why))
  there('all passed', shown.passed)
  there('clues', step?.clues.length)
  there('remember', step?.remember)
  const quiz = step?.quiz
  if (quiz) there(quiz.type, true)
  there('feedback', quiz?.feedback)
  there('feedback, a last line', quiz?.feedback?.last)
  there('found', quiz?.pick?.found)
  if (foot && 'asks' in foot) there(foot.asks.about, true)
  else there('finish', foot?.buttons.some((button) => button.key === 'finish'))
}

/** Both, side by side. */
class Both {
  readonly reference: Reference
  readonly client: Client
  /** What was done so far, said where the two differ. */
  readonly trace: string[] = []
  constructor(start: Workspace | History = emptyWorkspace(), readonly watched = false) {
    this.reference = new Reference(start)
    this.client = new Client(start)
  }
  close() {
    core.sessions.free(this.client.handle)
  }

  /** What each holds now, the same. */
  same(after: string) {
    const { store, view, panel, preview, bookmarks } = this.reference
    const state = core.sessions.state(this.client.handle)
    const history = store.history.value
    const reference = { view, panel, preview, bookmarks: bookmarks(), cursor: history.cursor, log: history.log, workspace: store.workspace.value }
    const ours = { view: state.view, panel: this.client.panel, preview: this.client.preview, bookmarks: this.client.bookmarks, cursor: state.cursor, log: state.log, workspace: state.workspace }
    const difference = firstDifference(plain(ours), plain(reference))
    // Whether the faults of a step were shown, the diagram whole.
    const [fit, fits] = [this.client.fit, this.reference.fits > 0]
    this.client.fit = false
    this.reference.fits = 0
    if (fit !== fits) throw new Error(`after ${after} the core ${fit ? 'shows' : 'does not show'} the diagram whole, and the reference does${fits ? '' : ' not'}`)
    if (difference) throw new Error(`after ${after} the core and the reference differ: ${JSON.stringify(difference).slice(0, 1500)}`)
  }

  /** A tool called on both: what it says. */
  async call(name: string, args: unknown = {}): Promise<Said> {
    const after = `${name} ${JSON.stringify(args)}`
    this.trace.push(after)
    const theirs = await this.reference.call(name, args)
    const ours = await this.client.call(name, args)
    const difference = firstDifference(plain(ours), plain(theirs))
    if (difference) throw new Error(`${after}: the core and the reference differ: ${JSON.stringify(difference).slice(0, 1500)}`)
    count(counted.calls, name)
    if ('refused' in theirs) counted.refused.set(theirs.refused, (counted.refused.get(theirs.refused) ?? 0) + 1)
    if (this.watched) await this.wait()
    this.same(after)
    // The checks of the web's lesson are of now after these alone; the core runs them as it is asked.
    if ('answer' in theirs && (this.watched || ['tutorial_status', 'check_tutorial_step', 'solve_tutorial_step', 'load_tutorial_checkpoint', 'start_tutorial'].includes(name))) await this.shown()
    return theirs
  }
  async answer(name: string, args: unknown = {}): Promise<Record<string, unknown>> {
    const said = await this.call(name, args)
    if (!('answer' in said)) throw new Error(`${name}: ${JSON.stringify(said)}`)
    return said.answer as Record<string, unknown>
  }

  /**
   * The panel of the lesson, its checks run last on both: what it says and offers, by seed with this and that open in it and
   * among other workspaces of the learner's, and a quiz worked at press by press.
   */
  async shown(rounds = 1) {
    const { reference, client } = this
    const { lesson, store } = reference
    const course = lesson.tutorial.value
    if (!course || !lesson.bookmark.value?.open) return
    for (let round = 0; round < rounds; round++) {
      const random = drawnFor(`lesson shown ${shownCount.panels}`)
      const chance = (of: number) => random() < of
      const names = [...COURSES.map(({ name }) => name), ...course.modules.flatMap(({ fresh }) => (fresh ? [fresh.name] : []))]
      others.value = [HERE, 'workspace-2', 'w3', 'w4'].filter(() => chance(0.5)).map((id) => ({ id, name: chance(0.6) ? pick(random, names) : 'Mine', role: chance(0.8) ? 'owner' : 'editor' }))
      const open: LessonOpen = {
        hints: Math.floor(random() * 4),
        ...(chance(0.2) && { gate: true }),
        ...(chance(0.3) && { back: true, going: chance(0.3) }),
        ...(chance(0.4) && { outline: true, ...(chance(0.6) && { jump: Math.floor(random() * (course.modules.length + 1)) }), unfolded: Object.fromEntries((lesson.entry.value?.parts ?? []).filter(() => chance(0.3)).map(({ title }) => [title, chance(0.5)])) }),
        ...(chance(0.15) && { ended: true }),
        ...(chance(0.3) && { picking: true }),
        ...(chance(0.1) && { solving: true }),
        ...(chance(0.2) && { lit: true }),
      }
      const touch = chance(0.4)
      const ws = store.workspace.value
      const next = courseAfter(course.id)
      const theirs = (quiz?: QuizDraft): LessonShown =>
        plain(
          lessonShown({
            entry: lesson.entry.value,
            course,
            place: lesson.place.value,
            bookmark: lesson.bookmark.value,
            checks: lesson.checks.value,
            result: lesson.result.value,
            done: lesson.done,
            jumpPlace: lesson.jumpPlace,
            ...(next && { next: { course: next.id, says: courseShown(next, bookmarkOf(next.id), others.value).buttons.at(-1)!.about } }),
            open,
            quiz,
            nameOf: (id) => ws.model.objects.find((o) => o.id === id)?.name ?? id,
            touch,
          })!,
        )
      const before = JSON.stringify(core.sessions.state(client.handle))
      const ours = (quiz?: QuizDraft) =>
        core.sessions.lesson(
          client.handle,
          {
            tutorials: { workspace: HERE, bookmarks: plain(client.bookmarks), ...(client.panel !== undefined && { panel: client.panel }), ...(client.preview !== 'none' && { preview: client.preview }) },
            workspaces: others.value,
            open,
            touch,
            ...(quiz && { quiz }),
          },
          clientCounting(measured).measure,
        ) as LessonShown
      const compare = (what: string, quiz?: QuizDraft) => {
        const [a, b] = [ours(quiz), theirs(quiz)]
        if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`the lesson shown ${what}: the core and the web differ: ${JSON.stringify(firstDifference(a, b) ?? 'the order of keys').slice(0, 1500)}\n${JSON.stringify({ open, touch, others: others.value, quiz })}`)
        shownCount.panels++
        counting(b)
        return b
      }
      compare('as it is')
      const step = lesson.step.value!
      if (step.kind === 'quiz' && !open.ended) {
        const { quiz } = step
        const answer = lesson.answer.value
        let draft: QuizDraft | undefined
        for (let press = 0; press < 5 && quiz.type !== 'pick'; press++) {
          const of = draft ?? quizDraft(quiz, answer)
          const id = (from: readonly { id: string }[]) => pick(random, from).id
          const by: QuizPress =
            quiz.type === 'choose' ? { choose: id(quiz.options) } : quiz.type === 'order' ? { move: id(quiz.items), by: chance(0.5) ? 1 : -1 } : chance(0.4) ? { hold: id(quiz.cards) } : { put: id(quiz.groups), ...(chance(0.6) && { card: id(quiz.cards) }) }
          const pressed = quizPressed(quiz, of, by)
          const said = core.sessions.quizPressed(client.handle, { course: course.id, step: step.id, press: by, ...(draft && { quiz: draft }), ...(answer && { answer }) })
          const difference = firstDifference(plain(said), plain({ quiz: pressed }))
          if (difference) throw new Error(`a press in the quiz ${step.id}: ${JSON.stringify(difference)}`)
          shownCount.presses++
          draft = plain(pressed)
          const whole = quizAnswer(quiz, draft)
          if (whole) shownCount.answers++
          if (whole && answer && chance(0.3)) draft.checked = plain(answer)
          compare(`after ${JSON.stringify(by)}`, draft)
        }
      }
      if (JSON.stringify(core.sessions.state(client.handle)) !== before) throw new Error('the lesson shown changed the session')
    }
    others.value = []
  }

  /** The lesson's own check, 150 ms after a change; a client that has none asks for it with a call. */
  async wait() {
    const { lesson } = this.reference
    lesson.checkNow()
    if (lesson.tutorial.value && lesson.bookmark.value?.open) await this.client.call('tutorial_status', {})
  }

  /**
   * A move of the learner's in the lesson: the reference makes it, and the client of the core keeps
   * what a client keeps of it: another step, or the bookmark as the press left it. The core goes
   * along with the next call.
   */
  async move(name: string, move: (lesson: Lesson) => unknown) {
    const { lesson } = this.reference
    const before = lesson.bookmark.value?.step
    await move(lesson)
    this.trace.push(`the learner: ${name}, ${before} to ${lesson.bookmark.value?.step}`)
    await settled()
    count(counted.moves, name)
    const course = lesson.bookmark.value!.course
    const now = this.reference.bookmarks()[course]!
    if (now.step !== before) this.client.bookmarks[course] = { ...this.client.bookmarks[course]!, step: now.step! }
    else this.client.bookmarks[course] = plain(now)
    if (this.client.panel !== undefined && this.reference.panel === undefined && name === 'next') this.client.panel = undefined
    await this.call('tutorial_status')
  }
  /** What is open beside the canvas, by the learner. */
  show({ panel, preview }: { panel?: string | null; preview?: string }) {
    if (panel !== undefined) this.reference.panel = this.client.panel = panel ?? undefined
    if (preview !== undefined) this.reference.preview = this.client.preview = preview
  }
  /** The bookmarks of the browser, in both. */
  keep(bookmarks: Record<string, unknown>) {
    kept.set(KEY, JSON.stringify(bookmarks))
    this.client.bookmarks = plain(bookmarks) as Bookmarks
  }
  async reload() {
    this.trace.push('loaded again')
    const history = this.reference.store.history.value
    this.reference.open()
    await settled()
    this.client.reload(history)
    // A client with a lesson of its own has the core's open with it, by a call that reads it.
    if (this.reference.lesson.tutorial.value) await this.call('tutorial_status')
  }

  get step() {
    return this.reference.lesson.step.value!
  }
  /** The right answer of the open quiz. */
  right(): QuizAnswer {
    if (this.step.kind !== 'quiz') throw new Error('no quiz')
    return rightAnswer(this.step.quiz, this.reference.store.workspace.value)
  }
}
const played = async (run: (both: Both) => Promise<void>, start?: Workspace | History, watched = false) => {
  const both = new Both(start, watched)
  counted.plays++
  try {
    await run(both)
  } catch (error) {
    throw new Error(`${(error as Error).message}\nafter:\n${both.trace.slice(-12).join('\n')}`, { cause: error })
  } finally {
    both.close()
  }
}

describe('a course played from its start to its end', () => {
  /** Every step as a learner with an agent goes: read, checked while open, done for them, answered; the next module by its checkpoint where it is done in another workspace. */
  const through = async (both: Both, course: string) => {
    await both.answer('list_tutorials')
    let status = await both.answer('start_tutorial', { tutorial_id: course })
    const { lesson } = both.reference
    for (let at = 0; at < 200; at++) {
      const { step } = both
      await both.call('check_tutorial_step')
      const said = await both.call('solve_tutorial_step')
      if (step.kind === 'quiz') {
        await both.move('answer', (one) => one.answerQuiz(both.right()))
      } else if (step.kind !== 'read') expect(said, step.id).toMatchObject({ answer: { done: true } })
      status = await both.answer('tutorial_status')
      if (lesson.last.value) break
      const next = lesson.place.value.module + 1
      const fresh = lesson.tutorial.value!.modules[next]?.fresh !== undefined
      if (lesson.lastOfModule.value && fresh) await both.answer('load_tutorial_checkpoint', { module: next, overwrite: true })
      else await both.move('next', (one) => one.forward(true))
    }
    expect(status.steps_done).toBe(status.steps)
    await both.move('finish', (one) => one.finish())
    await both.answer('list_tutorials')
    // The last step as its panel shows it, and the end with nothing left open.
    await both.shown(60)
  }
  it('is the same: the fixture', () => played((both) => through(both, 'fixture')))
  it('is the same: the C4 course', () => played((both) => through(both, 'c4')))
  it('is the same with the check the lesson runs by itself', () => played((both) => through(both, 'fixture'), undefined, true))
})

/** A bookmark as the web app keeps a new one, with more of it. */
const bookmark = (course: string, more: Record<string, unknown> = {}) => ({ course, workspace: HERE, open: true, finished: [], seeded: [], answers: {}, ...more })
const courseOf = async (id: string) => (await COURSES.find((one) => one.id === id)!.load!())!
/** One course opened by an agent, a module of it loaded. */
const at = async (both: Both, course: string, module = 0) => {
  await both.answer('start_tutorial', { tutorial_id: course })
  if (module > 0) await both.answer('load_tutorial_checkpoint', { module, overwrite: true })
}

describe('the tools refuse in the same words', () => {
  it('in a workspace of no course', () => played(async (both) => {
    for (const name of ['tutorial_status', 'check_tutorial_step', 'solve_tutorial_step']) expect(await both.call(name)).toEqual({ refused: expect.stringMatching(/^This workspace is no tutorial's\./) })
    expect(await both.call('load_tutorial_checkpoint', { module: 1 })).toHaveProperty('refused')
    // Another workspace's bookmark is none of this one's.
    both.keep({ c4: { ...bookmark('c4'), workspace: 'workspace-2' } })
    expect(await both.call('tutorial_status')).toHaveProperty('refused')
    expect(await both.answer('list_tutorials')).toMatchObject({ tutorials: [{ started: false }, { started: true, here: false }] })
  }))
  it('a course that is not there, one that is not written, and a workspace with boxes', () => played(async (both) => {
    expect(await both.call('start_tutorial', { tutorial_id: 'nope' })).toEqual({ refused: 'There is no tutorial nope: list_tutorials names them.' })
    ;(COURSES as (typeof COURSES)[number][]).push({ id: 'later', name: 'Later', about: 'Not written yet.', minutes: 5 })
    const before = file
    try {
      file = await courseFile()
      core.courses.step({ courses: file, course: 'c4', step: 'why-lines', workspace: emptyWorkspace() })
      expect(await both.call('start_tutorial', { tutorial_id: 'later' })).toEqual({ refused: '"Later" is not ready yet: list_tutorials says which can be taken (available).' })
      expect(await both.answer('list_tutorials')).toMatchObject({ tutorials: [{}, {}, { id: 'later', available: false }] })
    } finally {
      ;(COURSES as (typeof COURSES)[number][]).pop()
      file = before
      core.courses.step({ courses: file, course: 'c4', step: 'why-lines', workspace: emptyWorkspace() })
    }
    await both.call('add_box', { name: 'Shop' })
    expect(await both.call('start_tutorial', { tutorial_id: 'c4' })).toEqual({ refused: expect.stringMatching(/^start_tutorial works only in an empty workspace/) })
  }))
  it('arguments that are none', () => played(async (both) => {
    await at(both, 'fixture')
    for (const [name, args] of [
      ['start_tutorial', {}], ['start_tutorial', { tutorial_id: '' }], ['start_tutorial', { tutorial_id: 3 }], ['start_tutorial', { tutorial_id: 'c4', more: 1 }],
      ['load_tutorial_checkpoint', {}], ['load_tutorial_checkpoint', { module: -1 }], ['load_tutorial_checkpoint', { module: 1.5 }], ['load_tutorial_checkpoint', { module: '1' }], ['load_tutorial_checkpoint', { module: 1001 }], ['load_tutorial_checkpoint', { module: 0, overwrite: 'yes' }],
      ['solve_tutorial_step', []],
    ] as const) expect(await both.call(name, args), `${name} ${JSON.stringify(args)}`).toHaveProperty('refused')
    // What a tool does not know is passed over.
    for (const name of ['list_tutorials', 'tutorial_status', 'check_tutorial_step']) await both.answer(name, { more: 1 })
  }))
  it('a quiz, a module that is not there, and a diagram of the learner’s own', () => played(async (both) => {
    await at(both, 'fixture')
    const { lesson } = both.reference
    const seen = new Set<string>()
    for (const module of lesson.tutorial.value!.modules.keys()) {
      await both.answer('load_tutorial_checkpoint', { module, overwrite: true })
      for (const step of lesson.tutorial.value!.modules[module]!.steps) {
        seen.add(step.kind)
        const works = step.kind === 'do' || step.kind === 'fix'
        expect(await both.call('check_tutorial_step'), step.id).toHaveProperty(works ? 'answer' : 'refused')
        expect(await both.call('solve_tutorial_step'), step.id).toHaveProperty(works ? 'answer' : 'refused')
        if (!lesson.lastOfModule.value) await both.move('next', (one) => one.forward(true))
      }
    }
    expect([...seen].sort()).toEqual(['do', 'fix', 'quiz'])
    const last = lesson.tutorial.value!.modules.length - 1
    expect(await both.call('load_tutorial_checkpoint', { module: last + 1 })).toEqual({ refused: `"How courses work" has no module ${last + 1}: its modules are 0 to ${last}.` })
    const own = lesson.tutorial.value!.modules.findIndex((one) => one.fresh)
    await both.answer('load_tutorial_checkpoint', { module: own, overwrite: true })
    if (both.reference.store.workspace.value.model.objects.length === 0) await both.answer('add_box', { name: 'My shop' })
    expect(await both.call('load_tutorial_checkpoint', { module: 0 })).toEqual({ refused: expect.stringMatching(/^This workspace holds the user's own diagram/) })
    expect(await both.call('load_tutorial_checkpoint', { module: 0, overwrite: false })).toHaveProperty('refused')
    await both.answer('load_tutorial_checkpoint', { module: 0, overwrite: true })
  }))
  it('a client without tutorials, before it is asked for the courses', async () => {
    const other = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const handle = other.sessions.open() as number
    for (const name of ['list_tutorials', 'start_tutorial', 'tutorial_status']) {
      const args = name === 'start_tutorial' ? { tutorial_id: 'c4' } : {}
      expect(other.sessions.tool(handle, name, args)).toEqual({ wants: [{ want: 'tutorials' }, { want: 'courses' }] })
      const said = other.sessions.tool(handle, name, args, { tutorials: null })
      const reference = new Reference(emptyWorkspace())
      delete reference.editor.tutorials
      expect(said).toEqual(await reference.call(name, args))
      expect(said).toEqual({ refused: 'This tab has no tutorials: open the workspace in the editor, not as a guest or read-only.' })
    }
    // The file goes across once, and serves every session of the core.
    const tutorials = { workspace: HERE, bookmarks: {} }
    expect(other.sessions.tool(handle, 'list_tutorials', {}, { tutorials })).toEqual({ wants: [{ want: 'courses' }] })
    expect(other.sessions.tool(handle, 'list_tutorials', {}, { tutorials, courses: file })).toHaveProperty('answer')
    expect(other.sessions.tool(other.sessions.open() as number, 'list_tutorials', {}, { tutorials })).toHaveProperty('answer')
  })
})

describe('the lesson goes along with the learner and the log', () => {
  it('a step undone is not done any more, and done again it is', () => played(async (both) => {
    await at(both, 'c4', 2)
    await both.move('step', (one) => one.openStep(stepAt(both.reference.lesson.tutorial.value!, 'vocab-nest')!))
    for (let turn = 0; turn < 3; turn++) {
      await both.answer('solve_tutorial_step')
      await both.answer('move_history', { action: 'undo' })
      await both.answer(turn === 1 ? 'tutorial_status' : 'check_tutorial_step')
      await both.answer('move_history', { action: turn === 2 ? 'undo' : 'redo' })
      await both.answer('check_tutorial_step')
    }
  }))
  it('a step that asks after what was done, not after what is, is open again once that is undone', () => played(async (both) => {
    await at(both, 'c4', 9)
    while (both.step.id !== 'runtime-back') {
      if (both.step.kind !== 'quiz') await both.call('solve_tutorial_step')
      await both.move('next', (one) => one.forward(true))
    }
    await both.answer('solve_tutorial_step')
    expect(await both.answer('check_tutorial_step')).toMatchObject({ done: true })
    await both.answer('move_history', { action: 'undo' })
    expect(await both.answer('check_tutorial_step')).toMatchObject({ done: false })
    await both.answer('move_history', { action: 'redo' })
    expect(await both.answer('check_tutorial_step')).toMatchObject({ done: true })
  }))
  it('an action that was done stays done while its step is open, another check of it failing', () => played(async (both) => {
    await at(both, 'c4', 14)
    await both.move('step', (one) => one.openStep(stepAt(both.reference.lesson.tutorial.value!, 'scale-rename')!))
    const { views, model } = both.reference.store.workspace.value
    const console = model.objects.find((o) => o.name === 'Ops Console')!
    const { id: view } = views.find((one) => one.scope === console.parent && !one.flow && !one.name)!
    await both.answer('open_view', { view_id: view })
    await both.answer('add_box', { kind: 'container', name: 'Ops Console' })
    await both.answer('edit_box', { box_id: console.id, name: 'Staff Console' })
    const checks = async () => ((await both.answer('check_tutorial_step')).checks as { pass: boolean }[]).map((check) => check.pass)
    expect(await checks()).toEqual([false, true])
    await both.answer('edit_box', { box_id: console.id, name: 'Ops Console' })
    expect(await checks()).toEqual([false, true])
  }))
  it('a step done with nothing in the log stays done when the diagram changes, there being nothing to undo', async () => {
    const both = new Both()
    await at(both, 'c4', 2)
    await both.move('step', (one) => one.openStep(stepAt(both.reference.lesson.tutorial.value!, 'vocab-platform')!))
    await both.answer('solve_tutorial_step')
    const ws = both.reference.store.workspace.value
    both.close()
    // As a log is that was cut short: all of it in the base.
    await played(async (again) => {
      again.keep({ c4: bookmark('c4', { step: 'vocab-platform', loaded: 2, finished: ['vocab-words'] }) })
      again.reference.open()
      await settled()
      await again.answer('tutorial_status')
      await again.move('step', (one) => one.openStep(stepAt(again.reference.lesson.tutorial.value!, 'vocab-platform')!))
      expect(await again.answer('check_tutorial_step')).toMatchObject({ step_id: 'vocab-platform', done: true })
      const platform = ws.model.objects.find((o) => o.name === 'Ride Platform')!.id
      await again.answer('edit_box', { box_id: platform, description: '' })
      expect(await again.answer('check_tutorial_step')).toMatchObject({ done: true })
      await again.answer('move_history', { action: 'undo' })
      await again.answer('check_tutorial_step')
    }, startHistory(ws))
  })
  it('a part of the course that is done opens again at its last step, not in the part after it', () => played(async (both) => {
    await at(both, 'fixture')
    const { lesson } = both.reference
    while (!(lesson.lastOfModule.value && lesson.tutorial.value!.modules[lesson.place.value.module + 1]!.fresh)) {
      if (both.step.kind === 'quiz') await both.move('answer', (one) => one.answerQuiz(both.right()))
      else await both.call('solve_tutorial_step')
      await both.move('next', (one) => one.forward(true))
    }
    if (both.step.kind === 'quiz') await both.move('answer', (one) => one.answerQuiz(both.right()))
    else await both.call('solve_tutorial_step')
    const { module, index } = lesson.place.value
    await both.reload()
    expect(both.reference.lesson.place.value).toEqual({ module, index })
    expect((await both.answer('tutorial_status')).modules).toMatchObject([{ done: true }, { done: true }, { done: false }])
  }))
  it('a jump undone, to the start of the log and back', () => played(async (both) => {
    await at(both, 'c4', 4)
    await both.move('next', (one) => one.forward(true))
    await both.answer('solve_tutorial_step')
    await both.answer('move_history', { action: 'go_to', position: 1 })
    await both.answer('tutorial_status')
    await both.answer('load_tutorial_checkpoint', { module: 4 })
    await both.answer('load_tutorial_checkpoint', { module: 4 })
    await both.answer('move_history', { action: 'undo' })
    await both.move('next', (one) => one.forward(true))
    await both.answer('solve_tutorial_step')
  }))
  it('a jump forgets the steps from its module on, and says a course finished once is not complete', () => played(async (both) => {
    await at(both, 'fixture')
    const { lesson } = both.reference
    await both.move('finish', (one) => one.finish())
    for (let step = 0; step < 4 && !lesson.lastOfModule.value; step++) {
      if (both.step.kind === 'quiz') await both.move('answer', (one) => one.answerQuiz(both.right()))
      else await both.call('solve_tutorial_step')
      await both.move('next', (one) => one.forward(true))
    }
    await both.answer('load_tutorial_checkpoint', { module: 1 })
    await both.answer('load_tutorial_checkpoint', { module: 0, overwrite: true })
    expect(both.client.bookmarks.fixture).toMatchObject({ done: true, complete: false, loaded: 0 })
  }))
  it('a preview "Do it for me" turned on goes with the step, and one the learner chose stays', () => played(async (both) => {
    await at(both, 'c4', 13)
    const course = both.reference.lesson.tutorial.value!
    const place = stepAt(course, 'notation-preview')!
    for (const chosen of ['none', 'deuteranopia']) {
      await both.move('step', (one) => one.openStep(place))
      both.show({ preview: 'none' })
      await both.answer('solve_tutorial_step')
      expect(both.client.preview).toBe('greyscale')
      if (chosen !== 'none') both.show({ preview: chosen })
      await both.move('next', (one) => one.forward(true))
      expect(both.client.preview).toBe(chosen)
    }
  }))
  it('a panel the step left worked in is closed, another is left', () => played(async (both) => {
    await at(both, 'c4', 14)
    const course = both.reference.lesson.tutorial.value!
    await both.move('step', (one) => one.openStep(stepAt(course, 'scale-adr')!))
    await both.answer('solve_tutorial_step')
    expect(both.client.panel).toBe('decisions')
    await both.move('next', (one) => one.forward(true))
    expect(both.client.panel).toBeUndefined()
    both.show({ panel: 'tags' })
    await both.move('back', (one) => one.back())
    expect(both.client.panel).toBe('tags')
  }))
})

describe('a lesson opened from the bookmark a browser kept', () => {
  /** The history of a course's workspace after some of its steps. */
  const after = async (course: string, module: number, steps: number): Promise<History> => {
    kept.clear()
    const both = new Both()
    try {
      await at(both, course, module)
      for (let n = 0; n < steps; n++) {
        await both.call('solve_tutorial_step')
        if (!both.reference.lesson.lastOfModule.value) await both.move('next', (one) => one.forward(true))
      }
      return both.reference.store.history.value
    } finally {
      both.close()
    }
  }
  /** Opened with this bookmark, in both, and read twice. */
  const opened = async (start: History, course: string, more: Record<string, unknown>) => {
    kept.clear()
    await played(async (both) => {
      both.keep({ [course]: bookmark(course, more) })
      both.reference.open()
      await settled()
      await both.answer('tutorial_status')
      await both.answer('tutorial_status')
      await both.call('check_tutorial_step')
      await both.call('solve_tutorial_step')
      await both.answer('tutorial_status')
    }, start)
  }
  it('at its first step not done, or where it says, however little it kept', async () => {
    const start = await after('c4', 3, 2)
    for (const more of [
      {}, { step: 'context-systems' }, { step: 'no-such-step' }, { loaded: 3 }, { loaded: 5 }, { loaded: 0 }, { step: 'why-lines', loaded: 3 },
      { finished: ['context-open', 'context-people', 'why-lines'] }, { finished: ['why-answers', 'why-decisions'] }, { finished: ['no-such-step'], seeded: ['no-such-step'] }, { open: false }, { open: false, step: 'context-people' },
      { end: true }, { end: true, done: true }, { done: true, complete: true }, { outline: true }, { outline: true, end: true, done: true }, { pairAgain: true, folded: true, more: { of: [1] } },
      { answers: { 'why-answers': { type: 'sort', groups: {} } } }, { parts: { 0: HERE, 16: 'workspace-2' }, loaded: 3 },
    ]) await opened(start, 'c4', more)
  })
  it('closed, at each step to fix: its faults are put in place and mended in one call', async () => {
    const steps = [fixtureTutorial, c4Tutorial].flatMap((course) => walkCourse(course).map((walked) => ({ ...walked, course })))
    const fixes = steps.filter(({ step }) => step.kind === 'fix')
    expect(fixes.length).toBeGreaterThan(5)
    for (const { course, step, before } of fixes) {
      const { module } = stepAt(course, step.id)!
      const finished = course.modules.flatMap((one) => one.steps.map(({ id }) => id))
      const answers = Object.fromEntries(course.modules[module]!.steps.flatMap((one) => (one.kind === 'quiz' ? [[one.id, rightAnswer(one.quiz, before)]] : [])))
      kept.clear()
      await played(async (both) => {
        both.keep({ [course.id]: bookmark(course.id, { open: false, loaded: module, step: step.id, answers, finished: finished.slice(0, finished.indexOf(step.id)) }) })
        both.reference.open()
        await settled()
        expect(await both.answer('solve_tutorial_step')).toMatchObject({ step_id: step.id, changed: true })
        await both.answer('tutorial_status')
      }, startHistory(before))
    }
  })
  it('that says nothing of the parts of the course, before a jump to another', () => played(async (both) => {
    await at(both, 'fixture')
    const { parts: _, ...old } = both.reference.bookmarks().fixture!
    both.keep({ fixture: old })
    both.reference.open()
    await settled()
    await both.answer('load_tutorial_checkpoint', { module: 2, overwrite: true })
    expect(both.client.bookmarks.fixture!.parts).toEqual({ 0: HERE, 2: HERE })
  }))
  it('of the course started here last, with another that started here before', () => played(async (both) => {
    await both.answer('start_tutorial', { tutorial_id: 'fixture' })
    await both.answer('solve_tutorial_step')
    await both.answer('move_history', { action: 'go_to', position: 0 })
    await both.answer('start_tutorial', { tutorial_id: 'c4' })
    expect(await both.answer('tutorial_status')).toMatchObject({ tutorial_id: 'c4' })
    expect(Object.keys(both.client.bookmarks)).toEqual(['fixture', 'c4'])
    await both.reload()
    expect(await both.answer('tutorial_status')).toMatchObject({ tutorial_id: 'fixture' })
  }))
  it('with a jump asked in another workspace of the course', async () => {
    for (const jump of [{ module: 2, load: true }, { module: 2, load: false }, { module: 4, load: true, index: 2 }, { module: 1, load: true, index: 0 }]) {
      await opened(await after('c4', 2, 0), 'c4', { jump, loaded: jump.module })
    }
    await opened(startHistory(emptyWorkspace()), 'c4', { jump: { module: 16, load: true }, loaded: 16 })
    await opened(startHistory(emptyWorkspace()), 'fixture', { jump: { module: 0, load: true } })
  })
  it('of the course alone that opened here, the first of two', () => played(async (both) => {
    both.keep({ fixture: { ...bookmark('fixture'), workspace: 'workspace-2' }, c4: bookmark('c4') })
    await both.answer('tutorial_status')
    both.keep({ fixture: bookmark('fixture'), c4: { ...bookmark('c4'), finished: 'none' } })
    both.reference.open()
    await settled()
    await both.reload()
    expect(await both.answer('tutorial_status')).toMatchObject({ tutorial_id: 'fixture' })
  }))
  it('that is not one a browser of the app kept: no bookmark, or left to the client by name', () => played(async (both) => {
    for (const broken of [null, 1, 'c4', [], { ...bookmark('c4'), course: 'fixture' }, { ...bookmark('c4'), workspace: 3 }, { ...bookmark('c4'), answers: null }, { ...bookmark('c4'), seeded: undefined }]) {
      both.keep({ c4: broken })
      expect(await both.call('tutorial_status'), JSON.stringify(broken)).toHaveProperty('refused')
    }
    // Lists of what no step is called: the reference goes on with them, the core says so.
    both.client.bookmarks = { c4: bookmark('c4', { finished: [3] }) as unknown as Bookmark }
    expect(await both.client.call('tutorial_status', {})).toEqual({ unported: expect.stringContaining('a bookmark of a course') })
    both.client.bookmarks = { c4: bookmark('c4', { answers: { 'why-answers': { type: 'other' } }, step: 'why-answers' }) as unknown as Bookmark }
    expect(await both.client.call('tutorial_status', {})).toEqual({ unported: expect.stringContaining('an answer kept of the quiz') })
    both.client.bookmarks = { c4: bookmark('c4', { jump: { module: 1, load: true, index: 99 } }) as unknown as Bookmark }
    expect(await both.client.call('tutorial_status', {})).toEqual({ unported: 'a jump to a step the course does not have' })
    // Put back as it was: nothing of the jump is in the log.
    expect(core.sessions.state(both.client.handle)).toMatchObject({ cursor: 0, length: 0 })
  }))
})

describe('a tool that does not come to its end', () => {
  it('leaves the session as it was, a checkpoint it had loaded too', () => played(async (both) => {
    await at(both, 'c4', 2)
    const { handle, bookmarks } = both.client
    const before = core.sessions.state(handle)
    // The checkpoint is a change made before the steps are counted, which meets an answer that is none.
    both.client.bookmarks = { c4: { ...bookmarks.c4!, answers: { 'why-answers': { type: 'other' } } } as unknown as Bookmark }
    expect(await both.client.call('load_tutorial_checkpoint', { module: 3 })).toEqual({ unported: expect.stringContaining('an answer kept of the quiz') })
    expect(core.sessions.state(handle)).toEqual(before)
    expect(core.sessions.tool(handle, 'load_tutorial_checkpoint', { module: 3 }, { at: AT })).toEqual({ wants: [{ want: 'tutorials' }] })
    expect(core.sessions.state(handle)).toEqual(before)
    // The lesson is where it was, too: what comes next is as if nothing had been asked.
    both.client.bookmarks = bookmarks
    await both.answer('tutorial_status')
    await both.answer('load_tutorial_checkpoint', { module: 3 })
  }))
})

describe('the lesson as its panel shows it (J118, J119, J159, J166)', () => {
  for (const course of [fixtureTutorial, c4Tutorial]) {
    it(`is the web's at every step: ${course.name}`, () => played(async (both) => {
      await at(both, course.id)
      const { lesson } = both.reference
      let step = 0
      for (const [module, { steps, fresh }] of course.modules.entries()) {
        if (fresh) await both.answer('load_tutorial_checkpoint', { module, overwrite: true })
        for (const index of steps.keys()) {
          await both.move('step', (one) => one.openStep({ module, index }))
          await both.shown(2)
          // Every other one done, the quizzes right and wrong by turns.
          if (step++ % 2) continue
          if (both.step.kind !== 'quiz') await both.call('solve_tutorial_step')
          else {
            const right = both.right()
            const wrong = right.type === 'pick' ? { ...right, picked: [...right.picked.slice(1), both.reference.store.workspace.value.model.objects[0]!.id] } : right.type === 'choose' ? { ...right, chosen: right.chosen.slice(1) } : right
            await both.move('answer', (one) => one.answerQuiz(step % 4 === 1 ? right : wrong))
          }
          await both.shown(3)
        }
      }
      expect(lesson.last.value).toBe(true)
    }))
  }
  it('says that an agent was left behind, until that was read', () => played(async (both) => {
    both.keep({ c4: bookmark('c4', { pairAgain: true }) })
    both.reference.open()
    await settled()
    await both.answer('tutorial_status')
    await both.shown(30)
    await both.move('step', (one) => one.pairedAgain())
    await both.shown(5)
  }))
  it('says where Back and a jump lead from a part done in a workspace of its own', async () => {
    const { module, start } = [...c4Tutorial.modules.entries()].map(([module, { fresh }]) => ({ module, start: fresh?.start })).find((one) => one.start)!
    await played(async (both) => {
      both.keep({ c4: bookmark('c4', { loaded: module, parts: { 0: 'workspace-2', [module]: HERE } }) })
      both.reference.open()
      await settled()
      await both.answer('tutorial_status')
      await both.shown(60)
    }, startHistory(start!.reduce((ws, event) => applyEvent(ws, event), emptyWorkspace())))
  })
  it('is none in a workspace of no course, and where the lesson is closed', () => played(async (both) => {
    const shown = () => core.sessions.lesson(both.client.handle, { tutorials: { workspace: HERE, bookmarks: plain(both.client.bookmarks) }, workspaces: [] }, clientCounting(measured).measure)
    expect(shown()).toBeNull()
    await at(both, 'fixture')
    expect(shown()).toMatchObject({ where: { module: 'Module 1 of 3' }, step: { id: both.step.id } })
    both.client.bookmarks.fixture = { ...both.client.bookmarks.fixture!, open: false }
    expect(shown()).toBeNull()
  }))
  it('wants the course file once, and says which quiz is none', async () => {
    const other = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    const handle = other.sessions.open() as number
    const ask = { tutorials: { workspace: HERE, bookmarks: { c4: bookmark('c4') } }, workspaces: [] }
    expect(other.sessions.lesson(handle, ask, clientCounting(measured).measure)).toEqual({ wants: [{ want: 'courses' }] })
    // Opened for the look alone: the session and the bookmark stay as they were.
    expect(other.sessions.lesson(handle, { ...ask, courses: file }, clientCounting(measured).measure)).toMatchObject({ step: { id: c4Tutorial.modules[0]!.steps[0]!.id }, foot: { buttons: [{ key: 'back', off: true }, { key: 'next' }] } })
    expect(other.sessions.state(handle)).toMatchObject({ cursor: 0, length: 0 })
    expect(other.sessions.quizPressed(handle, { course: 'c4', step: 'why-lines', press: { choose: 'a' } })).toEqual({ refused: 'There is no quiz why-lines.' })
  })
})

/** Plays by seed: an agent and a learner on one course, each call the next of what may come. */
async function play(random: Random, both: Both, course: string, calls: number) {
  await both.answer('start_tutorial', { tutorial_id: course })
  const modules = (await courseOf(course)).modules
  if (random() < 0.9) await both.answer('load_tutorial_checkpoint', { module: Math.floor(random() * modules.length), overwrite: true })
  for (let n = 0; n < calls; n++) {
    const { lesson, store } = both.reference
    const ws = store.workspace.value
    const boxes = ws.model.objects.map((o) => o.id)
    const cards = Object.keys(both.reference.editor.view().positions)
    const roll = random()
    if (roll < 0.22) await both.call('solve_tutorial_step')
    else if (roll < 0.3) await both.call('tutorial_status')
    else if (roll < 0.36) await both.call('check_tutorial_step')
    else if (roll < 0.41) await both.call('load_tutorial_checkpoint', { module: Math.floor(random() * (modules.length + 1)), ...(random() < 0.6 && { overwrite: random() < 0.8 }) })
    else if (roll < 0.5) await both.call('move_history', pick(random, [{ action: 'undo' }, { action: 'undo' }, { action: 'redo' }, { action: 'go_to', position: Math.floor(random() * (store.history.value.log.length + 1)) }]))
    else if (roll < 0.56 && boxes.length > 0) {
      await both.call(...pick<() => [string, unknown]>(random, [
        () => ['delete_boxes', { box_ids: [pick(random, boxes)] }],
        () => ['edit_box', { box_id: pick(random, boxes), description: pick(random, ['', 'Says what it does']), technology: pick(random, ['', 'Go', 'HTTPS']) }],
        () => ['open_view', { view_id: pick(random, ws.views).id }],
        () => ['add_box', { name: pick(random, ['Shop', 'Ride Platform', 'Backend']), kind: pick(random, ['container', 'softwareSystem', 'person']) }],
        () => ['remove_boxes_from_view', { box_ids: [pick(random, cards.length > 0 ? cards : boxes)] }],
      ])())
    } else if (roll < 0.6) both.show(pick(random, [{ panel: 'decisions' }, { panel: 'tags' }, { panel: null }, { preview: 'greyscale' }, { preview: 'none' }]))
    else if (roll < 0.63) await both.reload()
    else if (roll < 0.65) await both.call('list_tutorials')
    else if (!lesson.tutorial.value || !lesson.bookmark.value?.open) await both.call('tutorial_status')
    else if (roll < 0.68) await both.move('close', (one) => one.close())
    else if (roll < 0.7) await both.move('finish', (one) => one.finish())
    else if (roll < 0.72) await both.move('review', (one) => one.review())
    else if (both.step.kind === 'quiz' && random() < 0.7) {
      const right = both.right()
      const wrong: QuizAnswer = right.type === 'choose' ? { type: 'choose', chosen: right.chosen.slice(1) } : right.type === 'sort' ? { type: 'sort', groups: Object.fromEntries(Object.entries(right.groups).slice(1)) } : right.type === 'order' ? { type: 'order', order: [...right.order].reverse() } : { type: 'pick', picked: [...right.picked.slice(1), pick(random, boxes.length > 0 ? boxes : ['none'])] }
      await both.move('answer', (one) => one.answerQuiz(random() < 0.5 ? right : wrong))
    } else if (roll < 0.78) await both.move('back', (one) => one.back())
    else if (roll < 0.84) {
      // Any step of the part of the course this workspace is for.
      const parts = modules.map((_, m) => m).filter((m) => partStart({ modules } as never, m) === lesson.part.value)
      const module = pick(random, parts)
      const to: StepPlace = { module, index: Math.floor(random() * modules[module]!.steps.length) }
      // The open step opened again is no other step in the bookmark: a client cannot tell the core.
      if (modules[module]!.steps[to.index] !== both.step) await both.move('step', (one) => one.openStep(to))
    } else if (!(lesson.lastOfModule.value && modules[lesson.place.value.module + 1]?.fresh)) await both.move('next', (one) => one.forward(random() < 0.8))
  }
}
const SEEDS = Number(process.env.DRILLGRAM_LESSON_SEEDS ?? 30)
describe('an agent and a learner on one course, by seed', () => {
  for (const [course, watched] of [['c4', false], ['fixture', false], ['c4', true]] as const) {
    it(`${course}${watched ? ', the lesson checking by itself' : ''}: ${SEEDS} plays`, async () => {
      for (let seed = 0; seed < SEEDS; seed++) {
        kept.clear()
        try {
          await played((both) => play(seeded(seed * 7 + (watched ? 3 : course === 'c4' ? 1 : 2)), both, course, 25), undefined, watched)
        } catch (error) {
          throw new Error(`seed ${seed}: ${(error as Error).message}`)
        }
      }
    })
  }
})

describe('what was compared', () => {
  it('is every tool often enough, every move of the learner’s and every refusal, the course file asked for once', () => {
    const least = { list_tutorials: 20, start_tutorial: 100, tutorial_status: 1_200, check_tutorial_step: 300, solve_tutorial_step: 600, load_tutorial_checkpoint: 150, move_history: 100 }
    for (const [tool, calls] of Object.entries(least)) expect(counted.calls[tool], tool).toBeGreaterThanOrEqual(calls)
    for (const move of ['next', 'back', 'step', 'answer', 'close', 'finish', 'review']) expect(counted.moves[move], move).toBeGreaterThanOrEqual(10)
    const refusals = [/^There is no tutorial/, /is not ready yet/, /works only in an empty workspace/, /is no tutorial's/, /it has no checks/, /is a quiz: it is the user's/, /is a read step: there is nothing/, /has no module/, /holds the user's own diagram/]
    for (const words of refusals) expect([...counted.refused.keys()].some((one) => words.test(one)), String(words)).toBe(true)
    expect(fileAsked).toBe(1)
    const parts = {
      outline: 1_600, 'a jump asked': 800, 'jump: here': 700, 'jump: own here': 60, 'jump: there': 5, 'jump: own there': 20, 'jump: new': 50, end: 380, 'end, all done': 20, 'end, the next course': 100, 'pair again': 20, why: 600, 'all passed': 680, clues: 750,
      remember: 260, choose: 1_200, sort: 550, order: 70, pick: 60, feedback: 270, 'feedback, a last line': 150, found: 1, finish: 140, 'Continue anyway?': 700, 'Back to the module before': 800,
    }
    for (const [part, least] of Object.entries(parts)) expect(shownCount.parts[part] ?? 0, part).toBeGreaterThanOrEqual(least)
    expect(shownCount.panels).toBeGreaterThanOrEqual(4_000)
    expect(shownCount.presses).toBeGreaterThanOrEqual(1_600)
    if (process.env.DRILLGRAM_LESSON_REPORT) writeFileSync(process.env.DRILLGRAM_LESSON_REPORT, JSON.stringify({ ...counted, refused: counted.refused.size, shown: shownCount }))
  })
})
