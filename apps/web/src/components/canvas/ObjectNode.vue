<script lang="ts">
import { ref } from 'vue'

/** The widths of the words of names, in em, for every card (emWidth). */
const widths = new Map<string, number>()
/** The widths of the names in Inside lists, in em of their font (400 of the body's), for every card (insideEm). */
const insideWidths = new Map<string, number>()
let measure: OffscreenCanvasRenderingContext2D | null | undefined
const fontsLoaded = ref(typeof document === 'undefined' || document.fonts?.status !== 'loading')
if (!fontsLoaded.value) void document.fonts.ready.then(() => (fontsLoaded.value = true))
</script>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, useTemplateRef, watch } from 'vue'
import { Handle, NodeResizeControl, Position, ResizeControlVariant, storeToRefs, useConnection, useVueFlowStore } from '@xyflow/vue'
import type { NodeProps, OnResize, OnResizeEnd, ResizeParams } from '@xyflow/vue'
import { CopyIcon, EllipsisIcon, ImagePlusIcon, LightbulbIcon, PaletteIcon, PencilIcon, PinIcon, ScrollTextIcon, ShapesIcon, SquareSquareIcon, UserIcon, ZoomInIcon } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { CARD, FILL_COLOURS, FILL_COLOUR_HEX, METACLASS_SHAPE, constraintText, instanceTitle, isActivityNode, isControlNode, isPort, junctionTitle, outsideNameWidth, portNameOutside, sysmlSign, printAttribute, printOperation, printSlot, printSysmlFeature, sysmlCompartmentsOf, sysmlSubjectFrame, sysmlTitle, typedName } from '@drillgram/model'
import type { FillColour } from '@drillgram/model'
import { vFocus } from '@/lib/focus'
import MarkdownField from '../MarkdownField.vue'
import { renderMarkdown } from '@/lib/markdown'
import { useTechIcons } from '../../composables/useTechIcons'
import { useIconPictures } from '../../composables/useIconPictures'
import { codeBadge, isAbstractCode } from './codeLanguages'
import { KEY_SIGN } from './columns'
import { cardFits } from './cardRoom'
import { floatingPanels } from './formPlace'
import { KIND_ICON, cardType } from './kinds'
import { drawnAsClassifier, drawnAsObject, taggedValueRows, umlKeywords } from './umlForm'
import { drawnAsSysml, drawnInSysmlOutline, sysmlCorners, sysmlKeywordOf } from './sysmlForm'
import { STICK_FIGURE } from './sysmlCases'
import { clickCounter, isDoubleTap } from './doubleTap'
import type { Tap } from './doubleTap'
import { ARTIFACT_SIGN } from './structureShapes'
import { RAKE, activitySign } from './activityNodes'
import { frameTag } from './interactionNodes'
import { COMPONENT_ICON, interfaceSigns } from './componentNodes'
import { ICON_NODE_TOP, boxShape, iconNodeSize } from './shapes'
import { CANVAS_ACTIONS, CANVAS_AGENT_TOUCHED, CANVAS_DECISIONS, CANVAS_FADED, CANVAS_HINTS, CANVAS_NOTE_TARGET, INSIDE_SHOWN, hintsLabel } from './types'
import { farInsideFont, insideCount, insideForm, insideMore } from './insideList'
import CardMenu from './CardMenu.vue'
import { cardMenu } from './cardMenu'
import { portArrowPath, portArrows } from './sysmlInterconnection'
import type { ObjectNode } from './types'
import { drawnDash, drawnText } from './drawnFigures'

const props = defineProps<NodeProps<ObjectNode>>()

const actions = inject(CANVAS_ACTIONS)
const locked = computed(() => actions?.locked.value === true)
/** Viewing the past (J149): the buttons that change the card stay, disabled, with this as their title. */
const frozenWhy = computed(() => actions?.frozenWhy?.value)
const faded = inject(CANVAS_FADED)
/** An agent just changed it (J7). */
const agentTouched = inject(CANVAS_AGENT_TOUCHED, undefined)
/** What the hints about this card say (J87): a marker beside "Open", pressed it opens them. */
const hintsOf = inject(CANVAS_HINTS, undefined)
const hints = computed(() => hintsOf?.value.get(props.id) ?? [])
/** How many decisions are about this card's box (J101): a badge on its top edge, pressed it lists them. */
const decisionsOf = inject(CANVAS_DECISIONS, undefined)
const decisions = computed(() => decisionsOf?.value.get(props.id) ?? 0)
/** A sticky note is dragged over this card: let go, it sticks here (J69). */
const noteTarget = inject(CANVAS_NOTE_TARGET, undefined)
const takesNote = computed(() => noteTarget?.value === props.id)
const isNote = computed(() => props.data.shape === 'stickyNote')
/** The colour of a note's paper (yellow by itself), and the swatches to give it another, while open. */
/** The colour the card is filled with: a note is yellow without one, another card has none. */
const fill = computed<FillColour | undefined>(() => props.data.fill ?? (isNote.value ? 'yellow' : undefined))
const pickingColour = ref(false)
// "Colour…" in the bar over the selected card far out (J154), where the card's own chip waits for
// the pointer: its swatches open here, as the chip's button opens them.
watch(
  () => actions?.colourAsked?.value,
  (asked) => {
    if (asked !== props.id) return
    pickingColour.value = true
    actions!.colourAsked!.value = undefined
  },
)
function colourAs(colour: FillColour | undefined) {
  pickingColour.value = false
  actions?.fillObject(props.id, colour)
}
const colourName = (colour: FillColour) => colour.charAt(0).toUpperCase() + colour.slice(1)
const connection = useConnection()
/**
 * While a connection is drawn from this card: it has left the card. Brought back onto it then,
 * it connects the card with itself (J105, a state's self-transition); a drag that never leaves the
 * card connects nothing.
 */
const leftOwn = ref(false)
watch(connection, (now) => {
  if (!now.inProgress || now.fromNode.id !== props.id) {
    leftOwn.value = false
    return
  }
  const { x, y } = now.fromNode.internals.positionAbsolute
  const [width, height] = [now.fromNode.measured.width ?? CARD.width, now.fromNode.measured.height ?? CARD.height]
  const out = now.to.x < x - 8 || now.to.x > x + width + 8 || now.to.y < y - 8 || now.to.y > y + height + 8
  if (out) leftOwn.value = true
})
/** Whether a connection may end where it is: on this card itself only once it has left it. */
const mayEnd = (made: { source: string; target: string }) => made.source !== made.target || leftOwn.value
/** While a connection is being drawn, the whole card of every other object takes the drop, and of its own once it has left it. */
const takesDrop = computed(() => connection.value.inProgress && (connection.value.fromNode.id !== props.id || leftOwn.value))

// How a card is laid out: the name in the middle, the object's icons
// left of it, the description under it and, on the last line, what kind of thing it is. Nothing
// else says the kind: no row at the top, no coloured bar.
// The icons say what the object is made with or runs on, each a little over the one before. The
// library gives their names; it is only asked for when a card has icons.
const library = computed(() => (props.data.icons.length > 0 ? useTechIcons().value : undefined))
const pictures = useIconPictures()
/**
 * Where an icon's picture is; none for one the workspace does not hold (a custom icon whose set
 * was removed, #104) or the app does not have: the card shows a placeholder with its name.
 */
function pictureOf(icon: string): string | undefined {
  if (!icon.includes(':') && library.value && library.value.size > 0 && !library.value.has(icon)) return undefined
  return pictures.url(icon)
}
const iconTitle = (icon: string) => library.value?.get(icon)?.title ?? icon

/** A box with the shape `icon` is its icon, large, over its name (J76): not beside the name. */
const isIconNode = computed(() => props.data.shape === 'icon')
/** Room the icons take left of the name. The same is kept free on the right, so the name stays in the middle. */
const iconsRoom = computed(() => (props.data.icons.length > 0 && !isIconNode.value ? `${props.data.icons.length * 18 + 14}px` : '0px'))
/** Where an icon node's icon stands, and how large: as the outline leaves room for it (shapes.ts). */
const iconNode = computed(() => {
  if (!isIconNode.value || !outline.value) return undefined
  const size = iconNodeSize(outline.value.width - 1, outline.value.height - 1)
  return { top: `${ICON_NODE_TOP}px`, width: `${size}px`, height: `${size}px` }
})

// A code element is drawn as a class box (c4model.com/diagrams/code, UML): what it is over its
// name, a round badge with its letter and the language's icon beside the name, and under a line
// its members. The same parts as any card, laid out by `.object-card.is-code` in main.css.
// A box with a shape (a cylinder for a database, a diamond for a decision) is drawn as that
// outline, under its text; the card itself then has no border or ground of its own, and its text
// keeps clear of where the outline comes in (canvas/shapes.ts).
const outline = computed(() => {
  const shape = props.data.shape
  // A table is a card of its own make: its name over a line, then its columns as rows.
  if (!shape || shape === 'table') return undefined
  // The editor gives every card its size (types.ts: a known size, not a measured one).
  const width = typeof props.width === 'number' ? props.width : CARD.width
  const height = typeof props.height === 'number' ? props.height : CARD.height
  // Inside the box by half a line, so the 1 px line is sharp and whole.
  return { width, height, ...boxShape(shape, Math.max(width - 1, 1), Math.max(height - 1, 1)) }
})
/** The room the text keeps at each side: the card's own, more where the outline comes in. */
const shapeRoom = computed(() => {
  const inset = outline.value?.inset
  if (!inset) return undefined
  return {
    paddingTop: `${Math.max(16, inset.top + 6)}px`,
    paddingRight: `${Math.max(12, inset.right + 8)}px`,
    paddingBottom: `${Math.max(8, inset.bottom + 4)}px`,
    paddingLeft: `${Math.max(12, inset.left + 8)}px`,
  }
})

