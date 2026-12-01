import type { C4Level } from '../index'
import type { DiagramFormat } from './format'
import { DiagramFormatError, ELEMENT_ID, validateDiagram } from './model'
import type { Boundary, Diagram, DiagramElement, ElementKind, Relationship } from './model'

const HEADERS: Partial<Record<C4Level, string>> = {
  context: 'C4Context',
  container: 'C4Container',
  component: 'C4Component',
}

/**
 * Mermaid's C4 diagrams (context, container, component) have no plain box, no code and no
 * infrastructure or deployment node: `writableAsMermaid` makes them a software system, a
 * component and containers.
 */
type MermaidKind = Exclude<ElementKind, 'box' | 'code' | 'infrastructureNode' | 'deploymentNode'>
const ELEMENT_MACROS: Record<MermaidKind, string> = {
  person: 'Person',
  softwareSystem: 'System',
  container: 'Container',
  component: 'Component',
}

const BOUNDARY_MACROS: Record<Boundary['kind'], string> = {
  softwareSystem: 'System_Boundary',
  container: 'Container_Boundary',
}

/** The kind each of ours is written as. */
const MERMAID_KIND: Record<ElementKind, MermaidKind> = {
  box: 'softwareSystem',
  person: 'person',
  softwareSystem: 'softwareSystem',
  container: 'container',
  component: 'component',
  code: 'component',
  infrastructureNode: 'container',
  deploymentNode: 'container',
}

/** Kinds whose third argument is the technology rather than the description. */
const HAS_TECHNOLOGY: ReadonlySet<ElementKind> = new Set(['container', 'component'])

