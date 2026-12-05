import type { Tutorial } from '@drillgram/model'

// The catalogue of tutorials (Tutorial 2/11): what "Learn" offers. A course's content is loaded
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
  /** The course itself; none while it is being written. */
  load?: () => Promise<Tutorial>
}

/** The courses, in the order the catalogue shows them. Add entries at the end. */
export const COURSES: readonly CourseEntry[] = [
  {
    id: 'fixture',
    name: 'Try the tutorials',
    about: 'A few short steps about Bike Share, to see how a tutorial works.',
    minutes: 3,
    load: async () => (await import('./fixture/course')).fixtureTutorial,
  },
  {
    id: 'c4',
    name: 'The C4 model',
    about: 'Draw software architecture at four levels of detail, on the diagrams of a city bike-sharing company.',
    minutes: 180,
    card: async () => (await import('./c4/about.md?raw')).default,
    load: async () => (await import('./c4/course')).c4Tutorial,
  },
]

export const courseNamed = (id: string) => COURSES.find((course) => course.id === id)
