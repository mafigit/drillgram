import { gradeQuiz } from '@drillgram/model'
import type { CheckStatus, Quiz, QuizAnswer, Workspace, WorkspaceEvent } from '@drillgram/model'
import type { Lesson } from '../composables/useLesson'
import { bookmarkOf } from '../tutorials/bookmark'
import { COURSES, courseNamed } from '../tutorials/catalogue'
import { outOfOrder } from '../tutorials/shuffle'
import type { AgentTool } from './agentProtocol'

// The tutorials for an agent (Tutorial 3/11): an agent paired with a learner reads the lesson,
// checks its step, does it for them and jumps to a module. It works on the lesson beside the
// canvas itself (useLesson), so both keep one course, one step and one bookmark: a step the
// agent solves ticks in the lesson. A quiz is the learner's: the agent sees its question, never
// its answer, and cannot answer it.

type TutorialToolName = 'list_tutorials' | 'start_tutorial' | 'tutorial_status' | 'check_tutorial_step' | 'solve_tutorial_step' | 'load_tutorial_checkpoint'
export type TutorialTool = Extract<AgentTool, { name: TutorialToolName }>

/** What the agent's tools need of the tab: the lesson, the open workspace and a change that is saved. */
export interface TutorialTab {
  lesson: Lesson
  /** The open workspace's id. */
  workspace: string
  ws: () => Workspace
  /** Makes a change and waits until it is saved. */
  commit: (event: WorkspaceEvent) => Promise<unknown>
}

/** A quiz as the learner sees it before answering: its question and what there is to choose, never which is right or why. */
export function quizForAgent(quiz: Quiz): Record<string, unknown> {
  switch (quiz.type) {
    case 'choose':
      return { type: quiz.type, question: quiz.question, options: quiz.options.map(({ id, text }) => ({ id, text })) }
    case 'sort':
      return { type: quiz.type, question: quiz.question, groups: quiz.groups.map(({ id, name }) => ({ id, name })), cards: quiz.cards.map(({ id, text }) => ({ id, text })) }
    case 'order': {
      // Out of order, as the lesson shows it: the right order is the one the quiz gives.
      const text = new Map(quiz.items.map((item) => [item.id, item.text]))
      return { type: quiz.type, question: quiz.question, items: outOfOrder(quiz.items.map((item) => item.id)).map((id) => ({ id, text: text.get(id) })) }
    }
    case 'pick':
      return { type: quiz.type, question: quiz.question }
  }
}


/**
 * A quiz as an agent coaching the learner reads it (#57): what the learner sees, whether a choice
 * takes one answer or several (the lesson's radio buttons or check boxes), whether it was answered
 * and right, and what helps coach without giving the answer: the cards of a sort in a wrong group
 * (never the group they belong in), how many right boxes of a pick are found.
 */
export function quizStatus(quiz: Quiz, answer: QuizAnswer | undefined, ws: Workspace): Record<string, unknown> {
  const graded = answer === undefined ? undefined : gradeQuiz(quiz, answer, ws)
  return {
    ...quizForAgent(quiz),
    ...(quiz.type === 'choose' && { answers: quiz.options.filter((option) => option.right).length > 1 ? 'several' : 'one' }),
    answered: graded !== undefined,
    ...(graded && { right: graded.right }),
    ...(graded && !graded.right && quiz.type === 'sort' && { misplaced: graded.said.filter((part) => !part.right).map((part) => part.id) }),
    ...(graded && quiz.type === 'pick' && { found: graded.said.filter((part) => part.right).length, of: graded.said.filter((part) => part.right).length + (graded.missed ?? 0) }),
  }
}

const checksForAgent = (checks: readonly CheckStatus[]) => checks.map(({ id, says, pass, why }) => ({ id, says, pass, ...(!pass && why !== undefined && { why }) }))

const NO_COURSE = 'This workspace is no tutorial\'s. Start one with start_tutorial in an empty workspace, or the user opens the course\'s workspace '
  + '(Courses in the workspace menu, then Resume) and pairs the agent again there.'

/** The lesson of this workspace, loaded and open; refused in a workspace of no course. */
async function lessonHere(tab: TutorialTab) {
  const tutorial = await tab.lesson.ready()
  if (!tutorial) throw new Error(NO_COURSE)
  return tutorial
}

