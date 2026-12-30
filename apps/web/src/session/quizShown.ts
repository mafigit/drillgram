import type { Quiz, QuizAnswer, QuizResult } from '@drillgram/model'
import { outOfOrder } from '../tutorials/shuffle'

// A lesson's quiz as it is shown (Tutorial 2/11): its options, cards or items in their order, what each button is
// called and whether it can be pressed, and what is said of each part of an answer. The core says the same
// (`lessonShown`, packages/core/src/session/lesson_panel.rs), for the native apps.

/** What the learner is at in a quiz, before "Check answer" and after: whoever shows the quiz keeps it while its step is open. */
export interface QuizDraft {
  /** The options chosen, in the order they were. */
  chosen?: string[]
  /** Where each card is, by its id. */
  groups?: Record<string, string>
  /** The card held, to be put in a group. */
  held?: string
  /** The items, in the order they stand in. */
  order?: string[]
  /** The answer that was checked: what is said stands for it, and goes when another is made. */
  checked?: QuizAnswer
}

/** A press in a quiz that is no answer yet. */
export type QuizPress =
  /** An option chosen; where several are, chosen again it is not any more. */
  | { choose: string }
  /** A card taken, or let go again. */
  | { hold: string }
  /** The card held put in a group, or the one that was dragged there. */
  | { put: string; card?: string }
  /** An item moved one up or down. */
  | { move: string; by: -1 | 1 }

export interface QuizCard {
  id: string
  text: string
  held: boolean
}

export interface QuizShown {
  type: Quiz['type']
  question: string
  /** How it is answered, under the question. */
  how?: string
  /** `several`: check boxes, else one alone can be chosen. */
  options?: { several: boolean; all: { id: string; text: string; chosen: boolean }[] }
  /** The cards still to sort. */
  cards?: QuizCard[]
  /** Said while a card is held. */
  asks?: string
  /** `put`: the button in a group that takes the card held. */
  groups?: { id: string; name: string; cards: QuizCard[]; put?: { says: string; about: string } }[]
  items?: { id: string; text: string; up: { about: string; off: boolean }; down: { about: string; off: boolean } }[]
  /** Boxes are picked on the canvas: `on` while they are, `status` said then, `found` how many right ones of several. */
  pick?: { says: string; on: boolean; status?: string; found?: string }
  /** The button that gives the answer. */
  check?: { says: string; off: boolean }
  /** What is said of the answer that was checked: `last` a line after its parts. */
  feedback?: { parts: { id: string; right: boolean; says: string; why: string }[]; last?: string }
}

/** What a quiz begins with: the answer kept, else nothing chosen, and items out of their order. */
export function quizDraft(quiz: Quiz, kept: QuizAnswer | undefined): QuizDraft {
  const checked = kept && { checked: kept }
  switch (quiz.type) {
    case 'choose':
      return { chosen: kept?.type === 'choose' ? [...kept.chosen] : [], ...checked }
    case 'sort':
      return { groups: kept?.type === 'sort' ? { ...kept.groups } : {}, ...checked }
    case 'order':
      return { order: kept?.type === 'order' ? [...kept.order] : outOfOrder(quiz.items.map((item) => item.id)), ...checked }
    case 'pick':
      return { ...checked }
  }
}

/** Whether several options are right: they are chosen with check boxes. */
const takesSeveral = (quiz: Quiz) => quiz.type === 'choose' && quiz.options.filter((option) => option.right).length > 1

/** The draft after a press. */
export function quizPressed(quiz: Quiz, draft: QuizDraft, press: QuizPress): QuizDraft {
  if ('choose' in press) {
    const chosen = draft.chosen ?? []
    if (!takesSeveral(quiz)) return { ...draft, chosen: [press.choose] }
    return { ...draft, chosen: chosen.includes(press.choose) ? chosen.filter((id) => id !== press.choose) : [...chosen, press.choose] }
  }
  if ('hold' in press) return { ...draft, held: draft.held === press.hold ? undefined : press.hold }
  if ('put' in press) {
    const card = press.card ?? draft.held
    return card === undefined ? draft : { ...draft, groups: { ...draft.groups, [card]: press.put }, held: undefined }
  }
  const order = draft.order ?? []
  const at = order.indexOf(press.move)
  const to = at + press.by
  if (at < 0 || to < 0 || to >= order.length) return draft
  const moved = [...order]
  ;[moved[at], moved[to]] = [moved[to]!, moved[at]!]
  return { ...draft, order: moved }
}

