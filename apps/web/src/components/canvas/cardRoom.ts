import { CARD, STICKY_NOTE, controlNodeSize, instanceTitle, isInstance, printAttribute, printOperation, printSlot, printSysmlFeature, sysmlCompartmentsOf, sysmlNodeSize, sysmlSubjectFrame, sysmlTitle, vertexSize } from '@drillgram/model'
import type { BoxShape, ElementKind, Size, SysmlElement, TableColumn, UmlElement } from '@drillgram/model'
import { renderMarkdown } from '@/lib/markdown'
import { languageIcon } from './codeLanguages'
import { cardType } from './kinds'
import { boxShape } from './shapes'
import { drawnAsClassifier, drawnAsObject, taggedValueRows, umlKeywords } from './umlForm'
import { drawnAsSysml, sysmlKeywordOf } from './sysmlForm'
import { STICK_FIGURE } from './sysmlCases'

/** A card grows with its text up to this height, in canvas pixels; longer text scrolls inside it. */
export const MAX_CARD_HEIGHT = 480
/** Card heights are whole steps of the grid cards lie on. */
const STEP = 20

export interface CardText {
  name: string
  kind: ElementKind
  description?: string
  technology?: string
  external?: boolean
  /** How many icons stand beside the name. */
  icons: number
  /** Its outline, when it is not a plain rectangle: the text keeps clear of it. */
  shape?: BoxShape | ''
  /** The columns of a table: a row each. As its form has them or as the model does. */
  columns?: readonly Pick<TableColumn, 'name'>[]
  /** What it is in UML (J89): a classifier is laid out with its compartments, unless it has an outline. */
  uml?: UmlElement
  /** What it is in SysML v2 (J140): laid out with its keyword and compartments, unless it has an outline. */
  sysml?: SysmlElement
}

/**
 * The size of a card that is a UML sign alone: a pseudostate or a final state (J105, which has its
 * outline as its shape), a control node of an activity without an outline of its own (J106).
 */
const signSize = (card: CardText): Size | undefined => vertexSize(card.uml) ?? (card.shape ? undefined : (controlNodeSize(card.uml) ?? (card.uml ? undefined : sysmlNodeSize(card.sysml))))

/**
 * The size a card needs to show all of its text: `CARD` for a card without a description or with
 * a short one, taller for more Markdown, never wider. It is measured in the page, with the
 * classes of the card itself (ObjectNode.vue): keep the two in step. Where nothing can be
 * measured (no page, as in unit tests) it is `CARD`.
 */
export function cardRoom(card: CardText): Size {
  // A sticky note keeps its size; longer text scrolls in it (J69).
  if (card.shape === 'stickyNote') return STICKY_NOTE
  // A pseudostate or a final state (J105) and a control node of an activity (J106) are their sign,
  // small, their name not shown.
  const sign = signSize(card)
  if (sign) return sign
  if (typeof document === 'undefined') return CARD
  if (card.shape !== 'table' && !isUml(card) && !isSysml(card) && !card.description) return CARD
  const probe = probeFor(card, CARD)
  document.body.append(probe.box)
  const needed = probe.box.offsetHeight + probe.air
  probe.box.remove()
  return roomFor(needed)
}

/**
 * Whether all of a card's text shows at a size (J68): no word wider than the card, the name not
 * cut short, the last line whole and the text no taller than the card (than `MAX_CARD_HEIGHT`
 * at most: longer text scrolls). A sticky note's text scrolls in it, so a note fits any size.
 */
export function cardFits(card: CardText, size: Size): boolean {
  if (card.shape === 'stickyNote' || signSize(card) || typeof document === 'undefined') return true
  const probe = probeFor(card, size)
  document.body.append(probe.box)
  const cut = (part: HTMLElement | undefined) =>
    part !== undefined && (part.scrollHeight > part.clientHeight + 1 || part.scrollWidth > part.clientWidth + 1)
  const fits =
    probe.box.scrollWidth <= probe.box.clientWidth + 1 &&
    !cut(probe.name) &&
    !cut(probe.type) &&
    size.height >= Math.min(probe.box.offsetHeight + probe.air, MAX_CARD_HEIGHT)
  probe.box.remove()
  return fits
}

