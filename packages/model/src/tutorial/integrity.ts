import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { applyEvent } from '../diagram/events'
import type { WorkspaceEvent } from '../diagram/events'
import { record, startHistory } from '../diagram/history'
import type { Workspace } from '../diagram/workspace'
import { actionsSince, markStep, runChecks } from './checks'
import type { CheckStatus } from './checks'
import { deriveCheckpoints, solveEvent, walkCourse } from './course'
import type { WalkedStep } from './course'
import { quizProblems } from './quiz'
import type { Nav, Tutorial, TutorialKeyEntry } from './types'

// The course-integrity harness (Tutorial 1/11), for every course: its steps ask for something,
// their solutions do it, also from what a learner half did, and the stored checkpoints are what
// the solutions make. Imported by tests only, as `@drillgram/model/tutorial-integrity` (it
// brings vitest and fast-check along): a course in apps/web/src/tutorials/ calls
// `describeCourse` in its spec, which gives one test per step and one per checkpoint.

export interface IntegrityOptions {
  /** The key of the open view, as the app works it out (`export/key.ts`); none without. */
  keyOf?: (ws: Workspace, nav: Nav) => readonly TutorialKeyEntry[]
  /** How many half-done states each step is finished from. */
  runs?: number
  /** fast-check's seed, to play a run again. */
  seed?: number
}

const AT = '2026-01-01T09:00:00.000Z'

/** A step done by the learner's changes, one by one, then by "Do it for me": its checks then. */
function finished(walked: WalkedStep, learner: readonly WorkspaceEvent[], options: IntegrityOptions): { ws: Workspace; status: CheckStatus[] } {
  const { step } = walked
  if (step.kind !== 'do' && step.kind !== 'fix') return { ws: walked.before, status: [] }
  let history = startHistory(walked.before)
  const mark = markStep(history)
  for (const event of learner) history = record(history, event, AT)
  const solving = solveEvent(step, history.states[history.cursor]!)
  if (solving) history = record(history, solving, AT)
  const ws = history.states[history.cursor]!
  const nav = { ...walked.nav, ...step.nav?.(ws) }
  return { ws, status: runChecks(step.checks, { ws, nav, key: options.keyOf?.(ws, nav) ?? [], actions: actionsSince(history, mark) }) }
}

/** What is wrong with one step of a course, in words; nothing for a sound one. */
export function stepProblems(walked: WalkedStep, options: IntegrityOptions = {}): string[] {
  const { step, before, nav } = walked
  const label = `Step "${step.id}"`
  if (step.kind === 'quiz') return quizProblems(step.quiz, before).map((problem) => `${label}: ${problem}`)
  if (step.kind === 'read') return []
  if (step.checks.length === 0) return [`${label} has no checks`]
  const problems: string[] = []

  // It asks for something: every check fails as the step begins.
  const start = runChecks(step.checks, { ws: before, nav, key: options.keyOf?.(before, nav) ?? [], actions: [] })
  for (const check of start) if (check.pass) problems.push(`${label}: the check "${check.id}" passes before the step: it asks for nothing`)

  // Its solution does it.
  const done = finished(walked, [], options)
  const failing = done.status.filter((check) => !check.pass)
  for (const check of failing) problems.push(`${label}: after its solution, the check "${check.id}" fails: ${check.why}`)

  // "Do it for me" on a step that is done changes nothing.
  if (step.solve(done.ws).reduce(applyEvent, done.ws) !== done.ws) problems.push(`${label}: its solution still changes the diagram once the step is done`)

  // And it finishes the step from any state the learner could have left it in on the way.
  if (failing.length === 0) {
    const events = step.solve(before)
    const left = (chosen: readonly number[]) => finished(walked, chosen.map((at) => events[at]!), options).status.find((check) => !check.pass)
    const run = fc.check(
      fc.property(fc.subarray(events.map((_, at) => at)), (chosen) => left(chosen) === undefined),
      { numRuns: options.runs ?? 30, ...(options.seed !== undefined && { seed: options.seed }) },
    )
    if (run.failed && run.counterexample) {
      const [chosen] = run.counterexample
      const check = left(chosen)
      problems.push(`${label}: from a half-done state (after ${chosen.length} of its ${events.length} events), its solution leaves the check "${check?.id}" failing: ${check?.why}`)
    }
  }
  return problems
}

/** A value as text with the keys of its objects in order: two workspaces that are alike give the same. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, said: unknown) =>
    typeof said === 'object' && said !== null && !Array.isArray(said)
      ? Object.fromEntries(Object.entries(said).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : said,
  )
}

/** What is wrong with a module's stored checkpoint: missing, or not what the course makes. */
export function checkpointProblems(tutorial: Tutorial, module: number, derived = deriveCheckpoints(tutorial)): string[] {
  const named = `The checkpoint of module ${module} ("${tutorial.modules[module]?.title ?? module}")`
  const stored = tutorial.checkpoints[module]
  if (stored === undefined) return [`${named} is missing: write the checkpoints anew`]
  return canonical(stored) === canonical(derived[module]) ? [] : [`${named} is stale: write the checkpoints anew`]
}

/** Everything wrong with a course, in words: each step, each checkpoint, and step ids used twice. */
export function courseProblems(tutorial: Tutorial, options: IntegrityOptions = {}): string[] {
  const ids = tutorial.modules.flatMap((module) => module.steps.map((step) => step.id))
  const twice = [...new Set(ids.filter((id, at) => ids.indexOf(id) !== at))].map((id) => `The step id "${id}" is used twice`)
  const derived = deriveCheckpoints(tutorial)
  return [
    ...twice,
    ...walkCourse(tutorial).flatMap((walked) => stepProblems(walked, options)),
    ...tutorial.modules.flatMap((_, m) => checkpointProblems(tutorial, m, derived)),
  ]
}

/**
 * The integrity test of a course, for its spec: one test per step and one per checkpoint.
 * `write`: given, the checkpoints are written anew instead of compared (the spec passes it when
 * asked to, by an environment variable, and writes the course's file).
 */
export function describeCourse(tutorial: Tutorial, options: IntegrityOptions & { write?: (checkpoints: Workspace[]) => void } = {}): void {
  describe(`the course "${tutorial.name}"`, () => {
    it('names each step once', () => {
      const ids = tutorial.modules.flatMap((module) => module.steps.map((step) => step.id))
      expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toEqual([])
    })
    for (const walked of walkCourse(tutorial)) {
      const module = tutorial.modules[walked.module]!
      it(`module ${walked.module} "${module.title}", step ${walked.index + 1} "${walked.step.id}" (${walked.step.kind}) holds together`, () => {
        expect(stepProblems(walked, options)).toEqual([])
      })
    }
    const write = options.write
    if (write) {
      it('writes the checkpoints anew', () => write(deriveCheckpoints(tutorial)))
    } else {
      tutorial.modules.forEach((module, m) => {
        it(`stores the checkpoint of module ${m} "${module.title}" as its solutions make it`, () => {
          expect(checkpointProblems(tutorial, m)).toEqual([])
        })
      })
    }
  })
}
