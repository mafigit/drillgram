import { plainLines } from '@/lib/markdown'
import { LINE_COLOURS, LINE_COLOUR_HEX, FILL_COLOUR_HEX, METACLASS_SHAPE, constraintText, instanceTitle, isControlNode, isInstance, isPort, isInterconnectionJunction, junctionTitle, portNameOutside, printAttribute, printOperation, printSlot, printSysmlFeature, sysmlSign, sysmlCompartmentsOf, sysmlSubjectFrame, sysmlTitle, typedName, vertexSize } from '@drillgram/model'
import type { BorderSide, BoxShape, ElementKind, LineColour, LineStyle, FillColour, Point, SysmlConnection, SysmlElement, TableColumn, UmlConnection, UmlElement } from '@drillgram/model'
import { codeBadge, isAbstractCode } from '../components/canvas/codeLanguages'
import { KIND_LABEL, cardType } from '../components/canvas/kinds'
import { LIFTED_DASHES, LINE_DASHES } from '../components/canvas/lineStyles'
import { ICON_NODE_TOP, boxShape, iconNodeSize } from '../components/canvas/shapes'
import type { GroupStyleLook } from '../components/canvas/groupStyles'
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
import { INSIDE_SHOWN } from '../components/canvas/types'
import { COLOURS } from './palette'
import { interactionBoxes, interactionSvg } from './interactionSvg'
import type { SceneInteraction } from './interactionSvg'
import { CROSSING, timingBoxes, timingSvg } from './timingSvg'
import type { SceneTiming } from './timingSvg'
import { keyList, sysmlKeyParts } from './key'
import type { DiagramKey, KeySign, UmlKeyRelationship } from './key'

// The diagram as an SVG file of its own: what the canvas shows, drawn again with plain shapes and
// text, so that any program can open it (no HTML inside, no links to the app). The cards follow
// canvas/ObjectNode.vue, the connectors canvas/ConnectionEdge.vue and the key
// canvas/CanvasKey.vue. Only the diagram: no buttons, no selection, no grid.

/** A card, where it is on the diagram. */
export interface SceneCard {
  x: number
  y: number
  width: number
  height: number
  name: string
  kind: ElementKind
  description?: string
  technology?: string
  external: boolean
  /** Names of its icons, in their order. */
  icons: readonly string[]
  /** Its outline, when it is not a plain rectangle (components/canvas/shapes.ts). */
  shape?: BoxShape
  /** The columns of a table, in their order. */
  columns?: readonly TableColumn[]
  /** The name of the card a sticky note is stuck on: it has a pin. */
  stuckOn?: string
  /** The colour the card is filled with; the light theme's card without (a sticky note: yellow). */
  fill?: FillColour
  /** A deployment node's instance count, without the "x" (J84). */
  instances?: string
  /** What runs inside a deployment node (J83), in the order its card names it: a small box each under its name (#63). */
  inside?: readonly string[]
  /** Under a perspective (J12): its tag of the perspective's group, a badge on its bottom edge. */
  perspective?: { group: string; tag: string; colour: LineColour }
  /** Faded: under a perspective it has no tag of its group. */
  faded?: boolean
  /** What it is in UML (issue #41): a classifier is drawn with its compartments, unless it has an outline. */
  uml?: UmlElement
  /**
   * What it is in SysML v2 (J140): drawn with its keyword, its corners and its compartments, unless
   * it has an outline or is drawn as a UML classifier; a port usage is a port.
   */
  sysml?: SysmlElement
  /** A UML port or a SysML port usage stuck on its box (J109, J140): the side of the box it stands on. */
  portSide?: BorderSide
  /** An inline interaction of an interaction overview (J116): a line per message, drawn in its frame. */
  inlineMessages?: readonly string[]
}

/** A connector, as the canvas draws it. */
export interface SceneConnector {
  /** The SVG path of its line. */
  path: string
  /** The points it runs through, to know how far it reaches. */
  points: readonly Point[]
  label?: string
  /** The middle of its label. */
  labelAt?: Point
  /** It runs to the frame: no part of the opened object has this connection yet. Drawn red. */
  toFrame?: boolean
  /** The colour of its line and arrowhead; the usual grey without. */
  colour?: LineColour
  /** Dashed or dotted; solid without (J85). */
  line?: LineStyle
  /** It stands for the relationships of the parts of its ends, one level down (J18): drawn with `LIFTED_DASHES`. */
  lifted?: boolean
  /** What it is in UML (issue #41): its ends drawn as UML draws them, instead of the arrow. */
  uml?: UmlConnection
  /** What it is in SysML v2 (J140): its ends drawn as SysML draws them, instead of the arrow; UML's go first where it is both. */
  sysml?: SysmlConnection
}

/** A frame around some cards of the view (a group): its name and what it is stand on it. */
export interface SceneGroup {
  name: string
  /** What it is ("Deployment Node"), shown in brackets under the name. */
  type?: string
  /** How a cloud draws it (J77, canvas/groupStyles.ts); dashed and grey without. */
  style?: GroupStyleLook
  /** Its own colour (J86), over its style's. */
  colour?: LineColour
  /** How strongly its colour fills it, 0 to 100 (J86); its usual tint without. */
  opacity?: number
  x: number
  y: number
  width: number
  height: number
}

export { LIFELINE_KEY, REPLY_KEY, STEP_KEY } from './key'

/** What the export draws: the open diagram. */
export interface Scene {
  /** What the drawing is titled: the diagram's type and scope (J93), "Container View: Online Shop". */
  title: string
  /** What the file is named after, when not the title: the view's short title, "Online Shop". */
  file?: string
  cards: readonly SceneCard[]
  connectors: readonly SceneConnector[]
  /** The frame around the parts of the object the diagram is about. */
  /** `tag`: what the frame says the box is, beside its name (`frameTag`): «part def», else "[Container]". */
  boundary?: { name: string; kind: ElementKind; tag?: string; instances?: string; x: number; y: number; width: number; height: number }
  /** The boundary of the box around the opened one (J96), around the frame and the cards of its other parts. */
  enclosing?: { name: string; kind: ElementKind; tag?: string; x: number; y: number; width: number; height: number }
  /** The frames around cards (groups), as the canvas draws them under the cards. */
  groups?: readonly SceneGroup[]
  /** The lines from each sticky note that is stuck on a card to that card. */
  tethers?: readonly { from: Point; to: Point }[]
  /** The names of what the view leaves off (J94): said in a note under the diagram. */
  leftOff?: readonly string[]
  /** A flow drawn as a sequence diagram (J97): the dashed line down from each participant. */
  lifelines?: readonly { x: number; top: number; bottom: number }[]
  /** A UML sequence diagram (J107): its fragments, activations and destroyed lifelines; its lifelines and messages as a flow's sequence has them. */
  interaction?: SceneInteraction
  /** A UML timing diagram (J115): its bands, constraints and time axis; its cards and messages as cards and connectors. */
  timing?: SceneTiming
  /** What the key lists: only what is on the diagram (export/key.ts). */
  key: DiagramKey
  /** What the entries of the key mean, by their IDs (J92): the workspace's words. */
  meanings?: Readonly<Record<string, string>>
  /**
   * The workspace's custom icons (#104), by their whole names: the sanitised picture, and its set,
   * licence and author in words, which the file names in its `<metadata>` for each one it draws.
   */
  customIcons?: Readonly<Record<string, { svg: string; credit: string }>>
}

export interface SvgOptions {
  /** The width of a text in a CSS font, in pixels. */
  measure: (text: string, font: string) => number
  /** The diagram font as a `data:` URL of its woff2 file, to put inside the drawing. */
  font?: string
  /** The pictures of the icons, as `data:` URLs, by name. An icon without one is left out. */
  icons?: ReadonlyMap<string, string>
}

/** Whose the custom icons of the drawing are, and under what licence (#104): one line each. */
function customIconCredits(scene: Scene, options: SvgOptions): string {
  const drawn = [...(options.icons?.keys() ?? [])].filter((name) => scene.customIcons?.[name]).sort()
  if (drawn.length === 0) return ''
  return `<metadata>${drawn.map((name) => escapeXml(`${name}: ${scene.customIcons![name]!.credit}`)).join('\n')}</metadata>`
}

export const SANS = "'Geist Variable', Geist, ui-sans-serif, system-ui, sans-serif"
export const MONO = "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace"

/** The fonts of the canvas, as CSS `font` values for measuring. */
const FONT = {
  title: `600 16px ${SANS}`,
  name: `600 15px ${SANS}`,
  description: `400 11px ${SANS}`,
  type: `400 10px ${MONO}`,
  member: `400 10.5px ${MONO}`,
  keywords: `400 10.5px ${SANS}`,
  feature: `400 11px ${SANS}`,
  end: `400 11px ${SANS}`,
  badge: `600 10px ${MONO}`,
  inside: `400 10px ${SANS}`,
  constraint: `400 11px ${MONO}`,
  label: `500 12px ${SANS}`,
  boundaryName: `600 14px ${SANS}`,
  groupName: `600 12px ${SANS}`,
  groupType: `400 10px ${SANS}`,
  small: `400 12px ${SANS}`,
  keyHeading: `500 12px ${SANS}`,
  meaning: `400 11px ${SANS}`,
}

/** Room around the drawing, and between the title, the diagram and the key. */
const MARGIN = 32
const TITLE_HEIGHT = 20
const GAP = 24

/** Lucide's icons (ISC licence) for the kinds, drawn on a 24 px grid. */
const KIND_SHAPES: Record<ElementKind, string> = {
  box: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
  person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  softwareSystem:
    '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  container: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
  component:
    '<path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/>',
  code: '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
  infrastructureNode:
    '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
  deploymentNode:
    '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
}

/** Text made safe for XML. */
export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
}

/** A number as short as SVG needs it. */
const n = (value: number) => String(Math.round(value * 100) / 100)

/** A text cut to a width, with "…" where it was cut. */
export function truncate(text: string, width: number, font: string, measure: SvgOptions['measure']): string {
  if (measure(text, font) <= width) return text
  let kept = text
  while (kept.length > 0 && measure(`${kept.trimEnd()}…`, font) > width) kept = kept.slice(0, -1)
  return `${kept.trimEnd()}…`
}

/**
 * A text broken into lines of at most a width, at spaces where it can, at most `most` lines; the
 * last one ends in "…" when the text goes on (as CSS `line-clamp` does).
 */
export function wrap(text: string, width: number, most: number, font: string, measure: SvgOptions['measure']): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const tried = line ? `${line} ${word}` : word
    if (measure(tried, font) <= width) {
      line = tried
      continue
    }
    if (line) lines.push(line)
    line = word
    // A word too long for a line of its own is broken where the line ends.
    while (measure(line, font) > width && line.length > 1) {
      let cut = line.length - 1
      while (cut > 1 && measure(line.slice(0, cut), font) > width) cut--
      lines.push(line.slice(0, cut))
      line = line.slice(cut)
    }
  }
  if (line) lines.push(line)
  if (lines.length <= most) return lines
  const kept = lines.slice(0, most)
  kept[most - 1] = truncate(`${kept[most - 1]} ${lines[most]}`, width, font, measure)
  return kept
}