/** A card's text laid out as the card lays it out, at a size, out of sight; to be put in the page. */
interface Probe {
  box: HTMLElement
  /** The room under the text the card keeps besides. */
  air: number
  name: HTMLElement
  /** The last line: the kind and technology. */
  type?: HTMLElement
}

/**
 * Whether a card is drawn as a UML classifier: a classifier with no outline of its own, and no
 * person that is an actor; or as an object (J110), which is laid out as one.
 */
const isUml = (card: CardText): card is CardText & { uml: UmlElement } => drawnAsClassifier(card) || drawnAsObject(card)

/** Whether a card is drawn the SysML way (J140): its keyword, its title, its compartments. */
const isSysml = (card: CardText): card is CardText & { sysml: SysmlElement } => drawnAsSysml(card) && card.sysml?.metaclass !== 'PortUsage'

function probeFor(card: CardText, size: Size): Probe {
  if (card.shape === 'table') return tableProbe(card, size)
  if (isUml(card)) return umlProbe(card, size)
  if (isSysml(card)) return sysmlProbe(card, size)
  if (card.kind === 'code') return codeProbe(card, size)
  const type = cardType({ kind: card.kind, technology: card.technology, external: card.external === true })
  // An icon node's icon stands over the name, in the room its outline keeps (shapes.ts).
  const iconsRoom = card.icons > 0 && card.shape !== 'icon' ? card.icons * 18 + 14 : 0
  const probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  // The card's own box: its width, its padding (px-3 pt-4 pb-2; more where a shape's outline
  // comes in, as ObjectNode.vue keeps it) and its border.
  const inset = card.shape ? boxShape(card.shape, size.width, size.height).inset : undefined
  const padding = inset
    ? `${Math.max(16, inset.top + 6)}px ${Math.max(12, inset.right + 8)}px ${Math.max(8, inset.bottom + 4)}px ${Math.max(12, inset.left + 8)}px`
    : '16px 12px 8px'
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:${size.width}px;padding:${padding};border:1px solid transparent;display:flex;flex-direction:column;align-items:center;text-align:center`
  const body = document.createElement('div')
  body.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:4px;width:100%'
  const nameRow = document.createElement('div')
  nameRow.style.cssText = `width:100%;padding-inline:${iconsRoom}px`
  const name = document.createElement('strong')
  name.className = 'line-clamp-2 block text-[15px] leading-tight font-semibold'
  name.textContent = card.name
  nameRow.append(name)
  body.append(nameRow)
  if (card.description) {
    const text = document.createElement('div')
    text.className = 'card-text w-full text-[11px] leading-snug'
    text.innerHTML = renderMarkdown(card.description)
    body.append(text)
  }
  probe.append(body)
  let line: HTMLElement | undefined
  if (type) {
    line = document.createElement('span')
    line.className = 'w-full truncate font-mono text-[10px] leading-tight'
    line.textContent = type
    probe.append(line)
  }
  // A little air between the text and the last line, as the card has it.
  return { box: probe, air: 6, name, type: line }
}

/** A card of the usual width that is `needed` px high at least: on the grid, within the limits. */
function roomFor(needed: number): Size {
  const height = Math.min(MAX_CARD_HEIGHT, Math.max(CARD.height, Math.ceil(needed / STEP) * STEP))
  return height === CARD.height ? CARD : { width: CARD.width, height }
}

const el = (tag: string, className: string, text?: string) => {
  const made = document.createElement(tag)
  made.className = className
  if (text !== undefined) made.textContent = text
  return made
}

/**
 * The same for a code element, which is laid out as a class box: what it is over its name, the
 * badge and the icons beside the name, under a line its members (`.object-card.is-code` in
 * main.css lays out these classes).
 */
function codeProbe(card: CardText, size: Size): Probe {
  const probe = el('div', 'object-card is-code')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:${size.width}px;border:1px solid transparent;display:flex;flex-direction:column`
  const body = el('div', 'card-body flex w-full flex-col')
  const nameRow = el('div', 'card-name-row w-full')
  nameRow.append(el('span', 'code-badge', 'C'))
  // The language's own icon stands there when no other was picked.
  const icons = Math.max(card.icons, languageIcon(card.technology) ? 1 : 0)
  for (let i = 0; i < icons; i++) nameRow.append(el('span', 'card-icon'))
  const name = el('strong', 'card-name line-clamp-2 block text-[15px] leading-tight font-semibold', card.name)
  nameRow.append(name)
  const text = el('div', 'card-text is-code w-full text-[11px] leading-snug')
  text.innerHTML = renderMarkdown(card.description ?? '')
  body.append(nameRow, text)
  const type = cardType({ kind: card.kind, technology: card.technology, external: card.external === true })
  const line = el('span', 'card-type w-full truncate font-mono text-[10px] leading-tight', type ?? '')
  probe.append(body, line)
  return { box: probe, air: 2, name, type: line }
}

