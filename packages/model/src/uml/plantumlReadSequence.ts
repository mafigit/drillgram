import { DiagramFormatError } from '../diagram/model'
import type { BoxShape, Diagram, ElementKind } from '../diagram/model'
import { tidyUmlElement } from './model'
import type { CombinedFragment, InteractionFragment, InteractionOperator, Message, MessageKind } from './interaction'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, fillOf, readName, readTail } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { readNote } from './plantumlReadNotes'

// A PlantUML sequence diagram (plantuml.com/sequence-diagram) read for the import, true to its
// input, as the interaction of a UML sequence diagram (J107):
//
// - Each participant a lifeline, in the order declared or first used (`order` sorts them): an
//   `actor` a person; `boundary`, `control` and `entity` boxes of UML's class with that stereotype;
//   a `database`, `collections` and `queue` boxes of that shape; its colour and stereotypes kept.
// - A message by its arrow: `->` a synchronous call, `->>` and the open half arrows (`-\\`, `-//`)
//   an asynchronous message, a dashed one (`-->`) a reply; `<-` from right to left. A create after
//   `create` or with `**`, a destroy with `!!` or before `destroy`. `return` the reply to the call
//   the last activation began with, with none open the last message turned back.
// - `alt`, `opt`, `loop`, `par`, `break`, `critical` with their `else` combined fragments, the text
//   after each word its guard; `ref over` a ref over its lifelines. A `group` is no fragment of UML's:
//   what it holds is read, the group is left out.
// - A note as a sticky note, stuck on the lifeline it is beside or over alone.
//
// Left out and said: activations (Drillgram draws them from the messages), dividers, delays,
// spaces, participant boxes, groups, the colours of messages and fragments, messages from and to
// outside (`[->`, `->]`), the ends of a message Drillgram does not draw (`x`, `o`), destroy marks
// with no message before them. A message with no text is called "message".

const WHAT = 'sequence diagram'

/** What each keyword declares a participant as. */
const PARTICIPANTS: Record<string, { kind: ElementKind; shape?: BoxShape; stereotype?: string }> = {
  participant: { kind: 'box' },
  actor: { kind: 'person' },
  boundary: { kind: 'box', stereotype: 'boundary' },
  control: { kind: 'box', stereotype: 'control' },
  entity: { kind: 'box', stereotype: 'entity' },
  database: { kind: 'box', shape: 'cylinder' },
  collections: { kind: 'box', shape: 'processes' },
  queue: { kind: 'box', shape: 'queue' },
}

const DECLARATION = /^(create\s+)?(participant|actor|boundary|control|entity|database|collections|queue)\s+(.*)$/i

const NAME = String.raw`"[^"]+"|[\p{L}\p{N}_.$]+`
/**
 * A message: its ends (`[` and `]`, `?` outside; none written, outside too), its arrow (its style in
 * brackets may stand first, `<[#blue]-`), a slant (`->(10)`), the receiver's alias given on the line,
 * the marks of activation after it, its text.
 */
const MESSAGE = new RegExp(
  String.raw`^(?<from>${NAME}|\[|\?)?\s*(?<left>(?:(?<![\p{L}\p{N}_])[xo])?(?:<<|<|\/\/|\\\\|\/|\\)?)(?<body>-*\[[^\]]*\]-+|-+(?:\[[^\]]*\])?-*)(?<right>(?:>>|>|\/\/|\\\\|\/|\\)?(?:[xo](?![\p{L}\p{N}_]))?)(?:\((?<slant>\d+)\))?\s*(?<to>${NAME}|\]|\?)?(?:\s+as\s+(?<alias>${NAME}))?\s*(?<marks>(?:\s*(?:\+\+|--|\*\*|!!))*)\s*(?<colour>#\S+)?\s*(?::\s*(?<said>.*))?$`,
  'u',
)

/** The operators PlantUML has for a group, and UML's combined fragment each is. */
const OPERATORS: Record<string, Exclude<InteractionOperator, 'ref'> | 'group'> = {
  alt: 'alt',
  opt: 'opt',
  loop: 'loop',
  par: 'par',
  par2: 'par',
  break: 'break',
  critical: 'critical',
  group: 'group',
}

