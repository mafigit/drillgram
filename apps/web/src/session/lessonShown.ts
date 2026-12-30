import type { CheckStatus, QuizResult, Step, StepPlace, Tutorial } from '@drillgram/model'
import { LESSON_COLUMN } from '../tutorials/bookmark'
import type { Bookmark } from '../tutorials/bookmark'
import type { CourseEntry } from '../tutorials/catalogue'
import { forTouch } from '../tutorials/touch'
import { beforeHints } from './lessonParts'
import { quizDraft, quizShown } from './quizShown'
import type { QuizDraft, QuizShown } from './quizShown'

// A lesson as its panel shows it (Tutorial 2/11): where the learner is, the outline, the step with its text, its checks
// and the help for it, the end of the course, and which button stands out. How it is laid out, folded or pulled up is
// the panel's own. The core says the same (`lessonShown`, packages/core/src/session/lesson_panel.rs), for the native apps.

/** The words the panel has at every step (J118, J119, J163, J167). */
export const LESSON_WORDS = {
  ...LESSON_COLUMN,
  /** The rail's button, and the one that folds the column to it. */
  unfold: 'Open the lesson',
  fold: { says: 'Fold the lesson', about: 'Fold the lesson: the map gets its width back' },
  /** What the header's place in the course opens. */
  outline: 'The modules of the course',
  /** A module that is done, in the outline. */
  done: 'Done',
  /** The names of the panel's parts, to a screen reader. */
  progress: 'Course progress',
  checks: 'Checks',
  clues: 'Clues for this step',
  /** The steps still open, at the end of the course. */
  open: 'Steps still open',
  /** A quiz's cards that are in no group yet, its items in their order, and how it was graded. */
  cards: 'Cards to sort',
  order: 'Order',
  feedback: 'Feedback',
  /** A phone's handle: at rest, and pulled up. */
  more: 'Show the whole step',
  less: 'Show less',
} as const

/** What a jump to a module does, said before it is made (#57). */
export type JumpPlace =
  /** Here: the module's start takes the place of this diagram (the learner's own, `own`). */
  | { kind: 'here'; own: boolean }
  /** In another workspace of the course, by its name: the learner's own diagram there stays (`own`). */
  | { kind: 'there'; name: string; own: boolean; here: string }
  /** In a new workspace of this name. */
  | { kind: 'new'; name: string }

/** What is open in the panel, for as long as its step is: whoever shows the lesson keeps it. */
export interface LessonOpen {
  /** How many clues were asked for. */
  hints?: number
  /** Next or Finish was pressed with the step not done: whether to go on is asked. */
  gate?: boolean
  /** Back was pressed at the start of a part of the course: whether to go there is asked. */
  back?: boolean
  outline?: boolean
  /** The module a jump to is asked about. */
  jump?: number
  /** The parts of the outline the learner folded or unfolded, by their titles. */
  unfolded?: Readonly<Record<string, boolean>>
  /** The lesson stands at the end of the course. */
  ended?: boolean
  /** A box is being picked on the canvas. */
  picking?: boolean
  /** "Do it for me" is at it. */
  solving?: boolean
  /** "Show me" lights a control. */
  lit?: boolean
  /** Another workspace of the course is on its way. */
  going?: boolean
}

/** A press in the lesson: a button, by its key, or what it names. */
export type LessonPress =
  /** The buttons of `LessonShown`, but for `course` and `home`, which leave the lesson. */
  | 'clue' | 'show' | 'solve' | 'cancel' | 'jump' | 'anyway' | 'goBack' | 'stay' | 'back' | 'next' | 'finish' | 'review'
  /** The header: the outline opened or closed, the column folded to its rail or not, the lesson closed, and opened again. */
  | 'outline' | 'fold' | 'close' | 'reopen'
  /** "Got it", to pair an agent again; and "Pick on the canvas", pressed again to stop it. */
  | 'pairedAgain' | 'picking'
  /** A module in the outline: whether to jump to it is asked first. */
  | { jump: number }
  /** A part of the outline folded or unfolded, by its title. */
  | { part: string; open: boolean }
  /** A step the end of the course names. */
  | { step: StepPlace }
  /** A control that the text of a step names (`#show:<name>`). */
  | { show: string }
  /** A box on the canvas, while one is picked. */
  | { pick: string }

