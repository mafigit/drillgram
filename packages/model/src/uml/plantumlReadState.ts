import { DiagramFormatError } from '../diagram/model'
import type { BoxShape, Diagram, DiagramElement, Relationship } from '../diagram/model'
import { tidyUmlConnection, tidyUmlElement } from './model'
import type { UmlElement } from './model'
import { parseTransitionLabel, vertexShape } from './state'
import type { PseudostateKind } from './state'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, fillOf, plainText, readName, readTail } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { linkReader } from './plantumlReadLinks'
import { readNote } from './plantumlReadNotes'
import { tableOf } from '../own'

// A PlantUML state diagram (plantuml.com/state-diagram) read for the import, true to its input:
//
// - A state by `state Name`, `state "Long name" as Id`, or by a line to it; what follows its colon
//   (`state Idle : Waits`, `Idle : Waits`) its description, line by line.
// - A composite state's braces hold its states; `--` and `||` split it into regions, named
//   "Region 1", "Region 2" as PlantUML names none.
// - A composite state holds the names of its states, as PlantUML has them: `Oven.Cold` is the state
//   Cold of Oven, and two composites may each have a Cold so. A bare name is looked for in the
//   composite it is written in, then in each around it, then at the top, then as any state of that
//   name (PlantUML's `state Cold` in a second composite is the Cold already made); else it is new.
// - `[*]` an initial pseudostate where a line starts, a final state where one ends, one of each in
//   each region; `[H]` and `[H*]` a shallow and a deep history of the state they stand in, `Busy[H]`
//   of that state. A state's stereotype says a pseudostate: `<<choice>>`, `<<fork>>`, `<<join>>`,
//   `<<history>>`, `<<history*>>`, `<<entryPoint>>`, `<<exitPoint>>`, `<<start>>`, `<<end>>`.
// - A transition with its trigger, guard and effect (`submit [ok] / save()`), its colour and dashes.
// - A note as a sticky note, stuck on the state it is beside.
//
// Left out and said: the outline and text styles of states, stereotype spots, hidden lines, bold lines.

const WHAT = 'state diagram'

/** What a stereotype of a state says it is, beyond a state. */
const PSEUDOSTATE: Record<string, PseudostateKind | 'final'> = tableOf({
  choice: 'choice',
  fork: 'fork',
  join: 'join',
  history: 'shallowHistory',
  'history*': 'deepHistory',
  entrypoint: 'entryPoint',
  exitpoint: 'exitPoint',
  start: 'initial',
  end: 'final',
  terminate: 'terminate',
})

/** The outline of a box around states, by its keyword. */
const GROUP_SHAPE: Record<string, BoxShape | undefined> = { package: 'folder', folder: 'folder', node: 'cube', cloud: 'cloud', database: 'cylinder' }

/** The ends a transition joins: `[*]`, a history (`[H]`, `Busy[H*]`), a name in quotes or of its own. */
const END = String.raw`\[\*\]|\[H\*?\]|"[^"]+"|[\p{L}\p{N}_.$]+(?:\[H\*?\])?`

/** A state as it is read: the composite it stands in, and which of its regions. */
type StateElement = ReadElement & { region_?: number; said?: string[] }

/** A composite state's block as it is read: its regions so far. */
interface Composite {
  element: StateElement
  line: PumlLine
  region: number
}

