import type { DiagramFormat } from '../diagram/format'
import { DiagramFormatError, ELEMENT_ID, validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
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
// terminate: written as states), and the names of the initial and final states. Not read: notes,
// classes and styles, the direction.

/** The first line that says something, after a front matter: not empty, no comment, no Markdown fence. */
function firstStatement(text: string): string {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('%%') && !line.startsWith('```'))
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    return end < 0 ? '' : (lines[end + 1] ?? '')
  }
  return lines[0] ?? ''
}

/** Whether a text is a Mermaid state diagram: it starts with `stateDiagram` (or `stateDiagram-v2`). */
export function isStateDiagram(text: string): boolean {
  return /^stateDiagram(-v2)?(\s|$)/.test(firstStatement(text))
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
const STATE = new RegExp(String.raw`^state\s+(?:"([^"]*)"\s+as\s+)?(${ID})\s*(?:<<\s*(\w+)\s*>>)?\s*(\{)?$`)
const TRANSITION = new RegExp(String.raw`^(\[\*\]|${ID})(?::::\w+)?\s*-->\s*(\[\*\]|${ID})(?::::\w+)?(?:\s*:\s*(.*))?$`)
const DESCRIPTION = new RegExp(String.raw`^(${ID})\s*:\s*(.*)$`)
const BARE = new RegExp(String.raw`^(${ID})(?::::\w+)?$`)
const NOTE = /^note\s+(left|right)\s+of\s+\S+(\s*:.*)?$/
const LOOKS = /^(direction|classDef|class|style|accTitle|accDescr|hide|scale)\b/

function parse(text: string): Diagram {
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
  let inNote = false
  let made = 0

  const here = () => blocks.at(-1)!
  const state = (id: string, line: number): DiagramElement & { at?: number } => {
    let found = elements.get(id)
    if (!found) {
      if (!ELEMENT_ID.test(id)) throw new DiagramFormatError(`A state needs a name of letters, digits and _: ${id}`, line)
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

  text.split('\n').forEach((raw, index) => {
    const line = index + 1
    const content = raw.trim()
    if (content.startsWith('```')) return
    if (!started && frontMatter !== 'after' && content === '---') {
      frontMatter = frontMatter === 'before' ? 'inside' : 'after'
      return
    }
    if (frontMatter === 'inside') {
      const said = /^title\s*:\s*(.*)$/.exec(content)
      if (said?.[1]?.trim()) title = said[1].trim().replace(/^"(.*)"$/, '$1')
      return
    }
    if (content === '' || content.startsWith('%%')) return
    if (!started) {
      if (!/^stateDiagram(-v2)?$/.test(content)) throw new DiagramFormatError(`Expected stateDiagram-v2, got: ${content}`, line)
      started = true
      return
    }
    if (inNote) {
      if (/^end\s+note$/.test(content)) inNote = false
      return
    }
    if (NOTE.test(content)) {
      inNote = !content.includes(':')
      return
    }
    if (LOOKS.test(content)) return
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
      const [, name, id = '', stereotype, opens] = declared
      const read = state(id, line)
      if (name?.trim()) read.name = name.trim()
      const kind = stereotype?.toLowerCase()
      if (kind === 'choice' || kind === 'fork' || kind === 'join') {
        read.uml = { metaclass: 'Pseudostate', kind }
        read.shape = vertexShape(read.uml)!
      }
      if (opens) blocks.push({ holder: read.id, region: 0 })
      return
    }
    const transition = TRANSITION.exec(content)
    if (transition) {
      const [, from = '', to = '', said] = transition
      const label = said?.trim()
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
      const words = described[2]!.trim()
      if (words) read.description = read.description === undefined ? words : `${read.description}\n${words}`
      return
    }
    const bare = BARE.exec(content)
    if (bare) {
      state(bare[1]!, line)
      return
    }
    throw new DiagramFormatError(`Cannot read this line of a state diagram: ${content}`, line)
  })
  if (!started) throw new DiagramFormatError('Expected stateDiagram-v2')
  if (blocks.length > 1) throw new DiagramFormatError(`The state ${here().holder} is not closed with }`)

  // A composite state split by `--` has regions; one that is not has one, which is no frame.
  const all = [...elements.values()].map(({ at, ...element }) => {
    const split = element.inside !== undefined && (regionCount.get(element.inside) ?? 1) > 1
    return split ? { ...element, region: `Region ${(at ?? 0) + 1}` } : element
  })
  const diagram: Diagram = { level: 'context', ...(title !== undefined && { title }), elements: all, relationships, notation: 'umlState' }
  validateDiagram(diagram)
  return diagram
}

/** Mermaid's state diagram: a UML state machine, both ways. */
export const mermaidStateFormat: DiagramFormat = {
  id: 'mermaid-state',
  name: 'Mermaid state diagram',
  fileExtension: 'mmd',
  serialize,
  parse,
}