export interface LessonNow {
  entry?: CourseEntry
  course: Tutorial
  place: StepPlace
  bookmark?: Bookmark
  /** The checks of the open step, as they were run last. */
  checks: readonly CheckStatus[]
  /** How the answer kept for the open quiz was graded. */
  result?: QuizResult
  /** Whether a step of the course is done. */
  done: (step: Step) => boolean
  jumpPlace: (to: number) => JumpPlace
  /** The course to go on with after this one, and what its button says ("Start The C4 model"). */
  next?: { course: string; says: string }
  open?: LessonOpen
  /** The quiz as the learner is at it; without, as it begins. */
  quiz?: QuizDraft
  /** What a box is called. */
  nameOf: (object: string) => string
  /** A finger: the texts for touch. */
  touch?: boolean
}

export interface LessonButton {
  key: string
  says: string
  /** The one to press is `strong`; a quiet one `plain`. */
  look: 'strong' | 'outline' | 'plain'
  off?: true
  busy?: true
}

/** Something asked first, in the place of the buttons that asked it. */
export interface LessonQuestion {
  /** Its name to a screen reader. */
  about: string
  says: string
  buttons: LessonButton[]
}

export interface LessonShown {
  where: { module: string; title: string; step: string }
  /** Folded to a rail: the step, and the checks passed; with a tick once all are (`passed`). */
  brief: string
  passed: boolean
  /** The column is folded to its rail; a sheet under the canvas is never. */
  folded?: true
  /** The steps done of the whole course, 0 to 100. */
  progress: number
  /** The hints of the notation are not explained yet: they are kept quiet (J166). */
  hintsQuiet?: true
  outline?: {
    /** One without a title is all there is; `about` names the list of its modules. */
    parts: { title: string; about: string; open: boolean; modules: { at: number; number: string; title: string; about: string; done: boolean; here?: string }[] }[]
    asks?: LessonQuestion
  }
  /** The end of the course, in the place of the step and its buttons. */
  end?: {
    /** Every step is done: a tick. */
    done: boolean
    title: string
    says: string
    steps: string
    /** The first steps still open, each a button. */
    open?: { says: string; steps: { title: string; about: string; place: StepPlace }[]; more?: string }
    then?: string
    /** `course`: the one the button opens. */
    buttons: (LessonButton & { course?: string })[]
  }
  step?: {
    id: string
    kind: Step['kind']
    title: string
    /** An agent was left behind: said until its button is pressed. */
    pairAgain?: { says: string; button: string }
    /** In Markdown; a link to `#show:<name>` lights that control. */
    text: string
    /** On a phone, before the panel is pulled up, its text can be cut short: there is something to do. */
    short: boolean
    checks: { id: string; pass: boolean; sign: string; says: string; why?: string }[]
    quiz?: QuizShown
    /** Asked for one at a time; in Markdown. */
    clues: string[]
    help: { about?: string; buttons: ({ key: 'clue' | 'show' | 'solve'; says: string; off: boolean } & { on?: boolean; lights?: string; busy?: true })[] }
    remember?: { title: string; text: string }
  }
  /** At the foot of the step: a question, else Back and Next or Finish. */
  foot?: { asks: LessonQuestion } | { buttons: LessonButton[] }
  /** What the panel says at every step. */
  words: typeof LESSON_WORDS
}

/** The steps still open at the end that are offered there (J159). */
const OPEN_OFFERED = 3

/** What a jump does, in words, before it is made: where, and what stays (#57). */
function jumpWords(title: string, where: JumpPlace): string {
  if (where.kind === 'new') return `Jumping to "${title}" opens a new, empty workspace for it, "${where.name}". This workspace keeps its diagram.`
  if (where.kind === 'there' && where.own) return `Jumping to "${title}" opens your workspace "${where.name}" again, with your diagram as you left it.`
  if (where.kind === 'there') return `Jumping to "${title}" opens the course's workspace "${where.name}" and puts the start of that module there. "${where.here}" keeps your diagram.`
  if (where.own) return `Jumping to "${title}" replaces your own diagram here with the start of that module. One undo brings it back.`
  return `Jumping to "${title}" replaces the diagram with the start of that module. One undo brings it back.`
}

