import type { Point } from '@drillgram/model'
import { ByPlace } from '../components/canvas/byPlace'
import { Placing, boxOfPlace, groundOf, litLabelFont, outOfTheWay, placeLabel, pointedOn, roomOf, wholeOrShort, wordsOf } from '../components/canvas/labelPlaces'
import type { FarLabel, FarLabelInput, Ground } from '../components/canvas/labelPlaces'
import { boundaryNameAt, boundaryNameBox, clearOf, groupNameAt, groupNameBox } from '../components/canvas/frameNames'
import type { GrownGroupName } from '../components/canvas/frameNames'
import type { Box } from '../components/canvas/geometry'
import type { Measure } from './display'
import { labelBox, labelDrawn } from './drawing'
import { badgeBox } from './farCard'
import { farAt } from './levels'
import type { Far } from './levels'
import { KIND_LABEL } from './kinds'
import { frameEdges } from '../components/canvas/routeLabels'
import type { Scene, ViewParts } from './scene'

// Where the names of frames and the labels of lines go far out (levels.ts, #119), where they are
// drawn larger and need more room than the diagram has for them: a name of a frame as large as it
// lies on nothing, a label beside its line, clear of the cards, the names and the labels before it,
// and waiting where it has no such place (J130, J136). For the whole diagram and once for each step
// of the zoom, so that nothing moves while the view does. The core has the same (packages/core
// src/display/far_places.rs).

/** What is in sight where the canvas itself has put the view (a fit, a card brought to the middle), px of the diagram: labels stay clear of what covers it, and are not cut by its edge. */
export interface Sight {
  /** The zoom that view has. */
  zoom: number
  /** What of the diagram shows, clear of the title and the toolbar. */
  part: Box
  /** What stands over it. */
  panels: readonly Box[]
}

/** Lines whose labels say all they can, by their pieces: a selected card's (#69), and the one pointed at or chosen (#79). */
export interface Lit {
  lines: readonly string[]
  pointed: readonly string[]
}
export const UNLIT: Lit = { lines: [], pointed: [] }

/** What a line's label is far out: drawn so much larger somewhere, waiting, or not placed yet. */
export type LabelAt = (FarLabel & { scale: number }) | 'waits' | 'soon'

/** How the names of frames are drawn: of those round cards the ones drawn larger, by their place in the scene; the opened box's, none where it waits. */
export interface Names {
  groups: ReadonlyMap<number, GrownGroupName>
  frame?: ReturnType<typeof boundaryNameAt>
}

/** The size a label has near. */
const OWN = 12
/** The least a lit one has: a view that comes nearer again holds on to a step for a little. */
const LIT_LEAST = 14
/** Of the 24 px of the screen a fit leaves round the diagram, what a label may take at the end of a step: at its start that is up to 19. */
const AIR = 16

const NOTHING = { groups: new Map<number, GrownGroupName>(), frame: { scale: 1, kind: true } } as const

export class FarPlaces {
  private far?: Far
  private names?: Names
  private sight?: Sight
  /** The labels of the whole view; none where they are drawn as near, or wait. */
  private placing?: Placing
  private lit: Lit = UNLIT
  private litFont = OWN
  private litGround?: Ground
  private over?: ReadonlyMap<string, LabelAt>
  private readonly known: ReadonlySet<string>

  /**
   * `labels`: the lines that have one, in the order they come, by the ids of their pieces. `fixed`:
   * they are the diagram and drawn at their own size at every zoom, as Arrange has left them room (a
   * flow's steps, a communication's messages).
   */
  constructor(
    private readonly scene: Scene,
    private readonly parts: ViewParts,
    private readonly labels: readonly FarLabelInput[],
    private readonly fixed: boolean,
    private readonly measure: Measure,
  ) {
    this.known = new Set(labels.map(({ id }) => id))
  }

  /** Whether all labels have been looked at for this step of the zoom. */
  get done(): boolean {
    return this.placing?.done ?? true
  }

  /** Goes to a zoom. `sight`: what was last in sight as the canvas put it, which has a say in the step of its own zoom alone. */
  goTo(zoom: number, sight: Sight | undefined, lit: Lit): void {
    const far = farAt(zoom)
    const seen = sight && farAt(sight.zoom)?.step === far?.step ? sight : undefined
    if (far?.step !== this.far?.step) this.names = undefined
    if (far?.step !== this.far?.step || seen !== this.sight) {
      this.far = far
      this.sight = seen
      this.placing = this.litGround = this.over = undefined
      if (far?.label !== undefined && !this.fixed) this.placing = new Placing(this.labels, (label) => [wordsOf(label.text)], this.groundAt(far.label))
    }
    this.light(lit, zoom)
  }

