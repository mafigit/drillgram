import type { DiagramFormat } from '../diagram/format'
import { DiagramFormatError, ELEMENT_ID, nearestFillColour, validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { leftOutCounted } from '../diagram/importReport'
import type { TextRead } from '../diagram/importReport'
import { mermaidFirstStatement, mermaidLabel, mermaidStatements, withoutComment, withoutDirectives } from '../diagram/mermaidText'
import { parseTransitionLabel, vertexShape } from './state'
import type { PseudostateKind } from './state'
import { isEnd, isStart, stateTree } from './stateTree'
import type { StateNode, StateRegion } from './stateTree'

// A UML state machine (J105) as Mermaid's state diagram (mermaid.js.org/syntax/stateDiagram),
// both ways: what a view with the notation "UML state machine diagram" is written as, and what
// the import reads into one.
//
// A state is written by its id, with its name in quotes `as` its id where the two differ, and its
// description after a colon; a composite state as a block around its regions, split by `--`. An
// initial pseudostate is `[*]` at the start of a transition, a final state `[*]` at its end, each
// of the region it stands in; a choice, a fork and a join have their stereotypes. A transition is
// written with its label, `trigger [guard] / effect`, after a colon.
//
// Not written, as Mermaid has no words for them: the names of the regions (read back as "Region
// 1", "Region 2"), the kinds of the other pseudostates (history, entry and exit points,
// terminate: written as states), and the names of the initial and final states. Read true to
// what it says, as a drawing (J180): a note is a sticky note stuck on its state, a state filled as
// its `style` or its classes (`classDef`, `class`, `:::`) give it, the nearest of ours. What only
// says how Mermaid draws it is left out and said, counted (`TextRead.left`): a direction other than
// top to bottom, styles of outlines and text, click actions, the accessible title and description,
// Mermaid's settings (a directive `%%{init: …}%%`, a front matter's `config`). A state's id may
// start with a digit or hold a dash: it gets an id of ours made from it, its name stays. Names,
// descriptions, labels and notes are read without their markup (`mermaidLabel`). A `;` ends a
// statement as a new line does (`mermaidStatements`), but a style, a class, a click, a direction and
// the accessible title and description go on to the end of their line.

/** Whether a text is a Mermaid state diagram: it starts with `stateDiagram` (or `stateDiagram-v2`). */
export function isStateDiagram(text: string): boolean {
  return /^stateDiagram(-v2)?(\s|$)/.test(mermaidFirstStatement(text))
}

// Writing.

/** A text on one line with no double quote, as Mermaid can write it, also between quotes. */
const oneLine = (value: string) => value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim()

/** The pseudostates that Mermaid has a stereotype for. */
const STEREOTYPED: readonly PseudostateKind[] = ['choice', 'fork', 'join']

function writeState({ element, regions }: StateNode, indent: string): string[] {
  const name = oneLine(element.name)
  const named = name !== '' && name !== element.id ? `state "${name}" as ${element.id}` : undefined
  if (regions.length > 0) {
    const body = regions.flatMap((region, at) => [...(at > 0 ? [`${indent}  --`] : []), ...writeRegion(region, `${indent}  `)])
    return [`${indent}state ${named ? `"${name}" as ${element.id}` : element.id} {`, ...body, `${indent}}`]
  }
  const kind = element.uml?.metaclass === 'Pseudostate' ? element.uml.kind : undefined
  if (kind && STEREOTYPED.includes(kind)) return [`${indent}${named ?? `state ${element.id}`} <<${kind}>>`]
  const description = element.description === undefined ? '' : oneLine(element.description)
  if (description) return [...(named ? [`${indent}${named}`] : []), `${indent}${element.id} : ${description}`]
  return [`${indent}${named ?? element.id}`]
}

function writeRegion(region: StateRegion, indent: string): string[] {
  const states = region.states.filter(({ element, regions }) => regions.length > 0 || !(isStart(element) || isEnd(element)))
  const byId = new Map(region.states.map(({ element }) => [element.id, element]))
  return [...states.flatMap((state) => writeState(state, indent)), ...region.transitions.map((transition) => writeTransition(transition, byId, indent))]
}

function writeTransition(transition: Relationship, here: Map<string, DiagramElement>, indent: string): string {
  const end = (id: string, at: 'from' | 'to') => {
    const element = here.get(id)
    return (at === 'from' ? isStart(element) : isEnd(element)) ? '[*]' : id
  }
  const label = transition.label === undefined ? '' : oneLine(transition.label)
  return `${indent}${end(transition.from, 'from')} --> ${end(transition.to, 'to')}${label ? ` : ${label}` : ''}`
}

/** A diagram as a Mermaid state diagram. The ids are the elements' own. */
function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const title = diagram.title === undefined ? '' : oneLine(diagram.title)
  return [...(title ? ['---', `title: ${title}`, '---'] : []), 'stateDiagram-v2', ...writeRegion(stateTree(diagram), '  ')].join('\n') + '\n'
}