const isCode = computed(() => props.data.kind === 'code')
/**
 * Kept as drawn (J181): what an import had no shape of ours for. The card shows its figures, each
 * an SVG element of its own (never markup of the drawing's), outlined red and dashed, and a button
 * under it converts it to a shape of ours (the list of "Change kind…", J122).
 */
const drawing = computed(() => props.data.svg)
const isTable = computed(() => props.data.shape === 'table')
const badge = computed(() => (isCode.value ? codeBadge(props.data.technology) : undefined))
// A UML classifier (J89), whatever its kind (a piece of code too): its keywords in guillemets
// over its name, then its compartments, each under a line: literals, attributes, operations. A
// static feature is underlined, an abstract one and an abstract classifier's name slanted. A box
// drawn as another outline (a table, a cylinder) keeps that outline, an actor that is a person
// the person's look (UML 3/15).
const uml = computed(() => (!outline.value && !isTable.value && !isNote.value && drawnAsClassifier(props.data) ? props.data.uml : undefined))
/**
 * A pseudostate or a final state of a state machine (J105): its outline says what it is, on a
 * small card, and its name is only read out, not shown.
 */
const isVertexSign = computed(() => props.data.uml?.metaclass === 'Pseudostate' || props.data.uml?.metaclass === 'FinalState')
// A node of a UML activity (J106): an action is the card, rounded, with its name; a call behavior
// action has UML's rake in its corner, an object node square corners. A control node is its sign
// alone (activityNodes.ts), its name only for those who cannot see it.
const activity = computed(() => (!outline.value && !isTable.value && !isNote.value && isActivityNode(props.data.uml?.metaclass) ? props.data.uml!.metaclass : undefined))
// A control node of SysML (SysML 6/10) is drawn as UML's sign for it, the junction of an n-ary
// connection (SysML 4/10) as a diamond; `data-node` says its SysML metaclass.
const sysmlControl = computed(() => (!outline.value && !isTable.value && !isNote.value && !props.data.uml && sysmlSign(props.data.sysml?.metaclass) !== undefined ? props.data.sysml!.metaclass : undefined))
const control = computed(() => (isControlNode(activity.value) ? activity.value : sysmlControl.value ? sysmlSign(sysmlControl.value) : undefined))
// A junction says its name and type beside its diamond, `hub : Hub`.
const junctionName = computed(() => (sysmlControl.value === 'ConnectionUsage' || sysmlControl.value === 'InterfaceUsage' ? junctionTitle(props.data.name, props.data.sysml!) : ''))
// A node of an interaction overview (J116): a frame with "ref" (an interaction use) or "sd" (an
// inline interaction) in its top left corner; an inline interaction its messages under its name.
const tag = computed(() => (!outline.value && !isTable.value && !isNote.value ? frameTag(props.data.uml?.metaclass) : undefined))
const sign = computed(() => {
  if (!control.value) return undefined
  const width = typeof props.width === 'number' ? props.width : CARD.width
  const height = typeof props.height === 'number' ? props.height : CARD.height
  return { width, height, parts: activitySign(control.value, width, height) }
})
// An object (J110): drawn as a classifier is, its title `name : Class` underlined, its slots its one compartment.
const instance = computed(() => (!outline.value && !isTable.value && !isNote.value && drawnAsObject(props.data) ? props.data.uml : undefined))
// The keywords over the name: a classifier's, an object's stereotypes, and those of a box drawn in
// the outline its metaclass gives it (J110: «executionEnvironment» in its 3D box).
const keywordsOf = computed(() => uml.value ?? instance.value ?? (outline.value && props.data.uml && METACLASS_SHAPE[props.data.uml.metaclass] === props.data.shape ? props.data.uml : undefined))
const keywords = computed(() => (keywordsOf.value ? umlKeywords(keywordsOf.value).map((keyword) => `«${keyword}»`).join(' ') : ''))
// The tagged values of its stereotypes (UML 15/15), in a compartment of a classifier or an object.
const tagged = computed(() => {
  const drawn = uml.value ?? instance.value
  return drawn ? taggedValueRows(drawn) : []
})
// UML 8/15 (J109): a component has UML's icon of a component in its top right corner. A port is
// a small square on its box's border, its name beside it, away from the box; a part, and a port,
// say their type and multiplicity, `engine : Engine [2]`; an object its title `name : Class`
// (J110). The interfaces a box or a port provides are lollipops out of it, those it requires
// sockets (componentNodes.ts).
const isComponent = computed(() => uml.value?.metaclass === 'Component')
const isPortCard = computed(() => isPort(props.data))
/** Where the arrows of a SysML port's direction point (SysML 4/10); none for a UML port, or a port of no direction. */
const portHeadings = computed(() => (isPortCard.value && props.data.sysml && !props.data.uml ? portArrows(props.data.sysml.direction, props.data.portSide) : []))
// SysML v2 (J140): a definition with square corners, a usage with rounded ones, the keyword in
// guillemets over the name («part def»), a usage's title its type (`engine : Engine`), then the
// compartments "attributes" and "ports", each named, a feature a row as SysML writes it. A port
// usage is a port's small square on its owner's border; a package its folder.
const sysml = computed(() => (!outline.value && !isTable.value && !isNote.value && !isPortCard.value && drawnAsSysml(props.data) ? props.data.sysml : undefined))
const sysmlLook = computed(() => (sysml.value ? (sysmlCorners(sysml.value) ?? 'other') : undefined))
/** A send or an accept (SysML 6/10): in the outline SysML gives it, its keyword and its title inside. */
const sysmlOutlined = computed(() => (outline.value && drawnInSysmlOutline(props.data) ? props.data.sysml : undefined))
const sysmlCompartments = computed(() => {
  const drawn = sysml.value
  if (!drawn) return []
  // A requirement's doc, subject and constraints and a constraint's expression too (SysML 5/10).
  return sysmlCompartmentsOf(drawn)
})
/** A case's subject (SysML 7/10, #99): the card is the frame around the case, its name in the top left corner. */
const subjectFrame = computed(() => (sysml.value ? sysmlSubjectFrame(sysml.value) : undefined))
/** How wide a word of the name is, in em of its font (600 of the body's): measured where the browser can. */
function emWidth(word: string): number {
  // Measured again once the app's font is there: before, the browser's own stood in.
  if (!fontsLoaded.value) widths.clear()
  const known = widths.get(word)
  if (known !== undefined) return known
  measure ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
  if (!measure) return word.length * 0.64
  measure.font = `600 100px ${getComputedStyle(document.body).fontFamily}`
  const width = measure.measureText(word).width / 100
  widths.set(word, width)
  return width
}
const shownName = computed(() => {
  if (instance.value) return instanceTitle(props.data)
  if (props.data.sysml && (sysml.value || sysmlOutlined.value || isPortCard.value) && !props.data.uml) return sysmlTitle(props.data.name, props.data.sysml)
  return props.data.uml?.metaclass === 'Property' || isPortCard.value ? typedName(props.data.name, props.data.uml) : props.data.name
})
const interfaces = computed(() => {
  const given = props.data.uml
  if (!given?.provided?.length && !given?.required?.length) return undefined
  const width = typeof props.width === 'number' ? props.width : CARD.width
  const height = typeof props.height === 'number' ? props.height : CARD.height
  return interfaceSigns({ width, height }, given, isPortCard.value ? (props.data.portSide ?? 'right') : undefined)
})
const slanted = computed(() => (isCode.value && isAbstractCode(props.data.technology)) || uml.value?.isAbstract === true || sysml.value?.isAbstract === true)

// The description is Markdown (lib/markdown.ts makes it safe HTML). The card is as tall as the
// text needs when it was added or edited (cardRoom.ts measures it with the classes used here);
// where it is not, a card that was made longer since, the text scrolls inside the selected card.
// A sticky note is its text alone, no name over it (J69): what it says, else its name.
// An OCL constraint's note (UML 10/15) says its OCL in braces, as written: no Markdown.
const constraint = computed(() => constraintText(props.data.uml))
const text = computed(() => {
  if (constraint.value !== undefined) return ''
  const said = props.data.description ?? (isNote.value ? props.data.name : undefined)
  return said ? renderMarkdown(said) : ''
})

