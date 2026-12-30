import { describe, expect, it } from 'vitest'
import { emptyWorkspace, gradeQuiz } from '@drillgram/model'
import type { Quiz, QuizAnswer } from '@drillgram/model'
import { quizAnswer, quizDraft, quizPressed, quizShown } from '../quizShown'
import type { QuizDraft, QuizPress } from '../quizShown'

const option = (id: string, right: boolean) => ({ id, text: id.toUpperCase(), right, why: `${id}, because.` })
const choose = (...right: boolean[]): Quiz => ({ type: 'choose', question: 'Which?', options: right.map((is, at) => option('abcd'[at]!, is)) })
const sort: Quiz = {
  type: 'sort',
  question: 'Where?',
  groups: [{ id: 'g', name: 'People' }, { id: 'h', name: 'Systems' }],
  cards: [{ id: 'a', text: 'Rider', group: 'g', why: 'Rides.' }, { id: 'b', text: 'Platform', group: 'h', why: 'Runs.' }],
}
const order: Quiz = { type: 'order', question: 'How?', items: ['a', 'b', 'c'].map((id) => ({ id, text: id.toUpperCase(), why: `${id}.` })) }
const pick: Quiz = { type: 'pick', question: 'Pick', right: () => ['x', 'y'], why: (_, id) => `${id}!` }

const after = (quiz: Quiz, ...presses: QuizPress[]) => presses.reduce((draft, press) => quizPressed(quiz, draft, press), quizDraft(quiz, undefined))
/** Shown with its answer checked. */
const checked = (quiz: Quiz, draft: QuizDraft) => {
  const answer = quizAnswer(quiz, draft)!
  return quizShown({ quiz, draft: { ...draft, checked: answer }, result: gradeQuiz(quiz, answer, emptyWorkspace()) })
}

describe('a quiz as it is shown', () => {
  it('takes one option where one is right, and any where several are, without saying which', () => {
    const one = quizShown({ quiz: choose(true, false), draft: after(choose(true, false), { choose: 'a' }, { choose: 'b' }) })
    expect(one).toMatchObject({ how: 'Choose one.', options: { several: false, all: [{ chosen: false }, { chosen: true }] }, check: { off: false } })
    const two = choose(true, true, false)
    expect(quizShown({ quiz: two, draft: after(two) })).toMatchObject({ how: 'Choose every answer that fits.', options: { several: true }, check: { off: true } })
    expect(after(two, { choose: 'a' }, { choose: 'c' }, { choose: 'a' }).chosen).toEqual(['c'])
  })

  it('says of each part whether it is right and why, and what is missing, until the answer is another', () => {
    const quiz = choose(true, true, true, false)
    expect(checked(quiz, after(quiz, { choose: 'a' }, { choose: 'd' })).feedback).toEqual({
      parts: [{ id: 'a', right: true, says: 'Right: A.', why: 'a, because.' }, { id: 'd', right: false, says: 'Not right: D.', why: 'd, because.' }],
      last: '2 right answers are not chosen yet.',
    })
    expect(checked(quiz, after(quiz, { choose: 'a' }, { choose: 'b' })).feedback!.last).toBe('1 right answer is not chosen yet.')
    expect(checked(quiz, after(quiz, { choose: 'a' }, { choose: 'b' }, { choose: 'c' })).feedback!.last).toBe('All of it is right.')
    expect(checked(choose(true, false), after(choose(true, false), { choose: 'b' })).feedback!.last).toBe('Choose another answer.')
    expect(checked(choose(true, false), after(choose(true, false), { choose: 'a' })).feedback).not.toHaveProperty('last')
    const kept: QuizAnswer = { type: 'choose', chosen: ['a'] }
    const result = gradeQuiz(quiz, kept, emptyWorkspace())
    expect(quizShown({ quiz, draft: quizDraft(quiz, kept), result })).toHaveProperty('feedback')
    expect(quizShown({ quiz, draft: quizPressed(quiz, quizDraft(quiz, kept), { choose: 'b' }), result })).not.toHaveProperty('feedback')
  })

  it('sorts a card that is held, or one that was dragged, and takes the answer once every card is in a group', () => {
    const held = after(sort, { hold: 'a' })
    expect(quizShown({ quiz: sort, draft: held })).toMatchObject({
      cards: [{ id: 'a', held: true }, { id: 'b', held: false }],
      asks: 'Now choose the group that "Rider" belongs in.',
      groups: [{ put: { says: 'Put here', about: 'Put Rider in People' } }, { put: { about: 'Put Rider in Systems' } }],
      check: { off: true },
    })
    expect(quizPressed(sort, held, { hold: 'a' }).held).toBeUndefined()
    expect(quizPressed(sort, after(sort), { put: 'g' })).toEqual(after(sort))
    const all = after(sort, { hold: 'a' }, { put: 'g' }, { put: 'g', card: 'b' })
    expect(quizShown({ quiz: sort, draft: all, touch: true })).toMatchObject({ how: 'Drag each card onto its group, or tap a card and then its group.', cards: [], groups: [{ cards: [{ id: 'a' }, { id: 'b' }] }, { cards: [] }], check: { off: false } })
    expect(checked(sort, all).feedback!.parts.map(({ says }) => says)).toEqual(['Right: Rider in People.', 'Not right: Platform in People.'])
    // In its group already: it is not offered there.
    expect(quizShown({ quiz: sort, draft: quizPressed(sort, all, { hold: 'a' }) }).groups!.map(({ put }) => put !== undefined)).toEqual([false, true])
  })

  it('shows items out of their order, and moves one up or down as far as there is room', () => {
    const draft = after(order)
    expect(draft.order).not.toEqual(['a', 'b', 'c'])
    const [first, second] = draft.order!
    expect(quizShown({ quiz: order, draft }).items).toMatchObject([{ up: { off: true }, down: { off: false } }, {}, { down: { off: true } }])
    expect(quizPressed(order, draft, { move: first!, by: -1 })).toEqual(draft)
    expect(quizPressed(order, draft, { move: second!, by: -1 }).order!.slice(0, 2)).toEqual([second, first])
  })

  it('says of a pick how many right boxes are found, by the names of the boxes', () => {
    const shown = quizShown({ quiz: pick, draft: {}, result: gradeQuiz(pick, { type: 'pick', picked: ['x', 'z'] }, emptyWorkspace()), picking: true, nameOf: (id) => `Box ${id}` })
    expect(shown).toMatchObject({ pick: { on: true, status: 'Pick a box on the canvas. Escape stops picking.', found: '1 of 2 found' }, feedback: { parts: [{ says: 'Right: Box x.' }, { says: 'Not right: Box z.' }] } })
    expect(shown).not.toHaveProperty('check')
  })
})
