import type { Workspace } from '../diagram/workspace'
import { runChecks } from './checks'
import { partStart } from './course'
import { gradeQuiz } from './quiz'
import type { Nav, QuizAnswer, Step, Tutorial, TutorialKeyEntry } from './types'

// How far a learner is in a course (owner, Q1 A): nothing of it in the workspace's log. Do and
// fix steps are their checks; what the checks cannot see (a step read, a quiz answered, the
// faults of a fix step put in place) the app keeps in the browser, as the tour keeps its step.

/** What the app keeps of a learner's way through a course, besides the workspace itself. */
export interface TutorialProgress {
  /** The step that was open last, by its id. */
  step?: string
  /**
   * Steps finished: a read step seen, and a do or fix step whose checks all passed while it was
   * open (what an action check saw is gone after a reload).
   */
  finished: readonly string[]
  /** Fix steps whose faults were put in place. */
  seeded: readonly string[]
  /** The last answer to each quiz, by the step's id. */
  answers: Readonly<Record<string, QuizAnswer>>
}

export function newProgress(): TutorialProgress {
  return { finished: [], seeded: [], answers: {} }
}

/** What deciding whether a step is done needs: the workspace now, where the learner is, the key and what was kept. */
export interface ProgressContext {
  ws: Workspace
  nav: Nav
  key: readonly TutorialKeyEntry[]
  progress: TutorialProgress
}

/** Where a step is in its course: its module's number and its own in the module, from 0. */
export interface StepPlace {
  module: number
  index: number
}

/** A step of a course by its id; nothing when there is none. */
export function stepAt(tutorial: Tutorial, id: string): StepPlace | undefined {
  for (const [module, { steps }] of tutorial.modules.entries()) {
    const index = steps.findIndex((step) => step.id === id)
    if (index >= 0) return { module, index }
  }
  return undefined
}

/**
 * Whether a step is done. A read step: seen. A quiz: the answer kept is right. A do step: its
 * checks pass on the workspace now, whether or not the step was ever open; a check of what was
 * done (an action check) counts once the step was finished. A fix step likewise, once its
 * faults were put in place.
 */
export function stepDone(step: Step, { ws, nav, key, progress }: ProgressContext): boolean {
  const finished = progress.finished.includes(step.id)
  switch (step.kind) {
    case 'read':
      return finished
    case 'quiz': {
      const answer = progress.answers[step.id]
      return answer !== undefined && gradeQuiz(step.quiz, answer, ws).right
    }
    case 'fix':
      if (!progress.seeded.includes(step.id)) return false
    // falls through: then it is done as a do step is.
    case 'do': {
      const states = step.checks.filter((check) => check.kind === 'state')
      const watches = states.length < step.checks.length
      return (!watches || finished) && runChecks(states, { ws, nav, key, actions: [] }).every((status) => status.pass)
    }
  }
}

/**
 * The first step of the course that is not done, in order: where the course opens again. Nothing
 * when every step is done. `from`: only that module and the ones after it, the part of the course
 * a workspace of its own is for (`partStart`).
 */
export function firstUndone(tutorial: Tutorial, context: ProgressContext, from = 0): StepPlace | undefined {
  for (const [module, { steps }] of tutorial.modules.entries()) {
    if (module < from) continue
    const index = steps.findIndex((step) => !stepDone(step, context))
    if (index >= 0) return { module, index }
  }
  return undefined
}

/**
 * Where a course opens again: the first step not done at or after the module the learner last
 * jumped to (`loaded`, the module whose checkpoint was loaded last: a jump, an agent's, the start
 * of a part done in a workspace of its own), so a reload keeps a jump; or at or after the module
 * Back took them to before it (the one of the step open last). Only in the part of the course
 * that module is in, and at its last step when every step there is done.
 */
export function resumeAt(tutorial: Tutorial, context: ProgressContext, loaded = 0): StepPlace {
  const part = partStart(tutorial, loaded)
  const open = context.progress.step === undefined ? undefined : stepAt(tutorial, context.progress.step)?.module
  const from = Math.max(part, Math.min(loaded, open ?? loaded))
  let last = tutorial.modules.length - 1
  for (let at = part + 1; at < tutorial.modules.length; at++) {
    if (partStart(tutorial, at) !== part) {
      last = at - 1
      break
    }
  }
  const at = firstUndone(tutorial, context, from)
  return at && at.module <= last ? at : { module: last, index: tutorial.modules[last]!.steps.length - 1 }
}