// Zoomed far out (below 0.9) the name is made to fit its widest word, down to 12 px of the
// screen (main.css `--word`, in em of the name's font). A word here is a piece a line may end
// after: besides the spaces, where a word of a name written as one begins ("PerMinute|Tariff",
// "SMS|Gateway") and after a hyphen, a dot, a slash or an underscore (#62). A piece wider than the
// line even then is broken, but never so that a line keeps fewer than 3 letters ("Managemen/t"):
// it may break only 3 letters or more from either end, with a hyphen (a soft one, drawn only where
// the line breaks), into lines as even as they can be (J179).
const FAR = 0.9
const PIECE = /(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[-_./])(?=\S)/
const words = computed(() => shownName.value.split(/\s+/).filter(Boolean).flatMap((word) => word.split(PIECE)))
const widestWord = computed(() => Math.max(1, ...words.value.map(emWidth)) * 1.04)
/** The name in the pieces between which it may break, as one string (`NAME_BREAK` between them): a new one only when they change, not at every step of a zoom. */
const NAME_BREAK = '\u0000'
/** A soft hyphen: where a word may break, shown as "-" only where it does. */
const SHY = '\u00AD'
/**
 * Where a word too wide for its line breaks (J179): into as few lines as hold it, each about as
 * long as the others, a hyphen at its end; never 3 letters or fewer from either end. Where no
 * such even cut fits, anywhere 3 letters from the ends, as before.
 */
function evenCuts(piece: string, least: number, width: number): number[] {
  const fits = (part: string) => emWidth(`${part}-`) * 1.01 * least <= width
  for (let lines = Math.max(2, Math.ceil((emWidth(piece) * 1.01 * least) / width)); lines <= piece.length / 3; lines++) {
    const cuts = [...new Set(Array.from({ length: lines - 1 }, (_, k) => Math.min(piece.length - 3, Math.max(3, Math.round((piece.length * (k + 1)) / lines)))))]
    if ([0, ...cuts].every((cut, k) => fits(piece.slice(cut, cuts[k] ?? piece.length)))) return cuts
  }
  return Array.from({ length: Math.max(0, piece.length - 5) }, (_, k) => k + 3)
}
const nameBreaks = computed(() => {
  const zoom = transform.value[2]
  const name = shownName.value
  // The least the name is (main.css): 12 px of the screen, at most 34 px of the diagram. Its line:
  // the card's, less its padding there, its border and the room of its icons.
  const least = Math.min(34, 12 / zoom)
  const sides = shapeRoom.value ? parseFloat(shapeRoom.value.paddingLeft) + parseFloat(shapeRoom.value.paddingRight) : 8
  const width = (typeof props.width === 'number' ? props.width : CARD.width) - sides - 2 - 2 * parseFloat(iconsRoom.value)
  const parts: string[] = []
  let rest = ''
  for (const word of name.split(/(\s+)/)) {
    for (const [i, piece] of word.split(PIECE).entries()) {
      if (i > 0) {
        parts.push(rest)
        rest = ''
      }
      if (zoom >= FAR || piece.length < 6 || emWidth(piece) * 1.01 * least <= width) {
        rest += piece
        continue
      }
      // Inside a word a soft hyphen (J179): a line broken there ends in "-", so it reads as one
      // word on two lines, not as two words ("Recommen-" / "dations", not "Recommendati" / "ons").
      let at = 0
      for (const cut of evenCuts(piece, least, width)) {
        rest += piece.slice(at, cut) + SHY
        at = cut
      }
      rest += piece.slice(at)
    }
  }
  return [...parts, rest].join(NAME_BREAK)
})
/** How wide a text of an Inside list is, in em of its font (400 of the body's): measured where the browser can. */
function insideEm(text: string): number {
  if (!fontsLoaded.value) insideWidths.clear()
  const known = insideWidths.get(text)
  if (known !== undefined) return known
  measure ??= typeof OffscreenCanvas === 'undefined' ? null : new OffscreenCanvas(1, 1).getContext('2d')
  if (!measure) return text.length * 0.6
  measure.font = `400 100px ${getComputedStyle(document.body).fontFamily}`
  // A hair more than measured: the browser rounds the box's width up.
  const width = (measure.measureText(text).width / 100) * 1.02
  insideWidths.set(text, width)
  return width
}

// What runs inside a deployment node (J83), zoomed far out: at 10 px of the screen or more, the
// first names the card has room for under its name, then how many more; else how many there are;
// else nothing, and the bar over the selected card names them (insideList.ts). The room is the
// card's body less what else it shows there, measured as it changes (the name grows with the zoom).
const body = useTemplateRef<HTMLElement>('body')
const insideList = useTemplateRef<HTMLElement>('insideList')
/** The room under the name, px of the diagram, and how far the body ends above the card's inner bottom edge. */
const insideRoom = ref<{ width: number; height: number; below: number }>()
function measureInsideRoom() {
  const at = body.value
  if (!at) return
  const gap = parseFloat(getComputedStyle(at).rowGap) || 0
  let height = at.clientHeight
  for (const child of at.children) {
    const part = child as HTMLElement
    // The description gets what the list leaves: it is measured against the list, not the list against it.
    if (part === insideList.value || part === textBox.value || part.offsetHeight === 0) continue
    height -= part.offsetHeight + gap
  }
  const below = (card.value?.clientHeight ?? 0) - at.offsetTop - at.offsetHeight
  const now = insideRoom.value
  if (now?.width !== at.clientWidth || now.height !== height || now.below !== below) insideRoom.value = { width: at.clientWidth, height, below }
}
/**
 * Far out a box with parts has its badge on its bottom edge, 24 px of the screen, half of it on the
 * card (main.css `.card-open.has-parts`, 80 px of the diagram at the most): the list keeps above
 * it, with 2 px to spare.
 */
const badgeReach = computed(() => {
  if (!far.value || !props.data.opens || props.data.parts === 0 || isVertexSign.value) return 0
  return Math.max(0, Math.min(24 / transform.value[2], 80) / 2 + 2 - (insideRoom.value?.below ?? 0))
})
let roomWatch: ResizeObserver | undefined
watch(
  [() => (props.data.inside?.length ?? 0) > 0, body],
  ([has, at]) => {
    roomWatch?.disconnect()
    roomWatch = undefined
    if (!has || !at || typeof ResizeObserver === 'undefined') return
    roomWatch = new ResizeObserver(measureInsideRoom)
    roomWatch.observe(at)
    for (const child of at.children) if (child !== insideList.value) roomWatch.observe(child)
  },
  { flush: 'post' },
)
onBeforeUnmount(() => roomWatch?.disconnect())
const far = computed(() => transform.value[2] < FAR)
/** The list's size far out, px of the diagram, in steps: none where it would be larger than the name. */
const insideFont = computed(() => (far.value ? farInsideFont(transform.value[2]) : undefined))
/** How much of the list shows: near, the first INSIDE_SHOWN and how many more, as ever; far out, what the room holds. */
const inside = computed(() => {
  const all = props.data.inside ?? []
  if (!far.value) return { names: Math.min(all.length, INSIDE_SHOWN), more: Math.max(0, all.length - INSIDE_SHOWN) }
  if (insideFont.value === undefined || !insideRoom.value) return undefined
  // Measured again once the app's font is there.
  void fontsLoaded.value
  const { width, height } = insideRoom.value
  return insideForm(all, insideFont.value, { width, height: height - badgeReach.value }, insideEm)
})
/** What the list says after its names, seen only: "+2 more", or "3 inside" with no name. A screen reader hears the list as it is near. */
const insideTail = computed(() => {
  const form = inside.value
  if (!form || !far.value) return undefined
  return 'count' in form ? insideCount(form.count) : form.more > 0 && form.names < INSIDE_SHOWN ? insideMore(form.more) : undefined
})
const insideShown = computed(() => (inside.value && 'names' in inside.value ? inside.value.names : 0))

/** A name cut short (far out, three lines at most) says itself whole where it is pointed at. */
function sayWholeName(event: PointerEvent) {
  const name = event.currentTarget as HTMLElement
  if (name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1) name.title = shownName.value
  else name.removeAttribute('title')
}

/** The last line: the kind, "external" for what is not ours, and the technology where there is one. */
const type = computed(() => cardType(props.data))
/** A C4 kind's chip before its type, in the kind's colour (DESIGN.md: the fixed key). Not on a plain box, a sticky note or a UML shape: their type is their sign. */
const kindChip = computed(() => props.data.kind !== 'box' && !props.data.uml && !isNote.value)

const cornerOf = (event: MouseEvent) => {
  const corner = (event.currentTarget as HTMLElement).getBoundingClientRect()
  return { x: corner.right, y: corner.bottom }
}
const pickIcons = (event: MouseEvent) => actions?.pickIcons(props.id, cornerOf(event))
const edit = (event: MouseEvent) => actions?.edit(props.id, cornerOf(event))
const openLabel = computed(() => {
  const { name, parts } = props.data
  return parts === 0 ? `Open ${name}` : `Open ${name}, ${parts} ${parts === 1 ? 'part' : 'parts'}`
})
// Where used (J88) and what the C4 book brought (tags, leaving a card off, Compose, System
// Context) are in "More actions": as buttons they took a second row over the card's name.
const more = useTemplateRef<{ $el: HTMLElement }>('more')
/** The tags of the card open at "More actions", as they did at their own button. */
function tagsCorner() {
  const corner = more.value?.$el.getBoundingClientRect()
  return corner ? { x: corner.right, y: corner.bottom } : { x: 0, y: 0 }
}
/**
 * The card's tools float over its top edge (main.css `.card-tools`), or under it where a panel
 * floats over that place (the title of a card at the top of the canvas): asked as the pointer
 * comes onto the card and as it is selected.
 */
