import type { Workspace } from '../diagram/workspace'
import type { Quiz, QuizAnswer, QuizResult } from './types'

// Quizzes: every answer is graded part by part, and every part says why it is right or wrong.

/** An answer graded: right only when it is all right, with what each part of it says. */
export function gradeQuiz(quiz: Quiz, answer: QuizAnswer, ws: Workspace): QuizResult {
  switch (quiz.type) {
    case 'choose': {
      if (answer.type !== 'choose') break
      const chosen = new Set(answer.chosen)
      const said = quiz.options.filter((option) => chosen.has(option.id)).map((option) => ({ id: option.id, right: option.right, why: option.why }))
      const missed = quiz.options.filter((option) => option.right && !chosen.has(option.id)).length
      return { right: chosen.size > 0 && quiz.options.every((option) => option.right === chosen.has(option.id)), said, missed }
    }
    case 'sort': {
      if (answer.type !== 'sort') break
      const said = quiz.cards.map((card) => ({ id: card.id, right: answer.groups[card.id] === card.group, why: card.why }))
      return { right: said.every((one) => one.right), said }
    }
    case 'order': {
      if (answer.type !== 'order') break
      const items = new Map(quiz.items.map((item, at) => [item.id, { item, at }]))
      const said = answer.order.flatMap((id, at) => {
        const found = items.get(id)
        return found ? [{ id, right: found.at === at, why: found.item.why }] : []
      })
      return { right: said.length === quiz.items.length && said.every((one) => one.right), said }
    }
    case 'pick': {
      if (answer.type !== 'pick') break
      const right = new Set(quiz.right(ws))
      const picked = new Set(answer.picked)
      const said = [...picked].map((id) => ({ id, right: right.has(id), why: quiz.why(ws, id) }))
      const missed = [...right].filter((id) => !picked.has(id)).length
      return { right: picked.size > 0 && picked.size === right.size && [...picked].every((id) => right.has(id)), said, missed }
    }
  }
  return { right: false, said: [] }
}

/** What is wrong with a quiz, in words; nothing for a sound one. A pick is checked on the workspace it is asked on. */
export function quizProblems(quiz: Quiz, ws: Workspace): string[] {
  const problems: string[] = []
  const options = quiz.type === 'choose' ? quiz.options : quiz.type === 'sort' ? quiz.cards : quiz.type === 'order' ? quiz.items : []
  const word = quiz.type === 'sort' ? 'Card' : 'Option'
  const seen = new Set<string>()
  for (const option of options) {
    if (seen.has(option.id)) problems.push(`${word} "${option.id}" is there twice`)
    else if (option.why.trim() === '') problems.push(`${word} "${option.id}" has no explanation`)
    seen.add(option.id)
  }
  if (quiz.type === 'choose' && !quiz.options.some((option) => option.right)) problems.push('No option is right')
  if (quiz.type === 'sort') {
    const groups = new Set(quiz.groups.map((group) => group.id))
    for (const card of quiz.cards) if (!groups.has(card.group)) problems.push(`Card "${card.id}" belongs to the group "${card.group}", which is not there`)
  }
  if (quiz.type === 'pick') {
    const right = quiz.right(ws)
    if (right.length === 0) problems.push('No box is the right one to pick')
    for (const id of right) if (!ws.model.objects.some((o) => o.id === id)) problems.push(`The right pick "${id}" is no box`)
    for (const object of ws.model.objects) if (quiz.why(ws, object.id).trim() === '') problems.push(`Picking "${object.name}" has no explanation`)
  }
  return problems
}
