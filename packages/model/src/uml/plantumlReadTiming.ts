import { DiagramFormatError } from '../diagram/model'
import type { Diagram } from '../diagram/model'
import type { Lifeline, Message } from './interaction'
import type { StateChange, TimeConstraint } from './timing'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, fillOf, readName, readTail } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { readNote } from './plantumlReadNotes'

// A PlantUML timing diagram (plantuml.com/timing-diagram) read for the import, true to its input,
// as the interaction of a UML timing diagram (J115):
//
// - A `robust` or `binary` lifeline a state line, a `concise` one a value lifeline, by its alias.
// - `@100` the time what follows happens at, `@+50` a time after the last; `id is State` the state
//   a lifeline enters then. `@id` the lifeline what follows is of: `100 is State`, and its
//   constraints, `@100 <-> @300 : {200 ms}` (from a time to the same time, a time constraint).
// - A message between two lifelines at the time it stands under: `->` a call, `-->` a reply.
// - A note as a sticky note, stuck on its lifeline.
//
// Left out and said: clocks, analog signals, highlights, the colours of states, the lists of a
// lifeline's states, time labels.

const WHAT = 'timing diagram'

const DECLARATION = /^(robust|concise|binary|clock|analog)\s+(.*)$/i
const TIME = String.raw`\+?\d+(?:\.\d+)?`

type TimingElement = ReadElement & { timeline?: 'value' }