const card = useTemplateRef<HTMLElement>('card')
const toolsBelow = ref(false)
const TOOLS_ROOM = 40
function placeTools() {
  const at = card.value?.getBoundingClientRect()
  const canvas = card.value?.closest('.vue-flow')
  if (!at || !canvas) return
  const room = canvas.getBoundingClientRect()
  const above = { x: at.left - room.left, y: at.top - room.top - TOOLS_ROOM, width: at.width, height: TOOLS_ROOM }
  toolsBelow.value = above.y < 0 || floatingPanels(canvas, room).some((p) => above.x < p.x + p.width && p.x < above.x + above.width && above.y < p.y + p.height && p.y < above.y + above.height)
}
watch(
  () => props.selected,
  (now) => now && placeTools(),
)

/** What "More actions" offers this card (cardMenu.ts), read only while the menu is open. */
const moreActions = () =>
  actions ? cardMenu({ id: props.id, data: props.data, umlHere: actions.umlView.value === true || props.data.uml !== undefined, tagsAt: tagsCorner }, actions) : []

// Renaming: double-click the card and type. Enter or leaving the field saves, Escape does not.
const newName = ref<string>()

function commitName() {
  const name = newName.value
  newName.value = undefined
  if (name !== undefined) actions?.rename(props.id, name)
}

// The text opens the same way: a double-click on it, or anywhere on the card that is not the
// name, shows it as it was written (Markdown), in a field over the card with buttons for the
// usual marks. Leaving the field or Ctrl/Cmd with Enter saves, Escape does not.
const newText = ref<string>()
// The field is as large on the screen however the diagram is zoomed: drawn at a fixed size and
// scaled back by the zoom, from its top middle, which stays under the name.
const { transform, multiSelectionActive } = storeToRefs(useVueFlowStore())
const TEXT_FIELD = { width: 340, height: 280 }
const textFieldStyle = computed(() => ({
  width: `${TEXT_FIELD.width}px`,
  height: `${TEXT_FIELD.height}px`,
  transform: `translateX(-50%) scale(${1 / transform.value[2]})`,
  transformOrigin: 'top center',
}))
/**
 * Far out a box with parts has its badge on its bottom edge (main.css `.card-open.has-parts`). A
 * name that reaches down there (two lines on a short card, far out) keeps it lower, under its last
 * line (#74), and so does a row of a compartment (a SysML card's attributes): where the lower of
 * them ends, px of the diagram from the card's top, as the card lays it out.
 */
const nameFoot = ref<number>()
const hasBadge = computed(() => far.value && props.data.opens && props.data.parts > 0 && !isVertexSign.value)
function measureNameFoot() {
  /** Where an element of the card ends, px of the diagram from the card's top; undefined for one not laid out in it. */
  const footOf = (element: HTMLElement): number | undefined => {
    if (element.offsetHeight === 0) return undefined
    let foot = element.offsetHeight
    let at: HTMLElement | null = element
    while (at && at !== card.value) {
      foot += at.offsetTop
      at = at.offsetParent as HTMLElement | null
    }
    return at ? foot : undefined
  }
  const name = card.value?.querySelector<HTMLElement>('[data-card-name]')
  // The rows of its compartments too (attributes, ports, …), each as far as its compartment shows it:
  // the badge goes under the last one it would lie on, as under the name.
  const rows = [...(card.value?.querySelectorAll<HTMLElement>('.card-compartment') ?? [])].flatMap((compartment) => {
    const last = [...compartment.querySelectorAll<HTMLElement>('li')].at(-1)
    const [row, shown] = [last && footOf(last), footOf(compartment)]
    return row === undefined || shown === undefined ? [] : [Math.min(row - compartment.scrollTop, shown)]
  })
  const feet = [...(name ? [footOf(name)] : []), ...rows].filter((foot): foot is number => foot !== undefined)
  const foot = feet.length === 0 ? undefined : Math.max(...feet)
  if (nameFoot.value !== foot) nameFoot.value = foot
}
let footWatch: ResizeObserver | undefined
watch(
  [hasBadge, card, body],
  ([has, at, inner]) => {
    footWatch?.disconnect()
    footWatch = undefined
    if (!has || !at || !inner || typeof ResizeObserver === 'undefined') {
      nameFoot.value = undefined
      return
    }
    // The name moves as the card, its body or what stands beside it in the body changes size.
    footWatch = new ResizeObserver(measureNameFoot)
    for (const part of [at, inner, ...inner.children]) footWatch.observe(part)
  },
  { flush: 'post' },
)
onBeforeUnmount(() => footWatch?.disconnect())

// Zoomed far out (below 0.9) a card's description, 11 px of the diagram, would be under 10 px of
// the screen. It is drawn as the Inside list is (insideList.ts `farInsideFont`): at 10 px of the
// screen or more, in steps, never larger than the name; and shown where it fits whole under the
// name and what else the card shows (the Inside list first), clear of the badge of a box with
// parts. Where it does not, it waits, never cut short: the bar over the selected card says it
// (J98). Waiting it is still laid out at the card's width, out of its flow and unseen (main.css
// `.card-text.is-unfit`), so that what it needs is measured as the zoom and the card change.
// Text written in a drawing (J180) is none of that: it shows as the drawing shows it, small far
// out, as a sticky note's does.
const textBox = useTemplateRef<HTMLElement>('textBox')
const textOfDrawing = computed(() => props.data.drawnText === true)
const readAtSize = computed(() => far.value && !isNote.value && !textOfDrawing.value)
const textFont = computed(() => (readAtSize.value ? farInsideFont(transform.value[2]) : undefined))
const textFits = ref(true)
function measureTextFit() {
  const text = textBox.value
  const at = body.value
  let fits = true
  if (readAtSize.value && text && at) {
    if (textFont.value === undefined) fits = false
    else {
      const gap = parseFloat(getComputedStyle(at).rowGap) || 0
      let room = at.clientHeight
      for (const child of at.children) {
        const part = child as HTMLElement
        if (part === text || part.offsetHeight === 0) continue
        room -= part.offsetHeight + gap
      }
      if (hasBadge.value) {
        const below = (card.value?.clientHeight ?? 0) - at.offsetTop - at.offsetHeight
        room -= Math.max(0, Math.min(24 / transform.value[2], 80) / 2 + 2 - below)
      }
      fits = text.scrollHeight <= room + 0.5
    }
  }
  if (textFits.value !== fits) textFits.value = fits
}
let textWatch: ResizeObserver | undefined
watch(
  [readAtSize, body, textBox],
  ([isFar, at, text]) => {
    textWatch?.disconnect()
    textWatch = undefined
    if (!isFar || !at || !text || typeof ResizeObserver === 'undefined') return measureTextFit()
    // The room changes with the card and what else stands in it; the need with the text's own size.
    textWatch = new ResizeObserver(measureTextFit)
    for (const part of [at, ...at.children]) textWatch.observe(part)
  },
  { flush: 'post' },
)
// A new size of its letters, a new text or the app's font: measured once the card shows them.
watch([textFont, text, constraint, fontsLoaded, hasBadge], () => measureTextFit(), { flush: 'post' })
onBeforeUnmount(() => textWatch?.disconnect())

function onDoubleClick(event: MouseEvent) {
  if (newName.value !== undefined || newText.value !== undefined) return
  const target = event.target as Element
  // Not on a button of the card, and not on a link in its text: those have their own click.
  if (target.closest('button, a, input, textarea, .vue-flow__handle')) return
  // A box with parts opens (J123); its name and text are written in its form ("Edit").
  if (props.data.opens && props.data.parts > 0 && !isVertexSign.value) return actions?.open(props.id)
  if (locked.value) return
  // Gathered from another workspace (J99): its name and text are written there; the form says so.
  if (props.data.linkedFrom !== undefined) edit(event)
  else if (target.closest('[data-card-name]')) newName.value = props.data.name
  // A table's columns are written in its form, and so are a UML classifier's compartments.
  // An OCL constraint's text is written in its form, which says where it does not parse (UML 10/15).
  else if (isTable.value || uml.value || instance.value || sysml.value || control.value || constraint.value !== undefined) edit(event)
  else newText.value = props.data.description ?? (isNote.value ? props.data.name : '')
}

