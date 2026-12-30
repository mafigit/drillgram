import { plainLines } from '../lib/markdown'
import { LINE_COLOURS, METACLASS_SHAPE, constraintText, instanceTitle, isControlNode, isInstance, isPort, isInterconnectionJunction, junctionTitle, outsideNameWidth, portNameOutside, printAttribute, printOperation, printSlot, sysmlSign, sysmlCompartmentsOf, sysmlSubjectFrame, sysmlTitle, typedName, vertexSize, ownOf } from '@drillgram/model'
import type { ElementKind, LineColour, Point, SysmlConnection, SysmlElement, TableColumn, UmlConnection, UmlElement } from '@drillgram/model'
import { codeBadge, isAbstractCode } from '../components/canvas/codeLanguages'
import { LIFTED_DASHES, LINE_DASHES } from '../components/canvas/lineStyles'
import { ICON_NODE_TOP, boxShape, iconNodeSize } from '../components/canvas/shapes'
import { umlDashed, umlEnds } from '../components/canvas/umlEnds'
import { drawnAsClassifier, drawnAsObject, taggedValueRows, umlKeywords } from '../components/canvas/umlForm'
import { drawnAsSysml, drawnInSysmlOutline, sysmlCorners, sysmlKeywordOf } from '../components/canvas/sysmlForm'
import { STICK_FIGURE, SUBJECT_FRAME } from '../components/canvas/sysmlCases'
import { sysmlDashed, sysmlEnds, sysmlFlowMarks } from '../components/canvas/sysmlEnds'
import { portArrowPath, portArrows } from '../components/canvas/sysmlInterconnection'
import { ARTIFACT_SIGN } from '../components/canvas/structureShapes'
import { RAKE, activityKeyParts, activitySign } from '../components/canvas/activityNodes'
import { frameTag, interactionNodeKeyParts } from '../components/canvas/interactionNodes'
import { COMPONENT_ICON, assemblySign, interfaceSigns, structureKeyParts } from '../components/canvas/componentNodes'
import { keyList, sysmlKeyParts } from '../export/key'
import type { KeySign, UmlKeyRelationship } from '../export/key'
import type { Arrowhead, DisplayItem, DisplayList, Look, Measure, Named, Paint, Part, Tile } from './display'
import { FONT, MUTED, group, kindIcon, lineOf, n, text, token } from './items'
import type { Drawing, DrawingOptions } from './items'
import { INSIDE_SHOWN, KIND_LABEL, cardType } from './kinds'
import { interactionBoxes, interactionItems } from './interactionDrawing'
import { CROSSING, timingBoxes, timingItems } from './timingDrawing'
import { BESIDE_OPEN, nameStart } from '../components/canvas/nameBreaks'
import { cardName, farCardName } from './cardName'
import type { NameLook } from './cardName'
import { CARD_TEXT, CODE_TEXT, NOTE_TEXT, PART_TEXT, cardText, shownText } from './cardText'
import type { TextLook } from './cardText'
import { badgeRoom, chipRoom, farEdge, farSigns, readText, underEdge } from './farCard'
import type { Area } from './part'
import { SANS, cut, truncate, wrap, wrapped } from './text'
import { fits, flow } from './textFlow'
import type { Cut } from './text'
import type { Scene, SceneCard, SceneConnector, SceneGroup } from './scene'
import { emptyTable, inkOnPaper, keptAsDrawn, kindChip, missingIcon, openSign, sourceLine } from './liveSigns'

// How a scene is drawn (#113): the display list of the picture of a view, what the SVG export
// writes (export/svg.ts) and the core in Rust gives: plain shapes and text. The key follows
// canvas/CanvasKey.vue. Only the diagram: no buttons, no selection, no grid. Text is measured with the measure passed in; only the icons given are drawn.
// The same painters draw a live picture (picture.ts), with the signs only the canvas has
// (liveSigns.ts); what only that says of an item is left out of the export's list (`asExported`).

export type { DrawingOptions } from './items'

/** Room around the drawing, and between the title, the diagram and the key. */
const MARGIN = 32
const TITLE_HEIGHT = 20
const GAP = 24
/** Where the diagram begins under its title. */
const DIAGRAM_TOP = MARGIN + TITLE_HEIGHT + GAP

/** The first rectangle with corners of `from` in drawing order, with corners of `to` (an outline in another's corners); a live picture's line, which is apart, with it, in `ink` where it has its own. */
function cornered(items: readonly DisplayItem[], from: number, to: number, ink?: Paint): DisplayItem[] {
  const left: [number, number, Look?][] = [[from, to], [from - EDGE / 2, Math.max(to - EDGE / 2, 0), ink && { stroke: ink }]]
  let at = 0
  const walk = (list: readonly DisplayItem[]): DisplayItem[] =>
    list.map((item) => {
      if (item.type === 'rect' && item.r === left[at]?.[0]) {
        const [, r, look] = left[at++]!
        return { ...item, r, ...look }
      }
      return item.type === 'group' ? { ...item, items: walk(item.items) } : item
    })
  return walk(items)
}

/** How far something reaches. */
export interface Bounds {
  left: number
  top: number
  right: number
  bottom: number
}

function grow(bounds: Bounds, x: number, y: number, width = 0, height = 0): void {
  bounds.left = Math.min(bounds.left, x)
  bounds.top = Math.min(bounds.top, y)
  bounds.right = Math.max(bounds.right, x + width)
  bounds.bottom = Math.max(bounds.bottom, y + height)
}

/** Card layout, in pixels. */
const CARD = {
  radius: 14,
  padX: 12,
  padTop: 16,
  padBottom: 8,
  nameLine: 18.75,
  descriptionGap: 4,
  descriptionLine: 15.125,
  typeLine: 12.5,
  /** The last line with the sign of its kind in it: the canvas's. */
  kindLine: 14,
  icon: 26,
  iconStep: 18,
  figure: 28,
}

/** The border of a card, around its room: the canvas counts it, the export does not. */
const EDGE = 1
const edgeOf = (options: Drawing) => (options.live ? EDGE : 0)
/** A line cut to a width (`cut`): in a live picture as the page cuts it. */
const lineIn = (said: string, width: number, font: string, options: Drawing): Cut => cut(said, width, font, options.measure, options.live !== undefined)

/** The ground of a card that has no colour: another one for what is not ours, which the canvas has a colour of its own for (`--external`), but on a container. */
const plainGround = (card: SceneCard, options: Drawing): Paint => token(!card.external || (options.live && card.holds) ? 'card' : options.live ? 'external' : 'muted')
/** A card's own colour, or the note's, the one of what is not ours, or a card's. */
const cardFill = (card: SceneCard, otherwise: Paint = token('card')): Paint => (card.fill ? { fill: card.fill } : otherwise)

/**
 * A box of the page with its border, `width` by `height` px outside: its ground and the line half a
 * pixel in. On the canvas a ground lies under all of its border, which in the dark is seen
 * through, so a live picture has the two apart, each with its own corners.
 */
function bordered(box: { x: number; y: number; width: number; height: number }, r: number, fill: Paint, options: Drawing, more: Look & Named = {}): DisplayItem[] {
  const line = { type: 'rect', x: box.x + EDGE / 2, y: box.y + EDGE / 2, width: box.width - EDGE, height: box.height - EDGE } as const
  if (!options.live) return [{ ...line, r, fill, stroke: token('border'), ...more }]
  const { fillOpacity, ...named } = more
  return [
    { type: 'rect', x: box.x, y: box.y, width: box.width, height: box.height, r, fill, ...(fillOpacity !== undefined && { fillOpacity }), ...named },
    { ...line, r: Math.max(r - EDGE / 2, 0), fill: 'none', stroke: token('border'), ...named },
  ]
}

/**
 * A deployment node's Inside list (J83): a box each of a line
 * of 10 px text, rows centred, as many as its two rows of room hold.
 */
const INSIDE = { line: 12, padX: 5, padY: 1, more: 2, gap: 3, radius: 6, rows: 2 }
const INSIDE_ROW = INSIDE.line + 2 * INSIDE.padY + 2

/** One of an Inside list: a name in its box, or how many more there are (`full`: which). */
type InsideItem = Cut & { width: number; box: boolean }

/** The rows of a node's Inside list: the first few names, each in a box, and how many more there are, wrapped to a width. */
function insideRows(inside: readonly string[], width: number, options: Drawing, shown = INSIDE_SHOWN): InsideItem[][] {
  const { measure, live } = options
  const items: InsideItem[] = [
    ...inside.slice(0, shown).map((name) => {
      const drawn = lineIn(name, width - 2 * INSIDE.padX - 2, FONT.inside, options)
      // On the canvas a box whose name is cut is as wide as it may be.
      return { ...drawn, width: ((live && drawn.room) || measure(drawn.text, FONT.inside)) + 2 * INSIDE.padX + 2, box: true }
    }),
    ...(inside.length > shown ? [{ text: `+${inside.length - shown} more`, full: inside.slice(shown).join('\n'), width: measure(`+${inside.length - shown} more`, FONT.inside) + 2 * INSIDE.more, box: false }] : []),
  ]
  const rows: InsideItem[][] = []
  for (const item of items) {
    const row = rows.at(-1)
    if (row && row.reduce((sum, one) => sum + one.width + INSIDE.gap, 0) + item.width <= width) row.push(item)
    else rows.push([item])
  }
  return rows
}

/** The first rows of an Inside list near; the names there is no room for are said on the last one there is. */
function insideNear(inside: readonly string[], width: number, options: Drawing): { rows: InsideItem[][]; scale: number } {
  const all = insideRows(inside, width, options)
  const [rows, left] = [all.slice(0, INSIDE.rows), all.slice(INSIDE.rows).flat()]
  const last = rows.at(-1)?.at(-1)
  if (last && left.length > 0) last.full = [last, ...left].map((item) => item.full ?? item.text).join('\n')
  return { rows, scale: 1 }
}

/** How tall the rows of an Inside list are. */
const insideTall = (rows: number) => (rows === 0 ? 0 : rows * INSIDE_ROW + (rows - 1) * INSIDE.gap)

/**
 * An Inside list far out, as large as a text is there: as many of the first names as there is room
 * for whole, and how many more there are; with room for none how many there are; else nothing.
 */
function farInside(inside: readonly string[], width: number, height: number, options: Drawing): { rows: InsideItem[][]; scale: number } {
  const small = options.live!.far!.small
  if (small === undefined) return { rows: [], scale: 1 }
  const scale = small / 10
  const room = width / scale
  const fits = (rows: InsideItem[][]) => insideTall(rows.length) * scale <= height && rows.every((row) => row.every((item) => item.width <= room && item.room === undefined))
  for (let shown = Math.min(inside.length, INSIDE_SHOWN); shown > 0; shown--) {
    const rows = insideRows(inside, room, options, shown)
    if (fits(rows)) return { rows, scale }
  }
  const text = `${inside.length} inside`
  const count = [[{ text, full: inside.join('\n'), width: options.measure(text, FONT.inside) + 2 * INSIDE.padX + 2, box: true }]]
  return { rows: fits(count) ? count : [], scale }
}

/** The rows of an Inside list drawn, from `top`, each centred on `middle`. */
function insideList(rows: InsideItem[][], middle: number, top: number, options: Drawing, scale = 1): DisplayItem {
  if (scale !== 1) return { ...insideList(rows, 0, 0, options), at: { x: middle, y: top }, scale } as DisplayItem
  const items = rows.flatMap((row, at) => {
    const y = top + at * (INSIDE_ROW + INSIDE.gap)
    let x = middle - (row.reduce((sum, one) => sum + one.width, 0) + INSIDE.gap * (row.length - 1)) / 2
    return row.flatMap((item) => {
      const drawn: DisplayItem[] = [
        ...(item.box ? bordered({ x, y, width: item.width, height: INSIDE_ROW }, INSIDE.radius, token('card'), options) : []),
        text({ x: x + item.width / 2, y: y + INSIDE_ROW / 2, text: item.text, full: item.full, room: item.room, line: lineOf(options, INSIDE.line), font: FONT.inside, size: 10, weight: 400, fill: item.box ? token('foreground') : MUTED }),
      ]
      x += item.width + INSIDE.gap
      return drawn
    })
  })
  return group(items, { data: { inside: '' }, part: 'inside' })
}

/** The icons of a card a picture draws: those its reader has pictures of; a live one all, a missing one as a placeholder. */
const iconsOf = (card: SceneCard, options: Drawing) => (options.live ? card.icons : card.icons.filter((icon) => options.icons.has(icon)))

/** What an icon stands on in the dark (`.dark .card-icon`): the icon of an icon node and a cloud's have their own. */
const TILE: Tile = { pad: 2, r: 6 }

/** An icon, `size` px square, its top-left corner at x, y; in a live picture with its title. */
function iconPicture(icon: string, x: number, y: number, size: number, options: Drawing, { width = size, tile = TILE }: { width?: number; tile?: Tile } = {}): DisplayItem {
  if (options.live && !options.icons.has(icon)) return missingIcon(x, y, size, `${icon}: not in this workspace any more`)
  return { type: 'image', icon, x, y, width, height: size, part: 'icon', ...(options.live && { title: options.live.iconTitle(icon), tile }) }
}

/** How tall the line is that says what a card is: the canvas makes room for the kind's sign in it. */
const typeHeightOf = (card: SceneCard, options: Drawing) => (chipOf(card, options) ? CARD.kindLine : CARD.typeLine)
/** What a card is, in the line that says so: far out its chip alone says it (farCard.ts). */
const typeOf = (card: SceneCard, options: Drawing) => (options.live?.far ? '' : cardType(card))
/** What a card keeps clear beside its name: the name takes the width far out. */
const FAR_PAD = 4
const chipOf = (card: SceneCard, { live }: Drawing) => (live && !live.kindless ? kindChip(card) : undefined)

/**
 * The line that says what a card is, its middle at x, y; a live picture has the kind's sign before
 * it, in the guillemets of a code element's.
 */
function typeLine(card: SceneCard, said: string, x: number, y: number, room: number, options: Drawing): DisplayItem[] {
  const chip = chipOf(card, options)
  const type = lineIn(said, room - (chip ? chip.room : 0), FONT.type, options)
  const width = chip ? (type.room ?? options.measure(type.text, FONT.type)) : 0
  // On the canvas its letters stand in a line at the top of the sign's, which is taller.
  const letters = options.live ? { y: y - typeHeightOf(card, options) / 2 + CARD.typeLine / 2, line: CARD.typeLine } : { y }
  const left = x - (chip ? chip.room + width : 0) / 2
  const open = chip && type.text.startsWith('«') ? options.measure('«', FONT.type) : 0
  if (chip && open > 0) {
    const its = { ...letters, part: 'type', font: FONT.type, size: 10, weight: 400, family: 'mono', fill: MUTED, anchor: 'start' } as const
    return [text({ x: left, text: '«', ...its }), chip.at(left + open, y), text({ x: left + open + chip.room, ...type, text: type.text.slice(1), ...its })]
  }
  return [
    ...(chip ? [chip.at(left, y)] : []),
    text({ x: chip ? x + chip.room / 2 : x, ...letters, part: 'type', ...type, font: FONT.type, size: 10, weight: 400, family: 'mono', fill: MUTED }),
  ]
}

/**
 * A card's name around the middle of its room: in two lines at most in the export, as the canvas has
 * it in a live picture (`cardName`), `pad` beside it, a container's (`oneLine`) on one, cut short to
 * keep `clear` free at its left (`nameStart`); far out larger, in a room `height` px high.
 */