interface Text {
  x: number
  y: number
  text: string
  font: string
  size: number
  weight: number
  fill: string
  anchor?: 'start' | 'middle' | 'end'
  family?: string
  extra?: string
}

/** One line of text, its middle at `y`. */
function text({ x, y, text, size, weight, fill, anchor = 'middle', family = SANS, extra = '' }: Text): string {
  return `<text x="${n(x)}" y="${n(y)}" font-family="${escapeXml(family)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}" dominant-baseline="central"${extra}>${escapeXml(text)}</text>`
}

/** A kind's icon, `size` px wide, its top-left corner at x, y. */
function kindIcon(kind: ElementKind, x: number, y: number, size: number, colour: string): string {
  return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(size / 24)})" fill="none" stroke="${colour}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${KIND_SHAPES[kind]}</g>`
}

interface Bounds {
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

/** Card layout: canvas/ObjectNode.vue in pixels. */
const CARD = {
  radius: 14,
  padX: 12,
  padTop: 16,
  padBottom: 8,
  nameLine: 18.75,
  descriptionGap: 4,
  descriptionLine: 15.125,
  typeLine: 12.5,
  icon: 26,
  iconStep: 18,
  figure: 28,
}

/**
 * A deployment node's Inside list (J83, `.card-inside` in assets/main.css): a box each of a line
 * of 10 px text, rows centred, as many as its two rows of room hold.
 */
const INSIDE = { line: 12, padX: 5, padY: 1, more: 2, gap: 3, radius: 6, rows: 2 }
const INSIDE_ROW = INSIDE.line + 2 * INSIDE.padY + 2

/** The rows of a node's Inside list: the first few names, each in a box, and how many more there are, wrapped to a width. */
function insideRows(inside: readonly string[], width: number, measure: SvgOptions['measure']): { text: string; width: number; box: boolean }[][] {
  const items = [
    ...inside.slice(0, INSIDE_SHOWN).map((name) => {
      const text = truncate(name, width - 2 * INSIDE.padX - 2, FONT.inside, measure)
      return { text, width: measure(text, FONT.inside) + 2 * INSIDE.padX + 2, box: true }
    }),
    ...(inside.length > INSIDE_SHOWN ? [{ text: `+${inside.length - INSIDE_SHOWN} more`, width: measure(`+${inside.length - INSIDE_SHOWN} more`, FONT.inside) + 2 * INSIDE.more, box: false }] : []),
  ]
  const rows: { text: string; width: number; box: boolean }[][] = []
  for (const item of items) {
    const row = rows.at(-1)
    if (row && row.reduce((sum, one) => sum + one.width + INSIDE.gap, 0) + item.width <= width) row.push(item)
    else rows.push([item])
  }
  return rows.slice(0, INSIDE.rows)
}

/** The rows of an Inside list drawn, from `top`, each centred on `middle`. */
function insideList(rows: { text: string; width: number; box: boolean }[][], middle: number, top: number): string {
  const parts = rows.flatMap((row, at) => {
    const y = top + at * (INSIDE_ROW + INSIDE.gap)
    let x = middle - (row.reduce((sum, one) => sum + one.width, 0) + INSIDE.gap * (row.length - 1)) / 2
    return row.map((item) => {
      const drawn = [
        item.box ? `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="${n(item.width - 1)}" height="${INSIDE_ROW - 1}" rx="${INSIDE.radius}" fill="${COLOURS.card}" stroke="${COLOURS.border}"/>` : '',
        text({ x: x + item.width / 2, y: y + INSIDE_ROW / 2, text: item.text, font: FONT.inside, size: 10, weight: 400, fill: item.box ? COLOURS.foreground : COLOURS['muted-foreground'] }),
      ].join('')
      x += item.width + INSIDE.gap
      return drawn
    })
  })
  return `<g data-inside="">${parts.join('')}</g>`
}

/** Class-box layout of a code element: `.object-card.is-code` in assets/main.css, in pixels. */
const CODE = { radius: 4, typeTop: 8, typeLine: 12.5, nameTop: 3, nameLine: 18.75, nameBottom: 8, sign: 18, gap: 6, padY: 6, memberLine: 14.4375, rule: 8 }

/** A line of Markdown that is a rule: it parts the members of a class box. */
const RULE = /^ {0,3}([-*_])(?: *\1){2,} *$/

/**
 * A code element, drawn as the canvas draws it: a class box. What it is in guillemets, its badge,
 * the language's icon and its name, a line, and its members from the left; a rule in the text is
 * a line from border to border.
 */
function codeCard(card: SceneCard, options: SvgOptions): string {
  const { measure } = options
  const left = card.x + CARD.padX
  const inner = card.width - 2 * CARD.padX
  const bottom = card.y + card.height
  const parts: string[] = [
    `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" rx="${CODE.radius}" fill="${card.fill ? FILL_COLOUR_HEX[card.fill] : COLOURS.card}" stroke="${COLOURS.border}"/>`,
  ]
  const rule = (y: number) => `<line x1="${n(card.x)}" y1="${n(y)}" x2="${n(card.x + card.width)}" y2="${n(y)}" stroke="${COLOURS.border}"/>`
  const type = cardType(card)
  if (type) parts.push(
    text({ x: card.x + card.width / 2, y: card.y + CODE.typeTop + CODE.typeLine / 2, text: truncate(`«${type}»`, inner, FONT.type, measure), font: FONT.type, size: 10, weight: 400, family: MONO, fill: COLOURS['muted-foreground'] }),
  )
  // The badge, the icons and the name stand together in the middle.
  const icons = card.icons.filter((icon) => options.icons?.has(icon))
  const signs = (1 + icons.length) * (CODE.sign + CODE.gap)
  const name = truncate(card.name, inner - signs, FONT.name, measure)
  const row = card.y + CODE.typeTop + CODE.typeLine + CODE.nameTop + CODE.nameLine / 2
  let x = card.x + (card.width - signs - measure(name, FONT.name)) / 2
  const kind = COLOURS['kind-code']
  parts.push(
    `<circle cx="${n(x + CODE.sign / 2)}" cy="${n(row)}" r="${CODE.sign / 2 - 0.5}" fill="${kind}" fill-opacity="0.14" stroke="${kind}" stroke-opacity="0.55"/>`,
    text({ x: x + CODE.sign / 2, y: row, text: codeBadge(card.technology), font: FONT.badge, size: 10, weight: 600, family: MONO, fill: COLOURS['card-foreground'] }),
  )
  x += CODE.sign + CODE.gap
  for (const icon of icons) {
    parts.push(`<image x="${n(x)}" y="${n(row - CODE.sign / 2)}" width="${CODE.sign}" height="${CODE.sign}" preserveAspectRatio="xMidYMid meet" href="${options.icons!.get(icon)!}"/>`)
    x += CODE.sign + CODE.gap
  }
  const slanted = isAbstractCode(card.technology) ? ' font-style="italic"' : ''
  parts.push(text({ x, y: row, text: name, font: FONT.name, size: 15, weight: 600, fill: COLOURS['card-foreground'], anchor: 'start', extra: slanted }))
  let y = row + CODE.nameLine / 2 + CODE.nameBottom
  parts.push(rule(y))

  // The members, top to bottom, a rule of the text as a line between them; what the box has no
  // room for is left out, and an ellipsis in the last line says so.
  const items: (string | undefined)[] = []
  let part: string[] = []
  const close = () => items.push(...plainLines(part.join('\n')))
  for (const line of (card.description ?? '').split('\n')) {
    if (!RULE.test(line)) part.push(line)
    else {
      close()
      items.push(undefined)
      part = []
    }
  }
  close()
  y += CODE.padY
  const members: { line: string; y: number }[] = []
  let cut = false
  for (const item of items) {
    const height = item === undefined ? CODE.rule : CODE.memberLine
    if (y + height > bottom - 2) {
      cut = true
      break
    }
    if (item === undefined) parts.push(rule(y + CODE.rule / 2))
    else members.push({ line: item, y: y + CODE.memberLine / 2 })
    y += height
  }
  if (cut && members.length > 0) members[members.length - 1]!.line = '…'
  for (const member of members) {
    parts.push(
      text({ x: left, y: member.y, text: truncate(member.line, inner, FONT.member, measure), font: FONT.member, size: 10.5, weight: 400, family: MONO, fill: COLOURS['muted-foreground'], anchor: 'start' }),
    )
  }
  return `<g>${parts.join('')}</g>`
}

/** A UML classifier's layout: `.object-card.is-uml` and `.card-compartment` in assets/main.css, in pixels. */
const UML = { radius: 4, padX: 12, keywordsTop: 7, keywordsLine: 12.6, nameTop: 8, nameAfterKeywords: 1, nameLine: 18.75, nameBottom: 6, rowX: 10, rowPad: 3, row: 16, least: 9, textPad: 6, textLine: 15.125, typeLine: 12.5, typeBottom: 4 }
/** Where a SysML compartment's rows start, clear of the ports on the card's sides: `.card-compartment.is-sysml` in assets/main.css. */
const SYSML_ROW_X = 16
/** The name line of a SysML compartment: `.card-compartment.is-sysml .compartment-name` in assets/main.css. */
const COMPARTMENT_NAME = { line: 14, font: `italic 400 10px ${SANS}` }

/** A row of a compartment: a feature as it is written, underlined when static, slanted when abstract. */
type Row = { text: string; isStatic?: true; isAbstract?: true; pin?: 'in' | 'out' | 'inout' }
/** A compartment: what it holds (`data-compartment`), its rows, and the name it says in its first line (SysML's). */
type Compartment = { what: string; rows: Row[]; titled?: true }

/**
 * A box drawn as a classifier is, UML's or SysML's (issue #41, J140): its outline with these
 * corners, its keywords over its name, then a compartment each under a line from border to border,
 * a row each from the left; its text under them, its type at the bottom. Rows the card has no room
 * for are left out, as on the canvas.
 */
