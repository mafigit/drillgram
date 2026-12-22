import type { C4Level } from '../index'
import { colourAsHex } from './cssColours'
import { leftOutCounted } from './importReport'
import type { TextRead } from './importReport'
import { mermaidC4Text, withoutComment, withoutDirectives } from './mermaidText'
import { canHaveShape, DiagramFormatError, ELEMENT_ID, nearestFillColour, nearestLineColour, tidyInstances, validateDiagram } from './model'
import type { Boundary, BoxShape, Diagram, DiagramElement, DiagramFrame, ElementKind, LineStyle, Relationship } from './model'
import { tableOf } from '../own'

// Mermaid's C4 diagrams as anyone writes them (mermaid.js.org/syntax/c4.html), read true to the
// input as the drawings' imports are: what the text says is kept wherever Drillgram has a place for
// it, the rest is said in words, counted (`TextRead.left`). `mermaidFormat.parse` stays the strict
// reader of what the export writes; a text the export wrote reads here as it reads there. A
// comment may follow a statement (`%%`); a directive (`%%{init: …}%%`) may go on over several
// lines. Names, descriptions, technologies, labels and the title are read as Mermaid's C4 renderer
// draws them (`mermaidC4Text`): a `<br>` is a new line, `#quot;` a quote; Markdown and other tags it
// draws as written, and so they stay. What the export writes it escapes so (`mermaidC4Escaped`).
// A `\"` in a text in quotes is a quote, as on Mermaid's develop branch.

/** The arguments that are texts to read, without their markup. */
const TEXTS: Params = ['label', 'descr', 'techn', 'type']

const HEADERS: Record<string, C4Level | 'dynamic'> = tableOf({
  C4Context: 'context',
  C4Container: 'container',
  C4Component: 'component',
  C4Dynamic: 'dynamic',
  C4Deployment: 'deployment',
})

type Params = readonly string[]
const ELEMENT_PARAMS: Params = ['alias', 'label', 'descr', 'sprite', 'tags', 'link']
const TECHNICAL_PARAMS: Params = ['alias', 'label', 'techn', 'descr', 'sprite', 'tags', 'link']
const NODE_PARAMS: Params = ['alias', 'label', 'type', 'descr', 'sprite', 'tags', 'link']
const BOUNDARY_PARAMS: Params = ['alias', 'label', 'tags', 'link']
const TYPED_BOUNDARY_PARAMS: Params = ['alias', 'label', 'type', 'tags', 'link']
const REL_PARAMS: Params = ['from', 'to', 'label', 'techn', 'descr', 'sprite', 'tags', 'link']
const INDEXED_REL_PARAMS: Params = ['index', ...REL_PARAMS]
const ELEMENT_STYLE_PARAMS: Params = ['elementName', 'bgColor', 'fontColor', 'borderColor', 'shadowing', 'shape', 'sprite', 'techn', 'legendText', 'legendSprite']
const ELEMENT_TAG_PARAMS: Params = ['tagStereo', ...ELEMENT_STYLE_PARAMS.slice(1)]
const REL_STYLE_PARAMS: Params = ['from', 'to', 'textColor', 'lineColor', 'offsetX', 'offsetY']
const REL_TAG_PARAMS: Params = ['tagStereo', 'textColor', 'lineColor', 'lineStyle', 'sprite', 'techn', 'legendText', 'legendSprite']
const LAYOUT_CONFIG_PARAMS: Params = ['c4ShapeInRow', 'c4BoundaryInRow']

/** Each element macro: its kind, whether external, its shape (a database, a queue). */
const ELEMENT_MACROS = new Map<string, { kind: ElementKind; external: boolean; shape?: BoxShape; params: Params }>()
for (const [base, kind, params] of [
  ['Person', 'person', ELEMENT_PARAMS],
  ['System', 'softwareSystem', ELEMENT_PARAMS],
  ['Container', 'container', TECHNICAL_PARAMS],
  ['Component', 'component', TECHNICAL_PARAMS],
] as const) {
  const shapes: [string, BoxShape | undefined][] = kind === 'person' ? [['', undefined]] : [['', undefined], ['Db', 'cylinder'], ['Queue', 'queue']]
  for (const [suffix, shape] of shapes) {
    for (const external of [false, true]) {
      ELEMENT_MACROS.set(`${base}${suffix}${external ? '_Ext' : ''}`, { kind, external, ...(shape && { shape }), params })
    }
  }
}

