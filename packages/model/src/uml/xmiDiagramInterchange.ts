import type { Diagram, DrawnBox, DrawnPoint } from '../diagram/model'
import { isMessage } from './interaction'
import type { InteractionFragment, Message } from './interaction'
import type { ViewNotation } from './model'
import { ACTIVITY_ID, frameXmiId } from './xmiActivity'
import { XMI_INTERACTION_ID, lifelineXmiId } from './xmiInteraction'
import { STATE_MACHINE_ID } from './xmiState'
import { UML_NAMESPACE } from './xmiWrite'
import type { XmiContext, XmiNode } from './xmiWrite'
import { ownOf } from '../own'

// The layout of the view in XMI (#42): UML's diagram interchange (UMLDI, UML 2.5.1 Annex B, on DI
// and DC of OMG's Diagram Definition 1.1), positions and sizes only: no styles, no labels. Written
// from what the canvas draws (`Diagram.layout`); without it the file has no diagram, as before.
//
// - The view is one diagram of UMLDI at the root of the file, of the kind its notation is
//   (`DIAGRAM_KINDS`): a state machine diagram showing the file's state machine, a sequence diagram
//   its interaction, a composite structure diagram the box it is inside. A kind whose behaviour the
//   file does not have (a state machine diagram with no state) is the next of its list, last a class
//   diagram, which shows no element. A timing diagram has no layout written.
// - Each box is a `umldi:UMLShape` showing it, with its `dc:Bounds` as drawn; the frame of the box
//   the view is inside and the box around that too, the parts of each frame shapes inside its
//   shape, a port a shape inside its box's shape. A frame of the view UML has an element for (an
//   activity's partition) is a shape of that element.
// - Each relationship is a `umldi:UMLEdge` showing it, from its source's shape to its target's,
//   through the points its line is drawn along (`dc:Point` waypoints), else from the middle of one
//   box towards the other's, from outline to outline.
// - A sequence diagram's lifelines are shapes of the lifelines, its messages edges from lifeline to
//   lifeline, its combined fragments and refs shapes of them (Annex B), as far as they are drawn.
// - Ids have a `-`, as all the file adds besides the diagram's own ids: `drillgram-shape-Order`,
//   `drillgram-edge-Customer.to.Order`.
//
// The namespaces are the `URI`s of the packages UMLDI, DI and DC in OMG's machine-readable files
// (https://www.omg.org/spec/UML/20161101/UMLDI.xmi, https://www.omg.org/spec/DD/20131001/DC.xmi),
// with the prefixes those files give (`org.omg.xmi.nsPrefix`). No element of DI's own is written:
// `UMLShape` and `UMLEdge` are DI's `Shape` and `Edge` in UMLDI's namespace.

export const UMLDI_NAMESPACE = `${UML_NAMESPACE}/UMLDI`
export const DC_NAMESPACE = 'http://www.omg.org/spec/DD/20131001/DC'

/** A diagram of UMLDI: its metaclass, its interaction's kind, and the behaviour it shows, which must be in the file. */
interface DiagramKind {
  type: string
  kind?: 'sequence' | 'communication' | 'overview'
  behaviour?: string
  /** It shows the box the view is inside (a composite structure diagram). */
  showsFrame?: true
}

const CLASS_DIAGRAM: DiagramKind = { type: 'UMLClassDiagram' }

/**
 * The diagram of each notation, the first whose behaviour the file has; none for a timing
 * diagram. A communication diagram's interaction is in no file yet: its lifelines and links are
 * instances there, an object diagram. An interaction overview is drawn as an activity.
 */