function classifierParts(card: SceneCard, look: { radius: number; keywords?: string; name: string; nameLook: string; compartments: readonly Compartment[]; figure?: boolean }, options: SvgOptions): string[] {
  const { measure } = options
  const inner = card.width - 2 * UML.padX
  const middle = card.x + card.width / 2
  const type = cardType(card)
  const bottom = card.y + card.height - (type ? UML.typeLine + UML.typeBottom + 2 : 0)
  const rule = (y: number) => `<line x1="${n(card.x)}" y1="${n(y)}" x2="${n(card.x + card.width)}" y2="${n(y)}" stroke="${COLOURS.border}"/>`
  const parts: string[] = [
    `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" rx="${look.radius}" fill="${card.fill ? FILL_COLOUR_HEX[card.fill] : card.external ? COLOURS.muted : COLOURS.card}" stroke="${COLOURS.border}"/>`,
  ]
  let y = card.y
  // A SysML actor's stick figure over its keyword (SysML 7/10), as the canvas draws it.
  if (look.figure) {
    y += 4
    const [x0, y0] = [middle - STICK_FIGURE.width / 2, y]
    parts.push(
      `<g data-stick-figure="" transform="translate(${n(x0)} ${n(y0)})" fill="none" stroke="${COLOURS['card-foreground']}" stroke-width="1.5" stroke-linecap="round"><circle cx="${STICK_FIGURE.head.cx}" cy="${STICK_FIGURE.head.cy}" r="${STICK_FIGURE.head.r}"/><path d="${STICK_FIGURE.d}"/></g>`,
    )
    y += STICK_FIGURE.height
  }
  if (look.keywords !== undefined) {
    y += UML.keywordsTop
    const said = truncate(look.keywords, inner, FONT.keywords, measure)
    parts.push(text({ x: middle, y: y + UML.keywordsLine / 2, text: said, font: FONT.keywords, size: 10.5, weight: 400, fill: COLOURS['muted-foreground'] }))
    y += UML.keywordsLine + UML.nameAfterKeywords
  } else y += UML.nameTop
  const name = wrap(look.name, inner, 2, FONT.name, measure)
  name.forEach((line, i) =>
    parts.push(text({ x: middle, y: y + UML.nameLine * (i + 0.5), text: line, font: FONT.name, size: 15, weight: 600, fill: COLOURS['card-foreground'], extra: look.nameLook })),
  )
  y += Math.max(name.length, 1) * UML.nameLine + UML.nameBottom

  for (const { what, rows, titled } of look.compartments) {
    if (y >= bottom) break
    const drawn = [rule(y)]
    const top = y
    let at = y + 1 + UML.rowPad
    // A SysML compartment says its name in its first line ("attributes"), slanted and muted.
    if (titled && at + COMPARTMENT_NAME.line <= bottom) {
      drawn.push(text({ x: middle, y: at + COMPARTMENT_NAME.line / 2, text: what, font: COMPARTMENT_NAME.font, size: 10, weight: 400, fill: COLOURS['muted-foreground'], extra: ' font-style="italic" data-compartment-name=""' }))
      at += COMPARTMENT_NAME.line
    }
    const rowX = titled ? SYSML_ROW_X : UML.rowX
    for (const row of rows) {
      if (at + UML.row > bottom) break
      const style = `${row.isStatic ? ' text-decoration="underline"' : ''}${row.isAbstract ? ' font-style="italic"' : ''} data-feature=""`
      drawn.push(text({ x: card.x + rowX, y: at + UML.row / 2, text: truncate(row.text, card.width - 2 * rowX, FONT.feature, measure), font: FONT.feature, size: 11, weight: 400, fill: COLOURS['card-foreground'], anchor: 'start', extra: style }))
      // A parameter (SysML 6/10): a pin on the border at its row, `in` left, `out` right, as on the canvas.
      const pins = row.pin === undefined ? [] : row.pin === 'inout' ? [card.x, card.x + card.width] : [row.pin === 'in' ? card.x : card.x + card.width]
      for (const x of pins) drawn.push(`<rect data-pin="${row.pin}" x="${n(x - 5.5)}" y="${n(at + 2.5)}" width="11" height="11" fill="${COLOURS.card}" stroke="${COLOURS['card-foreground']}" stroke-width="1.5"/>`)
      at += UML.row
    }
    parts.push(`<g data-compartment="${what}">${drawn.join('')}</g>`)
    y = top + Math.max(UML.least, 1 + 2 * UML.rowPad + (titled ? COMPARTMENT_NAME.line : 0) + rows.length * UML.row)
  }
  // Its text under the compartments, as plain lines, as many as there is room for.
  if (card.description && y < bottom) {
    parts.push(rule(y))
    y += 1 + UML.textPad
    for (const line of plainLines(card.description).flatMap((said) => wrap(said, inner, Infinity, FONT.description, measure))) {
      if (y + UML.textLine > bottom) break
      parts.push(text({ x: card.x + UML.padX, y: y + UML.textLine / 2, text: line, font: FONT.description, size: 11, weight: 400, fill: COLOURS['muted-foreground'], anchor: 'start' }))
      y += UML.textLine
    }
  }
  if (type) {
    parts.push(
      text({ x: middle, y: card.y + card.height - UML.typeBottom - UML.typeLine / 2, text: truncate(type, inner, FONT.type, measure), font: FONT.type, size: 10, weight: 400, family: MONO, fill: COLOURS['muted-foreground'] }),
    )
  }
  return parts
}

/**
 * A UML classifier (issue #41), drawn as the canvas draws it: square corners, its keywords in
 * guillemets over its name (slanted when it is abstract), then a compartment each under a line:
 * its literals (an enumeration), attributes and operations, a static feature underlined and an
 * abstract one slanted; its text under them, its type at the bottom.
 */
function umlCard(card: SceneCard & { uml: UmlElement }, options: SvgOptions): string {
  const { uml } = card
  const keywords = umlKeywords(uml)
  // An object (J110): titled `name : Class`, underlined, its slots its one compartment.
  const object = isInstance(uml.metaclass)
  const slanted = `${uml.isAbstract || (card.kind === 'code' && isAbstractCode(card.technology)) ? ' font-style="italic"' : ''}${object ? ' text-decoration="underline"' : ''}`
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
  const parts = classifierParts(
    card,
    { radius: UML.radius, ...(keywords.length > 0 && { keywords: keywords.map((keyword) => `«${keyword}»`).join(' ') }), name: object ? instanceTitle(card) : card.name, nameLook: slanted, compartments },
    options,
  )
  // An artifact (J110): UML's sign in its top right corner, as on the canvas.
  if (uml.metaclass === 'Artifact') {
    parts.push(`<path d="${ARTIFACT_SIGN}" transform="translate(${n(card.x + card.width - 22)} ${n(card.y + 8)})" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-width="1.2" stroke-linejoin="round"/>`)
  }
  return `<g data-uml-card="${escapeXml(card.name)}">${parts.join('')}</g>`
}

/** The corners of a SysML card (`.object-card.is-sysml[data-sysml]` in assets/main.css): a definition's square, a usage's rounded. */
const SYSML_RADIUS = { definition: 0, usage: 14, other: UML.radius }

/**
 * A SysML v2 element (J140), drawn as the canvas draws it (ObjectNode.vue): laid out as a UML
 * classifier is, but a definition with square corners and a usage with rounded ones, its keyword in
 * guillemets over its name («part def»), a usage titled with its type (`engine : Engine`), its name
 * slanted when it is abstract; then the compartments "attributes" and "ports" it has features in,
 * each saying its name in its first line, a feature a row as SysML writes it.
 */
function sysmlCard(card: SceneCard & { sysml: SysmlElement }, options: SvgOptions): string {
  const { sysml } = card
  const look = sysmlCorners(sysml) ?? 'other'
  const compartments = sysmlCompartmentsOf(sysml).map((compartment): Compartment => ({ what: compartment.name, titled: true, rows: compartment.rows.map((text, at) => ({ text, ...(compartment.pins?.[at] !== undefined && { pin: compartment.pins[at] }) })) }))
  // A case's subject (SysML 7/10): the card is its frame, square, its name in the top left corner, the case inside.
  const subject = sysmlSubjectFrame(sysml)
  const inner = subject === undefined ? card : { ...card, x: card.x + SUBJECT_FRAME.pad, y: card.y + SUBJECT_FRAME.head, width: card.width - 2 * SUBJECT_FRAME.pad, height: card.height - SUBJECT_FRAME.head - SUBJECT_FRAME.pad }
  const parts = classifierParts(
    inner,
    { radius: SYSML_RADIUS[look], keywords: sysmlKeywordOf(sysml), name: card.uml ? card.name : sysmlTitle(card.name, sysml), nameLook: sysml.isAbstract ? ' font-style="italic"' : '', compartments, figure: sysml.metaclass === 'ActorUsage' },
    options,
  )
  const drawn = `<g data-sysml-card="${escapeXml(card.name)}" data-sysml="${look}">${parts.join('')}</g>`
  if (subject === undefined) return drawn
  const name = truncate(subject, card.width - 2 * SUBJECT_FRAME.nameX, FONT.feature, options.measure)
  const frame = `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" fill="none" stroke="${COLOURS['card-foreground']}"/>${text({ x: card.x + SUBJECT_FRAME.nameX, y: card.y + SUBJECT_FRAME.nameY, text: name, font: FONT.feature, size: 11, weight: 400, fill: COLOURS['card-foreground'], anchor: 'start' })}`
  return `<g data-sysml-subject="${escapeXml(subject)}">${frame}${drawn}</g>`
}

const TABLE = { radius: 6, head: 36, row: 20, key: 16, padLeft: 6, padRight: 10, gap: 5, type: 96 }

/**
 * A table, drawn as the canvas draws it: its name over a line on a tinted ground, then a row per
 * column with its key, its name and, at the right, its type. Rows the card has no room for are
 * left out.
 */
function tableCard(card: SceneCard, options: SvgOptions): string {
  const { measure } = options
  const kind = COLOURS[`kind-${card.kind}`]
  const [left, right] = [card.x, card.x + card.width]
  const parts: string[] = [
    `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" rx="${TABLE.radius}" fill="${card.fill ? FILL_COLOUR_HEX[card.fill] : COLOURS.card}" stroke="${COLOURS.border}"/>`,
    `<path d="M${n(left + 0.5)} ${n(card.y + TABLE.head)}V${n(card.y + TABLE.radius)}Q${n(left + 0.5)} ${n(card.y + 0.5)} ${n(left + TABLE.radius)} ${n(card.y + 0.5)}H${n(right - TABLE.radius)}Q${n(right - 0.5)} ${n(card.y + 0.5)} ${n(right - 0.5)} ${n(card.y + TABLE.radius)}V${n(card.y + TABLE.head)}Z" fill="${kind}" fill-opacity="0.09"/>`,
    `<line x1="${n(left)}" y1="${n(card.y + TABLE.head)}" x2="${n(right)}" y2="${n(card.y + TABLE.head)}" stroke="${COLOURS.border}"/>`,
    text({ x: card.x + card.width / 2, y: card.y + TABLE.head / 2, text: truncate(card.name, card.width - 2 * CARD.padX, FONT.name, measure), font: FONT.name, size: 15, weight: 600, fill: COLOURS['card-foreground'] }),
  ]
  const room = Math.max(0, Math.floor((card.height - TABLE.head - 2) / TABLE.row))
  for (const [at, column] of (card.columns ?? []).slice(0, room).entries()) {
    const y = card.y + TABLE.head + at * TABLE.row + TABLE.row / 2
    const nameLeft = left + TABLE.padLeft + TABLE.key + TABLE.gap
    const type = column.type ? truncate(column.type, TABLE.type, FONT.type, measure) : ''
    const typeRoom = type ? measure(type, FONT.type) + TABLE.gap : 0
    if (column.key) {
      const sign = { primary: 'PK', foreign: 'FK', unique: 'UQ' }[column.key]
      const colour = column.key === 'primary' ? LINE_COLOUR_HEX.yellow : column.key === 'foreign' ? LINE_COLOUR_HEX.blue : COLOURS['muted-foreground']
      parts.push(text({ x: left + TABLE.padLeft + TABLE.key / 2, y, text: sign, font: FONT.badge, size: 8.5, weight: 600, family: MONO, fill: colour }))
    }
    parts.push(
      text({
        x: nameLeft,
        y,
        text: truncate(column.name, right - TABLE.padRight - typeRoom - nameLeft, FONT.description, measure),
        font: FONT.description,
        size: 11,
        weight: column.key === 'primary' ? 600 : 400,
        fill: COLOURS['card-foreground'],
        anchor: 'start',
      }),
    )
    if (type) parts.push(text({ x: right - TABLE.padRight, y, text: type, font: FONT.type, size: 10, weight: 400, family: MONO, fill: COLOURS['muted-foreground'], anchor: 'end' }))
  }
  return parts.join('')
}

