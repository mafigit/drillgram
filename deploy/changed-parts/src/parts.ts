// Which parts of the check (bin/ci-check) a change can turn red, by the files it touches. Used
// before a push, on a developer's machine; GitHub runs every part on every push to main, whatever
// this says. A file no rule names gets every part but those left to GitHub (`ON_GITHUB`): a rule is written when it is known why the
// other parts cannot tell the difference, and says so. The layout engine (packages/layout, which
// git names as one file when the commit it points at moves) has none and gets every part: every
// build draws with it, and the core has it linked in.

/** Every project of the journeys (apps/web/playwright.config.ts), in the order they run. */
export const PROJECTS = ['chromium', 'webkit', 'tablet', 'phone', 'browser-only'] as const
export type Project = (typeof PROJECTS)[number]

/**
 * The projects that run whole on GitHub alone, not before a push: on Linux WebKit takes about five
 * times as long a step as Chromium, and `webkit` and `tablet` were 30 of the check's 49 minutes (2026-12-22).
 * GitHub runs them on every push, and deploys nothing when one fails. A journey that changed runs
 * in them before a push too.
 */
export const ON_GITHUB: readonly Project[] = ['webkit', 'tablet']

export interface Plan {
  /** The unit tests of every package, the types and the licences of the packages, and the server's and the crates' own tests, which run while the image is built. */
  unit: boolean
  /** The projects whose journeys all run, none of `ON_GITHUB`. */
  projects: Project[]
  /** The spec files (names in apps/web/e2e) that run in the other projects. */
  specs: string[]
}

interface Rule {
  files: RegExp
  unit: boolean
  projects: readonly Project[]
  /** The journeys that see it, where few do: they run in every project, as one that changed. */
  specs?: readonly string[]
}

const UNIT = { unit: true, projects: [] }
const NOTHING = { unit: false, projects: [] }

/** The folders of packages/core/src that the core of the web app's page is not asked for; `parts.spec.ts` holds it. `together` is asked in a build of its own, without a server (J200). */
export const UNCALLED = ['export', 'import', 'keeping', 'ocl', 'room', 'sysml_text', 'together', 'tutorial']

/** The first rule that names a file holds. */
const RULES: readonly Rule[] = [
  // Drillgram's own diagram: the unit tests hold its files against each other, and J198 opens its site.
  { files: /^(docs\/diagram|deploy\/pages)\//, unit: true, projects: [], specs: ['j198-drillgrams-own-diagram.spec.ts'] },
  // It shows that diagram, and the unit tests hold its pictures, their words and their links against it.
  { files: /^README\.md$/, ...UNIT },
  // What no test reads. Its licence and private addresses are checked for every change.
  { files: /^(docs|context)\//, ...NOTHING },
  { files: /^(AGENTS|CLAUDE)\.md$|^NOTICE$|^REUSE\.toml$/, ...NOTHING },
  // What a unit test reads of the Apple apps: their colours and their wrapper's lock file.
  { files: /^apps\/apple\/(core\/Cargo\.lock|DrillgramKit\/(Sources\/DrillgramKit\/(Palette|Theme)|Tests\/DrillgramKitTests\/PainterTests)\.swift)$/, ...UNIT },
  // Checked elsewhere: on a Mac (apps/apple/bin/check), and by GitHub's own jobs.
  { files: /^apps\/apple\//, ...NOTHING },
  { files: /^deploy\/helm\/|^\.github\/|^Dockerfile$/, ...NOTHING },
  // The tools of the checks, each with tests of its own.
  { files: /^deploy\/(changed-parts|licences|migrations-check|overlap-check)\/src\//, ...UNIT },
  // What makes and publishes the releases, held by its own tests: no build of the app has any of it.
  { files: /^deploy\/release\//, ...UNIT },
  // Tests that are no journeys.
  { files: /^(apps\/web|packages\/model)\/src\/(.+\/)?__tests__\//, ...UNIT },
  { files: /^packages\/core\/(js\/__tests__|corpus)\//, ...UNIT },
  // The licence texts of the core's crates: the Apple app shows them (its own check builds it), and
  // the web app's notices carry them as they are (`coreNotices` in apps/web/licences.vite.ts).
  { files: /^packages\/core\/crates\.txt$/, ...UNIT },
  // What the server keeps a workspace in a git repository with, in one module: the rule of the core and the
  // git client. Their tests run while the check's image is built, and one journey sees them. Before the
  // rule for the parts of the core the web app does not call, which `together` is one of.
  { files: /^packages\/(git|sync)\//, unit: true, projects: [], specs: ['j199-sync-with-git.spec.ts'] },
  // What the server paints an agent's pictures with: its own tests, the server's, and one journey.
  { files: /^packages\/paint\//, unit: true, projects: [], specs: ['j201-an-agent-without-a-tab.spec.ts'] },
  // The app without a server has that rule too, in a build of its own.
  { files: /^packages\/core\/src\/together\//, unit: true, projects: [], specs: ['j199-sync-with-git.spec.ts', 'j200-sync-without-a-server.spec.ts'] },
  { files: /^packages\/core\/(src\/together_wasm\.rs|js\/together\.ts)$/, unit: true, projects: ['chromium'], specs: ['j200-sync-without-a-server.spec.ts'] },
  // The parts of the core the web app does not call: it keeps the log of the open workspace in the
  // core (apps/web/src/lib/coreLog.ts), reads in it the logs of other workspaces and what an old version
  // kept (landscapes.ts, localWorkspace.ts), and has a picture and what a hand does on it
  // (components/canvas), and nothing else, and none of that uses these.
  // `parts.spec.ts` holds both.
  { files: new RegExp(`^packages/core/src/(${UNCALLED.join('|')})/`), ...UNIT },
  // The rest of the core opens the workspaces, in the journeys with the model beside it, which fail on a
  // difference, and draws the picture of the open view and moves what a hand has there. It is the same
  // WebAssembly in every browser: Chromium says it all.
  { files: /^packages\/core\/(src|js)\/|^packages\/core\/Cargo\.(toml|lock)$/, unit: true, projects: ['chromium'] },
  // The build without a server has none.
  { files: /^apps\/server\//, unit: true, projects: ['chromium', 'webkit', 'tablet', 'phone'] },
]

const EVERYTHING = { unit: true, projects: PROJECTS }
/** A journey: no other file imports it, so a change to it is seen by running it. */
const JOURNEY = /^apps\/web\/e2e\/([^/]+\.spec\.ts)$/

/**
 * What to run for a change to these files (paths from the root of the repository); `isThere`
 * says whether a file still is: a journey that was taken away has nothing to run.
 */
export function planFor(files: readonly string[], isThere: (file: string) => boolean = () => true): Plan {
  let unit = false
  const projects = new Set<Project>()
  const specs = new Set<string>()
  for (const file of files) {
    const journey = JOURNEY.exec(file)
    if (journey) {
      // Its types are checked with the unit tests.
      unit = true
      if (isThere(file)) specs.add(journey[1])
      continue
    }
    const rule: Omit<Rule, 'files'> = RULES.find((rule) => rule.files.test(file)) ?? EVERYTHING
    unit ||= rule.unit
    for (const project of rule.projects) projects.add(project)
    for (const spec of rule.specs ?? []) specs.add(spec)
  }
  return { unit, projects: PROJECTS.filter((project) => projects.has(project) && !ON_GITHUB.includes(project)), specs: [...specs].sort() }
}
