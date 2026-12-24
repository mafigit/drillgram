// The reference (apps/web's sceneOfView and displayListOf) fed the core's own widths (#116,
// slice 6b), to be compared with the core asked with `measure: "core"`: a text in a CSS font of
// drawing.ts measured as the role of that font, a label boxed as labelSize.ts boxes it, and a
// client for the runs no font of the core draws.
import { decisionCounts } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import type { SceneInput } from '../../../../apps/web/src/scene/scene'
import { MONO, SANS } from '../../../../apps/web/src/scene/text'
import { LABEL_FONT, labelBox } from '../../../../apps/web/src/components/canvas/labelSize'
import type { Measure } from '../../../../apps/web/src/components/canvas/frameNames'
import type { CardText } from '../../../../apps/web/src/components/canvas/cardRoom'
import type { ClientMeasure, Core, TextRole } from '../index'

type Point = { x: number; y: number }
export type RouteGiven = { route: Point[]; labelAt?: Point }

/** What the reference is measured with: the core's widths, through a client. */
export interface CoreMeasured {
  /** Each role by its font, as drawing.ts names it: "600 15px <SANS>". */
  roleOfFont: Map<string, TextRole>
  sizeOf: Map<TextRole, number>
}

export function coreMeasured(core: Core): CoreMeasured {
  const roles = core.text.roles()
  return {
    roleOfFont: new Map(roles.map(({ role, family, weight, size }) => [`${weight} ${size}px ${family === 'mono' ? MONO : SANS}`, role])),
    sizeOf: new Map(roles.map(({ role, size }) => [role, size])),
  }
}

/**
 * A client for the runs the core's fonts do not draw: so wide a code point, a little less than an
 * em (`perEm` of the role's size), counting how many runs it was asked to measure.
 */
export function clientCounting(measured: CoreMeasured, perEm = 0.95): { measure: ClientMeasure; asked: number } {
  const counted: { measure: ClientMeasure; asked: number } = { asked: 0, measure: () => [] }
  counted.measure = (runs) => {
    counted.asked += runs.length
    return runs.map(([role, run]) => [...run].length * measured.sizeOf.get(role)! * perEm)
  }
  return counted
}

/** The reference's measure: the width of a text in a CSS font of drawing.ts, the core's, by the role of that font, a slanted face being as wide as the upright one. */
export function referenceMeasure(core: Core, measured: CoreMeasured, client: ClientMeasure): (text: string, font: string) => number {
  const known = new Map<string, number>()
  return (text, font) => {
    const role = measured.roleOfFont.get(font.replace(/^italic /, ''))
    if (!role) throw new Error(`no role is the font ${font}`)
    const key = `${role}\u{0}${text}`
    let width = known.get(key)
    if (width === undefined) {
      width = core.text.width(role, text, client)
      known.set(key, width)
    }
    return width
  }
}

/** How wide the name of a frame around cards is, and what it is under it (frameNames.ts), by the core. */
export const nameWidthOf = (core: Core, client: ClientMeasure): Measure => (text, font) => core.text.width(font.startsWith('600') ? 'groupName' : 'inside', text, client)

/** The reference's scene input with the core's widths: a label boxed as labelSize.ts boxes it. */
export function referenceInput(ws: Workspace, measure: (text: string, font: string) => number, more: Partial<SceneInput> = {}, routes: Record<string, RouteGiven> = {}): SceneInput {
  return {
    reader: { hidden: new Set(), notesHidden: false },
    labelSize: (text) => labelBox(measure(text, LABEL_FONT)),
    routes: new Map(Object.entries(routes)),
    frameRoutes: new Map(),
    decisions: decisionCounts(ws),
    iconTitle: (name) => name,
    ...more,
  }
}

/**
 * Whether a card's text shows whole at a size, by the core: cardFits.spec.ts holds that to the page's
 * `cardFits`. Where the core does not lay the text out at a size, as a session without a page asks it.
 */
export function coreFitting(core: Core, client: ClientMeasure): (card: CardText, size: { width: number; height: number }) => boolean {
  return (card, size) => {
    const fits = core.text.cardFits(card, size, client)
    if (typeof fits === 'boolean') return fits
    const room = core.text.cardRoom(card, client)
    if ('unported' in room) throw new Error(room.unported)
    return room.width <= size.width && room.height <= size.height
  }
}
