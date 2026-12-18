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
// - A `robust` or `binary` lifeline a state line, a `concise`, `analog` or `rectangle` one a value
//   lifeline, by its alias.
// - `@100` the time what follows happens at, `@+50` a time after the last, `@:opening+5` after an
//   anchor (`@0 as :opening`), `@T*2` periods of a clock, a date or a time of day in seconds; times
//   before 0 all moved on. `id is State` the state a lifeline enters then (`{-}` one not known,
//   `{A,B}` one of those). `@id` the lifeline what follows is of: `100 is State`, and its
//   constraints, `@100 <-> @300 : {200 ms}` (from a time to the same time, a time constraint).
// - A message between two lifelines at the time it stands under: `->` a call, `-->` a reply.
// - A note as a sticky note, stuck on its lifeline.
//
// Left out and said: clocks, highlights, the colours of states, the lists of a lifeline's states;
// said as changed: analog signals, compact lifelines, dates and times of day, times moved on.

const WHAT = 'timing diagram'

const DECLARATION = /^(?:(compact)\s+)?(robust|concise|binary|clock|analog|rectangle)\s+(.*)$/i
/**
 * A time as PlantUML writes one: a date (`2026/01/02`), a time of day (`1:15:00`), a number (`-10`,
 * `+50` after the last), an anchor with what is added to it (`:opening+5`), periods of a clock (`T*2`).
 */
const TIME = String.raw`\d{4}\/\d{1,2}\/\d{1,2}|\d+:\d{2}(?::\d{2})?|[+-]?\d+(?:\.\d+)?|:\w+(?:[+-]\d+(?:\.\d+)?)?|\w+\*\d+(?:\.\d+)?`
const IS_TIME = new RegExp(`^(?:${TIME})$`)

type TimingElement = ReadElement & { timeline?: 'value' }

/** A timing diagram's lines read into a diagram with its interaction, with what was left out. */
export function readTimingDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const lifelines: TimingElement[] = []
  /** The clocks by their names, each with its period and its offset. */
  const clocks = new Map<string, { period: number; offset: number }>()
  /** The times the file names (`@0 as :opening`). */
  const anchors = new Map<string, number>()
  const messages: Message[] = []
  const changes: StateChange[] = []
  const constraints: TimeConstraint[] = []
  let now = 0
  let context: TimingElement | undefined

  const dated = (line: PumlLine) => left.count('date or time of day, read as seconds', 'dates and times of day, read as seconds', line.line)
  /** The earliest time before 0, and the line it was read on: then all times are moved on, as Drillgram's start at 0. */
  let earliest: { at: number; line: number } | undefined
  const time = (said: string, line: PumlLine, from = now): number => {
    let value: number
    const date = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(said)
    const day = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(said)
    const anchor = /^:(\w+)([+-]\d+(?:\.\d+)?)?$/.exec(said)
    const periods = /^(\w+)\*(\d+(?:\.\d+)?)$/.exec(said)
    if (date) {
      dated(line)
      value = Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3])) / 1000
    } else if (day) {
      dated(line)
      value = Number(day[1]) * 3600 + Number(day[2]) * 60 + Number(day[3] ?? 0)
    } else if (anchor) {
      const named = anchors.get(anchor[1]!)
      if (named === undefined) cannotRead(WHAT, line)
      value = named! + Number(anchor[2] ?? 0)
    } else if (periods) {
      const clock = clocks.get(periods[1]!)
      if (!clock) cannotRead(WHAT, line)
      value = clock!.offset + clock!.period * Number(periods[2])
    } else value = said.startsWith('+') ? from + Number(said.slice(1)) : Number(said)
    if (!Number.isFinite(value)) cannotRead(WHAT, line)
    if (value < 0 && (!earliest || value < earliest.at)) earliest = { at: value, line: earliest?.line ?? line.line }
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
    // `{-}` a state not known, `{Cold,Hot}` one of those, not said which.
    const braces = /^\{(.*)\}$/.exec(state)
    if (braces) {
      const among = braces[1]!.split(',').map((one) => one.trim().replace(/^"(.*)"$/, '$1')).filter((one) => one !== '' && one !== '-')
      if (among.length === 0) {
        left.count('unknown state, drawn as a state named "-"', 'unknown states, drawn as a state named "-"', line.line)
        return '-'
      }
      if (among.length > 1) left.count('state between states, drawn as one named by both', 'states between states, drawn as one named by them all', line.line)
      return among.join(' or ')
    }
    if (state === '') cannotRead(WHAT, line)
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
      const keyword = declared[2]!.toLowerCase()
      if (declared[1]) left.count('compact lifeline, drawn in full', 'compact lifelines, drawn in full', line.line)
      const timed = /\s+with\s+period\s+(\d+(?:\.\d+)?)(?:\s+pulse\s+\d+(?:\.\d+)?)?(?:\s+offset\s+(\d+(?:\.\d+)?))?\s*$/i.exec(declared[3]!)
      // An analog signal's range says how it is drawn.
      const rest = declared[3]!.slice(0, timed?.index).replace(/\s+between\s+\S+\s+and\s+\S+/i, '')
      const name = readName(rest)
      if (!name) cannotRead(WHAT, line)
      const tail = readTail(name!.rest)
      if (tail.rest !== '' || tail.open !== undefined || tail.said !== undefined) cannotRead(WHAT, line)
      const alias = tail.alias
      const [shown, other] = alias ? (alias.form === 'quoted' && name!.form !== 'quoted' ? [alias.name, name!.name] : [name!.name, alias.name]) : [name!.name, undefined]
      if (keyword === 'clock') {
        left.count('clock', 'clocks', line.line)
        clocks.set(other ?? shown, { period: Number(timed?.[1] ?? 1), offset: Number(timed?.[2] ?? 0) })
        continue
      }
      if (keyword === 'analog') left.count('analog signal, drawn as a value lifeline', 'analog signals, drawn as value lifelines', line.line)
      const code = other ?? shown
      if (board.code(code)) throw new DiagramFormatError(`This lifeline is declared twice: ${shown}`, line.line)
      const element = board.add([code], { kind: 'box', name: shown }, line.line, { shown: [shown] }) as TimingElement
      if (keyword === 'concise' || keyword === 'analog' || keyword === 'rectangle') element.timeline = 'value'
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
    const moment = /^@(.+?)(?:\s+as\s+:(\w+))?$/.exec(text)
    if (moment) {
      const said = moment[1]!.trim()
      if (IS_TIME.test(said)) {
        now = time(said, line)
        context = undefined
        if (moment[2] !== undefined) anchors.set(moment[2], now)
      } else if (clocks.has(said) || moment[2] !== undefined) cannotRead(WHAT, line)
      else context = named(said, line)
      continue
    }
    const is = new RegExp(String.raw`^("[^"]+"|[\p{L}\p{N}_.$+]+)\s+is\s+(.+)$`, 'u').exec(text)
    if (is) {
      if (context && IS_TIME.test(is[1]!)) change(context, time(is[1]!, line), stateOf(is[2]!, line))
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
  // Drillgram's times start at 0: those before it move on, all by as much.
  if (earliest) {
    const by = -earliest.at
    for (const one of changes) one.at += by
    for (const one of messages) one.at = (one.at ?? 0) + by
    for (const one of constraints) {
      one.from += by
      if (one.to !== undefined) one.to += by
    }
    left.say('moved', `the times, moved on by ${by} so that none is before 0`, earliest.line)
  }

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
