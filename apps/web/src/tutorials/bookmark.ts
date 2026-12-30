import { loadedModule, newProgress } from '@drillgram/model'
import type { History, TutorialProgress } from '@drillgram/model'
import { courseNamed } from './catalogue'

// Where a learner is in each course, kept in this browser (owner, Q1 A), as the tour keeps its
// step: the step that was open, the steps finished, the quiz answers, and the workspace the
// course opened in. Nothing of it is in the workspace's log.

export interface Bookmark extends TutorialProgress {
  course: string
  /** The workspace the course opened in: the lesson is there and nowhere else. */
  workspace: string
  /** The lesson is shown in its workspace; closed, "Courses" offers to resume. */
  open: boolean
  /** An agent was paired with the workspace that was left for the course: it is to pair again here. */
  pairAgain?: boolean
  /** The column is folded to its rail. */
  folded?: boolean
  /**
   * The module whose checkpoint was loaded last in the workspace: a jump to it, the learner's or
   * an agent's, or the start of a module done in a workspace of its own (`fresh`). The lesson
   * resumes there or after it, and the part of the course the workspace is for is the one it is
   * in (`loadedIn`).
   */
  loaded?: number
  /**
   * The workspace of each part of the course the learner was in, by the module the part begins
   * with (#57): a jump to a module of another part goes to its workspace, and a part done in a
   * workspace of its own opens the same one again. The open part's is `workspace`.
   */
  parts?: Readonly<Record<string, string>>
  /** A jump asked in another workspace (#57): the module, whether its checkpoint is loaded here when the lesson opens, and the step it opens at (Back, #62; its first without). */
  jump?: { module: number; load: boolean; index?: number }
  /** The course was finished once: the catalogue says so (#64). */
  done?: boolean
  /** The lesson stands at the end of the course: closed and opened again, it is there still (J166). */
  end?: boolean
  /**
   * Every step of the course is done, as the lesson saw it last; kept only once it was finished
   * (`done`). Done and complete, the catalogue offers to review the course; done and not, a jump
   * back forgot steps, to resume it at the first step not done (#64).
   */
  complete?: boolean
  /** "Review" was asked from the catalogue: the outline opens with the lesson, once. */
  outline?: boolean
  /**
   * Where the lesson was last, in the whole course: its module and how many there are. Home says it
   * without loading the course (J159).
   */
  at?: { module: number; modules: number; step?: number; steps?: number; total?: number }
}

/** The workspace of each part of the course, the open one's too, by the module the part begins with (as a bookmark kept before parts were known has it, its own). */
export const partsOf = (bookmark: Bookmark, part: number): Record<string, string> => ({ ...bookmark.parts, [part]: bookmark.workspace })

/**
 * The module whose checkpoint was loaded last in a course's workspace, as the bookmark kept it: the
 * log cannot always say (a jump that changed nothing is no change in it, and a long log is cut
 * short), and a jump undone leaves the lesson where it was. Else the last one in the log (a
 * course an agent started here), else the course's start.
 */
export const loadedIn = (bookmark: Bookmark, history: History): number => bookmark.loaded ?? loadedModule(history, bookmark.course) ?? 0

const KEY = 'drillgram.tutorials'

export function newBookmark(course: string, workspace: string): Bookmark {
  return { course, workspace, open: true, ...newProgress() }
}

const isBookmark = (value: unknown, course: string): value is Bookmark => {
  const kept = value as Partial<Bookmark> | null
  return (
    typeof kept === 'object' &&
    kept !== null &&
    kept.course === course &&
    typeof kept.workspace === 'string' &&
    Array.isArray(kept.finished) &&
    Array.isArray(kept.seeded) &&
    typeof kept.answers === 'object' &&
    kept.answers !== null
  )
}