const NODE_MACROS: ReadonlySet<string> = new Set(['Deployment_Node', 'Node', 'Node_L', 'Node_R'])

type BoxKind = 'softwareSystem' | 'container' | 'enterprise' | 'plain'
const BOUNDARY_MACROS: Record<string, { kind: BoxKind; params: Params }> = tableOf({
  System_Boundary: { kind: 'softwareSystem', params: BOUNDARY_PARAMS },
  Container_Boundary: { kind: 'container', params: BOUNDARY_PARAMS },
  Enterprise_Boundary: { kind: 'enterprise', params: BOUNDARY_PARAMS },
  Boundary: { kind: 'plain', params: TYPED_BOUNDARY_PARAMS },
})

/** Each relationship macro: whether it runs back, both ways, with a direction for the layout, with an index. */
const REL_MACROS = new Map<string, { back: boolean; both: boolean; directed: boolean; indexed: boolean }>()
const DIRECTIONS = ['U', 'Up', 'D', 'Down', 'L', 'Left', 'R', 'Right', 'Neighbor']
for (const [base, both, indexed] of [['Rel', false, false], ['BiRel', true, false], ['RelIndex', false, true]] as const) {
  REL_MACROS.set(base, { back: false, both, directed: false, indexed })
  for (const direction of DIRECTIONS) REL_MACROS.set(`${base}_${direction}`, { back: false, both, directed: true, indexed })
  if (!both) {
    REL_MACROS.set(`${base}_Back`, { back: true, both, directed: false, indexed })
    REL_MACROS.set(`${base}_Back_Neighbor`, { back: true, both, directed: true, indexed })
  }
}

const LAYOUT_HINTS: ReadonlySet<string> = new Set([...DIRECTIONS.map((d) => `Lay_${d}`), 'Lay_Distance'])
const LEGENDS: ReadonlySet<string> = new Set(['SHOW_LEGEND', 'SHOW_FLOATING_LEGEND', 'LAYOUT_WITH_LEGEND'])
const LAYOUT_SETTINGS: ReadonlySet<string> = new Set([
  'LAYOUT_TOP_DOWN', 'LAYOUT_LEFT_RIGHT', 'LAYOUT_LANDSCAPE', 'LAYOUT_AS_SKETCH', 'HIDE_STEREOTYPE',
  'SHOW_PERSON_OUTLINE', 'SHOW_PERSON_PORTRAIT', 'SHOW_PERSON_SPRITE', 'HIDE_PERSON_SPRITE',
])

/** An instance count at the end of a node's description, as the export writes it: "Runs it [x1..10]". */
const INSTANCES = /^(.*?)\s*\[x([^[\]]+)\]$/s