/** A control node of a UML activity (J106): its sign alone, as the canvas draws it (activityNodes.ts). */
function controlNode(card: SceneCard, node: Parameters<typeof activitySign>[0]): string {
  const ink = COLOURS['card-foreground']
  const parts = activitySign(node, card.width, card.height).map(
    (part) => `<path d="${part.d}" fill="${part.fill === 'line' ? ink : part.fill === 'canvas' ? COLOURS.canvas : 'none'}" stroke="${ink}" stroke-width="1.5"/>`,
  )
  return `<g data-activity-node="${node}" transform="translate(${n(card.x)} ${n(card.y)})">${parts.join('')}</g>`
}

/** An object node (square corners) or a call behavior action (UML's rake in its corner), J106: a card as any. */
function activityCard(shown: SceneCard, node: 'ObjectNode' | 'CallBehaviorAction', options: SvgOptions): string {
  const drawn = card({ ...shown, uml: undefined }, options)
  const rake = `<path d="${RAKE}" transform="translate(${n(shown.x + shown.width - 20)} ${n(shown.y + shown.height - 18)})" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-width="1.5"/>`
  return `<g data-activity-node="${node}">${node === 'ObjectNode' ? drawn.replace(`rx="${CARD.radius}"`, 'rx="2"') : drawn + rake}</g>`
}

/** Where an inline interaction's lines stand in its frame: `.inline-messages` in assets/main.css, in pixels. */
const INLINE = { top: 38.4, side: 9.6, bottom: 6.4, size: 10, line: 13.5, nameLeft: 36, nameTop: 25 }

/**
 * A node of an interaction overview (J116): a frame of square corners with UML's pentagon in its
 * top left corner, "ref" or "sd" in it, as the canvas draws it (ObjectNode.vue). An inline
 * interaction has its name at the top beside "sd" and a line per message under it (#42), as many
 * as the frame has room for, each cut with "…" where it is too long, as the canvas cuts them.
 */
function interactionCard(shown: SceneCard, tag: string, options: SvgOptions): string {
  const lines = shown.inlineMessages
  const drawn = card({ ...shown, uml: undefined, ...(lines && { name: '', description: undefined }) }, options).replace(`rx="${CARD.radius}"`, 'rx="0"')
  const ink = COLOURS.foreground
  const width = options.measure(tag, FONT.end) + 18
  const pentagon = `<path d="M${n(shown.x)} ${n(shown.y + 16)}H${n(shown.x + width - 6)}L${n(shown.x + width)} ${n(shown.y + 10)}V${n(shown.y)}" fill="none" stroke="${ink}"/>`
  const parts = [drawn, pentagon, text({ x: shown.x + 6, y: shown.y + 8, text: tag, font: FONT.end, size: 11, weight: 600, fill: ink, anchor: 'start' })]
  if (lines) {
    const font = `400 ${INLINE.size}px ${SANS}`
    const inner = shown.width - 2 * INLINE.side
    const name = truncate(shown.name, shown.width - INLINE.nameLeft - CARD.padX, FONT.name, options.measure)
    parts.push(text({ x: shown.x + INLINE.nameLeft, y: shown.y + INLINE.nameTop, text: name, font: FONT.name, size: 15, weight: 600, fill: COLOURS['card-foreground'], anchor: 'start' }))
    const room = Math.max(0, Math.floor((shown.height - INLINE.top - INLINE.bottom) / INLINE.line))
    lines.slice(0, room).forEach((line, i) =>
      parts.push(
        text({
          x: shown.x + INLINE.side,
          y: shown.y + INLINE.top + INLINE.line * (i + 0.5),
          text: truncate(line, inner, font, options.measure),
          font,
          size: INLINE.size,
          weight: 400,
          fill: COLOURS['card-foreground'],
          anchor: 'start',
          extra: ' data-inline-message=""',
        }),
      ),
    )
  }
  return `<g data-interaction-node="${escapeXml(shown.uml!.metaclass)}">${parts.join('')}</g>`
}

/** The side across from a side: where a name outside its box stands as one inside on that side would. */
const OPPOSITE = { right: 'left', left: 'right', top: 'bottom', bottom: 'top' } as const

/** What a port says beside its square: a UML port its type (J109), a SysML port usage its type and multiplicity (J140). */
function portName(card: Pick<SceneCard, 'name' | 'uml' | 'sysml'>): string {
  return card.sysml && !card.uml ? sysmlTitle(card.name, card.sysml) : typedName(card.name, card.uml)
}

/**
 * A UML port (J109) or a SysML port usage (J140): a small square on its box's border, its name
 * beside it away from the box, as the canvas draws it (ObjectNode.vue).
 */
function portCard(card: SceneCard, options: SvgOptions): string {
  const ink = COLOURS.foreground
  const name = portName(card)
  const [middleX, middleY] = [card.x + card.width / 2, card.y + card.height / 2]
  // On the inner side, over its box; a SysML port usage's on the outer side (portNameOutside); above a loose one (on the view inside its box).
  const side = card.portSide === undefined ? undefined : portNameOutside(card) ? OPPOSITE[card.portSide] : card.portSide
  const at: { x: number; y: number; anchor: 'start' | 'middle' | 'end' } =
    side === 'right'
      ? { x: card.x - 3, y: middleY, anchor: 'end' }
      : side === 'left'
        ? { x: card.x + card.width + 3, y: middleY, anchor: 'start' }
        : side === 'top'
          ? { x: middleX, y: card.y + card.height + 9, anchor: 'middle' }
          : { x: middleX, y: card.y - 9, anchor: 'middle' }
  return [
    `<g ${card.sysml && !card.uml ? 'data-sysml-port' : 'data-uml-port'}="${escapeXml(card.name)}">`,
    `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" rx="2" fill="${card.fill ? FILL_COLOUR_HEX[card.fill] : COLOURS.card}" stroke="${ink}"/>`,
    // A SysML port's direction (SysML 4/10): the arrow in its square, into its owner or out of it.
    ...(card.sysml && !card.uml ? portArrows(card.sysml.direction, card.portSide).map((heading) => `<path data-port-direction="${heading}" d="${portArrowPath(heading, card.width)}" transform="translate(${n(card.x)} ${n(card.y)})" fill="${ink}"/>`) : []),
    text({ x: at.x, y: at.y, text: name, font: FONT.end, size: 11, weight: 400, fill: ink, anchor: at.anchor }),
    '</g>',
  ].join('')
}

/** The lollipops and sockets of the interfaces a card provides and requires (J109), as the canvas draws them. */
function interfacesOf(card: SceneCard): string {
  const uml = card.uml
  if (!uml?.provided?.length && !uml?.required?.length) return ''
  const signs = interfaceSigns(card, uml, isPort(card) ? (card.portSide ?? 'right') : undefined)
  return [
    `<g data-uml-interfaces="" transform="translate(${n(card.x)} ${n(card.y)})" fill="none" stroke="${COLOURS.foreground}" stroke-width="1.3">`,
    ...signs.flatMap((sign) => [
      `<path data-uml-${sign.way}="${escapeXml(sign.name)}" d="${sign.stalk}"/>`,
      sign.ball ? `<circle cx="${sign.ball.cx}" cy="${sign.ball.cy}" r="${sign.ball.r}" fill="${COLOURS.canvas}"/>` : '',
      sign.socket ? `<path d="${sign.socket}"/>` : '',
      text({ x: sign.label.x, y: sign.label.y, text: sign.name, font: FONT.end, size: 11, weight: 400, fill: COLOURS['muted-foreground'], anchor: sign.label.anchor, extra: ' stroke="none"' }),
    ]),
    '</g>',
  ].join('')
}

function card(shown: SceneCard, options: SvgOptions): string {
  // A port (J109) is its small square; a part says its type and multiplicity; a component has its
  // icon; each with the lollipops and sockets of its interfaces.
  if (isPort(shown)) return portCard(shown, options) + interfacesOf(shown)
  const drawn = cardItself(shown.uml?.metaclass === 'Property' ? { ...shown, name: typedName(shown.name, shown.uml) } : shown, options)
  const icon =
    shown.uml?.metaclass === 'Component' && drawnAsClassifier(shown)
      ? `<path data-component-icon="" d="${COMPONENT_ICON}" transform="translate(${n(shown.x + shown.width - 22)} ${n(shown.y + 8)})" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-width="1.2"/>`
      : ''
  return drawn + icon + interfacesOf(shown)
}