function nameOf(name: string, room: number, options: Drawing, height: number, { pad = 0, oneLine, clear = 0, spare = 0 }: { pad?: number; oneLine?: boolean; clear?: number; spare?: number } = {}): { height: number; at: (middle: number, top: number, look?: NameLook) => DisplayItem[] } {
  if (options.live) {
    const { far } = options.live
    // What stands in a card starts under one line of its name.
    if (far) {
      const set = farCardName(name, room - clear, { ...far.name, height: oneLine ? Math.min(height, CARD.nameLine) : height }, options.measure)
      return { height: set.height, at: (middle, top, look) => set.at(middle + Math.max(0, clear - (room - set.width) / 2), top, look) }
    }
    const set = cardName(name, oneLine ? room - clear : room, options.measure, { pad, oneLine })
    return { height: set.height, at: (middle, top, look) => set.at(middle - room / 2 + nameStart(set.width, room, clear, spare), top, look) }
  }
  const lines = wrapped(name, room, 2, FONT.name, options.measure)
  return {
    height: Math.max(lines.length, 1) * CARD.nameLine,
    at: (middle, top, look) => lines.map((line, i) => text({ x: middle, y: top + CARD.nameLine * (i + 0.5), part: 'title', ...line, font: FONT.name, size: 15, weight: 600, fill: token('card-foreground'), ...look })),
  }
}

/**
 * What the sign in the card's corner that opens it takes of the room of a name at the top with
 * nothing over it; a code element's stands beside its badge. Far out that sign is a badge at the
 * card's foot, and the chip of its kind is in the corner: a container's name starts beside it.
 */
function besideOpen(card: SceneCard, { live }: Drawing): number {
  if (live?.far) return card.holds ? chipRoom(card, live.far) : 0
  return live && card.opens && card.kind !== 'code' ? BESIDE_OPEN : 0
}

/** A card's text as the export has it: its plain lines, wrapped to a width. */
const textLines = (said: string, width: number, measure: Measure): string[] => plainLines(said).flatMap((line) => wrap(line, width, Infinity, FONT.description, measure))

/** A line of it, its middle at `y`. */
const textLine = (x: number, y: number, said: string, anchor?: 'start'): DisplayItem => text({ x, y, text: said, font: FONT.description, size: 11, weight: 400, fill: MUTED, ...(anchor && { anchor }) })

/** Class-box layout of a code element: `.object-card.is-code` in assets/main.css, in pixels. */
const CODE = { radius: 4, typeTop: 8, typeLine: 12.5, nameTop: 3, nameLine: 18.75, nameBottom: 8, sign: 18, gap: 6, lap: 8, logo: 44, lean: 2, padY: 6, memberLine: 14.4375, rule: 8 }

/** What the canvas keeps clear of an instance count, on both sides together (`px-12`). */
const COUNT_ROOM = 96

/** A line of Markdown that is a rule: it parts the members of a class box. */
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/

/** A line across a card from border to border; on the canvas it lies under `y`, not on it. */
const ruleAcross = (card: SceneCard, y: number, options: Drawing): DisplayItem => ({ type: 'line', x1: card.x + edgeOf(options), y1: y + edgeOf(options) / 2, x2: card.x + card.width - edgeOf(options), y2: y + edgeOf(options) / 2, stroke: token('border') })

/** A code element's badge: its letter in a ring, its left end at x, in the middle of a row. */
function badgeAt(card: SceneCard, x: number, middle: number, options: Drawing): DisplayItem[] {
  const kind = token('kind-code')
  return [
    { type: 'circle', cx: x + CODE.sign / 2, cy: middle, r: CODE.sign / 2 - 0.5, fill: kind, fillOpacity: 0.14, stroke: kind, strokeOpacity: 0.55, part: 'icon' },
    text({ x: x + CODE.sign / 2, y: middle, part: 'icon', text: codeBadge(card.technology), line: lineOf(options, 10), font: FONT.badge, size: 10, weight: 600, family: 'mono', fill: token('card-foreground') }),
  ]
}

/**
 * The row of a code element's name on the canvas, in the middle of its room: the badge, the icons,
 * one over the other's edge, and the name over the lines it takes beside them, `pad` around it, a
 * slanted one with room for its last letter's lean. `height`: the room it has far out.
 */
function codeRow(card: SceneCard, said: string, look: NameLook, { left, top, width, height, pad }: { left: number; top: number; width: number; height: number; pad: number }, options: Drawing): { items: DisplayItem[]; height: number } {
  // Far out its badge and its logos would take the name's room.
  if (options.live?.far) {
    const name = nameOf(said, width + 2 * (CARD.padX - FAR_PAD), options, height, { oneLine: card.holds })
    return { items: name.at(left + width / 2, top, look), height: name.height }
  }
  // A logo is as wide as it is, up to a word's width; one there is no picture of a square.
  let wide = 0
  const icons = iconsOf(card, options).map((icon, i) => {
    const ratio = options.icons.has(icon) ? (options.live?.iconRatio?.(icon) ?? 1) : 1
    const its = { icon, x: wide - (i > 0 ? CODE.lap : 0), width: Math.min(CODE.sign * ratio, CODE.logo) }
    wide = its.x + its.width
    return its
  })
  // The place of the icons has a gap on both sides, also with none in it.
  const signs = CODE.sign + CODE.gap + wide + CODE.gap
  const beside = look.italic ? CODE.lean : pad
  const name = cardName(said, width - signs - 2 * beside, options.measure, { anywhere: true, pad: beside, oneLine: card.holds })
  const from = left + (width - signs - 2 * beside - name.width) / 2
  const middle = top + name.height / 2
  return {
    height: name.height,
    items: [
      ...badgeAt(card, from, middle, options),
      ...icons.map(({ icon, x, width: its }) => iconPicture(icon, from + CODE.sign + CODE.gap + x, middle - CODE.sign / 2, CODE.sign, options, { width: its })),
      ...name.at(from + signs + beside, top, look),
    ],
  }
}

/**
 * A code element, drawn as the canvas draws it: a class box. What it is in guillemets, its badge,
 * the language's icon and its name, a line, and its members from the left; a rule in the text is
 * a line from border to border.
 */
function codeCard(card: SceneCard, options: Drawing): DisplayItem[] {
  const { measure } = options
  const edge = edgeOf(options)
  const left = card.x + edge + CARD.padX
  const inner = card.width - 2 * (edge + CARD.padX)
  const bottom = card.y + card.height - edge
  const items: DisplayItem[] = [
    ...bordered(card, CODE.radius, cardFill(card, options.live ? plainGround(card, options) : token('card')), options, seenThrough(card, options)),
  ]
  const type = typeOf(card, options)
  const typeHeight = options.live?.far ? underEdge(card, options.live.far) : typeHeightOf(card, options)
  if (type) items.push(...typeLine(card, `«${type}»`, card.x + card.width / 2, card.y + edge + CODE.typeTop + typeHeight / 2, inner, options))
  const nameTop = card.y + edge + CODE.typeTop + typeHeight + CODE.nameTop
  const isAbstract = isAbstractCode(card.technology)
  const row = options.live ? codeRow(card, card.name, { italic: isAbstract }, { left, top: nameTop, width: inner, height: bottom - nameTop, pad: 0 }, options) : undefined
  if (row) items.push(...row.items)
  else {
    // The badge, the icons and the name stand together in the middle.
    const icons = iconsOf(card, options)
    const signs = (1 + icons.length) * (CODE.sign + CODE.gap)
    const name = lineIn(card.name, inner - signs, FONT.name, options)
    const at = nameTop + CODE.nameLine / 2
    let x = card.x + (card.width - signs - measure(name.text, FONT.name)) / 2
    items.push(...badgeAt(card, x, at, options))
    x += CODE.sign + CODE.gap
    for (const icon of icons) {
      items.push(iconPicture(icon, x, at - CODE.sign / 2, CODE.sign, options))
      x += CODE.sign + CODE.gap
    }
    items.push(text({ x, y: at, part: 'title', ...name, font: FONT.name, size: 15, weight: 600, fill: token('card-foreground'), anchor: 'start', italic: isAbstract }))
  }
  let y = nameTop + (row ? row.height : CODE.nameLine) + CODE.nameBottom
  if (options.live && card.linkedFrom) {
    items.push(sourceLine(card.linkedFrom, card.x + card.width / 2, y, inner, options))
    y += CARD.typeLine
  }
  items.push(ruleAcross(card, y, options))
  if (options.live) {
    items.push(...textUnder(card, y + EDGE, bottom, CODE_TEXT, options))
    return [group(items)]
  }

  // The members, top to bottom, a rule of the text as a line between them; what the box has no
  // room for is left out, and an ellipsis in the last line says so.
  const said: (string | undefined)[] = []
  let part: string[] = []
  const close = () => said.push(...plainLines(part.join('\n')))
  for (const line of (card.description ?? '').split('\n')) {
    if (!RULE.test(line)) part.push(line)
    else {
      close()
      said.push(undefined)
      part = []
    }
  }
  close()
  y += CODE.padY
  const members: { line: string; y: number }[] = []
  let leftOut = false
  for (const item of said) {
    const height = item === undefined ? CODE.rule : CODE.memberLine
    if (y + height > bottom - 2) {
      leftOut = true
      break
    }
    if (item === undefined) items.push(ruleAcross(card, y + CODE.rule / 2, options))
    else members.push({ line: item, y: y + CODE.memberLine / 2 })
    y += height
  }
  for (const [index, member] of members.entries()) {
    const line = leftOut && index === members.length - 1 ? '…' : truncate(member.line, inner, FONT.member, measure)
    items.push(text({ x: left, y: member.y, text: line, font: FONT.member, size: 10.5, weight: 400, family: 'mono', fill: MUTED, anchor: 'start' }))
  }
  return [group(items)]
}

/** A card's text under its rows, from `top` to `bottom`: cut off there; far out whole, clear of the card's badge, or none. */
function textUnder(card: SceneCard, top: number, bottom: number, look: TextLook, options: Drawing): DisplayItem[] {
  const text = readText(card, card.width - 2 * EDGE, look, options)
  return !text || (text.whole && text.height > bottom - top - badgeRoom(card, options.live?.far)) ? [] : [text.at(card.x + EDGE, top, bottom - top)]
}

/** A UML classifier's layout: `.object-card.is-uml` and `.card-compartment` in assets/main.css, in pixels. */
const UML = { radius: 4, padX: 12, keywordsTop: 7, keywordsLine: 12.6, nameTop: 8, nameAfterKeywords: 1, nameBottom: 6, rowX: 10, rowPad: 3, row: 16, least: 9, textPad: 6, textLine: 15.125, typeLine: 12.5, typeBottom: 4 }
/** Where a SysML compartment's rows start, clear of the ports on the card's sides: `.card-compartment.is-sysml` in assets/main.css. */
const SYSML_ROW_X = 16
/** The name line of a SysML compartment: `.card-compartment.is-sysml .compartment-name` in assets/main.css. */
const COMPARTMENT_NAME = { line: 14, font: `italic 400 10px ${SANS}` }

/** A row of a compartment: a feature as it is written, underlined when static, slanted when abstract. */
type Row = { text: string; isStatic?: true; isAbstract?: true; pin?: 'in' | 'out' | 'inout' }
/**
 * What a card says and has no room to show, a line each, where it would stand: a room of no height.
 * Only in a live picture. Where a last row is shown, that says what follows it (`full`).
 */
const unseen = (lines: readonly string[], x: number, y: number, width: number, options: Drawing, part?: Part): DisplayItem[] =>
  options.live && lines.length > 0 ? [group([], { ...(part && { part }), at: { x, y }, clip: { x: 0, y: 0, width, height: 0 }, full: lines.join('\n') })] : []

/** A compartment: what it holds (`data-compartment`), its rows, and the name it says in its first line (SysML's). */
type Compartment = { what: string; rows: Row[]; titled?: true }

/**
 * Where the canvas has the outline of a card with a shape: the page draws it for all of the card
 * and fits it into what the card's border leaves, a pixel less at each side.
 */
function withinBorder(card: SceneCard): { at: { x: number; y: number }; scale: number } {
  const [width, height] = [card.width - 2 * EDGE, card.height - 2 * EDGE]
  const scale = Math.min(width / card.width, height / card.height)
  return { at: { x: card.x + EDGE + (width - card.width * scale) / 2 + 0.5 * scale, y: card.y + EDGE + (height - card.height * scale) / 2 + 0.5 * scale }, scale }
}

/** What stands in a container's card, on the canvas, shows through it, unless it has a colour of its own. */
const seenThrough = (card: SceneCard, options: Drawing) => (options.live && card.holds && !card.fill ? { fillOpacity: 0.4 } : {})

/** The keywords over a name, their middle at `x`, their top at `top`: far out as large as they are read there. */
function keywordsLine(said: string, x: number, top: number, room: number, options: Drawing): { item: DisplayItem; height: number } {
  const size = options.live?.far?.keywords ?? 10.5
  const scale = size / 10.5
  const { text: words, room: own, ...more } = lineIn(said, room / scale, FONT.keywords, options)
  const height = UML.keywordsLine * scale
  return {
    height,
    item: text({ x, y: top + height / 2, part: 'keywords', text: words, ...more, ...(own !== undefined && { room }), line: lineOf(options, height), font: FONT.keywords, size, weight: 400, fill: MUTED, ...(scale !== 1 && { extra: { width: options.measure(words, FONT.keywords) * scale } }) }),
  }
}

/**
 * A box drawn as a classifier is, UML's or SysML's (issue #41, J140): its outline with these
 * corners, its keywords over its name, then a compartment each under a line from border to border,
 * a row each from the left; its text under them, its type at the bottom. Rows the card has no room
 * for are left out, as on the canvas.
 */
