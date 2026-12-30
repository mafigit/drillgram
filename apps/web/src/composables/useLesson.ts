import { computed, nextTick, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Component, ComputedRef } from 'vue'
import { watchDebounced } from '@vueuse/core'
import type { Router } from 'vue-router'
import type { CheckStatus, Nav, QuizAnswer, QuizResult, Step, StepMark, StepPlace, Tutorial, TutorialKeyEntry, WorkspaceEvent } from '@drillgram/model'
import { agentActive } from '../lib/agentSharing'
import { failureText } from '../lib/api'
import { lessonPart } from '../lib/lessonArriving'
import type { LessonPart } from '../lib/lessonArriving'
import { PartNotLoaded, tryAgain } from '../lib/partArriving'
import { bookmarkInWorkspace, bookmarkOf, keepBookmark, loadedIn, newBookmark, partsOf } from '../tutorials/bookmark'
import type { Bookmark } from '../tutorials/bookmark'
import { courseNamed } from '../tutorials/catalogue'
import type { CourseEntry } from '../tutorials/catalogue'
import { showError } from './useErrors'
import { useWorkspaces, withLog } from './useWorkspaces'
import type { WorkspaceStore } from './useWorkspaceStore'

// A tutorial's lesson in the editor (Tutorial 2/11): which course this workspace is the course
// of, the step that is open, its checks as the learner works, and what the lesson's buttons do.
// The panel (LessonPanel.vue) shows it; DiagramEditor.vue hands over where the learner is (`nav`)
// and the key of the open view. The panel and what runs a course's steps come with the course
// (lib/lessonArriving.ts): nothing here needs them before `tutorial` is there.

/** As the hints, the checks wait this long after a change before they are run again (useHints). */
const CHECK_DELAY = 150
/** How long the note that the lesson was closed stays: as long as a card (docs/agents/design.md). */
const CLOSED_NOTE = 8000

/** The course being started, in any workspace: the lesson shows that it is busy at once. */
export const starting = ref<string>()

/** A workspace of the learner's own, still there, by its id; none when it is gone. */
const known = (id: string | undefined) => (id === undefined ? undefined : useWorkspaces().workspaces.value.find((one) => one.id === id))
/** The learner's own workspace of this name, made by a course before (in another browser, say); none when there is none. */
const named = (name: string) => useWorkspaces().workspaces.value.find((one) => one.name === name && one.role === 'owner')

/** Where in the app somebody is: the workspace, or else the page. */
const placeOf = (router: Router) => router.currentRoute.value.params.workspace ?? router.currentRoute.value.name
/** Says that something of a course failed, and why: with "Try again" where a part of the app did not come. Gives what closes the card. */
function didNotCome(what: string, failure: unknown, again: () => void): () => void {
  if (!(failure instanceof PartNotLoaded)) return showError(`${what} ${failureText(failure)}`)
  const close = showError(`${what} ${failure.message}`, { label: 'Try again', press: () => (close(), tryAgain(failure, again)) })
  return close
}

/**
 * Starts a course in a workspace of its own, named after it: the learner's own diagrams are never
 * touched. The workspace begins at the course's first checkpoint, one change in its log. One the
 * course made before, in another browser, is taken up again: no second workspace of the name (#57).
 */