function cardItself(card: SceneCard, options: SvgOptions): string {
  // A classifier (issue #41), as the canvas draws it: unless it has an outline of its own or is a person that is an actor.
  if (drawnAsClassifier(card) || drawnAsObject(card)) return umlCard(card as SceneCard & { uml: UmlElement }, options)
  // A SysML element (J140), as the canvas draws it: unless it has an outline of its own (a package's folder).
  if (drawnAsSysml(card)) return sysmlCard(card as SceneCard & { sysml: SysmlElement }, options)
  // A control node of a UML activity (J106) is its sign alone; another node a card, as any.
  if (card.uml && !card.shape && isControlNode(card.uml.metaclass)) return controlNode(card, card.uml.metaclass)
  // So is a control node of SysML (SysML 6/10), by UML's sign for it; and the junction of an n-ary
  // connection (SysML 4/10), a diamond with its name and type below it.
  const sign = card.sysml && !card.uml && !card.shape ? sysmlSign(card.sysml.metaclass) : undefined
  if (sign !== undefined) {
    const title = isInterconnectionJunction(card.sysml!.metaclass) ? junctionTitle(card.name, card.sysml!) : ''
    const below = title === '' ? '' : `<text x="${n(card.x + card.width / 2)}" y="${n(card.y + card.height + 13)}" text-anchor="middle" font-size="11" fill="${COLOURS.foreground}">${escapeXml(title)}</text>`
    return `<g data-sysml-node="${card.sysml!.metaclass}">${controlNode(card, sign)}${below}</g>`
  }
  if (card.uml?.metaclass === 'ObjectNode' || card.uml?.metaclass === 'CallBehaviorAction') return activityCard(card, card.uml.metaclass, options)
  if (!card.shape && frameTag(card.uml?.metaclass)) return interactionCard(card, frameTag(card.uml?.metaclass)!, options)
  if (card.kind === 'code') return codeCard(card, options)
  if (card.shape === 'table') return tableCard(card, options)
  const { measure } = options
  const outlined = card.shape ? boxShape(card.shape, card.width - 1, card.height - 1) : undefined
  const isNote = outlined?.look === 'note'
  const fill = card.fill ? FILL_COLOUR_HEX[card.fill] : isNote ? COLOURS.note : card.external ? COLOURS.muted : COLOURS.card
  // A box with a shape is drawn as its outline, and its text keeps clear of where that comes in,
  // as on the canvas (ObjectNode.vue).
  const outline = outlined
  // A device of a network is drawn darker: its sign says what it is (shapes.ts, `strong`).
  const stroke = outline?.strong ? COLOURS['muted-foreground'] : COLOURS.border
  const pad = {
    left: Math.max(CARD.padX, outline ? outline.inset.left + 8 : 0),
    right: Math.max(CARD.padX, outline ? outline.inset.right + 8 : 0),
    top: Math.max(CARD.padTop, outline ? outline.inset.top + 6 : 0),
    bottom: Math.max(CARD.padBottom, outline ? outline.inset.bottom + 4 : 0),
  }
  const inner = card.width - pad.left - pad.right
  const middle = card.x + pad.left + inner / 2
  const icons = card.icons.filter((icon) => options.icons?.has(icon))
  // An icon node (J76) has its icon large over the name, in the room its outline keeps.
  const iconNode = card.shape === 'icon'
  const iconsRoom = icons.length > 0 && !iconNode ? icons.length * CARD.iconStep + 14 : 0
  const parts: string[] = [
    outline
      ? `<g transform="translate(${n(card.x + 0.5)} ${n(card.y + 0.5)})">${outline.look === 'none' ? '' : `<path d="${outline.outline}" fill="${outline.look === 'solid' ? COLOURS.border : fill}" stroke="${outline.look === 'ground' || isNote ? 'none' : stroke}"/>`}${outline.lines.map((line) => `<path d="${line}" fill="none" stroke="${stroke}"/>`).join('')}${(outline.filled ?? []).map((dot) => `<path d="${dot}" fill="${COLOURS['muted-foreground']}" stroke="none"/>`).join('')}</g>`
      : `<rect x="${n(card.x + 0.5)}" y="${n(card.y + 0.5)}" width="${n(card.width - 1)}" height="${n(card.height - 1)}" rx="${CARD.radius}" fill="${fill}" stroke="${COLOURS.border}"/>`,
  ]
  if (card.stuckOn !== undefined) parts.push(`<circle data-pin="" cx="${n(card.x + card.width / 2)}" cy="${n(card.y + 2)}" r="8" fill="${COLOURS['note-pin']}"/>`)
  if (card.kind === 'person') {
    const x = middle - CARD.figure / 2
    const y = card.y - CARD.figure / 2 - 2
    parts.push(
      `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="${CARD.figure - 1}" height="${CARD.figure - 1}" rx="10" fill="${fill}" stroke="${COLOURS.border}"/>`,
      kindIcon('person', x + 6, y + 6, 16, COLOURS['card-foreground']),
    )
  }

  // A pseudostate or a final state (J105) is its sign alone, as on the canvas.
  if (vertexSize(card.uml)) return `<g>${parts.join('')}</g>`
  // An OCL constraint (UML 10/15, #42) says its OCL in braces, as UML draws one and the canvas
  // does: its lines as written, in a monospaced font, from the top left; no name.
  const constraint = constraintText(card.uml)
  if (constraint !== undefined) return `<g data-constraint="">${parts.join('')}${constraintLines(card, constraint, inner, pad, options.measure)}</g>`
  // A send or an accept in its own outline (SysML 6/10) says its title, `Stop() to driver`.
  const name = wrap(drawnInSysmlOutline(card) ? sysmlTitle(card.name, card.sysml!) : card.name, Math.max(inner - 2 * iconsRoom, 20), 2, FONT.name, measure)
  const nameHeight = Math.max(name.length, 1) * CARD.nameLine
  // What runs inside a deployment node, under its name, as its card names it (J83, #63).
  const inside = card.inside && card.inside.length > 0 ? insideRows(card.inside, inner, measure) : []
  const insideHeight = inside.length > 0 ? CARD.descriptionGap + inside.length * INSIDE_ROW + (inside.length - 1) * INSIDE.gap : 0
  // The description is Markdown; a picture has nothing but text for it, so it is drawn as plain
  // lines, as many as the card has room for (a card grows with its text), at least two.
  const room = card.height - pad.top - pad.bottom - CARD.typeLine - nameHeight - insideHeight - CARD.descriptionGap
  // Under an Inside list, only the lines there is room for: the canvas cuts the text there (#63).
  const most = Math.max(inside.length > 0 ? 0 : 2, Math.floor(room / CARD.descriptionLine))
  const lines = card.description ? plainLines(card.description).flatMap((line) => wrap(line, inner, Infinity, FONT.description, measure)) : []
  const description =
    lines.length <= most
      ? lines
      : most === 0
        ? []
        : // The last line takes what is left, as far as it goes.
          [...lines.slice(0, most - 1), truncate(lines.slice(most - 1).join(' '), inner, FONT.description, measure)]
  const content = nameHeight + insideHeight + (description.length > 0 ? CARD.descriptionGap + description.length * CARD.descriptionLine : 0)
  const top = card.y + pad.top
  const bottom = card.y + card.height - pad.bottom - CARD.typeLine
  // An icon node's name stands right under its icon; other text in the middle of the card.
  const start = iconNode ? top : top + (bottom - top - content) / 2
  name.forEach((line, i) =>
    parts.push(
      text({ x: middle, y: start + CARD.nameLine * (i + 0.5), text: line, font: FONT.name, size: 15, weight: 600, fill: COLOURS['card-foreground'] }),
    ),
  )
  // A box in the outline its metaclass gives it says its keywords over its name (J110: «executionEnvironment»).
  // So does a send or an accept in SysML's (SysML 6/10): «send», «accept».
  const keywords = card.uml && card.shape && METACLASS_SHAPE[card.uml.metaclass] === card.shape ? umlKeywords(card.uml) : []
  const sysmlSaid = drawnInSysmlOutline(card) ? sysmlKeywordOf(card.sysml!) : undefined
  if (keywords.length > 0 || sysmlSaid !== undefined) {
    const said = truncate(sysmlSaid ?? keywords.map((keyword) => `«${keyword}»`).join(' '), inner, FONT.keywords, measure)
    parts.push(text({ x: middle, y: start - 7, text: said, font: FONT.keywords, size: 10.5, weight: 400, fill: COLOURS['muted-foreground'] }))
  }
  if (iconNode) {
    const size = iconNodeSize(card.width - 1, card.height - 1)
    const [x, y] = [card.x + card.width / 2 - size / 2, card.y + ICON_NODE_TOP]
    const [first] = icons
    parts.push(
      first
        ? `<image x="${n(x)}" y="${n(y)}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid meet" href="${options.icons!.get(first)!}"/>`
        : `<rect x="${n(x + 1)}" y="${n(y + 1)}" width="${size - 2}" height="${size - 2}" rx="10" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-width="2" stroke-dasharray="6 4"/>`,
    )
  } else icons.forEach((icon, i) =>
    parts.push(
      `<image x="${n(card.x + pad.left + i * CARD.iconStep)}" y="${n(start + nameHeight / 2 - CARD.icon / 2)}" width="${CARD.icon}" height="${CARD.icon}" preserveAspectRatio="xMidYMid meet" href="${options.icons!.get(icon)!}"/>`,
    ),
  )
  if (inside.length > 0) parts.push(insideList(inside, middle, start + nameHeight + CARD.descriptionGap))
  const below = start + nameHeight + insideHeight + CARD.descriptionGap
  description.forEach((line, i) =>
    parts.push(
      text({ x: middle, y: below + CARD.descriptionLine * (i + 0.5), text: line, font: FONT.description, size: 11, weight: 400, fill: COLOURS['muted-foreground'] }),
    ),
  )
  const type = cardType(card)
  // With an instance count the type keeps clear of it on both sides, still in the middle (J84).
  const countRoom = card.instances ? 2 * (measure(`x${card.instances}`, FONT.type) + 8) : 0
  if (type) parts.push(
    text({
      x: middle,
      y: bottom + CARD.typeLine / 2,
      text: truncate(type, inner - countRoom, FONT.type, measure),
      font: FONT.type,
      size: 10,
      weight: 400,
      family: MONO,
      fill: COLOURS['muted-foreground'],
    }),
  )
  // A deployment node's instance count, bottom right (J84).
  if (card.instances) parts.push(
    text({
      x: card.x + card.width - 8,
      y: bottom + CARD.typeLine / 2,
      text: `x${card.instances}`,
      font: FONT.type,
      size: 10,
      weight: 600,
      family: MONO,
      fill: COLOURS['muted-foreground'],
      anchor: 'end',
    }),
  )
  return `<g>${parts.join('')}</g>`
}

/** The lines of a constraint's note, wrapped to its width, their indents kept, as many as it has room for. */
function constraintLines(card: SceneCard, said: string, width: number, pad: { left: number; top: number; bottom: number }, measure: SvgOptions['measure']): string {
  const line = 15
  const room = Math.max(1, Math.floor((card.height - pad.top - pad.bottom) / line))
  const lines = said.split('\n').flatMap((written) => {
    const indent = /^\s*/.exec(written)![0]
    const pieces = wrap(written.trim(), Math.max(width - measure(indent, FONT.constraint), 20), Infinity, FONT.constraint, measure)
    return pieces.length === 0 ? [''] : pieces.map((piece, at) => (at === 0 ? `${indent}${piece}` : piece))
  })
  const shown = lines.length <= room ? lines : [...lines.slice(0, room - 1), truncate(lines.slice(room - 1).join(' '), width, FONT.constraint, measure)]
  return shown
    .map((written, at) =>
      text({ x: card.x + pad.left, y: card.y + pad.top + line * (at + 0.5), text: written, font: FONT.constraint, size: 11, weight: 400, family: MONO, fill: COLOURS.foreground, anchor: 'start', extra: ' xml:space="preserve"' }),
    )
    .join('')
}

/** Vue Flow's closed arrow, in the units of the line's stroke. */
function arrow(id: string, colour: string): string {
  return `<marker id="${id}" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0"><polyline points="-5,-4 0,0 -5,4 -5,-4" fill="${colour}" stroke="${colour}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></marker>`
}

/** An open arrowhead, two strokes: a line to the frame (J40). */
function openArrow(id: string, colour: string): string {
  return `<marker id="${id}" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0"><polyline points="-5,-4 0,0 -5,4" fill="none" stroke="${colour}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></marker>`
}

/** The label of a connector: on the canvas colour, as Vue Flow draws it. */
const LABEL = { padX: 6, height: 22, radius: 4 }

function labelBox(connector: SceneConnector, measure: SvgOptions['measure']) {
  if (!connector.label || !connector.labelAt) return undefined
  const width = measure(connector.label, FONT.label) + 2 * LABEL.padX
  return { x: connector.labelAt.x - width / 2, y: connector.labelAt.y - LABEL.height / 2, width, height: LABEL.height }
}

