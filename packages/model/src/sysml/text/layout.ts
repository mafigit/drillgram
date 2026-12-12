import { isSysmlToken, isTrivia, nameValue, stringValue } from './cst'
import { sysmlComment, sysmlString } from './writer'
import type { SysmlNode } from './cst'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlEditTarget, SysmlTextEditor } from './editor'
import type { SysmlTextMemberDescription } from './writer'

// Where each view draws the elements of a SysML v2 text (SysML 3/10), kept in the text as
// SysML v2 metadata of our own: a `metadata def DiagramLayout` and one metadata usage of it per
// view, in one package at the end of the file that can be deleted as a whole. It changes no
// element of the model, and other tools read it as plain metadata:
//
//     package DiagramLayouts {
//         doc /* … */
//         metadata def DiagramLayout {
//             attribute viewName : ScalarValues::String;
//             attribute boxes : Base::Anything[0..*] ordered nonunique;
//         }
//         metadata DiagramLayout {
//             viewName = "Vehicles";
//             boxes = (
//                 ("Vehicles::Car", 40, 40, 160, 80),
//                 ("Vehicles::Engine", 260, 40, 160, 80)
//             );
//         }
//     }
//
// - An element is named by its qualified name as a string, the names unquoted and joined by
//   `::`, as `SysmlTextElement.qualifiedName` gives it: a name that no longer resolves is not a
//   broken reference for another tool, only a place nobody reads.
// - Each element is a row: its name, x, y, width and height. The rows are sequences inside a
//   sequence, which SysML v2 flattens: the values stay plain literals, which metadata takes.
// - Positions are kept to a hundredth.

export const SYSML_LAYOUT_PACKAGE = 'DiagramLayouts'
/** The shape of a box with no outline of its own where its metaclass gives one (`SysmlBoxData.shape`). */
export const SYSML_NO_SHAPE = 'none'
export const SYSML_LAYOUT_DEFINITION = 'DiagramLayout'

/** Where a view draws one element. */
export interface SysmlBoxPlace {
  /** Its qualified name, names unquoted, joined by `::`: `Vehicles::Front Wheel`. */
  element: string
  x: number
  y: number
  width: number
  height: number
}

export interface SysmlViewLayout {
  /** The name of the view. */
  view: string
  boxes: SysmlBoxPlace[]
  /** On the view inside a box: whether the box around it is drawn as a boundary (`View.enclosing`, J96), where it is switched. */
  enclosing?: boolean
}

/**
 * What a diagram draws of a box that SysML has no word for (SysML 3/10): its id, its C4 kind and
 * what C4 says of it, or that it is no SysML element at all (a C4 person written as a part). Only
 * the parts said are written; the element is named as a layout's row names it.
 */
export interface SysmlBoxData {
  element: string
  id: string
  kind: string
  /** `false`: the box has no SysML data; the text writes it as a part. */
  sysml?: false
  description?: string
  technology?: string
  external?: true
  instances?: string
  /**
   * `boundary`: the frame of the diagram (C4's boundary), written as a part around its members;
   * `enclosing`: the box around that frame (J96), written as a part around it and its siblings.
   */
  role?: 'boundary' | 'enclosing'
  /** The colour its card is filled with (`DiagramElement.fill`). */
  fill?: string
  /**
   * Its outline, where it is not the one its metaclass gives (`DiagramElement.shape`); `none`
   * (`SYSML_NO_SHAPE`) where its metaclass gives one and it has none of its own: a package that
   * lost its folder is a plain box.
   */
  shape?: string
  /** The names of its icons, by a space between them (`DiagramElement.icons`). */
  icons?: string
}

/**
 * A line the diagram draws that is no SysML relationship, written as a dependency: its ends by
 * qualified names, and what C4 says of it. With `metaclass`, a line of SysML that the text writes
 * itself (a specialization, a dependency) and that is drawn with a colour or a line of its own.
 */
export interface SysmlLineData {
  source: string
  target: string
  label?: string
  technology?: string
  /** The line is SysML's, of this metaclass: the row only says how it is drawn. */
  metaclass?: string
  /** `Relationship.colour`. */
  colour?: string
  /** `Relationship.line`: dashed or dotted. */
  style?: string
}

