import { describe, expect, it } from 'vitest'
import type { CheckStatus, Tutorial } from '@drillgram/model'
import { lessonClosed, newBookmark } from '../../tutorials/bookmark'
import { LESSON_WORDS, lessonShown } from '../lessonShown'
import type { JumpPlace, LessonNow, LessonShown } from '../lessonShown'

const work = { solve: () => [], checks: [] }
const course = {
  id: 't',
  name: 'Trains',
  modules: [
    { id: 'm0', title: 'Start', steps: [{ id: 'r', kind: 'read', title: 'Read', text: 'Click a box, then press Delete.' }] },
    {
      id: 'm1',
      title: 'Draw',
      remember: 'Boxes have names.',
      steps: [
        { ...work, id: 'd', kind: 'do', title: 'Do', text: 'Do it.', hints: ['Press Add.', 'Look.'], showMe: ['add-shape'] },
        { id: 'q', kind: 'quiz', title: 'Ask', text: '', quiz: { type: 'choose', question: '?', options: [{ id: 'a', text: 'A', right: true, why: 'Yes.' }] } },
      ],
    },
  ],
} as unknown as Tutorial
const failing = (id: string, why: string): CheckStatus => ({ id, says: id, pass: false, why })
const passing = (id: string): CheckStatus => ({ id, says: id, pass: true })
const shown = (more: Partial<LessonNow> = {}): LessonShown =>
  lessonShown({ course, place: { module: 1, index: 0 }, checks: [], done: () => false, jumpPlace: () => ({ kind: 'here', own: false }), nameOf: (id) => id, ...more })!
const buttons = (now: LessonShown) => (now.foot && 'buttons' in now.foot ? now.foot.buttons.map(({ key, look, off }) => [key, look, off ?? false]) : [])

