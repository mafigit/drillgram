// How the web looks at a diagram, as a small model of its own (#119): the camera and the selection
// as DiagramEditor.vue, CanvasControls.vue and Vue Flow keep them, worked out with the reference's
// functions. It is told what `session_shown` says of the workspace (session.spec.ts compares that)
// and says how the open view is to be looked at.
import { breadcrumb, cardSize, cardsWithin, decisionCounts, groupable, interactionNotation, isCommunicationView, isPort, isStickyNote, openView, stepEnds, stickyNotes } from '@drillgram/model'
import type { ModelObject, Workspace, WorkspaceEvent } from '@drillgram/model'
import { apart, inSight, onCanvas, viewShowing } from '../../../../apps/web/src/components/canvas/camera'
import { triedOn } from '../../../../apps/web/src/lib/tried'
import { newCardPlace } from '../../../../apps/web/src/components/canvas/cardPlace'
import { resizedCard, takesSize } from '../../../../apps/web/src/components/canvas/cardResize'
import type { Fits } from '../../../../apps/web/src/components/canvas/cardResize'
import { deletionOf, deletionTitle, removalOf } from '../../../../apps/web/src/components/canvas/deletion'
import { SAID } from '../../../../apps/web/src/components/canvas/fit'
import type { FitRoom } from '../../../../apps/web/src/components/canvas/fit'
import { namedFrame } from '../../../../apps/web/src/components/canvas/frameNames'
import type { Measure } from '../../../../apps/web/src/components/canvas/frameNames'
import { keyPressed } from '../../../../apps/web/src/components/canvas/keys'
import { labelBoxesOf } from '../../../../apps/web/src/components/canvas/labelBoxes'
import { focusOf, leavingWith, movingWith } from '../../../../apps/web/src/components/canvas/selectionFocus'
import { frameLinesOf } from '../../../../apps/web/src/scene/frameLines'
import { boundaryOf, enclosureOf, groupFramesOf } from '../../../../apps/web/src/scene/frames'
import { perspectiveFadedOf } from '../../../../apps/web/src/scene/key'
import { boxesOf, cardsOnFrame, viewPartsOf } from '../../../../apps/web/src/scene/scene'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { connectTargets, lineDrawn } from '../../../../apps/web/src/session/connect'
import { draggedCards, droppedCards, linedUp, notesAlong, resizing, sameSizes } from '../../../../apps/web/src/session/drag'
import type { Held } from '../../../../apps/web/src/session/drag'
import type { LandingContext } from '../../../../apps/web/src/session/landing'
import type { LayoutEngine } from '../../../layout/js/index'
import type { Camera, CanvasBox, CanvasPoint, CanvasSelection, CanvasSize, CardResized, CardsDropped, CardsHeld, ConnectTarget, Finger, KeyAnswered, KeyOpen, KeyWhere, LineDropped, LineHeld, LookStep, PressedKey, ResizeGrip, SameSizes, SeenAsked, SeenPlace, SelectionActs, SelectionDelete, SessionLook, SessionRoom, SessionShown } from '../index'
import type { Flowing } from './canvasWorld'
import type { RouteGiven } from './coreMeasure'
import { Dragger, Handle, LineHand, paneOf } from './inputWorld'
import type { Pane } from './inputWorld'

type Shown = Pick<SessionShown, 'workspace' | 'view' | 'hidden' | 'notesHidden' | 'locked' | 'lens'>
type LabelSize = (text: string) => { width: number; height: number }

/** The open view as its reader sees it, by the reference. */
export function partsOf(shown: Shown, labelSize: LabelSize, routes: Record<string, RouteGiven> = {}) {
  const { workspace, view, hidden, notesHidden, locked, lens } = shown
  const input: SceneInput = {
    reader: { hidden: new Set(hidden), notesHidden, perspective: workspace.tags?.find((group) => group.id === lens.perspective) },
    labelSize,
    routes: new Map(Object.entries(routes)),
    frameRoutes: new Map(),
    decisions: decisionCounts(workspace),
    iconTitle: (name) => name,
    locked,
  }
  const parts = viewPartsOf(workspace, view, input)
  const boxes = parts.cards.map(({ position, width, height }) => ({ ...position, width, height }))
  const frame = parts.frame && { x: parts.frame.x, y: parts.frame.y, width: parts.frame.width, height: parts.frame.height }
  const frames: CanvasBox[] = [...parts.groups, ...(parts.enclosure ? [parts.enclosure] : []), ...(frame ? [frame] : [])].map(({ x, y, width, height }) => ({ x, y, width, height }))
  const labels = labelBoxesOf({ ...parts, frameLines: parts.frameLines, routes: input.routes, labelSize })
  return { ...parts, boxes, frame, frames, labels, reader: input.reader }
}
type Parts = ReturnType<typeof partsOf>

