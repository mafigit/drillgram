import { useWorkspaces } from './useWorkspaces'
import { bookmarkOf, progressOf } from '../tutorials/bookmark'
import type { CourseEntry } from '../tutorials/catalogue'

/**
 * What this browser knows of each course: whether it was started, finished, done whole, and how far
 * in it is. The catalogue ("Courses") and Home (J159) say the same of a course, and offer the same
 * press for it: Start, Resume or Review.
 */
export function useCourses() {
  const { workspaces } = useWorkspaces()
  /**
   * A course started in this browser whose workspace is still there, or one whose workspace (named
   * after it) was made in another: it is resumed, not started a second time (#57).
   */
  const resumable = (course: CourseEntry) => {
    const kept = bookmarkOf(course.id)
    return workspaces.value.some((known) => (kept !== undefined && known.id === kept.workspace) || (known.name === course.name && known.role === 'owner'))
  }
  /** A course finished once in this browser: the card says so (#57, #64). */
  const finished = (course: CourseEntry) => resumable(course) && bookmarkOf(course.id)?.done === true
  /** Finished, and every step still done: it is offered to review. A jump back since forgot steps: to resume, and to review (#64). */
  const complete = (course: CourseEntry) => finished(course) && bookmarkOf(course.id)?.complete !== false
  /** What the course's button does. */
  const action = (course: CourseEntry): 'Start' | 'Resume' | 'Review' => (complete(course) ? 'Review' : resumable(course) ? 'Resume' : 'Start')
  /** Where the learner is in a course started here, "Module 4 of 17", and how far that is, 0 to 1. */
  const where = (course: CourseEntry): { said: string; progress: number } | undefined => {
    const kept = bookmarkOf(course.id)
    const progress = kept && resumable(course) ? progressOf(kept) : undefined
    if (!kept?.at || progress === undefined) return undefined
    return { said: `Module ${kept.at.module + 1} of ${kept.at.modules}`, progress }
  }
  return { resumable, finished, complete, action, where }
}
