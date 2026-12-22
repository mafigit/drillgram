import { DiagramFormatError } from '../diagram/model'
import type { BoxShape, Diagram, DiagramElement, ElementKind, Relationship } from '../diagram/model'
import { CLASSIFIER_KEYWORD, tidyMultiplicity, tidyUmlConnection, tidyUmlElement } from './model'
import { isOperationText, parseAttribute, parseOperation } from './members'
import type { UmlConnection, UmlElement, UmlEnd, UmlMetaclass } from './model'
import type { PumlLine, PumlText, Tally } from './plantumlReadLines'
import { Board, cannotRead, endOf, fillOf, labelOf, readName, readTail } from './plantumlReadParts'
import type { ReadElement } from './plantumlReadParts'
import { LINE_KEYWORD, labelWithKeyword, linkReader } from './plantumlReadLinks'
import type { ReadLink } from './plantumlReadLinks'
import { readNote } from './plantumlReadNotes'
import { tableOf } from '../own'

// PlantUML's use case, component and deployment diagrams (plantuml.com/use-case-diagram,
// /component-diagram, /deployment-diagram), which PlantUML reads as one kind, its "description
// diagram", read for the import, true to its input:
//
// - Each element by its keyword or its brackets: an `actor` (`:User:`) a person and UML's actor, a
//   `usecase` (`(Pay)`) a use case, a `component` (`[Web]`) a component, an `interface` (`() IOrders`)
//   an interface, a `port` on the component around it, a `node` a node (with «executionEnvironment»
//   an execution environment), an `artifact` an artifact, a `package` a package; `boundary`,
//   `control` and `entity` as classes with that stereotype. The other shapes PlantUML draws (`cloud`,
//   `database`, `queue`, `file`, `folder`, `frame`, `rectangle`, …) are boxes of that shape. What one
//   holds in its braces is inside it; a rectangle in a component is a part (`engine : Engine [2]`).
//   A name used on a line before any declaration is an actor where the diagram has use cases, an
//   interface where it has components, else a box (as PlantUML makes it).
// - An interface joined to a component or a port by a plain line is one it provides, by a socket
//   (`--(`) or an arrow to a lollipop one it requires; a lollipop that is no more than that is no box.
// - A line by its ends and keyword: a ball and socket (`-0)-`) an assembly connector from the one
//   that requires to the one that provides, «delegate» a delegation, a line to a port or a part a
//   connector, between two nodes a communication path, a triangle a generalization, «include» and
//   «extend» (or the words alone) what UML calls them, «deploy» a deployment, «manifest» a
//   manifestation, a dotted arrow a dependency, any other line between UML elements an association
//   (an arrow its navigable end); a line to a plain box no UML line. Colours and dashes are kept.
// - A note as a sticky note, stuck on what it is beside; a description over lines (`[ … ]`) as the
//   box's description.
//
// Left out and said: stereotypes of boxes that are no UML element, the outline and text styles of
// boxes, hidden links, bold lines, the ends of a line Drillgram does not draw.

const WHAT = 'use case, component or deployment diagram'

/** What each keyword declares: its kind, its shape, its metaclass, a stereotype it says. */
const KEYWORDS: Record<string, { kind?: ElementKind; shape?: BoxShape; metaclass?: UmlMetaclass; stereotype?: string }> = tableOf({
  actor: { kind: 'person', metaclass: 'Actor' },
  'actor/': { kind: 'person', metaclass: 'Actor' },
  person: { kind: 'person' },
  usecase: { shape: 'circle', metaclass: 'UseCase' },
  'usecase/': { shape: 'circle', metaclass: 'UseCase' },
  component: { metaclass: 'Component' },
  interface: { metaclass: 'Interface' },
  port: { metaclass: 'Port' },
  portin: { metaclass: 'Port' },
  portout: { metaclass: 'Port' },
  node: { kind: 'deploymentNode', shape: 'cube', metaclass: 'Node' },
  artifact: { metaclass: 'Artifact' },
  package: { shape: 'folder', metaclass: 'Package' },
  // A class among the boxes, where the diagram allows mixing (`allowmixing`).
  class: { metaclass: 'Class' },
  'abstract class': { metaclass: 'Class' },
  enum: { metaclass: 'Enumeration' },
  boundary: { metaclass: 'Class', stereotype: 'boundary' },
  control: { metaclass: 'Class', stereotype: 'control' },
  entity: { metaclass: 'Class', stereotype: 'entity' },
  folder: { shape: 'folder' },
  cloud: { shape: 'cloud' },
  database: { shape: 'cylinder' },
  storage: { shape: 'stadium' },
  queue: { shape: 'queue' },
  file: { shape: 'document' },
  card: { shape: 'card' },
  hexagon: { shape: 'hexagon' },
  collections: { shape: 'processes' },
  circle: { shape: 'circle' },
  label: { shape: 'text' },
  rectangle: {},
  frame: {},
  agent: {},
  stack: {},
  action: {},
  process: {},
})

