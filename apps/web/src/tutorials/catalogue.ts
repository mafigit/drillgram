import type { Tutorial } from '@drillgram/model'
import { part } from '../lib/partArriving'

// The catalogue of courses (Tutorial 2/11): what "Courses" offers. A course's content is loaded
// only when it is started, so the main bundle stays as it is (`.md?raw` works in Vite alone).

export interface CourseEntry {
  /** The course's id, as its `Tutorial` has it: bookmarks keep it. */
  id: string
  name: string
  /** What it teaches, in a sentence. */
  about: string
  /** About how long it takes. */
  minutes: number
  /** Its About card, in Markdown: where its ideas come from. */
  card?: () => Promise<string>
  /** The course itself; none while it is being written. Throws `PartNotLoaded` where it does not come. */
  load?: () => Promise<Tutorial>
  /** The parts its outline groups the modules in, each by the module it begins with (J159); none: one list. */
  parts?: readonly { title: string; from: number }[]
}

/** The courses, in the order the catalogue shows them. Add entries at the end. */
export const COURSES: readonly CourseEntry[] = [
  {
    id: 'fixture',
    name: 'How courses work',
    about: 'Seven short steps on Bike Share: a step to do, one to fix, the kinds of quiz, and the help a course gives.',
    minutes: 3,
    load: part(async () => (await import('./fixture/course')).fixtureTutorial),
  },
  {
    id: 'c4',
    name: 'The C4 model',
    about: 'Draw software architecture at four levels of detail, on the diagrams of a city bike-sharing company.',
    minutes: 180,
    card: async () => (await import('./c4/about.md?raw')).default,
    load: part(async () => (await import('./c4/course')).c4Tutorial),
    parts: [
      { title: 'Getting started', from: 0 },
      { title: 'The four levels', from: 3 },
      { title: 'Beyond the levels', from: 9 },
      { title: 'Practice', from: 15 },
    ],
  },
]

export const courseNamed = (id: string) => COURSES.find((course) => course.id === id)

/** How long a course takes, said the same on Home and in the catalogue. */
export const courseLength = (minutes: number) => (minutes < 60 ? `About ${minutes} minutes` : `About ${Math.round(minutes / 60)} hours, over several sittings`)

/** The course after this one, to go on with at the end of it; none after the last. */
export const courseAfter = (id: string): CourseEntry | undefined => {
  const at = COURSES.findIndex((course) => course.id === id)
  return at < 0 ? undefined : COURSES.slice(at + 1).find((course) => course.load !== undefined)
}