/** What Back from the first step of a part does, in words, before it goes to the part before's workspace (#62). */
function backWords(title: string, where: JumpPlace): string {
  if (where.kind === 'there' && where.own) return `Back opens your workspace "${where.name}" again, with your diagram as you left it.`
  if (where.kind === 'there') return `Back opens the course's workspace "${where.name}" as you left it, at the end of "${title}". "${where.here}" keeps your diagram.`
  if (where.kind === 'new') return `Back opens a new workspace "${where.name}" with the start of "${title}". This workspace keeps its diagram.`
  return ''
}

/** The outline in the course's parts, each with its modules; one part of all when it has none (J159). */
function outlineShown({ entry, course, place, done, jumpPlace, open = {} }: LessonNow): LessonShown['outline'] {
  const named = entry?.parts ?? [{ title: '', from: 0 }]
  const modules = course.modules.map((one, at) => ({
    at,
    number: `${at + 1}`,
    title: one.title,
    about: `Jump to ${one.title}`,
    done: one.steps.every(done),
    ...(at === place.module && { here: 'You are here' }),
  }))
  const to = open.jump === undefined ? undefined : course.modules[open.jump]
  return {
    parts: named.map((part, at) => {
      const within = modules.slice(part.from, named[at + 1]?.from ?? modules.length)
      // A part whose modules are all done is folded, unless the learner is in it.
      return { title: part.title, about: part.title ? `Modules: ${part.title}` : 'Modules', open: open.unfolded?.[part.title] ?? within.some((one) => one.here !== undefined || !one.done), modules: within }
    }),
    ...(to && {
      asks: {
        about: 'Jump to a module',
        says: jumpWords(to.title, jumpPlace(open.jump!)),
        buttons: [
          { key: 'cancel', says: 'Cancel', look: 'plain' },
          { key: 'jump', says: 'Jump', look: 'strong' },
        ],
      },
    }),
  }
}

/** The end: done only when every step is, else it says so and leads to those that are open (J159). */
function endShown({ course, done, next }: LessonNow): NonNullable<LessonShown['end']> {
  const steps = course.modules.flatMap((one, module) => one.steps.map((step, index) => ({ step, place: { module, index } })))
  const open = steps.filter(({ step }) => !done(step))
  const left = open.length > 0
  return {
    done: !left,
    title: left ? 'You reached the end' : 'Course done',
    says: left ? `You went through "${course.name}".` : `You finished "${course.name}".`,
    steps: `${steps.length - open.length} of ${steps.length} steps done.`,
    ...(left
      ? {
          open: {
            says: open.length === 1 ? '1 step is still open:' : `${open.length} steps are still open:`,
            steps: open.slice(0, OPEN_OFFERED).map(({ step: { title }, place }) => ({ title, about: `Open ${title}`, place })),
            ...(open.length > OPEN_OFFERED && { more: `${open.length - OPEN_OFFERED} more in the outline.` }),
          },
        }
      : { then: 'Every module is behind you. The outline still opens any of them, to look at it again.' }),
    // One main button (J166): the next course, else looking back over this one.
    buttons: [
      ...(next ? [{ key: 'course', says: next.says, look: 'strong' as const, course: next.course }] : []),
      { key: 'review', says: 'Review the course', look: next ? 'plain' : 'strong' },
      { key: 'home', says: 'Home', look: 'plain' },
    ],
  }
}