// Reading.

/** What the lines are in: the diagram, or a composite state's block and the region of it. */
interface Block {
  holder?: string
  region: number
}

const ID = String.raw`[^\s"{}<>:]+?`
const STATE = new RegExp(String.raw`^state\s+(?:"([^"]*)"\s+as\s+)?(${ID})\s*(?:<<\s*(\w+)\s*>>|\[\[\s*(\w+)\s*\]\])?\s*(?:(\{)|:\s*(.*))?$`)
const TRANSITION = new RegExp(String.raw`^(\[\*\]|${ID})(?::::([\w-]+))?\s*-->\s*(\[\*\]|${ID})(?::::([\w-]+))?(?:\s*:\s*(.*))?$`)
const DESCRIPTION = new RegExp(String.raw`^(${ID})\s*:\s*(.*)$`)
const BARE = new RegExp(String.raw`^(${ID})(?::::([\w-]+))?$`)
const NOTE = /^note\s+(?:left|right)\s+of\s+(\S+)(?:\s*:(.*))?$/
/** Statements that go on to the end of their line: what they say may hold a `;`. */
const LINE_STATEMENT = /^(?:classDef|class|style|click|direction|accTitle|accDescr)\b/
/** Lines PlantUML's state diagrams have, which Mermaid reads and draws nothing for. */
const NOTHING = /^(hide|scale)\b/

/** A style's properties, by name: `fill:#f9f,stroke:#333`. */
function properties(said: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const part of said.split(/[,;](?![^(]*\))/)) {
    const at = part.indexOf(':')
    if (at > 0) found.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim())
  }
  return found
}

