// The course file (#119): what of the courses is plain data, written from the TypeScript that holds
// it, for a core that has their functions in Rust (src/tutorial/). A client hands it over once
// (`courses` of `ToolOptions`, wanted as `{want: 'courses'}`) and the core keeps it. The web app
// bundles the courses themselves; an app without JavaScript bundles this file, which
// `pnpm --filter @drillgram/core courses:write` writes to pkg/courses.json. It is generated and never
// committed, so that a text has one place, and none can be stale.
import { COURSES } from '../../../apps/web/src/tutorials/catalogue'
import * as bikeShare from '../../../apps/web/src/tutorials/c4/bikeShare'
import * as parts from '../../../apps/web/src/tutorials/c4/parts'
import * as seeds from '../../../apps/web/src/tutorials/c4/seeds'
import { NAMES } from '../../../apps/web/src/tutorials/c4/modules/m01'
import { TABLES } from '../../../apps/web/src/tutorials/c4/modules/m02'
import { MACHINES } from '../../../apps/web/src/tutorials/c4/modules/m05'
import { PROTOCOLS_INSIDE } from '../../../apps/web/src/tutorials/c4/modules/m07'
import { DUMP } from '../../../apps/web/src/tutorials/c4/modules/m08'
import { EXACT_VERSIONS, MOBILE, REPLY_LINE, SPOKE } from '../../../apps/web/src/tutorials/c4/modules/m13'
import { EXAMPLE } from '../../../apps/web/src/tutorials/c4/modules/m16'

/** The course file as the core reads it (src/tutorial/course.rs `CourseFile`). */
export interface CourseFile {
  /** The catalogue, each course that can be taken whole but for its functions. */
  courses: { id: string; name: string; about: string; minutes: number; [more: string]: unknown }[]
  /** The example of the C4 course: the tables its functions take their boxes, lines and words from (src/tutorial/c4/example.rs). */
  c4: Record<string, unknown>
}

/** Bike Share, every table the C4 course's functions read. */
const c4 = () => ({
  boxes: bikeShare.BOXES,
  lines: bikeShare.LINES,
  development: bikeShare.DEVELOPMENT,
  live: bikeShare.LIVE,
  owner: bikeShare.OWNER,
  unlockFlow: bikeShare.UNLOCK_FLOW,
  decisions: bikeShare.DECISIONS,
  deviceNode: bikeShare.DEVICE_NODE,
  personalData: bikeShare.PERSONAL_DATA,
  personalDataNames: parts.PERSONAL_DATA_NAMES,
  payingNames: parts.PAYING_NAMES,
  payingParts: parts.PAYING_PARTS,
  sketch: seeds.SKETCH,
  sketchLines: seeds.SKETCH_LINES,
  pollingLine: seeds.POLLING_LINE,
  fleetFeatures: seeds.FLEET_FEATURES,
  repairsLine: seeds.REPAIRS_LINE,
  telemetrySeed: seeds.TELEMETRY_SEED,
  names: NAMES,
  tables: TABLES,
  machines: MACHINES,
  protocolsInside: PROTOCOLS_INSIDE,
  dump: DUMP,
  mobile: MOBILE,
  spoke: SPOKE,
  exactVersions: EXACT_VERSIONS,
  replyLine: REPLY_LINE,
  library: EXAMPLE,
})

/** The course file, from the catalogue as it is. JSON leaves the functions out: the core has them, by the step's id. */
export async function courseFile(): Promise<CourseFile> {
  const courses = await Promise.all(COURSES.map(async ({ load, card, ...entry }) => ({ ...entry, ...(card && { card: await card() }), ...(load && { tutorial: await load() }) })))
  return JSON.parse(JSON.stringify({ courses, c4: c4() })) as CourseFile
}