const STATEMENT = /^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*)\)\s*(\{)?$/
const BARE = /^([A-Za-z_][A-Za-z0-9_]*)\s*(\{)?$/

/** An argument as written: by its place, or by its name (`$tags="v1"`). `""` and empty are `undefined`. */
interface Argument {
  name?: string
  value: string | undefined
}

function splitArguments(text: string, line: number): Argument[] {
  if (text.trim() === '') return []
  const args: Argument[] = []
  let rest = text
  for (;;) {
    rest = rest.trimStart()
    const named = /^\$([A-Za-z_][A-Za-z0-9_]*)\s*=\s*/.exec(rest)
    if (named) rest = rest.slice(named[0].length)
    let value: string
    if (rest.startsWith('"')) {
      // A `\"` is a quote in the text, as on Mermaid's develop branch.
      const quoted = /^"((?:[^"\\]|\\(?!")|\\")*)"/.exec(rest)
      if (!quoted) throw new DiagramFormatError('Unterminated string', line)
      value = quoted[1]!.replace(/\\"/g, '"')
      rest = rest.slice(quoted[0].length).trimStart()
    } else {
      const comma = rest.indexOf(',')
      value = (comma < 0 ? rest : rest.slice(0, comma)).trim()
      rest = comma < 0 ? '' : rest.slice(comma)
      if (value.includes('"')) throw new DiagramFormatError('Misplaced double quote', line)
    }
    args.push({ ...(named && { name: named[1] }), value: value === '' ? undefined : value })
    if (rest === '') return args
    if (!rest.startsWith(',')) throw new DiagramFormatError('Expected a comma', line)
    rest = rest.slice(1)
  }
}

/** The arguments by the names of the macro's parameters; those of other names are counted in `unknown`. */
function bind(macro: string, args: Argument[], params: Params, min: number, line: number, unknown: string[]): Record<string, string | undefined> {
  const bound: Record<string, string | undefined> = {}
  let place = 0
  for (const arg of args) {
    if (arg.name === undefined) {
      if (place >= params.length) throw new DiagramFormatError(`${macro} takes at most ${params.length} arguments`, line)
      bound[params[place++]!] = arg.value
    } else if (params.includes(arg.name)) bound[arg.name] = arg.value
    else unknown.push(`$${arg.name}`)
  }
  if (params.slice(0, min).some((name) => bound[name] === undefined)) {
    throw new DiagramFormatError(`${macro} needs ${params.slice(0, min).join(', ')}`, line)
  }
  for (const name of TEXTS) if (bound[name] !== undefined) bound[name] = mermaidC4Text(bound[name]!)
  return bound
}

function parseId(value: string | undefined, line: number): string {
  if (value === undefined || !ELEMENT_ID.test(value)) throw new DiagramFormatError(`Invalid element id: ${JSON.stringify(value ?? '')}`, line)
  return value
}

const tagsOf = (value: string | undefined) => (value ?? '').split('+').map((tag) => tag.trim()).filter((tag) => tag !== '')

/** Whether a colour the text gives reads as one: a value, a name of CSS, `rgb()`, or none at all. */
function readsAsColour(value: string): boolean {
  const said = value.trim().toLowerCase()
  return said === 'transparent' || said === 'none' || /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(colourAsHex(said))
}

type Style = Record<string, string | undefined>
const COLOUR_ARGUMENTS: ReadonlySet<string> = new Set(['bgColor', 'fontColor', 'borderColor', 'textColor', 'lineColor'])

/** A frame or a boundary as the text has it, before the reader decides which it becomes. */
interface Box {
  id: string
  kind: BoxKind
  name: string
  /** A plain `Boundary` that says its type. */
  typed: boolean
  parent?: Box
  /** Whether it stands in a deployment node. */
  inNode: boolean
  members: string[]
  boxes: Box[]
  tags: string[]
  link: boolean
}

interface ReadRelationship {
  relationship: Relationship
  /** Its ends as the statement writes them, which `UpdateRelStyle` names. */
  written: [string, string]
  tags: string[]
  sprite: boolean
  link: boolean
  line: number
}

interface ReadElement {
  element: DiagramElement
  tags: string[]
  sprite: boolean
  link: boolean
}

/** One `{` the lines stand inside: a boundary, a deployment node, or an accessible description. */
type Opened = { box: Box } | { node: string }

/** What the reader counts as left out, in the order it is said. */
const LEFT: [string, string, string][] = [
  ['directions', 'direction of a relationship', 'directions of relationships'],
  ['twoWay', 'two-way relationship drawn one way', 'two-way relationships drawn one way'],
  ['relDescriptions', 'description of a relationship', 'descriptions of relationships'],
  ['toFrames', 'relationship to or from a frame', 'relationships to or from a frame'],
  ['boundaryKinds', 'kind of boundary drawn as a frame', 'kinds of boundaries drawn as frames'],
  ['deploymentBoundaries', 'boundary in a deployment diagram', 'boundaries in a deployment diagram'],
  ['emptyBoundaries', 'empty boundary', 'empty boundaries'],
  ['borderColours', 'border colour', 'border colours'],
  ['boundaryColours', 'colour of a boundary', 'colours of boundaries'],
  ['fontColours', 'font colour', 'font colours'],
  ['shadows', 'shadow', 'shadows'],
  ['shapes', 'shape it has no place for', 'shapes it has no place for'],
  ['boldLines', 'bold line', 'bold lines'],
  ['lineStyles', 'line style it has no place for', 'line styles it has no place for'],
  ['unreadColours', 'colour it could not read', 'colours it could not read'],
  ['styleTechnologies', 'technology of a style', 'technologies of styles'],
  ['legendTexts', 'legend text', 'legend texts'],
  ['sprites', 'sprite', 'sprites'],
  ['links', 'link', 'links'],
  ['unstyledTags', 'tag with no style', 'tags with no style'],
  ['missingStyles', 'style for what the diagram does not have', 'styles for what the diagram does not have'],
  ['offsets', 'offset of a label', 'offsets of labels'],
  ['layoutSettings', 'layout setting', 'layout settings'],
  ['layoutHints', 'layout hint', 'layout hints'],
]
type Counter = (typeof LEFT)[number][0]

/**
 * Reads a Mermaid C4 diagram (C4Context, C4Container, C4Component, C4Dynamic, C4Deployment) as
 * anyone writes it: every element macro with its database and queue forms and `_Ext`, arguments
 * by place and by name, every relationship macro, boundaries of every kind, the styles and tags.
 * The first System_ or Container_Boundary that stands on the diagram itself and holds no other
 * boundary, or only one such that holds none (J96), is the diagram's boundary; every other boundary
 * a frame of the view. What has no place in Drillgram is counted in `left`. Throws a
 * `DiagramFormatError` with the line where the text does not read.
 */
export function readMermaidC4(source: string): TextRead {
  const { body: text, directives } = withoutDirectives(source)
  const lines = text.split('\n')
  const counts = new Map<Counter, number>()
  const count = (what: Counter, n = 1) => counts.set(what, (counts.get(what) ?? 0) + n)
  let header: C4Level | 'dynamic' | undefined
  let title: string | undefined
  let frontTitle: string | undefined
  let moreTitles = 0
  let legend = false
  let accessibleTitle = false
  let accessibleDescription = false
  let settings = directives
  const unknown: string[] = []

  const elements: ReadElement[] = []
  const relationships: ReadRelationship[] = []
  const boxes: Box[] = []
  const ids = new Set<string>()
  const opened: Opened[] = []
  /** A boundary or node written without its `{` on the line: the next line may open it. */
  let pending: Opened | undefined
  /** Inside `accDescr { … }`. */
  let describing = false
  const elementStyles: { target: string; style: Style }[] = []
  const elementTags = new Map<string, Style>()
  const relStyles: { from: string; to: string; style: Style }[] = []
  const relTags = new Map<string, Style>()

  const claim = (id: string, line: number) => {
    if (ids.has(id)) throw new DiagramFormatError(`Duplicate id: ${id}`, line)
    ids.add(id)
  }
  const innermostNode = () => {
    for (let at = opened.length - 1; at >= 0; at--) {
      const entry = opened[at]!
      if ('node' in entry) return entry.node
    }
    return undefined
  }
  const style = (args: Record<string, string | undefined>, from: number, params: Params): Style => {
    const found: Style = {}
    for (const name of params.slice(from)) {
      const value = args[name]
      if (value === undefined) continue
      if (COLOUR_ARGUMENTS.has(name) && !readsAsColour(value)) {
        count('unreadColours')
        continue
      }
      found[name] = value
    }
    return found
  }

  let index = 0
  // A front matter at the top: its title is the diagram's, anything else Mermaid's settings.
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((raw, at) => at > 0 && raw.trim() === '---')
    if (end < 0) throw new DiagramFormatError('The front matter is not closed with ---', lines.length)
    let other = false
    for (const raw of lines.slice(1, end)) {
      const titled = /^title:\s*(.*)$/.exec(raw)
      if (titled) {
        const value = titled[1]!.trim().replace(/^(["'])(.*)\1$/, '$2').trim()
        if (value !== '') frontTitle = value
      } else if (raw.trim() !== '' && !raw.trim().startsWith('#')) other = true
    }
    if (other) settings++
    index = end + 1
  }

  for (; index < lines.length; index++) {
    const line = index + 1
    // A comment may follow a statement; a title and the accessible texts take their whole line.
    const content = (describing || /^\s*(?:title|acc)/.test(lines[index]!) ? lines[index]! : withoutComment(lines[index]!, true)).trim()
    if (describing) {
      if (content.includes('}')) describing = false
      continue
    }
    if (content === '' || content.startsWith('%%')) continue

    if (header === undefined) {
      header = HEADERS[content]
      if (header === undefined) {
        // The import reads the other Mermaid types before this one (pastedKind.ts): name them too.
        throw new DiagramFormatError(
          `A Mermaid diagram starts with its type, such as C4Container, flowchart TD, classDiagram, sequenceDiagram or stateDiagram-v2. This one starts with "${content}".`,
          line,
        )
      }
      continue
    }

    if (content === '{' && pending) {
      opened.push(pending)
      pending = undefined
      continue
    }
    pending = undefined

    const titled = /^title(?:\s+(.*))?$/.exec(content)
    if (titled) {
      const value = mermaidC4Text(titled[1] ?? '').trim()
      if (value) {
        if (title === undefined) title = value
        else moreTitles++
      }
      continue
    }
    if (/^accTitle\s*:/.test(content)) {
      accessibleTitle = true
      continue
    }
    if (/^accDescr\s*:/.test(content)) {
      accessibleDescription = true
      continue
    }
    if (/^accDescr\s*\{/.test(content)) {
      accessibleDescription = true
      describing = !content.includes('}')
      continue
    }

    if (content === '}') {
      if (opened.pop() === undefined) throw new DiagramFormatError('Unexpected }', line)
      continue
    }

    const match = STATEMENT.exec(content) ?? BARE.exec(content)
    if (!match) throw new DiagramFormatError(`Unsupported statement: ${content}`, line)
    const macro = match[1]!
    const withArguments = match.length === 4
    const argumentText = withArguments ? match[2]! : ''
    const opens = (withArguments ? match[3] : match[2]) === '{'
    const open = (entry: Opened) => {
      if (opens) opened.push(entry)
      else pending = entry
    }

    if (LEGENDS.has(macro)) {
      legend = true
      continue
    }
    if (LAYOUT_SETTINGS.has(macro)) {
      count('layoutSettings')
      continue
    }
    if (LAYOUT_HINTS.has(macro)) {
      count('layoutHints')
      continue
    }
    if (!withArguments) throw new DiagramFormatError(`Unsupported statement: ${content}`, line)
    const args = splitArguments(argumentText, line)

    const elementMacro = ELEMENT_MACROS.get(macro)
    if (elementMacro) {
      const { kind, external, shape, params } = elementMacro
      if (opens) throw new DiagramFormatError(`Only a boundary or a deployment node holds what stands in braces: ${macro}`, line)
      const bound = bind(macro, args, params, 2, line, unknown)
      const id = parseId(bound.alias, line)
      claim(id, line)
      const inside = innermostNode()
      elements.push({
        element: {
          id,
          kind,
          name: bound.label!,
          ...(bound.descr !== undefined && { description: bound.descr }),
          ...(bound.techn !== undefined && { technology: bound.techn }),
          ...(external && { external }),
          ...(shape && { shape }),
          ...(inside !== undefined && { inside }),
        },
        tags: tagsOf(bound.tags),
        sprite: bound.sprite !== undefined,
        link: bound.link !== undefined,
      })
      const around = opened.at(-1)
      if (around && 'box' in around) around.box.members.push(id)
      continue
    }

    if (NODE_MACROS.has(macro)) {
      const bound = bind(macro, args, NODE_PARAMS, 2, line, unknown)
      const id = parseId(bound.alias, line)
      claim(id, line)
      const said = bound.descr
      // The instance count at the end of the description, as the export writes it.
      const counted = said === undefined ? null : INSTANCES.exec(said)
      const instances = counted ? tidyInstances(counted[2]) : undefined
      const description = instances !== undefined ? counted![1] || undefined : said
      const inside = innermostNode()
      elements.push({
        element: {
          id,
          kind: 'deploymentNode',
          name: bound.label!,
          ...(bound.type !== undefined && { technology: bound.type }),
          ...(description !== undefined && { description }),
          ...(instances !== undefined && { instances }),
          ...(inside !== undefined && { inside }),
        },
        tags: tagsOf(bound.tags),
        sprite: bound.sprite !== undefined,
        link: bound.link !== undefined,
      })
      const around = opened.at(-1)
      if (around && 'box' in around) around.box.members.push(id)
      open({ node: id })
      continue
    }

    const boundaryMacro = BOUNDARY_MACROS[macro]
    if (boundaryMacro) {
      const bound = bind(macro, args, boundaryMacro.params, 2, line, unknown)
      const id = parseId(bound.alias, line)
      claim(id, line)
      const around = opened.at(-1)
      const parent = around && 'box' in around ? around.box : undefined
      const box: Box = {
        id,
        kind: boundaryMacro.kind,
        name: bound.label!,
        typed: bound.type !== undefined,
        ...(parent && { parent }),
        inNode: innermostNode() !== undefined,
        members: [],
        boxes: [],
        tags: tagsOf(bound.tags),
        link: bound.link !== undefined,
      }
      parent?.boxes.push(box)
      boxes.push(box)
      open({ box })
      continue
    }

    const relMacro = REL_MACROS.get(macro)
    if (relMacro) {
      const bound = bind(macro, args, relMacro.indexed ? INDEXED_REL_PARAMS : REL_PARAMS, relMacro.indexed ? 3 : 2, line, unknown)
      const from = parseId(bound.from, line)
      const to = parseId(bound.to, line)
      const step = relMacro.indexed ? bound.index : undefined
      const label = step === undefined ? bound.label : bound.label === undefined ? step : `${step}: ${bound.label}`
      if (relMacro.directed) count('directions')
      if (relMacro.both) count('twoWay')
      if (bound.descr !== undefined) count('relDescriptions')
      relationships.push({
        relationship: {
          from: relMacro.back ? to : from,
          to: relMacro.back ? from : to,
          ...(label !== undefined && { label }),
          ...(bound.techn !== undefined && { technology: bound.techn }),
        },
        written: [from, to],
        tags: tagsOf(bound.tags),
        sprite: bound.sprite !== undefined,
        link: bound.link !== undefined,
        line,
      })
      continue
    }

    switch (macro) {
      case 'UpdateElementStyle': {
        const bound = bind(macro, args, ELEMENT_STYLE_PARAMS, 1, line, unknown)
        elementStyles.push({ target: bound.elementName!, style: style(bound, 1, ELEMENT_STYLE_PARAMS) })
        continue
      }
      case 'AddElementTag': {
        const bound = bind(macro, args, ELEMENT_TAG_PARAMS, 1, line, unknown)
        elementTags.set(bound.tagStereo!, { ...elementTags.get(bound.tagStereo!), ...style(bound, 1, ELEMENT_TAG_PARAMS) })
        continue
      }
      case 'UpdateRelStyle': {
        const bound = bind(macro, args, REL_STYLE_PARAMS, 2, line, unknown)
        relStyles.push({ from: bound.from!, to: bound.to!, style: style(bound, 2, REL_STYLE_PARAMS) })
        continue
      }
      case 'AddRelTag': {
        const bound = bind(macro, args, REL_TAG_PARAMS, 1, line, unknown)
        relTags.set(bound.tagStereo!, { ...relTags.get(bound.tagStereo!), ...style(bound, 1, REL_TAG_PARAMS) })
        continue
      }
      case 'UpdateLayoutConfig':
        bind(macro, args, LAYOUT_CONFIG_PARAMS, 0, line, unknown)
        count('layoutSettings')
        continue
    }
    throw new DiagramFormatError(`Unsupported statement: ${macro}`, line)
  }

  if (header === undefined) throw new DiagramFormatError('Missing C4 diagram header', lines.length)
  if (describing) throw new DiagramFormatError('The accessible description is not closed with }', lines.length)
  if (opened.length > 0) throw new DiagramFormatError('A boundary or deployment node is not closed with }', lines.length)

  const kinds = new Set(elements.map(({ element }) => element.kind))
  const level: C4Level = header !== 'dynamic' ? header : kinds.has('component') ? 'component' : kinds.has('container') ? 'container' : 'context'

  // The boundary: the first System_ or Container_Boundary on the diagram itself that holds no other
  // boundary, or one such inside it (J96), which is then the boundary and it the one around.
  const framable = (box: Box) => box.kind === 'softwareSystem' || box.kind === 'container'
  const chosen =
    level === 'deployment'
      ? undefined
      : boxes.find((box) => box.parent === undefined && !box.inNode && framable(box) && (box.boxes.length === 0 || (box.boxes.length === 1 && framable(box.boxes[0]!) && box.boxes[0]!.boxes.length === 0)))
  const inner = chosen?.boxes[0]
  const asBoundary = (box: Box): Boundary => ({ id: box.id, kind: box.kind as Boundary['kind'], name: box.name, members: box.members })
  const boundary = chosen && asBoundary(inner ?? chosen)
  const enclosing = inner && asBoundary(chosen!)
  const others = boxes.filter((box) => box !== chosen && box !== inner)
  const frames: DiagramFrame[] = []
  if (level === 'deployment') count('deploymentBoundaries', others.length)
  else {
    const deep = (box: Box): number => box.members.length + box.boxes.reduce((sum, child) => sum + deep(child), 0)
    for (const box of others) {
      frames.push({ id: box.id, name: box.name, ...(box.parent && { parent: box.parent.id }), members: box.members })
      if (box.kind !== 'plain' || box.typed) count('boundaryKinds')
      if (deep(box) === 0) count('emptyBoundaries')
    }
  }
  const ends = new Set([...elements.map(({ element }) => element.id), ...(boundary ? [boundary.id] : [])])

  // Relationships, each to known ends; those to a frame have no place.
  const kept: ReadRelationship[] = []
  for (const read of relationships) {
    const { from, to } = read.relationship
    for (const end of [from, to]) {
      if (!ids.has(end)) throw new DiagramFormatError(`Relationship ${from} -> ${to} refers to an unknown element: ${end}`, read.line)
    }
    if (ends.has(from) && ends.has(to)) kept.push(read)
    else count('toFrames')
  }

  // The styles: by tag, in the order of the tags, then by name.
  const used = new Set<object>()
  const styled = (tags: string[], byTag: Map<string, Style>, own: Style[]): Style => {
    const merged: Style = {}
    for (const tag of tags) {
      const found = byTag.get(tag)
      if (found === undefined) count('unstyledTags')
      else Object.assign(merged, found)
    }
    for (const style of own) Object.assign(merged, style)
    return merged
  }
  const ownStyles = (id: string) =>
    elementStyles.filter((entry) => {
      if (entry.target !== id) return false
      used.add(entry)
      return true
    })
  const sayStyled = (style: Style, sprite: boolean, link: boolean) => {
    if (style.fontColor !== undefined || style.textColor !== undefined) count('fontColours')
    if (style.shadowing !== undefined && style.shadowing.trim().toLowerCase() !== 'false') count('shadows')
    if (sprite || style.sprite !== undefined) count('sprites')
    if (style.techn !== undefined) count('styleTechnologies')
    if (style.legendText !== undefined || style.legendSprite !== undefined) count('legendTexts')
    if (link) count('links')
  }

  const diagramElements = elements.map(({ element, tags, sprite, link }): DiagramElement => {
    const style = styled(tags, elementTags, ownStyles(element.id).map((entry) => entry.style))
    sayStyled(style, sprite, link)
    const background = style.bgColor !== undefined ? nearestFillColour(style.bgColor) : undefined
    const fill = style.bgColor !== undefined ? background : style.borderColor !== undefined ? nearestFillColour(style.borderColor) : undefined
    if (style.bgColor !== undefined && style.borderColor !== undefined) count('borderColours')
    let shape = element.shape
    if (style.shape !== undefined) {
      const said = style.shape.replace(/\s/g, '').replace(/\(\)$/, '')
      if (said === 'EightSidedShape' && canHaveShape(element.kind)) shape = 'octagon'
      else count('shapes')
    }
    const { shape: _shape, ...rest } = element
    return { ...rest, ...(shape !== undefined && { shape }), ...(fill !== undefined && { fill }) }
  })

  for (const box of boxes) {
    const style = styled(box.tags, elementTags, ownStyles(box.id).map((entry) => entry.style))
    sayStyled(style, false, box.link)
    if (style.shape !== undefined) count('shapes')
    const frame = frames.find((f) => f.id === box.id)
    const given = [style.borderColor, style.bgColor].filter((colour) => colour !== undefined)
    if (frame && given.length > 0) {
      const colour = nearestLineColour(given[0]!)
      if (colour !== undefined) frame.colour = colour
      if (given.length > 1) count('boundaryColours')
    } else if (given.length > 0) count('boundaryColours', given.length)
  }

  const diagramRelationships = kept.map(({ relationship, written, tags, sprite, link }): Relationship => {
    const own = relStyles.filter((entry) => {
      if (entry.from !== written[0] || entry.to !== written[1]) return false
      used.add(entry)
      return true
    })
    const style = styled(tags, relTags, own.map((entry) => entry.style))
    sayStyled(style, sprite, link)
    const colour = style.lineColor !== undefined ? nearestLineColour(style.lineColor) : undefined
    let line: LineStyle | undefined
    if (style.lineStyle !== undefined) {
      const said = style.lineStyle.replace(/\s/g, '').replace(/\(\)$/, '')
      if (said === 'DashedLine') line = 'dashed'
      else if (said === 'DottedLine') line = 'dotted'
      else if (said === 'BoldLine') count('boldLines')
      else if (said !== 'SolidLine') count('lineStyles')
    }
    return { ...relationship, ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) }
  })
  // A relationship to a frame is left out, not its style: it is said once, as the relationship.
  for (const read of relationships) {
    if (kept.includes(read)) continue
    for (const entry of relStyles) if (entry.from === read.written[0] && entry.to === read.written[1]) used.add(entry)
  }
  for (const entry of relStyles) if (used.has(entry) && (entry.style.offsetX !== undefined || entry.style.offsetY !== undefined)) count('offsets')
  count('missingStyles', [...elementStyles, ...relStyles].filter((entry) => !used.has(entry)).length)

  const diagram: Diagram = {
    level,
    ...((title ?? frontTitle) !== undefined && { title: (title ?? frontTitle)! }),
    elements: diagramElements,
    relationships: diagramRelationships,
    ...(boundary && { boundary }),
    ...(enclosing && { enclosing }),
    ...(frames.length > 0 && { frames }),
  }
  validateDiagram(diagram)

  if (title !== undefined && frontTitle !== undefined) moreTitles++
  const unknownNames = [...new Set(unknown)]
  const left = [
    ...(header === 'dynamic' ? [`that it is a dynamic diagram (read as a ${level} diagram)`] : []),
    ...LEFT.map(([what, one, many]) => leftOutCounted(counts.get(what) ?? 0, one, many)),
    ...(legend ? ['the legend'] : []),
    leftOutCounted(moreTitles, 'more title', 'more titles'),
    ...(accessibleTitle ? ['the accessible title'] : []),
    ...(accessibleDescription ? ['the accessible description'] : []),
    leftOutCounted(settings, "setting of Mermaid's", "settings of Mermaid's"),
    ...(unknown.length > 0 ? [`${leftOutCounted(unknown.length, 'argument it has no place for', 'arguments it has no place for')} (${unknownNames.join(', ')})`] : []),
  ].filter((said): said is string => said !== undefined)
  return { diagram, left }
}
