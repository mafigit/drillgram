// What `playwright test` was asked for on the command line, for playwright.config.ts.

/** The projects asked for (`--project=webkit`); none means all of them. A worker has another command line, with none. */
export const asked = process.argv.flatMap((arg, at, all) => (arg.startsWith('--project=') ? [arg.slice('--project='.length)] : arg === '--project' ? [all[at + 1] ?? ''] : []))

/** The log of a workspace in TypeScript. A project on a build of its own: there only when it is asked for, and alone. */
export const ON_THE_MODEL = 'on-the-model'

// Said to the builds the run starts, and to the workers, through their environment.
if (asked.includes(ON_THE_MODEL)) process.env.VITE_CORE_LOG = '0'
