import { checkpointEvent, forgetFrom, keptPart, partStart, stepAt } from '@drillgram/model'
import type { Nav, StepPlace, Tutorial, TutorialKeyEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { partsOf } from '../tutorials/bookmark'
import type { Bookmark } from '../tutorials/bookmark'
import type { CourseEntry } from '../tutorials/catalogue'
import type { WorkspaceThere } from './courseCards'
import type { JumpPlace } from './lessonShown'

// The parts of a course that are done in workspaces of their own (#57): where a jump or Back leads, and the workspace and
// the bookmark it goes on with. It comes with the course (lib/lesson.ts). The core says the same (`lessonPressed`,
// packages/core/src/session/lesson/pressed.rs), for the native apps.

/** The lesson in the workspace it is in. */
export interface LessonHere {
  course: Tutorial
  entry?: CourseEntry
  /** Its bookmark, and the module this workspace's part of the course begins with. */
  bookmark: Bookmark
  part: number
  /** The open workspace's id, what it holds, where the learner is in it, and the key of the open view. */
  workspace: string
  ws: Workspace
  nav: Nav
  key: readonly TutorialKeyEntry[]
  /** The learner's workspaces. */
  workspaces: readonly WorkspaceThere[]
}

/** The workspace of the part that a module is in: the one it had, else the learner's own of its name, made by the course before; and what a new one is called. */
function placeOfPart({ course, entry, bookmark, part, workspaces }: LessonHere, to: number) {
  const start = partStart(course, to)
  const fresh = course.modules[start]?.fresh
  const name = fresh?.name ?? entry?.name ?? course.name
  const id = partsOf(bookmark, part)[start]
  const there = workspaces.find((one) => one.id === id) ?? workspaces.find((one) => one.name === name && (one.role ?? 'owner') === 'owner')
  return { start, fresh, name, id, there }
}

/** What a jump to a module does: here, in another workspace of the course, or in a new one. */
export function jumpPlace(here: LessonHere, to: number): JumpPlace {
  const { start, fresh, name, id, there } = placeOfPart(here, to)
  const own = here.course.modules[here.part]?.fresh !== undefined && here.ws.model.objects.length > 0
  if (start === here.part || id === here.workspace) return { kind: 'here', own }
  if (there) return { kind: 'there', name: there.name, own: fresh !== undefined, here: here.workspaces.find((one) => one.id === here.workspace)?.name ?? 'This workspace' }
  return { kind: 'new', name }
}

/**
 * What going to another part of the course does: it opens a workspace, its bookmark kept before, or one is to be made
 * under a name first, the module's checkpoint its one change; asked again with that one (`made`), it is opened.
 * `failed`: said where it could not be made. None for a module without a start.
 */
export type PartPressed = { opens: string; bookmark: Bookmark } | { makes: { name: string; event: WorkspaceEvent; failed: string } } | undefined

/**
 * Goes to a module of another part of the course, in the workspace of that part. The learner's own diagram is never
 * replaced: a part of their own opens again as it is, at its first module. What is done in the part left counts on from
 * there. `last`: at the module's last step, its workspace as it was left, which Back goes to from the first step of the
 * part after (#62); `index`: at this step of it, so too (J159).
 */
export function partPressed(here: LessonHere, to: number, { last = false, index: at, paired = false, made }: { last?: boolean; index?: number; paired?: boolean; made?: string } = {}): PartPressed {
  const { course, bookmark, part } = here
  const { start, fresh, name, there } = placeOfPart(here, to)
  const { steps } = course.modules[to]!
  const progress = { ...bookmark, ...keptPart(course, { ws: here.ws, nav: here.nav, key: here.key, progress: bookmark, part }, part) }
  /** The module's steps are to be done again: a course finished once is not done any more (#64). */
  const again = { ...progress, ...forgetFrom(course, progress, to), ...(progress.done && { complete: false }) }
  const goesOn = (workspace: string) => ({ workspace, parts: { ...partsOf(bookmark, part), [start]: workspace }, open: true, ...(paired && { pairAgain: true }) })
  // By now it is among the workspaces, under its name.
  if (made !== undefined) return { opens: made, bookmark: { ...again, ...goesOn(made), loaded: to, step: steps[0]?.id } }
  if (there) {
    const stay = last || at !== undefined
    const load = !stay && !(fresh && to === start)
    const index = at ?? steps.length - 1
    return {
      opens: there.id,
      bookmark: {
        ...(load ? again : progress),
        ...goesOn(there.id),
        loaded: load || stay ? to : start,
        step: steps[stay ? index : 0]?.id,
        jump: { module: to, load, ...(stay && { index }) },
      },
    }
  }
  const event = checkpointEvent(course, to)
  return event && { makes: { name, event, failed: `"${name}" could not be made.` } }
}

/** Whether a step comes before the one that teaches the notation's hints (`hintsFrom`): they are kept quiet till then (J166). */
export function beforeHints(course: Tutorial, place: StepPlace): boolean {
  const from = course.hintsFrom === undefined ? undefined : stepAt(course, course.hintsFrom)
  return from !== undefined && (place.module < from.module || (place.module === from.module && place.index < from.index))
}
