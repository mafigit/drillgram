// `pnpm licences`: the licence gate, run by bin/ci-check. Lists the packages (npm, through pnpm),
// the crates of the layout engine, of the core, of the git client and of the server's two modules (through cargo) and the Go modules of the server (through
// go-licenses), the last two from the lists the check's image was built with where there are
// such, and fails when one is under a licence that licences.allow.json does not allow, or when
// the licence texts of the crates in our programs (crates.ts) are not those of what is linked.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { goModules, judge } from './licences.ts'
import type { Allowed, Package } from './licences.ts'
import { linked, outdated } from './crates.ts'
import type { Metadata } from './crates.ts'
import { NOTICES, metadataArgs, rustVersion } from './crates-files.ts'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../../..')
const allowed = JSON.parse(readFileSync(join(here, '../licences.allow.json'), 'utf8')) as Allowed
const run = (command: string, args: string[], cwd = root) => execFileSync(command, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] })

/** Every package of the workspace's node_modules, as pnpm lists them: by licence. */
function npmPackages(): Package[] {
  const listed = JSON.parse(run('pnpm', ['licenses', 'list', '--json'])) as Record<string, { name: string; versions: string[]; license?: string }[]>
  return Object.values(listed).flatMap((group) =>
    group.flatMap((found) => found.versions.map((version) => ({ name: found.name, version, licence: found.license === 'Unknown' ? undefined : found.license, from: 'npm' as const }))),
  )
}

/**
 * The crates of the layout engine, of the core, of the git client and of the server's modules, each among
 * its own, as `cargo metadata` lists them. The check's image has no cargo: there the lists were written
 * while they were built (apps/web/e2e/Dockerfile), and DRILLGRAM_CRATES, DRILLGRAM_CORE_CRATES,
 * DRILLGRAM_GIT_CRATES, DRILLGRAM_SYNC_CRATES and DRILLGRAM_PAINT_CRATES say where.
 */
const metadataOf = (given: string | undefined, manifest: string, target?: string) => {
  const text = given && existsSync(given) ? readFileSync(given, 'utf8') : run('cargo', [...metadataArgs({ target }), '--manifest-path', manifest])
  return JSON.parse(text) as Metadata
}
const engine = metadataOf(process.env.DRILLGRAM_CRATES, 'packages/layout/Cargo.toml')
const core = metadataOf(process.env.DRILLGRAM_CORE_CRATES, 'packages/core/Cargo.toml')
// Natively in no program that ships yet: once it is, its licences' texts are to go with it (NOTICES). In
// WebAssembly it is in the server's module.
const git = metadataOf(process.env.DRILLGRAM_GIT_CRATES, 'packages/git/Cargo.toml')
const sync = metadataOf(process.env.DRILLGRAM_SYNC_CRATES, NOTICES.sync.manifest, NOTICES.sync.target)
const paint = metadataOf(process.env.DRILLGRAM_PAINT_CRATES, NOTICES.paint.manifest, NOTICES.paint.target)

/** Every crate of them; one that several use counts once. */
function crates(): Package[] {
  const once = new Map([...engine.packages, ...core.packages, ...git.packages, ...sync.packages, ...paint.packages].map((crate) => [`${crate.name}@${crate.version}`, crate]))
  return [...once.values()].map((crate) => ({ name: crate.name, version: crate.version, licence: crate.license ?? undefined, from: 'crates' as const }))
}

/** The version of go-licenses that lists the modules; apps/web/e2e/Dockerfile runs the same. */
const GO_LICENSES = 'github.com/google/go-licenses/v2@v2.0.1'

/**
 * Every Go module that is in the server (apps/server), ours left out, as go-licenses finds
 * them: it reads each module's licence file. The check's image has no Go: there the list was
 * written while the server was built, and DRILLGRAM_GO_MODULES says where.
 */
function serverModules(): Package[] {
  const given = process.env.DRILLGRAM_GO_MODULES
  const template = join(here, '../go-modules.tpl')
  // It says on stderr which modules hold code that is not Go: of no use here.
  const list = () => execFileSync('go', ['run', GO_LICENSES, 'report', './...', '--ignore', 'github.com/mafigit/drillgram', '--template', template], { cwd: join(root, 'apps/server'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  return goModules(given && existsSync(given) ? readFileSync(given, 'utf8') : list())
}

const packages = [...npmPackages(), ...crates(), ...serverModules()]
const { problems, unused } = judge(packages, allowed)
for (const problem of problems) console.error(`Licence: ${problem}`)
for (const pattern of unused) console.error(`Licence: the exception for ${pattern} is needed by no package: take it out of licences.allow.json`)
if (problems.length > 0 || unused.length > 0) {
  console.error('Allow the licence or except the package in deploy/licences/licences.allow.json, with the reason; see docs/agents/licences.md.')
  process.exit(1)
}
const old = Object.entries({ engine, core, sync, paint }).flatMap(([name, metadata]) => {
  const { file } = NOTICES[name as keyof typeof NOTICES]
  return outdated(readFileSync(join(root, file), 'utf8'), linked(metadata), rustVersion(root)).map((what) => `${file}: ${what}`)
})
if (old.length > 0) {
  for (const problem of old) console.error(`Licence: ${problem}`)
  console.error('The licence texts of the crates in our programs are not those of what is linked: `pnpm licences:crates` writes them anew; see docs/agents/licences.md.')
  process.exit(1)
}
const count = (from: Package['from']) => packages.filter((found) => found.from === from).length
console.log(`Licences: ${count('npm')} npm packages, ${count('crates')} crates and ${count('go')} Go modules are under allowed licences.`)