/**
 * The ends of a UML relationship (issue #41), as the canvas draws them (canvas/umlEnds.ts): a
 * hollow triangle or diamond filled with the canvas, a filled diamond with the line's colour, an
 * open arrow, a cross; its multiplicity and role beside each end, edged with the canvas.
 */
function umlEndMarks(uml: UmlConnection, points: readonly Point[], colour: string): string {
  return umlEnds(uml, points)
    .flatMap((end) => [
      ...(end.path
        ? [`<path data-uml-end="${end.mark}" d="${end.path}" fill="${end.fill === 'filled' ? colour : end.fill === 'hollow' ? COLOURS.canvas : 'none'}" stroke="${colour}" stroke-width="1.5" stroke-linejoin="round"/>`]
        : []),
      ...end.texts.map((said) =>
        text({ x: said.x, y: said.y, text: said.text, font: FONT.end, size: 11, weight: 400, fill: COLOURS.foreground, anchor: said.anchor, extra: ` data-uml-end-text="" paint-order="stroke" stroke="${COLOURS.canvas}" stroke-width="3" stroke-linejoin="round"` }),
      ),
    ])
    .join('')
}

/**
 * The ends of a SysML relationship (J140), as the canvas draws them (canvas/sysmlEnds.ts): a hollow
 * triangle filled with the canvas, with a feature typing's two dots or a redefinition's bar; a
 * dependency's open arrow; a composite membership's filled diamond at the owner.
 */
function sysmlEndMarks(sysml: SysmlConnection, points: readonly Point[], colour: string): string {
  // The flows and messages a connection carries (SysML 4/10's gaps): a small arrow each, the way it runs.
  const carried = sysmlFlowMarks(sysml, points).map((mark) => `<path data-sysml-flow="${mark.kind}" data-direction="${mark.direction}" d="${mark.path}" fill="${colour}" stroke="${colour}" stroke-width="1.5" stroke-linejoin="round"/>`)
  return carried.join('') + sysmlEnds(sysml, points)
    .filter((end) => end.path !== undefined)
    .map((end) =>
      [
        `<g data-sysml-end="${end.mark}">`,
        `<path d="${end.path}" fill="${end.fill === 'filled' ? colour : end.fill === 'hollow' ? COLOURS.canvas : 'none'}" stroke="${colour}" stroke-width="1.5" stroke-linejoin="round"/>`,
        end.extra ? `<path d="${end.extra}" fill="${colour}" stroke="${colour}" stroke-width="1.5" stroke-linejoin="round"/>` : '',
        '</g>',
      ].join(''),
    )
    .join('')
}

function connector(connector: SceneConnector, measure: SvgOptions['measure']): string {
  // To the frame (J40): not done yet, nothing wrong; in ink, dashed, with an open arrowhead.
  const colour = connector.toFrame ? COLOURS.foreground : connector.colour ? LINE_COLOUR_HEX[connector.colour] : COLOURS['muted-foreground']
  const marker = connector.toFrame ? 'arrow-to-frame' : connector.colour ? `arrow-${connector.colour}` : 'arrow'
  const { uml } = connector
  // A line that is UML too is drawn with UML's ends (J140), as on the canvas.
  const sysml = uml ? undefined : connector.sysml
  // A realization, a dependency, an include, an extend and an object flow (J106) are dashed, and SysML's dependency, as on the canvas (ConnectionEdge.vue).
  const style = connector.line ?? (umlDashed(uml) || sysmlDashed(sysml) || connector.toFrame ? 'dashed' : undefined)
  const dashes = connector.lifted ? ` stroke-dasharray="${LIFTED_DASHES}"` : style ? ` stroke-dasharray="${LINE_DASHES[style]}"` : ''
  // A UML or SysML relationship has its ends instead of the arrow.
  const ends = uml ? umlEndMarks(uml, connector.points, colour) : sysml ? sysmlEndMarks(sysml, connector.points, colour) : ''
  const drawn = `<path d="${connector.path}" fill="none" stroke="${colour}" stroke-width="1.5"${dashes}${uml || sysml ? '' : ` marker-end="url(#${marker})"`}/>${ends}`
  // An assembly connector (J109): a ball and a socket in the middle of its line, clear of its label.
  const box = labelBox(connector, measure)
  const joint = uml?.metaclass === 'Connector' && uml.kind === 'assembly' ? assemblySign(connector.points, box) : undefined
  const line = joint
    ? `${drawn}<g data-uml-assembly=""><path d="${joint.socket}" fill="none" stroke="${colour}" stroke-width="1.5"/><circle cx="${joint.ball.cx}" cy="${joint.ball.cy}" r="${joint.ball.r}" fill="${COLOURS.canvas}" stroke="${colour}" stroke-width="1.5"/></g>`
    : drawn
  if (!box) return line
  return `${line}<rect x="${n(box.x)}" y="${n(box.y)}" width="${n(box.width)}" height="${box.height}" rx="${LABEL.radius}" fill="${COLOURS.canvas}"/>${text({
    x: connector.labelAt!.x,
    y: connector.labelAt!.y,
    text: connector.label!,
    font: FONT.label,
    size: 12,
    weight: 500,
    fill: COLOURS.foreground,
  })}`
}

