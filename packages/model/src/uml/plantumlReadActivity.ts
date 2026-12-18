import { DiagramFormatError, isLineColour, nearestFillColour, nearestLineColour } from '../diagram/model'
import type { Diagram, DiagramFrame, LineColour, LineStyle } from '../diagram/model'
import { tidyUmlConnection, tidyUmlElement } from './model'
import type { UmlElement, UmlMetaclass } from './model'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, fillOf, linkStyleOf } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { readNote } from './plantumlReadNotes'

// A PlantUML activity diagram in its new syntax (plantuml.com/activity-diagram-beta) read for the
// import, true to its input, as a UML activity (J106), or an interaction overview (J116) when its
// steps are interactions (`:ref Checkout;`, `:sd Refund;`, as the export writes them):
//
// - `start` an initial node, `stop` an activity final, `end` and `kill` a flow final; `:text;` an
//   action, `<<procedure>>` a call behavior action, `<<object>>` an object node, its colour kept.
// - `if`/`elseif`/`else`/`endif` and `switch`/`case`/`endswitch` decisions, the text of each
//   branch its guard, a merge where two branches or more meet again; `while`/`endwhile` and
//   `repeat`/`repeat while` (with `backward`) loops through a decision, `repeat` with a merge where
//   it starts again, `break` out of one; `fork`/`fork again`/`end fork` a fork and a join (`end
//   merge`: a merge), `split` the flows apart without a node.
// - `-> text;` the label of the next flow, `[guard]` its guard, `-[dashed]->` an object flow, its
//   colour kept.
// - `label` and `goto` (experimental in PlantUML): a goto back to a label set above it a flow to
//   the step after that label, and the end of the flow it stands in; a label right before a goto
//   says go on where that goto goes. A goto to a label further down, or never set, draws nothing
//   in PlantUML: the flow goes on, and the goto is counted.
// - An action list, `- Bake` or `* Bake` on a line of its own: an action, as PlantUML draws it.
// - Lanes (`|Sales|`) and partitions (`partition Name { … }`) as frames of partitions.
// - A note as a sticky note, stuck on the step before it.
//
// Left out and said: the shapes of steps (`:text|`, `:text>`), detaches, hidden and bold arrows,
// groups, connectors (`(A)`, drawn as the flow they stand for), the specifications of joins, the
// levels of an action list (`** Pay`), a goto to no step, a goto to no label above it.

const WHAT = 'activity diagram'

/** A flow that has begun and goes to the next node: from where, with what its arrow says. */
interface Tail {
  from: string
  /** A label set here: where the flow goes on from it is where a goto to it goes. */
  mark?: string
  guard?: string
  label?: string
  object?: true
  colour?: LineColour
  line?: LineStyle
}

type Block =
  | { kind: 'if'; line: PumlLine; decision: string; branches: Tail[]; otherwise: boolean }
  | { kind: 'switch'; line: PumlLine; decision: string; branches: Tail[]; started: boolean }
  | { kind: 'while'; line: PumlLine; decision: string; backward?: string; breaks: Tail[] }
  | { kind: 'repeat'; line: PumlLine; merge: string; backward?: string; breaks: Tail[] }
  | { kind: 'fork'; line: PumlLine; fork: string; branches: Tail[] }
  | { kind: 'split'; line: PumlLine; entry: Tail[]; branches: Tail[] }
  | { kind: 'partition'; line: PumlLine; frame: DiagramFrame }
  | { kind: 'group'; line: PumlLine }

/** What closes each block, for the words of a block left open. */
const CLOSER: Record<Block['kind'], string> = {
  if: 'endif',
  switch: 'endswitch',
  while: 'endwhile',
  repeat: 'repeat while',
  fork: 'end fork',
  split: 'end split',
  partition: '}',
  group: 'end group',
}

/** The end of a step: `;`, or one of the shapes PlantUML draws a step in, and its stereotype. */
const STEP_END = /([;|<>/\\\]}])\s*(?:<<\s*([^>]*?)\s*>>)?\s*$/

/**
 * A line that starts a statement of an activity, not more of a step's text: a step that seems to
 * end in a sign of a shape (`:Read the <b>price</b>`) goes on where the next line starts none.
 */
