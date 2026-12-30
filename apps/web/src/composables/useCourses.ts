import { useWorkspaces } from './useWorkspaces'
import { courseShown } from '../session/courseCards'
import { bookmarkOf } from '../tutorials/bookmark'
import type { CourseEntry } from '../tutorials/catalogue'

/**
 * What this browser knows of each course: whether it was started, finished, done whole, and how far
 * in it is. The catalogue ("Courses") and Home (J159) say the same of a course, and offer the same
 * press for it: Start, Resume or Review (session/courseCards.ts).
 */
export function useCourses() {
  const { workspaces } = useWorkspaces()
  return { shown: (course: CourseEntry) => courseShown(course, bookmarkOf(course.id), workspaces.value) }
}
