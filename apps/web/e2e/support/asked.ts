// What `playwright test` was asked for on the command line, for playwright.config.ts, and which canvas
// the editor stands on in that run. In a file of its own, which support/canvas.ts reads as well: the
// configuration takes the ports of the viewer from beside it, and so reads it before its own first line.

/** The projects asked for (`--project=webkit`); none means all of them. A worker has another command line, with none. */
export const asked = process.argv.flatMap((arg, at, all) => (arg.startsWith('--project=') ? [arg.slice('--project='.length)] : arg === '--project' ? [all[at + 1] ?? ''] : []))

/**
 * The projects of the editor on the canvas that paints its diagram itself (#119, docs/agents/testing.md),
 * with the core's part for it: off in all that ships, so on a build of their own, and only when asked for.
 * `canvas` in ci-check too, the others on GitHub alone.
 */
export const ON_THE_CANVAS = ['canvas', 'canvas-webkit', 'canvas-tablet', 'canvas-phone']

// Said to the workers through their environment.
if (asked.some((name) => ON_THE_CANVAS.includes(name))) process.env.DRILLGRAM_CANVAS = 'painted'

/** Whether this run is on that canvas. */
export const PAINTED = process.env.DRILLGRAM_CANVAS === 'painted'
