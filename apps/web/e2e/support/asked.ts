// What `playwright test` was asked for on the command line, for playwright.config.ts, and which canvas
// the editor stands on in that run. In a file of its own, which support/canvas.ts reads as well: the
// configuration takes the ports of the viewer from beside it, and so reads it before its own first line.

/** The projects asked for (`--project=webkit`); none means all of them. A worker has another command line, with none. */
export const asked = process.argv.flatMap((arg, at, all) => (arg.startsWith('--project=') ? [arg.slice('--project='.length)] : arg === '--project' ? [all[at + 1] ?? ''] : []))

/** The editor on Vue Flow, for one release more (#119, docs/agents/testing.md). */
export const ON_VUE_FLOW = 'vue-flow'
/** The log of a workspace in TypeScript. That is Vue Flow too: what moves on the canvas that paints moves in the core's log. */
export const ON_THE_MODEL = 'on-the-model'
/** The projects on a build of their own: there only when they are asked for, and each alone. */
export const ON_ANOTHER_BUILD = [ON_VUE_FLOW, ON_THE_MODEL]

// Said to the builds the run starts, and to the workers, through their environment.
if (asked.includes(ON_VUE_FLOW)) process.env.VITE_DISPLAY_CANVAS = '0'
if (asked.includes(ON_THE_MODEL)) process.env.VITE_CORE_LOG = '0'

/** Whether this run is on the canvas that paints its diagram, as what ships is. With VITE_DISPLAY_CANVAS=0 in the environment every project plays Vue Flow. */
export const PAINTED = process.env.VITE_DISPLAY_CANVAS !== '0' && process.env.VITE_CORE_LOG !== '0'