const DECLARATION = new RegExp(`^(${Object.keys(KEYWORDS).sort((a, b) => b.length - a.length).map((word) => word.replace('/', '\\/')).join('|')})\\s+(.*)$`, 'i')

/** A declaration by its brackets alone: `[Web]`, `(Pay)`, `:User:`, `() IOrders`. */
const BRACKETED = /^(\[[^\]]+\]|\((?!\))[^()]+\)|:[^:\s][^:]*:|\(\)\s*.+)(.*)$/

/** The ends a line joins: a lollipop (`() Audit`), a name in quotes, in the brackets of a component, a use case or an actor, or a name of its own. */
const END = String.raw`\(\)\s*(?:"[^"]+"|[\p{L}\p{N}_.$]+)|"[^"]+"|\[[^\]]+\]|\((?!\))[^()]+\)|:[^:\s][^:]*:|[\p{L}\p{N}_.$][\p{L}\p{N}_.$]*`

/** A name with its type and multiplicity, as a part or a port says them: `engine : Engine [2]`. */
function typedOf(name: string): { name: string; type?: string; multiplicity?: string } {
  const typed = /^(.*?)\s*:\s*([^[\]]*?)\s*(?:\[([^\]]+)\])?$/.exec(name)
  if (!typed || typed[1]!.trim() === '') return { name }
  const multiplicity = typed[3] !== undefined ? tidyMultiplicity(typed[3]) : undefined
  return { name: typed[1]!.trim(), ...(typed[2]!.trim() !== '' && { type: typed[2]!.trim() }), ...(multiplicity !== undefined && { multiplicity }) }
}

type DescriptionElement = ReadElement & {
  /** An interface drawn as a lollipop (`() IOrders`, or made by a line): no box when it is only that. */
  lollipop?: true
  /** Made by a line before any declaration: what it is is said at the end. */
  pending?: true
  /** The stereotypes a name was given alone (`Baker << Human >>`) before it is known what it is. */
  given?: string[]
  provided?: string[]
  required?: string[]
}