function classifierParts(card: SceneCard, look: { radius: number; keywords?: string; name: string; nameLook: NameLook; compartments: readonly Compartment[]; figure?: boolean }, options: Drawing): DisplayItem[] {
  const { measure } = options
  const edge = edgeOf(options)
  const inner = card.width - 2 * (edge + UML.padX)
  const middle = card.x + card.width / 2
  const far = options.live?.far
  const type = typeOf(card, options)
  const typeHeight = typeHeightOf(card, options)
  const typeRoom = type ? typeHeight + UML.typeBottom + 2 : 0
  // On the canvas a code element says what it is on top, and has its badge beside its name.
  const isCode = options.live !== undefined && card.kind === 'code'
  const bottom = card.y + card.height - edge - (isCode ? 0 : typeRoom)
  const items: DisplayItem[] = [
    ...bordered(card, look.radius, cardFill(card, plainGround(card, options)), options, seenThrough(card, options)),
  ]
  let y = card.y + edge + underEdge(card, far)
  if (isCode && type) {
    items.push(...typeLine(card, `«${type}»`, middle, y + 2 + typeHeight / 2, inner, options))
    y += typeRoom
  }
  // A SysML actor's stick figure over its keyword (SysML 7/10), as the canvas draws it.
  if (look.figure) {
    if (!options.live) y += 4
    items.push(
      group(
        [
          { type: 'circle', cx: STICK_FIGURE.head.cx, cy: STICK_FIGURE.head.cy, r: STICK_FIGURE.head.r },
          { type: 'path', d: STICK_FIGURE.d },
        ],
        { data: { 'stick-figure': '' }, part: 'figure', at: { x: middle - STICK_FIGURE.width / 2, y }, fill: 'none', stroke: token('card-foreground'), strokeWidth: 1.5, cap: 'round' },
      ),
    )
    y += STICK_FIGURE.height
  }
  if (look.keywords !== undefined) {
    y += UML.keywordsTop
    const said = keywordsLine(look.keywords, middle, y, inner, options)
    items.push(said.item)
    y += said.height + UML.nameAfterKeywords
  } else y += UML.nameTop
  // The canvas shows a classifier's icons left of its name, as any card's; the export has none.
  if (isCode) {
    const row = codeRow(card, look.name, look.nameLook, { left: card.x + edge + UML.padX, top: y, width: inner, height: bottom - y, pad: UML.padX }, options)
    items.push(...row.items)
    y += row.height + UML.nameBottom
  } else {
    const icons = options.live ? iconsOf(card, options) : []
    const iconsRoom = icons.length > 0 ? icons.length * CARD.iconStep + 14 : 0
    const clear = look.keywords === undefined ? besideOpen(card, options) : 0
    const name = nameOf(look.name, inner + (far ? 2 * (UML.padX - FAR_PAD) : 0) - 2 * iconsRoom, options, bottom - y, { pad: UML.padX, oneLine: card.holds, clear, spare: iconsRoom })
    items.push(...name.at(middle, y, look.nameLook))
    icons.forEach((icon, i) => items.push(iconPicture(icon, card.x + edge + UML.padX + clear + i * CARD.iconStep, y + name.height / 2 - CARD.icon / 2, CARD.icon, options)))
    y += name.height + UML.nameBottom
  }
  if (options.live && card.linkedFrom) {
    items.push(sourceLine(card.linkedFrom, middle, y, inner, options))
    y += CARD.typeLine
  }

  for (const { what, rows, titled } of look.compartments) {
    if (y >= bottom && !options.live) break
    const drawn: DisplayItem[] = y < bottom ? [ruleAcross(card, y, options)] : []
    const top = y
    let at = y + 1 + UML.rowPad
    let left = rows.map((row) => row.text)
    // A SysML compartment says its name in its first line ("attributes"), slanted and muted.
    if (titled && at + COMPARTMENT_NAME.line <= bottom) {
      drawn.push(text({ x: middle, y: at + COMPARTMENT_NAME.line / 2, text: what, line: lineOf(options, COMPARTMENT_NAME.line), font: COMPARTMENT_NAME.font, size: 10, weight: 400, fill: MUTED, italic: true, data: { 'compartment-name': '' } }))
      at += COMPARTMENT_NAME.line
    }
    const rowX = edge + (titled ? SYSML_ROW_X : UML.rowX)
    for (const [index, row] of rows.entries()) {
      if (at + UML.row > bottom) break
      left = []
      const last = index < rows.length - 1 && at + 2 * UML.row > bottom
      const line = lineIn(row.text, card.width - 2 * rowX, FONT.feature, options)
      drawn.push(
        text({ x: card.x + rowX, y: at + UML.row / 2, ...line, ...(last && { full: rows.slice(index).map((one) => one.text).join('\n') }), line: lineOf(options, UML.row), font: FONT.feature, size: 11, weight: 400, fill: token('card-foreground'), anchor: 'start', underline: row.isStatic, italic: row.isAbstract, data: { feature: '' } }),
      )
      // A parameter (SysML 6/10): a pin on the border at its row, `in` left, `out` right, as on the canvas.
      const pins = row.pin === undefined ? [] : row.pin === 'inout' ? [card.x, card.x + card.width] : [row.pin === 'in' ? card.x : card.x + card.width]
      for (const x of pins) drawn.push({ type: 'rect', data: { pin: row.pin! }, x: x - 5.5, y: at + 2.5, width: 11, height: 11, fill: token('card'), stroke: token('card-foreground'), strokeWidth: 1.5 })
      at += UML.row
    }
    drawn.push(...unseen(left, card.x + rowX, Math.min(y, bottom), card.width - 2 * rowX, options))
    if (drawn.length > 0) items.push(group(drawn, { data: { compartment: what }, part: 'compartment' }))
    y = top + Math.max(UML.least, 1 + 2 * UML.rowPad + (titled ? COMPARTMENT_NAME.line : 0) + rows.length * UML.row)
  }
  // Its text under the compartments, in the export as plain lines, as many as there is room for.
  if (options.live) {
    const written = textUnder(card, Math.min(y + EDGE, bottom), bottom, isCode ? CODE_TEXT : PART_TEXT, options)
    items.push(...(written.length > 0 && y < bottom ? [ruleAcross(card, y, options)] : []), ...written)
  } else if (card.description && y < bottom) {
    items.push(ruleAcross(card, y, options))
    y += 1 + UML.textPad
    for (const line of textLines(card.description, inner, measure)) {
      if (y + UML.textLine > bottom) break
      items.push(textLine(card.x + UML.padX, y + UML.textLine / 2, line, 'start'))
      y += UML.textLine
    }
  }
  if (type && !isCode) items.push(...typeLine(card, type, middle, card.y + card.height - edge - UML.typeBottom - typeHeight / 2, inner, options))
  return items
}

/**
 * A UML classifier (issue #41), drawn as the canvas draws it: square corners, its keywords in
 * guillemets over its name (slanted when it is abstract), then a compartment each under a line:
 * its literals (an enumeration), attributes and operations, a static feature underlined and an
 * abstract one slanted; its text under them, its type at the bottom.
 */
function umlCard(card: SceneCard & { uml: UmlElement }, options: Drawing): DisplayItem[] {
  const { uml } = card
  const keywords = umlKeywords(uml)
  // An object (J110): titled `name : Class`, underlined, its slots its one compartment.
  const object = isInstance(uml.metaclass)
  const nameLook: NameLook = { italic: uml.isAbstract || (card.kind === 'code' && isAbstractCode(card.technology)), underline: object }
  const compartments: Compartment[] = [
    ...(object
      ? [{ what: 'slots', rows: (uml.slots ?? []).map((slot) => ({ text: printSlot(slot) })) }]
      : [
          ...(uml.metaclass === 'Enumeration' || uml.literals?.length ? [{ what: 'literals', rows: (uml.literals ?? []).map((literal) => ({ text: literal })) }] : []),
          { what: 'attributes', rows: (uml.attributes ?? []).map((a): Row => ({ text: printAttribute(a, { marks: false }), ...(a.isStatic && { isStatic: true as const }) })) },
          { what: 'operations', rows: (uml.operations ?? []).map((o): Row => ({ text: printOperation(o, { marks: false }), ...(o.isStatic && { isStatic: true as const }), ...(o.isAbstract && { isAbstract: true as const }) })) },
        ]),
    // The tagged values of its stereotypes (UML 15/15), when it has any: of an object too.
    ...(taggedValueRows(uml).length > 0 ? [{ what: 'tagged-values', rows: taggedValueRows(uml).map((row) => ({ text: row })) }] : []),
  ]
  const items = classifierParts(
    card,
    { radius: UML.radius, ...(keywords.length > 0 && { keywords: keywords.map((keyword) => `«${keyword}»`).join(' ') }), name: object ? instanceTitle(card) : card.name, nameLook, compartments },
    options,
  )
  // An artifact (J110): UML's sign in its top right corner, as on the canvas.
  if (uml.metaclass === 'Artifact') items.push({ type: 'path', d: ARTIFACT_SIGN, at: { x: card.x + card.width - 22, y: card.y + 8 }, fill: 'none', stroke: MUTED, strokeWidth: 1.2, join: 'round' })
  return [group(items, { data: { 'uml-card': card.name } })]
}

/** The corners of a SysML card (J140): a definition's square, a usage's rounded. */
const SYSML_RADIUS = { definition: 0, usage: 14, other: UML.radius }

/**
 * A SysML v2 element (J140), laid out as a UML
 * classifier is, but a definition with square corners and a usage with rounded ones, its keyword in
 * guillemets over its name («part def»), a usage titled with its type (`engine : Engine`), its name
 * slanted when it is abstract; then the compartments "attributes" and "ports" it has features in,
 * each saying its name in its first line, a feature a row as SysML writes it.
 */
function sysmlCard(card: SceneCard & { sysml: SysmlElement }, options: Drawing): DisplayItem[] {
  const { sysml } = card
  const look = sysmlCorners(sysml) ?? 'other'
  const compartments = sysmlCompartmentsOf(sysml).map((compartment): Compartment => ({ what: compartment.name, titled: true, rows: compartment.rows.map((text, at) => ({ text, ...(compartment.pins?.[at] !== undefined && { pin: compartment.pins[at] }) })) }))
  // A case's subject (SysML 7/10): the card is its frame, square, its name in the top left corner, the case inside.
  const subject = sysmlSubjectFrame(sysml)
  const edge = edgeOf(options)
  const inner = subject === undefined ? card : { ...card, x: card.x + edge + SUBJECT_FRAME.pad, y: card.y + edge + SUBJECT_FRAME.head, width: card.width - 2 * (edge + SUBJECT_FRAME.pad), height: card.height - 2 * edge - SUBJECT_FRAME.head - SUBJECT_FRAME.pad }
  const items = classifierParts(
    inner,
    { radius: SYSML_RADIUS[look], keywords: sysmlKeywordOf(sysml), name: card.uml ? card.name : sysmlTitle(card.name, sysml), nameLook: { italic: sysml.isAbstract }, compartments, figure: sysml.metaclass === 'ActorUsage' },
    options,
  )
  const drawn = group(items, { data: { 'sysml-card': card.name, sysml: look } })
  if (subject === undefined) return [drawn]
  const name = lineIn(subject, card.width - 2 * SUBJECT_FRAME.nameX, FONT.feature, options)
  return [
    group(
      [
        { type: 'rect', x: card.x + 0.5, y: card.y + 0.5, width: card.width - 1, height: card.height - 1, fill: 'none', stroke: token('card-foreground') },
        text({ x: card.x + edge + SUBJECT_FRAME.nameX, y: card.y + edge + SUBJECT_FRAME.nameY, part: 'subject', ...name, line: lineOf(options, 16), font: FONT.feature, size: 11, weight: 400, fill: token('card-foreground'), anchor: 'start' }),
        drawn,
      ],
      { data: { 'sysml-subject': subject } },
    ),
  ]
}

const TABLE = { radius: 6, head: 36, row: 20, key: 16, padLeft: 6, padRight: 10, gap: 5, type: 96 }
/** On the canvas: its name's room under the card's border, from `name` on, a line under it, wider keys. */
const LIVE_TABLE = { ...TABLE, head: 36.75, name: 9, key: 20 }

/** What a column's key says before its name. */
const KEY_SIGN = { primary: 'PK', foreign: 'FK', unique: 'UQ' }
/** A column in words: its key, its name, its type. The last one shown has its key beside it. */
const columnSaid = ({ key, name, type }: TableColumn): string => [key && KEY_SIGN[key], name, type].filter(Boolean).join(' ')

/**
 * A table, drawn as the canvas draws it: its name over a line on a tinted ground, then a row per
 * column with its key, its name and, at the right, its type. Rows the card has no room for are
 * left out.
 */
function tableCard(card: SceneCard, options: Drawing): DisplayItem[] {
  const { measure } = options
  const edge = edgeOf(options)
  const its = options.live ? LIVE_TABLE : TABLE
  const icons = options.live ? iconsOf(card, options) : []
  const iconsRoom = icons.length > 0 ? icons.length * CARD.iconStep + 14 : 0
  const middle = card.x + card.width / 2
  const far = options.live?.far
  const clear = besideOpen(card, options)
  const nameRoom = card.width - 2 * (edge + (far ? FAR_PAD : CARD.padX)) - 2 * iconsRoom
  const over = underEdge(card, far)
  const name = options.live
    ? nameOf(card.name, nameRoom, options, card.height - LIVE_TABLE.name - over - 2 * EDGE, { pad: CARD.padX, oneLine: card.holds, clear, spare: iconsRoom })
    : { height: CARD.nameLine, at: () => [text({ x: middle, y: card.y + TABLE.head / 2, part: 'title', ...lineIn(card.name, nameRoom, FONT.name, options), font: FONT.name, size: 15, weight: 600, fill: token('card-foreground') })] }
  // Where its name ends, and where its columns start, under the line.
  const headHeight = Math.min(its.head + over + name.height - CARD.nameLine, far ? card.height - TABLE.radius : Infinity)
  const head = card.y + headHeight
  const rows = head + edge
  // On the canvas the grey of what is not ours.
  const kind = options.live && card.external ? MUTED : token(`kind-${card.kind}`)
  // The tint of its head: on the canvas within the border, else to the middle of its line.
  const tint = options.live ? EDGE : EDGE / 2
  const [left, right] = [card.x, card.x + card.width]
  const items: DisplayItem[] = [
    ...bordered(card, TABLE.radius, cardFill(card, options.live ? plainGround(card, options) : token('card')), options, seenThrough(card, options)),
    {
      type: 'path',
      d: `M${n(left + tint)} ${n(head)}V${n(card.y + TABLE.radius)}Q${n(left + tint)} ${n(card.y + tint)} ${n(left + TABLE.radius)} ${n(card.y + tint)}H${n(right - TABLE.radius)}Q${n(right - tint)} ${n(card.y + tint)} ${n(right - tint)} ${n(card.y + TABLE.radius)}V${n(head)}Z`,
      fill: kind,
      fillOpacity: 0.09,
    },
    ruleAcross(card, head, options),
    ...name.at(middle, card.y + EDGE + LIVE_TABLE.name + over),
  ]
  icons.forEach((icon, i) => items.push(iconPicture(icon, card.x + edge + 8 + clear + i * CARD.iconStep, (card.y + edge + head) / 2 - CARD.icon / 2, CARD.icon, options)))
  const under = options.live ? tableUnder(card, headHeight, items, options) : { head: 0, foot: 0 }
  const room = Math.max(0, Math.floor((options.live ? under.foot - rows - under.head : card.height - TABLE.head - 2) / TABLE.row))
  const columns = card.columns ?? []
  if (room === 0) items.push(...unseen(columns.map(columnSaid), left + EDGE, Math.min(rows + under.head, card.y + card.height - EDGE), card.width - 2 * EDGE, options, 'compartment'))
  for (const [at, column] of columns.slice(0, room).entries()) {
    const top = rows + under.head + at * TABLE.row
    // On the canvas a row's line is in its height.
    const y = top + (TABLE.row - (at < columns.length - 1 ? edge : 0)) / 2
    const rest = at === room - 1 && columns.length > room ? { full: [columnSaid({ ...column, key: undefined }), ...columns.slice(at + 1).map(columnSaid)].join('\n') } : {}
    if (options.live && at > 0) items.push({ type: 'line', x1: left + EDGE, y1: top - EDGE / 2, x2: right - EDGE, y2: top - EDGE / 2, stroke: token('border'), strokeOpacity: 0.55, part: 'compartment' })
    const nameLeft = left + edge + TABLE.padLeft + its.key + TABLE.gap
    const type = column.type ? lineIn(column.type, TABLE.type, FONT.type, options) : undefined
    const typeRoom = type ? measure(type.text, FONT.type) + TABLE.gap : edge * TABLE.gap
    if (column.key) {
      const colour: Paint = column.key === 'primary' ? { line: 'yellow' } : column.key === 'foreign' ? { line: 'blue' } : MUTED
      items.push(text({ x: left + edge + TABLE.padLeft + its.key / 2, y, part: 'compartment', text: KEY_SIGN[column.key], line: lineOf(options, 12.75), font: FONT.badge, size: 8.5, weight: 600, family: 'mono', fill: colour }))
    }
    items.push(
      text({
        x: nameLeft,
        y,
        part: 'compartment',
        ...lineIn(column.name, right - edge - TABLE.padRight - typeRoom - nameLeft, FONT.description, options),
        ...rest,
        line: lineOf(options, 16.5),
        font: FONT.description,
        size: 11,
        weight: column.key === 'primary' ? 600 : 400,
        fill: token('card-foreground'),
        anchor: 'start',
      }),
    )
    if (type) items.push(text({ x: right - edge - TABLE.padRight, y, part: 'compartment', ...type, line: lineOf(options, 15), font: FONT.type, size: 10, weight: 400, family: 'mono', fill: MUTED, anchor: 'end' }))
  }
  return items
}