/**
 * The same for a table: its name over a line, a row per column that has a name, its text under
 * them (`.object-card.is-table` in main.css lays out these classes).
 */
function tableProbe(card: CardText, size: Size): Probe {
  const probe = el('div', 'object-card is-table')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:${size.width}px;border:1px solid transparent;display:flex;flex-direction:column`
  const body = el('div', 'card-body flex w-full flex-col')
  const nameRow = el('div', 'card-name-row relative w-full shrink-0')
  const name = el('strong', 'card-name line-clamp-2 block text-[15px] leading-tight font-semibold', card.name)
  nameRow.append(name)
  body.append(nameRow)
  const rows = (card.columns ?? []).filter((column) => column.name.trim() !== '')
  if (rows.length === 0) body.append(el('p', 'card-columns-none', 'No columns yet: double-click to add them'))
  else {
    const list = el('ul', 'card-columns')
    for (const row of rows) list.append(el('li', 'card-column', row.name))
    body.append(list)
  }
  if (card.description?.trim()) {
    const text = el('div', 'card-text w-full text-[11px] leading-snug')
    text.innerHTML = renderMarkdown(card.description)
    body.append(text)
  }
  probe.append(body)
  const type = cardType({ kind: card.kind, technology: card.technology, external: card.external === true })
  let line: HTMLElement | undefined
  if (type) {
    line = el('span', 'card-type w-full truncate font-mono text-[10px] leading-tight', type)
    probe.append(line)
  }
  // To the pixel: four rows fit the usual card, and no row's height is left empty under the last.
  return { box: probe, air: 0, name, type: line }
}

/**
 * The same for a UML classifier (J89): its keywords, its name, a compartment per list of
 * features, its text under them (`.object-card.is-uml` in main.css lays out these classes).
 */
function umlProbe(card: CardText & { uml: UmlElement }, size: Size): Probe {
  const code = card.kind === 'code'
  const probe = el('div', `object-card is-uml${code ? ' is-code' : ''}`)
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:${size.width}px;border:1px solid transparent;display:flex;flex-direction:column`
  const body = el('div', 'card-body flex w-full flex-col')
  const keywords = umlKeywords(card.uml)
  if (keywords.length > 0) body.append(el('p', 'card-uml-keywords', keywords.map((keyword) => `«${keyword}»`).join(' ')))
  const nameRow = el('div', 'card-name-row relative w-full shrink-0')
  if (code) nameRow.append(el('span', 'code-badge', 'C'))
  // An object (J110) is titled `name : Class`, and has its slots for its one compartment.
  const object = isInstance(card.uml.metaclass)
  const name = el('strong', 'card-name line-clamp-2 block text-[15px] leading-tight font-semibold', object ? instanceTitle(card) : card.name)
  nameRow.append(name)
  body.append(nameRow)
  const compartment = (rows: string[]) => {
    const list = el('ul', 'card-compartment')
    for (const row of rows) list.append(el('li', '', row))
    body.append(list)
  }
  const { uml } = card
  if (object) compartment((uml.slots ?? []).map(printSlot))
  else {
    if (uml.metaclass === 'Enumeration' || uml.literals?.length) compartment(uml.literals ?? [])
    compartment((uml.attributes ?? []).map((attribute) => printAttribute(attribute, { marks: false })))
    compartment((uml.operations ?? []).map((operation) => printOperation(operation, { marks: false })))
  }
  // The tagged values of its stereotypes (UML 15/15), when it has any: of an object too.
  if (taggedValueRows(uml).length > 0) compartment(taggedValueRows(uml))
  if (card.description?.trim()) {
    const text = el('div', `card-text w-full text-[11px] leading-snug${code ? ' is-code' : ''}`)
    text.innerHTML = renderMarkdown(card.description)
    body.append(text)
  }
  probe.append(body)
  const type = cardType({ kind: card.kind, technology: card.technology, external: card.external === true })
  let line: HTMLElement | undefined
  if (type) {
    line = el('span', 'card-type w-full truncate font-mono text-[10px] leading-tight', type)
    probe.append(line)
  }
  return { box: probe, air: 2, name, type: line }
}