function boundary(frame: NonNullable<Scene['boundary']>, measure: SvgOptions['measure']): string {
  const colour = COLOURS[`kind-${frame.kind}`]
  const nameWidth = measure(frame.name, FONT.boundaryName)
  const at = { x: frame.x + 20, y: frame.y + 28 }
  return [
    `<rect x="${n(frame.x + 1)}" y="${n(frame.y + 1)}" width="${n(frame.width - 2)}" height="${n(frame.height - 2)}" rx="22" fill="${COLOURS.foreground}" fill-opacity="0.02" stroke="${COLOURS['muted-foreground']}" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="6 4"/>`,
    `<rect x="${n(at.x)}" y="${n(at.y - 12)}" width="24" height="24" rx="8" fill="${colour}" fill-opacity="0.14"/>`,
    kindIcon(frame.kind, at.x + 5, at.y - 7, 14, colour),
    text({ x: at.x + 32, y: at.y, text: frame.name, font: FONT.boundaryName, size: 14, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
    text({
      x: at.x + 32 + nameWidth + 8,
      y: at.y,
      text: frame.tag ?? `[${KIND_LABEL[frame.kind]}]`,
      font: FONT.small,
      size: 12,
      weight: 400,
      fill: COLOURS['muted-foreground'],
      anchor: 'start',
    }),
    // A deployment node's instance count after its kind (J84).
    ...(frame.instances
      ? [
          text({
            x: at.x + 32 + nameWidth + 8 + measure(frame.tag ?? `[${KIND_LABEL[frame.kind]}]`, FONT.small) + 8,
            y: at.y,
            text: `x${frame.instances}`,
            font: FONT.small,
            size: 12,
            weight: 600,
            fill: COLOURS['muted-foreground'],
            anchor: 'start',
          }),
        ]
      : []),
  ].join('')
}

/** A group's frame as the canvas draws it (.card-group in assets/main.css): dashed, its name at the top left. */
function groupFrame(frame: SceneGroup, options: SvgOptions): string {
  const { measure } = options
  const style = frame.style
  // A cloud's frame has its icon at the top left, as on the canvas; the name stands after it.
  const icon = style?.icon !== undefined ? options.icons?.get(style.icon) : undefined
  const indent = icon ? 26 : 0
  // The name has the frame's width less the room of its × on the canvas, and its own padding.
  const room = frame.width - 48 - indent
  const at = { x: frame.x + 12 + indent, y: frame.y + 12 }
  const colour = frame.colour ? LINE_COLOUR_HEX[frame.colour] : style?.colour
  const fill = frame.opacity !== undefined ? `fill="${colour ?? COLOURS['muted-foreground']}" fill-opacity="${frame.opacity / 100}"` : undefined
  const line = colour
    ? `${fill ?? `fill="${colour}" fill-opacity="${style?.tinted ? 0.07 : 0}"`} stroke="${colour}" stroke-width="1.5"${!style ? ' stroke-dasharray="4 3"' : style.dashed ? ' stroke-dasharray="6 4"' : ''}`
    : `${fill ?? `fill="${COLOURS.foreground}" fill-opacity="0.025"`} stroke="${COLOURS['muted-foreground']}" stroke-opacity="0.55" stroke-dasharray="4 3"`
  // From half on the fill the name is in the ink of the page, as on the canvas, where it stands on the canvas's colour.
  const ink = colour && (frame.opacity ?? 0) < 50 ? colour : COLOURS.foreground
  return [
    '<g data-group="">',
    `<rect x="${n(frame.x + 0.5)}" y="${n(frame.y + 0.5)}" width="${n(frame.width - 1)}" height="${n(frame.height - 1)}" rx="16" ${line}/>`,
    icon ? `<image x="${n(frame.x + 6)}" y="${n(frame.y + 6)}" width="24" height="24" preserveAspectRatio="xMidYMid meet" href="${icon}"/>` : '',
    text({ x: at.x, y: at.y, text: truncate(frame.name, room, FONT.groupName, measure), font: FONT.groupName, size: 12, weight: 600, fill: ink, anchor: 'start' }),
    frame.type
      ? text({
          x: at.x,
          y: at.y + 13,
          text: truncate(`[${frame.type}]`, room, FONT.groupType, measure),
          font: FONT.groupType,
          size: 10,
          weight: 400,
          fill: COLOURS['muted-foreground'],
          anchor: 'start',
        })
      : '',
    '</g>',
  ].join('')
}

/** The boundary of the box around the opened one (J96), as the canvas draws it (.enclosing): dashed, no fill, its name and kind at its top. */
function enclosingFrame(frame: NonNullable<Scene['enclosing']>, measure: SvgOptions['measure']): string {
  const at = { x: frame.x + 16, y: frame.y + 24 }
  return [
    `<g data-enclosing="${escapeXml(frame.name)}">`,
    `<rect x="${n(frame.x + 1)}" y="${n(frame.y + 1)}" width="${n(frame.width - 2)}" height="${n(frame.height - 2)}" rx="28" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="6 4"/>`,
    kindIcon(frame.kind, at.x, at.y - 7, 14, COLOURS['muted-foreground']),
    text({ x: at.x + 22, y: at.y, text: frame.name, font: FONT.boundaryName, size: 14, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
    text({
      x: at.x + 22 + measure(frame.name, FONT.boundaryName) + 8,
      y: at.y,
      text: frame.tag ?? `[${KIND_LABEL[frame.kind]}]`,
      font: FONT.small,
      size: 12,
      weight: 400,
      fill: COLOURS['muted-foreground'],
      anchor: 'start',
    }),
    '</g>',
  ].join('')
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

/** An entry's sign, 20 px wide, its top-left corner at x, y: drawn as the canvas key draws it. */
function keySign(sign: KeySign, x: number, y: number, options: SvgOptions): string {
  const muted = COLOURS['muted-foreground']
  const square = (attributes: string) => `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="19" height="19" rx="6" ${attributes}/>`
  switch (sign.type) {
    case 'kind':
      return `<rect x="${n(x)}" y="${n(y)}" width="20" height="20" rx="6" fill="${COLOURS.muted}"/>${kindIcon(sign.kind, x + 4, y + 4, 12, muted)}`
    case 'external':
      return square(`fill="${COLOURS.muted}" stroke="${COLOURS.border}"`)
    // The export draws no badge of decisions (J101), so its key has no entry for one.
    case 'decisions':
      return ''
    case 'linked':
      return text({ x: x + 10, y: y + 10, text: 'from', font: FONT.badge, size: 10, weight: 400, fill: muted, extra: ' font-style="italic"' })
    case 'enclosing':
      return `<rect x="${n(x + 1)}" y="${n(y + 1)}" width="18" height="18" rx="6" fill="none" stroke="${muted}" stroke-opacity="0.55" stroke-width="2" stroke-dasharray="4 3"/>`
    case 'group':
      return square(`fill="${COLOURS.foreground}" fill-opacity="0.025" stroke="${muted}" stroke-opacity="0.55" stroke-dasharray="4 3"`)
    case 'groupStyle': {
      const { style } = sign
      return square(`fill="${style.colour}" fill-opacity="${style.tinted ? 0.07 : 0}" stroke="${style.colour}" stroke-width="1.5"${style.dashed ? ' stroke-dasharray="4 3"' : ''}`)
    }
    case 'groupColour': {
      const hex = LINE_COLOUR_HEX[sign.colour]
      return square(`fill="${hex}" fill-opacity="0.1" stroke="${hex}" stroke-width="1.5"${!sign.style || sign.style.dashed ? ' stroke-dasharray="4 3"' : ''}`)
    }
    case 'line': {
      const colour = sign.open ? COLOURS.foreground : sign.colour === undefined ? muted : LINE_COLOUR_HEX[sign.colour]
      const dashes = sign.lifted ? ` stroke-dasharray="${LIFTED_DASHES}"` : sign.line ? ` stroke-dasharray="${LINE_DASHES[sign.line]}"` : ''
      const head = sign.open ? `<path d="M14 1l6 3-6 3" fill="none" stroke="${colour}" stroke-width="1.2"/>` : `<path d="M14 1l6 3-6 3z" fill="${colour}"/>`
      return `<g transform="translate(${n(x)} ${n(y + 6)})"><path d="M0 4h15" stroke="${colour}" stroke-width="1.5"${dashes}/>${head}</g>`
    }
    case 'umlClass':
      return `<g transform="translate(${n(x)} ${n(y + 2)})" fill="none" stroke="${muted}"><rect x="1" y="1" width="18" height="14" rx="1" stroke-width="1.2"/><path d="M1 6h18M1 10.5h18" stroke-width="1"/></g>`
    case 'umlAbstract':
      return text({ x: x + 10, y: y + 10, text: 'A', font: FONT.small, size: 12, weight: 600, fill: muted, extra: ' font-style="italic"' })
    case 'umlRelationship': {
      const look = UML_LOOK[sign.kind]
      return [
        `<g transform="translate(${n(x)} ${n(y + 5)})" stroke="${muted}">`,
        `<path d="M${look.start ? 9 : 0} 5H${look.end === 'triangle' || look.end === 'filled-triangle' ? 13 : 19}" stroke-width="1.3"${look.dashed ? ' stroke-dasharray="3 2"' : ''}/>`,
        look.start ? `<path d="M1 5l4-3 4 3-4 3z" stroke-width="1" fill="${look.start === 'filled-diamond' ? muted : 'none'}"/>` : '',
        look.end === 'triangle' ? '<path d="M19 5l-6-4v8z" stroke-width="1" fill="none"/>' : '',
        look.end === 'filled-triangle' ? `<path d="M19 5l-6-4v8z" stroke-width="1" fill="${muted}"/>` : '',
        look.end === 'arrow' ? '<path d="M14 1.5l5 3.5-5 3.5" stroke-width="1.2" fill="none"/>' : '',
        '</g>',
      ].join('')
    }
    // SysML v2 (J140): a definition's or a usage's corners, a relationship's ends.
    case 'sysml':
      return [
        `<g transform="translate(${n(x)} ${n(y + 3)})" stroke="${muted}" stroke-width="1.2">`,
        ...sysmlKeyParts(sign.look).map((part) => `<path d="${part.d}" fill="${part.fill === 'line' ? muted : 'none'}"${part.dashed ? ' stroke-dasharray="3 2"' : ''}/>`),
        '</g>',
      ].join('')
    // A UML activity (J106): a node as the canvas draws it, a flow, a lightning, a guard.
    case 'umlActivityNode':
      return [
        `<g transform="translate(${n(x)} ${n(y + 3)})" stroke="${muted}" stroke-width="1.2">`,
        ...activityKeyParts(sign.node).map((part) => `<path d="${part.d}" fill="${part.fill === 'line' ? muted : 'none'}"/>`),
        '</g>',
      ].join('')
    // An interaction overview (J116): a node's frame with its pentagon.
    case 'umlInteractionNode':
      return [
        `<g transform="translate(${n(x)} ${n(y + 3)})" stroke="${muted}" stroke-width="1.2" fill="none">`,
        ...interactionNodeKeyParts(sign.node).map((d) => `<path d="${d}"/>`),
        '</g>',
      ].join('')
    case 'umlFlow':
    case 'umlInterrupting':
      return [
        `<g transform="translate(${n(x)} ${n(y + 5)})" stroke="${muted}" fill="none">`,
        `<path d="M0 5H19" stroke-width="1.3"${sign.type === 'umlFlow' && sign.kind === 'ObjectFlow' ? ' stroke-dasharray="3 2"' : ''}/>`,
        '<path d="M14 1.5l5 3.5-5 3.5" stroke-width="1.2"/>',
        sign.type === 'umlInterrupting' ? '<path d="M3 5l3-4 3 8 3-4" stroke-width="1.2"/>' : '',
        '</g>',
      ].join('')
    case 'umlGuard':
      return text({ x: x + 10, y: y + 10, text: '[ ]', font: FONT.badge, size: 10, weight: 400, fill: muted, family: MONO })
    // A component diagram or a composite structure (J109): a sign as the canvas draws it.
    case 'umlStructure':
      return [
        `<g transform="translate(${n(x)} ${n(y + 3)})" stroke="${muted}" stroke-width="1.2">`,
        ...structureKeyParts(sign.sign).map((part) => `<path d="${part.d}" fill="${part.fill === 'line' ? muted : part.fill === 'canvas' ? COLOURS.canvas : 'none'}"/>`),
        '</g>',
      ].join('')
    case 'fill':
      return square(`fill="${FILL_COLOUR_HEX[sign.colour]}" stroke="${COLOURS.border}"`)
    case 'note':
      return square(`fill="${COLOURS.note}" stroke="${COLOURS.border}"`)
    case 'icon': {
      const picture = options.icons?.get(sign.name)
      return picture
        ? `<image href="${escapeXml(picture)}" x="${n(x + 1)}" y="${n(y + 1)}" width="18" height="18" preserveAspectRatio="xMidYMid meet"/>`
        : square(`fill="${COLOURS.muted}"`)
    }
    case 'shape': {
      const drawing = boxShape(sign.shape, 20, 16)
      const look = drawing.look
      const ink = drawing.strong ? COLOURS.foreground : muted
      return [
        `<g transform="translate(${n(x)} ${n(y + 2)})" stroke="${ink}" stroke-width="1.2" stroke-linejoin="round">`,
        look === 'none' ? '' : `<path d="${drawing.outline}" fill="${look === 'solid' ? ink : 'none'}"${look === 'ground' ? ' stroke="none"' : ''}/>`,
        ...drawing.lines.map((line) => `<path d="${line}" fill="none"/>`),
        ...(drawing.filled ?? []).map((dot) => `<path d="${dot}" fill="${ink}" stroke="none"/>`),
        '</g>',
      ].join('')
    }
    case 'instances':
      return text({ x, y: y + 10, text: `x${sign.count}`, font: FONT.badge, size: 10, weight: 600, fill: muted, anchor: 'start', family: MONO })
    // A perspective (J12): its name has no sign, each tag its badge, a card without one faded.
    case 'perspective':
      return ''
    case 'badge':
      return badgeSign(x, y + 6, sign.colour)
    case 'untagged':
      return square(`fill="${COLOURS.card}" stroke="${COLOURS.border}" opacity="0.25"`)
    // A sequence diagram's lifeline (J97).
    case 'lifeline':
      return `<path d="M${n(x + 10)} ${n(y + 1)}V${n(y + 19)}" stroke="${muted}" stroke-width="1.5" stroke-dasharray="${LIFELINE_DASHES}"/>`
    // A UML sequence diagram (J107): a message as it is drawn, an activation, a fragment.
    case 'message':
      return sign.kind === 'destroy'
        ? `<path d="M${n(x)} ${n(y + 10)}h12M${n(x + 13)} ${n(y + 6)}l6 8M${n(x + 19)} ${n(y + 6)}l-6 8" stroke="${muted}" stroke-width="1.4" fill="none"/>`
        : `<path d="M${n(x)} ${n(y + 10)}h18" stroke="${muted}" stroke-width="1.3"${sign.kind === 'create' ? ' stroke-dasharray="3 2"' : ''}/><path d="M${n(x + 14)} ${n(y + 6.5)}l5 3.5-5 3.5" stroke="${muted}" stroke-width="1.2" fill="none"/>`
    case 'activation':
      return `<rect x="${n(x + 7)}" y="${n(y + 2)}" width="6" height="16" fill="${COLOURS.card}" stroke="${muted}" stroke-width="1.2"/>`
    // SysML v2's event occurrence (SysML 7/10): a dot on a lifeline.
    case 'event':
      return `<path d="M${n(x + 10)} ${n(y + 1)}V${n(y + 19)}" stroke="${muted}" stroke-width="1.5" stroke-dasharray="${LIFELINE_DASHES}"/><circle cx="${n(x + 10)}" cy="${n(y + 10)}" r="4" fill="${COLOURS.foreground}"/>`
    case 'fragment':
      return `<rect x="${n(x + 1)}" y="${n(y + 3)}" width="18" height="14" fill="none" stroke="${muted}" stroke-width="1.2"/><path d="M${n(x + 1)} ${n(y + 8)}h6l2-2v-3" fill="none" stroke="${muted}" stroke-width="1"/>`
    // A timing diagram (J115): a state line's step, a value's crossing, a constraint's bar.
    case 'timing':
      return `<g data-timing-sign="${sign.sign}">${
        sign.sign === 'state'
          ? `<path d="M${n(x)} ${n(y + 15)}H${n(x + 9)}V${n(y + 5)}H${n(x + 20)}" fill="none" stroke="${COLOURS.foreground}" stroke-width="1.5"/>`
          : sign.sign === 'value'
            ? `<path d="M${n(x)} ${n(y + 10)}L${n(x + CROSSING)} ${n(y + 4)}H${n(x + 20 - CROSSING)}L${n(x + 20)} ${n(y + 10)}L${n(x + 20 - CROSSING)} ${n(y + 16)}H${n(x + CROSSING)}Z" fill="${COLOURS.card}" stroke="${COLOURS.foreground}" stroke-width="1.2"/>`
            : `<path d="M${n(x + 1)} ${n(y + 10)}H${n(x + 19)}M${n(x + 1)} ${n(y + 6)}V${n(y + 14)}M${n(x + 19)} ${n(y + 6)}V${n(y + 14)}" stroke="${muted}" stroke-width="1.2"/>`
      }</g>`
  }
}

/** How wide a meaning may run under its entry's words before it wraps. */
const MEANING_WIDTH = 220
const MEANING = { line: 14, most: 6 }

/** The key's entries, each with its sign, its words and the lines of its meaning. */
function keyEntries(scene: Scene, measure: SvgOptions['measure']) {
  return keyList(scene.key).map((entry) => {
    const meaning = scene.meanings?.[entry.id]
    return { ...entry, meaning: meaning ? wrap(meaning, MEANING_WIDTH, MEANING.most, FONT.meaning, measure) : [] }
  })
}

/** A badge of a perspective as the key shows it: a small pill in the tag's colour. */
function badgeSign(x: number, y: number, colour: LineColour): string {
  const hex = LINE_COLOUR_HEX[colour]
  return `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="19" height="9" rx="4.5" fill="${hex}" fill-opacity="0.22" stroke="${hex}"/>`
}

/**
 * A card's badge under a perspective (J12), as ObjectNode.vue draws it: its tag in a pill in the
 * tag's colour, across the middle of its bottom edge, with what it means as its tooltip.
 */
function perspectiveBadge(card: SceneCard, measure: SvgOptions['measure']): string {
  const badge = card.perspective
  if (!badge) return ''
  const hex = LINE_COLOUR_HEX[badge.colour]
  const words = truncate(badge.tag, card.width * 0.8 - 16, FONT.badge, measure)
  const width = measure(words, FONT.badge) + 16
  // 16 px high, 12 of them under the card, clear of its type on the last line.
  const [x, y] = [card.x + (card.width - width) / 2, card.y + card.height - 4]
  return [
    '<g data-perspective="">',
    `<title>${escapeXml(`Perspective: ${badge.group} - ${badge.tag}`)}</title>`,
    `<rect x="${n(x)}" y="${n(y)}" width="${n(width)}" height="16" rx="8" fill="${COLOURS.card}"/>`,
    `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="${n(width - 1)}" height="15" rx="7.5" fill="${hex}" fill-opacity="0.22" stroke="${hex}"/>`,
    text({ x: x + width / 2, y: y + 8, text: words, font: FONT.badge, size: 10, weight: 600, fill: COLOURS['card-foreground'] }),
    '</g>',
  ].join('')
}

/** What the view leaves off (J94), as one line: "Left off this view: Logging, Auditing". */
const leftOffNote = (names: readonly string[]) => `Left off this view: ${names.join(', ')}`
const NOTE = { padX: 12, height: 32 }

/** How a lifeline is dashed (J97), on the canvas (`.sequence-lifeline` in main.css) and here. */
export const LIFELINE_DASHES = '6 5'

const KEY = { padX: 12, padTop: 8, heading: 16, gap: 6, row: 20, padBottom: 10 }

function keySize(scene: Scene, measure: SvgOptions['measure']) {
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

function keyBox(size: NonNullable<ReturnType<typeof keySize>>, x: number, y: number, options: SvgOptions): string {
  const parts = [
    `<rect x="${n(x + 0.5)}" y="${n(y + 0.5)}" width="${size.width - 1}" height="${size.height - 1}" rx="14" fill="${COLOURS.popover}" stroke="${COLOURS.border}"/>`,
    text({
      x: x + KEY.padX,
      y: y + KEY.padTop + KEY.heading / 2,
      text: 'KEY',
      font: FONT.keyHeading,
      size: 12,
      weight: 500,
      fill: COLOURS['muted-foreground'],
      anchor: 'start',
      extra: ' letter-spacing="0.3"',
    }),
  ]
  let top = y + KEY.padTop + KEY.heading + 6
  for (const entry of size.entries) {
    parts.push(
      `<g data-key-sign="${entry.id}">${keySign(entry.sign, x + KEY.padX, top, options)}</g>`,
      text({ x: x + KEY.padX + 28, y: top + KEY.row / 2, text: entry.words, font: FONT.small, size: 12, weight: 400, fill: COLOURS.foreground, anchor: 'start' }),
      // What the entry means (J92), under its words, in the muted colour.
      ...entry.meaning.map((line, i) =>
        text({
          x: x + KEY.padX + 28,
          y: top + KEY.row + i * MEANING.line + MEANING.line / 2 - 2,
          text: line,
          font: FONT.meaning,
          size: 11,
          weight: 400,
          fill: COLOURS['muted-foreground'],
          anchor: 'start',
          extra: ' data-key-meaning=""',
        }),
      ),
    )
    top += KEY.row + entry.meaning.length * MEANING.line + KEY.gap
  }
  return `<g>${parts.join('')}</g>`
}

/** The diagram as a standalone SVG document. Its width and height are whole pixels. */
export function diagramSvg(scene: Scene, options: SvgOptions): string {
  const { measure } = options
  const bounds: Bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const c of scene.cards) {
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
  for (const c of scene.connectors) {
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
  if (scene.boundary) grow(bounds, scene.boundary.x, scene.boundary.y, scene.boundary.width, scene.boundary.height)
  if (scene.enclosing) grow(bounds, scene.enclosing.x, scene.enclosing.y, scene.enclosing.width, scene.enclosing.height)
  for (const l of scene.lifelines ?? []) grow(bounds, l.x, l.top, 0, l.bottom - l.top)
  for (const b of scene.interaction ? interactionBoxes(scene.interaction) : []) grow(bounds, b.x, b.y, b.width, b.height)
  for (const b of scene.timing ? timingBoxes(scene.timing) : []) grow(bounds, b.x, b.y, b.width, b.height)
  for (const g of scene.groups ?? []) grow(bounds, g.x, g.y, g.width, g.height)
  if (bounds.left === Infinity) Object.assign(bounds, { left: 0, top: 0, right: 0, bottom: 0 })

  for (const c of scene.cards) if (c.perspective) grow(bounds, c.x, c.y + c.height + 12)
  const key = keySize(scene, measure)
  const diagram = { width: bounds.right - bounds.left, height: bounds.bottom - bounds.top }
  const titleWidth = measure(scene.title, FONT.title)
  // The note of what is left off this view (J94) stands under the diagram, over the key.
  const note = scene.leftOff && scene.leftOff.length > 0 ? leftOffNote(scene.leftOff) : undefined
  const noteWidth = note === undefined ? 0 : Math.ceil(measure(note, FONT.small) + 2 * NOTE.padX)
  const width = Math.ceil(Math.max(diagram.width, titleWidth, key?.width ?? 0, noteWidth) + 2 * MARGIN)
  const diagramTop = MARGIN + TITLE_HEIGHT + GAP
  const noteTop = diagramTop + diagram.height + GAP
  const keyTop = note === undefined ? noteTop : noteTop + NOTE.height + GAP / 2
  const height = Math.ceil(key ? keyTop + key.height + MARGIN : note !== undefined ? keyTop - GAP / 2 + MARGIN : diagramTop + diagram.height + MARGIN)

  const font = options.font
    ? `<style>@font-face{font-family:'Geist Variable';font-style:normal;font-weight:100 900;src:url(${options.font}) format('woff2')}</style>`
    : ''
  const shift = `translate(${n(MARGIN - bounds.left)} ${n(diagramTop - bounds.top)})`
  // A UML sequence diagram (J107): its fragments under its lifelines, its activations over them.
  const interaction = scene.interaction ? interactionSvg(scene.interaction, measure) : { under: [], over: [] }
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">`,
    `<title>${escapeXml(scene.title)}</title>`,
    customIconCredits(scene, options),
    `<defs>${font}${arrow('arrow', COLOURS['muted-foreground'])}${scene.connectors.some((c) => c.toFrame) ? openArrow('arrow-to-frame', COLOURS.foreground) : ''}${LINE_COLOURS.filter((colour) => scene.connectors.some((c) => !c.toFrame && c.colour === colour)).map((colour) => arrow(`arrow-${colour}`, LINE_COLOUR_HEX[colour])).join('')}</defs>`,
    `<rect width="${width}" height="${height}" fill="${COLOURS.canvas}"/>`,
    text({ x: MARGIN, y: MARGIN + TITLE_HEIGHT / 2, text: scene.title, font: FONT.title, size: 16, weight: 600, fill: COLOURS.foreground, anchor: 'start' }),
    `<g transform="${shift}">`,
    scene.enclosing ? enclosingFrame(scene.enclosing, measure) : '',
    scene.boundary ? boundary(scene.boundary, measure) : '',
    // The frames of groups under the connectors and the cards, as on the canvas.
    ...(scene.groups ?? []).map((g) => groupFrame(g, options)),
    ...interaction.under,
    // A UML timing diagram (J115): its bands, constraints and axis under its messages.
    ...(scene.timing ? timingSvg(scene.timing) : []),
    // A sequence diagram's lifelines under its arrows (J97).
    ...(scene.lifelines ?? []).map(
      (l) => `<path data-lifeline="" d="M${n(l.x)} ${n(l.top)}V${n(l.bottom)}" fill="none" stroke="${COLOURS['muted-foreground']}" stroke-opacity="0.7" stroke-width="1.5" stroke-dasharray="${LIFELINE_DASHES}"/>`,
    ),
    ...interaction.over,
    // Connectors under the cards, their labels over the lines, as on the canvas.
    ...scene.connectors.map((c) => connector(c, measure)),
    ...(scene.tethers ?? []).map(
      ({ from, to }) =>
        `<path data-tether="" d="M${n(from.x)} ${n(from.y)}L${n(to.x)} ${n(to.y)}" fill="none" stroke="${COLOURS['note-pin']}" stroke-width="1.5" stroke-dasharray="4 4"/><circle cx="${n(to.x)}" cy="${n(to.y)}" r="3.5" fill="${COLOURS['note-pin']}"/>`,
    ),
    ...scene.cards.map((c) => (c.faded ? `<g data-faded="" opacity="0.25">${card(c, options)}</g>` : card(c, options) + perspectiveBadge(c, measure))),
    '</g>',
    note === undefined
      ? ''
      : `<g data-left-off=""><rect x="${n(MARGIN + 0.5)}" y="${n(noteTop + 0.5)}" width="${noteWidth - 1}" height="${NOTE.height - 1}" rx="14" fill="${COLOURS.popover}" stroke="${COLOURS.border}" stroke-dasharray="4 3"/>${text({ x: MARGIN + NOTE.padX, y: noteTop + NOTE.height / 2, text: note, font: FONT.small, size: 12, weight: 400, fill: COLOURS['muted-foreground'], anchor: 'start' })}</g>`,
    key ? keyBox(key, MARGIN, keyTop, options) : '',
    '</svg>',
  ].join('\n')
}

// For the other pictures of the model (graphSvg.ts, J98): the same text, icons and arrows.
export { text as svgText, kindIcon, n as svgNumber, arrow as svgArrow }