/**
 * What a table's card says besides its name and columns, which only the canvas shows: where it was
 * gathered from under its name, that it has no columns yet, its text under its columns and what it
 * is at its bottom. Gives how much of its height it takes over the columns, and where they end.
 */
function tableUnder(card: SceneCard, headHeight: number, items: DisplayItem[], options: Drawing): { head: number; foot: number } {
  const middle = card.x + card.width / 2
  const inner = card.width - 2 * (EDGE + UML.padX)
  const type = typeOf(card, options)
  const typeHeight = typeHeightOf(card, options)
  const bottom = card.y + card.height - EDGE - (type ? typeHeight + UML.typeBottom + 2 : 0)
  if (type) items.push(...typeLine(card, type, middle, card.y + card.height - EDGE - UML.typeBottom - typeHeight / 2, inner, options))
  const from = card.y + headHeight + EDGE
  if (card.linkedFrom) items.push(sourceLine(card.linkedFrom, middle, from, inner, options))
  const head = card.linkedFrom ? CARD.typeLine : 0
  const y = from + head
  const columns = card.columns?.length ?? 0
  const empty = columns === 0 ? emptyTable(middle, y, inner, options) : undefined
  if (empty) items.push(...empty.items)
  const text = readText(card, card.width - 2 * EDGE, PART_TEXT, options)
  if (!text) return { head, foot: bottom }
  // The text keeps its room, the columns take what is left; both stand from the top.
  const top = empty ? y + empty.height : Math.max(y, Math.min(y + columns * TABLE.row, bottom - EDGE - text.height))
  if (text.whole && top + EDGE + text.height > bottom - badgeRoom(card, options.live?.far)) return { head, foot: bottom }
  if (top < bottom) items.push(ruleAcross(card, top, options))
  items.push(text.at(card.x + EDGE, Math.min(top + EDGE, bottom), bottom - top - EDGE))
  return { head, foot: Math.min(top, bottom) }
}

/** A control node of a UML activity (J106): its sign alone, as the canvas draws it (activityNodes.ts). */
function controlNode(card: SceneCard, node: Parameters<typeof activitySign>[0]): DisplayItem {
  const ink = token('card-foreground')
  const items = activitySign(node, card.width, card.height).map(
    (part): DisplayItem => ({ type: 'path', d: part.d, fill: part.fill === 'line' ? ink : part.fill === 'canvas' ? token('canvas') : 'none', stroke: ink, strokeWidth: 1.5 }),
  )
  return group(items, { data: { 'activity-node': node }, at: { x: card.x, y: card.y } })
}

/** For a UML node drawn as a card: its look says what it is, so the kind's sign is not before its type. */
const kindless = (options: Drawing): Drawing => (options.live ? { ...options, live: { ...options.live, kindless: true } } : options)

/** An object node (square corners) or a call behavior action (UML's rake in its corner), J106: a card as any. */
function activityCard(shown: SceneCard, node: 'ObjectNode' | 'CallBehaviorAction', options: Drawing): DisplayItem[] {
  const drawn = card({ ...shown, uml: undefined }, kindless(options))
  const rake: DisplayItem = { type: 'path', d: RAKE, at: { x: shown.x + shown.width - 20, y: shown.y + shown.height - 18 }, fill: 'none', stroke: MUTED, strokeWidth: 1.5 }
  return [group(node === 'ObjectNode' ? cornered(drawn, CARD.radius, 2) : [...drawn, rake], { data: { 'activity-node': node } })]
}

/** Where an inline interaction's lines stand in its frame, in pixels. */
const INLINE = { top: 38.4, side: 9.6, bottom: 6.4, size: 10, line: 13.5, nameLeft: 36, nameTop: 25 }

/**
 * A node of an interaction overview (J116): a frame of square corners with UML's pentagon in its
 * top left corner, "ref" or "sd" in it. An inline
 * interaction has its name at the top beside "sd" and a line per message under it (#42), as many
 * as the frame has room for, each cut with "…" where it is too long, as the canvas cuts them.
 */
function interactionCard(shown: SceneCard, tag: string, options: Drawing): DisplayItem[] {
  const lines = shown.inlineMessages
  const drawn = cornered(card({ ...shown, uml: undefined, ...(lines && { name: '', description: undefined }) }, kindless(options)), CARD.radius, 0, token('foreground'))
  const ink = token('foreground')
  const width = options.measure(tag, FONT.end) + 18
  const items: DisplayItem[] = [
    ...drawn,
    { type: 'path', d: `M${n(shown.x)} ${n(shown.y + 16)}H${n(shown.x + width - 6)}L${n(shown.x + width)} ${n(shown.y + 10)}V${n(shown.y)}`, fill: 'none', stroke: ink },
    text({ x: shown.x + 6, y: shown.y + 8, part: 'keywords', text: tag, font: FONT.end, size: 11, weight: 600, fill: ink, anchor: 'start' }),
  ]
  if (lines) {
    const font = `400 ${INLINE.size}px ${SANS}`
    // On the canvas all of it stands within the card's border, the name in the middle of its room.
    const edge = edgeOf(options)
    const inner = shown.width - 2 * (edge + INLINE.side)
    const pad = options.live?.far ? FAR_PAD : CARD.padX
    const nameRoom = shown.width - INLINE.nameLeft - (options.live ? 2 * (edge + pad) : CARD.padX)
    const middle = shown.x + edge + pad + INLINE.nameLeft + nameRoom / 2
    // Far out its name is larger, and its messages start as much lower.
    let lower = 0
    if (options.live?.far) {
      const name = nameOf(shown.name, nameRoom, options, shown.height - 2 * edge - CARD.padTop - INLINE.bottom)
      items.push(...name.at(middle, shown.y + edge + CARD.padTop))
      lower = Math.max(0, name.height - CARD.nameLine)
    } else {
      const nameAt = options.live ? { x: middle, y: shown.y + edge + CARD.padTop + CARD.nameLine / 2 } : { x: shown.x + INLINE.nameLeft, y: shown.y + INLINE.nameTop, anchor: 'start' as const }
      items.push(text({ ...nameAt, part: 'title', ...lineIn(shown.name, nameRoom, FONT.name, options), line: lineOf(options, CARD.nameLine), font: FONT.name, size: 15, weight: 600, fill: token('card-foreground') }))
    }
    const top = shown.y + edge + INLINE.top + lower
    const room = Math.max(0, Math.floor((shown.height - 2 * edge - INLINE.top - lower - INLINE.bottom) / INLINE.line))
    if (room === 0) items.push(...unseen(lines, shown.x + edge + INLINE.side, Math.min(top, shown.y + shown.height), inner, options, 'compartment'))
    lines.slice(0, room).forEach((line, i) =>
      items.push(
        text({ x: shown.x + edge + INLINE.side, y: top + INLINE.line * (i + 0.5), part: 'compartment', ...lineIn(line, inner, font, options), ...(i === room - 1 && lines.length > room && { full: lines.slice(i).join('\n') }), line: lineOf(options, INLINE.line), font, size: INLINE.size, weight: 400, fill: token('card-foreground'), anchor: 'start', data: { 'inline-message': '' } }),
      ),
    )
  }
  return [group(items, { data: { 'interaction-node': shown.uml!.metaclass } })]
}

/** The side across from a side: where a name outside its box stands as one inside on that side would. */
const OPPOSITE = { right: 'left', left: 'right', top: 'bottom', bottom: 'top' } as const

/** What a port says beside its square: a UML port its type (J109), a SysML port usage its type and multiplicity (J140). */
function portName(card: Pick<SceneCard, 'name' | 'uml' | 'sysml'>): string {
  return card.sysml && !card.uml ? sysmlTitle(card.name, card.sysml) : typedName(card.name, card.uml)
}

/** The ground of a name beside a sign on the canvas: as high as its lines, that much wider on either side. */
const NAME_GROUND = { pad: 2, line: 13.97, size: 11, radius: 2 } as const

/**
 * The name of a port or a junction as the canvas has it, on a light ground over what is there; `at`
 * is where the ground begins, ends or has its middle near. Far out it is larger, from the same place
 * on: beside its sign around that middle, `under` it down, else up. No wider than `room` then: it
 * wraps at its spaces ("pwrIn :" / "~PowerPort", J179).
 */
function besideSign(name: string, at: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }, options: Drawing, { under = false, room = Infinity } = {}): DisplayItem[] {
  const far = options.live?.far
  const size = far?.port ?? NAME_GROUND.size
  const larger = size / NAME_GROUND.size
  const own = far ? room / larger : Infinity
  const wide = (said: string) => options.measure(said, FONT.end)
  const said = fits(wide(name), own) ? [name] : flow([{ text: name, font: FONT.end }], own, options.measure, { anywhere: false }).map(({ parts }) => parts.map(({ text }) => text).join(''))
  const line = NAME_GROUND.line * larger
  const width = Math.max(...said.map(wide)) * larger + 2 * NAME_GROUND.pad
  const x = at.anchor === 'start' ? at.x : at.anchor === 'end' ? at.x - width : at.x - width / 2
  const inIt = at.anchor === 'start' ? NAME_GROUND.pad : at.anchor === 'end' ? -NAME_GROUND.pad : 0
  const [more, grown] = [(said.length - 1) * line, (line - NAME_GROUND.line) / 2]
  const first = at.anchor !== 'middle' ? at.y - more / 2 : under ? at.y + grown : at.y - grown - more
  return [
    { type: 'rect', part: 'title', x, y: first - line / 2, width, height: said.length * line, r: NAME_GROUND.radius, fill: token('card'), fillOpacity: 0.85 },
    ...said.map((said, i) => text({ x: at.x + inIt, y: first + i * line, part: 'title', text: said, line, font: FONT.end, size, weight: 400, fill: token('foreground'), anchor: at.anchor, ...(far && { extra: { width: wide(said) * larger } }) })),
  ]
}

/**
 * A UML port (J109) or a SysML port usage (J140): a small square on its box's border, its name
 * beside it away from the box.
 */
function portCard(card: SceneCard, options: Drawing): DisplayItem {
  const ink = token('foreground')
  const name = portName(card)
  const [middleX, middleY] = [card.x + card.width / 2, card.y + card.height / 2]
  // On the inner side, over its box; a SysML port usage's on the outer side (portNameOutside); above a loose one (on the view inside its box).
  // On the canvas a pixel nearer: the page counts from within the border of the square.
  const [beside, above] = options.live ? [2, 8] : [3, 9]
  const side = card.portSide === undefined ? undefined : portNameOutside(card) ? OPPOSITE[card.portSide] : card.portSide
  const at: { x: number; y: number; anchor: 'start' | 'middle' | 'end' } =
    side === 'right'
      ? { x: card.x - beside, y: middleY, anchor: 'end' }
      : side === 'left'
        ? { x: card.x + card.width + beside, y: middleY, anchor: 'start' }
        : side === 'top'
          ? { x: middleX, y: card.y + card.height + above, anchor: 'middle' }
          : { x: middleX, y: card.y - above, anchor: 'middle' }
  const sysml = card.sysml && !card.uml
  return group(
    [
      { type: 'rect', x: card.x + 0.5, y: card.y + 0.5, width: card.width - 1, height: card.height - 1, r: 2, fill: cardFill(card), stroke: ink },
      // A SysML port's direction (SysML 4/10): the arrow in its square, into its owner or out of it.
      ...(sysml ? portArrows(card.sysml!.direction, card.portSide).map((heading): DisplayItem => ({ type: 'path', data: { 'port-direction': heading }, d: portArrowPath(heading, card.width), at: { x: card.x, y: card.y }, fill: ink })) : []),
      ...(options.live ? besideSign(name, at, options, { under: side === 'top', ...(portNameOutside(card) && { room: outsideNameWidth(name) - 2 * NAME_GROUND.pad }) }) : [text({ x: at.x, y: at.y, part: 'title', text: name, font: FONT.end, size: 11, weight: 400, fill: ink, anchor: at.anchor })]),
    ],
    { data: { [sysml ? 'sysml-port' : 'uml-port']: card.name } },
  )
}

/** The lollipops and sockets of the interfaces a card provides and requires (J109), as the canvas draws them. */
function interfacesOf(card: SceneCard): DisplayItem[] {
  const uml = card.uml
  if (!uml?.provided?.length && !uml?.required?.length) return []
  const signs = interfaceSigns(card, uml, isPort(card) ? (card.portSide ?? 'right') : undefined)
  return [
    group(
      signs.flatMap((sign): DisplayItem[] => [
        { type: 'path', data: { [`uml-${sign.way}`]: sign.name }, d: sign.stalk },
        ...(sign.ball ? [{ type: 'circle', cx: sign.ball.cx, cy: sign.ball.cy, r: sign.ball.r, fill: token('canvas') } satisfies DisplayItem] : []),
        ...(sign.socket ? [{ type: 'path', d: sign.socket } satisfies DisplayItem] : []),
        text({ x: sign.label.x, y: sign.label.y, text: sign.name, font: FONT.end, size: 11, weight: 400, fill: MUTED, anchor: sign.label.anchor, extra: { stroke: 'none' } }),
      ]),
      { data: { 'uml-interfaces': '' }, part: 'interfaces', at: { x: card.x, y: card.y }, fill: 'none', stroke: token('foreground'), strokeWidth: 1.3 },
    ),
  ]
}

/** Everything of a card, with the badge of a perspective; a faded one pale. A live picture's with the canvas's signs. */
export function cardItems(shown: SceneCard, options: Drawing): DisplayItem[] {
  const drawn = card(shown, options)
  const items = options.live ? [...shadowUnder(shown, drawn), ...drawn, ...(options.live.far ? farSigns(shown, drawn, boxIn(shown, drawn)?.r ?? 0, options.live.far) : openSign(shown))] : drawn
  // Stepped back, on the canvas still to be read (`.is-faded` in assets/main.css).
  return shown.faded ? [group(items, { data: { faded: '' }, opacity: options.live ? 0.55 : 0.25 })] : [...items, ...perspectiveBadge(shown, options)]
}

/** The box a card is, as it is drawn; none where it has another outline. */
function boxIn(card: SceneCard, items: readonly DisplayItem[]): Extract<DisplayItem, { type: 'rect' }> | undefined {
  for (const item of items) {
    const box = item.type === 'group' ? boxIn(card, item.items) : item.type === 'rect' && item.x === card.x && item.width === card.width ? item : undefined
    if (box) return box
  }
  return undefined
}

/**
 * The shadow of a card that is a box (`shadow-xs`: 1 px down, blurred over 2, a twentieth of
 * black), as a rectangle under it that is to be seen as far as the shadow is, and as strong on
 * each row of pixels but for a hundredth. A box seen through has none: it would lie in it.
 */
function shadowUnder(card: SceneCard, drawn: readonly DisplayItem[]): DisplayItem[] {
  const box = isPort(card) ? undefined : boxIn(card, drawn)
  if (!box || box.fill === 'none' || box.fillOpacity !== undefined) return []
  return [{ type: 'rect', x: card.x - 0.5, y: card.y, width: card.width + 1, height: card.height + 1.5, r: (box.r ?? 0) + 1, fill: { colour: '#000000' }, fillOpacity: 0.035 }]
}

