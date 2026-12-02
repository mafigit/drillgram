import type { Diagram, DiagramElement, DiagramFrame, Relationship } from '../diagram/model'
import { plantumlText } from './plantumlText'

// A UML activity diagram in PlantUML (plantuml.com/activity-diagram-beta), written only
// (diagram/plantuml.ts): what a view with the notation "UML activity diagram" is written as.
//
// PlantUML's activity diagram is structured: it says a flow from its start, a decision as
// `if`/`else`/`endif` (`switch` with more than two branches), a fork as `fork`/`fork again`/`end
// fork`, where the branches meet again (a merge or a join, or the first node they all reach) after
// the block. So the flows are walked from each initial node (or, without one, from each node no
// flow comes to): an action is `:name;`, a call behavior action `<<procedure>>`, an object node
// `<<object>>`; an initial node `start`, an activity final `stop`, a flow final `end`. Several flows
// out of an action are a fork, as UML reads them. A guard is written in brackets on its branch, or
// on the arrow (`-> [ok];`) with the label of a flow (an object flow's object); an object flow is
// dashed. The partitions are swimlanes (`|Accounting|`), all named first, as PlantUML wants them,
// in the order of the view's frames; a node goes into the lane of the partition it stands in. A
// box's description is a note beside it.
//
// Not written, as PlantUML has no place for them: a flow that runs back (a loop) or into the
// middle of another branch, each said in a comment at the end; an interruptible region and
// what interrupts it; other frames.

type Statement = { depth: number; text: string; lane?: string }

/** A name on one line that ends no action and closes no condition: `;` and brackets would. */
const said = (value: string) => plantumlText(value).replace(/;/g, ',')
const condition = (value: string) => said(value).replace(/\(/g, '[').replace(/\)/g, ']')
const laneName = (value: string) => plantumlText(value).replace(/\|/g, '/')