function checkText(value: string | undefined, what: string): void {
  if (value !== undefined && /["\r\n]/.test(value)) {
    throw new DiagramFormatError(`Mermaid cannot write a double quote or newline in ${what}`)
  }
}

/** Quotes the arguments and drops trailing absent ones; absent middle ones become `""`. */
function call(macro: string, head: string[], optional: (string | undefined)[]): string {
  let last = optional.length
  while (last > 0 && optional[last - 1] === undefined) last--
  const args = [...head, ...optional.slice(0, last).map((value) => `"${value ?? ''}"`)]
  return `${macro}(${args.join(', ')})`
}

function serializeElement(element: DiagramElement): string {
  if (element.kind === 'box') throw new DiagramFormatError(`Mermaid's C4 diagram has no plain box: ${element.id}`)
  if (element.kind === 'code') throw new DiagramFormatError(`Mermaid's C4 diagram has no code element: ${element.id}`)
  if (element.kind === 'infrastructureNode') {
    throw new DiagramFormatError(`Mermaid's C4 diagram has no infrastructure node: ${element.id}`)
  }
  if (element.kind === 'deploymentNode') {
    throw new DiagramFormatError(`Mermaid's C4 diagram has no deployment node: ${element.id}`)
  }
  const macro = ELEMENT_MACROS[element.kind] + (element.external ? '_Ext' : '')
  const optional = HAS_TECHNOLOGY.has(element.kind)
    ? [element.technology, element.description]
    : [element.description]
  return call(macro, [element.id, `"${element.name}"`], optional)
}

function serializeRelationship(relationship: Relationship): string {
  return call(
    'Rel',
    [relationship.from, relationship.to, `"${relationship.label ?? ''}"`],
    [relationship.technology],
  )
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const header = HEADERS[diagram.level]
  if (!header) throw new DiagramFormatError('Mermaid has no C4 code diagram')
  checkText(diagram.title, 'the title')
  // The title is written unquoted and parse trims it, so padding or emptiness would be lost.
  const title = diagram.title
  if (title !== undefined && (title.trim() === '' || title !== title.trim())) {
    throw new DiagramFormatError(
      'Mermaid cannot write an empty title or one with leading or trailing whitespace',
    )
  }
  for (const element of diagram.elements) {
    if (element.name === '') {
      throw new DiagramFormatError(`Mermaid cannot write an empty name for ${element.id}`)
    }
    checkText(element.name, `the name of ${element.id}`)
    checkText(element.description, `the description of ${element.id}`)
    checkText(element.technology, `the technology of ${element.id}`)
  }
  for (const relationship of diagram.relationships) {
    const what = `the relationship ${relationship.from} -> ${relationship.to}`
    checkText(relationship.label, what)
    checkText(relationship.technology, what)
  }
  const boundary = diagram.boundary
  if (boundary) {
    if (boundary.name === '') throw new DiagramFormatError('Mermaid cannot write an empty name for the boundary')
    checkText(boundary.name, 'the name of the boundary')
    // Mermaid draws no relationship to a boundary: it refuses the whole diagram.
    if (diagram.relationships.some((r) => r.from === boundary.id || r.to === boundary.id)) {
      throw new DiagramFormatError('Mermaid cannot write a relationship to or from a boundary')
    }
  }
  const enclosing = diagram.enclosing
  if (enclosing) {
    if (enclosing.name === '') throw new DiagramFormatError('Mermaid cannot write an empty name for the boundary around')
    checkText(enclosing.name, 'the name of the boundary around')
  }
  const members = new Set(boundary?.members)
  const around = new Set(enclosing?.members)
  const block = (b: Boundary, inside: string[]) => [`${BOUNDARY_MACROS[b.kind]}(${b.id}, "${b.name}") {`, ...inside.map((line) => `  ${line}`), '}']
  const boundaryBlock = () => block(boundary!, diagram.elements.filter((e) => members.has(e.id)).map(serializeElement))
  // The boundary around (J96) holds its members and the boundary: Mermaid nests them.
  const outerBlock = () => block(enclosing!, [...diagram.elements.filter((e) => around.has(e.id)).map(serializeElement), ...boundaryBlock()])
  const first = diagram.elements.find((e) => members.has(e.id) || around.has(e.id))
  // The members are written together, inside the boundary, where the first of them stands.
  const elements = diagram.elements.flatMap((element) => {
    if (!members.has(element.id) && !around.has(element.id)) return [serializeElement(element)]
    if (element !== first) return []
    return enclosing ? outerBlock() : boundaryBlock()
  })
  if (boundary && first === undefined) elements.push(...(enclosing ? outerBlock() : boundaryBlock()))
  const lines = [
    ...(diagram.title !== undefined ? [`title ${diagram.title}`] : []),
    ...elements,
    ...diagram.relationships.map(serializeRelationship),
  ]
  return [header, ...lines.map((line) => `  ${line}`)].join('\n') + '\n'
}

/**
 * The diagram made fit for Mermaid, for an export that must not fail: double quotes become single
 * ones, line breaks spaces, the title is trimmed, a plain box becomes a software system, code a
 * component and an infrastructure or deployment node a container (with its technology and description; C4's
 * deployment diagram, which has nodes, is not one the export writes), and relationships to or
 * from the boundary are left out (Mermaid refuses them).
 */
export function writableAsMermaid(diagram: Diagram): Diagram {
  const text = (value: string) => value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ')
  const optional = (value: string | undefined) => {
    const cleaned = value === undefined ? undefined : text(value).trim()
    return cleaned ? cleaned : undefined
  }
  const title = optional(diagram.title)
  const boundaryId = diagram.boundary?.id
  return {
    level: diagram.level,
    ...(title !== undefined && { title }),
    // Mermaid has no instance count and no dashed line (J84, J85).
    elements: diagram.elements.map(({ name, description, technology, instances: _instances, ...rest }) => ({
      ...rest,
      // Mermaid's C4 diagrams have neither a plain box, nor code, nor an infrastructure node: a
      // system, a component and a container.
      kind: MERMAID_KIND[rest.kind],
      name: text(name).trim() || rest.id,
      ...(optional(description) !== undefined && { description: optional(description) }),
      ...(optional(technology) !== undefined && { technology: optional(technology) }),
    })),
    relationships: diagram.relationships
      .filter((r) => r.from !== boundaryId && r.to !== boundaryId)
      .map(({ label, technology, line: _line, ...rest }) => ({
        ...rest,
        ...(optional(label) !== undefined && { label: optional(label) }),
        ...(optional(technology) !== undefined && { technology: optional(technology) }),
      })),
    ...(diagram.boundary && {
      boundary: { ...diagram.boundary, name: text(diagram.boundary.name).trim() || diagram.boundary.id },
    }),
    ...(diagram.enclosing && {
      enclosing: { ...diagram.enclosing, name: text(diagram.enclosing.name).trim() || diagram.enclosing.id },
    }),
  }
}

const ELEMENT_STATEMENTS: Record<string, { kind: ElementKind; external: boolean }> = {}
for (const [kind, macro] of Object.entries(ELEMENT_MACROS) as [MermaidKind, string][]) {
  ELEMENT_STATEMENTS[macro] = { kind, external: false }
  ELEMENT_STATEMENTS[`${macro}_Ext`] = { kind, external: true }
}

const STATEMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)$/
const BOUNDARY_OPEN = /^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*\{$/

/** Splits an argument list on commas outside quotes; `""` and empty become `undefined`. */
function parseArguments(text: string, line: number): (string | undefined)[] {
  const args: (string | undefined)[] = []
  let rest = text
  for (;;) {
    rest = rest.trimStart()
    let value: string
    if (rest.startsWith('"')) {
      const end = rest.indexOf('"', 1)
      if (end < 0) throw new DiagramFormatError('Unterminated string', line)
      value = rest.slice(1, end)
      rest = rest.slice(end + 1).trimStart()
    } else {
      const comma = rest.indexOf(',')
      value = (comma < 0 ? rest : rest.slice(0, comma)).trim()
      rest = comma < 0 ? '' : rest.slice(comma)
      if (value.includes('"')) throw new DiagramFormatError('Misplaced double quote', line)
      if (value.startsWith('$')) {
        throw new DiagramFormatError(`Named arguments are not supported: ${value}`, line)
      }
    }
    args.push(value === '' ? undefined : value)
    if (rest === '') return args
    if (!rest.startsWith(',')) throw new DiagramFormatError('Expected a comma', line)
    rest = rest.slice(1)
  }
}

function checkCount(
  macro: string,
  args: unknown[],
  min: number,
  max: number,
  line: number,
): void {
  if (args.length < min || args.length > max) {
    throw new DiagramFormatError(
      `${macro} takes ${min} to ${max} arguments, got ${args.length}`,
      line,
    )
  }
}

function parseId(value: string | undefined, line: number): string {
  if (value === undefined || !ELEMENT_ID.test(value)) {
    throw new DiagramFormatError(`Invalid element id: ${JSON.stringify(value ?? '')}`, line)
  }
  return value
}

function parse(text: string): Diagram {
  const lines = text.split('\n')
  let level: C4Level | undefined
  let title: string | undefined
  const elements: DiagramElement[] = []
  const relationships: Relationship[] = []
  let boundary: Boundary | undefined
  /** The boundary the boundary stands in (J96): Mermaid nests them. */
  let enclosing: Boundary | undefined
  /** The boundaries whose braces the lines are inside, the outermost first. */
  const open: Boundary[] = []

  lines.forEach((raw, index) => {
    const line = index + 1
    const content = raw.trim()
    if (content === '' || content.startsWith('%%')) return

    if (level === undefined) {
      const found = (Object.entries(HEADERS) as [C4Level, string][]).find(
        ([, header]) => header === content,
      )
      if (!found) {
        throw new DiagramFormatError(
          `Expected a C4Context, C4Container or C4Component header, got: ${content}`,
          line,
        )
      }
      level = found[0]
      return
    }

    const titleMatch = /^title(?:\s+(.*))?$/.exec(content)
    if (titleMatch) {
      if (title !== undefined) throw new DiagramFormatError('Duplicate title', line)
      const value = titleMatch[1]?.trim()
      if (!value) throw new DiagramFormatError('Empty title', line)
      title = value
      return
    }

    if (content === '}') {
      if (open.length === 0) throw new DiagramFormatError('Unexpected }', line)
      open.pop()
      return
    }

    const opening = BOUNDARY_OPEN.exec(content)
    if (opening) {
      const [, macro = '', argumentText = ''] = opening
      const kind = (Object.entries(BOUNDARY_MACROS) as [Boundary['kind'], string][]).find(([, m]) => m === macro)?.[0]
      if (!kind) throw new DiagramFormatError(`Unsupported boundary: ${macro}`, line)
      // One boundary, or one inside another (J96).
      if (open.length === 0 ? boundary !== undefined : open.length > 1 || enclosing !== undefined) {
        throw new DiagramFormatError('Only one boundary, or one inside another, is supported', line)
      }
      const args = parseArguments(argumentText, line)
      checkCount(macro, args, 2, 2, line)
      const name = args[1]
      if (name === undefined) throw new DiagramFormatError(`${macro} needs a name`, line)
      const opened = { id: parseId(args[0], line), kind, name, members: [] }
      if (open.length === 1) enclosing = boundary
      boundary = opened
      open.push(opened)
      return
    }

    const match = STATEMENT.exec(content)
    if (!match) throw new DiagramFormatError(`Unsupported statement: ${content}`, line)
    const [, macro = '', argumentText = ''] = match

    const elementStatement = ELEMENT_STATEMENTS[macro]
    if (elementStatement) {
      const { kind, external } = elementStatement
      const args = parseArguments(argumentText, line)
      const withTechnology = HAS_TECHNOLOGY.has(kind)
      checkCount(macro, args, 2, withTechnology ? 4 : 3, line)
      const id = parseId(args[0], line)
      const name = args[1]
      if (name === undefined) throw new DiagramFormatError(`${macro} needs a name`, line)
      const [technology, description] = withTechnology ? [args[2], args[3]] : [undefined, args[2]]
      elements.push({
        id,
        kind,
        name,
        ...(description !== undefined && { description }),
        ...(technology !== undefined && { technology }),
        ...(external && { external }),
      })
      open.at(-1)?.members.push(id)
      return
    }

    if (open.length > 0) throw new DiagramFormatError(`Only elements go inside a boundary: ${macro}`, line)
    if (macro === 'Rel') {
      const args = parseArguments(argumentText, line)
      checkCount(macro, args, 3, 4, line)
      const [, , label, technology] = args
      relationships.push({
        from: parseId(args[0], line),
        to: parseId(args[1], line),
        ...(label !== undefined && { label }),
        ...(technology !== undefined && { technology }),
      })
      return
    }

    throw new DiagramFormatError(`Unsupported statement: ${macro}`, line)
  })

  if (level === undefined) throw new DiagramFormatError('Missing C4 diagram header', lines.length)
  if (open.length > 0) throw new DiagramFormatError('The boundary is not closed with }', lines.length)
  const diagram: Diagram = {
    level,
    ...(title !== undefined && { title }),
    elements,
    relationships,
    ...(boundary && { boundary }),
    ...(enclosing && { enclosing }),
  }
  validateDiagram(diagram)
  return diagram
}

export const mermaidFormat: DiagramFormat = {
  id: 'mermaid',
  name: 'Mermaid',
  fileExtension: '.mmd',
  serialize,
  parse,
}