export function lessonShown(now: LessonNow): LessonShown | undefined {
  const { course, place, bookmark, checks, result, open = {}, touch = false } = now
  const module = course.modules[place.module]
  const step = module?.steps[place.index]
  if (!step) return undefined
  const passed = checks.filter((status) => status.pass).length
  const allPassed = checks.length > 0 && passed === checks.length
  const lastOfModule = place.index === module.steps.length - 1
  const last = lastOfModule && place.module === course.modules.length - 1
  /** Next is the button to press: every check passes, the quiz is answered right, or there is nothing to do. */
  const ready = step.kind === 'quiz' ? (result?.right ?? false) : step.kind === 'read' || allPassed
  const stepOf = `Step ${place.index + 1} of ${module.steps.length}`

  // The steps done of all, as the end says them, from the bookmark: no check runs for it.
  const all = new Set(course.modules.flatMap((one) => one.steps.map(({ id }) => id)))
  const finished = new Set(bookmark?.finished)
  const progress = Math.round(([...all].filter((id) => finished.has(id)).length / all.size) * 100)

  const stepShown = (): NonNullable<LessonShown['step']> => {
    const hints = step.hints ?? []
    const asked = open.hints ?? 0
    const anchor = step.showMe?.[0]
    // An open check's reason, unless an open check above gave the same one (J159).
    const whys = new Set<string>()
    const reason = ({ pass, why }: CheckStatus) => {
      if (pass || !why || whys.has(why)) return undefined
      whys.add(why)
      return { why }
    }
    // Dimmed once every check is done (J166): nothing is left to help with.
    const help: NonNullable<LessonShown['step']>['help']['buttons'] = [
      ...(hints.length > asked ? [{ key: 'clue' as const, says: asked === 0 ? 'Clue' : 'Another clue', off: allPassed }] : []),
      ...(anchor !== undefined ? [{ key: 'show' as const, says: 'Show me', off: allPassed, on: open.lit ?? false, lights: anchor }] : []),
      ...(step.kind === 'do' || step.kind === 'fix' ? [{ key: 'solve' as const, says: 'Do it for me', off: allPassed || (open.solving ?? false), ...(open.solving && { busy: true as const }) }] : []),
    ]
    return {
      id: step.id,
      kind: step.kind,
      title: step.title,
      ...(bookmark?.pairAgain && { pairAgain: { says: 'The course has a workspace of its own, so your agent was left behind: pair it again here with "Connect agent".', button: 'Got it' } }),
      // A finger taps: a step without words of its own for touch gets them from its text (#57).
      text: touch ? (step.touch ?? forTouch(step.text)) : step.text,
      short: step.kind === 'do' || step.kind === 'fix',
      checks: checks.map((status) => ({ id: status.id, pass: status.pass, sign: status.pass ? 'Done:' : 'Not done:', says: status.says, ...reason(status) })),
      ...(step.kind === 'quiz' && {
        quiz: quizShown({ quiz: step.quiz, draft: now.quiz ?? quizDraft(step.quiz, bookmark?.answers[step.id]), result, picking: open.picking, nameOf: now.nameOf, touch }),
      }),
      clues: hints.slice(0, asked).map((hint) => (touch ? forTouch(hint) : hint)),
      help: { ...(allPassed && help.length > 0 && { about: 'Every check is done: no help needed' }), buttons: help },
      // "What to remember", once the module's last step is behind the learner: before, it gave a quiz's answer away (J159).
      ...(lastOfModule && module.remember && ready && { remember: { title: 'What to remember', text: module.remember } }),
    }
  }

  const foot = (): NonNullable<LessonShown['foot']> => {
    // Staying is the way the lesson suggests; going on anyway is the quiet one (J159).
    const stay: LessonButton = { key: 'stay', says: 'Stay', look: 'strong' }
    if (open.gate) {
      const says = step.kind === 'quiz' ? 'The question is not answered right yet: continue anyway?' : `${passed} of ${checks.length} done: continue anyway?`
      return { asks: { about: 'Continue anyway?', says, buttons: [{ key: 'anyway', says: 'Continue anyway', look: 'plain' }, stay] } }
    }
    const before = course.modules[place.module - 1]
    if (open.back && before) {
      const says = backWords(before.title, now.jumpPlace(place.module - 1))
      return { asks: { about: 'Back to the module before', says, buttons: [{ key: 'goBack', says: 'Go back', look: 'plain', ...(open.going && { off: true, busy: true }) }, stay] } }
    }
    return {
      buttons: [
        { key: 'back', says: 'Back', look: 'plain', ...(place.module === 0 && place.index === 0 && { off: true }) },
        { ...(last ? { key: 'finish', says: 'Finish' } : { key: 'next', says: 'Next' }), look: ready ? 'strong' : 'outline' },
      ],
    }
  }

  return {
    where: { module: `Module ${place.module + 1} of ${course.modules.length}`, title: module.title, step: stepOf },
    brief: checks.length > 0 ? `${stepOf} · ${passed} of ${checks.length} checks` : stepOf,
    passed: allPassed,
    ...(bookmark?.folded && { folded: true }),
    progress,
    ...(beforeHints(course, place) && { hintsQuiet: true }),
    ...(open.outline && { outline: outlineShown(now) }),
    ...(open.ended ? { end: endShown(now) } : { step: stepShown(), foot: foot() }),
    words: LESSON_WORDS,
  }
}