// A tap selects the card as the finger touches it (Vue Flow), and the selected card shows its
// buttons and, far out, its text: the click the browser sends after the tap then found a button
// that came under the finger ("Open", "Edit"). While a tap on the card itself is under way its
// buttons let the click through to the card (`is-tapped`, below), and only then take presses.
const CONTROL = 'button, a, input, textarea, select, .vue-flow__handle'
const tapped = ref(false)
let tapEnds: ReturnType<typeof setTimeout> | undefined
/** When the finger of the tap under way touched the card: a tap's time (J8), not its click's, which a busy page stamps late. */
let touchedAt = 0
function onTouchStart(event: TouchEvent) {
  if (event.touches.length !== 1 || (event.target as Element).closest(CONTROL)) return
  tapped.value = true
  touchedAt = performance.now()
  clearTimeout(tapEnds)
}
// A finger that dragged sends no click: the buttons take presses again a moment after it lifts.
function onTouchEnd() {
  clearTimeout(tapEnds)
  tapEnds = setTimeout(() => (tapped.value = false), 400)
}
// A finger's double-click: a second tap on the card soon after the first, with no other press
// between them, where the browser sends none (WebKit sends no dblclick for two taps; doubleTap.ts).
// Not while "Select several" holds, where each tap adds or takes out.
const clicks = clickCounter()
let lastTap: Tap | undefined
function onClick(event: MouseEvent) {
  const fromTap = tapped.value
  tapped.value = false
  clearTimeout(tapEnds)
  if (!fromTap || multiSelectionActive.value) return (lastTap = undefined)
  // A first tap the page has not answered yet: this one came while it was still busy with it.
  const before = lastTap && { ...lastTap, answered: lastTap.answered ?? touchedAt }
  const tap: Tap = { at: touchedAt, x: event.clientX, y: event.clientY, click: clicks() }
  lastTap = tap
  // When the page is free again: after the frame the tap sets off is drawn (J8, a slow tablet).
  requestAnimationFrame(() => setTimeout(() => (tap.answered = performance.now())))
  if (!isDoubleTap(before, lastTap)) return
  lastTap = undefined
  onDoubleClick(event)
}

// Resizing (J68): the selected card has a handle on each corner and can be pulled at each side.
// Vue Flow shows the new size while the pointer moves; the editor then puts it on the grid.
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
const SIDES = ['top', 'right', 'bottom', 'left'] as const
/** The least a card is made by hand: room for a short name and its kind. */
const SMALLEST = { width: 100, height: 60 }
/**
 * A step of a resize is taken where all of the text still shows at the new size (`cardFits`),
 * or where the card grows: a card already too small for its text can still be made larger.
 */
function shouldResize(_event: unknown, to: ResizeParams) {
  const now = { width: typeof props.width === 'number' ? props.width : CARD.width, height: typeof props.height === 'number' ? props.height : CARD.height }
  if (to.width >= now.width && to.height >= now.height) return true
  const { name, kind, description, technology, external, shape, columns, icons, uml, sysml } = props.data
  return cardFits({ name, kind, description, technology, external, shape, columns, uml, sysml, icons: icons.length }, to)
}
const resizing = ({ params }: OnResize) => actions?.resizing(props.id, params)
const resized = ({ params }: OnResizeEnd) => {
  actions?.resizing(props.id, undefined)
  actions?.resize(props.id, params)
}

function commitText() {
  const text = newText.value
  newText.value = undefined
  if (text !== undefined && text.trim() !== (props.data.description ?? '')) actions?.describe(props.id, text)
}
</script>

