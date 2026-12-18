import { counted, leftOutCounted } from '../diagram/importReport'
import type { TextRead } from '../diagram/importReport'
import type { DiagramFormat } from '../diagram/format'
import { DiagramFormatError, ELEMENT_ID, validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement } from '../diagram/model'
import { mermaidParticipantIds, mermaidText, mermaidTitle } from '../diagram/sequence'
import { isMessage } from './interaction'
import { refuseTimingDiagram } from './timing'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Message, MessageKind } from './interaction'

// A UML sequence diagram (J107) as Mermaid's `sequenceDiagram`, both ways. It extends what
// diagram/sequence.ts writes for a flow (J97): the same ids, text and title.
//
// Written: a person as an `actor`, any other box as a `participant`, in the order of the
// lifelines; a lifeline that a message creates is declared there, `create participant`. A
// synchronous call `->>`, an asynchronous message `-)`, a reply `-->>`, a create `->>` after its
// `create`, a destroy `-x` after `destroy`. A combined fragment as Mermaid's block (`alt` with
// `else`, `par` with `and`, `critical` with `option`, `opt`, `loop`, `break`), its guards after the
// word; a `ref` as a note over the lifelines it covers, `ref` and its name. Activations follow
// from the messages and are not written; nor is the operation a message names, nor the
// connection it goes along. Read: the same, and Mermaid's other arrows, `+`/`-`, `activate`,
// boxes, `rect` and other notes are taken and left: what they say is not kept, and the import's
// report says so, counted (`TextRead.left`), with activations of its own (Drillgram draws them as
// the messages give them), `autonumber`, menus of participants (`link`, `links`, `properties`,
// `details`), the accessible title and description and the settings of a front matter.

/** The words that open a block, and the word that starts each further operand of it. */
const BLOCKS: Record<Exclude<InteractionOperator, 'ref'>, string | undefined> = {
  alt: 'else',
  opt: undefined,
  loop: undefined,
  par: 'and',
  break: undefined,
  critical: 'option',
}

/** Whether a text is Mermaid's sequence diagram: its first statement, after a front matter, says so. */
export function isSequenceDiagram(text: string): boolean {
  return firstStatement(text) === 'sequenceDiagram'
}

