import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ON_GITHUB, planFor, PROJECTS, UNCALLED } from '../parts.ts'

const root = fileURLToPath(new URL('../../../../', import.meta.url))
const nothing = { unit: false, projects: [], specs: [] }
const unit = { unit: true, projects: [], specs: [] }
/** All that runs before a push: WebKit's and the tablet's journeys, the slowest, run whole on GitHub alone. */
const everything = { unit: true, projects: ['chromium', 'phone', 'browser-only'], specs: [] }

describe('what a change can turn red', () => {
  it('is nothing for no change, documents, the Apple apps, the chart and what only GitHub builds', () => {
    expect(planFor([])).toEqual(nothing)
    expect(planFor(['docs/agents/core.md', 'context/architecture.md', 'AGENTS.md', 'apps/apple/bin/check', 'deploy/helm/tests/signed-in.sh', '.github/workflows/ci.yml', 'Dockerfile'])).toEqual(nothing)
  })

  it('is the unit tests for the README, whose pictures and links they hold against the diagram of Drillgram, and its journey too for the diagram and its site', () => {
    expect(planFor(['README.md'])).toEqual(unit)
    const journey = 'j198-drillgrams-own-diagram.spec.ts'
    expect(readdirSync(join(root, 'apps/web/e2e'))).toContain(journey)
    for (const file of ['docs/diagram/viewer.json', 'docs/diagram/context-dark.svg', 'deploy/pages/site.mjs']) expect(planFor([file]), file).toEqual({ unit: true, projects: [], specs: [journey] })
  })

  it('is the unit tests for a part of the core the web app does not call, and for a test', () => {
    expect(planFor(['packages/core/src/keeping/files.rs', 'packages/core/src/ocl/parse.rs', 'packages/core/src/sysml_text/parser.rs', 'packages/core/js/__tests__/session.spec.ts', 'docs/agents/core.md'])).toEqual(unit)
    expect(planFor(['apps/web/src/lib/__tests__/coreLog.spec.ts'])).toEqual(unit)
    expect(planFor(['packages/model/src/__tests__/a.spec.ts'])).toEqual(unit)
    expect(planFor(['deploy/licences/src/cli.ts'])).toEqual(unit)
    // What publishes: no build of the app has any of it.
    for (const file of ['deploy/release/publish-app.sh', 'deploy/release/app-notes.md']) expect(planFor([file]), file).toEqual(unit)
    // The licence texts of the core's crates: for the Apple app, the web app has its own list.
    expect(planFor(['packages/core/crates.txt'])).toEqual(unit)
    // What can be told of the Apple apps without a Mac.
    for (const file of ['apps/apple/core/Cargo.lock', 'apps/apple/DrillgramKit/Sources/DrillgramKit/Palette.swift', 'apps/apple/DrillgramKit/Sources/DrillgramKit/Theme.swift', 'apps/apple/DrillgramKit/Tests/DrillgramKitTests/PainterTests.swift']) expect(planFor([file]), file).toEqual(unit)
  })

  // Their own tests run while the image is built.
  it('is the journey that keeps a workspace in a git repository for what the server does that with, and the one without a server too for the rule both have', () => {
    const [journey, alone] = ['j199-sync-with-git.spec.ts', 'j200-sync-without-a-server.spec.ts']
    expect(readdirSync(join(root, 'apps/web/e2e'))).toEqual(expect.arrayContaining([journey, alone]))
    expect(planFor(['packages/core/src/together/mod.rs'])).toEqual({ unit: true, projects: [], specs: [journey, alone] })
    // How a page asks it, which the core that opens workspaces has as well.
    for (const file of ['packages/core/src/together_wasm.rs', 'packages/core/js/together.ts']) expect(planFor([file]), file).toEqual({ unit: true, projects: ['chromium'], specs: [alone] })
    for (const file of ['packages/git/src/sync.rs', 'packages/git/Cargo.lock', 'packages/git/tests/sync.rs', 'packages/sync/src/lib.rs', 'packages/sync/Cargo.lock']) expect(planFor([file]), file).toEqual({ unit: true, projects: [], specs: [journey] })
  })

  it('is the journey of an agent without a tab for what the server paints its pictures with', () => {
    const journey = 'j201-an-agent-without-a-tab.spec.ts'
    expect(readdirSync(join(root, 'apps/web/e2e'))).toContain(journey)
    for (const file of ['packages/paint/src/text.rs', 'packages/paint/Cargo.lock', 'packages/paint/fonts/sans-400.ttf']) expect(planFor([file]), file).toEqual({ unit: true, projects: [], specs: [journey] })
  })

  it('is Chromium too for the core that runs beside the model in the journeys, and draws and moves what is on the canvas', () => {
    for (const file of ['packages/core/src/session/edit.rs', 'packages/core/src/text/card.rs', 'packages/core/src/display/held.rs', 'packages/core/src/wasm/full.rs', 'packages/core/src/boxes.rs', 'packages/core/src/wasm.rs', 'packages/core/js/index.ts', 'packages/core/Cargo.lock']) expect(planFor([file]), file).toEqual({ unit: true, projects: ['chromium'], specs: [] })
  })

  it('leaves the slowest projects whole to GitHub, which runs them on every push before it deploys', () => {
    expect([...everything.projects, ...ON_GITHUB].sort()).toEqual([...PROJECTS].sort())
    const shares = readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8')
    for (const project of ON_GITHUB) expect(shares).toContain(`- part: ${project}\n`)
  })

  it('names the parts bin/ci-check has, each a job on GitHub', () => {
    const jobs = [...readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8').matchAll(/^ +- part: (\S+)$/gm)].map((found) => found[1])
    expect([...new Set(jobs)].sort()).toEqual(['core', 'unit', ...PROJECTS].sort())
    expect(readFileSync(join(root, 'bin/ci-check'), 'utf8')).toContain(`\nevery='${PROJECTS.join(' ')}'\n`)
  })

  it('gives GitHub shares of a part only where bin/ci-check takes them, all of them, and of every part that plays whole journeys in WebKit', () => {
    const jobs = [...readFileSync(join(root, '.github/workflows/ci.yml'), 'utf8').matchAll(/^ +- part: (\S+)\n(?: +shard: (\d)\/(\d)\n)?/gm)].map(([, part, share, of]) => ({ part, share, of }))
    const taken = readFileSync(join(root, 'bin/ci-check'), 'utf8')
    for (const { part, of } of jobs.filter(({ of }) => of)) {
      expect(taken, part).toContain(` ${part}\\ [1-9]/[1-9]`)
      const wanted = Array.from({ length: Number(of) }, (_, n) => `${n + 1}/${of}`)
      expect(jobs.filter((job) => job.part === part).map(({ share, of }) => `${share}/${of}`), part).toEqual(wanted)
    }
    // A job is cut off at 30 minutes, and these take longer in one.
    for (const part of ['webkit', 'tablet']) expect(jobs.filter((job) => job.part === part).length, part).toBeGreaterThan(1)
  })

  it('is every project with a server for the server', () => {
    expect(planFor(['apps/server/cmd/drillgram/main.go'])).toEqual({ unit: true, projects: ['chromium', 'phone'], specs: [] })
  })

  it('is everything for the app, the model, the engine, the check itself and a file no rule names', () => {
    for (const file of ['apps/web/src/main.ts', 'apps/web/src/assets/main.css', 'packages/model/src/index.ts', 'packages/model/src/uml/testing/xmiSchema.ts', 'packages/layout', 'packages/core/fonts/faces.json', 'packages/core/bin/build', 'bin/ci-check', 'apps/web/e2e/fixtures.ts', 'apps/web/e2e/pages/editor.ts', 'apps/web/e2e/Dockerfile', 'pnpm-lock.yaml', 'LICENSES/MIT.txt', 'something/new.txt']) expect(planFor([file]), file).toEqual(everything)
  })

  it('is the most any of the files asks for', () => {
    expect(planFor(['docs/a.md', 'packages/core/src/session/mod.rs', 'packages/core/src/boxes.rs']).projects).toEqual(['chromium'])
    expect(planFor(['docs/a.md', 'packages/core/src/boxes.rs', 'apps/web/src/main.ts'])).toEqual(everything)
  })

  it('is a journey that changed, in every project that does not run whole', () => {
    const journeys = ['apps/web/e2e/j3-drill-down.spec.ts', 'apps/web/e2e/j1-open-the-app.spec.ts']
    const specs = ['j1-open-the-app.spec.ts', 'j3-drill-down.spec.ts']
    expect(planFor(journeys)).toEqual({ unit: true, projects: [], specs })
    expect(planFor([...journeys, 'packages/core/src/boxes.rs'])).toEqual({ unit: true, projects: ['chromium'], specs })
    expect(planFor([...journeys, 'apps/web/src/main.ts'])).toEqual({ ...everything, specs })
    expect(planFor(journeys, () => false)).toEqual(unit)
  })
})

// What the rules of the core say is so.
describe('the parts of the core the journeys cannot see', () => {
  const read = (path: string) => readFileSync(join(root, path), 'utf8')
  const code = (folder: string, name: RegExp) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((path) => name.test(path) && !path.includes('__tests__'))
      .map((path) => join(folder, path))

  // The session has them for the tools an agent calls (constraints, imports, lessons), of which a hand on
  // the canvas asks none: what the web app asks of the core is below.
  it('are used by no module of the rest but the session and the boundary', () => {
    const folders = UNCALLED.join('|')
    const uses = code('packages/core/src', /\.rs$/)
      .filter((path) => !new RegExp(`src/(${folders}|session|wasm)/`).test(path) && !/src\/(wasm|lib|together_wasm)\.rs$/.test(path))
      .filter((path) => new RegExp(`\\b(crate|super)::(\\{[^}]*\\b)?(${folders})\\b`).test(read(path)))
    expect(uses).toEqual([])
  })

  it('are not called by the web app: it keeps logs in the core, reads others there, and on the canvas that paints its diagram has a picture and a session', () => {
    // The rule for two logs is asked in a build of its own, by the part that syncs with a repository (J200), and nothing else is there.
    const together = code('apps/web/src', /\.(ts|vue)$/).filter((path) => /['"]@drillgram\/core\/together/.test(read(path)))
    expect(together.sort()).toEqual(['apps/web/src/lib/git/sync.ts', 'apps/web/src/workers/gitSync.worker.ts'])
    for (const path of together) expect(read(path), path).not.toMatch(/['"]@drillgram\/core(?!\/together)/)
    const users = code('apps/web/src', /\.(ts|vue)$/).filter((path) => !together.includes(path) && /['"]@drillgram\/core/.test(read(path)))
    const canvas = ['CanvasThings.vue', 'cardsInHand.ts', 'coreView.ts', 'DisplayCanvas.vue', 'editorCanvas.ts', 'grip.ts', 'itemInHand.ts', 'lineInHand.ts', 'PaintedCanvas.vue', 'sizeInHand.ts', 'viewPicture.ts'].map((name) => `apps/web/src/components/canvas/${name}`)
    expect(users.sort()).toEqual([...canvas, 'apps/web/src/lib/canvasFile.ts', 'apps/web/src/lib/core.ts', 'apps/web/src/lib/coreCanvas.ts', 'apps/web/src/lib/coreFile.ts', 'apps/web/src/lib/modelBeside.ts', 'apps/web/src/lib/onCanvas.ts'].sort())
    // Those that start one of their own: for a landscape, and for what a browser kept from before the server.
    expect(code('apps/web/src', /\.(ts|vue)$/).filter((path) => /\bloadSmallCore\(/.test(read(path))).sort()).toEqual(['apps/web/src/lib/landscapes.ts', 'apps/web/src/lib/localWorkspace.ts'])
    const called = new Set(['landscapes', 'localWorkspace'].flatMap((name) => [...read(`apps/web/src/lib/${name}.ts`).matchAll(/(?:\bcore|loadSmallCore\(core\)\))\.(\w+)/g)].map((found) => found[1])))
    expect([...called].sort()).toEqual(['histories', 'landscapeOf', 'parseHistory'])
    // The client of the log it opens workspaces on (apps/web/src/lib/coreLog.ts); `onBroken` tells it that a core broke.
    const asked = new Set([...read('packages/core/js/workspaceLog.ts').matchAll(/\bcore\.(?!md)(\w+)/g)].map((found) => found[1]))
    expect([...asked].sort()).toEqual(['logs', 'onBroken'])
    // What a canvas needs of it is loaded, the log goes on in it, and the canvas is given where: who asks more of it has its folders leave `UNCALLED`.
    expect(code('apps/web/src', /\.(ts|vue)$/).filter((path) => /\bcanvas(There|State)\b/.test(read(path)))).toEqual(['apps/web/src/lib/coreCanvas.ts'])
    expect(code('apps/web/src', /\.(ts|vue)$/).filter((path) => /\bcanvas\?\.place\b/.test(read(path)))).toEqual(['apps/web/src/components/DiagramEditor.vue'])
    const onTheCanvas = new Set(users.filter((path) => path.includes('/components/')).flatMap((path) => [...read(path).matchAll(/\bcore!?\??\.(\w+)/g)].map((found) => found[1])))
    expect([...onTheCanvas].sort()).toEqual(['canvas', 'pictures', 'sessions'])
  })
})
