import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import type { ComputedRef } from 'vue'
import { watchDebounced } from '@vueuse/core'
import type { Router } from 'vue-router'
import { actionsSince, checkpointEvent, firstUndone, gradeQuiz, loadedModule, markStep, partStart, runChecks, seedEvent, solveEvent, stepDone } from '@drillgram/model'
import type { CheckStatus, Nav, QuizAnswer, QuizResult, Step, StepMark, StepPlace, Tutorial, TutorialKeyEntry, WorkspaceEvent } from '@drillgram/model'
import { agentActive } from '../lib/agentSharing'
import { failureText } from '../lib/api'
import { bookmarkInWorkspace, bookmarkOf, keepBookmark, newBookmark } from '../tutorials/bookmark'
import type { Bookmark } from '../tutorials/bookmark'
import { courseNamed } from '../tutorials/catalogue'
import type { CourseEntry } from '../tutorials/catalogue'
import { SHOW_ME } from '../tutorials/anchors'
import { showError } from './useErrors'
import { useWorkspaces, withLog } from './useWorkspaces'
import type { WorkspaceStore } from './useWorkspaceStore'

// A tutorial's lesson in the editor (Tutorial 2/11): which course this workspace is the course
// of, the step that is open, its checks as the learner works, and what the lesson's buttons do.
// The panel (LessonPanel.vue) shows it; DiagramEditor.vue hands over where the learner is (`nav`)
// and the key of the open view.

/** As the hints, the checks wait this long after a change before they are run again (useHints). */
const CHECK_DELAY = 150

/** The course being started, in any workspace: the lesson shows that it is busy at once. */
const starting = ref<string>()

/**
 * Starts a course in a new workspace of its own, named after it: the learner's own diagrams are
 * never touched. The workspace begins at the course's first checkpoint, one change in its log.
 */