export const DIAGRAM_KINDS: Readonly<Record<ViewNotation, readonly DiagramKind[]>> = {
  c4: [CLASS_DIAGRAM],
  umlClass: [CLASS_DIAGRAM],
  umlUseCase: [{ type: 'UMLUseCaseDiagram' }],
  umlSequence: [{ type: 'UMLInteractionDiagram', kind: 'sequence', behaviour: XMI_INTERACTION_ID }],
  umlState: [{ type: 'UMLStateMachineDiagram', behaviour: STATE_MACHINE_ID }],
  umlActivity: [{ type: 'UMLActivityDiagram', behaviour: ACTIVITY_ID }],
  umlCommunication: [{ type: 'UMLInteractionDiagram', kind: 'communication', behaviour: XMI_INTERACTION_ID }, { type: 'UMLObjectDiagram' }],
  umlComponent: [{ type: 'UMLComponentDiagram' }],
  umlCompositeStructure: [{ type: 'UMLCompositeStructureDiagram', showsFrame: true }],
  umlDeployment: [{ type: 'UMLDeploymentDiagram' }],
  umlPackage: [{ type: 'UMLPackageDiagram' }],
  umlObject: [{ type: 'UMLObjectDiagram' }],
  umlProfile: [{ type: 'UMLProfileDiagram' }],
  umlInteractionOverview: [{ type: 'UMLInteractionDiagram', kind: 'overview', behaviour: XMI_INTERACTION_ID }, { type: 'UMLActivityDiagram', behaviour: ACTIVITY_ID }],
  umlTiming: [],
  // SysML v2's general view (SysML 1/10) has no UML diagram: its boxes are written as a class diagram's, as C4's are.
  sysmlGeneral: [CLASS_DIAGRAM],
  sysmlInterconnection: [CLASS_DIAGRAM],
  // Nor have SysML's views of behaviour (SysML 6/10): XMI writes their boxes as a class diagram's too.
  sysmlActionFlow: [CLASS_DIAGRAM],
  sysmlStateTransition: [CLASS_DIAGRAM],
  // SysML v2's sequence view (SysML 7/10) draws an interaction as UML's sequence diagram does.
  sysmlSequence: [{ type: 'UMLInteractionDiagram', kind: 'sequence', behaviour: XMI_INTERACTION_ID }],
}

const number = (value: number) => String(Object.is(value, -0) ? 0 : value)
const bounds = (box: DrawnBox): XmiNode => ({ tag: 'bounds', attributes: { 'xmi:type': 'dc:Bounds', x: number(box.x), y: number(box.y), width: number(box.width), height: number(box.height) } })
const waypoint = (point: DrawnPoint): XmiNode => ({ tag: 'waypoint', attributes: { 'xmi:type': 'dc:Point', x: number(point.x), y: number(point.y) } })
const middle = (box: DrawnBox): DrawnPoint => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 })
const finite = (box: DrawnBox | undefined): box is DrawnBox => box !== undefined && [box.x, box.y, box.width, box.height].every(Number.isFinite) && box.width >= 0 && box.height >= 0

/** Where the line from the middle of `box` towards `to` leaves its outline. */
function outline(box: DrawnBox, to: DrawnPoint): DrawnPoint {
  const from = middle(box)
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  if (dx === 0 && dy === 0) return from
  const t = Math.min(dx === 0 ? Infinity : box.width / 2 / Math.abs(dx), dy === 0 ? Infinity : box.height / 2 / Math.abs(dy))
  return { x: from.x + dx * t, y: from.y + dy * t }
}

/** The messages of an interaction, in their order, those in fragments too. */
function messagesOf(fragments: readonly InteractionFragment[]): Message[] {
  return fragments.flatMap((fragment) => (isMessage(fragment) ? [fragment] : fragment.operands.flatMap((operand) => messagesOf(operand.fragments))))
}

/**
 * The view's diagram of UMLDI, from what the canvas draws (`diagram.layout`): none without it, or
 * for a timing diagram. `written` are the elements of the file by their ids.
 */