/**
 * A row of a compartment that the text writes as a member and the import would read as a box: a
 * port of the compartment "ports", a parameter of the compartment "parameters" (SysML 6/10: else a pin).
 */
export interface SysmlRowData {
  /** The member's qualified name, as a layout's row names a box. */
  element: string
  compartment: 'ports' | 'parameters'
}

/**
 * The kind of a message of a sequence view (SysML 7/10) where it is not SysML's own: SysML 2.0 has no
 * word for a synchronous call or a reply (its message is a transfer, asynchronous), so a message drawn
 * as one is said here. The message is named by its sequence, the qualified name of the box its
 * messages stand in (`""`: the top of the file), and its `place` among them, from 1, in the order the
 * sequence view draws them.
 */
export interface SysmlMessageData {
  sequence: string
  place: number
  kind: string
}

/** The diagram's level and notation, where they are not an import's: a context diagram in the SysML general view. */
export interface SysmlViewData {
  level: string
  notation?: string
}

/** Everything the package at the end of the text keeps: the layout, and what the diagram draws beyond SysML. */
export interface SysmlDrawing {
  views: SysmlViewLayout[]
  view?: SysmlViewData
  boxes?: SysmlBoxData[]
  lines?: SysmlLineData[]
  rows?: SysmlRowData[]
  messages?: SysmlMessageData[]
}

export const SYSML_DRAWING_DEFINITIONS = { view: 'DiagramView', box: 'DiagramBox', line: 'DiagramLine', row: 'DiagramRow', message: 'DiagramMessage' } as const
type DrawingKind = keyof typeof SYSML_DRAWING_DEFINITIONS

const DOC = 'Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout.'
const MORE = 'Its other metadata says what the diagram draws beyond SysML: the kind of a box, a line that is no relationship of SysML.'

const STRING = 'ScalarValues::String'
const BOOLEAN = 'ScalarValues::Boolean'
const INTEGER = 'ScalarValues::Integer'
/**
 * The features of each definition of ours beyond the layout, with their types: the first ones are
 * said always. Those marked `later` came after the first texts were written: a definition lists
 * them only where a usage says them, so that a text written before them stays as it was.
 */
const FEATURES: Record<DrawingKind, [name: string, type: string, always: boolean, later?: true][]> = {
  view: [['level', STRING, true], ['notation', STRING, false]],
  box: [
    ['element', STRING, true], ['id', STRING, true], ['kind', STRING, true], ['sysml', BOOLEAN, false], ['description', STRING, false], ['technology', STRING, false], ['external', BOOLEAN, false], ['instances', STRING, false], ['role', STRING, false],
    ['fill', STRING, false, true], ['shape', STRING, false, true], ['icons', STRING, false, true],
  ],
  line: [['source', STRING, true], ['target', STRING, true], ['label', STRING, false], ['technology', STRING, false], ['metaclass', STRING, false, true], ['colour', STRING, false, true], ['style', STRING, false, true]],
  row: [['element', STRING, true], ['compartment', STRING, true]],
  message: [['sequence', STRING, true], ['place', INTEGER, true], ['kind', STRING, true]],
}

function number(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`A position must be a finite number, not ${value}.`)
  const rounded = Math.round(value * 100) / 100
  return rounded === 0 ? '0' : String(rounded)
}

/** The package of the layout, as SysML v2 text, with a line end of its own (`\n` unless said otherwise) and no line end after it. */
export function sysmlLayoutText(views: SysmlViewLayout[], eol = '\n'): string {
  return drawingText({ views }, eol)
}

/** The package at the end of the text: the layout and what the diagram draws beyond SysML; undefined when there is nothing to say. */
export function sysmlDrawingText(drawing: SysmlDrawing, eol = '\n'): string | undefined {
  const empty = drawing.views.length === 0 && drawing.view === undefined && (drawing.boxes ?? []).length === 0 && (drawing.lines ?? []).length === 0 && (drawing.rows ?? []).length === 0 && (drawing.messages ?? []).length === 0
  return empty ? undefined : drawingText(drawing, eol)
}

