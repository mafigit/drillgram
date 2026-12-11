import { printAttribute, printOperation } from '../uml/members'
import type { DiagramFile } from './diagramFile'
import { viewTitle } from './workspace'
import type { Connection, ModelObject, Workspace } from './workspace'

// The workspace as Markdown for a language model or an agent: what is there and how it hangs
// together, by name and id, without where the cards sit. Written from the diagrams of the viewer
// (J80), so the editor and the viewer give the same text.

/** A name or a label on one line. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

const KIND = {
  person: 'person',
  softwareSystem: 'software system',
  container: 'container',
  component: 'component',
  infrastructureNode: 'infrastructure node',
  deploymentNode: 'deployment node',
} as const

/** What a box is, as its card says it: "external software system", "container: Vue". */
function kindOf(object: ModelObject): string {
  const said = (() => {
    if (object.uml) {
      const stereotypes = object.uml.stereotypes?.length ? ` «${object.uml.stereotypes.join(', ')}»` : ''
      return `UML ${object.uml.metaclass}${stereotypes}`
    }
    if (object.kind === 'code') return object.technology ?? 'code'
    if (object.kind === 'box') return object.shape === 'stickyNote' ? 'note' : object.shape ? `box, ${object.shape}` : 'box'
    return KIND[object.kind]
  })()
  const external = object.external ? `external ${said}` : said
  return object.technology && object.kind !== 'code' ? `${external}: ${oneLine(object.technology)}` : external
}

/** Text that may run over lines, each line indented under its list item. */
function block(text: string, indent: string): string {
  return text.trim().split('\n').map((line) => (line.trim() === '' ? '' : `${indent}${line}`)).join('\n')
}

/** "ADR-001". */
const adr = (n: number) => `ADR-${String(n).padStart(3, '0')}`