/**
 * How far out of a note each sheet of its shadow reaches: where the page's
 * (`drop-shadow(0 2px 3px rgb(0 0 0 / 0.18))`) has got one sheet stronger.
 */
const NOTE_SHADOW = [4.78, 2.92, 1.81, 0.92, 0.13, -0.64, -1.43]

/**
 * The shadow of a note, as large as its outline (`stickyNote` in canvas/shapes.ts): sheets of 2 %
 * of black one on the other, 2 px down, as strong together as the page's but for a hundredth. A
 * blur rounds a corner the more the further out; at the lifted one it goes along the paper's curve.
 */
function noteShadow(width: number, height: number): DisplayItem {
  const lifted = 1.42 * Math.min(18, width / 6, height / 6)
  const items = NOTE_SHADOW.map((out): DisplayItem => {
    const r = 5.6 + 0.7 * out
    const low = Math.max(r, lifted + out)
    const [right, bottom] = [width + out, height + out]
    return {
      type: 'path',
      d: `M${n(r - out)} ${n(-out)}H${n(right - r)}A${n(r)} ${n(r)} 0 0 1 ${n(right)} ${n(r - out)}V${n(bottom - low)}A${n(low)} ${n(low)} 0 0 1 ${n(right - low)} ${n(bottom)}H${n(r - out)}A${n(r)} ${n(r)} 0 0 1 ${n(-out)} ${n(bottom - r)}V${n(r - out)}A${n(r)} ${n(r)} 0 0 1 ${n(r - out)} ${n(-out)}Z`,
    }
  })
  return group(items, { at: { x: 0, y: 2 }, fill: { colour: '#000000' }, fillOpacity: 0.02, stroke: 'none' })
}

function card(shown: SceneCard, options: Drawing): DisplayItem[] {
  // A port (J109) is its small square; a part says its type and multiplicity; a component has its
  // icon; each with the lollipops and sockets of its interfaces.
  if (isPort(shown)) return [portCard(shown, options), ...interfacesOf(shown)]
  const drawn = cardItself(shown.uml?.metaclass === 'Property' ? { ...shown, name: typedName(shown.name, shown.uml) } : shown, options)
  const icon: DisplayItem[] =
    shown.uml?.metaclass === 'Component' && drawnAsClassifier(shown)
      ? [{ type: 'path', data: { 'component-icon': '' }, d: COMPONENT_ICON, at: { x: shown.x + shown.width - 22, y: shown.y + 8 }, fill: 'none', stroke: MUTED, strokeWidth: 1.2 }]
      : []
  return [...(options.live ? inkOnPaper(shown, drawn) : drawn), ...icon, ...interfacesOf(shown)]
}

function cardItself(card: SceneCard, options: Drawing): DisplayItem[] {
  if (options.live && card.svg) return keptAsDrawn(card, card.svg, options)
  // A classifier (issue #41), as the canvas draws it: unless it has an outline of its own or is a person that is an actor.
  if (drawnAsClassifier(card) || drawnAsObject(card)) return umlCard(card as SceneCard & { uml: UmlElement }, options)
  // A SysML element (J140), as the canvas draws it: unless it has an outline of its own (a package's folder).
  if (drawnAsSysml(card)) return sysmlCard(card as SceneCard & { sysml: SysmlElement }, options)
  // A control node of a UML activity (J106) is its sign alone; another node a card, as any.
  if (card.uml && !card.shape && isControlNode(card.uml.metaclass)) return [controlNode(card, card.uml.metaclass)]
  // So is a control node of SysML (SysML 6/10), by UML's sign for it; and the junction of an n-ary
  // connection (SysML 4/10), a diamond with its name and type below it.
  const sign = card.sysml && !card.uml && !card.shape ? sysmlSign(card.sysml.metaclass) : undefined
  if (sign !== undefined) {
    const title = isInterconnectionJunction(card.sysml!.metaclass) ? junctionTitle(card.name, card.sysml!) : ''
    const middle = card.x + card.width / 2
    const below: DisplayItem[] = title === '' ? [] : options.live ? besideSign(title, { x: middle, y: card.y + card.height + 9, anchor: 'middle' }, options, { under: true }) : [{ type: 'text', x: middle, y: card.y + card.height + 13, text: title, font: { size: 11 }, anchor: 'middle', fill: token('foreground'), part: 'title' }]
    return [group([controlNode(card, sign), ...below], { data: { 'sysml-node': card.sysml!.metaclass } })]
  }
  if (card.uml?.metaclass === 'ObjectNode' || card.uml?.metaclass === 'CallBehaviorAction') return activityCard(card, card.uml.metaclass, options)
  if (!card.shape && frameTag(card.uml?.metaclass)) return interactionCard(card, frameTag(card.uml?.metaclass)!, options)
  if (card.kind === 'code') return codeCard(card, options)
  if (card.shape === 'table') return tableCard(card, options)
  const { measure } = options
  const far = options.live?.far
  const outlined = card.shape ? boxShape(card.shape, card.width - 1, card.height - 1) : undefined
  const isNote = outlined?.look === 'note'
  const fill = cardFill(card, isNote ? token('note') : plainGround(card, options))
  // A box with a shape is drawn as its outline, and its text keeps clear of where that comes in.
  const outline = outlined
  // A device of a network is drawn darker: its sign says what it is (shapes.ts, `strong`).
  const stroke: Look = { stroke: outline?.strong ? MUTED : token('border'), ...(options.live && outline?.strong && { strokeOpacity: 0.75 }) }
  // What is all of one colour is the canvas's muted one, unless the card has a ground of its own.
  const solid = !options.live ? token('border') : card.fill || card.external ? fill : MUTED
  const pad = {
    left: Math.max(far ? FAR_PAD : CARD.padX, outline ? outline.inset.left + 8 : 0),
    right: Math.max(far ? FAR_PAD : CARD.padX, outline ? outline.inset.right + 8 : 0),
    top: Math.max(CARD.padTop, outline ? outline.inset.top + 6 : 0),
    bottom: Math.max(CARD.padBottom, outline ? outline.inset.bottom + 4 : 0),
  }
  // On the canvas its border is around that room.
  const edge = edgeOf(options)
  const inner = card.width - pad.left - pad.right - 2 * edge
  const middle = card.x + edge + pad.left + inner / 2
  const icons = iconsOf(card, options)
  // An icon node (J76) has its icon large over the name, in the room its outline keeps.
  const iconNode = card.shape === 'icon'
  const iconsRoom = icons.length > 0 && !iconNode ? icons.length * CARD.iconStep + 14 : 0
  const items: DisplayItem[] = [
    outline
      ? group(
          [
            ...(options.live && isNote ? [noteShadow(card.width - 1, card.height - 1)] : []),
            ...(outline.look === 'none' ? [] : [{ type: 'path', d: outline.outline, fill: outline.look === 'solid' ? solid : fill, ...(outline.look === 'ground' || isNote ? { stroke: 'none' as const } : stroke) } satisfies DisplayItem]),
            ...outline.lines.map((line): DisplayItem => ({ type: 'path', d: line, fill: 'none', ...stroke })),
            ...(outline.filled ?? []).map((dot): DisplayItem => ({ type: 'path', d: dot, fill: MUTED, stroke: 'none' })),
          ],
          options.live ? withinBorder(card) : { at: { x: card.x + 0.5, y: card.y + 0.5 } },
        )
      : bordered(card, CARD.radius, fill, options, seenThrough(card, options)),
  ].flat()
  if (card.stuckOn !== undefined) items.push({ type: 'circle', part: 'pin', data: { pin: '' }, cx: card.x + card.width / 2, cy: card.y + 2, r: 8, fill: token('note-pin') })
  if (card.kind === 'person') {
    const x = middle - CARD.figure / 2
    const y = card.y - CARD.figure / 2 - 2
    if (far) items.push(...farEdge(card, boxIn(card, items)?.r ?? 0, far))
    // On the canvas it keeps the ground of a card that has no colour.
    items.push(...bordered({ x, y, width: CARD.figure, height: CARD.figure }, 10, options.live ? plainGround(card, options) : fill, options, { part: 'figure' }), { ...kindIcon('person', x + 6, y + 6, 16, token('card-foreground')), part: 'figure' })
  }

  // A pseudostate or a final state (J105) is its sign alone, as on the canvas.
  if (vertexSize(card.uml)) return [group(items)]
  // An OCL constraint (UML 10/15, #42) says its OCL in braces, as UML draws one and the canvas
  // does: its lines as written, in a monospaced font, from the top left; no name.
  const constraint = constraintText(card.uml)
  if (constraint !== undefined) return [group([...items, ...(options.live ? [constraintOnNote(card, constraint, middle - inner / 2, inner, pad, measure)] : constraintLines(card, constraint, inner, pad, measure))], { data: { constraint: '' } })]
  // On the canvas a note is its text alone, larger, from the top.
  if (options.live && isNote) return [group([...items, ...noteText(card, middle - inner / 2, inner, pad, options)])]
  // A box in the outline its metaclass gives it says its keywords over its name (J110: «executionEnvironment»).
  // So does a send or an accept in SysML's (SysML 6/10): «send», «accept». On the canvas they take room of their own there.
  const keywords = card.uml && card.shape && METACLASS_SHAPE[card.uml.metaclass] === card.shape ? umlKeywords(card.uml) : []
  const sysmlSaid = drawnInSysmlOutline(card) ? sysmlKeywordOf(card.sysml!) : undefined
  const over = sysmlSaid ?? keywords.map((keyword) => `«${keyword}»`).join(' ')
  const overLine = UML.keywordsLine * ((far?.keywords ?? 10.5) / 10.5)
  const overHeight = options.live && over !== '' ? UML.keywordsTop + overLine + CARD.descriptionGap : 0
  const sourceHeight = options.live && card.linkedFrom ? CARD.descriptionGap + CARD.typeLine : 0
  // Far out a name of three lines may take the room over it and under it too, within the outline.
  const from = card.y + edge + underEdge(card, far) + (outline ? pad.top : 0) + overHeight
  const to = card.y + card.height - edge - (outline ? pad.bottom : 0) - sourceHeight
  // A send or an accept in its own outline (SysML 6/10) says its title, `Stop() to driver`.
  const title = drawnInSysmlOutline(card) ? sysmlTitle(card.name, card.sysml!) : card.name
  const clear = card.holds && over === '' && !iconNode ? besideOpen(card, options) : 0
  const name = nameOf(title, Math.max(inner - 2 * iconsRoom, 20), options, to - from, { oneLine: card.holds, clear })
  const nameHeight = name.height
  // What runs inside a deployment node, under its name, as its card names it (J83, #63).
  const badge = badgeRoom(card, far)
  const free = card.height - pad.top - pad.bottom - 2 * edge - underEdge(card, far) - overHeight - nameHeight - sourceHeight - CARD.descriptionGap - badge
  const runs = card.inside ?? []
  const inside = runs.length === 0 ? { rows: [], scale: 1 } : far ? farInside(runs, inner, free, options) : insideNear(runs, inner, options)
  const insideHeight = inside.rows.length > 0 ? CARD.descriptionGap + insideTall(inside.rows.length) * inside.scale : 0
  // The description is Markdown; a picture has nothing but text for it, so it is drawn as plain
  // lines, as many as the card has room for (a card grows with its text), at least two.
  const type = typeOf(card, options)
  const typeHeight = options.live && !type ? 0 : typeHeightOf(card, options)
  const room = card.height - pad.top - pad.bottom - 2 * edge - typeHeight - overHeight - nameHeight - sourceHeight - insideHeight - CARD.descriptionGap
  // Under an Inside list, only the lines there is room for: the canvas cuts the text there (#63).
  const most = Math.max(runs.length > 0 ? 0 : 2, Math.floor(room / CARD.descriptionLine))
  // On the canvas it is as it is written, and cut off where the card ends; far out whole or not there.
  const read = options.live ? readText(card, inner, CARD_TEXT, options) : undefined
  const written = read?.whole && read.height > free - insideHeight ? undefined : read
  const lines = card.description && !options.live ? textLines(card.description, inner, measure) : []
  const description =
    lines.length <= most
      ? lines
      : most === 0
        ? []
        : // The last line takes what is left, as far as it goes.
          [...lines.slice(0, most - 1), truncate(lines.slice(most - 1).join(' '), inner, FONT.description, measure)]
  const content = overHeight + nameHeight + sourceHeight + insideHeight + (description.length > 0 ? CARD.descriptionGap + description.length * CARD.descriptionLine : 0) + (written ? CARD.descriptionGap + Math.min(written.height, Math.max(room, 0)) : 0)
  const top = card.y + edge + underEdge(card, far) + pad.top
  const bottom = card.y + card.height - edge - pad.bottom - typeHeight - (written || insideHeight > 0 ? badge : 0)
  // An icon node's name stands right under its icon, a container's on the canvas at its top; other text in the middle of the card.
  const middling = (iconNode || (options.live && card.holds) ? top : top + (bottom - top - content) / 2) + overHeight
  const start = far ? Math.max(from, Math.min(middling, to - nameHeight)) : middling
  items.push(...name.at(middle, start))
  if (keywords.length > 0 || sysmlSaid !== undefined) {
    if (options.live) items.push(keywordsLine(over, middle, start - CARD.descriptionGap - overLine, inner - 2 * (far ? 0 : UML.padX), options).item)
    else items.push(text({ x: middle, y: start - 7, part: 'keywords', ...lineIn(over, inner, FONT.keywords, options), font: FONT.keywords, size: 10.5, weight: 400, fill: MUTED }))
  }
  if (iconNode) {
    const size = iconNodeSize(card.width - 1, card.height - 1)
    const [x, y] = [card.x + card.width / 2 - size / 2, card.y + ICON_NODE_TOP]
    const [first] = icons
    items.push(
      first
        ? iconPicture(first, x, y, size, options, { tile: { pad: 4, r: 10 } })
        : options.live
          ? missingIcon(x, y, size, 'No icon yet: press Icons to give it one')
          : { type: 'rect', x: x + 1, y: y + 1, width: size - 2, height: size - 2, r: 10, fill: 'none', stroke: MUTED, strokeWidth: 2, dash: '6 4' },
    )
  } else icons.forEach((icon, i) => items.push(iconPicture(icon, card.x + edge + pad.left + clear + i * CARD.iconStep, start + nameHeight / 2 - CARD.icon / 2, CARD.icon, options)))
  if (sourceHeight > 0) items.push(sourceLine(card.linkedFrom!, middle, start + nameHeight + CARD.descriptionGap, inner, options))
  if (inside.rows.length > 0) items.push(insideList(inside.rows, middle, start + nameHeight + sourceHeight + CARD.descriptionGap, options, inside.scale))
  const below = start + nameHeight + sourceHeight + insideHeight + CARD.descriptionGap
  description.forEach((line, i) => items.push(textLine(middle, below + CARD.descriptionLine * (i + 0.5), line)))
  if (written) items.push(written.at(middle - inner / 2, below, room))
  // With an instance count the type keeps clear of it on both sides, still in the middle (J84).
  const countRoom = card.instances && options.live ? COUNT_ROOM : card.instances ? 2 * (measure(`x${card.instances}`, FONT.type) + 8) : 0
  if (type) items.push(...typeLine(card, type, middle, bottom + typeHeight / 2, inner - countRoom, options))
  // A deployment node's instance count, bottom right (J84).
  if (card.instances) items.push(text({ ...(options.live ? { x: card.x + card.width - 9, y: card.y + card.height - 12.5, line: 15 } : { x: card.x + card.width - 8, y: bottom + CARD.typeLine / 2 }), part: 'instances', text: `x${card.instances}`, font: FONT.type, size: 10, weight: 600, family: 'mono', fill: MUTED, anchor: 'end' }))
  return [group(items)]
}