const drawnAtOwnSize = ({ view, interaction, timing, sequence }: Parts) => Boolean(view.flow || isCommunicationView(view) || interaction || timing || sequence)

/** `fit` of CanvasControls.vue. */
export function fitOf(parts: Parts, canvas: CanvasSize, room: SessionRoom, nameWidth: Measure) {
  const first = parts.cards.map(({ data }) => (data.kind === 'person' && !data.uml) || (data.opens === true && (data.parts ?? 0) > 0))
  const names = parts.groups.map((group) => namedFrame(group, { name: group.name, type: group.type, icon: group.style?.icon !== undefined }, nameWidth))
  const all: FitRoom = { said: SAID, ...room, framed: false, top: interactionNotation(parts.view) === 'umlSequence', focus: parts.boxes.filter((_, at) => first[at]), frames: parts.frames, names }
  return viewShowing({ cards: parts.boxes, canvas, room: all, frames: parts.frames, labels: parts.labels, drawnAt: () => drawnAtOwnSize(parts) })
}

const EMPTY: CanvasSelection = { cards: [] }

export class LookModel {
  private view: string
  private camera: Camera = { x: 0, y: 0, zoom: 1 }
  private placed = false
  private readonly left = new Map<string, Camera>()
  private selection: CanvasSelection = EMPTY
  private whole: boolean | undefined
  routes: Record<string, RouteGiven> = {}
  /** The fingers on the canvas, and the canvas they are on. */
  fingers: readonly Finger[] = []
  private pane: Pane | undefined
  /** The view's parts, and of what: every question asks for them, and few change anything. */
  private known: { shown: Shown; routes: Record<string, RouteGiven>; parts: Parts } | undefined

  constructor(
    private shown: Shown,
    private readonly labelSize: LabelSize,
    private readonly nameWidth: Measure,
    private readonly flow: Flowing,
    private readonly engine?: LayoutEngine,
  ) {
    this.view = shown.view
  }

  parts(): Parts {
    const { shown, routes } = this
    if (this.known?.shown !== shown || this.known.routes !== routes) this.known = { shown, routes, parts: partsOf(shown, this.labelSize, routes) }
    return this.known.parts
  }

  say(): SessionLook {
    const answer = { camera: this.placed ? this.camera : null, left: this.left.get(this.view) ?? null, selection: this.selection, ...(this.whole !== undefined && { whole: this.whole }) }
    this.whole = undefined
    return answer
  }

  /** The workspace changed, the lens did, another view opened. */
  settle(shown: Shown): void {
    this.shown = shown
    if (shown.view !== this.view) {
      // `watch(viewId, …)` of DiagramEditor.vue lets a line and an item go; CanvasControls.vue fits what opens.
      if (this.placed) this.left.set(this.view, this.camera)
      this.view = shown.view
      this.placed = false
      // What the fingers held was the view before: they let go of it.
      this.pane?.close()
      this.pane = undefined
      if (this.selection.cards.length === 0) this.selection = EMPTY
    }
    const { cards, line, frameLine, item } = this.selection
    const parts = this.parts()
    // `rebuildNodes`: what was selected stays so while it is drawn, in the order of the cards.
    if (cards.length > 0) this.selectCards(cards)
    else if (line !== undefined && !parts.lines.some((one) => one.id === line)) this.selection = EMPTY
    else if (frameLine !== undefined && !parts.frameLines.some((one) => one.key === frameLine)) this.selection = EMPTY
    else if (item && !this.hasItem(parts, item)) this.selection = EMPTY
  }

