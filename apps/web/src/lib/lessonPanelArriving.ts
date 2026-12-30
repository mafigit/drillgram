import { part } from './partArriving'

/** What shows the lesson of a course, which comes as the course's workspace opens. Throws `PartNotLoaded` where it does not come. */
export const lessonPanel = part(async () => (await import('../components/tutorial/LessonPanel.vue')).default)