function drawingText(drawing: SysmlDrawing, eol: string): string {
  const boxes = drawing.boxes ?? []
  const lines = drawing.lines ?? []
  const rows = drawing.rows ?? []
  const messages = drawing.messages ?? []
  const more = drawing.view !== undefined || boxes.length > 0 || lines.length > 0 || rows.length > 0 || messages.length > 0
  const out = [`package ${SYSML_LAYOUT_PACKAGE} {`, `    doc ${sysmlComment(more ? `${DOC} ${MORE}` : DOC)}`, `    metadata def ${SYSML_LAYOUT_DEFINITION} {`]
  out.push('        attribute viewName : ScalarValues::String;', '        attribute boxes : Base::Anything[0..*] ordered nonunique;')
  // Said only where a view says it, as the features of ours added after the first texts.
  if (drawing.views.some((view) => view.enclosing !== undefined)) out.push(`        attribute enclosing : ${BOOLEAN}[0..1];`)
  out.push('    }')
  const usages: Record<DrawingKind, object[]> = { view: drawing.view === undefined ? [] : [drawing.view], box: boxes, line: lines, row: rows, message: messages }
  const used = (['view', 'box', 'line', 'row', 'message'] as const).filter((kind) => usages[kind].length > 0)
  for (const kind of used) {
    out.push(`    metadata def ${SYSML_DRAWING_DEFINITIONS[kind]} {`)
    for (const [name, type, always, later] of FEATURES[kind]) {
      if (later && !usages[kind].some((values) => (values as Record<string, unknown>)[name] !== undefined)) continue
      out.push(`        attribute ${name} : ${type}${always ? '' : '[0..1]'};`)
    }
    out.push('    }')
  }
  for (const view of drawing.views) {
    out.push(`    metadata ${SYSML_LAYOUT_DEFINITION} {`, `        viewName = ${sysmlString(view.view)};`)
    if (view.boxes.length === 0) out.push('        boxes = ();')
    else {
      out.push('        boxes = (')
      view.boxes.forEach((box, index) => {
        const row = [sysmlString(box.element), number(box.x), number(box.y), number(box.width), number(box.height)].join(', ')
        out.push(`            (${row})${index < view.boxes.length - 1 ? ',' : ''}`)
      })
      out.push('        );')
    }
    if (view.enclosing !== undefined) out.push(`        enclosing = ${String(view.enclosing)};`)
    out.push('    }')
  }
  const usage = (kind: DrawingKind, values: object) => {
    out.push(`    metadata ${SYSML_DRAWING_DEFINITIONS[kind]} {`)
    for (const [name] of FEATURES[kind]) {
      const value = (values as Record<string, unknown>)[name]
      if (value === undefined) continue
      out.push(`        ${name} = ${typeof value === 'boolean' || typeof value === 'number' ? String(value) : sysmlString(String(value))};`)
    }
    out.push('    }')
  }
  if (drawing.view !== undefined) usage('view', drawing.view)
  for (const box of boxes) usage('box', box)
  for (const line of lines) usage('line', line)
  for (const row of rows) usage('row', row)
  for (const message of messages) usage('message', message)
  out.push('}')
  return out.join(eol)
}

/** The package of the layout as a member for `writeSysml`, written last. */
export function sysmlLayoutMember(views: SysmlViewLayout[]): SysmlTextMemberDescription {
  return { kind: 'text', text: sysmlLayoutText(views) }
}

/** Whether an element is the package of the layout: `package DiagramLayouts` with `metadata def DiagramLayout` in it. */
export function isSysmlLayoutPackage(element: SysmlTextElement): boolean {
  return (
    element.owner === undefined &&
    element.metaclass === 'Package' &&
    element.name === SYSML_LAYOUT_PACKAGE &&
    element.members.some((member) => member.metaclass === 'MetadataDefinition' && member.name === SYSML_LAYOUT_DEFINITION)
  )
}

/** The layout kept in a text, view by view, in the order of the text. Rows that are not a name and four numbers are skipped. */
export function readSysmlLayout(document: SysmlTextDocument): SysmlViewLayout[] {
  return metadataOf(document, SYSML_LAYOUT_DEFINITION).map((features) => {
    const name = features.get('viewName') ?? []
    const enclosing = features.get('enclosing') ?? []
    return {
      view: typeof name[0] === 'string' ? name[0] : '',
      boxes: rows(features.get('boxes') ?? []),
      ...(enclosing.length === 1 && typeof enclosing[0] === 'boolean' && { enclosing: enclosing[0] }),
    }
  })
}

