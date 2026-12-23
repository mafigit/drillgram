// Which parts of the check (bin/ci-check) a change can turn red, by the files it touches. Used
// before a push, on a developer's machine; GitHub runs every part on every push to main, whatever
// this says. A file no rule names gets every part but those left to GitHub (`ON_GITHUB`): a rule is written when it is known why the
// other parts cannot tell the difference, and says so. The layout engine (packages/layout, which
// git names as one file when the commit it points at moves) has none and gets every part: every
// build draws with it, and the core has it linked in.

/** Every project of the journeys (apps/web/playwright.config.ts), in the order they run. */
export const PROJECTS = ['chromium', 'webkit', 'tablet', 'phone', 'browser-only', 'on-the-model'] as const
export type Project = (typeof PROJECTS)[number]

/**
 * The projects that run whole on GitHub alone, not before a push: on Linux WebKit takes about five
 * times as long a step as Chromium, and these two were 30 of the check's 49 minutes (2026-12-22).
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
}

const UNIT = { unit: true, projects: [] }
const NOTHING = { unit: false, projects: [] }

/** The folders of packages/core/src the web app does not call; `parts.spec.ts` holds it. */
export const UNCALLED = ['canvas', 'display', 'import', 'keeping', 'ocl', 'room', 'scene', 'session', 'sysml_text', 'text', 'tutorial', 'wasm']

/** The first rule that names a file holds. */
const RULES: readonly Rule[] = [
  // What no test reads. Its licence and private addresses are checked for every change.
  { files: /^(docs|context)\//, ...NOTHING },
  { files: /^(README|AGENTS|CLAUDE)\.md$|^NOTICE$|^REUSE\.toml$/, ...NOTHING },
  // What a unit test reads of the Apple apps: their colours and their wrapper's lock file.
  { files: /^apps\/apple\/(core\/Cargo\.lock|DrillgramKit\/(Sources\/DrillgramKit\/(Palette|Theme)|Tests\/DrillgramKitTests\/PainterTests)\.swift)$/, ...UNIT },
  // Checked elsewhere: on a Mac (apps/apple/bin/check), and by GitHub's own jobs.
  { files: /^apps\/apple\//, ...NOTHING },
  { files: /^deploy\/helm\/|^\.github\/|^Dockerfile$/, ...NOTHING },
  // The tools of the checks, each with tests of its own.
  { files: /^deploy\/(changed-parts|licences|migrations-check|overlap-check|release)\/src\//, ...UNIT },
  // Tests that are no journeys.
  { files: /^(apps\/web|packages\/model)\/src\/(.+\/)?__tests__\//, ...UNIT },
  { files: /^packages\/core\/(js\/__tests__|corpus)\//, ...UNIT },
  // The licence texts of the core's crates: the Apple app shows them (its own check builds it), and
  // the web app's notices carry them as they are (`coreNotices` in apps/web/licences.vite.ts).
  { files: /^packages\/core\/crates\.txt$/, ...UNIT },
  // The parts of the core the web app does not call: it keeps the log of the open workspace in the
  // core (apps/web/src/lib/coreLog.ts) or histories beside its own (coreBeside.ts), and nothing
  // else, and no module of the reducer uses these. Where a build holds what a canvas needs of the
  // core (apps/web/src/lib/coreCanvas.ts) the log goes on in that, which asks nothing else of it yet.
  // `parts.spec.ts` holds both.
  { files: new RegExp(`^packages/core/src/(${UNCALLED.join('|')})/`), ...UNIT },
  // The rest of the core runs beside the model in the journeys, which fail on a difference. It is
  // the same WebAssembly in every browser, and in no build that is shipped: Chromium says it all.
  { files: /^packages\/core\/(src|js)\/|^packages\/core\/Cargo\.(toml|lock)$/, unit: true, projects: ['chromium'] },
  // The build without a server has none.
  { files: /^apps\/server\//, unit: true, projects: ['chromium', 'webkit', 'tablet', 'phone', 'on-the-model'] },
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
    const rule = RULES.find((rule) => rule.files.test(file)) ?? EVERYTHING
    unit ||= rule.unit
    for (const project of rule.projects) projects.add(project)
  }
  return { unit, projects: PROJECTS.filter((project) => projects.has(project) && !ON_GITHUB.includes(project)), specs: [...specs].sort() }
}
