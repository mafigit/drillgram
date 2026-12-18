import type { DiagramFormat } from '../diagram/format'
import { DiagramFormatError, ELEMENT_ID, nearestFillColour, validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement, DiagramFrame, Relationship } from '../diagram/model'
import { counted, leftOutCounted } from '../diagram/importReport'
import type { TextRead } from '../diagram/importReport'
import { isOperationText, parseAttribute, parseOperation, quotedName } from './members'
import { CLASSIFIER_KEYWORD, VISIBILITY_SIGN, tidyUmlElement } from './model'
import type { UmlAttribute, UmlClassifier, UmlConnection, UmlElement, UmlEnd, UmlOperation, UmlParameter } from './model'

// A Mermaid class diagram (mermaid.js.org/syntax/classDiagram.html), in both directions: what a
// view with the notation "UML class diagram" is written as, and what the import reads.
//
// Every class is a box with `uml` data; its keyword (`<<interface>>`, `<<enumeration>>`,
// `<<dataType>>`) says its metaclass, `<<abstract>>` that it is abstract, any other annotation is
// a stereotype. Members are written Mermaid's way (`+name : Type`, `+place(item : Item) Order`,
// `$` static, `*` abstract) and read in UML's too. A relationship's ends say its metaclass:
// `--|>` a generalization, `..|>` a realization, `..>` a dependency, `--` `-->` `*--` `o--` an
// association (navigable, composite, shared at that end); the texts in quotes at its ends are
// multiplicities, what follows the colon its label, with its technology in brackets. A box's
// description is a note for it.
//
// Mermaid has no place for these, which are left out: role names, an end that is not navigable,
// the modifiers `{readOnly}` and `{query}` (a brace ends a class there),
// a navigable end that also has a diamond, a classifier's visibility, colours and line styles,
// and the frame of the box the view is inside (the classes in it are written, without it).
// The import reads it true to what it says, as a drawing (J180): a namespace is a frame of the view
// round its classes, a note on its own a sticky note, a class filled as its `style`, its classes
// (`classDef`, `cssClass`, `:::`) give it, the nearest of ours. What only says how Mermaid draws
// it is left out and said, counted (`TextRead.left`): a direction other than top to bottom,
// styles of outlines and text, click actions and links (`click`, `link`, `callback`), the
// accessible title and description, the settings of a front matter.

/** The first line that says something, after a front matter (`---` … `---`): not empty, no comment, no Markdown fence. */
function firstStatement(text: string): string {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !line.startsWith('%%') && !line.startsWith('```'))
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    return end < 0 ? '' : (lines[end + 1] ?? '')
  }
  return lines[0] ?? ''
}

/** Whether a text is a Mermaid class diagram: it starts with `classDiagram` (or `classDiagram-v2`). */
export function isClassDiagram(text: string): boolean {
  return /^classDiagram(-v2)?(\s|$)/.test(firstStatement(text))
}

// Writing.

/** A text on one line with no double quote, as Mermaid can write it between quotes. */
const quotable = (value: string) => value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim()
/** A type as Mermaid writes its parameters: `List~Item~`. */
const mermaidType = (type: string) => type.replace(/</g, '~').replace(/>/g, '~')
/** A member on one line, with no brace that would end the class. */
const memberText = (value: string) => value.replace(/\s*[\r\n]+\s*/g, ' ').replace(/[{}]/g, '')

function writeTyped(feature: { name: string; type?: string; multiplicity?: string; defaultValue?: string }): string {
  return [
    quotedName(feature.name),
    feature.type !== undefined ? ` : ${mermaidType(feature.type)}` : '',
    feature.multiplicity !== undefined ? `[${feature.multiplicity}]` : '',
    feature.defaultValue !== undefined ? ` = ${feature.defaultValue}` : '',
  ].join('')
}

function writeAttribute(attribute: UmlAttribute): string {
  return memberText(
    [
      attribute.visibility ? VISIBILITY_SIGN[attribute.visibility] : '',
      attribute.isDerived ? '/' : '',
      writeTyped(attribute),
    ].join(''),
  ).concat(attribute.isStatic ? '$' : '')
}

const writeParameter = (parameter: UmlParameter) => `${parameter.direction ? `${parameter.direction} ` : ''}${writeTyped(parameter)}`