/** The answer as it stands; none while it is not whole, and none of a pick: the canvas gives it. */
export function quizAnswer(quiz: Quiz, draft: QuizDraft): QuizAnswer | undefined {
  switch (quiz.type) {
    case 'choose':
      return draft.chosen?.length ? { type: 'choose', chosen: [...draft.chosen] } : undefined
    case 'sort':
      return quiz.cards.every((card) => draft.groups?.[card.id] !== undefined) ? { type: 'sort', groups: { ...draft.groups } } : undefined
    case 'order':
      return { type: 'order', order: [...(draft.order ?? [])] }
    case 'pick':
      return undefined
  }
}

export interface QuizNow {
  quiz: Quiz
  draft: QuizDraft
  /** How the answer last given was graded. */
  result?: QuizResult
  /** A box is being picked on the canvas. */
  picking?: boolean
  /** What a box is called. */
  nameOf?: (object: string) => string
  /** A finger: the quiz speaks of taps. */
  touch?: boolean
}

export function quizShown({ quiz, draft, result, picking = false, nameOf, touch = false }: QuizNow): QuizShown {
  const several = takesSeveral(quiz)
  const base = { type: quiz.type, question: quiz.question }
  const answer = quizAnswer(quiz, draft)
  const check = { says: 'Check answer', off: answer === undefined }
  const stands = result !== undefined && (quiz.type === 'pick' || (draft.checked !== undefined && JSON.stringify(draft.checked) === JSON.stringify(answer)))
  const feedback = (labelOf: (id: string) => string) => {
    if (!stands) return undefined
    const { right, said, missed } = result
    const last =
      right && said.length > 1
        ? 'All of it is right.'
        : // One answer to choose: another one; of several, how many right ones are missing (#62).
          !right && quiz.type === 'choose' && missed
          ? !several
            ? 'Choose another answer.'
            : missed === 1
              ? '1 right answer is not chosen yet.'
              : `${missed} right answers are not chosen yet.`
          : undefined
    return { feedback: { parts: said.map((part) => ({ id: part.id, right: part.right, says: `${part.right ? 'Right' : 'Not right'}: ${labelOf(part.id)}.`, why: part.why })), ...(last && { last }) } }
  }
  switch (quiz.type) {
    case 'choose': {
      const chosen = new Set(draft.chosen)
      return {
        ...base,
        // How many to choose, as the buttons say it to the eye (#57): never which.
        how: several ? 'Choose every answer that fits.' : 'Choose one.',
        options: { several, all: quiz.options.map(({ id, text }) => ({ id, text, chosen: chosen.has(id) })) },
        check,
        ...feedback((id) => quiz.options.find((option) => option.id === id)?.text ?? id),
      }
    }
    case 'sort': {
      const groupOf = (id: string) => draft.groups?.[id]
      const cardsIn = (group: string | undefined) => quiz.cards.filter((card) => groupOf(card.id) === group).map(({ id, text }) => ({ id, text, held: draft.held === id }))
      const textOf = (id: string) => quiz.cards.find((card) => card.id === id)?.text ?? ''
      const { held } = draft
      return {
        ...base,
        // How a card is sorted, said before it is tried (J162).
        how: touch ? 'Drag each card onto its group, or tap a card and then its group.' : 'Drag each card onto its group, or click a card and then its group.',
        cards: cardsIn(undefined),
        ...(held !== undefined && { asks: `Now choose the group that "${textOf(held)}" belongs in.` }),
        groups: quiz.groups.map(({ id, name }) => ({ id, name, cards: cardsIn(id), ...(held !== undefined && groupOf(held) !== id && { put: { says: 'Put here', about: `Put ${textOf(held)} in ${name}` } }) })),
        check,
        ...feedback((id) => {
          const group = quiz.groups.find((one) => one.id === groupOf(id))
          return group ? `${textOf(id)} in ${group.name}` : textOf(id)
        }),
      }
    }
    case 'order': {
      const order = draft.order ?? []
      const textOf = (id: string) => quiz.items.find((item) => item.id === id)?.text ?? id
      return {
        ...base,
        items: order.map((id, at) => ({ id, text: textOf(id), up: { about: `Move ${textOf(id)} up`, off: at === 0 }, down: { about: `Move ${textOf(id)} down`, off: at === order.length - 1 } })),
        check,
        ...feedback(textOf),
      }
    }
    case 'pick': {
      // Of several boxes: how many right ones are found, of how many (#57).
      const right = result?.said.filter((part) => part.right).length ?? 0
      const of = right + (result?.missed ?? 0)
      return {
        ...base,
        pick: { says: 'Pick on the canvas', on: picking, ...(picking && { status: 'Pick a box on the canvas. Escape stops picking.' }), ...(of > 1 && { found: `${right} of ${of} found` }) },
        ...feedback((id) => nameOf?.(id) ?? id),
      }
    }
  }
}
