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
}

const DOC = 'Where each view draws its elements: qualified name, x, y, width and height. Not part of the model: delete this package to drop the layout.'

function number(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`A position must be a finite number, not ${value}.`)
  const rounded = Math.round(value * 100) / 100
  return rounded === 0 ? '0' : String(rounded)
}

/** The package of the layout, as SysML v2 text, with a line end of its own (`\n` unless said otherwise) and no line end after it. */
export function sysmlLayoutText(views: SysmlViewLayout[], eol = '\n'): string {
  const lines = [`package ${SYSML_LAYOUT_PACKAGE} {`, `    doc ${sysmlComment(DOC)}`, `    metadata def ${SYSML_LAYOUT_DEFINITION} {`]
  lines.push('        attribute viewName : ScalarValues::String;', '        attribute boxes : Base::Anything[0..*] ordered nonunique;', '    }')
  for (const view of views) {
    lines.push(`    metadata ${SYSML_LAYOUT_DEFINITION} {`, `        viewName = ${sysmlString(view.view)};`)
    if (view.boxes.length === 0) lines.push('        boxes = ();')
    else {
      lines.push('        boxes = (')
      view.boxes.forEach((box, index) => {
        const row = [sysmlString(box.element), number(box.x), number(box.y), number(box.width), number(box.height)].join(', ')
        lines.push(`            (${row})${index < view.boxes.length - 1 ? ',' : ''}`)
      })
      lines.push('        );')
    }
    lines.push('    }')
  }
  lines.push('}')
  return lines.join(eol)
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
  const views: SysmlViewLayout[] = []
  for (const element of document.all()) {
    if (element.metaclass !== 'MetadataUsage') continue
    const typing = element.references.find((reference) => reference.role === 'typing')
    const last = typing?.path[typing.path.length - 1]
    if (last?.[last.length - 1] !== SYSML_LAYOUT_DEFINITION) continue
    const feature = (name: string) => element.members.find((member) => member.effectiveName === name)?.value?.expression
    const view = feature('viewName')
    const name = view === undefined ? [] : literals(view)
    const boxes = feature('boxes')
    views.push({ view: typeof name[0] === 'string' ? name[0] : '', boxes: boxes === undefined ? [] : rows(literals(boxes)) })
  }
  return views
}

/** Writes the layout into the text, in place of the one there, or at its end; no views take it out. */
export function writeSysmlLayout(editor: SysmlTextEditor, views: SysmlViewLayout[]): void {
  const members = editor.members()
  const at = members.findIndex(isLayoutNode)
  const next = at >= 0 ? members[at + 1] : undefined
  if (at >= 0) editor.removeMember(members[at]!)
  if (views.length === 0) return
  editor.addMember(undefined, sysmlLayoutText(views), next === undefined ? {} : { before: next })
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

/** The literals of an expression, sequences flattened: strings, numbers (`-40` too), undefined for anything else. */
function literals(node: SysmlNode): (string | number | undefined)[] {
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

function rows(values: (string | number | undefined)[]): SysmlBoxPlace[] {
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