<template>
  <div
    ref="card"
    class="object-card group bg-card text-card-foreground relative flex size-full flex-col items-center rounded-xl border px-3 pt-4 pb-2 text-center shadow-xs transition-shadow duration-100 select-none hover:shadow-md"
    :class="{
      'ring-ring/60 ring-2': selected,
      'is-faded': faded?.has(id),
      'bg-external': data.external,
      'is-external': data.external,
      'is-code': isCode,
      'is-table': isTable,
      'is-uml': uml !== undefined || instance !== undefined || sysml !== undefined,
      'is-sysml': sysml !== undefined,
      'has-subject': subjectFrame !== undefined,
      'is-uml-control': control !== undefined,
      'is-uml-object': activity === 'ObjectNode',
      'is-uml-frame': tag !== undefined,
      'is-inline-interaction': tag !== undefined && data.inlineMessages !== undefined,
      'is-shaped': outline !== undefined,
      'is-sign': isVertexSign,
      'is-port': isPortCard,
      'is-container': data.holds === true,
      'is-note': isNote,
      'has-kind': kindChip,
      'has-fill': !isNote && data.fill !== undefined,
      'takes-note': takesNote,
      'takes-drop': takesDrop,
      'is-tapped': tapped,
      'is-drawn': drawing !== undefined,
      'has-drawn-text': textOfDrawing,
    }"
    :data-takes-note="takesNote || undefined"
    :data-fill="fill"
    :data-sysml="sysmlLook"
    :data-container="data.holds ? 'true' : undefined"
    :style="{
      '--kind': data.external ? 'var(--muted-foreground)' : `var(--kind-${data.kind})`,
      ...shapeRoom,
      ...(data.fill && { '--note': FILL_COLOUR_HEX[data.fill], '--fill': FILL_COLOUR_HEX[data.fill] }),
    }"
    @dblclick="onDoubleClick"
    @pointerenter="placeTools"
    @touchstart.passive="onTouchStart"
    @touchend.passive="onTouchEnd"
    @click="onClick"
  >
    <svg
      v-if="outline"
      data-testid="card-shape"
      :data-shape="data.shape"
      class="card-shape pointer-events-none absolute inset-0 -z-10 size-full overflow-visible"
      :viewBox="`0 0 ${outline.width} ${outline.height}`"
      aria-hidden="true"
    >
      <g transform="translate(0.5 0.5)">
        <path :d="outline.outline" class="card-shape-outline" :class="[outline.look && `is-${outline.look}`, outline.strong && 'is-strong']" />
        <path v-for="line in outline.lines" :key="line" :d="line" class="card-shape-line" :class="outline.strong && 'is-strong'" />
        <path v-for="dot in outline.filled ?? []" :key="dot" :d="dot" class="card-shape-filled" />
      </g>
    </svg>
    <!-- Kept as drawn (J181): its figures as the drawing has them, marked red until converted. -->
    <div v-if="drawing" data-testid="card-drawing" class="card-drawing pointer-events-none absolute inset-0">
      <svg class="size-full overflow-visible" :viewBox="`0 0 ${drawing.width} ${drawing.height}`" aria-hidden="true">
        <template v-for="(part, at) in drawing.parts" :key="at">
          <path
            v-if="part.type === 'path'"
            :d="part.d"
            :stroke="part.stroke ?? 'none'"
            :stroke-width="part.strokeWidth ?? 1"
            :stroke-dasharray="drawnDash(part)"
            :fill="part.fill ?? 'none'"
            :opacity="part.opacity"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
          <ellipse
            v-else-if="part.type === 'ellipse'"
            :cx="part.cx"
            :cy="part.cy"
            :rx="part.rx"
            :ry="part.ry"
            :stroke="part.stroke ?? 'none'"
            :stroke-width="part.strokeWidth ?? 1"
            :stroke-dasharray="drawnDash(part)"
            :fill="part.fill ?? 'none'"
            :opacity="part.opacity"
          />
          <text
            v-else-if="part.type === 'text'"
            :x="drawnText(part).x"
            :y="part.y"
            :font-size="part.size"
            :text-anchor="drawnText(part).anchor"
            :fill="part.colour ?? 'currentColor'"
            :opacity="part.opacity"
          ><tspan v-for="(line, row) in drawnText(part).lines" :key="row" :x="drawnText(part).x" :dy="row === 0 ? part.size : part.size * 1.25">{{ line }}</tspan></text>
          <image v-else-if="part.type === 'image'" :x="part.x" :y="part.y" :width="part.width" :height="part.height" :href="part.href" :opacity="part.opacity" preserveAspectRatio="none" />
        </template>
      </svg>
    </div>
    <Button
      v-if="drawing"
      variant="outline"
      size="xs"
      class="card-convert nodrag nopan absolute top-full left-1/2 z-10 mt-1.5 -translate-x-1/2 text-[11px] whitespace-nowrap shadow-sm"
      :title="frozenWhy ?? (locked ? 'Unlock the diagram to convert it' : 'Make it a shape of ours: pick which')"
      :disabled="locked"
      @click.stop="actions?.changeKind(id)"
      @dblclick.stop
    >
      <ShapesIcon aria-hidden="true" />
      Convert to Drillgram shape
    </Button>
    <!-- A node of a UML activity (J106): a control node's sign fills its card; a call behavior
         action has UML's rake in its bottom right corner. `data-node` says its metaclass. -->
    <svg
      v-if="sign"
      :data-testid="sysmlControl ? 'sysml-node' : 'activity-node'"
      :data-node="sysmlControl ?? activity"
      class="activity-sign pointer-events-none absolute inset-0 size-full overflow-visible"
      :viewBox="`0 0 ${sign.width} ${sign.height}`"
      aria-hidden="true"
    >
      <path v-for="part in sign.parts" :key="part.d" :d="part.d" :class="`is-${part.fill}`" />
    </svg>
    <span v-else-if="activity" data-testid="activity-node" :data-node="activity" class="activity-mark pointer-events-none absolute right-2 bottom-1.5">
      <svg v-if="activity === 'CallBehaviorAction'" data-testid="activity-rake" class="size-3" viewBox="0 0 12 12" aria-hidden="true">
        <path :d="RAKE" />
      </svg>
    </span>
    <!-- A node of an interaction overview (J116): "ref" or "sd" in the corner of its frame, an inline
         interaction's messages a line each. `data-node` says its metaclass. -->
    <span v-if="tag" data-testid="interaction-node" :data-node="data.uml?.metaclass" class="interaction-frame pointer-events-none absolute inset-0">
      <span data-testid="frame-tag" class="frame-tag">{{ tag }}</span>
      <ol v-if="data.inlineMessages" aria-label="Messages" class="inline-messages">
        <li v-for="(line, at) in data.inlineMessages" :key="at" data-testid="inline-message" class="truncate">{{ line }}</li>
      </ol>
    </span>
    <!-- An artifact (J110): UML's sign, a sheet with a folded corner, in its top right corner. -->
    <svg v-if="uml?.metaclass === 'Artifact'" data-testid="artifact-sign" class="artifact-sign pointer-events-none absolute top-2 right-2.5 h-3.5 w-3" viewBox="0 0 12 14" aria-hidden="true">
      <path :d="ARTIFACT_SIGN" />
    </svg>
    <!-- A component (J109): UML's icon of a component in the top right corner. -->
    <svg v-if="isComponent" data-testid="component-icon" class="component-icon pointer-events-none absolute top-2 right-2 size-3.5" viewBox="0 0 14 14" aria-hidden="true">
      <path :d="COMPONENT_ICON" />
    </svg>
    <!-- A port (J109): its name beside it, away from its box; `data-side` the side of the box it is on. -->
    <!-- The junction of an n-ary connection (SysML 4/10): its name and type below its diamond. -->
    <span v-if="junctionName" data-testid="junction-name" aria-hidden="true" class="port-name pointer-events-none absolute" data-side="top">{{ junctionName }}</span>
    <span v-if="isPortCard" data-testid="port-name" aria-hidden="true" class="port-name pointer-events-none absolute" :data-side="data.portSide ?? 'loose'" :data-outside="portNameOutside(data) || undefined" :style="portNameOutside(data) ? { '--name-room': `${outsideNameWidth(sysmlTitle(data.name, data.sysml))}px` } : undefined">{{ shownName }}</span>
    <!-- A SysML port's direction (SysML 4/10): the arrow in its square, into its owner or out of it. -->
    <svg v-if="portHeadings.length > 0" data-testid="port-direction" :data-direction="data.sysml?.direction" class="port-direction pointer-events-none absolute inset-0 size-full" viewBox="0 0 20 20" aria-hidden="true">
      <path v-for="heading in portHeadings" :key="heading" :data-heading="heading" :d="portArrowPath(heading, 20)" />
    </svg>
    <!-- The interfaces it provides and requires (J109): a lollipop or a socket each, its name beside it. -->
    <svg v-if="interfaces" class="uml-interfaces pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden="true">
      <g v-for="sign in interfaces" :key="`${sign.way}:${sign.name}`" :data-testid="`uml-${sign.way}`" :data-interface="sign.name">
        <path :d="sign.stalk" />
        <circle v-if="sign.ball" :cx="sign.ball.cx" :cy="sign.ball.cy" :r="sign.ball.r" class="is-hollow" />
        <path v-if="sign.socket" :d="sign.socket" />
        <text :x="sign.label.x" :y="sign.label.y" :text-anchor="sign.label.anchor" dominant-baseline="middle">{{ sign.name }}</text>
      </g>
    </svg>
    <!-- A sticky note stuck on a card has a pin; a line runs from it to that card (DiagramEditor.vue). -->
    <button
      v-if="data.stuckOn !== undefined"
      type="button"
      :aria-label="`Stuck on ${data.stuckOn}`"
      :title="locked ? `Stuck on ${data.stuckOn}: it goes where that goes` : `Stuck on ${data.stuckOn}: it goes where that goes. Press to take it off.`"
      :disabled="locked"
      class="note-pin nodrag nopan absolute -top-2.5 left-1/2 grid size-6 -translate-x-1/2 place-items-center rounded-full shadow-sm"
      @click.stop="actions?.detach(id)"
      @dblclick.stop
    >
      <PinIcon class="size-3.5" aria-hidden="true" />
    </button>
    <!-- A person has a figure on the top border. -->
    <span
      v-if="data.kind === 'person'"
      data-testid="card-figure"
      class="bg-card absolute -top-4 left-1/2 grid size-7 -translate-x-1/2 place-items-center rounded-lg border shadow-xs"
      :class="{ 'bg-external': data.external }"
    >
      <UserIcon class="size-4" aria-hidden="true" />
    </span>

    <!-- An icon node: its icon large over the name, as it is; a dashed square until it has one. -->
    <div v-if="iconNode" class="card-icon-node pointer-events-none absolute left-1/2 -translate-x-1/2" :style="iconNode">
      <img
        v-if="data.icons[0] && pictureOf(data.icons[0])"
        :src="pictureOf(data.icons[0])"
        :alt="iconTitle(data.icons[0])"
        :title="iconTitle(data.icons[0])"
        class="card-icon-large pointer-events-auto size-full"
        draggable="false"
      />
      <span
        v-else-if="data.icons[0]"
        data-testid="icon-missing"
        role="img"
        :aria-label="data.icons[0]"
        :title="`${data.icons[0]}: not in this workspace any more`"
        class="card-icon-placeholder pointer-events-auto block size-full"
      />
      <span v-else data-testid="icon-placeholder" class="card-icon-placeholder block size-full" title="No icon yet: press Icons to give it one" />
    </div>

    <!-- A case's subject (SysML 7/10): the frame around the case, named in its top left corner. -->
    <span v-if="subjectFrame !== undefined" data-testid="sysml-subject-frame" role="img" :aria-label="`Subject ${subjectFrame}`" class="subject-frame-name">{{ subjectFrame }}</span>
    <div
      ref="body"
      class="card-body relative flex min-h-0 w-full flex-1 flex-col items-center gap-1"
      :class="[newText !== undefined ? 'justify-start pt-3' : isIconNode ? 'justify-start' : 'justify-center', drawing && newName === undefined && newText === undefined && 'sr-only']"
    >
      <p v-if="keywords" data-testid="uml-keywords" class="card-uml-keywords">{{ keywords }}</p>
      <!-- An actor (SysML 7/10): a stick figure over its keyword. -->
      <svg v-if="!keywords && sysml?.metaclass === 'ActorUsage'" data-testid="sysml-stick-figure" class="shrink-0" :width="STICK_FIGURE.width" :height="STICK_FIGURE.height" :viewBox="`0 0 ${STICK_FIGURE.width} ${STICK_FIGURE.height}`" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true">
        <circle :cx="STICK_FIGURE.head.cx" :cy="STICK_FIGURE.head.cy" :r="STICK_FIGURE.head.r" />
        <path :d="STICK_FIGURE.d" />
      </svg>
      <p v-if="!keywords && (sysml ?? sysmlOutlined)" data-testid="sysml-keyword" class="card-uml-keywords">{{ sysmlKeywordOf((sysml ?? sysmlOutlined)!) }}</p>
      <!-- The name, with the icons left of it; as much room is kept free on its right. -->
      <div v-if="!isNote" class="card-name-row relative w-full shrink-0" :style="isCode ? undefined : { paddingInline: iconsRoom }">
        <span v-if="badge" data-testid="code-badge" class="code-badge" aria-hidden="true">{{ badge }}</span>
        <!-- On a class box the icons stand in the row, after the badge; else left of the name, over the row's padding. -->
        <div v-if="!isIconNode" class="card-icons flex items-center" :class="isCode ? 'flex-none' : 'absolute top-1/2 left-0 -translate-y-1/2'">
          <template v-for="icon in data.icons" :key="icon">
            <img v-if="pictureOf(icon)" :src="pictureOf(icon)" :alt="iconTitle(icon)" :title="iconTitle(icon)" class="card-icon" draggable="false" />
            <span
              v-else
              data-testid="icon-missing"
              role="img"
              :aria-label="icon"
              :title="`${icon}: not in this workspace any more`"
              class="card-icon card-icon-placeholder pointer-events-auto"
            />
          </template>
        </div>
        <input
          v-if="newName !== undefined"
          v-model="newName"
          v-focus.select
          aria-label="Title"
          autocomplete="off"
          class="nodrag nopan bg-background w-full rounded-sm border px-1 text-center text-[15px] font-semibold outline-none"
          @keydown.enter="commitName"
          @keydown.esc="newName = undefined"
          @blur="commitName"
        />
        <strong v-else data-card-name :data-testid="sysml ? 'sysml-title' : undefined" class="card-name line-clamp-2 block text-[15px] leading-tight font-semibold" :class="{ italic: slanted, underline: instance !== undefined, 'sr-only': isVertexSign || isPortCard }" :style="{ '--word': widestWord }" @pointerenter="sayWholeName"><template v-for="(part, at) in nameBreaks.split(NAME_BREAK)" :key="at"><wbr v-if="at > 0" />{{ part }}</template></strong>
      </div>
      <!-- Gathered from other workspaces (J99), with their names: the key explains it. -->
      <span v-if="data.linkedFrom" data-testid="card-source" class="card-source text-muted-foreground w-full truncate text-[10px] leading-tight italic">from {{ data.linkedFrom }}</span>
      <!-- What runs inside a deployment node (J83): a small box each, as C4 draws a node nested;
           one level, the first few and how many more. Its diagram, opened, has them all. -->
      <ul
        v-if="data.inside"
        ref="insideList"
        aria-label="Inside"
        data-testid="card-inside"
        class="card-inside"
        :class="{ 'sr-only': !inside }"
        :style="insideFont ? { fontSize: `${insideFont}px` } : undefined"
      >
        <li v-for="(name, at) in data.inside.slice(0, INSIDE_SHOWN)" :key="at" class="card-inside-box" :class="{ 'sr-only': at >= insideShown }" :title="name">{{ name }}</li>
        <li v-if="data.inside.length > INSIDE_SHOWN" class="card-inside-more" :class="{ 'sr-only': insideTail }">+{{ data.inside.length - INSIDE_SHOWN }} more</li>
        <li
          v-if="insideTail"
          aria-hidden="true"
          data-testid="card-inside-count"
          :class="insideShown > 0 ? 'card-inside-more' : 'card-inside-box'"
          :title="data.inside.join(', ')"
        >
          {{ insideTail }}
        </li>
      </ul>
      <!-- A UML classifier's compartments (J89): a list each, a feature a row, as UML writes it. -->
      <template v-if="uml">
        <ul v-if="uml.metaclass === 'Enumeration' || uml.literals?.length" aria-label="Literals" class="card-compartment" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
          <li v-for="(literal, at) in uml.literals ?? []" :key="at">{{ literal }}</li>
        </ul>
        <ul aria-label="Attributes" class="card-compartment" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
          <li v-for="(attribute, at) in uml.attributes ?? []" :key="at" :class="{ 'is-static': attribute.isStatic }">{{ printAttribute(attribute, { marks: false }) }}</li>
        </ul>
        <ul aria-label="Operations" class="card-compartment" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
          <li v-for="(operation, at) in uml.operations ?? []" :key="at" :class="{ 'is-static': operation.isStatic, 'is-abstract': operation.isAbstract }">
            {{ printOperation(operation, { marks: false }) }}
          </li>
        </ul>
      </template>
      <!-- SysML v2's compartments (J140): each named, a feature a row, as SysML writes it. -->
      <div v-for="compartment in sysmlCompartments" :key="compartment.name" class="card-compartment is-sysml" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
        <p class="compartment-name" aria-hidden="true">{{ compartment.name }}</p>
        <ul :aria-label="compartment.name">
          <li v-for="(row, at) in compartment.rows" :key="at" :data-pin="compartment.pins?.[at]" :class="compartment.pins?.[at] && 'is-pin'">{{ row }}</li>
        </ul>
      </div>
      <!-- An object's slots (J110): a row each, as UML writes them. -->
      <ul v-if="instance" aria-label="Slots" class="card-compartment" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
        <li v-for="(slot, at) in instance.slots ?? []" :key="at">{{ printSlot(slot) }}</li>
      </ul>
      <!-- The tagged values of its stereotypes (UML 15/15), of a classifier or an object: tag = value, a row each. -->
      <ul v-if="tagged.length > 0" aria-label="Tagged values" class="card-compartment" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
        <li v-for="(row, at) in tagged" :key="at">{{ row }}</li>
      </ul>
      <!-- A table's columns, a row each: its key, its name, its type. -->
      <ul v-if="isTable && data.columns?.length" aria-label="Columns" class="card-columns" :class="selected ? 'nowheel overflow-y-auto' : 'overflow-hidden'">
        <li v-for="(column, at) in data.columns" :key="at" class="card-column" :class="column.key && `is-${column.key}`">
          <span class="card-column-key">{{ column.key ? KEY_SIGN[column.key] : '' }}</span>
          <span class="card-column-name">{{ column.name }}</span>
          <span class="card-column-type">{{ column.type }}</span>
        </li>
      </ul>
      <p v-else-if="isTable" class="card-columns-none">No columns yet: double-click to add them</p>
      <!-- The text being written: under the name, over the card and out of it where it is
           larger (its size is the screen's, not the diagram's). The empty block keeps the name
           at the top meanwhile. -->
      <div v-if="newText !== undefined" class="relative h-0 w-full shrink-0">
        <MarkdownField
          v-model="newText"
          label="Description"
          placeholder="Markdown works."
          autofocus
          class="nodrag nopan nowheel absolute top-0 left-1/2 z-10 text-xs leading-snug shadow-lg"
          :style="textFieldStyle"
          @save="commitText"
          @leave="commitText"
          @cancel="newText = undefined"
        />
      </div>
      <p
        v-else-if="constraint !== undefined"
        ref="textBox"
        data-testid="constraint-text"
        class="card-text text-foreground min-h-0 w-full shrink font-mono text-[11px] leading-snug break-words whitespace-pre-wrap"
        :class="[selected ? 'nowheel overflow-y-auto' : 'overflow-hidden', { 'is-unfit': !textFits }]"
        :style="textFont ? { fontSize: `${textFont}px` } : undefined"
      >{{ constraint }}</p>
      <!-- eslint-disable-next-line vue/no-v-html -- made safe by renderMarkdown -->
      <div
        v-else-if="text"
        ref="textBox"
        class="card-text text-muted-foreground min-h-0 w-full shrink text-[11px] leading-snug"
        :class="[selected ? 'nowheel overflow-y-auto' : 'overflow-hidden', { 'is-code': data.kind === 'code', 'is-unfit': !textFits }]"
        :style="textFont ? { fontSize: `${textFont}px` } : undefined"
        v-html="text"
      />
    </div>
    <!-- With an instance count the type keeps clear of it, still in the middle (J84). -->
    <span
      v-if="type"
      data-testid="card-type"
      class="card-type text-muted-foreground w-full truncate font-mono text-[10px] leading-tight"
      :class="{ 'px-12': data.instances }"
      ><span
        v-if="kindChip"
        data-testid="card-kind"
        class="kind-chip mr-1 inline-grid size-3.5 place-items-center rounded-sm align-[-3px]"
        :style="{ '--kind': `var(--kind-${data.kind})` }"
        aria-hidden="true"
        ><component :is="KIND_ICON[data.kind]" class="size-2.5" /></span
      >{{ type }}</span
    >
    <!-- C4's instance count of a deployment node, bottom right: "x1..10" (J84). -->
    <span
      v-if="data.instances"
      data-testid="card-instances"
      class="card-instances text-muted-foreground absolute right-2 bottom-1 font-mono text-[10px] font-semibold"
      >x{{ data.instances }}</span
    >
    <!-- A perspective (J12): the box's tag of its group, on the bottom edge of the card (a person's figure is on the top). -->
    <span
      v-if="data.perspective"
      data-testid="perspective-badge"
      class="perspective-badge pointer-events-auto absolute -bottom-3 left-1/2 z-10 max-w-[80%] -translate-x-1/2 truncate rounded-full px-2 text-[10px] leading-4 font-semibold"
      :style="{ '--badge-colour': `var(--line-${data.perspective.colour})` }"
      :title="`Perspective: ${data.perspective.group} - ${data.perspective.tag}`"
      >{{ data.perspective.tag }}</span
    >

    <!-- A pseudostate (J105) holds nothing: on its small card the button would cover it. -->
    <!-- In ink with a dot while something is inside: not by colour alone (the key says it too). -->
    <!-- No stop of Tab: Enter on the card opens it (DiagramEditor.vue), one stop a card. -->
    <Button
      v-if="data.opens && !isVertexSign"
      variant="ghost"
      size="icon-xs"
      tabindex="-1"
      class="card-open nodrag nopan absolute top-1 left-1"
      :class="data.parts > 0 ? 'has-parts text-foreground hover:text-foreground' : 'text-muted-foreground'"
      :style="nameFoot === undefined ? undefined : { '--name-foot': `${nameFoot}px` }"
      :aria-label="openLabel"
      :title="openLabel"
      @click="actions?.open(id)"
    >
      <!-- A box with parts has a mark of its own, a square in a square, the key's too: the magnifier is "Open"
           alone, and one glyph for both read as one thing (J176). -->
      <SquareSquareIcon v-if="data.parts > 0" class="size-[55%]" aria-hidden="true" />
      <ZoomInIcon v-else class="size-[55%]" aria-hidden="true" />
      <span v-if="data.parts > 0" data-testid="has-parts" class="card-open-parts" aria-hidden="true" />
    </Button>

    <!-- Decisions (J101): why the box is so. A badge standing on the top edge, above the Open
         button, clear of the figure of a person and the pin of a note in the middle; explained in
         the key. Above the edge, not across it: inside, the marker of hints (J87) and the card's
         buttons hold the top strip, and a badge across the edge lay over both. -->
    <button
      v-if="decisions > 0"
      type="button"
      class="decision-badge nodrag nopan absolute -top-5.5 left-1 z-10 flex h-5 items-center gap-1 rounded-full px-1.5 text-[10px] leading-none font-medium shadow-xs"
      :aria-label="`${decisions} ${decisions === 1 ? 'decision' : 'decisions'}`"
      :title="`Decisions about ${data.name}: why it is so`"
      @click.stop="actions?.showDecisions(id)"
      @dblclick.stop
    >
      <ScrollTextIcon class="size-3" aria-hidden="true" />
      {{ decisions }} {{ decisions === 1 ? 'decision' : 'decisions' }}
    </button>

    <!-- Hints (J87): the card breaks a rule of its notation. A marker, never more: top left, beside
         "Open", in the strip of the card's own buttons. Not at the bottom: a double-click there
         writes the description (J44, J66), and a marker took it over. Not in a corner: the corners
         resize the card, the top right holds its tools, the bottom right its instances. -->
    <button
      v-if="hints.length > 0"
      type="button"
      class="hint-mark nodrag nopan absolute top-1.5 left-8 z-10 grid size-4 place-items-center rounded-full"
      :aria-label="hintsLabel(hints)"
      :title="hints.join('\n')"
      @click.stop="actions?.showHints()"
      @dblclick.stop
    >
      <LightbulbIcon class="size-2.5" aria-hidden="true" />
    </button>

    <!-- An agent just changed it (J7): an ink ring that fades (main.css). -->
    <span v-if="agentTouched?.has(id)" data-testid="agent-touched" class="agent-ring pointer-events-none absolute -inset-1 rounded-[inherit]" aria-hidden="true" />
    <!-- Shown with the card selected or under the pointer (main.css), on a chip of paper over the
         card's top edge (J123). Locked, only what reads. -->
    <div class="card-tools nodrag nopan bg-popover/90 absolute z-20 gap-0.5 rounded-lg border p-0.5 shadow-lg backdrop-blur" :class="{ 'is-below': toolsBelow }">
      <template v-if="!locked || frozenWhy">
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Edit" :title="frozenWhy ?? 'Edit'" :disabled="locked" @click.stop="edit">
        <PencilIcon aria-hidden="true" />
      </Button>
      <!-- Any card takes a colour; a sticky note takes no icons (J69). -->
      <Button
        variant="ghost"
        size="icon-xs"
        class="text-muted-foreground"
        aria-label="Colour"
        :title="frozenWhy ?? 'Colour'"
        :disabled="locked"
        :aria-expanded="pickingColour"
        @click.stop="pickingColour = !pickingColour"
      >
        <PaletteIcon aria-hidden="true" />
      </Button>
      <Button v-if="!isNote" variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Icons" :title="frozenWhy ?? 'Icons'" :disabled="locked" @click.stop="pickIcons">
        <ImagePlusIcon aria-hidden="true" />
      </Button>
      <Button variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="Duplicate" :title="frozenWhy ?? 'Duplicate'" :disabled="locked" @click.stop="actions?.copy(id)">
        <CopyIcon aria-hidden="true" />
      </Button>
      </template>
      <!-- Tags (J12), leaving a card off (J94), where used (J88), Compare with Docker Compose (J100), System Context (J95). -->
      <CardMenu :items="moreActions">
        <Button ref="more" variant="ghost" size="icon-xs" class="text-muted-foreground" aria-label="More actions" title="More actions" @click.stop>
          <EllipsisIcon aria-hidden="true" />
        </Button>
      </CardMenu>
    </div>

    <div
      v-if="pickingColour && !locked"
      role="group"
      aria-label="Colours"
      class="note-colours nodrag nopan bg-popover absolute top-8 right-1 z-30 grid grid-cols-5 gap-1 rounded-lg border p-1.5 shadow-md"
    >
      <!-- A note is yellow paper without a colour, so it has no "No colour". -->
      <button
        v-if="!isNote"
        type="button"
        aria-label="No colour"
        title="No colour"
        :aria-pressed="fill === undefined"
        class="note-swatch no-fill bg-card size-5 rounded-full border"
        @click.stop="colourAs(undefined)"
      />
      <button
        v-for="colour in FILL_COLOURS"
        :key="colour"
        type="button"
        :aria-label="colourName(colour)"
        :title="colourName(colour)"
        :aria-pressed="colour === fill"
        class="note-swatch size-5 rounded-full border"
        :style="{ background: FILL_COLOUR_HEX[colour] }"
        @click.stop="colourAs(colour)"
      />
    </div>

    <!-- Not while the text is written in place: the handles would lie over the field. -->
    <!-- A port (J109) keeps its small square. -->
    <template v-if="selected && !locked && newText === undefined && !isPortCard">
      <NodeResizeControl
        v-for="side in SIDES"
        :key="side"
        :position="side"
        :variant="ResizeControlVariant.Line"
        :min-width="SMALLEST.width"
        :min-height="SMALLEST.height"
        :should-resize="shouldResize"
        class="card-resize-side"
        @resize="resizing"
        @resize-end="resized"
      />
      <NodeResizeControl
        v-for="corner in CORNERS"
        :key="corner"
        :position="corner"
        :min-width="SMALLEST.width"
        :min-height="SMALLEST.height"
        :data-testid="`resize-${corner}`"
        title="Drag to resize"
        :should-resize="shouldResize"
        class="card-resize-corner"
        @resize="resizing"
        @resize-end="resized"
      />
    </template>

    <Handle
      type="target"
      :position="Position.Left"
      :is-connectable-start="false"
      :is-valid-connection="mayEnd"
      class="drop-target"
      :class="{ 'takes-drop': takesDrop }"
    />
    <Handle
      type="source"
      :position="Position.Right"
      class="connect-handle"
      :is-valid-connection="mayEnd"
      :class="{ invisible: locked || newText !== undefined, 'is-passive': takesDrop, 'is-shown': selected || connection.inProgress }"
      data-testid="connection-handle"
      title="Drag to connect"
    />
  </div>