/** Reads a Mermaid state diagram for the import, with what it leaves out; throws `DiagramFormatError` with a 1-based `line`. */
export function readMermaidState(source: string): TextRead {
  const { body: text, directives } = withoutDirectives(source)
  const elements = new Map<string, DiagramElement & { at?: number }>()
  const relationships: Relationship[] = []
  /** How many regions each composite state has. */
  const regionCount = new Map<string, number>()
  const blocks: Block[] = [{ region: 0 }]
  /** The initial and final state of each region, made at its first `[*]`. */
  const pseudo = new Map<string, string>()
  let title: string | undefined
  let started = false
  let frontMatter: 'before' | 'inside' | 'after' = 'before'
  /** The note whose lines come, until `end note`. */
  let inNote: { on: string; lines: string[] } | undefined
  /** The notes, each on its state by its id in the file, in their order. */
  const notes: { on: string; lines: string[]; line: number }[] = []
  let made = 0
  const classFills = new Map<string, string>()
  const classesOf = new Map<string, string[]>()
  const ownFill = new Map<string, string>()
  const left = { direction: undefined as string | undefined, styles: 0, clicks: 0, accessible: new Set<'title' | 'description'>(), settings: false }
  /** A composite state declared without its brace: the next line may open it. */
  let pending: string | undefined
  let inDescription = false
  const styled = (said: Map<string, string>) => {
    if ([...said.keys()].some((key) => key !== 'fill')) left.styles++
  }
  const classed = (id: string, name: string | undefined) => {
    if (name) classesOf.set(id, [...(classesOf.get(id) ?? []), name])
  }

  const here = () => blocks.at(-1)!
  const state = (id: string, line: number): DiagramElement & { at?: number } => {
    let found = elements.get(id)
    if (!found) {
      const { holder, region } = here()
      found = { id, kind: 'box', name: id, ...(holder !== undefined && { inside: holder, at: region }), uml: { metaclass: 'State' } }
      elements.set(id, found)
    }
    return found
  }
  const end = (said: string, at: 'from' | 'to', line: number): string => {
    if (said !== '[*]') return state(said, line).id
    const { holder, region } = here()
    const key = `${at}\u0000${holder ?? ''}\u0000${region}`
    const known = pseudo.get(key)
    if (known) return known
    let id = ''
    while (id === '' || elements.has(id)) id = `${at === 'from' ? 'initial' : 'final'}_${++made}`
    const uml = at === 'from' ? ({ metaclass: 'Pseudostate', kind: 'initial' } as const) : ({ metaclass: 'FinalState' } as const)
    elements.set(id, {
      id,
      kind: 'box',
      name: at === 'from' ? 'Initial' : 'Final',
      shape: vertexShape(uml)!,
      ...(holder !== undefined && { inside: holder, at: region }),
      uml,
    })
    pseudo.set(key, id)
    return id
  }

  /** A statement of a line, after the header: `content` trimmed, without its comment. */
  const statement = (content: string, line: number): void => {
    if (content === '{' && pending !== undefined) {
      blocks.push({ holder: pending, region: 0 })
      pending = undefined
      return
    }
    pending = undefined
    const note = NOTE.exec(content)
    if (note) {
      // On a state in this block: its id, the state made if it is not yet.
      const on = state(note[1]!, line).id
      if (note[2] === undefined) inNote = { on, lines: [] }
      else notes.push({ on, lines: mermaidLabel(note[2]).split('\n').map((said) => said.trim()), line })
      return
    }
    if (NOTHING.test(content)) return
    if (/^click\s/.test(content)) {
      left.clicks++
      return
    }
    const direction = /^direction\s+(\w+)$/.exec(content)
    if (direction) {
      const way = direction[1]!.toUpperCase()
      if (way !== 'TB' && way !== 'TD') left.direction = way
      return
    }
    const classDef = /^classDef\s+([\w,-]+)\s+(.*)$/.exec(content)
    if (classDef) {
      const said = properties(classDef[2]!)
      for (const name of classDef[1]!.split(',')) if (said.has('fill')) classFills.set(name.trim(), said.get('fill')!)
      styled(said)
      return
    }
    const classOf = /^class\s+([^\s]+(?:\s*,\s*[^\s,]+)*)\s+([\w-]+)$/.exec(content)
    if (classOf) {
      for (const id of classOf[1]!.split(',')) classed(id.trim(), classOf[2]!)
      return
    }
    const style = /^style\s+(\S+)\s+(.*)$/.exec(content)
    if (style) {
      const said = properties(style[2]!)
      if (said.has('fill')) ownFill.set(style[1]!, said.get('fill')!)
      styled(said)
      return
    }
    const accessible = /^acc(Title|Descr)\s*(\{)?/.exec(content)
    if (accessible) {
      left.accessible.add(accessible[1] === 'Title' ? 'title' : 'description')
      if (accessible[2] && !content.endsWith('}')) inDescription = true
      return
    }
    const titled = /^title\s+(.+)$/.exec(content)
    if (titled) {
      title = titled[1]!.trim()
      return
    }
    if (content === '}') {
      if (blocks.length === 1) throw new DiagramFormatError('Unexpected }', line)
      blocks.pop()
      return
    }
    if (content === '--' || content === '||') {
      const block = here()
      if (block.holder === undefined) throw new DiagramFormatError('A region is split off inside a composite state only', line)
      block.region++
      regionCount.set(block.holder, block.region + 1)
      return
    }
    const declared = STATE.exec(content)
    if (declared) {
      const [, name, id = '', stereotype, bracketed, opens, description] = declared
      const read = state(id, line)
      if (name?.trim()) read.name = mermaidLabel(name).trim() || read.name
      const words = mermaidLabel(description ?? '').trim()
      if (words) read.description = read.description === undefined ? words : `${read.description}\n${words}`
      const kind = (stereotype ?? bracketed)?.toLowerCase()
      if (kind === 'choice' || kind === 'fork' || kind === 'join') {
        read.uml = { metaclass: 'Pseudostate', kind }
        read.shape = vertexShape(read.uml)!
      }
      if (opens) blocks.push({ holder: read.id, region: 0 })
      else if (description === undefined && kind === undefined) pending = read.id
      return
    }
    const transition = TRANSITION.exec(content)
    if (transition) {
      const [, from = '', fromClass, to = '', toClass, said] = transition
      // A transition's label is one line: its trigger, guard and effect are each said on one.
      const label = said === undefined ? undefined : mermaidLabel(said).replace(/\s*\n\s*/g, ' ').trim()
      classed(from, fromClass)
      classed(to, toClass)
      relationships.push({
        from: end(from, 'from', line),
        to: end(to, 'to', line),
        ...(label && { label }),
        uml: { metaclass: 'Transition', ...(label && parseTransitionLabel(label)) },
      })
      return
    }
    const described = DESCRIPTION.exec(content)
    if (described) {
      const read = state(described[1]!, line)
      const words = mermaidLabel(described[2]!).trim()
      if (words) read.description = read.description === undefined ? words : `${read.description}\n${words}`
      return
    }
    const bare = BARE.exec(content)
    if (bare) {
      state(bare[1]!, line)
      classed(bare[1]!, bare[2])
      return
    }
    throw new DiagramFormatError(`Cannot read this line of a state diagram: ${content}`, line)
  }

  text.split('\n').forEach((raw, index) => {
    const line = index + 1
    const content = (inNote ? raw : withoutComment(raw)).trim()
    if (content.startsWith('```')) return
    if (!started && frontMatter !== 'after' && content === '---') {
      frontMatter = frontMatter === 'before' ? 'inside' : 'after'
      return
    }
    if (frontMatter === 'inside') {
      const said = /^title\s*:\s*(.*)$/.exec(content)
      if (said?.[1]?.trim()) title = said[1].trim().replace(/^"(.*)"$/, '$1')
      else if (content !== '' && !content.startsWith('#')) left.settings = true
      return
    }
    if (content === '' || content.startsWith('%%')) return
    if (inDescription) {
      if (content.endsWith('}')) inDescription = false
      return
    }
    if (!started) {
      if (!/^stateDiagram(-v2)?$/.test(content)) throw new DiagramFormatError(`Expected stateDiagram-v2, got: ${content}`, line)
      started = true
      return
    }
    if (inNote) {
      if (/^end\s+note$/.test(content)) {
        notes.push({ ...inNote, line })
        inNote = undefined
      } else inNote.lines.push(...mermaidLabel(content).split('\n').map((said) => said.trim()))
      return
    }
    // `;` ends a statement as a new line does; a statement of a line goes on to its end.
    for (const piece of LINE_STATEMENT.test(content) ? [content] : mermaidStatements(content)) {
      const said = piece.trim()
      if (said !== '') statement(said, line)
    }
  })
  if (!started) throw new DiagramFormatError('Expected stateDiagram-v2')
  if (blocks.length > 1) throw new DiagramFormatError(`The state ${here().holder} is not closed with }`)
  if (inNote) throw new DiagramFormatError('A note is not closed with "end note"')

  /** A state's fill: its style's, else its last class's that has one, else the class `default`'s. */
  const fillOf = (id: string) => {
    const said = ownFill.get(id) ?? [...(classesOf.get(id) ?? [])].reverse().map((name) => classFills.get(name)).find((fill) => fill !== undefined) ?? classFills.get('default')
    return said === undefined ? undefined : nearestFillColour(said)
  }
  // A note is a sticky note stuck on its state, in the state (and region) that state stands in.
  for (const note of notes) {
    const on = elements.get(note.on)!
    const [name = '', ...rest] = note.lines.filter((said) => said !== '')
    if (name === '') continue
    let id = ''
    while (id === '' || elements.has(id)) id = `note_${++made}`
    const { at, inside } = on
    elements.set(id, {
      id,
      kind: 'box',
      name,
      ...(rest.length > 0 && { description: rest.join('\n') }),
      shape: 'stickyNote',
      attachedTo: on.id,
      ...(inside !== undefined && { inside, at }),
    })
  }
  // Ids of ours: a state's id that is one keeps it, any other gets one made from it, none taken twice.
  const ids = new Map<string, string>()
  const claimed = new Set([...elements.keys()].filter((id) => ELEMENT_ID.test(id)).map((id) => id.toLowerCase()))
  for (const id of elements.keys()) {
    if (ELEMENT_ID.test(id)) {
      ids.set(id, id)
      continue
    }
    let base = id.replace(/[^A-Za-z0-9_]/g, '_')
    if (!ELEMENT_ID.test(base)) base = `s_${base}`
    let made = base
    for (let n = 2; claimed.has(made.toLowerCase()); n++) made = `${base}_${n}`
    claimed.add(made.toLowerCase())
    ids.set(id, made)
  }
  const idOf = (id: string) => ids.get(id) ?? id
  // A composite state split by `--` has regions; one that is not has one, which is no frame.
  const all = [...elements.values()].map(({ at, ...given }) => {
    const element = { ...given, id: idOf(given.id), ...(given.inside !== undefined && { inside: idOf(given.inside) }), ...(given.attachedTo !== undefined && { attachedTo: idOf(given.attachedTo) }) }
    const split = element.inside !== undefined && (regionCount.get(element.inside) ?? 1) > 1
    const fill = element.uml?.metaclass === 'State' ? fillOf(given.id) : undefined
    const filled = fill !== undefined ? { ...element, fill } : element
    return split ? { ...filled, region: `Region ${(at ?? 0) + 1}` } : filled
  })
  const transitions = relationships.map((relationship) => ({ ...relationship, from: idOf(relationship.from), to: idOf(relationship.to) }))
  const diagram: Diagram = { level: 'context', ...(title !== undefined && { title }), elements: all, relationships: transitions, notation: 'umlState' }
  validateDiagram(diagram)
  const accessible = left.accessible.size === 2 ? 'the accessible title and description' : left.accessible.has('title') ? 'the accessible title' : left.accessible.has('description') ? 'the accessible description' : undefined
  return {
    diagram,
    left: [
      left.direction !== undefined ? `the direction "${left.direction}"` : undefined,
      leftOutCounted(left.styles, 'style of outlines or text', 'styles of outlines or text'),
      leftOutCounted(left.clicks, 'click action', 'click actions'),
      accessible,
      leftOutCounted(directives, "setting of Mermaid's", "settings of Mermaid's"),
      left.settings ? 'the settings of its front matter' : undefined,
    ].filter((said): said is string => said !== undefined),
  }
}

function parse(text: string): Diagram {
  return readMermaidState(text).diagram
}

/** Mermaid's state diagram: a UML state machine, both ways. */
export const mermaidStateFormat: DiagramFormat = {
  id: 'mermaid-state',
  name: 'Mermaid state diagram',
  fileExtension: 'mmd',
  serialize,
  parse,
}