  private hasItem({ interaction, timing }: Parts, { type, id }: NonNullable<CanvasSelection['item']>): boolean {
    const has = (all: readonly { id: string }[] | undefined) => all?.some((one) => one.id === id) === true
    if (type === 'message') return has(interaction?.messages) || has(timing?.messages)
    if (type === 'fragment') return has(interaction?.fragments)
    if (type === 'constraint') return has(timing?.constraints)
    return timing?.bands.some((band) => has(band.changes)) === true
  }

  private selectCards(ids: readonly string[]): void {
    this.selection = { cards: this.parts().cards.map((card) => card.id).filter((id) => ids.includes(id)) }
  }

  private move(camera: Camera): void {
    this.camera = { x: camera.x, y: camera.y, zoom: camera.zoom }
    this.placed = true
  }

  private allInSight(parts: Parts, canvas: CanvasSize, corner: CanvasSize | null): boolean {
    return [...parts.boxes, ...parts.frames].every((box) => inSight(box, this.camera, canvas, corner))
  }

  private corner(parts: Parts, canvas: CanvasSize, room: SessionRoom): CanvasSize | null {
    return room.corner ?? (room.minimap && !this.allInSight(parts, canvas, null) ? room.minimap : null)
  }

  private fit(parts: Parts, canvas: CanvasSize, room: SessionRoom): void {
    const view = fitOf(parts, canvas, room, this.nameWidth)
    this.move(view)
    this.whole = view.whole || this.allInSight(parts, canvas, this.corner(parts, canvas, room))
  }

  /** `setCenter` of Vue Flow, at the zoom there is. */
  private centre(box: CanvasBox, canvas: CanvasSize): void {
    const { zoom } = this.camera
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
    this.move({ x: canvas.width / 2 - x * zoom, y: canvas.height / 2 - y * zoom, zoom })
  }

  step(step: LookStep): void {
    const parts = this.parts()
    const boxOf = (id: string) => parts.boxes[parts.cards.findIndex((card) => card.id === id)]
    const selected = this.selection.cards
    switch (step.do) {
      case 'camera':
        return this.move(step.camera)
      case 'zoom':
        return this.move(this.flow.zoomed(this.camera, step.canvas, { min: step.narrow ? 0.1 : 0.2, max: 2 }, step))
      case 'pan':
        return this.move({ x: this.camera.x + step.by.x, y: this.camera.y + step.by.y, zoom: this.camera.zoom })
      case 'wheel': {
        const pane = paneOf(this.flow, this.camera, step.canvas, { min: step.narrow ? 0.1 : 0.2, max: 2 }, step.turn.zoomKey)
        const after = pane.wheel(step.turn, step.canvas)
        pane.close()
        return this.move(after)
      }
      case 'touch': {
        const limits = { min: step.narrow ? 0.1 : 0.2, max: 2 }
        this.pane ??= paneOf(this.flow, this.camera, { width: 1000, height: 800 }, limits)
        this.pane.set(this.camera, limits)
        this.fingers = step.fingers
        return this.move(this.pane.touch(step.what, step.fingers))
      }
      case 'minimap': {
        const pane = paneOf(this.flow, this.camera, step.canvas, { min: 0.1, max: 2 })
        const [after] = pane.dragMinimap(parts.boxes, step.map, step.canvas, [step.by])
        pane.close()
        return this.move(after!)
      }
      case 'mark': {
        const { canvas, mark } = step
        return this.move({ x: canvas.width / 2 - mark.x * mark.zoom, y: canvas.height / 2 - mark.y * mark.zoom, zoom: mark.zoom })
      }
      case 'fit':
        return this.fit(parts, step.canvas, step.room ?? {})
      case 'centre': {
        const box = boxOf(step.card)
        return box && this.centre(box, step.canvas)
      }
      case 'reveal': {
        // `watch(() => props.reveal, …)` of CanvasControls.vue.
        const { canvas, room = {}, panels = [], title } = step
        const box = boxOf(step.card)
        if (!box) return
        const seen = () => {
          const corner = this.corner(parts, canvas, room)
          const on = onCanvas(box, this.camera)
          return inSight(box, this.camera, canvas, corner) && panels.every((panel) => apart(on, panel)) && (!parts.frame || inSight(parts.frame, this.camera, canvas, corner))
        }
        const allClear = () => !title || parts.boxes.every((one) => apart(onCanvas(one, this.camera), title))
        if (step.whole ? this.allInSight(parts, canvas, this.corner(parts, canvas, room)) && allClear() : seen()) return
        this.fit(parts, canvas, room)
        if (!step.whole && !step.fitted && !seen()) {
          this.centre(box, canvas)
          this.whole = false
        }
        return
      }
      case 'near': {
        const nodes = parts.boxes.filter((_, at) => step.cards.includes(parts.cards[at]!.id)).map((b, i) => ({ id: `${i}`, position: { x: b.x, y: b.y }, width: b.width, height: b.height }))
        if (nodes.length === 0) return
        const { system } = this.flow
        return this.move(system.getViewportForBounds(system.getNodesBounds(nodes), step.canvas.width, step.canvas.height, step.narrow ? 0.1 : 0.2, step.most ?? 1, { top: '56px', bottom: `${step.bottom}px`, left: '24px', right: '24px' }))
      }
      case 'select':
        return this.selectCards(step.cards)
      case 'add':
        return step.cards.some(boxOf) ? this.selectCards([...selected, ...step.cards]) : undefined
      case 'press':
        if (!boxOf(step.card)) return
        if (!selected.includes(step.card)) return this.selectCards(step.several ? [...selected, step.card] : [step.card])
        return step.several ? this.selectCards(selected.filter((id) => id !== step.card)) : undefined
      case 'band': {
        const nodes = new Map(parts.cards.map((card, at) => [card.id, { id: card.id, measured: { width: card.width, height: card.height }, internals: { positionAbsolute: parts.boxes[at]!, handleBounds: {} } }]))
        return this.selectCards(this.flow.system.getNodesInside(nodes, step.band, [this.camera.x, this.camera.y, this.camera.zoom], false, true).map((node) => node.id))
      }
      case 'group': {
        const groups = parts.view.groups ?? []
        if (!groups.some((group) => group.id === step.group)) return
        return this.selectCards([...(step.besides ? selected : []), ...cardsWithin(groups, step.group)])
      }
      case 'line':
        if (parts.lines.some((line) => line.id === step.line)) this.selection = { cards: [], line: step.line }
        return
      case 'frameLine':
        if (parts.frameLines.some((line) => line.key === step.line)) this.selection = { cards: [], frameLine: step.line }
        return
      case 'item':
        if (this.hasItem(parts, step.item)) this.selection = { cards: [], item: step.item }
        return
      case 'clear':
        this.selection = EMPTY
    }
  }

