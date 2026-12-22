import {
  JUNCTION_END,
  allocationLabel,
  cardSize,
  communicationLabel,
  flowLines,
  flowStyle,
  interconnectionLabel,
  isCommunicationView,
  isInterconnectionJunction,
  junctionEndFlows,
  liftedConnections,
  liftedLabel,
  ownOf,
  sysmlLineKeyword,
  umlLineKeyword,
} from '@drillgram/model'
import type { LineColour, LineStyle, Point, SysmlConnection, UmlConnection, Workspace } from '@drillgram/model'

/** A line a view shows (#112): a connection drawn on it, one lifted from inside its cards, a flow's step. */
export interface ViewLine {
  id: string
  from: string
  to: string
  /** What it says: what it is for and, where it applies, how. */
  label?: string
  colour?: LineColour
  line?: LineStyle
  uml?: UmlConnection
  sysml?: SysmlConnection
  /** Lifted from inside a card: it stands for connections made there. */
  lifted: boolean
}

/** A line of a communication diagram is a UML link: a plain line, its messages' arrows in its label. */
export const COMMUNICATION_LINK: UmlConnection = { metaclass: 'Link' }

/**
 * The lines the view `viewId` of `ws` shows, `ws` with that view opened (`openView`): the
 * connections drawn on it, those lifted from inside its cards (`liftedConnections`), and a flow's
 * steps (J13) or a communication diagram's links (J112). The lines of a box the reader leaves out
 * (`hidden`, J12) go with it.
 */
export function linesOfView(ws: Workspace, viewId: string, hidden: ReadonlySet<string>): ViewLine[] {
  const view = ws.views.find((v) => v.id === viewId)
  if (!view) throw new Error(`linesOfView: no view ${viewId}`)
  const shown = new Set(view.connections)
  // A relationship says what it is for and, where it applies, how: "Sends orders to [HTTPS]". An
  // include or an extend says its keyword first (UML 3/15): "«extend» (Discount)".
  // A connection or a flow of SysML (4/10) says its keyword, its name and type, and its item: "of Fuel";
  // an allocation (8/10) its name and type: "«allocate» torque : LogicalToPhysical".
  const says = (c: { label?: string; technology?: string; uml?: UmlConnection; sysml?: SysmlConnection }) =>
    [
      umlLineKeyword(c.uml) ?? (c.uml ? undefined : sysmlLineKeyword(c.sysml)),
      (!c.uml && (interconnectionLabel(c.label, c.sysml) ?? allocationLabel(c.label, c.sysml))) || c.label,
      c.technology && `[${c.technology}]`,
    ].filter(Boolean).join(' ') || undefined
  // A junction's line to an end (SysML 4/10) draws the flows the junction carries from or to that end, by its name.
  const junctions = new Map(ws.model.objects.flatMap((o) => (isInterconnectionJunction(o.sysml?.metaclass) ? [[o.id, o.sysml] as const] : [])))
  const carried = (c: { from: string; label?: string; sysml?: SysmlConnection }) =>
    c.sysml?.metaclass === JUNCTION_END && junctions.has(c.from) ? { ...c.sysml, flows: junctionEndFlows(junctions.get(c.from), c.label) } : c.sysml
  const own = ws.model.connections
    .filter((c) => shown.has(c.id))
    .map((c) => ({ id: c.id, from: c.from, to: c.to, label: says(c), colour: c.colour, line: c.line, uml: c.uml, sysml: carried(c), lifted: false }))
  const lifted = liftedConnections(ws, viewId).map((line) => ({
    id: `lifted ${line.from} ${line.to}`,
    from: line.from,
    to: line.to,
    label: says(liftedLabel(line)),
    colour: undefined,
    line: undefined,
    uml: undefined,
    sysml: undefined,
    lifted: true,
  }))
  // A flow (J13): its steps, one line per pair of cards and way round, numbered. A communication
  // diagram (J112): one link per pair of lifelines, a plain line, each message on it with an
  // arrow towards its receiver where the two cards stand.
  const communicating = isCommunicationView(view)
  const middle = (id: string): Point => {
    const at = ownOf(view.positions, id) ?? { x: 0, y: 0 }
    const size = cardSize(view, id)
    return { x: at.x + size.width / 2, y: at.y + size.height / 2 }
  }
  const steps = (flowStyle(view) === 'sequence' ? [] : flowLines(ws, viewId)).map((line) => ({
    id: `flow ${line.from} ${line.to}`,
    from: line.from,
    to: line.to,
    label: communicating ? communicationLabel(line, middle(line.from), middle(line.to)) : line.label,
    colour: undefined,
    line: undefined,
    uml: communicating ? COMMUNICATION_LINK : undefined,
    sysml: undefined,
    lifted: false,
  }))
  // A box the reader's tags leave out goes with its lines (J12).
  return [...own, ...lifted, ...steps].filter((link) => !hidden.has(link.from) && !hidden.has(link.to))
}