/** A use case, component or deployment diagram's lines read into a diagram, with what was left out. */
export function readDescriptionDiagram(source: PumlText): { diagram: Diagram; left: Tally } {
  const board = new Board()
  const { left } = board
  const lines = source.lines
  const readLink = linkReader(END)
  const open: { element: DescriptionElement; line: PumlLine }[] = []
  const links: { read: ReadLink; from: DescriptionElement; to: DescriptionElement; line: number }[] = []
  const holder = (): DescriptionElement | undefined => open.at(-1)?.element
  let unnamedBoxes = 0

  /** The box a name of a line's end stands for, made as its brackets say where it is new. */
  const ensure = (written: string, line: number): DescriptionElement => {
    // An interface written as a lollipop at the end of a line: `() "Payments" --> [Till]`.
    const lollipop = /^\(\)\s*(.*)$/.exec(written)
    if (lollipop) {
      const named = lollipop[1]!.replace(/^"(.*)"$/, '$1')
      const known = board.find(named) as DescriptionElement | undefined
      if (known) return known
      const inside = holder()?.id
      return Object.assign(board.add([named], { kind: 'box', name: named, uml: { metaclass: 'Interface' }, ...(inside !== undefined && { inside }) }, line), { lollipop: true as const }) as DescriptionElement
    }
    const name = readName(written)
    const said = name && name.rest.trim() === '' ? name : { name: written, form: 'plain' as const }
    const known = board.find(said.name) as DescriptionElement | undefined
    if (known) return known
    const inside = holder()?.id
    const made = (kind: Partial<DiagramElement>, more: Partial<DescriptionElement> = {}) =>
      Object.assign(board.add([said.name], { kind: 'box', name: said.name, ...kind, ...(inside !== undefined && { inside }) }, line), more) as DescriptionElement
    if (said.form === 'component') return made({ uml: { metaclass: 'Component' } })
    if (said.form === 'usecase') return made({ shape: 'circle', uml: { metaclass: 'UseCase' } })
    if (said.form === 'actor') return made({ kind: 'person', uml: { metaclass: 'Actor' } })
    return made({}, { pending: true })
  }

  /** What a declaration shows, and the code the file refers to it by. */
  const namesOf = (name: { name: string; form: string }, alias: { name: string; form: string } | undefined) => {
    if (!alias) return { shown: name.name, code: name.name }
    const [shown, code] = alias.form === 'quoted' && name.form !== 'quoted' ? [alias.name, name.name] : [name.name, alias.name]
    return { shown, code }
  }

  const business = (line: number) => left.count('business actor or use case, drawn as a plain one', 'business actors and use cases, drawn as plain ones', line)

  const declare = (keyword: string, rest: string, line: PumlLine, at: number): number => {
    const said = keyword === '()' ? { metaclass: 'Interface' as const } : KEYWORDS[keyword.toLowerCase().replace(/\s+/g, ' ')]!
    if (keyword.endsWith('/')) business(line.line)
    const name = readName(rest)
    if (!name) cannotRead(WHAT, line)
    // A business actor or use case (`:Clerk:/`, `(Restock)/`) is drawn as a plain one.
    if (name!.rest.startsWith('/') && name!.form !== 'plain' && name!.form !== 'quoted') {
      name!.rest = name!.rest.slice(1)
      business(line.line)
    }
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.said !== undefined || tail.inline !== undefined) cannotRead(WHAT, line)
    const { shown, code } = namesOf(name!, tail.alias)
    const around = holder()
    let metaclass = said.metaclass
    const stereotypes = said.stereotype ? [said.stereotype] : []
    for (const stereotype of tail.stereotypes) {
      const word = stereotype.toLowerCase()
      if (metaclass === 'Node' && word === 'executionenvironment') metaclass = 'ExecutionEnvironment'
      else if (metaclass === undefined && word === 'port') metaclass = 'Port'
      else if (metaclass !== undefined && word === CLASSIFIER_KEYWORD[metaclass]?.toLowerCase()) continue
      else stereotypes.push(stereotype)
    }
    // A rectangle in a component, or in a part, is a part of it.
    if (keyword.toLowerCase() === 'rectangle' && metaclass === undefined && (around?.uml?.metaclass === 'Component' || around?.uml?.metaclass === 'Property')) metaclass = 'Property'
    const typed = metaclass === 'Port' || metaclass === 'Property' ? typedOf(shown) : { name: shown }
    // What a block around it is called is the block's: a thing of that name inside it is another thing.
    let element = board.code(code) as DescriptionElement | undefined
    if (element && open.some((block) => block.element === element)) element = undefined
    if (!element) element = board.add([code], { kind: 'box', name: typed.name }, line.line, { shown: [shown, typed.name] }) as DescriptionElement
    else if (element.name !== typed.name) board.show(typed.name, element)
    delete element.pending
    element.name = typed.name
    element.kind = said.kind ?? 'box'
    if (said.shape) element.shape = said.shape
    else delete element.shape
    if (metaclass === 'Port' && around) board.stick(element, around, line.line)
    else {
      // A port the file goes on to call another thing is that thing, in the box the port was on.
      const on = metaclass === undefined || metaclass === 'Port' ? undefined : element.attachedTo
      if (on !== undefined) {
        delete element.attachedTo
        board.place(element, on, line.line)
      }
      board.place(element, around?.id, line.line)
    }
    if (metaclass !== undefined) {
      const given = element.given ?? []
      delete element.given
      if (given.length > 0) stereotypes.push(...given.filter((one) => !stereotypes.includes(one)))
      element.uml = {
        metaclass,
        ...(stereotypes.length > 0 && { stereotypes }),
        ...(typed.type !== undefined && { type: typed.type }),
        ...(typed.multiplicity !== undefined && { multiplicity: typed.multiplicity }),
      }
    } else if (stereotypes.length > 0) left.count('stereotype of a box that is no UML element', 'stereotypes of boxes that are no UML element', line.line, stereotypes.length)
    if (keyword === '()') element.lollipop = true
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    if (tail.spots > 0) left.count('stereotype spot', 'stereotype spots', line.line, tail.spots)
    if (tail.open === '{' && (metaclass === 'Class' || metaclass === 'Enumeration')) return members(element, at, line)
    if (tail.open === '{') open.push({ element, line })
    if (tail.open === '[') {
      // A description over lines, up to the `]` that closes it.
      const body: string[] = []
      for (let next = at + 1; next < lines.length; next++) {
        if (lines[next]!.text === ']') {
          const description = body.join('\n').trim()
          if (description !== '') element.description = description
          return next
        }
        body.push(lines[next]!.text)
      }
      throw new DiagramFormatError(`The description of ${element.name} is not closed with ]`, line.line)
    }
    return at
  }

  /** A class's members in its braces, up to the `}` that closes them; the index of that line. */
  const members = (element: DescriptionElement, at: number, line: PumlLine): number => {
    const uml = element.uml!
    for (let next = at + 1; next < lines.length; next++) {
      const said = lines[next]!.text
      if (said === '}') return next
      if (/^(--|\.\.|==|__)/.test(said)) continue
      if (uml.metaclass === 'Enumeration') uml.literals = [...(uml.literals ?? []), said.replace(/\s*[,;]$/, '')]
      else if (isOperationText(said)) uml.operations = [...(uml.operations ?? []), parseOperation(said) ?? parseOperation(said, { mermaid: true }) ?? { name: said }]
      else uml.attributes = [...(uml.attributes ?? []), parseAttribute(said) ?? parseAttribute(said, { mermaid: true }) ?? { name: said }]
    }
    throw new DiagramFormatError(`The body of ${element.name} is not closed with }`, line.line)
  }

  /** A name declared without a keyword: by its alias alone (`"Bakery owner" as Owner`) or given a stereotype (`Baker << Human >>`). */
  const declareBare = (text: string, line: PumlLine, at: number): number => {
    const name = readName(text)
    if (!name) cannotRead(WHAT, line)
    const tail = readTail(name!.rest)
    if (tail.rest !== '' || tail.said !== undefined || tail.inline !== undefined || tail.open !== undefined) cannotRead(WHAT, line)
    // Brackets on the name or its alias say what it is: `"Bake bread" as (Bake)` is a use case.
    const bracketed = [tail.alias?.form, name!.form].find((form) => form === 'component' || form === 'usecase' || form === 'actor')
    if (bracketed) return declare(bracketed, text, line, at)
    const { shown, code } = namesOf(name!, tail.alias)
    let element = board.code(code) as DescriptionElement | undefined
    if (!element) {
      const inside = holder()?.id
      element = Object.assign(board.add([code], { kind: 'box', name: shown, ...(inside !== undefined && { inside }) }, line.line, { shown: [shown] }), { pending: true as const }) as DescriptionElement
    } else if (tail.alias) {
      element.name = shown
      board.show(shown, element)
    }
    if (tail.stereotypes.length > 0) {
      if (element.uml) element.uml = { ...element.uml, stereotypes: [...(element.uml.stereotypes ?? []), ...tail.stereotypes] }
      else element.given = [...(element.given ?? []), ...tail.stereotypes]
    }
    const { fill, styled } = fillOf(tail.colour)
    if (fill) element.fill = fill
    if (styled) left.count('box outline or text style', 'box outline and text styles', line.line)
    return at
  }

  for (let at = 0; at < lines.length; at++) {
    let line = lines[at]!
    // A name in quotes may run over lines: `usecase UC1 as "Bake the` and `bread at night"`.
    if (DECLARATION.test(line.text) && (line.text.match(/"/g) ?? []).length % 2 === 1) {
      let joined = line.text
      let next = at + 1
      for (; next < lines.length && (joined.match(/"/g) ?? []).length % 2 === 1; next++) joined = `${joined} ${lines[next]!.text}`
      if ((joined.match(/"/g) ?? []).length % 2 === 0) {
        line = { text: joined, line: line.line }
        at = next - 1
      }
    }
    const { text } = line
    const noted = readNote(lines, at)
    if (noted) {
      at = noted.next - 1
      const { note } = noted
      const target = !note.onLink && note.targets.length === 1 ? ensure(note.targets[0]!, note.line) : undefined
      const inside = target ? board.around(target) : holder()?.id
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
    // A line is read before the keywords: a thing may be named like one (`Stack --> [Till]`).
    const read = readLink(text)
    if (read) {
      links.push({ read, from: ensure(read.from, line.line), to: ensure(read.to, line.line), line: line.line })
      continue
    }
    // A box with no name (`cloud {`) is named by its keyword.
    const unnamed = /^([a-z]+)\s*\{$/i.exec(text)
    if (unnamed && KEYWORDS[unnamed[1]!.toLowerCase()] !== undefined) {
      left.count('box without a name, named by its keyword', 'boxes without a name, named by their keyword', line.line)
      at = declare(unnamed[1]!, `"${unnamed[1]!.toLowerCase()}" as $unnamed${++unnamedBoxes} {`, line, at)
      continue
    }
    const declared = DECLARATION.exec(text)
    if (declared) {
      at = declare(declared[1]!, declared[2]!, line, at)
      continue
    }
    const bracketed = BRACKETED.exec(text)
    if (bracketed) {
      if (bracketed[1]!.startsWith('()')) at = declare('()', text.slice(2).trim(), line, at)
      else {
        const form = bracketed[1]!.startsWith('[') ? 'component' : bracketed[1]!.startsWith('(') ? 'usecase' : 'actor'
        at = declare(form, text, line, at)
      }
      continue
    }
    if (/^("[^"]+"|[\p{L}\p{N}_.$]+)\s*(?:as\s|<<|#)/u.test(text)) {
      at = declareBare(text, line, at)
      continue
    }
    cannotRead(WHAT, line)
  }
  const unclosed = open[0]
  if (unclosed) throw new DiagramFormatError(`The block of ${unclosed.element.name} is not closed with }`, unclosed.line.line)

  // What a name made by a line is, as PlantUML says: an actor among use cases, an interface among components.
  const elements = board.elements as DescriptionElement[]
  const has = (...metaclasses: string[]) => elements.some((element) => !element.pending && metaclasses.includes(element.uml?.metaclass ?? ''))
  const useCases = has('UseCase')
  const components = has('Component', 'Port', 'Interface')
  for (const element of elements.filter((one) => one.pending)) {
    delete element.pending
    const stereotypes = element.given
    delete element.given
    if (useCases) Object.assign(element, { kind: 'person', uml: { metaclass: 'Actor', ...(stereotypes && { stereotypes }) } })
    else if (components) Object.assign(element, { uml: { metaclass: 'Interface', ...(stereotypes && { stereotypes }) }, lollipop: true })
    else if (stereotypes) left.count('stereotype of a box that is no UML element', 'stereotypes of boxes that are no UML element', element.line, stereotypes.length)
  }

  const relate = (from: DescriptionElement, to: DescriptionElement, uml: UmlConnection | undefined, line: number, more: Partial<Relationship> = {}) => {
    const tidy = uml && tidyUmlConnection(uml)
    board.relationships.push({ from: from.id, to: to.id, ...more, ...(tidy && { uml: tidy }), at: line })
  }
  /**
   * A line that is no UML line, from its tail to its arrow. Drillgram draws such a line with an
   * arrow at its end: one with none, or with one at each end, is said; so is a mark it does not draw.
   */
  const plain = (read: ReadLink, from: DescriptionElement, to: DescriptionElement, line: number, more: Partial<Relationship>) => {
    const [back, ahead] = [/^(<|<<)$/.test(read.head), /^(>|>>)$/.test(read.tail)]
    if (!back && !ahead) left.count('line without an arrow head, drawn with one', 'lines without arrow heads, drawn with one', line)
    if (back && ahead) left.count('line with arrow heads at both ends, drawn with one', 'lines with arrow heads at both ends, drawn with one', line)
    const marks = [read.head, read.tail].filter((mark) => mark !== '' && !/^(<|<<|>|>>)$/.test(mark)).length
    if (marks > 0) left.count('line end Drillgram does not draw', 'line ends Drillgram does not draw', line, marks)
    const [a, b] = back && !ahead ? [to, from] : [from, to]
    relate(a, b, undefined, line, more)
  }
  const offers = (element: DescriptionElement) => ['Class', 'Component', 'Port'].includes(element.uml?.metaclass ?? '')
  const isInterface = (element: DescriptionElement) => element.uml?.metaclass === 'Interface'
  const isNode = (element: DescriptionElement) => element.uml?.metaclass === 'Node' || element.uml?.metaclass === 'ExecutionEnvironment'
  const isPart = (element: DescriptionElement) => element.uml?.metaclass === 'Port' || element.uml?.metaclass === 'Property'
  /** The interfaces named on what provides or requires them. */
  const offered = new Set<string>()

  for (const { read, from, to, line } of links) {
    if (read.style.hidden) {
      left.count('hidden link', 'hidden links', line)
      continue
    }
    const note = (one: DescriptionElement) => one.shape === 'stickyNote'
    if (note(from) || note(to)) {
      const [sticky, other] = note(from) ? [from, to] : [to, from]
      if (sticky.attachedTo === undefined && !note(other)) sticky.attachedTo = other.id
      else relate(from, to, undefined, line, { line: 'dashed' })
      continue
    }
    const { keyword, label, technology } = labelOf(read.said)
    const { colour, line: style, bold } = read.style
    if (bold) left.count('bold line', 'bold lines', line)
    if (read.qualifiers > 0) left.count('qualifier of an association end', 'qualifiers of association ends', line, read.qualifiers)
    const more: Partial<Relationship> = { ...(technology && { technology }), ...(colour && { colour }) }
    const words = labelWithKeyword(keyword, label)
    const labelled = { ...more, ...(words && { label: words }) }
    const styled = { ...labelled, ...(style && { line: style }) }

    // An interface a component or a port provides or requires, by a lollipop or a socket.
    if (keyword === undefined && label === undefined && (isInterface(from) !== isInterface(to))) {
      const [contract, owner] = isInterface(to) ? [to, from] : [from, to]
      const toward = contract === to
      const socket = toward ? read.tail === '(' || read.head === ')' : read.head === ')' || read.tail === '('
      const arrow = toward ? read.tail === '>' && read.head === '' : read.head === '<' && read.tail === ''
      const plain = read.head === '' && read.tail === '' && read.middle === '' && !read.dotted
      if (offers(owner) && (socket || plain || (arrow && contract.lollipop))) {
        const which = plain ? 'provided' : 'required'
        owner[which] = [...(owner[which] ?? []), contract.name]
        offered.add(contract.id)
        continue
      }
    }
    // A ball and socket: an assembly, from the one that requires to the one that provides.
    if (/0/.test(read.middle) && /[()]/.test(read.middle)) {
      const [requirer, provider] = read.middle === '0)' ? [to, from] : [from, to]
      relate(requirer, provider, { metaclass: 'Connector', kind: 'assembly' }, line, styled)
      continue
    }
    if (read.middle !== '') left.count('line end Drillgram does not draw', 'line ends Drillgram does not draw', line)
    const swap = read.head !== '' && read.tail === '' && /^(<|<<|<\||\^)$/.test(read.head)
    const [source, target] = swap ? [to, from] : [from, to]
    const bare = keyword === undefined && read.dotted && source.uml?.metaclass === 'UseCase' && target.uml?.metaclass === 'UseCase' ? /^(include|extends?)\b\s*(.*)$/i.exec(label ?? '') : null
    const known = keyword !== undefined ? LINE_KEYWORD[keyword.toLowerCase()] : bare ? LINE_KEYWORD[bare[1]!.toLowerCase()] : undefined
    if (known) {
      const rest = bare ? bare[2]!.trim() || undefined : label
      const extension = known.metaclass === 'Extend' ? /^\(([^)]*)\)\s*(.*)$/.exec(rest ?? '') : undefined
      const said = extension ? extension[2]!.trim() : rest
      relate(source, target, { ...known, ...(extension && extension[1]!.trim() && { extensionPoint: extension[1]!.trim() }) }, line, { ...more, ...(said && { label: said }), ...(style && style !== 'dashed' && { line: style }) })
      continue
    }
    if (/^(<\||\^)$/.test(read.head) || /^(\|>|\^)$/.test(read.tail)) {
      relate(source, target, { metaclass: read.dotted ? 'Realization' : 'Generalization' }, line, styled)
      continue
    }
    const arrow = /^(<|<<)$/.test(read.head) || /^(>|>>)$/.test(read.tail)
    if (read.dotted) {
      if (arrow) relate(source, target, { metaclass: 'Dependency' }, line, { ...labelled, ...(style && style !== 'dashed' && { line: style }) })
      else plain(read, from, to, line, { ...labelled, line: style ?? 'dashed' })
      continue
    }
    if (!from.uml || !to.uml || from.uml.metaclass === 'Package' || to.uml.metaclass === 'Package') {
      plain(read, from, to, line, styled)
      continue
    }
    const ends = (fromEnd: UmlEnd, toEnd: UmlEnd) => ({ ...(Object.keys(fromEnd).length > 0 && { source: fromEnd }), ...(Object.keys(toEnd).length > 0 && { target: toEnd }) })
    if (isNode(from) && isNode(to)) {
      relate(from, to, { metaclass: 'CommunicationPath', ...ends(endOf(read.fromEnd), endOf(read.toEnd)) }, line, styled)
      continue
    }
    if (isPart(from) || isPart(to)) {
      relate(from, to, { metaclass: 'Connector', ...ends(endOf(read.fromEnd), endOf(read.toEnd)) }, line, styled)
      continue
    }
    const marks = (mark: string, said: string | undefined): UmlEnd => {
      const end = endOf(said)
      if (mark === '*') end.aggregation = 'composite'
      else if (mark === 'o') end.aggregation = 'shared'
      else if (mark === '<' || mark === '>') end.navigable = true
      else if (mark === 'x') end.navigable = false
      else if (mark !== '') left.count('line end Drillgram does not draw', 'line ends Drillgram does not draw', line)
      return end
    }
    relate(from, to, { metaclass: 'Association', ...ends(marks(read.head, read.fromEnd), marks(read.tail, read.toEnd)) }, line, styled)
  }

  // A lollipop that is only a lollipop is no box: the interface is named on what provides or requires
  // it. One named on nothing and joined to nothing stays a box, or it would be lost.
  const used = new Set([...board.relationships.flatMap((relationship) => [relationship.from, relationship.to]), ...elements.flatMap((element) => [element.attachedTo, element.inside])])
  const kept = elements.filter((element) => !(element.lollipop && offered.has(element.id) && !used.has(element.id)))
  const boxes: DiagramElement[] = kept.map((element) => {
    const { line: _, lollipop: _l, pending: _p, given: _g, provided, required, ...rest } = element
    if (!rest.uml) return rest
    const uml = tidyUmlElement({ ...rest.uml, ...(provided && { provided }), ...(required && { required }) } as UmlElement)
    return { ...rest, ...(uml && { uml }) }
  })
  const metaclasses = new Set(boxes.map((element) => element.uml?.metaclass))
  const any = (...names: string[]) => names.some((name) => metaclasses.has(name as UmlMetaclass))
  // Nodes around components are a component diagram's boxes; with artifacts, or alone, a deployment's.
  const notation = any('UseCase')
    ? 'umlUseCase'
    : any('Artifact', 'ExecutionEnvironment') || (any('Node') && !any('Component'))
      ? 'umlDeployment'
      : any('Component', 'Interface', 'Port', 'Property')
        ? 'umlComponent'
        : any('Actor')
          ? 'umlUseCase'
          : any('Package', 'Class')
            ? 'umlPackage'
            : undefined
  const diagram: Diagram = {
    level: notation === 'umlDeployment' ? 'deployment' : 'context',
    elements: boxes,
    relationships: board.lines(),
    ...(notation && { notation }),
  }
  return { diagram, left }
}