</template>

<style scoped>
.connect-handle {
  /* Over the resize line on the card's right side (J68). */
  z-index: 21;
  width: 16px;
  height: 16px;
  border: 2px solid var(--background);
  background: var(--primary);
  /* Not on every card at rest: on hover, on the selected card and while a line is drawn. */
  opacity: 0;
  transition: opacity 100ms;
}

.object-card:hover .connect-handle,
.connect-handle.is-shown {
  opacity: 1;
}

/* While a line is dropped onto the card, the whole card takes it: its own handle, which a finger's
   room makes as large as a small card (a pseudostate, J105; a control node, J106), does not catch
   the drop. `!important`: Vue Flow's own handle rule. */
.connect-handle.is-passive,
.connect-handle.is-passive::after {
  pointer-events: none !important;
}

/* The marker of hints is small, its press is not: 24 px round its middle (WCAG 2.5.8). */
.hint-mark::after {
  content: '';
  position: absolute;
  inset: -4px;
  border-radius: 9999px;
}

/* Open is 24 px of the screen to press at any zoom the cards are drawn near at, as WCAG 2.5.8
   asks: 24 px of the diagram were 18 on a SysML view fitted to a desktop (J176). Never more than
   40 px of the diagram; far out main.css draws it otherwise. */
.card-open {
  width: min(calc(24px / var(--zoom, 1)), 40px);
  height: min(calc(24px / var(--zoom, 1)), 40px);
}

