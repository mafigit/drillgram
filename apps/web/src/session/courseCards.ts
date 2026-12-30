import { newBookmark, placeSaid, progressOf } from '../tutorials/bookmark'
import type { Bookmark } from '../tutorials/bookmark'
import { courseLength } from '../tutorials/catalogue'
import type { CourseEntry } from '../tutorials/catalogue'

// The courses as they are offered (J159, J166), on Home and in the catalogue the same: what the card of each
// says, and what its press opens or makes. The core says the same (`tutorial_step` with `do`,
// packages/core/src/tutorial/cards.rs), for the native apps.

export const COURSES_TITLE = 'Courses'
export const COURSES_ABOUT = 'Learn by doing, in the editor itself. A course opens in a workspace of its own: your diagrams stay as they are.'

/** A workspace there is; without a `role` it is the learner's own. */
export interface WorkspaceThere {
  id: string
  name: string
  role?: string
}

export interface CourseButton {
  /** What is asked of `coursePressed`: `review` opens the outline with the lesson. */
  key: 'open' | 'review'
  says: 'Start' | 'Resume' | 'Review'
  /** Its name to a screen reader. */
  about: string
  look: 'strong' | 'outline' | 'plain'
}

export interface CourseShown {
  id: string
  name: string
  about: string
  /** Said first, with a tick: every step is done, or it was finished once. */
  mark?: 'Course done' | 'Finished'
  /** How long it takes, or how far the learner is. */
  says?: string
  /** How far in, 0 to 100: the hairline, and its name. */
  progress?: { at: number; about: string }
  /** In their order, the one that goes on last; none while the course is being written. */
  buttons: CourseButton[]
  /** Said in their place. */
  none?: string
}

/** The learner's own workspace of this name, made by a course before (in another browser, say). */
const named = (workspaces: readonly WorkspaceThere[], name: string) => workspaces.find((one) => one.name === name && (one.role ?? 'owner') === 'owner')
/** The workspace the course was left in, while it is there. */
const left = (kept: Bookmark | undefined, workspaces: readonly WorkspaceThere[]) => (kept ? workspaces.find((one) => one.id === kept.workspace) : undefined)
/** Finished once, and every step still done: it is offered to review. A jump back since forgot steps: to resume, and to review (#64). */
const complete = (kept: Bookmark) => kept.done === true && kept.complete !== false

/** What a course's card says; `kept`: its bookmark. */
export function courseShown(course: CourseEntry, kept: Bookmark | undefined, workspaces: readonly WorkspaceThere[]): CourseShown {
  // Started here with its workspace still there, or its workspace was made in another browser: resumed, not started a second time (#57).
  const resumable = left(kept, workspaces) !== undefined || named(workspaces, course.name) !== undefined
  const finished = resumable && kept?.done === true
  const whole = finished && complete(kept!)
  const progress = kept && resumable ? progressOf(kept) : undefined
  const said = progress === undefined ? undefined : placeSaid(kept!)
  const button = (key: CourseButton['key'], says: CourseButton['says'], look: CourseButton['look']): CourseButton => ({ key, says, about: `${says} ${course.name}`, look })
  const goesOn = whole ? button('open', 'Review', 'outline') : resumable ? button('open', 'Resume', 'strong') : button('open', 'Start', 'outline')
  return {
    id: course.id,
    name: course.name,
    about: course.about,
    ...(whole ? { mark: 'Course done' } : { ...(finished && said !== undefined && { mark: 'Finished' }), says: said ?? courseLength(course.minutes) }),
    ...(!whole && progress !== undefined && said !== undefined && { progress: { at: Math.round(progress * 100), about: `Progress in ${course.name}` } }),
    ...(course.load ? { buttons: [...(finished && !whole ? [button('review', 'Review', 'plain')] : []), goesOn] } : { buttons: [], none: 'Being written' }),
  }
}

/**
 * What a press on a course does: it opens a workspace, its bookmark kept before, or one is to be made under a name first,
 * the course's first checkpoint its one change; asked again with that one (`made`), it is opened. None for a course that
 * is being written.
 */
export type CoursePressed = { opens: string; bookmark: Bookmark } | { makes: { name: string } } | undefined

export function coursePressed(
  course: CourseEntry,
  kept: Bookmark | undefined,
  workspaces: readonly WorkspaceThere[],
  {
    review = false,
    paired = false,
    made,
  }: {
    /** The outline opens with the lesson. */
    review?: boolean
    /** An agent is paired with the workspace that is left: it is paired no more, and the lesson says so. */
    paired?: boolean
    /** The workspace that was made for it. */
    made?: string
  } = {},
): CoursePressed {
  const begins = (workspace: string): CoursePressed => ({ opens: workspace, bookmark: { ...newBookmark(course.id, workspace), parts: { 0: workspace }, ...(paired && { pairAgain: true }) } })
  if (made !== undefined) return begins(made)
  // Starting it again would put the lesson back at its first step, over a diagram that has the later work.
  if (kept && left(kept, workspaces)) return { opens: kept.workspace, bookmark: { ...kept, open: true, ...((review || complete(kept)) && { outline: true }) } }
  if (!course.load) return undefined
  const before = named(workspaces, course.name)
  return before ? begins(before.id) : { makes: { name: course.name } }
}