/** The diagrams of a workspace as Markdown, for a language model (File menu, "Export", then "LLM"). */
export function workspaceAsMarkdown({ name, workspace: ws }: DiagramFile): string {
  const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
  const named = new Map<string, number>()
  for (const o of ws.model.objects) named.set(oneLine(o.name), (named.get(oneLine(o.name)) ?? 0) + 1)
  /** A box by its name, and its id too where another box has that name. */
  const ref = (id: string) => {
    const object = objects.get(id)
    if (!object) return `\`${id}\``
    const said = oneLine(object.name)
    return (named.get(said) ?? 0) > 1 ? `${said} (\`${id}\`)` : said
  }
  const tagName = new Map((ws.tags ?? []).flatMap((group) => group.tags.map((tag) => [tag.id, `${oneLine(group.name)}: ${oneLine(tag.name)}`] as const)))
  const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
  const line = (c: Connection) => `${ref(c.from)} → ${ref(c.to)}`

  const sections: string[] = [
    `# ${oneLine(name)}`,
    'Drillgram workspace as Markdown, for a language model or an agent. Every box is listed once, inside '
      + 'what it is a part of; the ids are those the workspace and its tools use.',
  ]

  // Boxes, each under the one it is a part of.
  const children = new Map<string | undefined, ModelObject[]>()
  for (const o of ws.model.objects) {
    const parent = o.parent !== undefined && objects.has(o.parent) ? o.parent : undefined
    children.set(parent, [...(children.get(parent) ?? []), o])
  }
  const seen = new Set<string>()
  const tree = (o: ModelObject, depth: number): string[] => {
    if (seen.has(o.id)) return []
    seen.add(o.id)
    const indent = '  '.repeat(depth)
    const description = o.description?.trim()
    const head = `${indent}- **${oneLine(o.name)}** (${kindOf(o)}, id \`${o.id}\`)`
    const lines = [description && !description.includes('\n') ? `${head}: ${description}` : head]
    if (description?.includes('\n')) lines.push(block(description, `${indent}  `))
    const details: string[] = []
    const tags = (o.tags ?? []).flatMap((id) => tagName.get(id) ?? [])
    if (tags.length) details.push(`Tags: ${tags.join(', ')}`)
    if (o.icons?.length) details.push(`Icon: ${o.icons.join(', ')}`)
    if (o.instances) details.push(`Instances: ${o.instances}`)
    if (o.columns?.length) details.push(`Columns: ${o.columns.map((c) => [oneLine(c.name), c.type, c.key?.toUpperCase()].filter(Boolean).join(' ')).join(', ')}`)
    if (o.uml?.attributes?.length) details.push(`Attributes: ${o.uml.attributes.map((a) => printAttribute(a)).join('; ')}`)
    if (o.uml?.operations?.length) details.push(`Operations: ${o.uml.operations.map((op) => printOperation(op)).join('; ')}`)
    if (o.uml?.literals?.length) details.push(`Literals: ${o.uml.literals.join(', ')}`)
    if (o.sources?.length) details.push(`Gathered from: ${[...new Set(o.sources.map((s) => oneLine(s.workspaceName)))].join(', ')}`)
    lines.push(...details.map((d) => `${indent}  - ${d}`))
    return [...lines, ...(children.get(o.id) ?? []).flatMap((child) => tree(child, depth + 1))]
  }
  const boxes = (children.get(undefined) ?? []).flatMap((o) => tree(o, 0))
  // Boxes whose parents go round in a ring are under no top box: each stands at the top.
  for (const o of ws.model.objects) boxes.push(...tree(o, 0))
  if (boxes.length) sections.push('## Boxes', boxes.join('\n'))

  if (ws.model.connections.length) {
    sections.push('## Relationships', ws.model.connections.map((c) => {
      const said = [c.uml && `UML ${c.uml.metaclass}`, c.label && oneLine(c.label), c.technology && `[${oneLine(c.technology)}]`].filter(Boolean).join(' ')
      return `- ${line(c)}${said ? `: ${said}` : ''}`
    }).join('\n'))
  }

  sections.push('## Diagrams', ws.views.map((view) => {
    const notation = view.notation ? `, ${view.notation}` : ''
    const shown = Object.keys(view.positions).filter((id) => objects.has(id)).map(ref)
    const lines = [`- **${oneLine(viewTitle(ws, view.id))}** (id \`${view.id}\`${notation})${shown.length ? `: ${shown.join(', ')}` : ''}`]
    if (view.interaction !== undefined) lines.push(`  - Sequence diagram of the interaction \`${view.interaction}\``)
    view.flow?.steps.forEach((step, i) => {
      const c = connections.get(step.connection)
      if (!c) return
      const [from, to] = step.reverse ? [c.to, c.from] : [c.from, c.to]
      lines.push(`  ${i + 1}. ${ref(from)} → ${ref(to)}: ${oneLine(step.text)}${step.technology ? ` [${oneLine(step.technology)}]` : ''}`)
    })
    return lines.join('\n')
  }).join('\n'))

  const groups = (ws.tags ?? []).filter((group) => group.tags.length)
  if (groups.length) {
    sections.push('## Tags', groups.map((group) => [
      `- **${oneLine(group.name)}**`,
      ...group.tags.map((tag) => {
        const tagged = ws.model.objects.filter((o) => o.tags?.includes(tag.id)).map((o) => ref(o.id))
        return `  - ${oneLine(tag.name)}${tagged.length ? `: ${tagged.join(', ')}` : ''}`
      }),
    ].join('\n')).join('\n'))
  }

  const decisions = ws.decisions ?? []
  if (decisions.length) {
    sections.push('## Decisions', decisions.map((d) => {
      const number = adr(d.number)
      const status = d.supersededBy !== undefined ? `${d.status} by ${adr(d.supersededBy)}` : d.status
      const about = [...(d.boxes ?? []).map(ref), ...(d.connections ?? []).flatMap((id) => { const c = connections.get(id); return c ? [line(c)] : [] })]
      const parts = [`### ${number}: ${oneLine(d.title)}`, `Status: ${status}, ${d.date}.${about.length ? ` About: ${about.join(', ')}.` : ''}`]
      for (const [heading, text] of [['Context', d.context], ['Decision', d.decision], ['Consequences', d.consequences]] as const) {
        if (text?.trim()) parts.push(`#### ${heading}`, text.trim())
      }
      return parts.join('\n\n')
    }).join('\n\n'))
  }

  return `${sections.join('\n\n')}\n`
}