const STATEMENT = /^(?:[:#|}(*-]|(?:start|stop|end|kill|detach|if|else|elseif|endif|while|endwhile|repeat|backward|fork|split|switch|case|endswitch|break|partition|group|package|rectangle|card|note|floating|label|goto)\b)/i

/** A branch's text in parentheses, read as its guard: `(yes)`, `([paid])`. */
const guardOf = (said: string | undefined): string | undefined => {
  const text = said?.trim().replace(/^\[(.*)\]$/, '$1').trim()
  return text ? text : undefined
}

/** The colour of a lane or a partition: its background as PlantUML draws it, a pale one by the paper it is nearest to. */
function frameColour(said: string | undefined): LineColour | undefined {
  if (said === undefined) return undefined
  const value = said.replace(/^#/, '')
  const line = nearestLineColour(value)
  if (line) return line
  const fill = nearestFillColour(value)
  return isLineColour(fill) ? fill : undefined
}

/** An activity's lines read into a diagram, with what was left out. */
export function readActivityDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const frames: DiagramFrame[] = []
  const frameOf = new Map<string, string>()
  const lanes = new Map<string, DiagramFrame>()
  const open: Block[] = []
  const connectors = new Map<string, Tail[]>()
  let tails: Tail[] = []
  let lane: DiagramFrame | undefined
  let last: ReadElement | undefined
  let interactions = 0
  /** The line of the last arrow, which a label of it is counted at. */
  let arrowLine = 0

  const frameHere = () => ([...open].reverse().find((block) => block.kind === 'partition') as { frame: DiagramFrame } | undefined)?.frame ?? lane

  /** The nodes the flow goes on to from each label. */
  const labelled = new Map<string, string[]>()
  /** The labels set so far: a goto jumps only back to one of them. */
  const labelsSet = new Set<string>()
  /** Each goto: the tails it ends, the label it goes to. */
  const gotos: { name: string; from: Tail[]; line: number }[] = []
  /** Tails that are flows, not labels. */
  const real = (all: Tail[]) => all.filter((tail) => tail.mark === undefined)

  /** Flows from each tail to a node. */
  const flowTo = (to: string, from: Tail[] = tails) => {
    for (const tail of from) {
      if (tail.mark !== undefined) {
        const targets = labelled.get(tail.mark) ?? []
        if (!targets.includes(to)) labelled.set(tail.mark, [...targets, to])
        continue
      }
      const uml = tidyUmlConnection({ metaclass: tail.object ? 'ObjectFlow' : 'ControlFlow', ...(tail.guard !== undefined && { guard: tail.guard }) })
      board.relationships.push({
        from: tail.from,
        to,
        ...(tail.label !== undefined && { label: tail.label }),
        ...(tail.colour !== undefined && { colour: tail.colour }),
        ...(tail.line !== undefined && { line: tail.line }),
        ...(uml && { uml }),
      })
    }
  }

  /** A new node, in the lane or partition it stands in; joined from the tails when `joined`. */
  const node = (name: string, uml: UmlElement, line: number, joined = true): ReadElement => {
    const made = board.add([], { kind: 'box', name, uml }, line)
    const frame = frameHere()
    if (frame) frameOf.set(made.id, frame.id)
    if (joined) {
      flowTo(made.id)
      tails = [{ from: made.id }]
    }
    last = made
    return made
  }

  /** The tails of every branch and of the one being read, met again where `meet` says. */
  const meet = (all: Tail[], metaclass: 'MergeNode' | 'JoinNode', line: number) => {
    if (real(all).length >= 2) {
      tails = all
      node(metaclass === 'MergeNode' ? 'Merge' : 'Join', { metaclass }, line)
    } else tails = all
  }

  const loop = () => [...open].reverse().find((block) => block.kind === 'while' || block.kind === 'repeat') as Extract<Block, { kind: 'while' | 'repeat' }> | undefined

  /** A step: `:text;` over one line or several, from `at`; the index of its last line. */
  const step = (at: number, start: string, joined: boolean): { element: ReadElement; next: number } => {
    const line = lines[at]!
    const colour = /^(#[^:]*):/.exec(start)
    let text = colour ? start.slice(colour[1]!.length + 1) : start.slice(1)
    const parts: string[] = []
    let next = at
    /** Where the step's text ends on a line: at its `;`, or at a sign of a shape where the next line starts a statement. */
    const endOf = (said: string, at: number) => {
      const found = STEP_END.exec(said)
      if (!found || found[1] === ';' || at + 1 >= lines.length || STATEMENT.test(lines[at + 1]!.text)) return found
      return null
    }
    let end = endOf(text, next)
    while (!end) {
      parts.push(text)
      next++
      if (next >= lines.length) throw new DiagramFormatError('This step is not closed with ;', line.line)
      text = lines[next]!.text
      end = endOf(text, next)
    }
    parts.push(text.slice(0, end.index))
    if (end[1] !== ';') left.count('shape of a step', 'shapes of steps', line.line)
    const said = parts.map((part) => part.replace(/\\n/g, '\n')).join('\n').split('\n').map((part) => part.trim()).filter(Boolean)
    if (said.length === 0) cannotRead(WHAT, line)
    const stereotype = end[2]?.trim()
    const interaction = /^(ref|sd)\s+(.+)$/.exec(said[0]!)
    let metaclass: UmlMetaclass = stereotype?.toLowerCase() === 'procedure' ? 'CallBehaviorAction' : stereotype?.toLowerCase() === 'object' ? 'ObjectNode' : 'Action'
    let name = said.join(' ')
    let description: string | undefined
    if (interaction && metaclass === 'Action') {
      interactions++
      metaclass = interaction[1] === 'ref' ? 'InteractionUse' : 'Interaction'
      name = interaction[2]!.trim()
      if (said.length > 1) description = said.slice(1).join('\n')
    }
    const stereotypes = stereotype && metaclass === 'Action' ? [stereotype] : []
    const element = node(name, { metaclass, ...(stereotypes.length > 0 && { stereotypes }) }, line.line, joined)
    if (description !== undefined) element.description = description
    const { fill, styled } = fillOf(colour?.[1])
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    return { element, next }
  }

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const { text } = line
    const block = open.at(-1)
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      board.note(note.text, note.line, { ...(note.colour && { colour: note.colour }), ...(!note.floating && last && { attachedTo: last.id }) })
      continue
    }
    if (/^start;?$/i.test(text)) {
      tails = []
      node('Start', { metaclass: 'InitialNode' }, line.line)
      continue
    }
    if (/^(stop|end|kill);?$/i.test(text)) {
      const word = text.toLowerCase().replace(/;$/, '')
      node(word === 'stop' ? 'Stop' : word === 'end' ? 'End' : 'Kill', { metaclass: word === 'stop' ? 'ActivityFinalNode' : 'FlowFinalNode' }, line.line)
      tails = []
      continue
    }
    if (/^detach;?$/i.test(text)) {
      left.count('detach', 'detaches', line.line)
      tails = []
      continue
    }
    if (/^(#[^:]*)?:/.test(text)) {
      at = step(at, text, true).next
      continue
    }
    const listed = /^(?:-|(\*+))\s*(.*?)\s*$/.exec(text)
    if (listed && listed[2] !== '' && !/^-+(?:\[[^\]]*\])?-*>/.test(text)) {
      if ((listed[1]?.length ?? 1) > 1) left.count('level of an action in a list', 'levels of actions in a list', line.line)
      node(listed[2]!, { metaclass: 'Action' }, line.line)
      continue
    }
    const marked = /^label\s+(\S.*?)\s*;?$/i.exec(text)
    if (marked) {
      labelsSet.add(marked[1]!)
      tails = [...tails, { from: '', mark: marked[1]! }]
      continue
    }
    const jump = /^goto\s+(\S.*?)\s*;?$/i.exec(text)
    if (jump) {
      // PlantUML jumps only back to a label set above; a goto to any other draws nothing, the
      // flow going on to the next line.
      if (!labelsSet.has(jump[1]!)) {
        left.count(
          'goto to no label above it, drawn as PlantUML draws it: the flow goes on',
          'gotos to no label above them, drawn as PlantUML draws them: the flow goes on',
          line.line,
        )
        continue
      }
      gotos.push({ name: jump[1]!, from: tails, line: line.line })
      tails = []
      continue
    }
    const arrow = /^-+(?:\[([^\]]*)\])?-*>\s*(.*?)\s*;?$/.exec(text)
    if (arrow) {
      const style = linkStyleOf(arrow[1])
      const dashed = /(^|,)\s*dashed\s*(,|$)/i.test(arrow[1] ?? '')
      if (style.hidden) {
        left.count('hidden arrow', 'hidden arrows', line.line)
        tails = []
        continue
      }
      if (style.bold) left.count('bold arrow', 'bold arrows', line.line)
      const said = /^\[([^\]]*)\]\s*(.*)$/.exec(arrow[2]!)
      const guard = said ? guardOf(said[1]) : undefined
      const label = (said ? said[2]! : arrow[2]!).trim()
      arrowLine = line.line
      tails = tails.map((tail) => ({
        ...tail,
        ...(guard !== undefined && { guard }),
        ...(label !== '' && { label }),
        ...(dashed && { object: true as const }),
        ...(style.colour && { colour: style.colour }),
        ...(style.line && !dashed && { line: style.line }),
      }))
      continue
    }
    const decision = /^if\s*\((.*?)\)\s*(?:(?:is|equals)\s*\((.*?)\)\s*)?then\s*(?:\((.*)\))?$/i.exec(text)
    if (decision) {
      const made = node(decision[1]!.trim() || 'Decision', { metaclass: 'DecisionNode' }, line.line)
      const guard = guardOf(decision[3] ?? decision[2])
      tails = [{ from: made.id, ...(guard !== undefined && { guard }) }]
      open.push({ kind: 'if', line, decision: made.id, branches: [], otherwise: false })
      continue
    }
    // `(no) elseif (flour?) then (yes)`: the text before it is the guard of the way to the next decision; `then` may be left out.
    const elseif = /^(?:\((.*?)\)\s*)?else\s*if\s*\((.*?)\)\s*(?:(?:is|equals)\s*\((.*?)\)\s*)?(?:then\s*(?:\((.*)\))?)?$/i.exec(text)
    if (elseif) {
      if (block?.kind !== 'if' || block.otherwise) cannotRead(WHAT, line)
      const branch = block as Extract<Block, { kind: 'if' }>
      branch.branches.push(...tails)
      const before = guardOf(elseif[1])
      tails = [{ from: branch.decision, ...(before !== undefined && { guard: before }) }]
      const made = node(elseif[2]!.trim() || 'Decision', { metaclass: 'DecisionNode' }, line.line)
      branch.decision = made.id
      const guard = guardOf(elseif[4] ?? elseif[3])
      tails = [{ from: made.id, ...(guard !== undefined && { guard }) }]
      continue
    }
    const otherwise = /^else\s*(?:\((.*)\))?$/i.exec(text)
    if (otherwise) {
      if (block?.kind !== 'if' || block.otherwise) cannotRead(WHAT, line)
      const branch = block as Extract<Block, { kind: 'if' }>
      branch.branches.push(...tails)
      branch.otherwise = true
      const guard = guardOf(otherwise[1])
      tails = [{ from: branch.decision, ...(guard !== undefined && { guard }) }]
      continue
    }
    if (/^end\s*if$/i.test(text)) {
      if (block?.kind !== 'if') cannotRead(WHAT, line)
      const branch = block as Extract<Block, { kind: 'if' }>
      open.pop()
      meet([...branch.branches, ...tails, ...(branch.otherwise ? [] : [{ from: branch.decision }])], 'MergeNode', line.line)
      continue
    }
    const choice = /^switch\s*\((.*)\)$/i.exec(text)
    if (choice) {
      const made = node(choice[1]!.trim() || 'Decision', { metaclass: 'DecisionNode' }, line.line)
      tails = []
      open.push({ kind: 'switch', line, decision: made.id, branches: [], started: false })
      continue
    }
    const kase = /^case\s*\((.*)\)$/i.exec(text)
    if (kase) {
      if (block?.kind !== 'switch') cannotRead(WHAT, line)
      const branch = block as Extract<Block, { kind: 'switch' }>
      if (branch.started) branch.branches.push(...tails)
      branch.started = true
      const guard = guardOf(kase[1])
      tails = [{ from: branch.decision, ...(guard !== undefined && { guard }) }]
      continue
    }
    if (/^end\s*switch$/i.test(text)) {
      if (block?.kind !== 'switch') cannotRead(WHAT, line)
      open.pop()
      meet([...(block as Extract<Block, { kind: 'switch' }>).branches, ...tails], 'MergeNode', line.line)
      continue
    }
    const whiled = /^while\s*\((.*?)\)\s*(?:is\s*\((.*)\))?$/i.exec(text)
    if (whiled) {
      const made = node(whiled[1]!.trim() || 'Decision', { metaclass: 'DecisionNode' }, line.line)
      const guard = guardOf(whiled[2])
      tails = [{ from: made.id, ...(guard !== undefined && { guard }) }]
      open.push({ kind: 'while', line, decision: made.id, breaks: [] })
      continue
    }
    const endwhile = /^end\s*while\s*(?:\((.*)\))?$/i.exec(text)
    if (endwhile) {
      if (block?.kind !== 'while') cannotRead(WHAT, line)
      const looped = block as Extract<Block, { kind: 'while' }>
      open.pop()
      // A backward step stands on the way back to the decision.
      if (looped.backward) {
        flowTo(looped.backward)
        flowTo(looped.decision, [{ from: looped.backward }])
      } else flowTo(looped.decision)
      const guard = guardOf(endwhile[1])
      tails = [{ from: looped.decision, ...(guard !== undefined && { guard }) }, ...looped.breaks]
      continue
    }
    const repeat = /^repeat\s*(:.*)?$/i.exec(text)
    if (repeat && !/^repeat\s*while\b/i.test(text)) {
      const merge = node('Merge', { metaclass: 'MergeNode' }, line.line)
      open.push({ kind: 'repeat', line, merge: merge.id, breaks: [] })
      if (repeat[1]) at = step(at, repeat[1], true).next
      continue
    }
    const backward = /^backward\s*(:.*)$/i.exec(text)
    if (backward) {
      if (block?.kind !== 'repeat' && block?.kind !== 'while') cannotRead(WHAT, line)
      const kept = last
      const made = step(at, backward[1]!, false)
      ;(block as Extract<Block, { kind: 'repeat' | 'while' }>).backward = made.element.id
      last = kept
      at = made.next
      continue
    }
    const until = /^repeat\s*while\s*\((.*?)\)\s*(?:is\s*\((.*?)\))?\s*(?:not\s*\((.*)\))?$/i.exec(text)
    if (until) {
      if (block?.kind !== 'repeat') cannotRead(WHAT, line)
      const looped = block as Extract<Block, { kind: 'repeat' }>
      open.pop()
      const made = node(until[1]!.trim() || 'Decision', { metaclass: 'DecisionNode' }, line.line)
      const again = guardOf(until[2])
      const back: Tail = { from: made.id, ...(again !== undefined && { guard: again }) }
      if (looped.backward) {
        flowTo(looped.backward, [back])
        flowTo(looped.merge, [{ from: looped.backward }])
      } else flowTo(looped.merge, [back])
      const out = guardOf(until[3])
      tails = [{ from: made.id, ...(out !== undefined && { guard: out }) }, ...looped.breaks]
      continue
    }
    if (/^break$/i.test(text)) {
      const looped = loop()
      if (!looped) cannotRead(WHAT, line)
      looped!.breaks.push(...tails)
      tails = []
      continue
    }
    if (/^fork$/i.test(text)) {
      const made = node('Fork', { metaclass: 'ForkNode' }, line.line)
      open.push({ kind: 'fork', line, fork: made.id, branches: [] })
      continue
    }
    if (/^fork\s+again$/i.test(text)) {
      if (block?.kind !== 'fork') cannotRead(WHAT, line)
      const forked = block as Extract<Block, { kind: 'fork' }>
      forked.branches.push(...tails)
      tails = [{ from: forked.fork }]
      continue
    }
    const endfork = /^end\s*(fork|merge)\s*(\{.*\})?$/i.exec(text)
    if (endfork) {
      if (block?.kind !== 'fork') cannotRead(WHAT, line)
      open.pop()
      if (endfork[2]) left.count('specification of a join', 'specifications of joins', line.line)
      meet([...(block as Extract<Block, { kind: 'fork' }>).branches, ...tails], endfork[1]!.toLowerCase() === 'merge' ? 'MergeNode' : 'JoinNode', line.line)
      continue
    }
    if (/^split$/i.test(text)) {
      open.push({ kind: 'split', line, entry: tails, branches: [] })
      continue
    }
    if (/^split\s+again$/i.test(text)) {
      if (block?.kind !== 'split') cannotRead(WHAT, line)
      const split = block as Extract<Block, { kind: 'split' }>
      split.branches.push(...tails)
      tails = split.entry.map((tail) => ({ ...tail }))
      continue
    }
    if (/^end\s*split$/i.test(text)) {
      if (block?.kind !== 'split') cannotRead(WHAT, line)
      open.pop()
      tails = [...(block as Extract<Block, { kind: 'split' }>).branches, ...tails]
      continue
    }
    // A lane by its name, or by an alias with its name after it: `|#palegreen|b| Baker`, then `|b|`.
    const swimlane = /^\|(?:(#[^|]*)\|)?([^|]+)\|\s*(.*)$/.exec(text)
    if (swimlane) {
      const key = swimlane[2]!.trim()
      const name = swimlane[3]!.trim() || key
      let frame = lanes.get(key)
      if (!frame) {
        const colour = frameColour(swimlane[1])
        frame = { id: board.idFor(name), name, style: 'umlPartition', ...(colour && { colour }), members: [] }
        lanes.set(key, frame)
        frames.push(frame)
      }
      lane = frame
      continue
    }
    const partition = /^partition\s+(#\S+\s+)?("[^"]+"|[^{#]+?)\s*(#\S+)?\s*\{$/i.exec(text)
    if (partition) {
      const name = partition[2]!.replace(/^"(.*)"$/, '$1').trim()
      const parent = frameHere()
      const colour = frameColour((partition[1] ?? partition[3])?.trim())
      const frame: DiagramFrame = { id: board.idFor(name), name, style: 'umlPartition', ...(colour && { colour }), ...(parent && { parent: parent.id }), members: [] }
      frames.push(frame)
      open.push({ kind: 'partition', line, frame })
      continue
    }
    if (/^(group|package|rectangle|card)\b.*?\{?$/i.test(text) && !/^(group|package|rectangle|card)\s*$/i.test(text)) {
      left.count('group', 'groups', line.line)
      open.push({ kind: 'group', line })
      continue
    }
    if (text === '}' || /^end\s*group$/i.test(text)) {
      if (block?.kind !== 'partition' && block?.kind !== 'group') cannotRead(WHAT, line)
      open.pop()
      continue
    }
    const connector = /^\(([^()]+)\)$/.exec(text)
    if (connector) {
      left.count('connector, drawn as the flow it stands for', 'connectors, drawn as the flow they stand for', line.line)
      const name = connector[1]!.trim()
      if (tails.length > 0) {
        connectors.set(name, [...(connectors.get(name) ?? []), ...tails])
        tails = []
      } else tails = connectors.get(name) ?? []
      continue
    }
    cannotRead(WHAT, line)
  }
  const unclosed = open[0]
  if (unclosed) throw new DiagramFormatError(`This ${unclosed.kind} is not closed with ${CLOSER[unclosed.kind]}`, unclosed.line.line)
  // A label right before a goto goes on where that goto goes; a goto goes to where its label goes on.
  const via = new Map<string, string>()
  for (const jump of gotos) for (const tail of jump.from) if (tail.mark !== undefined && !via.has(tail.mark)) via.set(tail.mark, jump.name)
  const targetsOf = (name: string, seen = new Set<string>()): string[] => {
    if (seen.has(name)) return []
    seen.add(name)
    const found = labelled.get(name)
    if (found) return found
    const next = via.get(name)
    return next === undefined ? [] : targetsOf(next, seen)
  }
  for (const jump of gotos) {
    const targets = targetsOf(jump.name)
    if (targets.length === 0) left.count('goto to no step', 'gotos to no step', jump.line)
    for (const target of targets) flowTo(target, real(jump.from))
  }
  if (tails.some((tail) => tail.label !== undefined)) left.count('arrow label with no step after it', 'arrow labels with no step after them', arrowLine)
  if (board.elements.length === 0) throw new DiagramFormatError('This is no activity: it has no step', source.start)

  const elements = board.elements.map(({ line: _, ...element }) => {
    const uml = element.uml && tidyUmlElement(element.uml)
    if (element.uml && !uml) delete element.uml
    return uml ? { ...element, uml } : element
  })
  for (const frame of frames) frame.members = elements.filter((element) => frameOf.get(element.id) === frame.id).map((element) => element.id)
  return {
    diagram: {
      level: 'context',
      elements,
      relationships: board.lines(),
      notation: interactions > 0 ? 'umlInteractionOverview' : 'umlActivity',
      ...(frames.length > 0 && { frames }),
    },
    left,
  }
}