/** All the package at the end of a text keeps: the layout, and what the diagram draws beyond SysML. What does not read as ours is skipped. */
export function readSysmlDrawing(document: SysmlTextDocument): SysmlDrawing {
  const one = (features: Map<string, Literal[]>, name: string) => {
    const values = features.get(name)
    return values?.length === 1 ? values[0] : undefined
  }
  const text = (features: Map<string, Literal[]>, name: string) => {
    const value = one(features, name)
    return typeof value === 'string' ? value : undefined
  }
  const drawing: SysmlDrawing = { views: readSysmlLayout(document) }
  const view = metadataOf(document, SYSML_DRAWING_DEFINITIONS.view)[0]
  const level = view === undefined ? undefined : text(view, 'level')
  if (view !== undefined && level !== undefined) {
    const notation = text(view, 'notation')
    drawing.view = { level, ...(notation !== undefined && { notation }) }
  }
  const boxes = metadataOf(document, SYSML_DRAWING_DEFINITIONS.box).flatMap((features): SysmlBoxData[] => {
    const [element, id, kind] = [text(features, 'element'), text(features, 'id'), text(features, 'kind')]
    if (element === undefined || id === undefined || kind === undefined) return []
    const [description, technology, instances, role] = [text(features, 'description'), text(features, 'technology'), text(features, 'instances'), text(features, 'role')]
    const [fill, shape, icons] = [text(features, 'fill'), text(features, 'shape'), text(features, 'icons')]
    return [
      {
        element,
        id,
        kind,
        ...(one(features, 'sysml') === false && { sysml: false as const }),
        ...(description !== undefined && { description }),
        ...(technology !== undefined && { technology }),
        ...(one(features, 'external') === true && { external: true as const }),
        ...(instances !== undefined && { instances }),
        ...((role === 'boundary' || role === 'enclosing') && { role }),
        ...(fill !== undefined && { fill }),
        ...(shape !== undefined && { shape }),
        ...(icons !== undefined && { icons }),
      },
    ]
  })
  if (boxes.length > 0) drawing.boxes = boxes
  const lines = metadataOf(document, SYSML_DRAWING_DEFINITIONS.line).flatMap((features): SysmlLineData[] => {
    const [source, target, label, technology] = [text(features, 'source'), text(features, 'target'), text(features, 'label'), text(features, 'technology')]
    const [metaclass, colour, style] = [text(features, 'metaclass'), text(features, 'colour'), text(features, 'style')]
    if (source === undefined || target === undefined) return []
    return [
      {
        source,
        target,
        ...(label !== undefined && { label }),
        ...(technology !== undefined && { technology }),
        ...(metaclass !== undefined && { metaclass }),
        ...(colour !== undefined && { colour }),
        ...(style !== undefined && { style }),
      },
    ]
  })
  if (lines.length > 0) drawing.lines = lines
  const rows = metadataOf(document, SYSML_DRAWING_DEFINITIONS.row).flatMap((features): SysmlRowData[] => {
    const [element, compartment] = [text(features, 'element'), text(features, 'compartment')]
    return element === undefined || (compartment !== 'ports' && compartment !== 'parameters') ? [] : [{ element, compartment }]
  })
  if (rows.length > 0) drawing.rows = rows
  const messages = metadataOf(document, SYSML_DRAWING_DEFINITIONS.message).flatMap((features): SysmlMessageData[] => {
    const [sequence, place, kind] = [text(features, 'sequence'), one(features, 'place'), text(features, 'kind')]
    return sequence === undefined || kind === undefined || typeof place !== 'number' || !Number.isInteger(place) || place < 1 ? [] : [{ sequence, place, kind }]
  })
  if (messages.length > 0) drawing.messages = messages
  return drawing
}

type Literal = string | number | boolean | undefined

/** The metadata usages of a definition of ours, in the order of the text: each feature set in its body, by name, as literals. */
function metadataOf(document: SysmlTextDocument, definition: string): Map<string, Literal[]>[] {
  const found: Map<string, Literal[]>[] = []
  for (const element of document.all()) {
    if (element.metaclass !== 'MetadataUsage') continue
    const typing = element.references.find((reference) => reference.role === 'typing')
    const last = typing?.path[typing.path.length - 1]
    if (last?.[last.length - 1] !== definition) continue
    const features = new Map<string, Literal[]>()
    for (const member of element.members) {
      const expression = member.value?.expression
      if (member.effectiveName !== undefined && expression !== undefined && !features.has(member.effectiveName)) features.set(member.effectiveName, literals(expression))
    }
    found.push(features)
  }
  return found
}