function readAll(): Record<string, Bookmark> {
  try {
    const kept = JSON.parse(window.localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    if (typeof kept !== 'object' || kept === null) return {}
    return Object.fromEntries(Object.entries(kept).filter(([course, value]) => isBookmark(value, course))) as Record<string, Bookmark>
  } catch {
    return {}
  }
}

/** The bookmark of a course; none when it was never started in this browser. */
export const bookmarkOf = (course: string): Bookmark | undefined => readAll()[course]

/** The bookmark of the course that opened in this workspace; none in any other. */
export const bookmarkInWorkspace = (workspace: string): Bookmark | undefined => Object.values(readAll()).find((kept) => kept.workspace === workspace)

/**
 * The bookmark of the course a workspace is for: the one the lesson is in, or another part of a
 * course (J159).
 */
const bookmarkOfWorkspace = (workspace: string): Bookmark | undefined =>
  Object.values(readAll()).find((kept) => kept.workspace === workspace || Object.values(kept.parts ?? {}).includes(workspace))

/**
 * What a course's workspace says: on its row on Home that a course made it, and where the learner is when the
 * lesson is in it (J159); and in the question before it is deleted what goes with it (J161). None for a workspace
 * of no course. The core says the same (`places`, packages/core/src/tutorial/cards.rs), for the native apps.
 */
export function courseOfWorkspace(workspace: string): { says: string; goes: string } | undefined {
  const kept = bookmarkOfWorkspace(workspace)
  const course = kept && courseNamed(kept.course)
  if (!kept || !course) return undefined
  const place = kept.workspace === workspace ? placeSaid(kept) : undefined
  return { says: place ? `Course · ${place}` : 'Course', goes: `Your place in "${course.name}" goes with it.` }
}

/**
 * The way back to a lesson that is closed, for as long as it is (J168); none while it is open, or without one. The core
 * says the same (`closed` of `lesson`, packages/core/src/session/lesson_panel.rs), for the native apps.
 */
export const lessonClosed = (bookmark: Bookmark | undefined) =>
  bookmark && !bookmark.open ? ({ key: 'reopen', says: 'Resume lesson', about: 'Resume lesson: the course of this workspace, where you left it' } as const) : undefined

/** What the lesson's column says before the course has come, too: its name, and the button that closes it. The rest is `LESSON_WORDS` (session/lessonShown.ts). */
export const LESSON_COLUMN = {
  lesson: 'Lesson',
  /** `about`: what the button does, said more fully as the pointer rests on it. */
  close: { says: 'Close the lesson', about: 'Close the lesson: your place is kept, and Resume lesson in the top bar opens it again' },
} as const

/**
 * How far into its course a bookmark is, from 0 to 1: the modules behind it and the share of the
 * open one's steps. None before the lesson said where it is.
 */
export function progressOf(bookmark: Bookmark): number | undefined {
  const at = bookmark.at
  if (!at || at.modules <= 0) return undefined
  // The steps done of all, as the lesson's bar and its end say; a bookmark kept before the course's
  // count was known says how far its place is instead.
  if (at.total) return Math.min(1, new Set(bookmark.finished).size / at.total)
  const within = at.steps && at.step !== undefined ? at.step / at.steps : 0
  return Math.min(1, (at.module + within) / at.modules)
}

/**
 * Where a bookmark is, in words, as the lesson's end says it: "2 of 7 steps done" (J166). A bookmark
 * kept before the course's count was known says its module instead. None before the lesson said
 * where it is.
 */
export function placeSaid(bookmark: Bookmark): string | undefined {
  const at = bookmark.at
  if (!at) return undefined
  return at.total ? `${Math.min(at.total, new Set(bookmark.finished).size)} of ${at.total} steps done` : `Module ${at.module + 1} of ${at.modules}`
}

/** Keeps a bookmark, in the place of the course's one before. */
export function keepBookmark(bookmark: Bookmark): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [bookmark.course]: bookmark }))
  } catch {
    // Storage refused (a private window): a reload opens the course at its first step not done.
  }
}
