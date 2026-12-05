import { applyEvent, kindChangedEvent } from '../diagram/events'
import type { WorkspaceEvent } from '../diagram/events'
import type { ElementKind } from '../diagram/model'
import { openView } from '../diagram/workspace'
import type { BoxKind, ObjectDetails, Workspace } from '../diagram/workspace'
import { findObjects, isVagueLabel } from './match'
import type { ObjectMatch } from './match'
import type { Solution } from './types'

// Solutions: "Do it for me" as changes worked out from the workspace as it is, so they also
// finish a step the learner half did, and keep what the learner did right.

/** Changes being worked out: each applied as it is added, so the next one sees what it made. */
export class Plan {
  readonly events: WorkspaceEvent[] = []
  constructor(public state: Workspace) {}

  /** Adds a change, unless it changes nothing; the workspace after it. */
  do(event: WorkspaceEvent): Workspace {
    const next = applyEvent(this.state, event)
    if (next !== this.state) {
      this.events.push(event)
      this.state = next
    }
    return next
  }
}

/** A solution written as steps on a plan. */
export function solution(build: (plan: Plan) => void): Solution {
  return (ws) => {
    const plan = new Plan(ws)
    build(plan)
    return plan.events
  }
}

export interface WantedObject {
  /** The view the box is to stand on. */
  view: string
  kind: ElementKind
  name: string
  /** What it is added with. On a box that is there, each detail it lacks is given; what it says already stays. */
  details?: Pick<ObjectDetails, 'description' | 'technology' | 'external'>
  /** How the box is known when it is there already; by default its kind and loose name. */
  match?: ObjectMatch
}

/**
 * The id of a box the step asks for: the one that is there (on the view's box first), put on
 * the view when it is not on it yet, else a new one. Nothing when it cannot be made there.
 */
export function ensureObject(plan: Plan, want: WantedObject): string | undefined {
  const opened = openView(plan.state, want.view)
  const view = opened.views.find((v) => v.id === want.view)
  if (!view) return undefined
  const found = findObjects(plan.state, want.match ?? { kind: want.kind, name: want.name })
  const object = found.find((o) => o.parent === view.scope) ?? found[0]
  if (!object) {
    const before = new Set(plan.state.model.objects.map((o) => o.id))
    const after = plan.do({ type: 'objectAdded', view: want.view, kind: want.kind, name: want.name, ...(want.details && { details: { ...want.details } }) })
    return after.model.objects.find((o) => !before.has(o.id))?.id
  }
  if (!Object.hasOwn(view.positions, object.id)) plan.do({ type: 'objectPlaced', view: want.view, object: object.id })
  const lacking: ObjectDetails = {}
  if (want.details?.description && (object.description ?? '').trim() === '') lacking.description = want.details.description
  if (want.details?.technology && (object.technology ?? '').trim() === '') lacking.technology = want.details.technology
  if (want.details?.external !== undefined && (object.external === true) !== want.details.external) lacking.external = want.details.external
  if (Object.keys(lacking).length > 0) plan.do({ type: 'objectEdited', object: object.id, name: object.name, details: lacking })
  return object.id
}

export interface WantedConnection {
  view: string
  from: string | undefined
  to: string | undefined
  label: string
  technology?: string
  /** Whether a label the learner wrote will do; by default any that says something and is no vague word. */
  accept?: (label: string) => boolean
}

/** A line between two boxes that says what it is for: the one that is there, labelled when its label will not do, else a new one. */
export function ensureConnection(plan: Plan, want: WantedConnection): void {
  if (want.from === undefined || want.to === undefined) return
  const accept = want.accept ?? ((label: string) => label.trim() !== '' && !isVagueLabel(label))
  const line = plan.state.model.connections.find((c) => c.from === want.from && c.to === want.to)
  if (!line) {
    plan.do({ type: 'connected', view: want.view, from: want.from, to: want.to, label: want.label, ...(want.technology !== undefined && { technology: want.technology }) })
    return
  }
  const labelOk = accept(line.label ?? '')
  const technologyOk = want.technology === undefined || (line.technology ?? '').trim() !== ''
  if (labelOk && technologyOk) return
  plan.do({
    type: 'connectionLabelled',
    connection: line.id,
    label: labelOk ? line.label! : want.label,
    ...(!technologyOk && { technology: want.technology }),
  })
}

/**
 * A box made the kind a step asks for (#58): changed when it is another kind, kept when it is that
 * kind already (with an outline the learner gave it, unless `to` asks for one, and a technology
 * of its own), so a box the learner changed right stays as it is. Nothing for a box that is not
 * there or that the model refuses to change (`kindChangeProblem`).
 */
export function ensureKind(plan: Plan, objectId: string | undefined, to: BoxKind): void {
  const object = plan.state.model.objects.find((o) => o.id === objectId)
  if (!object) return
  const already =
    object.kind === to.kind &&
    (to.shape === undefined || object.shape === to.shape) &&
    (to.uml === undefined || (object.uml?.metaclass === to.uml && object.uml.kind === to.pseudostate)) &&
    (to.technology === undefined || (object.technology ?? '').trim() !== '')
  if (already) return
  const event = kindChangedEvent(plan.state, object.id, to)
  if (event) plan.do(event)
}
