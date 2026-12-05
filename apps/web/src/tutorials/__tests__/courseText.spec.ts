// The text lint over every course file, and the About card's credit (docs/agents/tutorials.md).
import { describe, expect, it } from 'vitest'
import { SHOW_ME_ANCHORS } from '../anchors'
import { COURSES } from '../catalogue'
import { COURSE_HOSTS, lintCourse, lintCourseText } from './textLint'

const files = import.meta.glob<string>('../**/*.md', { query: '?raw', import: 'default', eager: true })
const anchors = new Set(SHOW_ME_ANCHORS)
// The About card alone also links the licence of c4model.com.
const ABOUT = '../c4/about.md'
const hostsOf = (path: string) => (path === ABOUT ? [...COURSE_HOSTS, 'creativecommons.org'] : COURSE_HOSTS)

describe('course text', () => {
  it('finds the course files', () => {
    expect(Object.keys(files)).toContain(ABOUT)
  })

  it.each(Object.entries(files))('%s keeps to the text rules', (path, markdown) => {
    expect(lintCourseText(path.slice(3), markdown, { anchors, hosts: hostsOf(path) })).toEqual([])
  })
})

describe("the C4 course's About card", () => {
  const about = files[ABOUT] ?? ''

  it('credits the C4 model to Simon Brown and links c4model.com and its licence', () => {
    expect(about).toContain('Simon Brown')
    expect(about).toContain('](https://c4model.com)')
    expect(about).toContain('[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)')
  })

  it('recommends his book for further reading', () => {
    expect(about).toMatch(/\*The C4 Model\*/)
    expect(about).toMatch(/further reading/i)
  })
})

describe('course steps', () => {
  it('finds the courses of the catalogue', () => {
    expect(COURSES.map((course) => course.id)).toContain('fixture')
  })

  it.each(COURSES.filter((course) => course.load !== undefined).map((course) => [course.id, course] as const))(
    '%s keeps to the text rules in its steps, quizzes and hints',
    async (id, course) => {
      expect(lintCourse(id, await course.load!(), { anchors })).toEqual([])
    },
  )
})