function firstStatement(text: string): string | undefined {
  const lines = text.replace(/```mermaid\s*\n/, '').split(/\r?\n/).map((line) => line.trim())
  let at = 0
  if (lines.find((line) => line !== '') === '---') {
    at = lines.indexOf('---') + 1
    while (at < lines.length && lines[at] !== '---') at++
    at++
  }
  return lines.slice(at).find((line) => line !== '' && !line.startsWith('%%'))?.split(/\s/)[0]
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  refuseTimingDiagram(diagram, 'Mermaid')
  const interaction = diagram.interaction
  if (!interaction) throw new DiagramFormatError('Only a sequence diagram is written as a Mermaid sequenceDiagram: this diagram has no interaction')
  const elements = new Map(diagram.elements.map((element) => [element.id, element]))
  const idOf = mermaidParticipantIds(interaction.lifelines.map((lifeline) => lifeline.object))
  const declare = (id: string) => `${elements.get(id)?.kind === 'person' ? 'actor' : 'participant'} ${idOf(id)} as ${mermaidText(elements.get(id)?.name ?? id)}`
  // A lifeline a message creates is declared there, unless something happens with it before.
  const created = new Set<string>()
  const seen = new Set<string>()
  const walk = (items: readonly InteractionFragment[]) => {
    for (const item of items) {
      if (!isMessage(item)) {
        item.operands.forEach((operand) => walk(operand.fragments))
        continue
      }
      if (item.kind === 'create' && !seen.has(item.to) && item.from !== item.to) created.add(item.to)
      seen.add(item.from)
      seen.add(item.to)
    }
  }
  walk(interaction.fragments)
  const lines = ['---', mermaidTitle(diagram.title ?? 'Sequence diagram'), '---', 'sequenceDiagram']
  for (const lifeline of interaction.lifelines) if (!created.has(lifeline.object)) lines.push(`  ${declare(lifeline.object)}`)
  const covered = (fragment: CombinedFragment) => {
    const ids = fragment.covers && fragment.covers.length > 0 ? fragment.covers : interaction.lifelines.map((lifeline) => lifeline.object)
    return [ids[0]!, ...(ids.length > 1 ? [ids.at(-1)!] : [])].map(idOf).join(',')
  }
  const write = (items: readonly InteractionFragment[], indent: string) => {
    for (const item of items) {
      if (isMessage(item)) {
        if (item.kind === 'create' && created.has(item.to)) {
          lines.push(`${indent}create ${declare(item.to)}`)
          created.delete(item.to)
        }
        if (item.kind === 'destroy') lines.push(`${indent}destroy ${idOf(item.to)}`)
        lines.push(`${indent}${idOf(item.from)}${ARROW[item.kind]}${idOf(item.to)}: ${mermaidText(item.text)}`)
        continue
      }
      if (item.operator === 'ref') {
        lines.push(`${indent}Note over ${covered(item)}: ref ${mermaidText(item.text ?? '')}`)
        continue
      }
      item.operands.forEach((operand, at) => {
        const word = at === 0 ? item.operator : (BLOCKS[item.operator as keyof typeof BLOCKS] ?? 'else')
        lines.push(`${indent}${word}${operand.guard ? ` ${mermaidText(operand.guard)}` : ''}`)
        write(operand.fragments, `${indent}  `)
      })
      lines.push(`${indent}end`)
    }
  }
  write(interaction.fragments, '  ')
  return `${lines.join('\n')}\n`
}

const ARROW: Record<MessageKind, string> = { sync: '->>', async: '-)', reply: '-->>', create: '->>', destroy: '-x' }

/** Mermaid's arrows, longest first, with the kind each is read as. */
const ARROWS: [string, MessageKind][] = [
  ['-->>', 'reply'],
  ['--)', 'reply'],
  ['--x', 'reply'],
  ['-->', 'reply'],
  ['->>', 'sync'],
  ['-)', 'async'],
  ['-x', 'sync'],
  ['->', 'sync'],
]

/** Mermaid's entity codes back as their characters: `#35;` is `#`. */
function plainText(text: string): string {
  return text.replace(/#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code))).trim()
}

/** Reads a Mermaid sequence diagram for the import, with what it leaves out; throws `DiagramFormatError` with a 1-based `line`. */
export function readMermaidSequence(source: string): TextRead {
  const lines = source.split(/\r?\n/)
  let title: string | undefined
  const left = { notes: 0, boxes: 0, rects: 0, autonumber: false, activations: 0, menus: 0, accessible: new Set<'title' | 'description'>(), settings: false }
  let inDescription = false
  let at = 0
  const fail = (message: string, line: number): never => {
    throw new DiagramFormatError(message, line + 1)
  }
  // A front matter with the title.
  while (at < lines.length && lines[at]!.trim() === '') at++
  if (lines[at]?.trim() === '---') {
    for (at++; at < lines.length && lines[at]!.trim() !== '---'; at++) {
      const said = /^title:\s*(.*)$/.exec(lines[at]!.trim())?.[1]
      if (said !== undefined) title = said.startsWith('"') ? (JSON.parse(said) as string) : said
      else if (lines[at]!.trim() !== '' && !lines[at]!.trim().startsWith('#')) left.settings = true
    }
    at++
  }
  while (at < lines.length && (lines[at]!.trim() === '' || lines[at]!.trim().startsWith('%%'))) at++
  if (lines[at]?.trim() !== 'sequenceDiagram') fail('Not a Mermaid sequence diagram: it starts with sequenceDiagram', at)

  const elements: DiagramElement[] = []
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  /** The element of a Mermaid participant, made when it first comes. */
  const participant = (raw: string, name?: string, actor = false): string => {
    const known = ids.get(raw)
    if (known !== undefined) return known
    let id = ELEMENT_ID.test(raw) ? raw : raw.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(?=[0-9])/, '_') || 'participant'
    for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${raw.replace(/[^A-Za-z0-9_]/g, '_')}${n}`
    taken.add(id.toLowerCase())
    ids.set(raw, id)
    elements.push({ id, kind: actor ? 'person' : 'box', name: name ?? raw })
    return id
  }
  const root: InteractionFragment[] = []
  /** The open blocks, innermost last: the fragment, or a box or rect that only groups. */
  const open: { fragment?: CombinedFragment; line: number }[] = []
  const into = () => {
    const block = [...open].reverse().find((o) => o.fragment)
    return block ? block.fragment!.operands.at(-1)!.fragments : root
  }
  let messages = 0
  let fragments = 0
  let creating: string | undefined
  let destroying: string | undefined

  for (at++; at < lines.length; at++) {
    const line = lines[at]!.trim()
    if (line === '' || line.startsWith('%%')) continue
    if (inDescription) {
      if (line.endsWith('}')) inDescription = false
      continue
    }
    const accessible = /^acc(Title|Descr)\s*(\{)?/.exec(line)
    if (accessible) {
      left.accessible.add(accessible[1] === 'Title' ? 'title' : 'description')
      if (accessible[2] && !line.endsWith('}')) inDescription = true
      continue
    }
    const [word = '', ...rest] = line.split(/\s+/)
    const tail = line.slice(word.length).trim()
    if (word === 'title') {
      title = tail
      continue
    }
    if (word === 'autonumber') {
      left.autonumber = true
      continue
    }
    if (word === 'activate' || word === 'deactivate') {
      left.activations++
      continue
    }
    if (word === 'link' || word === 'links' || word === 'properties' || word === 'details') {
      left.menus++
      continue
    }
    if (word === 'participant' || word === 'actor' || (word === 'create' && (rest[0] === 'participant' || rest[0] === 'actor'))) {
      const declared = word === 'create' ? line.slice('create'.length).trim() : line
      const match = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/.exec(declared)
      if (!match) fail(`Cannot read this participant: ${line}`, at)
      const id = participant(match![2]!, match![3] ? plainText(match![3]) : undefined, match![1] === 'actor')
      if (word === 'create') creating = id
      continue
    }
    if (word === 'destroy') {
      destroying = participant(tail)
      continue
    }
    if (word === 'box' || word === 'rect') {
      if (word === 'box') left.boxes++
      else left.rects++
      open.push({ line: at })
      continue
    }
    if (word === 'end') {
      if (open.length === 0) fail('An end without a block', at)
      open.pop()
      continue
    }
    if (word in BLOCKS) {
      const fragment: CombinedFragment = { id: `f${++fragments}`, operator: word as InteractionOperator, operands: [{ ...(tail && { guard: plainText(tail) }), fragments: [] }] }
      into().push(fragment)
      open.push({ fragment, line: at })
      continue
    }
    if (word === 'else' || word === 'and' || word === 'option') {
      const block = open.at(-1)?.fragment
      if (!block) fail(`An ${word} outside a block`, at)
      block!.operands.push({ ...(tail && { guard: plainText(tail) }), fragments: [] })
      continue
    }
    if (/^note$/i.test(word)) {
      const ref = /^note\s+over\s+([^:]+):\s*ref\s+(.+)$/i.exec(line)
      if (ref) {
        const covers = ref[1]!.split(',').map((one) => participant(one.trim()))
        into().push({ id: `f${++fragments}`, operator: 'ref', operands: [], text: plainText(ref[2]!), covers: [...new Set(covers)] })
      } else left.notes++
      continue
    }
    const colon = line.indexOf(':')
    const head = colon === -1 ? line : line.slice(0, colon)
    const arrow = ARROWS.find(([sign]) => head.includes(sign))
    if (!arrow) fail(`Cannot read this line of a sequence diagram: ${line}`, at)
    const [sign, kind] = arrow!
    const [sender, after] = [head.slice(0, head.indexOf(sign)).trim(), head.slice(head.indexOf(sign) + sign.length).trim()]
    // `+` and `-` before the receiver activate and deactivate: drawn as the messages give them.
    if (/^[+-]/.test(after)) left.activations++
    const right = after.replace(/^[+-]/, '')
    if (!sender || !right) fail(`A message without its two ends: ${line}`, at)
    const from = participant(sender)
    const to = participant(right)
    const text = colon === -1 ? '' : plainText(line.slice(colon + 1))
    const read: MessageKind = creating === to ? 'create' : destroying === to ? 'destroy' : kind
    creating = undefined
    destroying = undefined
    const message: Message = { id: `m${++messages}`, kind: read, from, to, text: text || (read === 'create' ? 'create' : 'message') }
    into().push(message)
  }
  if (open.length > 0) fail('A block without its end', open.at(-1)!.line)
  const interaction: Interaction = { lifelines: elements.map((element) => ({ object: element.id })), fragments: root }
  const diagram: Diagram = { level: 'context', ...(title !== undefined && { title }), elements, relationships: [], notation: 'umlSequence', interaction }
  validateDiagram(diagram)
  const accessible = left.accessible.size === 2 ? 'the accessible title and description' : left.accessible.has('title') ? 'the accessible title' : left.accessible.has('description') ? 'the accessible description' : undefined
  return {
    diagram,
    left: [
      leftOutCounted(left.notes, 'note', 'notes'),
      leftOutCounted(left.boxes, 'box round participants', 'boxes round participants'),
      leftOutCounted(left.rects, 'highlighted stretch (rect)', 'highlighted stretches (rect)'),
      left.autonumber ? 'the numbers of the messages (autonumber)' : undefined,
      left.activations > 0 ? `${counted(left.activations, 'activation', 'activations')}, drawn as the messages give them` : undefined,
      leftOutCounted(left.menus, 'menu of a participant', 'menus of participants'),
      accessible,
      left.settings ? 'the settings of its front matter' : undefined,
    ].filter((said): said is string => said !== undefined),
  }
}

function parse(source: string): Diagram {
  return readMermaidSequence(source).diagram
}

/** Mermaid's `sequenceDiagram`, both ways: chosen by the view's notation, not in `diagramFormats`. */
export const mermaidSequenceFormat: DiagramFormat = {
  id: 'mermaid-sequence',
  name: 'Mermaid sequence diagram',
  fileExtension: 'mmd',
  serialize,
  parse,
}
