import { applyEvent } from '../diagram/events'
import type { WorkspaceEvent } from '../diagram/events'
import { ROOT_VIEW_ID, emptyWorkspace, parseWorkspace } from '../diagram/workspace'
import type { Workspace } from '../diagram/workspace'
import type { History } from '../diagram/history'
import type { TutorialProgress } from './progress'
import type { Nav, Step, Tutorial } from './types'

// A course as a whole: the checkpoint each module starts from, and the one change that each
// "Do it for me" and each fix step's faults are.

const applied = (ws: Workspace, events: readonly WorkspaceEvent[]) => events.reduce(applyEvent, ws)

/** The workspace after a step's faults (a fix step's), as the step begins. */
function seeded(step: Step, ws: Workspace): Workspace {
  return step.kind === 'fix' ? applied(ws, step.seed(ws)) : ws
}

/**
 * The checkpoints of a course, worked out: the first is its start, each next one the one before
 * with every step of its module played, the faults of a fix step and then each solution. One per
 * module, its start. What the course stores must be these (the integrity test says so).
 */
export function deriveCheckpoints(tutorial: Tutorial): Workspace[] {
  const made: Workspace[] = []
  let ws = applied(emptyWorkspace(), tutorial.start)
  for (const module of tutorial.modules) {
    // A module done in a workspace of its own begins at its own start.
    if (module.fresh) ws = applied(emptyWorkspace(), module.fresh.start)
    made.push(ws)
    for (const step of module.steps) {
      if (step.kind !== 'do' && step.kind !== 'fix') continue
      const before = seeded(step, ws)
      ws = applied(before, step.solve(before))
    }
  }
  return made
}

/**
 * Where the part of a course that a module is in begins: the last module up to it that is done in
 * a workspace of its own (`fresh`), else the first. The modules of a part share a workspace.
 */
export function partStart(tutorial: Tutorial, module: number): number {
  for (let at = Math.min(module, tutorial.modules.length - 1); at > 0; at--) if (tutorial.modules[at]?.fresh) return at
  return 0
}

/** What is kept of a learner in a course as it starts: nothing done. Not in progress.ts, which brings the checks along. */
export function newProgress(): TutorialProgress {
  return { finished: [], seeded: [], answers: {} }
}

/**
 * The module of a course whose checkpoint was loaded last in what is done of a workspace's
 * history (a jump to it, or the start of the workspace); none when none is there any more.
 */
export function loadedModule(history: History, tutorial: string): number | undefined {
  for (let at = Math.min(history.cursor, history.log.length) - 1; at >= 0; at--) {
    const event = history.log[at]!.event
    if (event.type === 'checkpointLoaded' && event.tutorial === tutorial) return event.module
  }
  return undefined
}

/** The stored checkpoint of a module, checked as a saved workspace; none when there is none or it is no workspace. */
export function checkpointOf(tutorial: Tutorial, module: number): Workspace | undefined {
  const stored = tutorial.checkpoints[module]
  if (stored === undefined) return undefined
  try {
    return parseWorkspace(JSON.stringify(stored))
  } catch {
    return undefined
  }
}

/** "Jump to module": the event that loads its stored checkpoint, none when there is no such checkpoint. */
export function checkpointEvent(tutorial: Tutorial, module: number): WorkspaceEvent | undefined {
  const workspace = checkpointOf(tutorial, module)
  return workspace && { type: 'checkpointLoaded', tutorial: tutorial.id, module, workspace }
}

/** "Do it for me" on a step, as one change; none for a step that has nothing to do, or is done. */
export function solveEvent(step: Step, ws: Workspace): WorkspaceEvent | undefined {
  if (step.kind !== 'do' && step.kind !== 'fix') return undefined
  const events = step.solve(ws)
  return events.length === 0 ? undefined : { type: 'changesApplied', label: `Did "${step.title}" for me`, events }
}

/** The faults of a fix step as it begins, as one change; none for any other step. */
export function seedEvent(step: Step, ws: Workspace): WorkspaceEvent | undefined {
  if (step.kind !== 'fix') return undefined
  const events = step.seed(ws)
  return events.length === 0 ? undefined : { type: 'changesApplied', label: `Set up "${step.title}"`, events }
}

/** A step of a course as it begins when the course is played through with its solutions. */
export interface WalkedStep {
  /** The module's number, the first 0, and the step's in it. */
  module: number
  index: number
  step: Step
  /** The workspace as the step begins: with a fix step's faults. */
  before: Workspace
  /** Where the learner is as it begins: every module begins on the Overview, and "Do it for me" takes them on. */
  nav: Nav
}

/** Every step of a course, played through from its derived checkpoints. */
export function walkCourse(tutorial: Tutorial): WalkedStep[] {
  const checkpoints = deriveCheckpoints(tutorial)
  return tutorial.modules.flatMap((module, m) => {
    let ws = checkpoints[m]!
    let nav: Nav = { view: ROOT_VIEW_ID }
    return module.steps.map((step, index) => {
      const before = seeded(step, ws)
      const walked = { module: m, index, step, before, nav }
      if (step.kind === 'do' || step.kind === 'fix') {
        ws = applied(before, step.solve(before))
        nav = { ...nav, ...step.nav?.(ws) }
      }
      return walked
    })
  })
}
