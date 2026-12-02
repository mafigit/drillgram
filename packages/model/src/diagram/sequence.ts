import type { ElementKind } from './model'
import { diagramTitle, isStickyNote, stepEnds } from './workspace'
import type { Workspace } from './workspace'

// A flow (J13) written as a sequence diagram, C4's other way of drawing a dynamic diagram
// (c4model.com/diagrams/dynamic): the cards are participants, the steps messages in their order.

/** A flow as a sequence diagram says it, before it is written in a format. */
export interface FlowSequence {
  /** The flow's title, as C4 gives it (J93): "Dynamic View: Overview - Place an order". */
  title: string
  /** The cards of the flow: those its steps start or end at, in the order they first take part, then the others. */
  participants: { id: string; name: string; kind: ElementKind }[]
  /** The steps, in their order. */
  messages: { number: number; from: string; to: string; text: string; technology?: string; reply: boolean }[]
}

/** The flow a view tells, as a sequence; `undefined` for a view that is no flow. */
export function flowSequence(ws: Workspace, viewId: string): FlowSequence | undefined {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view?.flow) return undefined
  const messages = view.flow.steps.flatMap((step, i) => {
    const ends = stepEnds(ws, step)
    if (!ends) return []
    // Numbered as the canvas numbers them (`stepLabel`), the steps that cannot be told too.
    return [{ number: i + 1, ...ends, text: step.text, ...(step.technology && { technology: step.technology }), reply: step.reverse === true }]
  })
  const taking = messages.flatMap((message) => [message.from, message.to])
  // Sticky notes say something about the flow; they take no part in it.
  const cards = Object.keys(view.positions).filter((id) => !isStickyNote(ws.model.objects.find((o) => o.id === id)))
  const order = [...new Set([...taking, ...cards])]
  const participants = order.flatMap((id) => {
    const object = ws.model.objects.find((o) => o.id === id)
    return object ? [{ id, name: object.name, kind: object.kind }] : []
  })
  return { title: diagramTitle(ws, viewId), participants, messages }
}

/** The words of Mermaid's sequence diagrams, which cannot be the name of a participant. */
export const MERMAID_WORDS = new Set([
  'participant', 'actor', 'as', 'end', 'loop', 'alt', 'else', 'opt', 'par', 'and', 'critical', 'break', 'rect', 'note',
  'over', 'left', 'right', 'of', 'activate', 'deactivate', 'autonumber', 'title', 'box', 'create', 'destroy', 'link', 'links',
  'properties', 'details', 'option',
])

/** Text on one line, with what would end a statement of Mermaid as its entity codes. */
export function mermaidText(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[#;]/g, (c) => (c === '#' ? '#35;' : '#59;'))
}

/** The id each participant has in Mermaid: its own, but a word of Mermaid gets an underscore, and more while it is another's. */
export function mermaidParticipantIds(participants: readonly string[]): (id: string) => string {
  const taken = new Set(participants.filter((id) => !MERMAID_WORDS.has(id.toLowerCase())))
  const ids = new Map<string, string>()
  for (const id of participants) {
    if (!MERMAID_WORDS.has(id.toLowerCase())) {
      ids.set(id, id)
      continue
    }
    let safe = `${id}_`
    while (taken.has(safe)) safe += '_'
    taken.add(safe)
    ids.set(id, safe)
  }
  return (id) => ids.get(id) ?? id
}

/** A title as Mermaid's front matter writes it, in double quotes. */
export function mermaidTitle(title: string): string {
  return `title: "${title.replace(/\s*[\r\n]+\s*/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

/** A flow as Mermaid's sequence diagram: people as actors, a reply as a dashed message. */
export function sequenceAsMermaid(sequence: FlowSequence): string {
  const idOf = mermaidParticipantIds(sequence.participants.map((p) => p.id))
  const title = sequence.title.replace(/\s*[\r\n]+\s*/g, ' ').replace(/\\/g, '\\\\').replace(/"/g, '\\"')
  return [
    '---',
    `title: "${title}"`,
    '---',
    'sequenceDiagram',
    ...sequence.participants.map((p) => `  ${p.kind === 'person' ? 'actor' : 'participant'} ${idOf(p.id)} as ${mermaidText(p.name)}`),
    ...sequence.messages.map(
      (m) => `  ${idOf(m.from)}${m.reply ? '-->>' : '->>'}${idOf(m.to)}: ${mermaidText(`${m.number}. ${m.text}${m.technology ? ` [${m.technology}]` : ''}`)}`,
    ),
    '',
  ].join('\n')
}

/** A D2 double-quoted string. */
function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t')}"`
}

/**
 * A flow as D2's sequence diagram, in a container that carries the title: people as persons, a
 * reply as a dashed message.
 */
export function sequenceAsD2(sequence: FlowSequence): string {
  return [
    `# ${sequence.title.replace(/\s*[\r\n]+\s*/g, ' ')}: a flow, as a sequence diagram`,
    'flow: {',
    `  label: ${quote(sequence.title)}`,
    '  shape: sequence_diagram',
    ...sequence.participants.map((p) => `  ${quote(p.id)}: ${quote(p.name)}${p.kind === 'person' ? ' {shape: person}' : ''}`),
    ...sequence.messages.map(
      (m) =>
        `  ${quote(m.from)} -> ${quote(m.to)}: ${quote(`${m.number}. ${m.text}${m.technology ? ` [${m.technology}]` : ''}`)}${m.reply ? ' {style.stroke-dash: 3}' : ''}`,
    ),
    '}',
    '',
  ].join('\n')
}
