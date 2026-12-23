import {
  canLeaveOff,
  cardSize,
  contextViewOf,
  contextable,
  deployedIn,
  findViewInside,
  inlineMessageLines,
  isControlNode,
  isDeploymentNode,
  isPort,
  isStickyNote,
  linkedFrom,
  nestedCards,
  ownOf,
  portSide,
  sysmlSign,
  tagsOf,
} from '@drillgram/model'
import type { BorderSide, BoxShape, ElementKind, FillColour, LineColour, ModelObject, Point, SvgDrawing, SysmlElement, TableColumn, TagGroup, UmlElement, Workspace } from '@drillgram/model'
import { languageIcon } from '../components/canvas/codeLanguages'
import { tagColour } from './reader'

/** What a card says and offers (#112): a model object as a view shows it. */
export type CardData = {
  name: string
  kind: ElementKind
  description?: string
  technology?: string
  external: boolean
  /** Its outline, when it is not a plain rectangle. */
  shape?: BoxShape
  /** The columns of a table, in their order. */
  columns?: TableColumn[]
  /** Whether it has a next level to drill down into. */
  opens: boolean
  /** Whether it has a System Context view to open, or can have one made (J95): a box on the Overview. */
  context?: boolean
  /** It has containers (J177): a software system with them can be compared with a Docker Compose file (J100). */
  containers?: boolean
  /** How many boxes are inside it, in its frame: its magnifier is green and marked then. */
  parts: number
  /** Names of the icons on the card's corner, in their order. */
  icons: string[]
  /** The name of the card a sticky note is stuck on, which it goes along with. */
  stuckOn?: string
  /** A UML port stuck on its box (J109): the side of the box's border it stands on, which its name and interfaces face away from. */
  portSide?: BorderSide
  /** An inline interaction of an interaction overview (J116): its interaction's messages, a line each ("Shop → Customer: refund()"). */
  inlineMessages?: string[]
  /** The colour the card is filled with; none: the theme's card (a sticky note: yellow). */
  fill?: FillColour
  /** A deployment node's instance count, without the "x" (J84). */
  instances?: string
  /** What runs inside a deployment node (J83): the names of its nodes and of what is deployed in it, drawn nested on its card. */
  inside?: string[]
  /** A container on an interconnection view (SysML 4/10): parts of it stand in its card, over it. */
  holds?: boolean
  /** What it is in UML (J89): drawn as UML draws a classifier, with its compartments. */
  uml?: UmlElement
  /** What it is in SysML v2 (J140): a definition with square corners, a usage with rounded ones, its compartments. */
  sysml?: SysmlElement
  /** Under a perspective (J12): its tag of the perspective's group, as a badge in that tag's colour. */
  perspective?: { group: string; tag: string; colour: LineColour }
  /** The diagram brings it by itself, or it is a part on an added view: it can be left off the view (J94). */
  leavable?: boolean
  /** Gathered from other workspaces (J99): their names, "Payments team and Core team". */
  linkedFrom?: string
  /** Kept as drawn (J181): its figures, which the card shows, marked, with the button that converts it. */
  svg?: SvgDrawing
  /** Its text was written in a drawing (J180): far out, it shows small, as the drawing does, and never waits. */
  drawnText?: true
}

/** A card a view shows: where it stands, how big it is, over what, and what it says. */
export interface ViewCard {
  id: string
  position: Point
  width: number
  height: number
  /** Stands where a sequence puts it (J97): not dragged. */
  draggable?: false
  /** Over the other cards: a sticky note or a port (1001), a part in its owner's card (its depth). */
  zIndex?: number
  /** Kept as drawn (J181). */
  drawn?: true
  data: CardData
}

/** What the reader chose that changes which cards are drawn and what they say. */
export interface CardsReader {
  /** The boxes the reader's tags leave out (`hiddenOf`). */
  hidden: ReadonlySet<string>
  /** Sticky notes hidden (J69). */
  notesHidden: boolean
  /** The group of tags of the perspective the reader looks through (J12). */
  perspective?: TagGroup
}