/** Lines as written, wrapped to a width in a constraint's font, their indents kept. */
const writtenLines = (said: string, width: number, measure: Measure): string[] =>
  said.split('\n').flatMap((written) => {
    const indent = /^\s*/.exec(written)![0]
    const pieces = wrap(written.trim(), Math.max(width - measure(indent, FONT.constraint), 20), Infinity, FONT.constraint, measure)
    return pieces.length === 0 ? [''] : pieces.map((piece, at) => (at === 0 ? `${indent}${piece}` : piece))
  })

/** A constraint's lines on the canvas, where they are as large as any note's text, and cut off where the note ends. */
function constraintOnNote(card: SceneCard, said: string, left: number, width: number, pad: { top: number; bottom: number }, measure: Measure): DisplayItem {
  // The font is measured at 11 px and as much wider: a width grows with its font.
  const scale = CONSTRAINT.size / 11
  const items = writtenLines(said, width / scale, measure).map((line, at) =>
    text({ x: 0, y: CONSTRAINT.line * (at + 0.5), text: line, line: CONSTRAINT.line, font: FONT.constraint, size: CONSTRAINT.size, weight: 400, family: 'mono', fill: token('foreground'), anchor: 'start', extra: { keepSpaces: true, width: measure(line, FONT.constraint) * scale } }),
  )
  const y = card.y + EDGE + pad.top
  return shownText({ items, height: items.length * CONSTRAINT.line, wide: false, pictures: false }, said, width).at(left, y, card.y + card.height - EDGE - pad.bottom - y)
}
const CONSTRAINT = { size: 13, line: 17.875 }

/** The lines of a constraint's note, wrapped to its width, their indents kept, as many as it has room for. */
function constraintLines(card: SceneCard, said: string, width: number, pad: { left: number; top: number; bottom: number }, measure: Measure): DisplayItem[] {
  const line = 15
  const room = Math.max(1, Math.floor((card.height - pad.top - pad.bottom) / line))
  const lines = writtenLines(said, width, measure)
  const shown: Cut[] = lines.length <= room ? lines.map((text) => ({ text })) : [...lines.slice(0, room - 1).map((text) => ({ text })), cut(lines.slice(room - 1).join(' '), width, FONT.constraint, measure)]
  return shown.map((written, at) =>
    text({ x: card.x + pad.left, y: card.y + pad.top + line * (at + 0.5), part: 'text', ...written, font: FONT.constraint, size: 11, weight: 400, family: 'mono', fill: token('foreground'), anchor: 'start', extra: { keepSpaces: true } }),
  )
}

/** A note's text as the canvas sets it: what it says, else its name. */
function noteText(card: SceneCard, left: number, width: number, pad: { top: number; bottom: number }, options: Drawing): DisplayItem[] {
  let y = card.y + EDGE + pad.top
  const items: DisplayItem[] = []
  if (card.linkedFrom) {
    items.push(sourceLine(card.linkedFrom, left + width / 2, y, width, options))
    y += CARD.typeLine + CARD.descriptionGap
  }
  const words = cardText(card.description ?? card.name, width, NOTE_TEXT, options.measure).at(left, y, card.y + card.height - EDGE - pad.bottom - y)
  return [...items, { ...words, data: { 'note-text': '' } } as DisplayItem]
}

/** The label of a connector: on the canvas colour. */
const LABEL = { padX: 6, height: 22, radius: 4 }

/** How large a label is drawn at its own size. */
export const labelDrawn = (said: string, measure: Measure) => ({ width: measure(said, FONT.label) + 2 * LABEL.padX, height: LABEL.height })

/** The box a line's label takes, drawn so much larger. */
export function labelBox({ label, labelAt }: Pick<SceneConnector, 'label' | 'labelAt'>, measure: Measure, scale = 1) {
  if (!label || !labelAt) return undefined
  const own = labelDrawn(label, measure)
  const [width, height] = [own.width * scale, own.height * scale]
  return { x: labelAt.x - width / 2, y: labelAt.y - height / 2, width, height }
}

/** How an end's sign is filled: with the line's colour, the canvas's, or not. */
const endFill = (fill: string | undefined, colour: Paint): Paint => (fill === 'filled' ? colour : fill === 'hollow' ? token('canvas') : 'none')

/**
 * The ends of a UML relationship (issue #41), as the canvas draws them (canvas/umlEnds.ts): a
 * hollow triangle or diamond filled with the canvas, a filled diamond with the line's colour, an
 * open arrow, a cross; its multiplicity and role beside each end, edged with the canvas.
 */
function umlEndMarks(uml: UmlConnection, points: readonly Point[], colour: Paint): DisplayItem[] {
  return umlEnds(uml, points).flatMap((end): DisplayItem[] => [
    ...(end.path ? [{ type: 'path', part: end.side, data: { 'uml-end': end.mark }, d: end.path, fill: endFill(end.fill, colour), stroke: colour, strokeWidth: 1.5, join: 'round' } satisfies DisplayItem] : []),
    ...end.texts.map((said) =>
      text({ x: said.x, y: said.y, text: said.text, font: FONT.end, size: 11, weight: 400, fill: token('foreground'), anchor: said.anchor, part: end.side, data: { 'uml-end-text': '' }, extra: { strokeUnder: true, stroke: token('canvas'), strokeWidth: 3, join: 'round' } }),
    ),
  ])
}

/**
 * The ends of a SysML relationship (J140), as the canvas draws them (canvas/sysmlEnds.ts): a hollow
 * triangle filled with the canvas, with a feature typing's two dots or a redefinition's bar; a
 * dependency's open arrow; a composite membership's filled diamond at the owner.
 */
function sysmlEndMarks(sysml: SysmlConnection, points: readonly Point[], colour: Paint): DisplayItem[] {
  // The flows and messages a connection carries (SysML 4/10's gaps): a small arrow each, the way it runs.
  const carried = sysmlFlowMarks(sysml, points).map((mark): DisplayItem => ({ type: 'path', part: 'flow', data: { 'sysml-flow': mark.kind, direction: mark.direction }, d: mark.path, fill: colour, stroke: colour, strokeWidth: 1.5, join: 'round' }))
  const ends = sysmlEnds(sysml, points)
    .filter((end) => end.path !== undefined)
    .map((end) =>
      group(
        [
          { type: 'path', d: end.path!, fill: endFill(end.fill, colour), stroke: colour, strokeWidth: 1.5, join: 'round' },
          ...(end.extra ? [{ type: 'path', d: end.extra, fill: colour, stroke: colour, strokeWidth: 1.5, join: 'round' } satisfies DisplayItem] : []),
        ],
        { data: { 'sysml-end': end.mark }, part: end.side },
      ),
    )
  return [...carried, ...ends]
}

/** A line, its label drawn `scale` times its size. */
export function connector(connector: SceneConnector, measure: Measure, scale = 1): DisplayItem[] {
  // To the frame (J40): not done yet, nothing wrong; in ink, dashed, with an open arrowhead.
  const colour: Paint = connector.toFrame ? token('foreground') : connector.colour ? { line: connector.colour } : MUTED
  const { uml } = connector
  // A line that is UML too is drawn with UML's ends (J140), as on the canvas.
  const sysml = uml ? undefined : connector.sysml
  // A realization, a dependency, an include, an extend and an object flow (J106) are dashed, and SysML's dependency.
  const style = connector.line ?? (umlDashed(uml) || sysmlDashed(sysml) || connector.toFrame ? 'dashed' : undefined)
  const dash = connector.lifted ? LIFTED_DASHES : style ? LINE_DASHES[style] : undefined
  // A UML or SysML relationship has its ends instead of the arrow.
  const ends = uml ? umlEndMarks(uml, connector.points, colour) : sysml ? sysmlEndMarks(sysml, connector.points, colour) : []
  const items: DisplayItem[] = [
    { type: 'path', d: connector.path, fill: 'none', stroke: colour, strokeWidth: 1.5, ...(dash && { dash }), ...(!uml && !sysml && { end: { head: connector.toFrame ? 'open' : 'closed', paint: colour } }) },
    ...ends,
  ]
  // An assembly connector (J109): a ball and a socket in the middle of its line, clear of its label.
  const box = labelBox(connector, measure, scale)
  const joint = uml?.metaclass === 'Connector' && uml.kind === 'assembly' ? assemblySign(connector.points, box) : undefined
  if (joint)
    items.push(
      group(
        [
          { type: 'path', d: joint.socket, fill: 'none', stroke: colour, strokeWidth: 1.5 },
          { type: 'circle', cx: joint.ball.cx, cy: joint.ball.cy, r: joint.ball.r, fill: token('canvas'), stroke: colour, strokeWidth: 1.5 },
        ],
        { data: { 'uml-assembly': '' }, part: 'joint' },
      ),
    )
  if (!box) return items
  return [
    ...items,
    { type: 'rect', part: 'label', x: box.x, y: box.y, width: box.width, height: box.height, r: LABEL.radius * scale, fill: token('canvas') },
    text({ part: 'label', x: connector.labelAt!.x, y: connector.labelAt!.y, text: connector.label!, font: FONT.label, size: 12 * scale, weight: 500, fill: token('foreground'), ...(scale !== 1 && { extra: { width: measure(connector.label!, FONT.label) * scale } }) }),
  ]
}

/** The line of a frame, which the canvas has around the frame's room: a live picture's names stand so much further in. */
export const FRAME_LINE = 2

/** The lines of the page a frame's name and its kind stand in; none in the export, whose frames have no `line` around their room. */
const linesOfFrame = (line: number): { name?: number; small?: number } => (line > 0 ? { name: 20, small: 16 } : {})

/**
 * What stands on a frame drawn `scale` times as large, as if what is at `from` had gone to `to`.
 */
const grown = (items: readonly DisplayItem[], scale: number, from: Point, to: Point = from): DisplayItem => ({ type: 'group', at: { x: to.x - scale * from.x, y: to.y - scale * from.y }, scale, items })

/** The frame of the opened box; `far`: how large its name is there and whether its kind has room beside it, or nothing where neither has. */
export function boundary(frame: NonNullable<Scene['boundary']>, measure: Measure, line = 0, far: { scale: number; kind: boolean } | 'waits' = { scale: 1, kind: true }): DisplayItem[] {
  const colour = token(`kind-${frame.kind}`)
  const nameWidth = measure(frame.name, FONT.boundaryName)
  const at = { x: frame.x + line + 20, y: frame.y + line + 28 }
  const tag = frame.tag ?? `[${KIND_LABEL[frame.kind]}]`
  const lines = linesOfFrame(line)
  const around: DisplayItem = { type: 'rect', x: frame.x + 1, y: frame.y + 1, width: frame.width - 2, height: frame.height - 2, r: 22, fill: token('foreground'), fillOpacity: 0.02, stroke: MUTED, strokeOpacity: 0.45, strokeWidth: 2, dash: '6 4' }
  if (far === 'waits') return [around]
  const name: DisplayItem[] = [
    { type: 'rect', part: 'kind', x: at.x, y: at.y - 12, width: 24, height: 24, r: 8, fill: colour, fillOpacity: 0.14 },
    { ...kindIcon(frame.kind, at.x + 5, at.y - 7, 14, colour), part: 'kind' },
    text({ part: 'title', x: at.x + 32, y: at.y, text: frame.name, line: lines.name, font: FONT.boundaryName, size: 14, weight: 600, fill: token('foreground'), anchor: 'start' }),
    ...(far.kind ? [text({ part: 'type', x: at.x + 32 + nameWidth + 8, y: at.y, text: tag, line: lines.small, font: FONT.small, size: 12, weight: 400, fill: MUTED, anchor: 'start' })] : []),
    // A deployment node's instance count after its kind (J84).
    ...(far.kind && frame.instances ? [text({ part: 'instances', x: at.x + 32 + nameWidth + 8 + measure(tag, FONT.small) + 8, y: at.y, text: `x${frame.instances}`, line: lines.small, font: FONT.small, size: 12, weight: 600, ...(line > 0 && { family: 'mono' as const }), fill: MUTED, anchor: 'start' })] : []),
  ]
  return far.scale === 1 ? [around, ...name] : [around, grown(name, far.scale, { x: at.x, y: at.y - 12 })]
}

/** A group's frame as the canvas draws it: dashed, its name at the top left. */
export function groupFrame(frame: SceneGroup, options: Drawing, far?: { scale: number; top: number }): DisplayItem {
  const { measure } = options
  const style = frame.style
  // A cloud's frame has its icon at the top left, as on the canvas; the name stands after it.
  const icon = style?.icon !== undefined && options.icons.has(style.icon) ? style.icon : undefined
  const indent = icon ? 26 : 0
  const colour = groupColour(frame)
  // The canvas's border, 1.5 px thick in a colour, is around the frame's room.
  const edge = !options.live ? 0 : colour ? 1.5 : EDGE
  const inset = edge > 0 ? edge / 2 : 0.5
  // The name has the frame's width less the room of its × on the canvas, and its own padding.
  const room = frame.width - 2 * edge - 48 - indent
  const at = { x: frame.x + edge + 12 + indent, y: options.live ? frame.y + edge + GROUP.top + GROUP.name / 2 : frame.y + 12 }
  // A fill of its own lies under the lines and the cards on the canvas (`groupFill`), its frame over them.
  const fill: Look | undefined = frame.opacity === undefined ? undefined : options.live ? { fill: 'none' } : { fill: colour ?? MUTED, fillOpacity: frame.opacity / 100 }
  const line: Look = colour
    ? { ...(fill ?? { fill: colour, fillOpacity: style?.tinted ? 0.07 : 0 }), stroke: colour, strokeWidth: 1.5, ...(!style ? { dash: '4 3' } : style.dashed ? { dash: '6 4' } : {}) }
    : { ...(fill ?? { fill: token('foreground'), fillOpacity: 0.025 }), stroke: MUTED, strokeOpacity: 0.55, dash: '4 3' }
  // From half on the fill the name is in the ink of the page; the canvas has it on its own colour there.
  const strong = (frame.opacity ?? 0) >= 50
  const ink = colour && (options.live || !strong) ? colour : token('foreground')
  const name = lineIn(frame.name, room, FONT.groupName, options)
  const type = frame.type ? lineIn(`[${frame.type}]`, room, FONT.groupType, options) : undefined
  const ground: DisplayItem[] =
    options.live && strong
      ? [{ type: 'rect', part: 'title', x: at.x - GROUP.padX, y: at.y - GROUP.name / 2 - GROUP.padY, width: Math.max(measure(name.text, FONT.groupName), type ? measure(type.text, FONT.groupType) : 0) + 2 * GROUP.padX, height: GROUP.name + (type ? GROUP.type : 0) + 2 * GROUP.padY, r: 8, fill: token('canvas'), fillOpacity: 0.88 }]
      : []
  const named: DisplayItem[] = [
    ...(icon ? [{ type: 'image', part: 'icon', icon, x: frame.x + edge + 6, y: frame.y + edge + 6, width: 24, height: 24, ...(options.live && { title: options.live.iconTitle(icon), tile: { pad: 1, r: 6 } }) } satisfies DisplayItem] : []),
    ...ground,
    text({ x: at.x, y: at.y, part: 'title', ...name, line: lineOf(options, GROUP.name), font: FONT.groupName, size: 12, weight: 600, fill: ink, anchor: 'start' }),
    ...(type ? [text({ x: at.x, y: at.y + (options.live ? (GROUP.name + GROUP.type) / 2 : 13), part: 'type', ...type, line: lineOf(options, GROUP.type), font: FONT.groupType, size: 10, weight: 400, fill: MUTED, anchor: 'start' })] : []),
  ]
  // Far out all of it larger, as if its button stood `top` under the frame's line (canvas/frameNames.ts `groupNameAt`).
  const left = frame.x + edge + GROUP.left
  return group(
    [
      { type: 'rect', x: frame.x + inset, y: frame.y + inset, width: frame.width - 2 * inset, height: frame.height - 2 * inset, r: options.live ? GROUP.radius - inset : 16, ...line },
      ...(far ? [grown(named, far.scale, { x: left, y: frame.y + edge + GROUP.top - GROUP.padY }, { x: left, y: frame.y + edge + far.top })] : named),
    ],
    { data: { group: '' } },
  )
}