  /** `faded` and what a perspective fades (DiagramEditor.vue, provided as CANVAS_FADED). */
  focus(played?: number) {
    const parts = this.parts()
    const step = played === undefined ? undefined : parts.view.flow?.steps[played]
    const ends = step && stepEnds(this.shown.workspace, step)
    const focus = focusOf({ cards: parts.cards.map((card) => card.id), selected: this.selection.cards, lines: parts.lines, attached: parts.view.attached, played: ends && { id: `flow ${ends.from} ${ends.to}`, ...ends } })
    return { cards: new Set([...focus.cards, ...perspectiveFadedOf(parts.cards, parts.reader.perspective)]), edges: focus.edges, flowing: focus.flowing }
  }

  /** What "Group", "Leave off this view", a drag and the handles are applied to. */
  acts(on?: string): SelectionActs {
    const parts = this.parts()
    const { cards } = this.selection
    const { workspace, view, locked } = this.shown
    const grouped = cards.some((id) => parts.view.groups?.some((group) => group.members.includes(id)) === true)
    if (locked) return { group: [], grouped, leaveOff: [], move: [], resize: [] }
    const acted = parts.cards.map((card) => ({ id: card.id, selected: cards.includes(card.id), leavable: card.data.leavable, ...(card.draggable === false && { draggable: false }) }))
    const card = acted.find((one) => one.id === (on ?? cards[0]))
    const group = groupable(workspace, view, cards)
    // `groupTitle` of DiagramEditor.vue, where "Group" takes none, without its keys.
    const notes = stickyNotes(workspace)
    const why =
      cards.length === 0
        ? 'Select the cards to put in a frame first'
        : cards.every((id) => notes.has(id))
          ? 'A sticky note stands in no frame.'
          : 'Cards outside the frame are grouped on a diagram they are on, not here.'
    return {
      group,
      grouped,
      leaveOff: card?.leavable ? leavingWith(acted, card.id) : [],
      move: card ? movingWith(acted, card.id) : [],
      resize: cards.filter((id) => !isPort(workspace.model.objects.find((object) => object.id === id))),
      ...(group.length === 0 && { noGroup: why }),
    }
  }