/** Where a layout of the view puts cards: a flow as a sequence (J97), a sequence diagram (J107), a timing diagram (J115). */
export interface LaidCards {
  sequence?: Readonly<Record<string, Point>>
  interaction?: Readonly<Record<string, Point>>
  timing?: Readonly<Record<string, Point>>
}

/** The names of a box's icons, in their order: its own, or its language's where it is code and has none (J46). */
export const iconsOfBox = ({ icons, kind, technology }: Pick<ModelObject, 'icons' | 'kind' | 'technology'>): string[] => icons ?? (kind === 'code' ? [languageIcon(technology)].filter((icon) => icon !== undefined) : [])

/**
 * The cards the view `viewId` of `ws` shows, `ws` with that view opened, the containers first so
 * that what is in them is drawn over them. `locked`: the workspace is locked (J66), and only a
 * System Context view there is opens.
 */
export function cardsOfView(ws: Workspace, viewId: string, reader: CardsReader, laid: LaidCards, locked: boolean): ViewCard[] {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) throw new Error(`cardsOfView: no view ${viewId}`)
  const names = new Map(ws.model.objects.map((object) => [object.id, object.name]))
  const parts = new Map<string | undefined, number>()
  // A port stands on its box's border, not inside it: a box with ports alone has nothing inside to open (J153).
  for (const object of ws.model.objects) if (!isPort(object)) parts.set(object.parent, (parts.get(object.parent) ?? 0) + 1)
  // The systems with containers: they offer to be compared with a Compose file, which holds containers (J177).
  const withContainers = new Set(ws.model.objects.filter((object) => object.kind === 'container').map((object) => object.parent))
  // A sticky note stuck on a card has a pin (J69); a port stuck on its box (J109) its side instead.
  const stuckOn = (object: ModelObject) => {
    const on = ownOf(view.attached, object.id)
    return on === undefined || isPort(object) ? undefined : names.get(on)
  }
  const sideOf = (object: ModelObject) => {
    const on = ownOf(view.attached, object.id)
    if (on === undefined || !isPort(object) || !Object.hasOwn(view.positions, on)) return undefined
    return portSide({ ...view.positions[on]!, ...cardSize(view, on) }, { ...view.positions[object.id]!, ...cardSize(view, object.id) })
  }
  // What runs inside a deployment node (J83), as its card draws it nested: its own nodes and what is
  // deployed in it, in the order they stand on its diagram, row by row.
  const inside = new Map<string, string[]>()
  for (const node of ws.model.objects) {
    if (!isDeploymentNode(node) || !Object.hasOwn(view.positions, node.id)) continue
    const inner = findViewInside(ws, node.id)
    const held = ws.model.objects.filter((o) => (o.parent === node.id && !isStickyNote(o) && !isPort(o)) || deployedIn(ws, node.id, o.id))
    const at = (id: string) => ownOf(inner?.positions, id) ?? { x: Infinity, y: Infinity }
    if (held.length > 0) inside.set(node.id, held.sort((a, b) => at(a.id).y - at(b.id).y || at(a.id).x - at(b.id).x).map((o) => o.name))
  }
  // A part in its owner's card on an interconnection view (SysML 4/10): over it, the deeper the higher.
  const nesting = nestedCards(ws, view)
  const depthOf = (id: string) => {
    let depth = 0
    for (let at = nesting.get(id); at !== undefined && depth <= nesting.size; at = nesting.get(at)) depth++
    return depth
  }
  const holders = new Set(nesting.values())
  // A perspective (J12) puts the box's tag of its group on the card.
  const group = reader.perspective
  const badgeOf = (objectId: string) => {
    const tag = group && tagsOf(ws, objectId).find((each) => each.group.id === group.id)?.tag
    return group && tag ? { group: group.name, tag: tag.name, colour: tagColour(group, tag.id) } : undefined
  }
  // An inline interaction (J116): its messages, a line each, by the names of the lifelines' boxes.
  const inlineLinesOf = (interaction: string | undefined) => inlineMessageLines(interaction === undefined ? undefined : ownOf(ws.interactions, interaction), (id: string) => names.get(id) ?? id)
  return ws.model.objects
    .filter((object) => Object.hasOwn(view.positions, object.id) && !(reader.notesHidden && isStickyNote(object)) && !reader.hidden.has(object.id))
    .map(
      (object): ViewCard => ({
        id: object.id,
        // As a sequence diagram (J97) the cards stand where the sequence puts them, and stay there;
        // a lifeline's head (J107) where its column is, dragged only to another column.
        position: { ...(ownOf(laid.sequence, object.id) ?? ownOf(laid.interaction, object.id) ?? ownOf(laid.timing, object.id) ?? view.positions[object.id]!) },
        ...(ownOf(laid.sequence, object.id) && { draggable: false as const }),
        // Most cards are CARD; one that "Arrange" made larger for its connections has its own.
        ...cardSize(view, object.id),
        // A sticky note lies over the cards; a port over its box's border (J109).
        ...((isStickyNote(object) || isPort(object)) && { zIndex: 1001 }),
        ...(!isStickyNote(object) && !isPort(object) && nesting.has(object.id) && { zIndex: depthOf(object.id) }),
        ...(object.svg && { drawn: true as const }),
        data: {
          name: object.name,
          kind: object.kind,
          description: object.description,
          technology: object.technology,
          ...(object.instances && { instances: object.instances }),
          ...(inside.has(object.id) && { inside: inside.get(object.id) }),
          ...(holders.has(object.id) && { holds: true }),
          external: object.external === true,
          shape: object.shape,
          columns: object.columns,
          ...(object.uml && { uml: object.uml }),
          ...(object.sysml && { sysml: object.sysml }),
          // A sticky note is a note, not a box with an inside (J69).
          // A control node of a UML activity (J106), or of SysML (SysML 6/10), has nothing inside it to open.
          // A port (J109) neither: it is a point of its box's border.
          // A person (owner's call, 2026-12-04) neither: someone, not a thing with parts; one that has
          // parts already, from before, still opens to them.
          opens: !isStickyNote(object) && !isControlNode(object.uml?.metaclass) && !(object.uml === undefined && sysmlSign(object.sysml?.metaclass) !== undefined) && !isPort(object) && (object.kind !== 'person' || parts.has(object.id)),
          // A box on the Overview has a System Context view (J95); locked, only one there is opens.
          context: contextable(object) && (!locked || contextViewOf(ws, object.id) !== undefined),
          ...(withContainers.has(object.id) && { containers: true }),
          parts: parts.get(object.id) ?? 0,
          icons: iconsOfBox(object),
          stuckOn: stuckOn(object),
          ...(sideOf(object) && { portSide: sideOf(object) }),
          ...(object.uml?.metaclass === 'Interaction' && { inlineMessages: inlineLinesOf(object.uml.interaction) }),
          ...(object.fill && { fill: object.fill }),
          ...(group && { perspective: badgeOf(object.id) }),
          // A card the diagram brings by itself can be left off the view (J94).
          leavable: canLeaveOff(ws, viewId, object.id),
          // Gathered from other workspaces (J99): where it came from.
          ...(object.sources && { linkedFrom: linkedFrom(object) }),
          ...(object.svg && { svg: object.svg }),
          // Its text a drawing's (J180): far out, shown small as the drawing shows it.
          ...(object.drawnText && { drawnText: true as const }),
        },
      }),
    )
    // The containers first, so the picture draws what is in them over them.
    .sort((a, b) => (nesting.size === 0 ? 0 : depthOf(a.id) - depthOf(b.id)))
}