  /** Places so many more labels: the pieces of their lines. */
  place(count?: number): string[] {
    const placed = this.placing?.on(count) ?? []
    // One of the view's may now be in the way of one that is lit.
    if (placed.length > 0) this.over = undefined
    return placed.map(({ id }) => id)
  }

  /** Which lines are lit, at a zoom: the size of their labels goes with it, not with the steps. */
  light(lit: Lit, zoom: number): void {
    const { far } = this
    const font = this.fixed || !far || (far.label === undefined && !far.waits) ? OWN : Math.max(LIT_LEAST, litLabelFont(zoom))
    if (font === this.litFont && lit === this.lit) return
    if (font !== this.litFont) this.litGround = undefined
    this.over = undefined
    this.lit = lit
    this.litFont = font
  }

  /** The names of the frames round cards that are drawn larger, by their place in the scene, and the opened box's. */
  get frames(): Names {
    return (this.names ??= this.far ? this.grown(this.far) : NOTHING)
  }

  /** A line's label; none where it is drawn as near. */
  labelOf(id: string): LabelAt | undefined {
    if (!this.far || this.fixed) return undefined
    const lit = this.litLabels.get(id)
    if (lit) return lit
    if (this.far.waits) return 'waits'
    if (!this.placing) return undefined
    const place = this.placing.places.get(id)
    if (place) return { ...place, scale: this.far.label! / OWN }
    // One that is not among those to place has no side to stand at.
    return this.placing.waiting.has(id) || !this.known.has(id) ? 'waits' : 'soon'
  }

  /** The lines whose labels say another thing than without what is lit. */
  get touched(): readonly string[] {
    return [...this.litLabels.keys()]
  }

  /** The box a label takes. */
  boxOf(label: FarLabel & { scale: number }): Box {
    return boxOfPlace(label, OWN * label.scale, this.sizeOf)
  }

  private readonly sizeOf = (said: string) => labelDrawn(said, this.measure)

  /** What the labels drawn at `font` keep to. */
  private groundAt(font: number): Ground {
    const { scene, parts, sight } = this
    const far = this.far!
    const { groups, frame } = this.frames
    const frames = [...scene.groups!, ...(scene.boundary ? [scene.boundary] : [])]
    const shown = boundsOf([...scene.cards, ...frames, ...(scene.enclosing ? [scene.enclosing] : [])])
    const room = roomOf(shown, AIR * far.px)
    const openedName = this.openedName(frame)
    const obstacles = [
      ...scene.cards.flatMap((card) => {
        const badge = badgeBox(card, far)
        return badge ? [card, badge] : [card]
      }),
      ...parts.groups.map((group, i) => groups.get(i)?.box ?? this.nearName(group)),
      ...(openedName ? [openedName] : []),
      ...(sight ? [...sight.panels, ...frameEdges(sight.part)] : []),
    ]
    // In what is in sight before all; else it is out of it whole, not cut by its edge.
    const rooms = sight ? [roomOf(shown, AIR * far.px, sight.part), room] : [room]
    return groundOf(this.labels, { obstacles, frames, rooms, font, sizeOf: this.sizeOf })
  }