async function startCourse(entry: CourseEntry, router: Router): Promise<void> {
  if (starting.value || !entry.load) return
  starting.value = entry.id
  try {
    const tutorial = await entry.load()
    const event = checkpointEvent(tutorial, 0)
    if (!event) throw new Error(`"${entry.name}" has no start`)
    const made = await withLog(entry.name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
    // An agent paired with the workspace that is left is paired no more: the lesson says so.
    keepBookmark({ ...newBookmark(entry.id, made.id), ...(agentActive.value && { pairAgain: true }) })
    await router.push(`/w/${made.id}`)
  } catch (failure) {
    showError(`"${entry.name}" could not start. ${failureText(failure)}`)
  } finally {
    starting.value = undefined
  }
}

/** Opens the workspace of a course that was started before, with its lesson; starts it anew when that workspace is gone. */
async function resumeCourse(entry: CourseEntry, router: Router, here: string): Promise<boolean> {
  const kept = bookmarkOf(entry.id)
  const { workspaces } = useWorkspaces()
  if (!kept || !workspaces.value.some((known) => known.id === kept.workspace)) {
    await startCourse(entry, router)
    return false
  }
  keepBookmark({ ...kept, open: true })
  if (kept.workspace !== here) await router.push(`/w/${kept.workspace}`)
  return kept.workspace === here
}

/**
 * How a change of the lesson is made: its own buttons dispatch it at once; an agent's tool
 * (Tutorial 3/11) hands over its own, which waits until the change is saved.
 */
export type LessonDispatch = (event: WorkspaceEvent) => unknown

export interface LessonInputs {
  store: WorkspaceStore
  /** The open workspace's id. */
  workspace: string
  router: Router
  /** Where the learner is: the open view, the breadcrumb, the panel and the lens. */
  nav: ComputedRef<Nav>
  /** The key of the open view, as the editor's key lists it. */
  keyEntries: ComputedRef<readonly TutorialKeyEntry[]>
  /** Opens a view and a panel "Do it for me" takes the learner to. */
  go: (nav: Partial<Nav>) => unknown
  /** Closes the panel open beside the canvas: a module begins with none, as the course is played (`walkCourse`). */
  closePanel?: () => unknown
}

export function useLesson({ store, workspace, router, nav, keyEntries, go, closePanel }: LessonInputs) {
  const bookmark = shallowRef<Bookmark | undefined>(bookmarkInWorkspace(workspace))
  const tutorial = shallowRef<Tutorial>()
  const entry = computed(() => (bookmark.value ? courseNamed(bookmark.value.course) : undefined))
  /** The column is there: the course of this workspace, not closed. */
  const shown = computed(() => starting.value !== undefined || (bookmark.value?.open ?? false))
  /** Loading the course, or starting one: the lesson is busy. */
  const loading = computed(() => starting.value !== undefined || (bookmark.value?.open === true && tutorial.value === undefined))

  function keep(change: Partial<Bookmark>) {
    if (!bookmark.value) return
    bookmark.value = { ...bookmark.value, ...change }
    keepBookmark(bookmark.value)
  }

  const place = ref<StepPlace>({ module: 0, index: 0 })
  const module = computed(() => tutorial.value?.modules[place.value.module])
  const step = computed(() => module.value?.steps[place.value.index])
  const lastOfModule = computed(() => module.value !== undefined && place.value.index === module.value.steps.length - 1)
  /**
   * Where the part of the course this workspace is for begins: a module done in a workspace of
   * its own (`fresh`) begins one. The checkpoint loaded last says which part it is, or the
   * bookmark, when loading it changed nothing (an empty start on an empty workspace).
   */
  const part = computed(() => {
    const course = tutorial.value
    return course ? partStart(course, loadedModule(store.history.value, course.id) ?? bookmark.value?.part ?? 0) : 0
  })
  /** The first step of the course, or of the part of it in a workspace of its own: there is nothing to go back to. */
  const first = computed(() => place.value.module === part.value && place.value.index === 0)
  const last = computed(() => tutorial.value !== undefined && place.value.module === tutorial.value.modules.length - 1 && lastOfModule.value)

  /** Where the change log stood as the step began: its action checks count from there. */
  let mark: StepMark = markStep(store.history.value)
  const hintsShown = ref(0)
  /** Next was pressed with checks open: the lesson asks whether to go on. */
  const gate = ref(false)
  const solving = ref(false)
  /** A quiz's boxes are being picked on the canvas. */
  const picking = ref(false)
  /** The anchor "Show me" lights, while it does. */
  const spot = ref<string>()
  /** The outline of the course is open, and the module a jump to is being asked about. */
  const outline = ref(false)
  const jumpTo = ref<number>()

  const context = () => ({ ws: store.workspace.value, nav: nav.value, key: keyEntries.value })
  const checks = shallowRef<CheckStatus[]>([])
  function check() {
    const now = step.value
    checks.value =
      now && (now.kind === 'do' || now.kind === 'fix') ? runChecks(now.checks, { ...context(), actions: actionsSince(store.history.value, mark) }) : []
    // Every check passed while the step was open: finished, also for what only an action check saw.
    if (now && checks.value.length > 0 && checks.value.every((status) => status.pass) && !bookmark.value?.finished.includes(now.id)) {
      keep({ finished: [...(bookmark.value?.finished ?? []), now.id] })
    }
  }
  watchDebounced([() => store.history.value, nav, keyEntries], check, { debounce: CHECK_DELAY })

  const passed = computed(() => checks.value.filter((status) => status.pass).length)
  const allPassed = computed(() => checks.value.length > 0 && passed.value === checks.value.length)

  /** Opens a step: its faults are put in place the first time (a fix step), its checks run at once. */
  function open(to: StepPlace) {
    const course = tutorial.value
    const next = course?.modules[to.module]?.steps[to.index]
    if (!course || !next) return
    if (opensWorkspace(to.module)) {
      void enterPart(to.module)
      return
    }
    place.value = to
    mark = markStep(store.history.value)
    hintsShown.value = 0
    gate.value = false
    picking.value = false
    spot.value = undefined
    outline.value = false
    jumpTo.value = undefined
    const finished = bookmark.value?.finished ?? []
    keep({ step: next.id, ...(next.kind === 'read' && !finished.includes(next.id) && { finished: [...finished, next.id] }) })
    if (next.kind === 'fix' && !bookmark.value?.seeded.includes(next.id)) {
      const seed = seedEvent(next, store.workspace.value)
      if (seed) store.dispatch(seed)
      keep({ seeded: [...(bookmark.value?.seeded ?? []), next.id] })
      mark = markStep(store.history.value)
    }
    check()
  }

  /**
   * Where the course opens: at the first step that is not done, or its last when all are; in the
   * part of the course this workspace is for.
   */
  function resume() {
    const course = tutorial.value
    if (!course || !bookmark.value) return
    const from = part.value
    let lastModule = course.modules.length - 1
    for (let at = from + 1; at < course.modules.length; at++) if (partStart(course, at) !== from) { lastModule = at - 1; break }
    const at = firstUndone(course, { ...context(), progress: bookmark.value }, from)
    open(at && at.module <= lastModule ? at : { module: lastModule, index: course.modules[lastModule]!.steps.length - 1 })
  }

  /** Whether going to a module opens a new workspace: it begins a part of the course of its own (`fresh`), and this workspace is for another. */
  function opensWorkspace(module: number): boolean {
    const course = tutorial.value
    if (!course) return false
    const start = partStart(course, module)
    return course.modules[start]?.fresh !== undefined && start !== part.value
  }

  /**
   * Goes on into a part of the course done in a workspace of its own: a new workspace, made with
   * the part's checkpoint as its one change, and the lesson moves there. This workspace keeps its
   * diagram. Busy at once, as starting a course is.
   */
  async function enterPart(module: number): Promise<void> {
    const course = tutorial.value
    const start = course ? partStart(course, module) : 0
    const fresh = course?.modules[start]?.fresh
    const kept = bookmark.value
    if (!course || !fresh || !kept || starting.value) return
    const event = checkpointEvent(course, start)
    if (!event) return
    starting.value = course.id
    try {
      const made = await withLog(fresh.name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
      // The part's steps are to be done there, again.
      const again = new Set(course.modules.slice(start).flatMap((one) => one.steps.map((s) => s.id)))
      keepBookmark({
        ...kept,
        workspace: made.id,
        part: start,
        step: course.modules[start]!.steps[0]?.id,
        finished: kept.finished.filter((id) => !again.has(id)),
        seeded: kept.seeded.filter((id) => !again.has(id)),
        ...(agentActive.value && { pairAgain: true }),
      })
      bookmark.value = undefined
      await router.push(`/w/${made.id}`)
    } catch (failure) {
      showError(`"${fresh.name}" could not be made. ${failureText(failure)}`)
    } finally {
      starting.value = undefined
    }
  }

  async function load() {
    const course = entry.value
    if (!bookmark.value?.open || !course?.load || tutorial.value) return
    try {
      tutorial.value = await course.load()
      resume()
    } catch {
      showError(`"${course.name}" could not be loaded. Reload the page to try again.`)
    }
  }
  void load()

  function forward(anyway = false) {
    const course = tutorial.value
    if (!course || last.value) return
    if (!anyway && checks.value.length > 0 && !allPassed.value) {
      gate.value = true
      return
    }
    if (!lastOfModule.value) return open({ module: place.value.module, index: place.value.index + 1 })
    // A module begins with no panel open: the one a step of the module before opened (its decisions, say) goes.
    closePanel?.()
    open({ module: place.value.module + 1, index: 0 })
  }

  function back() {
    const course = tutorial.value
    if (!course || first.value) return
    if (place.value.index > 0) open({ module: place.value.module, index: place.value.index - 1 })
    else open({ module: place.value.module - 1, index: course.modules[place.value.module - 1]!.steps.length - 1 })
  }

  /**
   * "Do it for me": busy until it is done, one change, which one undo takes back. Whether it
   * changed something. An agent's call (`by`) does not wait for a frame: its tab may be in the
   * background, where none comes.
   */
  async function solve(by?: LessonDispatch): Promise<boolean> {
    const now = step.value
    if (!now || solving.value) return false
    solving.value = true
    try {
      if (!by) {
        // The press is seen before the work.
        await nextTick()
        await new Promise((done) => requestAnimationFrame(() => done(undefined)))
      }
      const event = solveEvent(now, store.workspace.value)
      if (event) await (by ?? store.dispatch)(event)
      if ((now.kind === 'do' || now.kind === 'fix') && now.nav) await go(now.nav(store.workspace.value))
      check()
      return event !== undefined
    } finally {
      solving.value = false
    }
  }

  /** The answer kept for the open quiz, and how it was graded. */
  const answer = computed(() => (step.value ? bookmark.value?.answers[step.value.id] : undefined))
  const result = computed((): QuizResult | undefined => {
    const now = step.value
    return now?.kind === 'quiz' && answer.value ? gradeQuiz(now.quiz, answer.value, store.workspace.value) : undefined
  })
  function answerQuiz(given: QuizAnswer) {
    const now = step.value
    if (now?.kind !== 'quiz') return
    keep({ answers: { ...bookmark.value?.answers, [now.id]: given } })
  }

  /** A box picked on the canvas: one answers at once where one is right; else each is added and taken away. */
  function pick(object: string) {
    const now = step.value
    if (!picking.value || now?.kind !== 'quiz' || now.quiz.type !== 'pick') return
    const right = now.quiz.right(store.workspace.value)
    const before = answer.value?.type === 'pick' ? answer.value.picked : []
    const picked = right.length === 1 ? [object] : before.includes(object) ? before.filter((id) => id !== object) : [...before, object]
    answerQuiz({ type: 'pick', picked })
    if (right.length === 1) picking.value = false
  }

  /**
   * "Jump to module": asked first, then the module's stored start in place of the diagram, one
   * change. A module done in a workspace of its own opens a new one, at the learner's press; an
   * agent's jump stays here, where it is paired.
   */
  async function jump(to: number, by?: LessonDispatch): Promise<boolean> {
    const course = tutorial.value
    const event = course && checkpointEvent(course, to)
    jumpTo.value = undefined
    if (!event) return false
    if (!by && opensWorkspace(to)) {
      await enterPart(to)
      return true
    }
    await (by ?? store.dispatch)(event)
    // The module's steps are to be done again.
    const again = new Set(course.modules.slice(to).flatMap((one) => one.steps.map((s) => s.id)))
    keep({
      finished: (bookmark.value?.finished ?? []).filter((id) => !again.has(id)),
      seeded: (bookmark.value?.seeded ?? []).filter((id) => !again.has(id)),
      part: partStart(course, to) || undefined,
    })
    open({ module: to, index: 0 })
    return true
  }

  /**
   * An agent starts a course here (Tutorial 3/11), in this workspace: going to a new one would
   * end its pairing. The course's first checkpoint is one change, and the lesson opens at its
   * first step not done.
   */
  async function startHere(course: CourseEntry, by: LessonDispatch): Promise<void> {
    if (!course.load) throw new Error(`"${course.name}" is not ready yet.`)
    const loaded = await course.load()
    const event = checkpointEvent(loaded, 0)
    if (!event) throw new Error(`"${course.name}" has no start.`)
    await by(event)
    bookmark.value = newBookmark(course.id, workspace)
    keepBookmark(bookmark.value)
    tutorial.value = loaded
    resume()
  }

  /** The course of this workspace, its lesson open and loaded, for an agent's tool; none in a workspace of no course. */
  async function ready(): Promise<Tutorial | undefined> {
    bookmark.value ??= bookmarkInWorkspace(workspace)
    if (!bookmark.value) return undefined
    if (!bookmark.value.open) {
      keep({ open: true })
      if (tutorial.value) resume()
    }
    await load()
    return tutorial.value
  }

  /** Whether every step of a module is done, for the outline's marks. */
  function moduleDone(at: number): boolean {
    return tutorial.value?.modules[at]?.steps.every(done) ?? false
  }

  /** Whether a step is done, as the outline and an agent (tutorial_status) see it. */
  function done(one: Step): boolean {
    const progress = bookmark.value
    return progress !== undefined && stepDone(one, { ...context(), progress })
  }

  function showMe(name?: string) {
    const target = name ?? step.value?.showMe?.[0]
    spot.value = target !== undefined && SHOW_ME[target] ? target : undefined
  }

  const folded = computed(() => bookmark.value?.folded ?? false)
  const fold = (on: boolean) => keep({ folded: on })
  const close = () => keep({ open: false })
  /** The note to pair an agent again was read. */
  const pairedAgain = () => keep({ pairAgain: false })

  // Another lesson's workspace, another course: what is open changes with the bookmark.
  watch(
    () => step.value?.id,
    () => (spot.value = undefined),
  )

  return {
    shown,
    loading,
    starting,
    tutorial,
    entry,
    bookmark,
    place,
    module,
    step,
    first,
    last,
    lastOfModule,
    checks,
    passed,
    allPassed,
    hintsShown,
    gate,
    solving,
    picking,
    spot,
    outline,
    jumpTo,
    folded,
    answer,
    result,
    forward,
    back,
    solve,
    answerQuiz,
    pick,
    jump,
    opensWorkspace,
    moduleDone,
    done,
    showMe,
    fold,
    close,
    pairedAgain,
    open,
    /** Runs the open step's checks now, not after the lesson's wait: for an agent's call. */
    checkNow: check,
    startHere,
    ready,
    start: (course: CourseEntry) => startCourse(course, router),
    /** Resumes a course; opens its lesson here when this is its workspace. */
    async resume(course: CourseEntry) {
      if (await resumeCourse(course, router, workspace)) {
        bookmark.value = bookmarkInWorkspace(workspace)
        if (tutorial.value) resume()
        else await load()
      }
    },
  }
}

export type Lesson = ReturnType<typeof useLesson>