const GROUP = /^(alt|opt|loop|par2|par|break|critical|group)\b(#\S+)?(?:\s+(#\S+))?\s*(.*)$/i

type SequenceElement = ReadElement & { order?: number }

/** An open group: its fragment (none for a `group`), the list its next lines go into. */
interface OpenGroup {
  operator: string
  fragment?: CombinedFragment
  into: InteractionFragment[]
  line: PumlLine
}

/** A sequence diagram's lines read into a diagram with its interaction, with what was left out. */
export function readSequenceDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const lifelines: SequenceElement[] = []
  const root: InteractionFragment[] = []
  const open: OpenGroup[] = []
  const into = () => open.at(-1)?.into ?? root
  let messages = 0
  let fragments = 0
  let last: Message | undefined
  const creating = new Set<string>()
  const declaredBefore = new Set<SequenceElement>()
  const active: { lifeline: string; caller?: string }[] = []
  let autoactivate = false

  const lifeline = (name: string, line: number): SequenceElement => {
    const known = board.find(name) as SequenceElement | undefined
    if (known) return known
    const made = board.add([name], { kind: 'box', name }, line) as SequenceElement
    lifelines.push(made)
    return made
  }

  /** A lifeline named and given its alias on a message's line, found by that alias. */
  const aliased = (shown: string, code: string, line: number): SequenceElement => {
    const known = board.code(code) as SequenceElement | undefined
    if (known) return known
    const made = board.add([code], { kind: 'box', name: shown }, line, { shown: [shown] }) as SequenceElement
    lifelines.push(made)
    return made
  }

  const declare = (keyword: string, rest: string, line: PumlLine, at: number): { next: number; element: SequenceElement } => {
    const said = PARTICIPANTS[keyword.toLowerCase()]!
    let order: number | undefined
    const text = rest.replace(/\s+order\s+(-?\d+)\b/i, (_, n: string) => {
      order = Number(n)
      return ''
    })
    const name = readName(text)
    if (!name) cannotRead(WHAT, line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.open === '{' || tail.open === '{}' || tail.said !== undefined) cannotRead(WHAT, line)
    const alias = tail.alias
    const [shown, other] = alias ? (alias.form === 'quoted' && name!.form !== 'quoted' ? [alias.name, name!.name] : [name!.name, alias.name]) : [name!.name, undefined]
    const code = other ?? shown
    let element = board.code(code) as SequenceElement | undefined
    if (!element) {
      element = board.add([code], { kind: said.kind, name: shown }, line.line, { shown: [shown] }) as SequenceElement
      lifelines.push(element)
    }
    // Declared again (in a box, say), a participant stays what it was declared as first.
    const again = declaredBefore.has(element)
    declaredBefore.add(element)
    if (!again) {
      if (element.name !== shown) board.show(shown, element)
      element.name = shown
      element.kind = said.kind
      if (said.shape) element.shape = said.shape
      const stereotypes = [...(said.stereotype ? [said.stereotype] : []), ...tail.stereotypes]
      if (stereotypes.length > 0) element.uml = { metaclass: said.kind === 'person' ? 'Actor' : 'Class', stereotypes }
    }
    if (order !== undefined) element.order = order
    const { fill, styled } = fillOf(tail.colour)
    if (fill && (!again || element.fill === undefined)) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.spots > 0) left.count('stereotype spot', 'stereotype spots', line.line, tail.spots)
    if (tail.open === '[') {
      // A participant's text over lines, up to the `]` that closes it: its description.
      const body: string[] = []
      for (let next = at + 1; next < lines.length; next++) {
        if (lines[next]!.text === ']') {
          const description = body.join('\n').trim()
          if (description !== '') element!.description = description
          return { next, element: element! }
        }
        body.push(lines[next]!.text)
      }
      throw new DiagramFormatError(`The text of ${shown} is not closed with ]`, line.line)
    }
    return { next: at, element }
  }

  const send = (kind: MessageKind, from: string, to: string, said: string | undefined, line: number) => {
    // A message has words in Drillgram: one without is called "message", which is no loss to say.
    const text = said?.replace(/\\n/g, '\n').trim() || 'message'
    if (creating.has(to)) {
      creating.delete(to)
      kind = 'create'
    }
    const message: Message = { id: `m${++messages}`, kind, from, to, text }
    into().push(message)
    last = message
    return message
  }

  const activation = (line: number) => left.count('activation, drawn from the messages', 'activations, drawn from the messages', line)

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at]!
    let { text } = line
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      const target = !note.onLink && note.targets.length === 1 && note.position !== 'across' ? lifeline(note.targets[0]!, note.line) : undefined
      board.note(note.text, note.line, {
        ...(note.alias !== undefined && { alias: note.alias }),
        ...(note.colour && { colour: note.colour }),
        ...(target && target.shape !== 'stickyNote' && { attachedTo: target.id }),
      })
      continue
    }
    // A message sent at once with the one before (`& Till -> Bank`, teoz's way) is drawn after it.
    const parallel = /^&\s*/.exec(text)
    if (parallel) {
      left.count('message sent with the one before, drawn after it', 'messages sent with the one before, drawn after them', line.line)
      text = text.slice(parallel[0].length)
    }
    // A line that reads as a message is one, though its sender is named like a keyword (`Queue -> Till`).
    const message = MESSAGE.exec(text)?.groups
    // An arrow with a head at neither end is none of a sequence diagram's (`- Open`, `A - B`), as PlantUML has it.
    const isMessage = message !== undefined && (message.from !== undefined || message.to !== undefined) && (message.left !== '' || message.right !== '')
    const declared = isMessage ? null : DECLARATION.exec(text)
    if (declared) {
      const made = declare(declared[2]!, declared[3]!, line, at)
      at = made.next
      if (declared[1]) creating.add(made.element.id)
      continue
    }
    const create = /^create\s+(.+)$/i.exec(text)
    if (create) {
      const name = readName(create[1]!)
      if (!name || name.rest.trim() !== '') cannotRead(WHAT, line)
      creating.add(lifeline(name!.name, line.line).id)
      continue
    }
    if (/^==.*==$/.test(text)) {
      left.count('divider', 'dividers', line.line)
      continue
    }
    if (/^\.\.\..*$/.test(text)) {
      left.count('delay', 'delays', line.line)
      continue
    }
    if (/^\|\|(\||\d+\|\|)$/.test(text)) {
      left.count('space', 'spaces', line.line)
      continue
    }
    if (/^box\b/i.test(text)) {
      left.count('participant box', 'participant boxes', line.line)
      continue
    }
    if (/^end\s*box$/i.test(text)) continue
    const auto = /^autoactivate\s+(on|off)$/i.exec(text)
    if (auto) {
      autoactivate = auto[1]!.toLowerCase() === 'on'
      left.count('setting', 'settings', line.line)
      continue
    }
    const activate = /^(activate|deactivate|destroy)\s+(.+?)(?:\s+#\S+)?$/i.exec(text)
    if (activate) {
      const name = readName(activate[2]!)
      if (!name || name.rest.trim() !== '') cannotRead(WHAT, line)
      const target = lifeline(name!.name, line.line).id
      const word = activate[1]!.toLowerCase()
      if (word === 'activate') {
        activation(line.line)
        active.push({ lifeline: target, ...(last && last.to === target && { caller: last.from }) })
      } else if (word === 'deactivate') {
        const index = active.map((one) => one.lifeline).lastIndexOf(target)
        if (index >= 0) active.splice(index, 1)
      } else if (last && last.to === target && (last.kind === 'sync' || last.kind === 'async')) last.kind = 'destroy'
      else left.count('destroy mark', 'destroy marks', line.line)
      continue
    }
    const back = /^return\b\s*(.*)$/i.exec(text)
    if (back) {
      const top = active.pop()
      // With no activation open, the last message turned back, a reply too, as PlantUML draws it.
      const call = top?.caller !== undefined ? { from: top.lifeline, to: top.caller } : last ? { from: last.to, to: last.from } : undefined
      if (!call) throw new DiagramFormatError('Nowhere to return to: this return has no message before it', line.line)
      send('reply', call!.from, call!.to, back[1], line.line)
      continue
    }
    const ref = /^ref(?:#\S+)?\s+over\s+(.+?)(?:\s*:\s*(.*))?$/i.exec(text)
    if (ref) {
      const covers = ref[1]!.split(',').map((one) => readName(one.trim())).map((name) => {
        if (!name || name.rest.trim() !== '') cannotRead(WHAT, line)
        return lifeline(name!.name, line.line).id
      })
      let said = ref[2]
      if (said === undefined) {
        const body: string[] = []
        let next = at + 1
        for (; next < lines.length && !/^end\s*ref$/i.test(lines[next]!.text); next++) body.push(lines[next]!.text)
        if (next >= lines.length) throw new DiagramFormatError('This ref is not closed with end ref', line.line)
        said = body.join('\n')
        at = next
      }
      said = said.replace(/\\n/g, '\n').trim()
      if (said === '') throw new DiagramFormatError('This ref does not say what it refers to', line.line)
      into().push({ id: `f${++fragments}`, operator: 'ref', operands: [], text: said, covers })
      continue
    }
    const group = GROUP.exec(text)
    if (group) {
      const operator = OPERATORS[group[1]!.toLowerCase()]!
      if (group[2] || group[3]) left.count('colour of a combined fragment', 'colours of combined fragments', line.line)
      const guard = group[4]!.trim().replace(/^\[(.*)\]$/, '$1').trim()
      if (operator === 'group') {
        left.count('group', 'groups', line.line)
        open.push({ operator, into: into(), line })
        continue
      }
      const fragment: CombinedFragment = { id: `f${++fragments}`, operator, operands: [{ ...(guard !== '' && { guard }), fragments: [] }] }
      into().push(fragment)
      open.push({ operator: group[1]!.toLowerCase(), fragment, into: fragment.operands[0]!.fragments, line })
      continue
    }
    const otherwise = /^else\b\s*(.*)$/i.exec(text)
    if (otherwise) {
      const block = open.at(-1)
      // A group is no fragment of UML's: its branches are read on, the else left out with it.
      if (block?.operator === 'group') {
        left.count('branch of a group', 'branches of groups', line.line)
        continue
      }
      if (!block?.fragment) cannotRead(WHAT, line)
      const guard = otherwise[1]!.trim().replace(/^\[(.*)\]$/, '$1').trim()
      const operand = { ...(guard !== '' && { guard }), fragments: [] as InteractionFragment[] }
      block!.fragment!.operands.push(operand)
      block!.into = operand.fragments
      continue
    }
    if (/^end(?:\s*group)?$/i.test(text)) {
      if (!open.pop()) cannotRead(WHAT, line)
      continue
    }
    if (isMessage) {
      const { from = '[', to = ']', left: start, body, right: end, slant, alias, marks = '', colour, said } = message!
      if (slant !== undefined) left.count('slanted message, drawn straight', 'slanted messages, drawn straight', line.line)
      const dashes = body!.replace(/\[[^\]]*\]/, '')
      if (/\[[^\]]*#/.test(body!) || colour) left.count('message colour', 'message colours', line.line)
      const head = (mark: string) => mark.replace(/[xo]/g, '')
      const [before, after] = [head(start!), head(end!)]
      if (/[xo]/.test(start!) || /[xo]/.test(end!)) left.count('line end Drillgram does not draw', 'line ends Drillgram does not draw', line.line)
      const reversed = before !== '' && after === ''
      if (before !== '' && after !== '') left.count('arrow head at the sender of a message both ways', 'arrow heads at the senders of messages both ways', line.line)
      const [sender, receiver] = reversed ? [to!, from!] : [from!, to!]
      const outside = (end: string) => end === '[' || end === ']' || end === '?'
      if (outside(sender) || outside(receiver)) {
        if (!outside(sender)) lifeline(readName(sender)!.name, line.line)
        if (!outside(receiver)) (alias !== undefined ? aliased(readName(receiver)!.name, readName(alias)!.name, line.line) : lifeline(readName(receiver)!.name, line.line))
        if (outside(sender) && outside(receiver)) cannotRead(WHAT, line)
        if (outside(sender)) left.count('message from outside', 'messages from outside', line.line)
        else left.count('message to outside', 'messages to outside', line.line)
        continue
      }
      // The receiver may be named and given its alias on the line: `-> "Cash register" as Till`.
      const named = (end: string) => (alias !== undefined && end === to ? aliased(readName(end)!.name, readName(alias)!.name, line.line) : lifeline(readName(end)!.name, line.line))
      const a = named(sender).id
      const b = named(receiver).id
      const arrow = reversed ? before : after
      let kind: MessageKind = dashes.length >= 2 ? 'reply' : /^(<<|>>|\/\/|\\\\)$/.test(arrow) ? 'async' : 'sync'
      if (/\*\*/.test(marks)) kind = 'create'
      if (/!!/.test(marks)) kind = 'destroy'
      const sent = send(kind, a, b, said, line.line)
      if (/\+\+/.test(marks) || (autoactivate && sent.kind === 'sync')) {
        if (/\+\+/.test(marks)) activation(line.line)
        active.push({ lifeline: b, caller: a })
      }
      if (/--/.test(marks) || (autoactivate && sent.kind === 'reply')) {
        const index = active.map((one) => one.lifeline).lastIndexOf(a)
        if (index >= 0) active.splice(index, 1)
      }
      continue
    }
    cannotRead(WHAT, line)
  }
  const unclosed = open[0]
  if (unclosed) throw new DiagramFormatError(`This ${unclosed.operator} is not closed with end`, unclosed.line.line)
  if (lifelines.length === 0) throw new DiagramFormatError('This is no sequence diagram: it has no participant', source.start)

  const ordered = lifelines.map((element, index) => ({ element, index })).sort((a, b) => (a.element.order ?? 0) - (b.element.order ?? 0) || a.index - b.index)
  const elements = board.elements.map((element) => {
    const { line: _, order: _o, ...rest } = element as SequenceElement
    const uml = rest.uml && tidyUmlElement(rest.uml)
    if (rest.uml && !uml) delete rest.uml
    return uml ? { ...rest, uml } : rest
  })
  return {
    diagram: {
      level: 'context',
      elements,
      relationships: [],
      notation: 'umlSequence',
      interaction: { lifelines: ordered.map(({ element }) => ({ object: element.id })), fragments: root },
    },
    left,
  }
}