function writeOperation(operation: UmlOperation): string {
  return memberText(
    [
      operation.visibility ? VISIBILITY_SIGN[operation.visibility] : '',
      quotedName(operation.name),
      `(${(operation.parameters ?? []).map(writeParameter).join(', ')})`,
      operation.returnType !== undefined ? ` ${mermaidType(operation.returnType)}` : '',
    ].join(''),
  ).concat(operation.isStatic ? '$' : '', operation.isAbstract ? '*' : '')
}

/** The lines inside a class's braces: its annotations, then its literals, attributes and operations. */
function body(uml: UmlElement | undefined): string[] {
  if (!uml) return []
  const keyword = CLASSIFIER_KEYWORD[uml.metaclass]
  return [
    ...(keyword ? [`<<${keyword}>>`] : []),
    ...(uml.isAbstract ? ['<<abstract>>'] : []),
    ...(uml.stereotypes ?? []).map((stereotype) => `<<${quotable(stereotype)}>>`),
    ...(uml.literals ?? []).map(memberText),
    ...(uml.attributes ?? []).map(writeAttribute),
    ...(uml.operations ?? []).map(writeOperation),
  ]
}

/** What stands at an end: a diamond, or an arrow when it is navigable (and has none). */
function endMark(end: UmlEnd | undefined, side: 'left' | 'right'): string {
  if (end?.aggregation === 'composite') return '*'
  if (end?.aggregation === 'shared') return 'o'
  if (end?.navigable === true) return side === 'left' ? '<' : '>'
  return ''
}

/** The arrow between the two classes: what stands at the source, the line, what stands at the target. */
function arrow(uml: UmlConnection | undefined): string {
  // A relationship that is no UML one is drawn with its arrow, as on the canvas.
  if (!uml) return '-->'
  const dashed = uml.metaclass === 'Realization' || uml.metaclass === 'Dependency'
  const right =
    uml.metaclass === 'Generalization' || uml.metaclass === 'Realization'
      ? '|>'
      : uml.metaclass === 'Dependency'
        ? '>'
        : endMark(uml.target, 'right')
  return `${endMark(uml.source, 'left')}${dashed ? '..' : '--'}${right}`
}

function writeRelationship(relationship: Relationship): string {
  const { from, to, uml } = relationship
  const multiplicity = (end: UmlEnd | undefined) => (end?.multiplicity !== undefined ? `"${quotable(end.multiplicity)}"` : '')
  const [left, right] = [multiplicity(uml?.source), multiplicity(uml?.target)]
  const label = quotable(
    [relationship.label ?? '', relationship.technology !== undefined ? `[${relationship.technology}]` : ''].filter(Boolean).join(' '),
  )
  return `${from}${left ? ` ${left}` : ''} ${arrow(uml)} ${right ? `${right} ` : ''}${to}${label ? ` : ${label}` : ''}`
}

function writeClass(element: DiagramElement): string[] {
  const label = element.name !== element.id ? `["${quotable(element.name) || element.id}"]` : ''
  const inside = body(element.uml)
  const head = `class ${element.id}${label}`
  const lines = inside.length > 0 ? [`${head} {`, ...inside.map((line) => `  ${line}`), '}'] : [head]
  const description = element.description === undefined ? '' : element.description.replace(/"/g, "'").replace(/\r?\n/g, '\\n').trim()
  return description ? [...lines, `note for ${element.id} "${description}"`] : lines
}

/**
 * A diagram as a Mermaid class diagram. The frame of the box it is inside is not written, nor
 * what runs to it; text that Mermaid cannot hold in quotes (a double quote, a line break) is made
 * so.
 */
function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const boundary = diagram.boundary?.id
  const title = diagram.title === undefined ? '' : quotable(diagram.title)
  const lines = [
    ...diagram.elements.flatMap(writeClass),
    ...diagram.relationships.filter((r) => r.from !== boundary && r.to !== boundary).map(writeRelationship),
  ]
  return [...(title ? ['---', `title: ${title}`, '---'] : []), 'classDiagram', ...lines.map((line) => `  ${line}`)].join('\n') + '\n'
}

// Reading.

/** What the text says of a class, as it is read. */
interface Read {
  id: string
  name: string
  annotations: string[]
  members: { text: string; line: number }[]
  description?: string
}