/** The colour of a group's frame: its own, or its style's. */
const groupColour = (frame: SceneGroup): Paint | undefined => (frame.colour ? { line: frame.colour } : frame.style?.colour ? { colour: frame.style.colour } : undefined)

/** A group's name on the canvas: how far under the frame's line it starts, its lines and the room around them. */
const GROUP = { radius: 18, left: 6, top: 6, name: 15, type: 12.5, padX: 6, padY: 2 }

/** The fill of a group's frame, which lies under the lines and the cards on the canvas; none where it has none of its own. */
export const groupFill = (frame: SceneGroup): DisplayItem | undefined =>
  frame.opacity === undefined ? undefined : { type: 'rect', x: frame.x, y: frame.y, width: frame.width, height: frame.height, r: GROUP.radius, fill: groupColour(frame) ?? MUTED, fillOpacity: frame.opacity / 100 }

/** The boundary of the box around the opened one (J96), as the canvas draws it (.enclosing): dashed, no fill, its name and kind at its top. */
export function enclosingFrame(frame: NonNullable<Scene['enclosing']>, measure: Measure, line = 0): DisplayItem {
  const at = { x: frame.x + line + 16, y: frame.y + 24 }
  const lines = linesOfFrame(line)
  return group(
    [
      { type: 'rect', x: frame.x + 1, y: frame.y + 1, width: frame.width - 2, height: frame.height - 2, r: 28, fill: 'none', stroke: MUTED, strokeOpacity: 0.55, strokeWidth: 2, dash: '6 4' },
      { ...kindIcon(frame.kind, at.x, at.y - 7, 14, MUTED), part: 'kind' },
      text({ part: 'title', x: at.x + 22, y: at.y, text: frame.name, line: lines.name, font: FONT.boundaryName, size: 14, weight: 600, fill: token('foreground'), anchor: 'start' }),
      text({ part: 'type', x: at.x + 22 + measure(frame.name, FONT.boundaryName) + 8, y: at.y, text: frame.tag ?? `[${KIND_LABEL[frame.kind]}]`, line: lines.small, font: FONT.small, size: 12, weight: 400, fill: MUTED, anchor: 'start' }),
    ],
    { data: { enclosing: frame.name } },
  )
}

/** How the key draws each kind of UML relationship (J89): dashed or not, and what stands at its ends. */
const UML_LOOK: Record<UmlKeyRelationship, { dashed?: boolean; start?: 'hollow-diamond' | 'filled-diamond'; end?: 'triangle' | 'filled-triangle' | 'arrow' }> = {
  Association: {},
  Aggregation: { start: 'hollow-diamond' },
  Composition: { start: 'filled-diamond' },
  Generalization: { end: 'triangle' },
  Realization: { dashed: true, end: 'triangle' },
  Dependency: { dashed: true, end: 'arrow' },
  Include: { dashed: true, end: 'arrow' },
  Extend: { dashed: true, end: 'arrow' },
  Transition: { end: 'arrow' },
  // The deployment, package and object diagrams' (J110): dependencies with a keyword, plain lines.
  Manifestation: { dashed: true, end: 'arrow' },
  Deployment: { dashed: true, end: 'arrow' },
  CommunicationPath: {},
  Import: { dashed: true, end: 'arrow' },
  Access: { dashed: true, end: 'arrow' },
  Merge: { dashed: true, end: 'arrow' },
  Link: {},
  // A profile's (UML 15/15): an extension with a filled triangle, an «apply» dashed.
  Extension: { end: 'filled-triangle' },
  ProfileApplication: { dashed: true, end: 'arrow' },
}

/** How a lifeline is dashed (J97), on the canvas and in the export. */
export const LIFELINE_DASHES = '6 5'

/** An entry's sign, 20 px wide, its top-left corner at x, y: drawn as the canvas key draws it. */
function keySign(sign: KeySign, x: number, y: number, options: Drawing): DisplayItem[] {
  const muted = MUTED
  const square = (look: Look): DisplayItem => ({ type: 'rect', x: x + 0.5, y: y + 0.5, width: 19, height: 19, r: 6, ...look })
  const at = (dy: number) => ({ x, y: y + dy })
  switch (sign.type) {
    case 'kind':
      return [{ type: 'rect', x, y, width: 20, height: 20, r: 6, fill: token('muted') }, kindIcon(sign.kind, x + 4, y + 4, 12, muted)]
    case 'external':
      return [square({ fill: token('muted'), stroke: token('border') })]
    // The export draws no badge of decisions (J101), so its key has no entry for one.
    case 'decisions':
      return []
    case 'linked':
      return [text({ x: x + 10, y: y + 10, text: 'from', font: FONT.badge, size: 10, weight: 400, fill: muted, italic: true })]
    case 'enclosing':
      return [{ type: 'rect', x: x + 1, y: y + 1, width: 18, height: 18, r: 6, fill: 'none', stroke: muted, strokeOpacity: 0.55, strokeWidth: 2, dash: '4 3' }]
    case 'group':
      return [square({ fill: token('foreground'), fillOpacity: 0.025, stroke: muted, strokeOpacity: 0.55, dash: '4 3' })]
    case 'groupStyle': {
      const { style } = sign
      const colour: Paint = { colour: style.colour }
      return [square({ fill: colour, fillOpacity: style.tinted ? 0.07 : 0, stroke: colour, strokeWidth: 1.5, ...(style.dashed && { dash: '4 3' }) })]
    }
    case 'groupColour': {
      const colour: Paint = { line: sign.colour }
      return [square({ fill: colour, fillOpacity: 0.1, stroke: colour, strokeWidth: 1.5, ...((!sign.style || sign.style.dashed) && { dash: '4 3' }) })]
    }
    case 'line': {
      const colour: Paint = sign.open ? token('foreground') : sign.colour === undefined ? muted : { line: sign.colour }
      const dash = sign.lifted ? LIFTED_DASHES : sign.line ? LINE_DASHES[sign.line] : undefined
      const head: DisplayItem = sign.open ? { type: 'path', d: 'M14 1l6 3-6 3', fill: 'none', stroke: colour, strokeWidth: 1.2 } : { type: 'path', d: 'M14 1l6 3-6 3z', fill: colour }
      return [group([{ type: 'path', d: 'M0 4h15', stroke: colour, strokeWidth: 1.5, ...(dash && { dash }) }, head], { at: at(6) })]
    }
    case 'umlClass':
      return [
        group(
          [
            { type: 'rect', x: 1, y: 1, width: 18, height: 14, r: 1, strokeWidth: 1.2 },
            { type: 'path', d: 'M1 6h18M1 10.5h18', strokeWidth: 1 },
          ],
          { at: at(2), fill: 'none', stroke: muted },
        ),
      ]
    case 'umlAbstract':
      return [text({ x: x + 10, y: y + 10, text: 'A', font: FONT.small, size: 12, weight: 600, fill: muted, italic: true })]
    case 'umlRelationship': {
      const look = UML_LOOK[sign.kind]
      return [
        group(
          [
            { type: 'path', d: `M${look.start ? 9 : 0} 5H${look.end === 'triangle' || look.end === 'filled-triangle' ? 13 : 19}`, strokeWidth: 1.3, ...(look.dashed && { dash: '3 2' }) },
            ...(look.start ? [{ type: 'path', d: 'M1 5l4-3 4 3-4 3z', strokeWidth: 1, fill: look.start === 'filled-diamond' ? muted : 'none' } satisfies DisplayItem] : []),
            ...(look.end === 'triangle' ? [{ type: 'path', d: 'M19 5l-6-4v8z', strokeWidth: 1, fill: 'none' } satisfies DisplayItem] : []),
            ...(look.end === 'filled-triangle' ? [{ type: 'path', d: 'M19 5l-6-4v8z', strokeWidth: 1, fill: muted } satisfies DisplayItem] : []),
            ...(look.end === 'arrow' ? [{ type: 'path', d: 'M14 1.5l5 3.5-5 3.5', strokeWidth: 1.2, fill: 'none' } satisfies DisplayItem] : []),
          ],
          { at: at(5), stroke: muted },
        ),
      ]
    }
    // SysML v2 (J140): a definition's or a usage's corners, a relationship's ends.
    case 'sysml':
      return [group(sysmlKeyParts(sign.look).map((part): DisplayItem => ({ type: 'path', d: part.d, fill: part.fill === 'line' ? muted : 'none', ...(part.dashed && { dash: '3 2' }) })), { at: at(3), stroke: muted, strokeWidth: 1.2 })]
    // A UML activity (J106): a node as the canvas draws it, a flow, a lightning, a guard.
    case 'umlActivityNode':
      return [group(activityKeyParts(sign.node).map((part): DisplayItem => ({ type: 'path', d: part.d, fill: part.fill === 'line' ? muted : 'none' })), { at: at(3), stroke: muted, strokeWidth: 1.2 })]
    // An interaction overview (J116): a node's frame with its pentagon.
    case 'umlInteractionNode':
      return [group(interactionNodeKeyParts(sign.node).map((d): DisplayItem => ({ type: 'path', d })), { at: at(3), stroke: muted, strokeWidth: 1.2, fill: 'none' })]
    case 'umlFlow':
    case 'umlInterrupting':
      return [
        group(
          [
            { type: 'path', d: 'M0 5H19', strokeWidth: 1.3, ...(sign.type === 'umlFlow' && sign.kind === 'ObjectFlow' && { dash: '3 2' }) },
            { type: 'path', d: 'M14 1.5l5 3.5-5 3.5', strokeWidth: 1.2 },
            ...(sign.type === 'umlInterrupting' ? [{ type: 'path', d: 'M3 5l3-4 3 8 3-4', strokeWidth: 1.2 } satisfies DisplayItem] : []),
          ],
          { at: at(5), stroke: muted, fill: 'none' },
        ),
      ]
    case 'umlGuard':
      return [text({ x: x + 10, y: y + 10, text: '[ ]', font: FONT.badge, size: 10, weight: 400, fill: muted, family: 'mono' })]
    // A component diagram or a composite structure (J109): a sign as the canvas draws it.
    case 'umlStructure':
      return [group(structureKeyParts(sign.sign).map((part): DisplayItem => ({ type: 'path', d: part.d, fill: part.fill === 'line' ? muted : part.fill === 'canvas' ? token('canvas') : 'none' })), { at: at(3), stroke: muted, strokeWidth: 1.2 })]
    case 'fill':
      return [square({ fill: { fill: sign.colour }, stroke: token('border') })]
    case 'note':
      return [square({ fill: token('note'), stroke: token('border') })]
    case 'icon':
      return [options.icons.has(sign.name) ? { type: 'image', icon: sign.name, x: x + 1, y: y + 1, width: 18, height: 18 } : square({ fill: token('muted') })]
    case 'shape': {
      const drawing = boxShape(sign.shape, 20, 16)
      const look = drawing.look
      const ink = drawing.strong ? token('foreground') : muted
      return [
        group(
          [
            ...(look === 'none' ? [] : [{ type: 'path', d: drawing.outline, fill: look === 'solid' ? ink : 'none', ...(look === 'ground' && { stroke: 'none' }) } satisfies DisplayItem]),
            ...drawing.lines.map((line): DisplayItem => ({ type: 'path', d: line, fill: 'none' })),
            ...(drawing.filled ?? []).map((dot): DisplayItem => ({ type: 'path', d: dot, fill: ink, stroke: 'none' })),
          ],
          { at: at(2), stroke: ink, strokeWidth: 1.2, join: 'round' },
        ),
      ]
    }
    case 'instances':
      return [text({ x, y: y + 10, text: `x${sign.count}`, font: FONT.badge, size: 10, weight: 600, fill: muted, anchor: 'start', family: 'mono' })]
    // A perspective (J12): its name has no sign, each tag its badge, a card without one faded.
    case 'perspective':
      return []
    case 'badge':
      return [badgeSign(x, y + 6, sign.colour)]
    case 'untagged':
      return [square({ fill: token('card'), stroke: token('border'), opacity: 0.25 })]
    // A sequence diagram's lifeline (J97).
    case 'lifeline':
      return [{ type: 'path', d: `M${n(x + 10)} ${n(y + 1)}V${n(y + 19)}`, stroke: muted, strokeWidth: 1.5, dash: LIFELINE_DASHES }]
    // A UML sequence diagram (J107): a message as it is drawn, an activation, a fragment.
    case 'message':
      return sign.kind === 'destroy'
        ? [{ type: 'path', d: `M${n(x)} ${n(y + 10)}h12M${n(x + 13)} ${n(y + 6)}l6 8M${n(x + 19)} ${n(y + 6)}l-6 8`, stroke: muted, strokeWidth: 1.4, fill: 'none' }]
        : [
            { type: 'path', d: `M${n(x)} ${n(y + 10)}h18`, stroke: muted, strokeWidth: 1.3, ...(sign.kind === 'create' && { dash: '3 2' }) },
            { type: 'path', d: `M${n(x + 14)} ${n(y + 6.5)}l5 3.5-5 3.5`, stroke: muted, strokeWidth: 1.2, fill: 'none' },
          ]
    case 'activation':
      return [{ type: 'rect', x: x + 7, y: y + 2, width: 6, height: 16, fill: token('card'), stroke: muted, strokeWidth: 1.2 }]
    // SysML v2's event occurrence (SysML 7/10): a dot on a lifeline.
    case 'event':
      return [
        { type: 'path', d: `M${n(x + 10)} ${n(y + 1)}V${n(y + 19)}`, stroke: muted, strokeWidth: 1.5, dash: LIFELINE_DASHES },
        { type: 'circle', cx: x + 10, cy: y + 10, r: 4, fill: token('foreground') },
      ]
    case 'fragment':
      return [
        { type: 'rect', x: x + 1, y: y + 3, width: 18, height: 14, fill: 'none', stroke: muted, strokeWidth: 1.2 },
        { type: 'path', d: `M${n(x + 1)} ${n(y + 8)}h6l2-2v-3`, fill: 'none', stroke: muted, strokeWidth: 1 },
      ]
    // A timing diagram (J115): a state line's step, a value's crossing, a constraint's bar.
    case 'timing':
      return [
        group(
          [
            sign.sign === 'state'
              ? { type: 'path', d: `M${n(x)} ${n(y + 15)}H${n(x + 9)}V${n(y + 5)}H${n(x + 20)}`, fill: 'none', stroke: token('foreground'), strokeWidth: 1.5 }
              : sign.sign === 'value'
                ? { type: 'path', d: `M${n(x)} ${n(y + 10)}L${n(x + CROSSING)} ${n(y + 4)}H${n(x + 20 - CROSSING)}L${n(x + 20)} ${n(y + 10)}L${n(x + 20 - CROSSING)} ${n(y + 16)}H${n(x + CROSSING)}Z`, fill: token('card'), stroke: token('foreground'), strokeWidth: 1.2 }
                : { type: 'path', d: `M${n(x + 1)} ${n(y + 10)}H${n(x + 19)}M${n(x + 1)} ${n(y + 6)}V${n(y + 14)}M${n(x + 19)} ${n(y + 6)}V${n(y + 14)}`, stroke: muted, strokeWidth: 1.2 },
          ],
          { data: { 'timing-sign': sign.sign } },
        ),
      ]
  }
}