/** Where the lesson is, its step and its checks, run now: what tutorial_status says. */
function status(tab: TutorialTab): Record<string, unknown> {
  const { lesson } = tab
  const tutorial = lesson.tutorial.value!
  const progress = lesson.bookmark.value!
  const { module: m, index } = lesson.place.value
  const module = tutorial.modules[m]!
  const step = module.steps[index]!
  lesson.checkNow()
  const steps = tutorial.modules.flatMap((one) => one.steps)
  const answer = progress.answers[step.id]
  return {
    tutorial_id: tutorial.id,
    name: tutorial.name,
    module: { index: m, id: module.id, title: module.title },
    modules: tutorial.modules.map((one, at) => ({ index: at, id: one.id, title: one.title, done: lesson.moduleDone(at) })),
    step: {
      id: step.id,
      title: step.title,
      kind: step.kind,
      number: index + 1,
      of: module.steps.length,
      text: step.text,
      hints: step.hints ?? [],
      done: lesson.done(step),
    },
    ...(lesson.checks.value.length > 0 && { checks: checksForAgent(lesson.checks.value) }),
    ...(step.kind === 'quiz' && {
      quiz: quizStatus(step.quiz, answer, tab.ws()),
    }),
    ...(lesson.lastOfModule.value && module.remember !== undefined && { remember: module.remember }),
    steps_done: steps.filter(lesson.done).length,
    steps: steps.length,
  }
}

export async function runTutorialTool(tool: TutorialTool, tab: TutorialTab): Promise<Record<string, unknown>> {
  const { lesson } = tab
  switch (tool.name) {
    case 'list_tutorials':
      return {
        tutorials: COURSES.map((course) => {
          const kept = bookmarkOf(course.id)
          return {
            id: course.id,
            name: course.name,
            about: course.about,
            minutes: course.minutes,
            available: course.load !== undefined,
            started: kept !== undefined,
            here: kept?.workspace === tab.workspace,
          }
        }),
      }
    case 'start_tutorial': {
      const course = courseNamed(tool.args.tutorial_id)
      if (!course) throw new Error(`There is no tutorial ${tool.args.tutorial_id}: list_tutorials names them.`)
      if (!course.load) throw new Error(`"${course.name}" is not ready yet: list_tutorials says which can be taken (available).`)
      if (tab.ws().model.objects.length > 0) {
        throw new Error('start_tutorial works only in an empty workspace, and this one has boxes. A course started from the app opens a '
          + 'workspace of its own, which ends this pairing; so ask the user to start it with Courses in the workspace menu and to pair the '
          + 'agent again there, or to open an empty workspace and pair the agent there.')
      }
      await lesson.startHere(course, tab.commit)
      return status(tab)
    }
    case 'tutorial_status':
      await lessonHere(tab)
      return status(tab)
    case 'check_tutorial_step': {
      await lessonHere(tab)
      const step = lesson.step.value!
      lesson.checkNow()
      const checks = lesson.checks.value
      if (checks.length === 0) throw new Error(`Step "${step.title}" is a ${step.kind} step: it has no checks. tutorial_status says what it asks.`)
      return { step_id: step.id, done: lesson.allPassed.value, checks: checksForAgent(checks) }
    }
    case 'solve_tutorial_step': {
      await lessonHere(tab)
      const step = lesson.step.value!
      if (step.kind === 'quiz') throw new Error(`Step "${step.title}" is a quiz: it is the user's to answer. Coach them, do not answer it.`)
      if (step.kind === 'read') throw new Error(`Step "${step.title}" is a read step: there is nothing to do on the diagram. The user goes on with Next.`)
      if (lesson.solving.value) throw new Error(`The lesson is doing "${step.title}" already. Call check_tutorial_step in a moment.`)
      const changed = await lesson.solve(tab.commit)
      return { step_id: step.id, changed, done: lesson.allPassed.value, checks: checksForAgent(lesson.checks.value) }
    }
    case 'load_tutorial_checkpoint': {
      const tutorial = await lessonHere(tab)
      const last = tutorial.modules.length - 1
      if (tool.args.module > last) throw new Error(`"${tutorial.name}" has no module ${tool.args.module}: its modules are 0 to ${last}.`)
      // The diagram of a part of the learner's own is theirs: a jump replaces it only when they said yes (#57).
      const own = tutorial.modules[lesson.part.value]?.fresh
      if (own && tab.ws().model.objects.length > 0 && !tool.args.overwrite) {
        throw new Error(`This workspace holds the user's own diagram, drawn for "${tutorial.modules[lesson.part.value]!.title}": loading module ${tool.args.module} here `
          + 'replaces it (one undo brings it back). Ask the user first, and call again with overwrite: true only when they agree; or the user '
          + 'jumps from the outline of the lesson, which opens the course\'s own workspace for it where there is one.')
      }
      if (!(await lesson.jump(tool.args.module, tab.commit))) throw new Error(`Module ${tool.args.module} of "${tutorial.name}" has no checkpoint to load.`)
      return status(tab)
    }
  }
}