export function umlDiagramInterchange(diagram: Diagram, context: XmiContext, written: ReadonlyMap<string, XmiNode>): XmiNode | undefined {
  const layout = diagram.layout
  if (!layout) return undefined
  const kinds = DIAGRAM_KINDS[diagram.notation ?? 'c4']
  if (kinds.length === 0) return undefined
  const kind = kinds.find((one) => one.behaviour === undefined || written.has(one.behaviour)) ?? CLASS_DIAGRAM
  const frames = [diagram.boundary, diagram.enclosing].flatMap((one) => (one ? [one] : []))

  // The lifelines of a sequence diagram drawn as such are their shapes, not their boxes'.
  const lifelines = diagram.interaction && layout.lifelines ? diagram.interaction.lifelines.filter((one) => finite(ownOf(layout.lifelines, one.object))) : []
  const asLifeline = new Set(lifelines.map((one) => one.object))

  // The shapes of the boxes, each in the shape of the box it stands in or on.
  const boxIds = [...diagram.elements.map((one) => one.id), ...frames.map((one) => one.id)].filter((id) => !asLifeline.has(id) && finite(ownOf(layout.boxes, id)) && written.has(id))
  const shown = new Set(boxIds)
  const shapeId = (element: string) => `drillgram-shape-${element}`
  const inside = new Map<string, string>()
  for (const frame of frames) for (const member of frame.members) inside.set(member, frame.id)
  if (diagram.boundary && diagram.enclosing) inside.set(diagram.boundary.id, diagram.enclosing.id)
  for (const box of diagram.elements) if (box.uml?.metaclass === 'Port' && box.attachedTo !== undefined) inside.set(box.id, box.attachedTo)
  const parentOf = (id: string) => {
    const parent = inside.get(id)
    return parent !== undefined && shown.has(parent) ? parent : undefined
  }
  const shape = (id: string, seen: ReadonlySet<string>): XmiNode => ({
    tag: 'ownedElement',
    attributes: { 'xmi:type': 'umldi:UMLShape', 'xmi:id': shapeId(id), modelElement: id },
    children: [bounds(layout.boxes[id]!), ...boxIds.filter((child) => parentOf(child) === id && !seen.has(child)).map((child) => shape(child, new Set([...seen, child])))],
  })
  const shapes = boxIds.filter((id) => parentOf(id) === undefined).map((id) => shape(id, new Set([id])))

  // A frame of the view UML has an element for (an activity's partition), a shape of that element.
  const groups = (diagram.frames ?? []).flatMap((frame): XmiNode[] => {
    const id = frameXmiId(frame)
    const box = ownOf(layout.boxes, frame.id)
    return written.has(id) && finite(box) ? [{ tag: 'ownedElement', attributes: { 'xmi:type': 'umldi:UMLShape', 'xmi:id': shapeId(id), modelElement: id }, children: [bounds(box)] }] : []
  })

  // The lines, each along the first line drawn between its ends that no other took.
  const taken = new Set<number>()
  const edges = diagram.relationships.flatMap((link): XmiNode[] => {
    if (!shown.has(link.from) || !shown.has(link.to)) return []
    const id = context.relationshipId(link)
    const at = layout.lines.findIndex((line, i) => !taken.has(i) && line.from === link.from && line.to === link.to && line.points.length >= 2 && line.points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)))
    if (at >= 0) taken.add(at)
    const [from, to] = [layout.boxes[link.from]!, layout.boxes[link.to]!]
    const points = at >= 0 ? layout.lines[at]!.points : [outline(from, middle(to)), outline(to, middle(from))]
    return [
      {
        tag: 'ownedElement',
        attributes: { 'xmi:type': 'umldi:UMLEdge', 'xmi:id': `drillgram-edge-${id}`, modelElement: written.has(id) ? id : undefined, source: shapeId(link.from), target: shapeId(link.to) },
        children: points.map(waypoint),
      },
    ]
  })

  // A sequence diagram's lifelines, fragments and messages, by the ids the file gives them.
  const interactionParts = new Map<string, string>()
  for (const [id, node] of written) {
    const type = node.attributes?.['xmi:type']
    if (!id.startsWith(`${XMI_INTERACTION_ID}-`) || !['uml:Message', 'uml:CombinedFragment', 'uml:InteractionUse'].includes(type ?? '')) continue
    interactionParts.set(node.drillgram?.id ?? id.slice(XMI_INTERACTION_ID.length + 1), id)
  }
  const lifelineShapes = lifelines.map((one): XmiNode => {
    const id = lifelineXmiId(one.object)
    return { tag: 'ownedElement', attributes: { 'xmi:type': 'umldi:UMLShape', 'xmi:id': shapeId(id), modelElement: id }, children: [bounds(layout.lifelines![one.object]!)] }
  })
  const fragmentShapes = Object.entries(layout.fragments ?? {}).flatMap(([own, box]): XmiNode[] => {
    const id = interactionParts.get(own)
    return id !== undefined && finite(box) ? [{ tag: 'ownedElement', attributes: { 'xmi:type': 'umldi:UMLShape', 'xmi:id': shapeId(id), modelElement: id }, children: [bounds(box)] }] : []
  })
  const messageEdges = messagesOf(diagram.interaction?.fragments ?? []).flatMap((message): XmiNode[] => {
    const id = interactionParts.get(message.id)
    const points = ownOf(layout.messages, message.id)
    if (id === undefined || !points || points.length < 2 || !asLifeline.has(message.from) || !asLifeline.has(message.to)) return []
    return [
      {
        tag: 'ownedElement',
        attributes: { 'xmi:type': 'umldi:UMLEdge', 'xmi:id': `drillgram-edge-${id}`, modelElement: id, source: shapeId(lifelineXmiId(message.from)), target: shapeId(lifelineXmiId(message.to)) },
        children: points.map(waypoint),
      },
    ]
  })

  const showing = kind.behaviour ?? (kind.showsFrame && diagram.boundary && written.has(diagram.boundary.id) ? diagram.boundary.id : undefined)
  return {
    tag: `umldi:${kind.type}`,
    attributes: { 'xmi:id': 'drillgram-diagram', name: diagram.title, kind: kind.kind, modelElement: showing },
    children: [...groups, ...shapes, ...lifelineShapes, ...fragmentShapes, ...edges, ...messageEdges],
  }
}