  /** `removeSelected`, `deleteSelection` and, of what is left once cards were left off, `confirmLeaveOff`. */
  deletion(given?: readonly string[], left = false): SelectionDelete | null {
    const { workspace, view, locked } = this.shown
    const { item, line } = this.selection
    if (locked) return null
    if (!given && item) return { do: 'item', item }
    const there = this.parts().cards.map((card) => card.id)
    const cards = (given ?? this.selection.cards).filter((id) => there.includes(id))
    if (cards.length > 0) return left ? removalOf(workspace, view, cards) : deletionOf(workspace, view, cards)
    return !given && workspace.model.connections.some((c) => c.id === line) ? { do: 'line', line: line! } : null
  }

  /** `deleteTitle` of DiagramEditor.vue. */
  deletionTitle(): string {
    const { workspace } = this.shown
    return deletionTitle(workspace, this.selection.cards, workspace.model.connections.find((c) => c.id === this.selection.line))
  }

  private object(id: string): ModelObject | undefined {
    return this.shown.workspace.model.objects.find((object) => object.id === id)
  }

  private opened() {
    const { workspace, view } = this.shown
    return { workspace, view: workspace.views.find((one) => one.id === view)! }
  }

  /** A card that shows handles when it is selected, and its box as it is drawn. */
  private resizable(id: string): CanvasBox | undefined {
    if (this.shown.locked || isPort(this.object(id))) return undefined
    const parts = this.parts()
    return parts.boxes[parts.cards.findIndex((card) => card.id === id)]
  }

  /** A handle of the card held. */
  hold(id: string, grip: ResizeGrip, from: CanvasPoint, fits: Fits): Handle | null {
    const was = this.resizable(id)
    const object = this.object(id)
    if (!was || !object) return null
    return new Handle(this.flow, was, grip, from, (now, to) => takesSize({ ...object, icons: object.icons?.length ?? 0 }, now, to, fits))
  }

  /** `resizeCardTo` of DiagramEditor.vue: what it says, and the change it makes. */
  resize(id: string, box: CanvasBox, fits: Fits): { said: CardResized | null; event?: WorkspaceEvent } {
    if (!this.resizable(id)) return { said: null }
    const opened = this.opened()
    const { event, refused } = resizedCard(opened, id, box, fits, (one, on) => triedOn(opened.workspace, one, on))
    const { x, y } = opened.view.positions[id]!
    const was = { x, y, ...cardSize(opened.view, id) }
    const lies = event?.type === 'cardResized' ? { ...was, ...event.to, ...event.size } : was
    return { said: { box: lies, resized: event !== undefined, ...(refused !== undefined && { refused }) }, ...(event && { event }) }
  }

  /** `resizingCard` of DiagramEditor.vue, a step after one that `changed` so much, and the marks it shows. */
  sameSizes(id: string, box: CanvasBox, changed?: SameSizes['changed']): SameSizes | null {
    if (!this.resizable(id)) return null
    const now = resizing(this.opened().view, id, box, changed && { id, box, ...changed })
    return { changed: { width: now.width, height: now.height }, sizes: sameSizes(this.opened(), now) }
  }

  /** The cards a pointer takes by this one, held by Vue Flow; none where the card stays put. */
  grab(id: string, from: CanvasPoint): Dragger | null {
    const parts = this.parts()
    const card = parts.cards.find((one) => one.id === id)
    if (this.shown.locked || !card || card.draggable === false) return null
    return new Dragger(this.flow, parts.cards.map((one, at) => ({ id: one.id, box: parts.boxes[at]!, selected: this.selection.cards.includes(one.id), ...(one.draggable === false && { draggable: false }) })), id, from)
  }

  /** The cards Shift and an arrow key move by so much (`moveByKey` of DiagramEditor.vue). */
  stepped(id: string, by: CanvasPoint): Held[] | null {
    const parts = this.parts()
    const moving = this.acts(id).move
    return moving.length === 0 ? null : parts.cards.flatMap((card, at) => (moving.includes(card.id) ? [{ id: card.id, at: { x: parts.boxes[at]!.x + by.x, y: parts.boxes[at]!.y + by.y } }] : []))
  }