/* Something is inside: a dot at the mark's foot. */
.card-open-parts {
  position: absolute;
  right: 2px;
  bottom: 2px;
  width: 6px;
  height: 6px;
  border-radius: 9999px;
  background: currentColor;
  box-shadow: 0 0 0 1.5px var(--card);
}

/* Touch screens have no hover: keep the handle visible. */
@media (hover: none) {
  .connect-handle {
    opacity: 1;
  }
}

/* A finger is wider than the handle and the magnifier: on a touch screen a press around them
   counts too, 12 px of the screen however small the diagram is shown (--zoom, set by
   CanvasControls.vue), but never more than 40 px of the diagram: the rest of the card stays
   the card's. */
@media (pointer: coarse) {
  .connect-handle::after,
  .card-open::after {
    content: '';
    position: absolute;
    inset: calc(-1 * min(12px / var(--zoom, 1), 40px));
    border-radius: 9999px;
  }

  /* On the small card of a pseudostate (J105) the room reaches out of the card only: else it
     covers the card, which then takes no line dropped on it. */
  .object-card.is-sign .connect-handle::after {
    left: 0;
  }
}

/* A tap on the card is under way (onTouchStart): the click it sends is the card's, not that of a
   button that came under the finger as the card was selected. `!important`: Vue Flow's handle rule. */
.object-card.is-tapped :deep(:is(button, a, input, textarea, select, .vue-flow__handle)) {
  pointer-events: none !important;
}

/* The handles to resize a card: as large on the screen however far the diagram is zoomed out
   (Vue Flow scales them), over the connect handle. */
.card-resize-corner {
  z-index: 20;
  width: 10px;
  height: 10px;
  border: 1.5px solid var(--primary);
  border-radius: 9999px;
  background: var(--background);
}

.card-resize-side {
  z-index: 19;
  border-color: transparent;
}

/* An invisible target the size of the card, so a connection can be dropped anywhere on it. */
.drop-target {
  inset: 0;
  width: 100%;
  height: 100%;
  transform: none;
  border: 0;
  border-radius: inherit;
  background: transparent;
}

/* `!important`: Vue Flow's own handle rule would make it take every click on the card. */
.drop-target:not(.takes-drop) {
  pointer-events: none !important;
}

.drop-target.takes-drop {
  z-index: 10;
}
</style>