/** A timing diagram's lines read into a diagram with its interaction, with what was left out. */
export function readTimingDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const lifelines: TimingElement[] = []
  const clocks = new Set<string>()
  const messages: Message[] = []
  const changes: StateChange[] = []
  const constraints: TimeConstraint[] = []
  let now = 0
  let context: TimingElement | undefined

  const time = (said: string, line: PumlLine, from = now): number => {
    const value = said.startsWith('+') ? from + Number(said.slice(1)) : Number(said)
    if (!Number.isFinite(value) || value < 0) cannotRead(WHAT, line)
    return value
  }
  const named = (name: string, line: PumlLine): TimingElement => {
    const found = board.find(name.replace(/^"(.*)"$/, '$1')) as TimingElement | undefined
    if (!found || !lifelines.includes(found)) cannotRead(WHAT, line)
    return found!
  }
  const stateOf = (said: string, line: PumlLine): string => {
    let state = said.trim()
    const colour = /\s+(#\S+)$/.exec(state)
    if (colour) {
      left.count('state colour', 'state colours', line.line)
      state = state.slice(0, colour.index).trim()
    }
    state = state.replace(/^"(.*)"$/, '$1').trim()
    if (state === '' || /^\{.*\}$/.test(state)) cannotRead(WHAT, line)
    return state
  }
  const change = (lifeline: TimingElement, at: number, state: string) => changes.push({ id: `s${changes.length + 1}`, lifeline: lifeline.id, at, state })

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const { text } = line
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      const target = note.targets.length === 1 ? named(note.targets[0]!, line) : undefined
      board.note(note.text, note.line, { ...(note.colour && { colour: note.colour }), ...(target && { attachedTo: target.id }) })
      continue
    }
    const declared = DECLARATION.exec(text)
    if (declared) {
      const keyword = declared[1]!.toLowerCase()
      const rest = declared[2]!.replace(/\s+with\s+period\b.*$/i, '')
      const name = readName(rest)
      if (!name) cannotRead(WHAT, line)
      const tail = readTail(name!.rest)
      if (tail.rest !== '' || tail.open !== undefined || tail.said !== undefined) cannotRead(WHAT, line)
      const alias = tail.alias
      const [shown, other] = alias ? (alias.form === 'quoted' && name!.form !== 'quoted' ? [alias.name, name!.name] : [name!.name, alias.name]) : [name!.name, undefined]
      if (keyword === 'clock' || keyword === 'analog') {
        if (keyword === 'clock') left.count('clock', 'clocks', line.line)
        else left.count('analog signal', 'analog signals', line.line)
        clocks.add(other ?? shown)
        continue
      }
      const refs = other !== undefined ? [other, shown] : [shown]
      if (refs.some((ref) => board.find(ref))) throw new DiagramFormatError(`This lifeline is declared twice: ${shown}`, line.line)
      const element = board.add(refs, { kind: 'box', name: shown }, line.line) as TimingElement
      if (keyword === 'concise') element.timeline = 'value'
      const { fill, styled } = fillOf(tail.colour)
      if (fill) element.fill = fill
      if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
      if (tail.stereotypes.length > 0) left.count('stereotype of a lifeline', 'stereotypes of lifelines', line.line, tail.stereotypes.length)
      lifelines.push(element)
      continue
    }
    const constraint = new RegExp(String.raw`^(?:(${'"[^"]+"|[\\p{L}\\p{N}_.$]+'})@|@)(${TIME})\s*<->\s*@(${TIME})\s*(?::\s*(.*))?$`, 'u').exec(text)
    if (constraint) {
      const lifeline = constraint[1] !== undefined ? named(constraint[1], line) : context
      if (!lifeline) cannotRead(WHAT, line)
      const [a, b] = [time(constraint[2]!, line), time(constraint[3]!, line)]
      const [from, to] = a <= b ? [a, b] : [b, a]
      const said = constraint[4]?.trim() ?? ''
      if (said === '') throw new DiagramFormatError('This constraint does not say what it constrains', line.line)
      constraints.push({ id: `c${constraints.length + 1}`, lifeline: lifeline!.id, from, ...(to !== from && { to }), text: said })
      continue
    }
    const moment = /^@(.+?)(?:\s+as\s+:\S+)?$/.exec(text)
    if (moment) {
      if (/\s+as\s+:/.test(text)) left.count('time label', 'time labels', line.line)
      const said = moment[1]!.trim()
      if (new RegExp(`^${TIME}$`).test(said)) {
        now = time(said, line)
        context = undefined
      } else if (clocks.has(said)) cannotRead(WHAT, line)
      else context = named(said, line)
      continue
    }
    const is = new RegExp(String.raw`^("[^"]+"|[\p{L}\p{N}_.$+]+)\s+is\s+(.+)$`, 'u').exec(text)
    if (is) {
      if (context && new RegExp(`^${TIME}$`).test(is[1]!)) change(context, time(is[1]!, line), stateOf(is[2]!, line))
      else change(named(is[1]!, line), now, stateOf(is[2]!, line))
      continue
    }
    const has = /^("[^"]+"|[\p{L}\p{N}_.$]+)\s+has\s+.+$/u.exec(text)
    if (has) {
      named(has[1]!, line)
      left.count('list of the states of a lifeline', 'lists of the states of lifelines', line.line)
      continue
    }
    const message = new RegExp(String.raw`^("[^"]+"|[\p{L}\p{N}_.$]+)(?:@(${TIME}))?\s*(-->|->|<--|<-)\s*("[^"]+"|[\p{L}\p{N}_.$]+)(?:@(${TIME}))?\s*(?::\s*(.*))?$`, 'u').exec(text)
    if (message) {
      const [, first, firstAt, arrow, second, secondAt, said] = message
      const back = arrow!.startsWith('<')
      const [from, to] = back ? [named(second!, line), named(first!, line)] : [named(first!, line), named(second!, line)]
      const sentAt = (back ? secondAt : firstAt) ?? firstAt ?? secondAt
      if (firstAt !== undefined && secondAt !== undefined && firstAt !== secondAt) left.count('message that takes time, drawn at its start', 'messages that take time, drawn at their start', line.line)
      let words = said?.replace(/\\n/g, '\n').trim() ?? ''
      if (words === '') {
        words = 'message'
        left.count('message without text, called "message"', 'messages without text, called "message"', line.line)
      }
      messages.push({ id: `m${messages.length + 1}`, kind: arrow!.includes('--') ? 'reply' : 'sync', from: from.id, to: to.id, text: words, at: sentAt !== undefined ? time(sentAt, line) : now })
      continue
    }
    if (/^highlight\b/i.test(text)) {
      left.count('highlight', 'highlights', line.line)
      continue
    }
    if (/^(mode\s+compact|manual\s+time-?axis|use\s+date\s+format\b.*)$/i.test(text)) {
      left.count('setting', 'settings', line.line)
      continue
    }
    cannotRead(WHAT, line)
  }
  if (lifelines.length === 0) throw new DiagramFormatError('This is no timing diagram: it has no lifeline', source.start)

  const elements = board.elements.map((element) => {
    const { line: _, timeline: _t, ...rest } = element as TimingElement
    return rest
  })
  const interaction = {
    lifelines: lifelines.map((element): Lifeline => ({ object: element.id, ...(element.timeline && { timeline: element.timeline }) })),
    fragments: messages,
    ...(changes.length > 0 && { stateChanges: changes }),
    ...(constraints.length > 0 && { timeConstraints: constraints }),
  }
  return { diagram: { level: 'context', elements, relationships: [], notation: 'umlTiming', interaction }, left }
}