describe('a lesson as its panel shows it (J118, J159, J166)', () => {
  it('says where the learner is, and how far in the whole course', () => {
    const now = shown({ checks: [passing('a'), failing('b', 'No.')], bookmark: { ...newBookmark('t', 'w'), finished: ['r', 'gone'] } })
    expect(now).toMatchObject({ where: { module: 'Module 2 of 2', title: 'Draw', step: 'Step 1 of 2' }, brief: 'Step 1 of 2 · 1 of 2 checks', passed: false, progress: 33 })
    expect(shown().brief).toBe('Step 1 of 2')
  })

  it('says whether it is folded to its rail, as the bookmark keeps it', () => {
    expect(shown({ bookmark: { ...newBookmark('t', 'w'), folded: true } }).folded).toBe(true)
    expect(shown({ bookmark: { ...newBookmark('t', 'w'), folded: false } })).not.toHaveProperty('folded')
    expect(shown()).not.toHaveProperty('folded')
  })

  it('has the words of the panel itself with it, at a step and at the end', () => {
    expect(shown().words).toBe(LESSON_WORDS)
    expect(shown({ open: { ended: true } }).words).toMatchObject({ lesson: 'Lesson', progress: 'Course progress', checks: 'Checks', clues: 'Clues for this step', close: { says: 'Close the lesson' } })
  })

  it('offers a closed lesson again, and none where it is open or there is none (J168)', () => {
    const kept = newBookmark('t', 'w')
    expect(lessonClosed({ ...kept, open: false })).toEqual({ key: 'reopen', says: 'Resume lesson', about: 'Resume lesson: the course of this workspace, where you left it' })
    expect(lessonClosed(kept)).toBeUndefined()
    expect(lessonClosed(undefined)).toBeUndefined()
  })

  it('says a reason that several open checks share once', () => {
    const now = shown({ checks: [failing('a', 'No box.'), passing('b'), failing('c', 'No box.'), failing('d', 'No line.')] })
    expect(now.step!.checks.map(({ sign, why }) => [sign, why])).toEqual([['Not done:', 'No box.'], ['Done:', undefined], ['Not done:', undefined], ['Not done:', 'No line.']])
  })

  it('gives clues one at a time, and dims the help once every check is done', () => {
    const help = (more: Partial<LessonNow>) => shown(more).step!.help.buttons.map(({ says, off }) => [says, off])
    expect(help({})).toEqual([['Clue', false], ['Show me', false], ['Do it for me', false]])
    expect(help({ open: { hints: 1, solving: true } })).toEqual([['Another clue', false], ['Show me', false], ['Do it for me', true]])
    expect(help({ open: { hints: 2 }, checks: [passing('a')] })).toEqual([['Show me', true], ['Do it for me', true]])
    expect(shown({ open: { hints: 1 }, touch: true }).step!.clues).toEqual(['Tap Add.'])
  })

  it('has Next stand out once the step is done, and asks before it is left undone', () => {
    expect(buttons(shown({ checks: [failing('a', 'No.')] }))).toEqual([['back', 'plain', false], ['next', 'outline', false]])
    expect(buttons(shown({ checks: [passing('a')] }))[1]).toEqual(['next', 'strong', false])
    expect(buttons(shown({ place: { module: 0, index: 0 } }))).toEqual([['back', 'plain', true], ['next', 'strong', false]])
    expect(buttons(shown({ place: { module: 1, index: 1 } }))[1]).toEqual(['finish', 'outline', false])
    expect(shown({ checks: [passing('a'), failing('b', 'No.')], open: { gate: true } }).foot).toMatchObject({ asks: { says: '1 of 2 done: continue anyway?', buttons: [{ key: 'anyway', look: 'plain' }, { key: 'stay', look: 'strong' }] } })
  })

  it('says what to remember only once a quiz at the end of a module is answered right', () => {
    const place = { module: 1, index: 1 }
    expect(shown({ place }).step).not.toHaveProperty('remember')
    expect(shown({ place, result: { right: true, said: [] } }).step!.remember).toEqual({ title: 'What to remember', text: 'Boxes have names.' })
  })

  it('taps on a touch screen, but the keys of a keyboard', () => {
    expect(shown({ place: { module: 0, index: 0 }, touch: true }).step!.text).toBe('Tap a box, then press Delete.')
  })

  it('has an outline in parts, folds one that is done, and says what a jump does before it is made', () => {
    const entry = { id: 't', name: 'Trains', about: '', minutes: 1, parts: [{ title: 'One', from: 0 }, { title: 'Two', from: 1 }] }
    const outline = (more: Partial<LessonNow> = {}) => shown({ entry, done: (step) => step.id === 'r', open: { outline: true }, ...more }).outline!
    expect(outline().parts).toMatchObject([{ title: 'One', about: 'Modules: One', open: false, modules: [{ number: '1', done: true }] }, { title: 'Two', open: true, modules: [{ at: 1, here: 'You are here', done: false }] }])
    expect(outline({ open: { outline: true, unfolded: { One: true } } }).parts[0]!.open).toBe(true)
    expect(outline({ entry: undefined }).parts).toMatchObject([{ title: '', about: 'Modules', modules: [{}, {}] }])
    const says = (place: JumpPlace) => outline({ open: { outline: true, jump: 0 }, jumpPlace: () => place }).asks!.says
    expect(says({ kind: 'new', name: 'Mine' })).toBe('Jumping to "Start" opens a new, empty workspace for it, "Mine". This workspace keeps its diagram.')
    expect(says({ kind: 'there', name: 'Mine', own: true, here: 'Here' })).toContain('opens your workspace "Mine" again')
    expect(says({ kind: 'there', name: 'Trains', own: false, here: 'Here' })).toContain('"Here" keeps your diagram.')
    expect(says({ kind: 'here', own: true })).toContain('replaces your own diagram')
  })

  it('ends with the steps still open, or done, and one main button', () => {
    const left = shown({ open: { ended: true } })
    expect(left).toMatchObject({ end: { done: false, title: 'You reached the end', steps: '0 of 3 steps done.', open: { says: '3 steps are still open:', steps: [{ about: 'Open Read', place: { module: 0, index: 0 } }, {}, {}] } } })
    expect(left.end!.buttons.map(({ key, look }) => [key, look])).toEqual([['review', 'strong'], ['home', 'plain']])
    expect(left).not.toHaveProperty('foot')
    const done = shown({ open: { ended: true }, done: () => true, next: { course: 'c4', says: 'Start The C4 model' } })
    expect(done.end).toMatchObject({ done: true, title: 'Course done', buttons: [{ key: 'course', course: 'c4', says: 'Start The C4 model', look: 'strong' }, { look: 'plain' }, {}] })
  })
})