export async function startCourse(entry: CourseEntry, router: Router): Promise<void> {
  if (starting.value || !entry.load) return
  starting.value = entry.id
  // Somebody who went elsewhere while the course was on its way is not taken from there, and nothing is made.
  const at = placeOf(router)
  const left = () => placeOf(router) !== at
  try {
    // An agent paired with the workspace that is left is paired no more: the lesson says so.
    const paired = agentActive.value && { pairAgain: true }
    const before = named(entry.name)
    if (before) {
      keepBookmark({ ...newBookmark(entry.id, before.id), parts: { 0: before.id }, ...paired })
      await router.push(`/w/${before.id}`)
      return
    }
    const [tools, tutorial] = await Promise.all([lessonPart(), entry.load()])
    if (left()) return
    const event = tools.checkpointEvent(tutorial, 0)
    if (!event) throw new Error(`"${entry.name}" has no start`)
    const made = await withLog(entry.name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
    keepBookmark({ ...newBookmark(entry.id, made.id), parts: { 0: made.id }, ...paired })
    await router.push(`/w/${made.id}`)
  } catch (failure) {
    if (!left()) didNotCome(`"${entry.name}" could not start.`, failure, () => void startCourse(entry, router))
  } finally {
    starting.value = undefined
  }
}

/**
 * A course pressed on Home (J159): resumed where it was left when this browser has its place and
 * its workspace is still there, else started. Starting it again would put the lesson back at its
 * first step, over a diagram that has the later work.
 */
export async function openCourse(entry: CourseEntry, router: Router, { review = false }: { review?: boolean } = {}): Promise<void> {
  const kept = bookmarkOf(entry.id)
  if (!kept || !known(kept.workspace)) return startCourse(entry, router)
  if (starting.value) return
  starting.value = entry.id
  try {
    // Review: the outline opens with the lesson, as the catalogue's Review has it (J166).
    keepBookmark({ ...kept, open: true, ...((review || (kept.done && kept.complete !== false)) && { outline: true }) })
    await router.push(`/w/${kept.workspace}`)
  } finally {
    starting.value = undefined
  }
}

/**
 * Opens the workspace of a course that was started before, with its lesson (and its outline, to
 * review it); starts it anew when that workspace is gone.
 */
async function resumeCourse(entry: CourseEntry, router: Router, here: string, review: boolean): Promise<boolean> {
  const kept = bookmarkOf(entry.id)
  if (!kept || !known(kept.workspace)) {
    await startCourse(entry, router)
    return false
  }
  keepBookmark({ ...kept, open: true, ...(review && { outline: true }) })
  if (kept.workspace !== here) await router.push(`/w/${kept.workspace}`)
  return kept.workspace === here
}

/**
 * How a change of the lesson is made: its own buttons dispatch it at once; an agent's tool
 * (Tutorial 3/11) hands over its own, which waits until the change is saved.
 */
export type LessonDispatch = (event: WorkspaceEvent) => unknown

/** What a jump to a module does, said before it is made (#57). */
export type JumpPlace =
  /** Here: the module's start takes the place of this diagram (the learner's own, `own`). */
  | { kind: 'here'; own: boolean }
  /** In another workspace of the course, by its name: the learner's own diagram there stays (`own`). */
  | { kind: 'there'; name: string; own: boolean; here: string }
  /** In a new workspace of this name. */
  | { kind: 'new'; name: string }

export interface LessonInputs {
  store: WorkspaceStore
  /** The open workspace's id. */
  workspace: string
  router: Router
  /** Where the learner is: the open view, the breadcrumb, the panel and the lens. */
  nav: ComputedRef<Nav>
  /** The key of the open view, as the editor's key lists it. */
  keyEntries: ComputedRef<readonly TutorialKeyEntry[]>
  /** Opens a view and a panel "Do it for me" takes the learner to; the panel `none` closes the one open. */
  go: (nav: Partial<Nav>) => unknown
  /**
   * A module begins as the course is played (`walkCourse`): with no panel open beside the canvas
   * and no perspective.
   */
  closePanel?: () => unknown
  /** Shows the diagram whole: when a step puts its faults in place (#57). */
  fit?: () => unknown
  /** Brings the cards "Do it for me" put on the diagram into sight, by their ids: on a phone they landed off it (J167). */
  reveal?: (objects: string[]) => unknown
  /** What shows the lesson (LessonPanel.vue), which comes with the course; none where nothing shows one. */
  panel?: () => Promise<Component>
}

export function useLesson({ store, workspace, router, nav, keyEntries, go, closePanel, fit, reveal, panel: panelPart }: LessonInputs) {
  const bookmark = shallowRef<Bookmark | undefined>(bookmarkInWorkspace(workspace))
  const tutorial = shallowRef<Tutorial>()
  /** What runs the course's steps: there before `tutorial` is, and nothing asks for it earlier. */
  let tools: LessonPart
  /** What shows the lesson, once it is there. */
  const panel = shallowRef<Component>()
  /** Why the course did not come, until it is tried again. */
  const failed = shallowRef<unknown>()
  const entry = computed(() => (bookmark.value ? courseNamed(bookmark.value.course) : undefined))
  /** The column is there: the course of this workspace, not closed. */
  const shown = computed(() => starting.value !== undefined || (bookmark.value?.open ?? false))
  /** Loading the course, or starting one: the lesson is busy. */
  const loading = computed(() => starting.value !== undefined || (bookmark.value?.open === true && tutorial.value === undefined && failed.value === undefined))

  function keep(change: Partial<Bookmark>) {
    if (!bookmark.value) return
    const kept = { ...bookmark.value, ...change }
    bookmark.value = kept.done ? { ...kept, complete: everyStepDone(kept) } : kept
    keepBookmark(bookmark.value)
  }

  /**
   * Whether every step of the course is done, from this workspace: a course finished once says so
   * in the catalogue while it is (#64). As before when the course is not loaded yet.
   */
  function everyStepDone(kept: Bookmark): boolean | undefined {
    const course = tutorial.value
    if (!course) return kept.complete
    const now = { ...context(), progress: kept, part: part.value }
    return course.modules.every((one, at) => one.steps.every((each) => tools.stepDoneIn(course, at, each, now)))
  }

  const place = ref<StepPlace>({ module: 0, index: 0 })
  const module = computed(() => tutorial.value?.modules[place.value.module])
  const step = computed(() => module.value?.steps[place.value.index])
  const lastOfModule = computed(() => module.value !== undefined && place.value.index === module.value.steps.length - 1)
  /** The module whose checkpoint was loaded last here: the lesson resumes there or after it. */
  const loaded = () => (bookmark.value ? loadedIn(bookmark.value, store.history.value) : 0)
  /**
   * Where the part of the course this workspace is for begins: a module done in a workspace of
   * its own (`fresh`) begins one. The checkpoint loaded last says which part it is.
   */
  const part = computed(() => (tutorial.value ? tools.partStart(tutorial.value, loaded()) : 0))
  /** The first step of the course: there is nothing to go back to. From the first of a part in a workspace of its own, Back goes into the part before (#62). */
  const first = computed(() => place.value.module === 0 && place.value.index === 0)
  const last = computed(() => tutorial.value !== undefined && place.value.module === tutorial.value.modules.length - 1 && lastOfModule.value)

  /** Where the change log stood as the step began: its action checks count from there. */
  let mark: StepMark
  /** Where it stood when every check of the open step passed, on this visit: an undo back before it takes the step's tick away. */
  let passedAt: StepMark | undefined
  /** The action checks of the open step that passed on this visit: they stay passed (#57). */
  let latched = new Set<string>()
  /** A preview of colour vision that "Do it for me" turned on: the lesson turns it off when it goes to another step (#57). */
  let solvedPreview: string | undefined
  /** A step was opened here: the panel it worked in may be left open. */
  let visited = false
  const hintsShown = ref(0)
  /** Next was pressed with checks open, or a quiz not answered right: the lesson asks whether to go on. */
  const gate = ref(false)
  const solving = ref(false)
  /** A quiz's boxes are being picked on the canvas. */
  const picking = ref(false)
  /** The anchor "Show me" lights, while it does. */
  const spot = ref<string>()
  /** The outline of the course is open, and the module a jump to is being asked about. */
  const outline = ref(false)
  const jumpTo = ref<number>()
  /** The course was just finished: the lesson says so (#57). */
  const ended = ref(false)
  /** Back was pressed on the first step of a part of the course: the lesson says first that it goes to the part before's workspace (#62). */
  const backAsked = ref(false)

  const context = () => ({ ws: store.workspace.value, nav: nav.value, key: keyEntries.value })
  const checks = shallowRef<CheckStatus[]>([])
  /**
   * Runs the open step's checks. Once they all passed the step is finished and its checks stay
   * passed (#57: undoing a one-time action as the text asks does not un-tick it), until an undo
   * goes back before that moment ("Do it for me", then Undo); an action check that passed stays
   * passed on this visit.
   */
  function check() {
    const now = step.value
    if (!now || (now.kind !== 'do' && now.kind !== 'fix')) {
      checks.value = []
      return
    }
    const history = store.history.value
    let finished = bookmark.value?.finished.includes(now.id) ?? false
    if (finished && passedAt && !tools.stillDone(history, passedAt)) {
      keep({ finished: bookmark.value!.finished.filter((id) => id !== now.id) })
      passedAt = undefined
      latched = new Set()
      finished = false
    }
    const ran = tools.runChecks(now.checks, { ...context(), actions: tools.actionsSince(history, mark) })
    ran.forEach((status, at) => status.pass && now.checks[at]!.kind === 'action' && latched.add(status.id))
    checks.value = ran.map((status) => (finished || latched.has(status.id) ? { id: status.id, says: status.says, pass: true } : status))
    if (!finished && checks.value.length > 0 && checks.value.every((status) => status.pass)) {
      keep({ finished: [...(bookmark.value?.finished ?? []), now.id] })
      passedAt = tools.markStep(history)
    }
  }
  watchDebounced([() => store.history.value, nav, keyEntries], check, { debounce: CHECK_DELAY })

  const passed = computed(() => checks.value.filter((status) => status.pass).length)
  const allPassed = computed(() => checks.value.length > 0 && passed.value === checks.value.length)

  /**
   * Opens a step: its checks run at once. A fix step's faults are put in place the first time,
   * however it is reached (Next, Continue anyway, a jump, a resume, an agent: all come here), and
   * shown: their view opens and the diagram is fitted (#57).
   */
  function open(to: StepPlace) {
    const course = tutorial.value
    const next = course?.modules[to.module]?.steps[to.index]
    if (!course || !next) return
    if (tools.partStart(course, to.module) !== part.value) {
      void toPart(to.module)
      return
    }
    if (solvedPreview !== undefined && nav.value.preview === solvedPreview) void go({ preview: 'none' })
    solvedPreview = undefined
    // So does the panel the step left worked in, which "Do it for me" opens (the decisions, say),
    // unless the next step works in it too: it covered the canvas of the steps after it (#62).
    const panel = nav.value.panel
    if (visited && panel !== undefined && panelOf(step.value) === panel && panelOf(next) !== panel) void go({ panel: 'none' })
    visited = true
    place.value = to
    mark = tools.markStep(store.history.value)
    passedAt = undefined
    latched = new Set()
    hintsShown.value = 0
    gate.value = false
    picking.value = false
    spot.value = undefined
    outline.value = false
    jumpTo.value = undefined
    ended.value = false
    backAsked.value = false
    const finished = bookmark.value?.finished ?? []
    keep({
      step: next.id,
      // A step opened is no longer the end of the course (J166).
      end: undefined,
      at: { module: to.module, modules: course.modules.length, step: to.index, steps: course.modules[to.module]!.steps.length, total: course.modules.reduce((all, one) => all + one.steps.length, 0) },
      ...(next.kind === 'read' && !finished.includes(next.id) && { finished: [...finished, next.id] }),
    })
    if (next.kind === 'fix' && !bookmark.value?.seeded.includes(next.id)) {
      const seed = tools.seedEvent(next, store.workspace.value)
      keep({ seeded: [...(bookmark.value?.seeded ?? []), next.id] })
      if (seed) {
        store.dispatch(seed)
        void showFaults(seed)
      }
      mark = tools.markStep(store.history.value)
    }
    check()
  }

  /** The panel a step works in: the one "Do it for me" opens for it; none where it opens none, or its way cannot be worked out on this diagram. */
  function panelOf(one: Step | undefined): string | undefined {
    if ((one?.kind !== 'do' && one?.kind !== 'fix') || !one.nav) return undefined
    try {
      return one.nav(store.workspace.value).panel
    } catch {
      return undefined
    }
  }

  /**
   * Opens a step by its place, in the workspace of its part as it was left: the steps the end of a
   * course lists (J159). Nothing is loaded over a diagram, as a jump would.
   */
  function openStep(to: StepPlace) {
    const course = tutorial.value
    if (!course) return
    if (tools.partStart(course, to.module) !== part.value) {
      void toPart(to.module, { index: to.index })
      return
    }
    open(to)
  }

  /** Shows the faults a step put in place: the view they are on, when it is one and not the open one, and the diagram whole. */
  async function showFaults(seed: WorkspaceEvent) {
    const views = new Set(tools.flatEvents([seed]).flatMap((event) => ('view' in event && typeof event.view === 'string' ? [event.view] : [])))
    const [view] = views
    if (views.size === 1 && view !== nav.value.view && store.workspace.value.views.some((one) => one.id === view)) await go({ view })
    await fit?.()
  }

  /**
   * Where the course opens: at the first step not done from the module jumped to last on (a reload
   * keeps a jump), or its last when all are; in the part of the course this workspace is for.
   */
  function resume() {
    const course = tutorial.value
    if (!course || !bookmark.value) return
    open(tools.resumeAt(course, { ...context(), progress: bookmark.value, part: part.value }, loaded()))
  }

  /** The workspace of each part of the course, as this lesson knows them. */
  const parts = () => (bookmark.value ? partsOf(bookmark.value, part.value) : {})

  /** What a jump to a module does: here, in another workspace of the course, or in a new one. */
  function jumpPlace(to: number): JumpPlace {
    const course = tutorial.value
    const own = course?.modules[part.value]?.fresh !== undefined && store.workspace.value.model.objects.length > 0
    if (!course) return { kind: 'here', own }
    const start = tools.partStart(course, to)
    const there = parts()[start]
    if (start === part.value || there === workspace) return { kind: 'here', own }
    const fresh = course.modules[start]?.fresh
    const other = known(there) ?? named(fresh?.name ?? entry.value?.name ?? course.name)
    if (other) return { kind: 'there', name: other.name, own: fresh !== undefined, here: known(workspace)?.name ?? 'This workspace' }
    return { kind: 'new', name: fresh?.name ?? entry.value?.name ?? course.name }
  }

  /**
   * Goes to a module of another part of the course, in the workspace of that part (#57): the one
   * it had, else one the course made of its name before, else a new one with the module's
   * checkpoint as its one change. The learner's own diagram is never replaced: a part of their
   * own opens again as it is, at its first module. What is done in the part left counts on from
   * there. Busy at once, as starting a course is. `last`: at the module's last step, its workspace as
   * it was left, which Back goes to from the first step of the part after (#62).
   */
  async function toPart(to: number, { last = false, index: at }: { last?: boolean; index?: number } = {}): Promise<void> {
    const course = tutorial.value
    const kept = bookmark.value
    if (!course || !kept || starting.value) return
    const start = tools.partStart(course, to)
    const fresh = course.modules[start]?.fresh
    const progress = { ...kept, ...tools.keptPart(course, { ...context(), progress: kept, part: part.value }, part.value) }
    const map = parts()
    const other = known(map[start]) ?? named(fresh?.name ?? entry.value?.name ?? course.name)
    const paired = agentActive.value && { pairAgain: true }
    const first = course.modules[to]!.steps[0]?.id
    if (other) {
      // A step asked for by its place (the end of the course, J159) is opened as its part was left, as Back's is.
      const asked = at !== undefined
      const load = !last && !asked && !(fresh && to === start)
      const index = asked ? at : course.modules[to]!.steps.length - 1
      const stay = last || asked
      keepBookmark({
        // A jump forgets the module's steps: a course finished once is not done any more (#64).
        ...(load ? { ...progress, ...tools.forgetFrom(course, progress, to), ...(progress.done && { complete: false }) } : progress),
        workspace: other.id,
        parts: { ...map, [start]: other.id },
        loaded: load || stay ? to : start,
        step: stay ? course.modules[to]!.steps[index]?.id : first,
        jump: { module: to, load, ...(stay && { index }) },
        open: true,
        ...paired,
      })
      bookmark.value = undefined
      await router.push(`/w/${other.id}`)
      return
    }
    const event = tools.checkpointEvent(course, to)
    if (!event) return
    const name = fresh?.name ?? entry.value?.name ?? course.name
    starting.value = course.id
    try {
      const made = await withLog(name, [{ id: crypto.randomUUID(), type: 'change', at: new Date().toISOString(), event }])
      keepBookmark({ ...progress, ...tools.forgetFrom(course, progress, to), ...(progress.done && { complete: false }), workspace: made.id, parts: { ...map, [start]: made.id }, loaded: to, step: first, open: true, ...paired })
      bookmark.value = undefined
      await router.push(`/w/${made.id}`)
    } catch (failure) {
      showError(`"${name}" could not be made. ${failureText(failure)}`)
    } finally {
      starting.value = undefined
    }
  }

  /** A course and all it is taken with, on their way. */
  const coming = (load: () => Promise<Tutorial>) => Promise.all([lessonPart(), load(), panelPart?.()])
  /** They are there. */
  function came([part, course, shows]: Awaited<ReturnType<typeof coming>>) {
    tools = part
    panel.value = shows
    mark = tools.markStep(store.history.value)
    failed.value = undefined
    tutorial.value = course
  }
  /** The editor was left: what is still on its way is for nobody. */
  let left = false
  /** Closes the card that says that the course did not come. */
  let closeFailed = () => {}
  onScopeDispose(() => {
    left = true
    closeFailed()
  }, true)

  async function load() {
    const course = entry.value
    if (!bookmark.value?.open || !course?.load || tutorial.value) return
    closeFailed()
    failed.value = undefined
    let all: Awaited<ReturnType<typeof coming>>
    try {
      all = await coming(course.load)
    } catch (failure) {
      if (left) return
      failed.value = failure
      closeFailed = didNotCome(`"${course.name}" could not be loaded.`, failure, () => void load())
      return
    }
    // Left or closed meanwhile, the course waits with its bookmark, a jump asked for too; or another call opened it.
    if (left || !bookmark.value?.open || tutorial.value) return
    came(all)
    // A jump asked in another workspace: its module's start loaded here, the lesson at its first step.
    const asked = bookmark.value.jump
    if (asked) {
      keep({ jump: undefined })
      const event = asked.load ? tools.checkpointEvent(all[1], asked.module) : undefined
      if (event) store.dispatch(event)
      open({ module: asked.module, index: asked.index ?? 0 })
    } else resumeKept()
    reviewAsked()
  }

  /** Opens the lesson where it was left: at the end of the course when it stood there (J166). */
  function resumeKept() {
    const atEnd = bookmark.value?.end === true
    resume()
    if (!atEnd) return
    ended.value = true
    keep({ end: true })
  }
  void load()

  /** "Review": the outline opens with the lesson, once. */
  function reviewAsked() {
    if (!bookmark.value?.outline) return
    keep({ outline: undefined, end: undefined })
    ended.value = false
    outline.value = true
  }

  /** The open step is not done yet: its checks are open, or its quiz is not answered right. Next asks first (J166). */
  function notDone(): boolean {
    const now = step.value
    if (now?.kind === 'quiz') return !(result.value?.right ?? false)
    return checks.value.length > 0 && !allPassed.value
  }

  function forward(anyway = false) {
    const course = tutorial.value
    if (!course || last.value) return
    if (!anyway && notDone()) {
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
    if (place.value.index > 0) return open({ module: place.value.module, index: place.value.index - 1 })
    const to = place.value.module - 1
    // The module before is in another workspace of the course: said first, as a jump is (#62).
    if (tools.partStart(course, to) !== part.value) {
      gate.value = false
      backAsked.value = true
      return
    }
    open({ module: to, index: course.modules[to]!.steps.length - 1 })
  }

  /** Back, said and agreed to: the last step of the module before, in the workspace of its part as it was left (#62). */
  async function goBack(): Promise<void> {
    backAsked.value = false
    await toPart(place.value.module - 1, { last: true })
  }

  /** "Finish" on the last step: the course is done, the lesson says so and the catalogue offers to review it (#57). */
  function finish() {
    gate.value = false
    keep({ done: true, end: true })
    ended.value = true
  }

  /** "Review the course", from the lesson that says it is done: the outline. */
  function review() {
    ended.value = false
    keep({ end: undefined })
    outline.value = true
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
      const event = tools.solveEvent(now, store.workspace.value)
      const before = new Set(store.workspace.value.model.objects.map((object) => object.id))
      if (event) await (by ?? store.dispatch)(event)
      const made = store.workspace.value.model.objects.filter((object) => !before.has(object.id)).map((object) => object.id)
      if (made.length > 0 && !by) await reveal?.(made)
      if ((now.kind === 'do' || now.kind === 'fix') && now.nav) {
        const to = now.nav(store.workspace.value)
        await go(to)
        if (to.preview !== undefined && to.preview !== 'none') solvedPreview = to.preview
      }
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
    return now?.kind === 'quiz' && answer.value ? tools.gradeQuiz(now.quiz, answer.value, store.workspace.value) : undefined
  })
  function answerQuiz(given: QuizAnswer) {
    const now = step.value
    if (now?.kind !== 'quiz') return
    // Answered right, the quiz is a step done: the bar, the end and Home count it (J166).
    const right = tools.gradeQuiz(now.quiz, given, store.workspace.value).right
    const finished = (bookmark.value?.finished ?? []).filter((id) => id !== now.id)
    keep({ answers: { ...bookmark.value?.answers, [now.id]: given }, finished: right ? [...finished, now.id] : finished })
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
   * change, and the module's steps (their quiz answers too) are to be done again. A module of
   * another part of the course opens in that part's workspace, at the learner's press (#57); an
   * agent's jump stays here, where it is paired (its tool warns before it replaces a diagram of
   * the learner's own).
   */
  async function jump(to: number, by?: LessonDispatch): Promise<boolean> {
    const course = tutorial.value
    const event = course && tools.checkpointEvent(course, to)
    jumpTo.value = undefined
    if (!event) return false
    if (!by && jumpPlace(to).kind !== 'here') {
      await toPart(to)
      return true
    }
    const map = parts()
    await (by ?? store.dispatch)(event)
    keep({ ...tools.forgetFrom(course, bookmark.value!, to), loaded: to, parts: { ...map, [tools.partStart(course, to)]: workspace } })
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
    const all = await coming(course.load)
    const event = all[0].checkpointEvent(all[1], 0)
    if (!event) throw new Error(`"${course.name}" has no start.`)
    await by(event)
    bookmark.value = { ...newBookmark(course.id, workspace), parts: { 0: workspace } }
    keepBookmark(bookmark.value)
    came(all)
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
    if (failed.value) throw failed.value
    return tutorial.value
  }

  /** What deciding whether a step is done needs: of the other parts of the course, what was kept (#57). */
  const progressContext = () => (bookmark.value ? { ...context(), progress: bookmark.value, part: part.value } : undefined)

  /** Whether every step of a module is done, for the outline's marks. */
  function moduleDone(at: number): boolean {
    const course = tutorial.value
    const now = progressContext()
    return course !== undefined && now !== undefined && (course.modules[at]?.steps.every((one) => tools.stepDoneIn(course, at, one, now)) ?? false)
  }

  /** Whether a step is done, as the outline and an agent (tutorial_status) see it: the same from any workspace of the course (#57). */
  function done(one: Step): boolean {
    const course = tutorial.value
    const now = progressContext()
    const at = course && tools.stepAt(course, one.id)
    return at !== undefined && now !== undefined && tools.stepDoneIn(course!, at.module, one, now)
  }

  function showMe(name?: string) {
    const target = name ?? step.value?.showMe?.[0]
    spot.value = target !== undefined && tools.SHOW_ME[target] ? target : undefined
  }

  const folded = computed(() => bookmark.value?.folded ?? false)
  const fold = (on: boolean) => keep({ folded: on })
  /** The lesson was just closed: a note says the place is kept, with the way back (J159). */
  const closed = ref(false)
  let closedFor: ReturnType<typeof setTimeout> | undefined
  const close = () => {
    closeFailed()
    ended.value = false
    keep({ open: false })
    closed.value = true
    clearTimeout(closedFor)
    closedFor = setTimeout(() => (closed.value = false), CLOSED_NOTE)
  }
  /** "Reopen", from the note: the lesson where it was. */
  async function reopen() {
    closed.value = false
    clearTimeout(closedFor)
    if (!bookmark.value) return
    keep({ open: true })
    if (tutorial.value) resumeKept()
    else await load()
  }

  /**
   * The notation's hints are kept quiet while the open step comes before the one that teaches them
   * (`hintsFrom`): a learner is not greeted by a warning the course has not explained (J166).
   */
  const hintsQuiet = computed(() => {
    const course = tutorial.value
    const from = course?.hintsFrom === undefined ? undefined : tools.stepAt(course, course.hintsFrom)
    if (!shown.value || !from) return false
    const here = place.value
    return here.module < from.module || (here.module === from.module && here.index < from.index)
  })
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
    failed,
    /** Loads the course again that did not come. */
    retry: () => (failed.value instanceof PartNotLoaded ? tryAgain(failed.value, () => void load()) : void load()),
    panel,
    starting,
    tutorial,
    entry,
    bookmark,
    place,
    module,
    step,
    part,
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
    ended,
    backAsked,
    hintsQuiet,
    folded,
    closed,
    reopen,
    openStep,
    answer,
    result,
    forward,
    back,
    goBack,
    finish,
    review,
    solve,
    answerQuiz,
    pick,
    jump,
    jumpPlace,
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
    /** Resumes a course, with its outline open to review it; opens its lesson here when this is its workspace. */
    async resume(course: CourseEntry, options: { review?: boolean } = {}) {
      if (await resumeCourse(course, router, workspace, options.review ?? false)) {
        bookmark.value = bookmarkInWorkspace(workspace)
        if (tutorial.value) {
          resumeKept()
          reviewAsked()
        } else await load()
      }
    },
  }
}

export type Lesson = ReturnType<typeof useLesson>