/** A state diagram's lines read into a diagram, with what was left out. */
export function readStateDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const readLink = linkReader(END)
  const open: Composite[] = []
  /** How many regions each composite state has: more than one, they are named. */
  const regions = new Map<string, number>()
  /** The initial and final pseudostates of each region, and each composite's histories. */
  const made = new Map<string, StateElement>()

  /** Whether the text says a state or a pseudostate: only then is a frame around them one of a state diagram. */
  const statesSaid = lines.some(({ text }) => /^state\s/i.test(text) || text.includes('[*]'))
  const here = () => open.at(-1)
  const placed = () => {
    const block = here()
    return block ? { inside: block.element.id, region_: block.region } : {}
  }

  /** A code as a composite keeps it: the name itself at the top. */
  const key = (scope: string | undefined, name: string) => (scope === undefined ? name : `${scope}\u0000${name}`)
  /** The first state made of each name, wherever it stands: PlantUML's state of that name for a bare name found nowhere nearer. */
  const first = new Map<string, StateElement>()
  const holderOf = (element: StateElement) => (element.inside !== undefined ? (board.byIdOf(element.inside) as StateElement | undefined) : undefined)

  /** A name with the composite it is qualified by (`Oven.Cold`), when that composite is known. */
  const qualified = (code: string, declared: boolean): { scope: StateElement; name: string } | undefined => {
    const dot = code.lastIndexOf('.')
    if (dot <= 0 || dot === code.length - 1) return undefined
    const scope = find(code.slice(0, dot), declared)
    return scope ? { scope, name: code.slice(dot + 1) } : undefined
  }

  /** The state a code stands for, if it is made; a declaration finds it by its code only, a line by the name it shows too. */
  const find = (code: string, declared: boolean): StateElement | undefined => {
    const of = qualified(code, declared)
    if (of) return board.code(key(of.scope.id, of.name)) as StateElement | undefined
    for (let scope = here()?.element; scope; scope = holderOf(scope)) {
      const found = board.code(key(scope.id, code)) as StateElement | undefined
      if (found) return found
    }
    return (board.code(code) ?? first.get(code) ?? (declared ? undefined : board.shownBy(code))) as StateElement | undefined
  }

  /** What a state shows: the name written, without the composite that qualifies it. */
  const display = (code: string, shown: string) => (shown === code ? (qualified(code, true)?.name ?? shown) : shown)

  /** The state of a code, made where it is new, in the composite that qualifies it or else the one it is written in. */
  const state = (code: string, shown: string, line: number, declared = false): StateElement => {
    const known = find(code, declared)
    if (known) return known
    const of = qualified(code, declared)
    const name = of?.name ?? code
    const where = of && of.scope !== here()?.element ? { inside: of.scope.id, region_: 1 } : placed()
    const showing = of && shown === code ? name : shown
    const element = board.add([key(where.inside, name)], { kind: 'box', name: showing, uml: { metaclass: 'State' } }, line, { shown: [showing], idFrom: code }) as StateElement
    if (!first.has(name)) first.set(name, element)
    return Object.assign(element, where)
  }

  /** A pseudostate made by the file's marks (`[*]`, `[H]`), one of each where it stands. */
  const vertex = (key: string, name: string, uml: UmlElement, line: number, where: { inside?: string; region_?: number }): StateElement => {
    const known = made.get(key)
    if (known) return known
    const element = board.add([], { kind: 'box', name, uml, ...(vertexShape(uml) && { shape: vertexShape(uml) }) }, line) as StateElement
    Object.assign(element, where)
    made.set(key, element)
    return element
  }

  const history = (deep: boolean, of: StateElement | undefined, line: number) =>
    vertex(`${deep ? 'H*' : 'H'}:${of?.id ?? ''}`, deep ? 'Deep history' : 'History', { metaclass: 'Pseudostate', kind: deep ? 'deepHistory' : 'shallowHistory' }, line, of ? { inside: of.id, region_: 1 } : {})

  /** The state an end of a transition stands for: `[*]` the region's initial or final one. */
  const end = (written: string, start: boolean, line: number): StateElement => {
    const where = placed()
    const region = `${where.inside ?? ''}:${where.region_ ?? 0}`
    if (written === '[*]') {
      return start
        ? vertex(`initial:${region}`, 'Initial', { metaclass: 'Pseudostate', kind: 'initial' }, line, where)
        : vertex(`final:${region}`, 'Final', { metaclass: 'FinalState' }, line, where)
    }
    const own = /^\[(H\*?)\]$/.exec(written)
    if (own) return history(own[1] === 'H*', here()?.element, line)
    const of = /^(.*)\[(H\*?)\]$/.exec(written)
    if (of) return history(of[2] === 'H*', end(of[1]!, start, line), line)
    const name = written.replace(/^"(.*)"$/, '$1')
    return state(name, name, line)
  }

  const describe = (element: StateElement, said: string) => {
    if (said !== '') (element.said ??= []).push(said.replace(/\\n/g, '\n'))
  }

  const declare = (rest: string, line: PumlLine) => {
    const name = readName(rest)
    if (!name) cannotRead(WHAT, line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.open === '[' || tail.inline !== undefined) cannotRead(WHAT, line)
    const alias = tail.alias
    const [shown, other] = alias ? (alias.form === 'quoted' && name!.form !== 'quoted' ? [alias.name, name!.name] : [name!.name, alias.name]) : [name!.name, undefined]
    const element = state(other ?? shown, shown, line.line, true)
    const showing = display(other ?? shown, shown)
    if (element.name !== showing) board.show(showing, element)
    element.name = showing
    const stereotypes: string[] = []
    for (const stereotype of tail.stereotypes) {
      const kind = PSEUDOSTATE[stereotype.toLowerCase()]
      if (kind === 'final') element.uml = { metaclass: 'FinalState' }
      else if (kind !== undefined) element.uml = { metaclass: 'Pseudostate', kind }
      else stereotypes.push(stereotype)
    }
    if (stereotypes.length > 0) element.uml = { ...element.uml!, stereotypes }
    const shape = vertexShape(element.uml)
    if (shape) element.shape = shape
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.spots > 0) left.count('stereotype spot', 'stereotype spots', line.line, tail.spots)
    if (tail.said !== undefined) describe(element, tail.said)
    if (tail.open === '{') {
      open.push({ element, line, region: 1 })
      regions.set(element.id, Math.max(regions.get(element.id) ?? 1, 1))
    }
  }

  const transition = (from: StateElement, to: StateElement, said: string | undefined, line: number, more: Partial<Relationship>) => {
    // The markup comes off first: `//morning//` is a trigger in italics, no effect after a slash.
    const label = said !== undefined ? plainText(said) || said.trim() : undefined
    const uml = tidyUmlConnection({ metaclass: 'Transition', ...(label ? parseTransitionLabel(label) : {}) })
    board.relationships.push({ from: from.id, to: to.id, ...(label && { label }), ...more, ...(uml && { uml }), at: line })
  }

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    const { text } = line
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      const target = !note.onLink && note.targets.length === 1 ? end(note.targets[0]!, false, note.line) : undefined
      const inside = target ? target.inside : here()?.element.id
      board.note(note.text, note.line, {
        ...(note.alias !== undefined && { alias: note.alias }),
        ...(note.colour && { colour: note.colour }),
        ...(target && target.shape !== 'stickyNote' && { attachedTo: target.id }),
        ...(inside !== undefined && { inside }),
      })
      continue
    }
    if (text === '}') {
      if (!open.pop()) throw new DiagramFormatError('Unexpected }', line.line)
      continue
    }
    if (/^(-{2,}|\|{2,})$/.test(text)) {
      const block = here()
      if (!block) cannotRead(WHAT, line)
      block!.region++
      regions.set(block!.element.id, Math.max(regions.get(block!.element.id) ?? 1, block!.region))
      continue
    }
    // A frame, a package or the like around states: a box that holds them, no state.
    const group = statesSaid ? /^(frame|rectangle|card|package|folder|node|cloud|database)\s+(.*?)\s*\{$/i.exec(text) : null
    if (group) {
      const name = readName(group[2]!)
      const tail = name && readTail(name.rest)
      if (!name || !tail || tail.rest !== '' || tail.open !== undefined) cannotRead(WHAT, line)
      const alias = tail!.alias
      const [shown, code] = alias ? (alias.form === 'quoted' && name!.form !== 'quoted' ? [alias.name, name!.name] : [name!.name, alias.name]) : [name!.name, name!.name]
      const shape = GROUP_SHAPE[group[1]!.toLowerCase()]
      const element = board.add([code], { kind: 'box', name: shown, ...(shape && { shape }) }, line.line, { shown: [shown] }) as StateElement
      Object.assign(element, placed())
      const { fill } = fillOf(tail!.colour)
      if (fill) element.fill = fill
      if (tail!.stereotypes.length > 0) left.count('stereotype of a box that is no UML element', 'stereotypes of boxes that are no UML element', line.line, tail!.stereotypes.length)
      open.push({ element, line, region: 1 })
      continue
    }
    // A line is read before the keyword: a state may be named like it (`State --> Open`).
    const read = readLink(text)
    const declared = read ? null : /^state\s+(.*)$/i.exec(text)
    if (declared) {
      declare(declared[1]!, line)
      continue
    }
    if (read) {
      if (read.style.hidden) {
        // A hidden line only helps the layout; the states it joins are made all the same.
        end(read.head === '<' ? read.to : read.from, true, line.line)
        end(read.head === '<' ? read.from : read.to, false, line.line)
        left.count('hidden link', 'hidden links', line.line)
        continue
      }
      if (read.style.bold) left.count('bold line', 'bold lines', line.line)
      if (read.qualifiers > 0) cannotRead(WHAT, line)
      if (read.middle !== '' || !/^(|<)$/.test(read.head) || !/^(|>)$/.test(read.tail) || (read.head !== '' && read.tail !== '')) cannotRead(WHAT, line)
      const back = read.head === '<'
      const from = end(back ? read.to : read.from, true, line.line)
      const to = end(back ? read.from : read.to, false, line.line)
      const { colour, line: style } = read.style
      transition(from, to, read.said, line.line, { ...(colour && { colour }), ...((style ?? (read.dotted ? 'dashed' : undefined)) && { line: style ?? 'dashed' }) })
      continue
    }
    const described = /^("[^"]+"|[\p{L}\p{N}_.$]+)\s*:\s*(.*)$/u.exec(text)
    if (described) {
      const name = described[1]!.replace(/^"(.*)"$/, '$1')
      describe(state(name, name, line.line), described[2]!.trim())
      continue
    }
    cannotRead(WHAT, line)
  }
  const unclosed = open[0]
  if (unclosed) throw new DiagramFormatError(`The state ${unclosed.element.name} is not closed with }`, unclosed.line.line)

  const elements: DiagramElement[] = (board.elements as StateElement[]).map((element) => {
    const { line: _, region_, said, ...rest } = element
    const named = rest.inside !== undefined && (regions.get(rest.inside) ?? 1) > 1
    const uml = rest.uml && tidyUmlElement(rest.uml)
    return {
      ...rest,
      ...(said && said.length > 0 && { description: said.join('\n') }),
      ...(named && { region: `Region ${region_ ?? 1}` }),
      ...(uml ? { uml } : {}),
    }
  })
  return { diagram: { level: 'context', elements, relationships: board.lines(), notation: 'umlState' }, left }
}