const ID = '[A-Za-z_][A-Za-z0-9_]*'
/** `class Id`, `class Id~T~`, `class Id["Label"]`, `class Id:::css`, with `{` after it to open its body. */
const CLASS = new RegExp(`^class\\s+(${ID})(~[^~]*~)?(?:\\s*\\["([^"]*)"\\])?(?::::([\\w-]+))?\\s*(\\{)?\\s*(\\})?$`)
/** `<<interface>> Id`, an annotation outside the class. */
const ANNOTATED = new RegExp(`^<<\\s*([^>]+?)\\s*>>\\s*(${ID})$`)
/** `Id : +member`, a member outside the class. */
const MEMBER = new RegExp(`^(${ID})\\s*:\\s*(.+)$`)
/** `note for Id "text"`. */
const NOTE = new RegExp(`^note\\s+for\\s+(${ID})\\s+"(.*)"$`)
/**
 * A relationship: `A "1" *-- "many" B : label`. What stands at each end of the line (`<|`, `*`,
 * `o`, `<`; `|>`, `*`, `o`, `>`), the line (`--` solid, `..` dashed), the texts in quotes at the
 * ends, the label after the colon.
 */
const RELATION = new RegExp(
  `^(${ID})(~[^~]*~)?\\s*(?:"([^"]*)"\\s*)?(<\\||\\*|o(?=[-.])|<)?(--|\\.\\.)(\\|>|\\*|o(?=\\s)|>)?\\s*(?:"([^"]*)"\\s*)?(${ID})(~[^~]*~)?\\s*(?::\\s*(.*))?$`,
)
/** A style's properties, by name: `fill:#f9f,stroke:#333`. */
function properties(said: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const part of said.split(/[,;](?![^(]*\))/)) {
    const at = part.indexOf(':')
    if (at > 0) found.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim())
  }
  return found
}

const METACLASS_OF: Record<string, UmlClassifier> = {
  interface: 'Interface',
  enumeration: 'Enumeration',
  enum: 'Enumeration',
  datatype: 'DataType',
}

function umlOf(read: Read): UmlElement {
  let metaclass: UmlClassifier = 'Class'
  let isAbstract = false
  const stereotypes: string[] = []
  for (const annotation of read.annotations) {
    const word = annotation.toLowerCase().replace(/\s+/g, '')
    if (METACLASS_OF[word] && metaclass === 'Class') metaclass = METACLASS_OF[word]
    else if (word === 'abstract') isAbstract = true
    else stereotypes.push(annotation)
  }
  const attributes: UmlAttribute[] = []
  const operations: UmlOperation[] = []
  const literals: string[] = []
  for (const { text } of read.members) {
    if (isOperationText(text)) {
      operations.push(parseOperation(text, { mermaid: true }) ?? { name: text })
    } else if (metaclass === 'Enumeration' && new RegExp(`^${ID}$`).test(text)) {
      literals.push(text)
    } else {
      attributes.push(parseAttribute(text, { mermaid: true }) ?? { name: text })
    }
  }
  return tidyUmlElement({ metaclass, isAbstract, stereotypes, attributes, operations, literals })!
}

/** What a relationship line says, made into one of ours: its ends in its direction. */
function relationshipOf(match: RegExpExecArray): Relationship {
  const [, a = '', , cardinalityA, markA, line, markB, cardinalityB, b = '', , said] = match
  const dashed = line === '..'
  const triangle = markA === '<|' || markB === '|>'
  // The general end, and what a dependency depends on, is the target: drawn on the left, the two swap.
  const swap = markA === '<|' || (dashed && !triangle && markA === '<' && markB === undefined)
  const [from, to] = swap ? [b, a] : [a, b]
  const [fromMark, toMark] = swap ? [markB, markA] : [markA, markB]
  const [fromCardinality, toCardinality] = swap ? [cardinalityB, cardinalityA] : [cardinalityA, cardinalityB]
  const metaclass = triangle ? (dashed ? 'Realization' : 'Generalization') : dashed ? 'Dependency' : 'Association'
  const end = (mark: string | undefined, cardinality: string | undefined): UmlEnd | undefined => {
    const made: UmlEnd = {
      ...(cardinality?.trim() && { multiplicity: cardinality.trim() }),
      ...(metaclass === 'Association' && mark === '*' && { aggregation: 'composite' as const }),
      ...(metaclass === 'Association' && mark === 'o' && { aggregation: 'shared' as const }),
      ...(metaclass === 'Association' && (mark === '<' || mark === '>') && { navigable: true }),
    }
    return Object.keys(made).length > 0 ? made : undefined
  }
  const source = end(fromMark, fromCardinality)
  const target = end(toMark, toCardinality)
  const uml: UmlConnection = { metaclass, ...(source && { source }), ...(target && { target }) }
  const text = said?.trim() ?? ''
  const bracket = /^(.*?)\s*\[([^\]]*)\]$/.exec(text)
  const label = (bracket ? bracket[1]! : text).trim()
  const technology = bracket?.[2]?.trim()
  return { from, to, ...(label && { label }), ...(technology && { technology }), uml }
}

