import { part } from './partArriving'

/**
 * What runs a course's steps (lesson.ts), which comes with the course: at the press that starts or resumes one, and as
 * its workspace opens. Throws `PartNotLoaded` where it does not come.
 */
export const lessonPart = part(() => import('./lesson'))
export type LessonPart = Awaited<ReturnType<typeof lessonPart>>