/** Writes the layout into the text, in place of the one there, or at its end; no views take it out. */
export function writeSysmlLayout(editor: SysmlTextEditor, views: SysmlViewLayout[]): void {
  writeSysmlDrawing(editor, views.length === 0 ? undefined : sysmlLayoutText(views))
}

/** Writes the package at the end of the text (`sysmlDrawingText`), in place of the one there, or at its end; undefined takes it out. */
export function writeSysmlDrawing(editor: SysmlTextEditor, text: string | undefined): void {
  const members = editor.members()
  const at = members.findIndex(isLayoutNode)
  const next = at >= 0 ? members[at + 1] : undefined
  if (at >= 0) editor.removeMember(members[at]!)
  if (text === undefined) return
  editor.addMember(undefined, text, next === undefined ? {} : { before: next })
}

/** The package of the layout among the members at the top of an editor's text. */
export function sysmlLayoutTarget(editor: SysmlTextEditor): SysmlEditTarget | undefined {
  return editor.members().find(isLayoutNode)
}

/** Takes the layout out of the text. */
export function removeSysmlLayout(editor: SysmlTextEditor): void {
  writeSysmlLayout(editor, [])
}

function isLayoutNode(target: SysmlEditTarget): boolean {
  const node = target.node
  if (node.kind !== 'Package' || nameOf(node) !== SYSML_LAYOUT_PACKAGE) return false
  const body = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Body')
  return body?.children.some((child) => !isSysmlToken(child) && child.kind === 'MetadataDefinition' && nameOf(child) === SYSML_LAYOUT_DEFINITION) ?? false
}

function nameOf(node: SysmlNode): string | undefined {
  const identification = node.children.find((child): child is SysmlNode => !isSysmlToken(child) && child.kind === 'Identification')
  if (identification === undefined) return undefined
  let short = false
  for (const child of identification.children) {
    if (!isSysmlToken(child) || isTrivia(child)) continue
    if (child.text === '<') short = true
    else if (child.text === '>') short = false
    else if (child.kind === 'name' && !short) return nameValue(child)
  }
  return undefined
}

/** The literals of an expression, sequences flattened: strings, numbers (`-40` too), `true` and `false`, undefined for anything else. */
function literals(node: SysmlNode): Literal[] {
  const parts = node.children.filter((child): child is SysmlNode => !isSysmlToken(child))
  const tokens = node.children.filter((child) => isSysmlToken(child) && !isTrivia(child))
  switch (node.kind) {
    case 'SequenceExpression':
      return parts.flatMap(literals)
    case 'LiteralExpression': {
      const token = tokens[0]
      if (token === undefined || !isSysmlToken(token)) return [undefined]
      if (token.kind === 'string') return [stringValue(token)]
      if (token.kind === 'integer' || token.kind === 'real') return [Number(token.text)]
      if (token.text === 'true' || token.text === 'false') return [token.text === 'true']
      return [undefined]
    }
    case 'OperatorExpression': {
      const sign = tokens[0]
      if (parts.length === 1 && sign !== undefined && isSysmlToken(sign) && (sign.text === '-' || sign.text === '+')) {
        const [value] = literals(parts[0]!)
        if (typeof value === 'number') return [sign.text === '-' ? -value : value]
      }
      return [undefined]
    }
    default:
      return [undefined]
  }
}

function rows(values: Literal[]): SysmlBoxPlace[] {
  const boxes: SysmlBoxPlace[] = []
  for (let i = 0; i < values.length; i++) {
    const element = values[i]
    const numbers = values.slice(i + 1, i + 5)
    if (typeof element !== 'string' || numbers.length < 4 || !numbers.every((value) => typeof value === 'number')) continue
    const [x, y, width, height] = numbers as number[]
    boxes.push({ element, x: x!, y: y!, width: width!, height: height! })
    i += 4
  }
  return boxes
}