/** Reads a Mermaid class diagram for the import, with what it leaves out; throws `DiagramFormatError` with a 1-based `line`. */
export function readMermaidClass(text: string): TextRead {
  const lines = text.split('\n')
  const classes = new Map<string, Read>()
  /** The namespaces, each a frame round the classes made in it; the ones the lines are in, the innermost last. */
  const frames: DiagramFrame[] = []
  const inFrames: DiagramFrame[] = []
  /** The notes on their own, as sticky notes, in their order. */
  const notes: DiagramElement[] = []
  /** The fills of the classes, by their names; and of each class, its classes and its own. */
  const classFills = new Map<string, string>()
  const cssOf = new Map<string, string[]>()
  const ownFill = new Map<string, string>()
  const left = { direction: undefined as string | undefined, styles: 0, clicks: 0, accessible: new Set<'title' | 'description'>(), settings: false }
  let inDescription = false
  const styled = (said: Map<string, string>) => {
    if ([...said.keys()].some((key) => key !== 'fill')) left.styles++
  }
  const givenCss = (id: string, name: string) => cssOf.set(id, [...(cssOf.get(id) ?? []), name])
  const relationships: Relationship[] = []
  let title: string | undefined
  let started = false
  let frontMatter: 'before' | 'inside' | 'after' = 'before'
  /** The class whose body the lines are in. */
  let open: Read | undefined
  /** How many namespaces the lines are in. */
  let namespaces = 0

  const classNamed = (id: string, generic?: string): Read => {
    let found = classes.get(id)
    if (!found) {
      found = { id, name: id, annotations: [], members: [] }
      classes.set(id, found)
      inFrames.at(-1)?.members.push(id)
    }
    if (generic && found.name === id) found.name = `${id}<${generic.slice(1, -1)}>`
    return found
  }

  lines.forEach((raw, index) => {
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
      else if (content !== '' && !content.startsWith('#')) left.settings = true
      return
    }
    if (inDescription) {
      if (content.endsWith('}')) inDescription = false
      return
    }
    if (content === '' || content.startsWith('%%')) return
    if (!started) {
      if (!/^classDiagram(-v2)?$/.test(content)) throw new DiagramFormatError(`Expected classDiagram, got: ${content}`, line)
      started = true
      return
    }

    if (open) {
      if (content === '}') {
        open = undefined
        return
      }
      const annotation = /^<<\s*(.+?)\s*>>$/.exec(content)
      if (annotation) open.annotations.push(annotation[1]!)
      else open.members.push({ text: content, line })
      return
    }

    if (content === '}') {
      if (namespaces === 0) throw new DiagramFormatError('Unexpected }', line)
      namespaces--
      inFrames.pop()
      return
    }
    const namespace = /^namespace\s+(\S+)\s*\{$/.exec(content)
    if (namespace) {
      namespaces++
      const parent = inFrames.at(-1)
      const frame: DiagramFrame = { id: `namespace${frames.length + 1}`, name: namespace[1]!, ...(parent && { parent: parent.id }), members: [] }
      frames.push(frame)
      inFrames.push(frame)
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
    const css = /^cssClass\s+"([^"]*)"\s+([\w-]+)$/.exec(content)
    if (css) {
      for (const id of css[1]!.split(',')) if (id.trim()) givenCss(classNamed(id.trim()).id, css[2]!)
      return
    }
    const style = /^style\s+(\S+)\s+(.*)$/.exec(content)
    if (style) {
      const said = properties(style[2]!)
      if (said.has('fill')) ownFill.set(classNamed(style[1]!).id, said.get('fill')!)
      styled(said)
      return
    }
    if (/^(click|link|callback)\s/.test(content)) {
      left.clicks++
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

    const declared = CLASS.exec(content)
    if (declared) {
      const [, id = '', generic, label, css, opens, closes] = declared
      const read = classNamed(id, generic)
      if (label?.trim()) read.name = label.trim()
      if (css) givenCss(id, css)
      if (opens && !closes) open = read
      return
    }
    const annotated = ANNOTATED.exec(content)
    if (annotated) {
      classNamed(annotated[2]!).annotations.push(annotated[1]!)
      return
    }
    const note = NOTE.exec(content)
    if (note) {
      const said = note[2]!.replace(/\\n|<br\s*\/?>/g, '\n').trim()
      if (said) classNamed(note[1]!).description = said
      return
    }
    // A note on its own: a sticky note, as Mermaid draws it.
    const loose = /^note\s+"(.*)"$/.exec(content)
    if (loose) {
      const said = loose[1]!.replace(/\\n|<br\s*\/?>/g, '\n').trim()
      if (said) notes.push({ id: `note${notes.length + 1}`, kind: 'box', name: said, shape: 'stickyNote' })
      return
    }
    const relation = RELATION.exec(content)
    if (relation) {
      classNamed(relation[1]!, relation[2])
      classNamed(relation[8]!, relation[9])
      relationships.push(relationshipOf(relation))
      return
    }
    const member = MEMBER.exec(content)
    if (member) {
      const [, id = '', said = ''] = member
      const annotation = /^<<\s*(.+?)\s*>>$/.exec(said.trim())
      if (annotation) classNamed(id).annotations.push(annotation[1]!)
      else classNamed(id).members.push({ text: said.trim(), line })
      return
    }
    throw new DiagramFormatError(`Unsupported statement: ${content}`, line)
  })

  if (!started) throw new DiagramFormatError('Expected classDiagram')
  if (open) throw new DiagramFormatError(`The class ${(open as Read).id} is not closed`)
  /** A class's fill: its style's, else its last class's that has one, else the class `default`'s. */
  const fillOf = (id: string) => {
    const said = ownFill.get(id) ?? [...(cssOf.get(id) ?? [])].reverse().map((name) => classFills.get(name)).find((fill) => fill !== undefined) ?? classFills.get('default')
    return said === undefined ? undefined : nearestFillColour(said)
  }
  const elements: DiagramElement[] = [...classes.values()].map((read) => {
    if (!ELEMENT_ID.test(read.id)) throw new DiagramFormatError(`Invalid class id: ${JSON.stringify(read.id)}`)
    const fill = fillOf(read.id)
    return {
      id: read.id,
      kind: 'box' as const,
      name: read.name,
      ...(read.description !== undefined && { description: read.description }),
      ...(fill !== undefined && { fill }),
      uml: umlOf(read),
    }
  })
  // A note's id is none of a class's.
  const taken = new Set(elements.map((element) => element.id.toLowerCase()))
  for (const note of notes) {
    let id = note.id
    for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${note.id}_${n}`
    taken.add(id.toLowerCase())
    elements.push({ ...note, id })
  }
  const kept = frames.filter((frame) => frame.members.length > 0 || frames.some((other) => other.parent === frame.id))
  const diagram: Diagram = { level: 'context', ...(title !== undefined && { title }), elements, relationships, notation: 'umlClass', ...(kept.length > 0 && { frames: kept }) }
  validateDiagram(diagram)
  const accessible = left.accessible.size === 2 ? 'the accessible title and description' : left.accessible.has('title') ? 'the accessible title' : left.accessible.has('description') ? 'the accessible description' : undefined
  return {
    diagram,
    left: [
      left.direction !== undefined ? `the direction "${left.direction}"` : undefined,
      leftOutCounted(left.styles, 'style of outlines or text', 'styles of outlines or text'),
      left.clicks > 0 ? counted(left.clicks, 'click action or link', 'click actions and links') : undefined,
      accessible,
      left.settings ? 'the settings of its front matter' : undefined,
    ].filter((said): said is string => said !== undefined),
  }
}

function parse(text: string): Diagram {
  return readMermaidClass(text).diagram
}

/** Mermaid's class diagram, read and written. Not in `diagramFormats`: the Mermaid of a view with the notation "UML class diagram". */
export const mermaidClassFormat: DiagramFormat = {
  id: 'mermaid-class',
  name: 'Mermaid class diagram',
  fileExtension: 'mmd',
  serialize,
  parse,
}