  /** The labels that say another thing for what is lit: those of the lit lines, and those of the view in their way, which wait meanwhile. */
  private get litLabels(): ReadonlyMap<string, LabelAt> {
    if (this.over) return this.over
    const over = new Map<string, LabelAt>()
    this.over = over
    const { lit, litFont: font } = this
    if (font <= OWN || lit.lines.length + lit.pointed.length === 0) return over
    const scale = font / OWN
    const ground = (this.litGround ??= this.groundAt(font))
    const find = (ids: readonly string[]) => this.labels.filter(({ id }) => ids.includes(id))
    const viewed = { font: this.far?.label ?? OWN, places: this.placing?.places ?? new Map<string, FarLabel>() }
    // A selected card's come first, on no other of them.
    const own = new Map<string, FarLabel>()
    const taken: Box[] = []
    for (const label of find(lit.lines)) {
      const found = placeLabel(label, wholeOrShort(label), ground, taken)
      if (!found) continue
      taken.push(found.box)
      own.set(label.id, { text: found.text, at: { x: found.box.x + found.box.width / 2, y: found.box.y + found.box.height / 2 } })
    }
    const stay = own.size > 0 ? outOfTheWay(viewed, { font, places: own }, this.sizeOf) : viewed.places
    for (const id of viewed.places.keys()) if (!stay.has(id)) over.set(id, 'waits')
    for (const [id, place] of own) over.set(id, { ...place, scale })
    // One pointed at says all it can clear of those too where it has the room, else over them; else it is grown where it is.
    for (const label of find(lit.pointed)) {
      const others = [...[...stay].flatMap(([id, place]) => (id === label.id ? [] : [boxOfPlace(place, viewed.font, this.sizeOf)])), ...[...own].flatMap(([id, place]) => (id === label.id ? [] : [boxOfPlace(place, font, this.sizeOf)]))]
      const place = pointedOn(label, ground, others)
      if (place) over.set(label.id, { ...place, scale })
      else if (!own.has(label.id) && !stay.has(label.id)) over.set(label.id, { text: label.text, at: label.at, scale })
    }
    return over
  }

  private nearName(group: ViewParts['groups'][number]): Box {
    return groupNameBox(group, said(group), this.measure)
  }

  /** Where the opened box's name stands on its frame. */
  private openedName(at: Names['frame']): Box | undefined {
    const frame = this.scene.boundary
    if (!frame || !at) return undefined
    const { name, kind, instances } = openedSaid(frame)
    return boundaryNameBox(frame, at.kind ? { name, kind, instances } : { name }, this.measure, at.scale)
  }

  /** Each frame's name as large as it lies on nothing, the outer frames' first. */
  private grown(far: Far): Names {
    const { scene, parts, measure } = this
    const frame = scene.boundary && boundaryNameAt(scene.boundary, openedSaid(scene.boundary), far.frame, measure)
    const groups = new Map<number, GrownGroupName>()
    if (parts.groups.length === 0) return { groups, frame }
    const openedName = this.openedName(frame)
    // The labels where they stand as near; larger ones are placed after this, and keep off these names.
    const labels = far.label === undefined && !far.waits || this.fixed ? this.labels.flatMap(({ text, at }) => labelBox({ label: text, labelAt: at }, measure) ?? []) : []
    const boxes = new ByPlace<number>([...scene.cards, ...labels, ...(openedName ? [openedName] : []), ...[scene.boundary, scene.enclosing].flatMap((other) => (other ? frameEdges(other) : []))], -1)
    parts.groups.forEach((group, i) => frameEdges(group).forEach((edge) => boxes.put(edge, i)))
    const names = parts.groups.map((group) => this.nearName(group))
    const lines = new ByPlace<readonly Point[]>()
    for (const { points } of [...parts.courses, ...parts.frameLines]) points.forEach((to, i) => i > 0 && lines.put(boundsOf([points[i - 1]!, to]), [points[i - 1]!, to]))
    // The names before it as they are drawn, those after it at their own size.
    const others = new ByPlace<number>()
    names.forEach((name, i) => others.put(name, i))
    const drawn = new ByPlace<number>()
    parts.groups.forEach((group, i) => {
      const clear = (box: Box) => {
        const by = (all: ByPlace<number>, is: (whose: number) => boolean) => all.near([box], 0).flatMap((other) => (is(other.whose) ? [other.box] : []))
        // Its own line it may cross: its name stands on it then.
        const around = [...by(boxes, (whose) => whose !== i), ...by(others, (whose) => whose !== i && !groups.has(whose)), ...by(drawn, () => true)]
        return clearOf(box, around, lines.near([box], 0).map(({ whose }) => whose))
      }
      const at = groupNameAt(group, said(group), far.group, clear, measure)
      if (!at) return
      groups.set(i, at)
      drawn.put(at.box, i)
    })
    return { groups, frame }
  }
}

const said = ({ name, type, style }: ViewParts['groups'][number]) => ({ name, type, icon: style?.icon !== undefined })
const openedSaid = ({ name, kind, tag, instances }: NonNullable<Scene['boundary']>) => ({ name, kind: tag ?? `[${KIND_LABEL[kind]}]`, instances })

/** The box round all of these. */
function boundsOf(all: readonly (Point & Partial<Box>)[]): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { x, y, width = 0, height = 0 } of all) [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x + width), Math.max(bottom, y + height)]
  return { x: left, y: top, width: right - left, height: bottom - top }
}
