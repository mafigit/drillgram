// The text lint over every course file, and the About card's credit (docs/agents/tutorials.md).
import { describe, expect, it } from 'vitest'
import { SHOW_ME_ANCHORS } from '../anchors'
import { COURSES } from '../catalogue'
import { COURSE_HOSTS, lintCourse, lintCourseText } from './textLint'

const files = import.meta.glob<string>('../**/*.md', { query: '?raw', import: 'default', eager: true })
const anchors = new Set(SHOW_ME_ANCHORS)
// The About card alone also links the licence of c4model.com.
const ABOUT = '../c4/about.md'
// Loaded before the tests, not in one: a course brings the whole model with it, which is seconds
// of the 5 s a test has where nothing loaded it before, and the lint is milliseconds (#119).
const courses = await Promise.all(COURSES.flatMap((course) => (course.load === undefined ? [] : [course.load().then((tutorial) => [course.id, tutorial] as const)])))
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

  it('says the course adapts the material of c4model.com, with changes, naming the work and its author', () => {
    expect(about).toMatch(/adapts/i)
    expect(about).toMatch(/changes/i)
    expect(about).toMatch(/\*The C4 model for visualising software architecture\* by Simon Brown/)
  })

  // Who a lesson credits, and the word of theirs it uses, which names them there too.
  const CREDITED = [
    ['Grady Booch', 'Booch'],
    ['Eric Evans', 'Evans'],
    ['Mel Conway', 'Conway'],
    ['WCAG 1.4.1', 'WCAG 1.4.1'],
    ['Nick Rozanski and Eoin Woods', 'Rozanski'],
    ['Michael Nygard', 'Nygard'],
  ] as const
  const lessons = Object.entries(import.meta.glob<string>('../c4/modules/*.{md,ts}', { query: '?raw', import: 'default', eager: true }))

  it.each(CREDITED)('names %s, whose idea a lesson uses and credits', (who, word) => {
    expect(about).toContain(who)
    expect(lessons.filter(([, text]) => text.includes(word)).length, word).toBeGreaterThan(0)
  })

  it('names nobody whose idea no lesson uses', () => {
    for (const nobody of ['Fairbanks', 'Fowler', 'Lewis', 'Miller']) {
      expect(about).not.toContain(nobody)
      expect(lessons.filter(([, text]) => text.includes(nobody)).map(([path]) => path)).toEqual([])
    }
  })

  it('credits Eric Evans in each module that speaks of a bounded context', () => {
    const modules = new Map<string, string>()
    for (const [path, text] of lessons) {
      const module = path.replace(/\.(md|ts)$/, '')
      modules.set(module, `${modules.get(module) ?? ''}\n${text}`)
    }
    const speaking = [...modules].filter(([, text]) => /bounded context/i.test(text))
    expect(speaking).not.toEqual([])
    for (const [module, text] of speaking) expect(text, module).toContain('Evans')
  })
})

describe('course steps', () => {
  it('finds the courses of the catalogue', () => {
    expect(courses.map(([id]) => id)).toContain('fixture')
  })

  it.each(courses)('%s keeps to the text rules in its steps, quizzes and hints', (id, tutorial) => {
    expect(lintCourse(id, tutorial, { anchors })).toEqual([])
  })
})