/** How wide a meaning may run under its entry's words before it wraps. */
const MEANING_WIDTH = 220
const MEANING = { line: 14, most: 6 }

/** The key's entries, each with its sign, its words and the lines of its meaning. */
function keyEntries(scene: Scene, measure: Measure) {
  return keyList(scene.key).map((entry) => {
    const meaning = ownOf(scene.meanings, entry.id)
    return { ...entry, meaning: meaning ? wrap(meaning, MEANING_WIDTH, MEANING.most, FONT.meaning, measure) : [] }
  })
}

/** A badge of a perspective as the key shows it: a small pill in the tag's colour. */
function badgeSign(x: number, y: number, colour: LineColour): DisplayItem {
  return { type: 'rect', x: x + 0.5, y: y + 0.5, width: 19, height: 9, r: 4.5, fill: { line: colour }, fillOpacity: 0.22, stroke: { line: colour } }
}

/**
 * A card's badge under a perspective (J12): its tag in a pill in the
 * tag's colour, across the middle of its bottom edge, with what it means as its tooltip.
 */
function perspectiveBadge(card: SceneCard, options: Drawing): DisplayItem[] {
  const { measure } = options
  const badge = card.perspective
  if (!badge) return []
  const colour: Paint = { line: badge.colour }
  const words = lineIn(badge.tag, card.width * 0.8 - 16, FONT.badge, options)
  const width = measure(words.text, FONT.badge) + 16
  // 16 px high, 12 of them under the card, clear of its type on the last line.
  const [x, y] = [card.x + (card.width - width) / 2, card.y + card.height - 4]
  return [
    group(
      [
        { type: 'rect', x, y, width, height: 16, r: 8, fill: token('card') },
        { type: 'rect', x: x + 0.5, y: y + 0.5, width: width - 1, height: 15, r: 7.5, fill: colour, fillOpacity: 0.22, stroke: colour },
        text({ x: x + width / 2, y: y + 8, ...words, font: FONT.badge, size: 10, weight: 600, fill: token('card-foreground') }),
      ],
      { data: { perspective: '' }, part: 'badge', title: `Perspective: ${badge.group} - ${badge.tag}` },
    ),
  ]
}

/** What the view leaves off (J94), as one line: "Left off this view: Logging, Auditing". */
const leftOffNote = (names: readonly string[]) => `Left off this view: ${names.join(', ')}`
const NOTE = { padX: 12, height: 32 }

const KEY = { padX: 12, padTop: 8, heading: 16, gap: 6, row: 20, padBottom: 10 }

function keySize(scene: Scene, measure: Measure) {
  const entries = keyEntries(scene, measure)
  if (entries.length === 0) return undefined
  const words = Math.max(
    measure('KEY', FONT.keyHeading) + 1.5,
    ...entries.map((entry) => 28 + Math.max(measure(entry.words, FONT.small), ...entry.meaning.map((line) => measure(line, FONT.meaning)))),
  )
  const rows = entries.reduce((sum, entry) => sum + KEY.row + entry.meaning.length * MEANING.line, 0)
  const height = KEY.padTop + KEY.heading + rows + (entries.length - 1) * KEY.gap + KEY.padBottom + 6
  return { entries, width: Math.ceil(words + 2 * KEY.padX), height }
}

function keyBox(size: NonNullable<ReturnType<typeof keySize>>, x: number, y: number, options: Drawing): DisplayItem {
  const items: DisplayItem[] = [
    { type: 'rect', x: x + 0.5, y: y + 0.5, width: size.width - 1, height: size.height - 1, r: 14, fill: token('popover'), stroke: token('border') },
    text({ x: x + KEY.padX, y: y + KEY.padTop + KEY.heading / 2, text: 'KEY', font: FONT.keyHeading, size: 12, weight: 500, fill: MUTED, anchor: 'start', extra: { letterSpacing: 0.3 } }),
  ]
  let top = y + KEY.padTop + KEY.heading + 6
  for (const entry of size.entries) {
    items.push(
      group(keySign(entry.sign, x + KEY.padX, top, options), { data: { 'key-sign': entry.id } }),
      text({ x: x + KEY.padX + 28, y: top + KEY.row / 2, text: entry.words, font: FONT.small, size: 12, weight: 400, fill: token('foreground'), anchor: 'start' }),
      // What the entry means (J92), under its words, in the muted colour.
      ...entry.meaning.map((line, i) =>
        text({ x: x + KEY.padX + 28, y: top + KEY.row + i * MEANING.line + MEANING.line / 2 - 2, text: line, font: FONT.meaning, size: 11, weight: 400, fill: MUTED, anchor: 'start', data: { 'key-meaning': '' } }),
      ),
    )
    top += KEY.row + entry.meaning.length * MEANING.line + KEY.gap
  }
  return group(items)
}

/** The arrowheads the lines of a scene may end in: the plain line's always, the frame's, and one of each colour a line has. */
function arrowheadsOf(scene: Scene): Arrowhead[] {
  return [
    { head: 'closed', paint: MUTED },
    ...(scene.connectors.some((c) => c.toFrame) ? [{ head: 'open', paint: token('foreground') } satisfies Arrowhead] : []),
    ...LINE_COLOURS.filter((colour) => scene.connectors.some((c) => !c.toFrame && c.colour === colour)).map((colour): Arrowhead => ({ head: 'closed', paint: { line: colour } })),
  ]
}

/** Whose the custom icons of the drawing are, and under what licence (#104): one line each. */
export const creditsOf = (scene: Scene, options: Drawing): string[] => [...options.icons].filter((name) => ownOf(scene.customIcons, name)).sort().map((name) => `${name}: ${scene.customIcons![name]!.credit}`)

/** A sequence diagram's lifeline (J97): dashed, down from its card. */
export const lifelineItem = (l: { x: number; top: number; bottom: number }): DisplayItem => ({ type: 'path', data: { lifeline: '' }, d: `M${n(l.x)} ${n(l.top)}V${n(l.bottom)}`, fill: 'none', stroke: MUTED, strokeOpacity: 0.7, strokeWidth: 1.5, dash: LIFELINE_DASHES })

/** The line from a sticky note's pin to what it is stuck on (J69). */
export const tetherItems = ({ from, to }: { from: Point; to: Point }): DisplayItem[] => [
  { type: 'path', data: { tether: '' }, d: `M${n(from.x)} ${n(from.y)}L${n(to.x)} ${n(to.y)}`, fill: 'none', stroke: token('note-pin'), strokeWidth: 1.5, dash: '4 4' },
  { type: 'circle', cx: to.x, cy: to.y, r: 3.5, fill: token('note-pin') },
]

/** An item as the export has it: what only a live picture says (`part`, `full`, `links`) left out. */
function asExported(item: DisplayItem): DisplayItem {
  const said: DisplayItem = { ...item }
  delete said.part
  if (said.type === 'text') {
    delete said.full
    delete said.links
  }
  return said.type === 'group' ? { ...said, items: said.items.map(asExported) } : said
}

/** How far a card reaches: its box, a person's figure over it, a port's name, its interfaces' names. */
export function growByCard(bounds: Bounds, c: SceneCard, measure: Measure): void {
  grow(bounds, c.x, c.y, c.width, c.height)
  if (c.kind === 'person') grow(bounds, c.x, c.y - CARD.figure / 2 - 2)
  // A port's name and the lollipops and sockets of a card (J109) reach out of it.
  if (isPort(c)) {
    const name = measure(portName(c), FONT.end)
    grow(bounds, c.x - name - 3, c.y - 16, c.width + 2 * (name + 3), c.height + 32)
  }
  for (const sign of c.uml?.provided?.length || c.uml?.required?.length ? interfaceSigns(c, c.uml, isPort(c) ? (c.portSide ?? 'right') : undefined) : []) {
    const said = measure(sign.name, FONT.end)
    const left = sign.label.anchor === 'start' ? sign.label.x : sign.label.anchor === 'end' ? sign.label.x - said : sign.label.x - said / 2
    grow(bounds, c.x + left, c.y + sign.label.y - 10, said, 20)
  }
}

/** How far a connector reaches: its points, the texts at a UML relationship's ends, its label. */
export function growByConnector(bounds: Bounds, c: SceneConnector, measure: Measure): void {
  for (const point of c.points) grow(bounds, point.x, point.y)
  // The multiplicities and roles beside the ends of a UML relationship.
  for (const said of c.uml ? umlEnds(c.uml, c.points).flatMap((end) => end.texts) : []) {
    const width = measure(said.text, FONT.end)
    const left = said.anchor === 'start' ? said.x : said.anchor === 'end' ? said.x - width : said.x - width / 2
    grow(bounds, left, said.y - 8, width, 16)
  }
  const box = labelBox(c, measure)
  if (box) grow(bounds, box.x, box.y, box.width, box.height)
}

/** Bounds that hold nothing yet. */
export const nothing = (): Bounds => ({ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity })

/** How far all of a diagram reaches, in the coordinates its cards stand in. */
export function boundsOf(scene: Scene, measure: Measure): Bounds {
  const bounds = nothing()
  for (const c of scene.cards) growByCard(bounds, c, measure)
  for (const c of scene.connectors) growByConnector(bounds, c, measure)
  if (scene.boundary) grow(bounds, scene.boundary.x, scene.boundary.y, scene.boundary.width, scene.boundary.height)
  if (scene.enclosing) grow(bounds, scene.enclosing.x, scene.enclosing.y, scene.enclosing.width, scene.enclosing.height)
  for (const l of scene.lifelines ?? []) grow(bounds, l.x, l.top, 0, l.bottom - l.top)
  for (const b of scene.interaction ? interactionBoxes(scene.interaction) : []) grow(bounds, b.x, b.y, b.width, b.height)
  for (const b of scene.timing ? timingBoxes(scene.timing) : []) grow(bounds, b.x, b.y, b.width, b.height)
  for (const g of scene.groups ?? []) grow(bounds, g.x, g.y, g.width, g.height)
  if (bounds.left === Infinity) Object.assign(bounds, { left: 0, top: 0, right: 0, bottom: 0 })

  for (const c of scene.cards) if (c.perspective) grow(bounds, c.x, c.y + c.height + 12)
  return bounds
}

/** Where the corner of a whole picture lies in the coordinates the cards stand in: its title and its margin are before the diagram. */
export const cornerOf = (bounds: Bounds): Point => ({ x: bounds.left - MARGIN, y: bounds.top - DIAGRAM_TOP })

/** What a diagram is drawn of, without its title, its key and its note, where the scene has it. */
function diagramItems(scene: Scene, options: Drawing): DisplayItem[] {
  const { measure } = options
  // A UML sequence diagram (J107): its fragments under its lifelines, its activations over them.
  const interaction = scene.interaction ? interactionItems(scene.interaction, measure) : { under: [], over: [] }
  return [
    ...(scene.enclosing ? [enclosingFrame(scene.enclosing, measure)] : []),
    ...(scene.boundary ? boundary(scene.boundary, measure) : []),
    // The frames of groups under the connectors and the cards, as on the canvas.
    ...(scene.groups ?? []).map((g) => groupFrame(g, options)),
    ...interaction.under,
    // A UML timing diagram (J115): its bands, constraints and axis under its messages.
    ...(scene.timing ? timingItems(scene.timing) : []),
    // A sequence diagram's lifelines under its arrows (J97).
    ...(scene.lifelines ?? []).map(lifelineItem),
    ...interaction.over,
    // Connectors under the cards, their labels over the lines, as on the canvas.
    ...scene.connectors.flatMap((c) => connector(c, measure)),
    ...(scene.tethers ?? []).flatMap(tetherItems),
    ...scene.cards.flatMap((c) => cardItems(c, options)),
  ]
}

/**
 * How a scene is drawn: the picture of a view as the export draws it, or an `area` of the diagram alone, in the pixels its
 * cards stand in, without the title and the key. Its width and height are whole pixels.
 */
export function displayListOf(scene: Scene, given: DrawingOptions & { area?: Area }): DisplayList {
  const options: Drawing = { icons: new Set(), measure: given.measure, ...(given.icons && { icons: given.icons }) }
  const { measure } = options
  if (given.area) {
    const { x, y, width, height } = given.area
    const items = [{ type: 'rect', x: 0, y: 0, width, height, fill: token('canvas') } satisfies DisplayItem, group(diagramItems(scene, options), { at: { x: 0 - x, y: 0 - y } })]
    return { width, height, title: scene.title, credits: creditsOf(scene, options), arrowheads: arrowheadsOf(scene), items: items.map(asExported) }
  }
  const bounds = boundsOf(scene, measure)
  const key = keySize(scene, measure)
  const diagram = { width: bounds.right - bounds.left, height: bounds.bottom - bounds.top }
  const titleWidth = measure(scene.title, FONT.title)
  // The note of what is left off this view (J94) stands under the diagram, over the key.
  const note = scene.leftOff && scene.leftOff.length > 0 ? leftOffNote(scene.leftOff) : undefined
  const noteWidth = note === undefined ? 0 : Math.ceil(measure(note, FONT.small) + 2 * NOTE.padX)
  const width = Math.ceil(Math.max(diagram.width, titleWidth, key?.width ?? 0, noteWidth) + 2 * MARGIN)
  const noteTop = DIAGRAM_TOP + diagram.height + GAP
  const keyTop = note === undefined ? noteTop : noteTop + NOTE.height + GAP / 2
  const height = Math.ceil(key ? keyTop + key.height + MARGIN : note !== undefined ? keyTop - GAP / 2 + MARGIN : DIAGRAM_TOP + diagram.height + MARGIN)

  const items: DisplayItem[] = [
    { type: 'rect', x: 0, y: 0, width, height, fill: token('canvas') },
    text({ x: MARGIN, y: MARGIN + TITLE_HEIGHT / 2, text: scene.title, font: FONT.title, size: 16, weight: 600, fill: token('foreground'), anchor: 'start' }),
    group(diagramItems(scene, options), { at: { x: MARGIN - bounds.left, y: DIAGRAM_TOP - bounds.top } }),
    ...(note === undefined
      ? []
      : [
          group(
            [
              { type: 'rect', x: MARGIN + 0.5, y: noteTop + 0.5, width: noteWidth - 1, height: NOTE.height - 1, r: 14, fill: token('popover'), stroke: token('border'), dash: '4 3' },
              text({ x: MARGIN + NOTE.padX, y: noteTop + NOTE.height / 2, text: note, font: FONT.small, size: 12, weight: 400, fill: MUTED, anchor: 'start' }),
            ],
            { data: { 'left-off': '' } },
          ),
        ]),
    ...(key ? [keyBox(key, MARGIN, keyTop, options)] : []),
  ]
  return { width, height, title: scene.title, credits: creditsOf(scene, options), arrowheads: arrowheadsOf(scene), items: items.map(asExported) }
}
