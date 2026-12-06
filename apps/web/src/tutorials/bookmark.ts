import { loadedModule, newProgress } from '@drillgram/model'
import type { History, TutorialProgress } from '@drillgram/model'

// Where a learner is in each course, kept in this browser (owner, Q1 A), as the tour keeps its
// step: the step that was open, the steps finished, the quiz answers, and the workspace the
// course opened in. Nothing of it is in the workspace's log.

export interface Bookmark extends TutorialProgress {
  course: string
  /** The workspace the course opened in: the lesson is there and nowhere else. */
  workspace: string
  /** The lesson is shown in its workspace; closed, "Learn" offers to resume. */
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
  /**
   * Every step of the course is done, as the lesson saw it last; kept only once it was finished
   * (`done`). Done and complete, the catalogue offers to review the course; done and not, a jump
   * back forgot steps, to resume it at the first step not done (#64).
   */
  complete?: boolean
  /** "Review" was asked from the catalogue: the outline opens with the lesson, once. */
  outline?: boolean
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

/** Keeps a bookmark, in the place of the course's one before. */
export function keepBookmark(bookmark: Bookmark): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [bookmark.course]: bookmark }))
  } catch {
    // Storage refused (a private window): a reload opens the course at its first step not done.
  }
}