  /** The editor while cards are held: `nodes` with them and what goes along, the frames around them, what a drag works from. */
  private holding(held: readonly Held[], along: ReadonlyMap<string, CanvasPoint>) {
    const { workspace, view: id } = this.shown
    const parts = this.parts()
    const opened = this.opened()
    const places = new Map([...held.map((card) => [card.id, card.at] as const), ...along])
    const cards = parts.cards.map((card) => ({ ...card, position: places.get(card.id) ?? card.position }))
    const routes = new Map(Object.entries(this.routes))
    const boundary = boundaryOf(workspace, id, boxesOf(cards), parts.lines, routes, this.labelSize, parts.sequence)
    const enclosure = enclosureOf(workspace, id, boundary, boxesOf(cards))
    // `framePortPlaces`: the ports of the opened box go with its frame, but for those held.
    const placed = cardsOnFrame(workspace, id, cards, boundary, parts.sequence !== undefined).map((card) => ({ ...card, position: places.get(card.id) ?? card.position }))
    const groups = groupFramesOf(opened.view, Object.fromEntries(boxesOf(placed)), stickyNotes(workspace))
    const ctx: LandingContext = { opened, lines: parts.lines, frameLines: frameLinesOf(workspace, id, cards, parts.lines), boundary, enclosure, labelSize: this.labelSize, engine: this.engine }
    return { parts, ctx, boxes: boxesOf(placed), groups }
  }

  /** What goes along: nothing with a lifeline while it is dragged (`onNodeDrag`). */
  private along(held: readonly Held[], lead: string): Map<string, CanvasPoint> {
    const lifeline = ['umlSequence', 'umlTiming'].includes(interactionNotation(this.opened().view) ?? '') && !isStickyNote(this.object(lead))
    return lifeline ? new Map() : notesAlong(this.opened().view, held)
  }

  /** `onNodeDrag` of DiagramEditor.vue, and the marks and frames it shows. */
  drag(lead: string, held: readonly Held[]): CardsHeld {
    const along = this.along(held, lead)
    const { ctx, groups } = this.holding(held, along)
    const shown = draggedCards(ctx, lead, held)
    const box = ({ x, y, width, height }: CanvasBox) => ({ x, y, width, height })
    return {
      cards: [...held.map(({ id, at }) => ({ card: id, at })), ...[...along].map(([card, at]) => ({ card, at }))],
      ...(shown?.one && { lands: shown.one.place }),
      ...(shown?.over !== undefined && { over: shown.over }),
      ...linedUp(ctx.opened.view, shown?.one ? [shown.one] : (shown?.several ?? [])),
      frames: { ...(ctx.boundary && { frame: box(ctx.boundary) }), ...(ctx.enclosure && { enclosing: box(ctx.enclosure) }), groups: groups.map((group) => ({ group: group.id, box: box(group) })) },
    }
  }

  /**
   * `onNodeDragStop`: what it says and the change it makes. `kept`: the workspace after that change.
   * `lead`: none for a step of the keyboard, whose cards are shown where they were until then.
   */
  drop(held: readonly Held[], lead: string | undefined, kept: (event: WorkspaceEvent) => Workspace | undefined): { said: CardsDropped; event?: WorkspaceEvent } {
    const { ctx, parts, boxes } = this.holding(held, lead === undefined ? notesAlong(this.opened().view, held) : this.along(held, lead))
    const { event, refused } = droppedCards(ctx, held, { interaction: parts.interaction, timing: parts.timing })
    const after = event && kept(event)
    const lie = after ? partsOf({ ...this.shown, workspace: openView(after, this.shown.view) }, this.labelSize, this.routes) : parts
    const from = lead === undefined ? boxesOf(parts.cards) : boxes
    const glides = lie.cards.flatMap(({ id, position: { x, y } }) => {
      const was = from.get(id)
      return was && (was.x !== x || was.y !== y) ? [{ card: id, from: { x: was.x, y: was.y }, to: { x, y } }] : []
    })
    return { said: { moved: after !== undefined, ...(refused !== undefined && { refused }), glides }, ...(event && { event }) }
  }

