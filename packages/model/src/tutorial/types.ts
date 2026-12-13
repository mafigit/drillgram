import type { WorkspaceEvent } from '../diagram/events'
import type { Workspace } from '../diagram/workspace'

// The tutorials (Tutorial 1/11): a course taken inside the real editor, one small step at a
// time. This is the model's part: what a course is, its checks and its solutions. The panel that
// shows a course is the app's, and so is its content (apps/web/src/tutorials/).

/**
 * Where the learner is, as the app knows it: what a check may need beyond the workspace. The
 * model never works it out: the app hands it over.
 */
export interface Nav {
  /** The view that is open. */
  view: string
  /** The panel that is open beside the canvas (`hints`, `tags`, `history`), when one is. */
  panel?: string
  /** The perspective the diagram is seen through (a tag group's lens, kept in the browser), when there is one. */
  lens?: string
  /** The breadcrumb: the views from the Overview to the open one, by their ids. */
  trail?: readonly string[]
  /** How the canvas is previewed (a setting of the browser, as the theme): `greyscale`, or as readers with a colour-vision deficiency see it. None: in full colour. */
  preview?: string
}

/** One entry of the key of the open view, as the app's key gives it (`export/key.ts`). */
export interface TutorialKeyEntry {
  /** What its meaning is kept under in `Workspace.key`. */
  id: string
  /** What the entry is, in words. */
  words: string
}

/** What a check finds: `undefined` when it passes, else why it does not, in words for the learner. */
export type Verdict = string | undefined

/** A check of the state: a pure function of the workspace, where the learner is and the key. */
export interface StateCheck {
  kind: 'state'
  /** Unique in its step. */
  id: string
  /** What the learner is to do, in words: a line of the step's checklist. */
  says: string
  test: (ws: Workspace, nav: Nav, key: readonly TutorialKeyEntry[]) => Verdict
}

/**
 * A check of what was done since the step began, which the state may not show (switched to
 * sequence style and back): the changes as `actionsSince` gives them, and the workspace now.
 */
export interface ActionCheck {
  kind: 'action'
  id: string
  says: string
  test: (actions: readonly WorkspaceEvent[], ws: Workspace) => Verdict
}

export type Check = StateCheck | ActionCheck

/**
 * The changes that finish a step, worked out from the workspace as it is: from where the step
 * began, or from what the learner half did. Ids of boxes come from their names, so a later event
 * can name a box an earlier one adds. Changes nothing on a step that is done.
 */
export type Solution = (ws: Workspace) => WorkspaceEvent[]

interface StepBase {
  /** Unique in its course: the bookmark and the integrity test name it. */
  id: string
  title: string
  /** What the step says, in Markdown: a few sentences, about 120 words at most. */
  text: string
  /** What the step says on a touch screen, where it differs (tap, not click), as the tour has it. */
  touch?: string
  /** Hints the learner asks for, one at a time, in Markdown. */
  hints?: readonly string[]
  /** The places of the editor "Show me" points at, by their names in the app's registry. */
  showMe?: readonly string[]
}

/** A few sentences to read. */
export interface ReadStep extends StepBase {
  kind: 'read'
}

/** A task on the diagram: done when its checks pass. */
export interface DoStep extends StepBase {
  kind: 'do'
  checks: readonly Check[]
  /** "Do it for me". */
  solve: Solution
  /** Where "Do it for me" takes the learner (a view to open, a panel), worked out from the finished workspace. */
  nav?: (ws: Workspace) => Partial<Nav>
}

/** A prepared diagram with faults: its seed puts them in place when the step begins; done when its checks pass. */
export interface FixStep extends StepBase {
  kind: 'fix'
  /** The faults, as changes to the workspace the step begins with. */
  seed: Solution
  checks: readonly Check[]
  solve: Solution
  nav?: (ws: Workspace) => Partial<Nav>
}

/** A question: every option says why it is right or wrong. */
export interface QuizStep extends StepBase {
  kind: 'quiz'
  quiz: Quiz
}

export type Step = ReadStep | DoStep | FixStep | QuizStep

/** An option of a quiz, with the explanation the learner gets on choosing it. */
export interface QuizOption {
  id: string
  text: string
  why: string
}

export type Quiz =
  /** Choose the right options: every right one and nothing else is the answer. */
  | { type: 'choose'; question: string; options: readonly (QuizOption & { right: boolean })[] }
  /** Sort cards into groups (kinds of box, say). */
  | { type: 'sort'; question: string; groups: readonly { id: string; name: string }[]; cards: readonly (QuizOption & { group: string })[] }
  /** Put the items in order: the right order is the one they are given in. */
  | { type: 'order'; question: string; items: readonly QuizOption[] }
  /**
   * Pick boxes on the canvas. The right ones are worked out from the model, and so is what is
   * said of any box picked.
   */
  | { type: 'pick'; question: string; right: (ws: Workspace) => readonly string[]; why: (ws: Workspace, object: string) => string }

/** What the learner answered, of the kind of the quiz. */
export type QuizAnswer =
  | { type: 'choose'; chosen: readonly string[] }
  /** Each card's id to the id of the group it was put in. */
  | { type: 'sort'; groups: Readonly<Record<string, string>> }
  | { type: 'order'; order: readonly string[] }
  | { type: 'pick'; picked: readonly string[] }

/** A graded answer: whether it is right, and for each part of it whether that is and why. */
export interface QuizResult {
  right: boolean
  said: { id: string; right: boolean; why: string }[]
  /** How many right parts the answer does not give yet (a choice's right options, a pick's right boxes): never which. */
  missed?: number
}

/** A part of a course; it ends at a checkpoint, the start of the next. */
export interface Module {
  id: string
  title: string
  steps: readonly Step[]
  /** "What to remember": a few lines at the end of the module, in Markdown, nothing new. */
  remember?: string
  /**
   * Done in a new workspace of its own, not on the diagram of the modules before it (the
   * learner's own system): the workspace's name, and the changes to an empty workspace it begins
   * with, its checkpoint. It begins a part of the course (`partStart`): the modules up to the next
   * such one are done in that workspace.
   */
  fresh?: { name: string; start: readonly WorkspaceEvent[] }
}

export interface Tutorial {
  /** Never changes: logs (`checkpointLoaded`) and bookmarks keep it. */
  id: string
  name: string
  /** What the course teaches, in a sentence or two. */
  about: string
  /** What the first module starts from, as changes to an empty workspace: made by hand. */
  start: readonly WorkspaceEvent[]
  modules: readonly Module[]
  /**
   * The stored snapshots of the workspace at the start of each module, as the course's files
   * keep them (JSON). Derived from `start` and the modules' seeds and solutions, and written anew
   * by the integrity test; "jump to a module" loads them as they are (`checkpointOf`).
   */
  checkpoints: readonly unknown[]
  /**
   * The step, by its id, that teaches the notation's hints: before it the canvas keeps them quiet,
   * so that a learner is not greeted by a warning the course has not explained yet (J166). None:
   * they show from the start.
   */
  hintsFrom?: string
}