/**
 * The same for a SysML v2 element (J140): its keyword, its title, a named compartment per list of
 * features that has any, its text under them (`.object-card.is-uml.is-sysml` in main.css).
 */
function sysmlProbe(card: CardText & { sysml: SysmlElement }, size: Size): Probe {
  // A case's subject is the frame around it (SysML 7/10): `.has-subject` gives the frame's room.
  const probe = el('div', `object-card is-uml is-sysml${sysmlSubjectFrame(card.sysml) !== undefined ? ' has-subject' : ''}`)
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:absolute;left:-10000px;top:0;visibility:hidden;pointer-events:none;box-sizing:border-box;width:${size.width}px;border:1px solid transparent;display:flex;flex-direction:column`
  const body = el('div', 'card-body flex w-full flex-col')
  // An actor's stick figure over its keyword (SysML 7/10).
  if (card.sysml.metaclass === 'ActorUsage') {
    const figure = el('div', 'shrink-0')
    figure.style.height = `${STICK_FIGURE.height + 4}px`
    body.append(figure)
  }
  body.append(el('p', 'card-uml-keywords', sysmlKeywordOf(card.sysml)))
  const nameRow = el('div', 'card-name-row relative w-full shrink-0')
  const name = el('strong', 'card-name line-clamp-2 block text-[15px] leading-tight font-semibold', sysmlTitle(card.name, card.sysml))
  nameRow.append(name)
  body.append(nameRow)
  for (const compartment of sysmlCompartmentsOf(card.sysml)) {
    const box = el('div', 'card-compartment is-sysml')
    box.append(el('p', 'compartment-name', compartment.name))
    const list = el('ul', '')
    for (const row of compartment.rows) list.append(el('li', '', row))
    box.append(list)
    body.append(box)
  }
  if (card.description?.trim()) {
    const text = el('div', 'card-text w-full text-[11px] leading-snug')
    text.innerHTML = renderMarkdown(card.description)
    body.append(text)
  }
  probe.append(body)
  const type = cardType({ kind: card.kind, technology: card.technology, external: card.external === true })
  let line: HTMLElement | undefined
  if (type) {
    line = el('span', 'card-type w-full truncate font-mono text-[10px] leading-tight', type)
    probe.append(line)
  }
  return { box: probe, air: 2, name, type: line }
}