export function plantumlActivityDiagram(diagram: Diagram): string[] {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  const flows = diagram.relationships.filter((r) => byId.has(r.from) && byId.has(r.to))
  const outOf = (id: string) => flows.filter((flow) => flow.from === id)
  const metaclass = (id: string) => byId.get(id)?.uml?.metaclass ?? 'Action'
  const frames = diagram.frames ?? []
  const lanes = frames.filter((frame) => frame.style === 'umlPartition')
  /** The partition a node stands in, through the frames around it. */
  const laneOf = (id: string): string | undefined => {
    let frame: DiagramFrame | undefined = frames.find((f) => f.members.includes(id))
    for (let hops = 0; frame && hops <= frames.length; hops++) {
      if (frame.style === 'umlPartition') return laneName(frame.name)
      frame = frames.find((f) => f.id === frame!.parent)
    }
    return undefined
  }

  const statements: Statement[] = []
  const emit = (depth: number, text: string, lane?: string) => statements.push({ depth, text, ...(lane !== undefined && { lane }) })
  const written = new Set<string>()
  const used = new Set<Relationship>()

  /** Every node a walk from `id` reaches, nearest first, not past `until`. */
  function reach(id: string, until: ReadonlySet<string>): Map<string, number> {
    const found = new Map([[id, 0]])
    const queue = [id]
    while (queue.length > 0) {
      const at = queue.shift()!
      if (until.has(at)) continue
      for (const flow of outOf(at)) {
        if (found.has(flow.to)) continue
        found.set(flow.to, found.get(at)! + 1)
        queue.push(flow.to)
      }
    }
    return found
  }

  /** Where branches meet again: the node most of them reach, the nearest of those; none when no two meet. */
  function meeting(branches: readonly string[], until: ReadonlySet<string>): string | undefined {
    const reached = branches.map((branch) => reach(branch, until))
    let best: { id: string; count: number; far: number } | undefined
    for (const id of reached.flatMap((r) => [...r.keys()])) {
      // Each branch can end on its own: a final node is where it stops, not where branches meet.
      if (metaclass(id) === 'ActivityFinalNode' || metaclass(id) === 'FlowFinalNode') continue
      const counts = reached.filter((r) => r.has(id))
      const far = Math.max(...counts.map((r) => r.get(id)!))
      if (counts.length < 2) continue
      if (!best || counts.length > best.count || (counts.length === best.count && far < best.far)) best = { id, count: counts.length, far }
    }
    return best?.id
  }

  /** What an arrow says: its guard in brackets, then its label. */
  const arrowText = (flow: Relationship) => [flow.uml?.guard ? `[${said(flow.uml.guard)}]` : '', flow.label ? said(flow.label) : ''].filter(Boolean).join(' ')
  const branchGuard = (flow: Relationship) => {
    const text = arrowText(flow)
    return text ? ` (${condition(text)})` : ''
  }

  /** Branches that start at these flows and meet again at the returned node, or none. */
  function branches(kind: 'decision' | 'fork', name: string, out: Relationship[], depth: number, until: ReadonlySet<string>): string | undefined {
    const meet = meeting(out.map((flow) => flow.to), until)
    const inner = new Set([...until, ...(meet !== undefined ? [meet] : [])])
    out.forEach((flow, at) => {
      if (kind === 'fork') emit(depth, at === 0 ? 'fork' : 'fork again')
      else if (out.length > 2) {
        if (at === 0) emit(depth, `switch (${condition(name)})`)
        emit(depth + 1, `case${branchGuard(flow)}`)
      } else emit(depth, at === 0 ? `if (${condition(name)}) then${branchGuard(flow)}` : `else${branchGuard(flow)}`)
      used.add(flow)
      // A fork's branch, or a decision's with no guard of its own, says its arrow.
      if (kind === 'fork' && arrowText(flow)) emit(depth + 1, `-> ${arrowText(flow)};`)
      walk(flow.to, inner, depth + (kind === 'decision' && out.length > 2 ? 2 : 1))
    })
    emit(depth, kind === 'fork' ? 'end fork' : out.length > 2 ? 'endswitch' : 'endif')
    return meet
  }

  function walk(from: string, until: ReadonlySet<string>, depth: number) {
    let id: string | undefined = from
    while (id !== undefined) {
      if (until.has(id)) return
      if (written.has(id)) {
        emit(depth, `' then on to ${said(byId.get(id)!.name)}`)
        return
      }
      written.add(id)
      const element: DiagramElement = byId.get(id)!
      const kind = metaclass(id)
      const out = outOf(id)
      let next: string | undefined
      if (kind === 'ActivityFinalNode' || kind === 'FlowFinalNode') {
        emit(depth, kind === 'ActivityFinalNode' ? 'stop' : 'end')
        return
      }
      if (kind === 'DecisionNode' && out.length > 0) next = branches('decision', element.name, out, depth, until)
      else if (out.length > 1 && kind !== 'DecisionNode') {
        // A fork's bar, or an action with several flows out of it: they run at once.
        if (kind === 'InitialNode') emit(depth, 'start')
        else if (kind !== 'ForkNode' && kind !== 'JoinNode' && kind !== 'MergeNode') writeNode(element, depth)
        next = branches('fork', element.name, out, depth, until)
      } else {
        if (kind === 'InitialNode') emit(depth, 'start')
        // A merge or a join with one flow out is where the branches met: the block's end says it.
        else if (kind !== 'MergeNode' && kind !== 'JoinNode' && kind !== 'ForkNode' && kind !== 'DecisionNode') writeNode(element, depth)
        const flow = out[0]
        if (flow) {
          used.add(flow)
          if (arrowText(flow)) emit(depth, `${flow.uml?.metaclass === 'ObjectFlow' ? '-[dashed]->' : '->'} ${arrowText(flow)};`)
          next = flow.to
        }
      }
      // A merge or a join the branches met at stands for the block's end: on after it.
      if (next !== undefined && (metaclass(next) === 'MergeNode' || metaclass(next) === 'JoinNode') && !written.has(next) && !until.has(next)) {
        written.add(next)
        const after = outOf(next)
        const flow = after[0]
        if (after.length > 1) {
          next = branches('fork', byId.get(next)!.name, after, depth, until)
        } else if (flow) {
          used.add(flow)
          if (arrowText(flow)) emit(depth, `-> ${arrowText(flow)};`)
          next = flow.to
        } else next = undefined
      }
      id = next
    }
  }

  function writeNode(element: DiagramElement, depth: number) {
    const kind = element.uml?.metaclass
    const stereotype = kind === 'CallBehaviorAction' ? ' <<procedure>>' : kind === 'ObjectNode' ? ' <<object>>' : ''
    emit(depth, `:${said(element.name)};${stereotype}`, laneOf(element.id))
    const note = (element.description ?? '').replace(/"/g, "'").trim().replace(/\s*\r?\n\s*/g, '\\n')
    if (note !== '') emit(depth, `note right: ${note}`)
  }

  // From each initial node; then from each node no flow comes to; then from what is left (a loop).
  const starts = [
    ...diagram.elements.filter((e) => e.uml?.metaclass === 'InitialNode'),
    ...diagram.elements.filter((e) => e.uml?.metaclass !== 'InitialNode' && !flows.some((flow) => flow.to === e.id)),
    ...diagram.elements,
  ]
  for (const start of starts) if (!written.has(start.id)) walk(start.id, new Set(), 0)

  const lines: string[] = []
  // PlantUML wants every lane named before the first step.
  let lane: string | undefined
  for (const frame of lanes) {
    lane = laneName(frame.name)
    lines.push(`|${lane}|`)
  }
  for (const statement of statements) {
    const indent = '  '.repeat(statement.depth)
    if (lanes.length > 0 && statement.lane !== undefined && statement.lane !== lane) {
      lane = statement.lane
      lines.push(`${indent}|${lane}|`)
    }
    // Before the first step, the lane of the first node that has one: `start` goes there too.
    if (lanes.length > 0 && lines.length === lanes.length && statement.lane === undefined) {
      const first = statements.find((s) => s.lane !== undefined)?.lane
      if (first !== undefined && first !== lane) {
        lane = first
        lines.push(`|${lane}|`)
      }
    }
    lines.push(`${indent}${statement.text}`)
  }
  for (const flow of flows) {
    if (!used.has(flow)) lines.push(`' not written: ${said(byId.get(flow.from)!.name)} -> ${said(byId.get(flow.to)!.name)}${arrowText(flow) ? ` : ${arrowText(flow)}` : ''}`)
  }
  return lines
}
