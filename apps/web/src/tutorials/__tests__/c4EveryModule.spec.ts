// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { applyEvent, deriveCheckpoints, emptyWorkspace, walkCourse } from '@drillgram/model'
import { c4Tutorial } from '../c4/course'
import { COMPOSE_TO_PASTE } from '../c4/modules/m14'
import { START } from '../c4/seeds'
import { layoutProblems } from './arranged'

// What holds for every module of the C4 course, 0 to 16, whatever it teaches. That its steps hold together
// is c4Course.spec.ts's, the rules of its text courseText.spec.ts's, and what each module teaches and leaves
// behind is in c4Modules*.spec.ts.

const files = import.meta.glob<string>('../c4/modules/*.md', { query: '?raw', import: 'default', eager: true })
/** The course played step by step, once: a walk of all its modules takes over a second. */
const COURSE = walkCourse(c4Tutorial)
/** The workspace before each module, and after the last: the course's own checkpoints end before it. */
const checkpoints = deriveCheckpoints({ ...c4Tutorial, modules: [...c4Tutorial.modules, { id: 'end', title: 'End', steps: [] }] })

/** The last module sends the learner off to a system of their own: nothing is asked there. */
const NO_QUIZ = ['your-turn']
/** Steps whose first sentence says their title again. */
const TITLE_AGAIN = ['containers-open', 'own-people']
/** What a step shows after its section of the Markdown. */
const ADDED: Record<string, string> = { 'scale-compose': `\n\n\`\`\`yaml\n${COMPOSE_TO_PASTE}\n\`\`\`` }

/** The `##` sections of a module's Markdown, in order: the id each is headed by, and its text. */
function sections(markdown: string): [string, string][] {
  const parts = markdown.split(/^## +(.*)$/m)
  const found: [string, string][] = []
  for (let i = 1; i < parts.length; i += 2) found.push([parts[i]!.trim(), (parts[i + 1] ?? '').trim()])
  return found
}

describe.each(c4Tutorial.modules.map((module, m) => ({ m, title: module.title, module })))('module $m of the C4 course, "$title"', ({ m, module }) => {
  const { steps } = module
  const markdown = files[`../c4/modules/m${String(m).padStart(2, '0')}.md`] ?? ''

  it('has 5 to 10 steps and a card of 3 to 5 lines to remember', () => {
    expect(steps.length).toBeGreaterThanOrEqual(5)
    expect(steps.length).toBeLessThanOrEqual(10)
    const lines = (module.remember ?? '').split('\n').filter((line) => line.trim() !== '')
    expect(lines.length).toBeGreaterThanOrEqual(3)
    expect(lines.length).toBeLessThanOrEqual(5)
  })

  it('takes the text of each step from its section of the Markdown, in order', () => {
    expect(steps.map((step) => [step.id, step.text])).toEqual(sections(markdown).map(([id, text]) => [id, text + (ADDED[id] ?? '')]))
  })

  it('has steps to do or fix, and quizzes', () => {
    expect(steps.some((step) => step.kind === 'do' || step.kind === 'fix')).toBe(true)
    expect(steps.some((step) => step.kind === 'quiz')).toBe(!NO_QUIZ.includes(module.id))
  })

  it('opens no step with its title again', () => {
    for (const step of steps) expect(step.text.replace(/[*_]/g, '').trim().toLowerCase().startsWith(step.title.toLowerCase()), step.id).toBe(TITLE_AGAIN.includes(step.id))
  })

  it.each(COURSE.filter((one) => one.module === m).map((walked) => ({ id: walked.step.id, walked })))('begins the step "$id" drawn with no card on another', ({ walked }) => {
    expect(layoutProblems(walked.before)).toEqual([])
  })

  it('ends drawn with no card on another, and makes each seed from scratch so too', () => {
    expect(layoutProblems(checkpoints[m + 1]!)).toEqual([])
    const start = START.reduce(applyEvent, emptyWorkspace())
    for (const step of steps) if (step.kind === 'fix') expect(layoutProblems(step.seed(start).reduce(applyEvent, start)), step.id).toEqual([])
  })
})