  /** A card's handle with the mouse on it: none on a diagram that is locked. */
  lineFrom(id: string): LineHand | null {
    const { cards, boxes } = this.parts()
    if (this.shown.locked || !cards.some((card) => card.id === id)) return null
    return new LineHand(this.flow, cards.map((card, at) => ({ id: card.id, box: boxes[at]!, over: (card.zIndex ?? 0) > 1000 })), id)
  }

  /** What is shown of a line with the hand at a point. */
  lineTo(card: string, hand: LineHand, at: CanvasPoint): LineHeld {
    const { to, over } = hand.to(at)
    const { boxes, cards } = this.parts()
    const { x, y, width, height } = boxes[cards.findIndex((one) => one.id === card)]!
    const shown = { from: { x: x + width, y: y + height / 2 }, to, left: hand.left }
    if (over === undefined) return shown
    const { event, step, message, refused } = lineDrawn(this.opened(), card, over)
    const makes = event ? 'line' : step ? 'step' : message && 'message'
    return { ...shown, over, ...(makes && { makes }), ...(refused !== undefined && { refused }) }
  }

  /** `onConnect` of DiagramEditor.vue. */
  lineMade(made: { source: string; target: string } | undefined): LineDropped {
    return made ? lineDrawn(this.opened(), made.source, made.target) : {}
  }

  /** What "Connect to…" of a card's menu lists (cardMenu.ts has it where the diagram is not locked, but for a note). */
  connectTargets(id: string): ConnectTarget[] | null {
    const { cards } = this.parts()
    if (this.shown.locked || !cards.some((card) => card.id === id) || isStickyNote(this.object(id))) return null
    return connectTargets(cards, id)
  }

  /** `placeSeen` of DiagramEditor.vue; without a camera no canvas is looked at. */
  placeNew(event: WorkspaceEvent, { canvas, panels = [], added }: SeenAsked): SeenPlace {
    if (!this.placed) return {}
    const opened = this.opened()
    const seen = { selected: this.selection.cards, added, camera: this.camera, room: canvas, panels: () => panels, frames: this.parts().groups }
    return newCardPlace(opened, event, seen, (one, on) => triedOn(opened.workspace, one, on))
  }

  /** The keys of the window (DiagramEditor.vue). */
  key(press: PressedKey, { card: on, ...where }: Omit<KeyWhere, 'card'> & { card?: string } = {}, open: KeyOpen = {}): KeyAnswered {
    const { workspace, view, locked } = this.shown
    const { cards, item } = this.selection
    const card = this.parts().cards.find((one) => one.id === on)
    return keyPressed(
      press,
      { ...where, ...(card && { card: { id: card.id, opens: card.data.opens === true } }) },
      { ...open, up: breadcrumb(workspace, view).at(-2) !== undefined, locked, cards: cards.length, groupable: groupable(workspace, view, cards).length > 0, item: item !== undefined },
    )
  }

  /** What is to hold of whatever it is looked at. */
  invariants(look: SessionLook): string[] {
    const { workspace, view, hidden, notesHidden } = this.shown
    const at = workspace.views.find((one) => one.id === view)!
    const { cards, line, frameLine, item } = look.selection
    const kinds = [cards.length > 0, line !== undefined, frameLine !== undefined, item !== undefined].filter(Boolean).length
    const objects = new Map(workspace.model.objects.map((object) => [object.id, object]))
    return [
      ...(kinds > 1 ? ['two kinds selected at once'] : []),
      ...(new Set(cards).size < cards.length ? ['a card selected twice'] : []),
      ...cards.flatMap((id) => (!at.positions[id] || !objects.has(id) || hidden.includes(id) || (notesHidden && isStickyNote(objects.get(id))) ? [`${id} is selected and not on the view`] : [])),
      ...(look.camera && !(look.camera.zoom > 0 && [look.camera.x, look.camera.y, look.camera.zoom].every(Number.isFinite)) ? ['no camera'] : []),
    ]
  }
}

/** The workspace a session holds, as JSON text: no look at it changes it. */
export const textOf = (state: { workspace: Workspace; cursor: number; length: number; comments: unknown; view: string }): string => JSON.stringify([state.workspace, state.cursor, state.length, state.comments, state.view])
