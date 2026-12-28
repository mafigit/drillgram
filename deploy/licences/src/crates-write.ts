// `pnpm licences:crates`: writes the licence texts of the crates in our programs (crates.ts) from
// the crates' sources, as cargo has them, and from the pages Rust's toolchain comes with. Needs
// cargo; run it when a crate or Rust itself is taken in another version.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ON_APPLE, linked, lockedIn, onApple, standardLibrary, toPassOn, written } from './crates.ts'
import type { Metadata, Notice } from './crates.ts'
import { NOTICES, metadataArgs, rustVersion } from './crates-files.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const run = (command: string, args: string[]) => execFileSync(command, args, { cwd: join(root, 'packages/core'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const rust = rustVersion(root)
const sysroot = run('rustc', ['--print', 'sysroot']).trim()
const library = join(sysroot, 'share/doc/rust')
const standard = standardLibrary(readFileSync(join(library, 'COPYRIGHT-library.html'), 'utf8'), rust, (id) => readFileSync(join(library, 'licenses', `${id}.txt`), 'utf8'))

/** The standard library as it is in the Apple app: with the crates of `ON_APPLE`, from cargo's sources. */
function onAppleToo(notice: Notice): Notice {
  const lock = join(sysroot, 'lib/rustlib/src/rust/library/Cargo.lock')
  if (!existsSync(lock)) throw new Error(`${lock} is missing: \`rustup component add rust-src\` for Rust ${rust} (docs/agents/licences.md)`)
  const registry = join(process.env.CARGO_HOME ?? join(homedir(), '.cargo'), 'registry/src')
  const sources = lockedIn(readFileSync(lock, 'utf8'), ON_APPLE).map(({ name, version }) => {
    const folder = (existsSync(registry) ? readdirSync(registry) : []).map((index) => join(registry, index, `${name}-${version}`)).find((one) => existsSync(one))
    if (!folder) throw new Error(`${name} ${version} of Rust's standard library is not among cargo's sources: fetch it (docs/agents/licences.md)`)
    return { name, version, files: readdirSync(folder), read: (file: string) => readFileSync(join(folder, file), 'utf8') }
  })
  return { ...notice, texts: [...notice.texts, ...onApple(sources)] }
}

/** Crates that come without a licence file, and where the text of theirs is: russh's have the Apache licence of their repository, as russh-util has. */
const ELSEWHERE: Record<string, string> = { russh: 'packages/git/russh-util/LICENSE', 'russh-cryptovec': 'packages/git/russh-util/LICENSE' }

// Those named on the command line (`pnpm licences:crates sync`), or all: the core's alone needs rust-src.
const named = process.argv.slice(2)
const unknown = named.filter((name) => !Object.hasOwn(NOTICES, name))
if (unknown.length > 0) throw new Error(`there is no program ${unknown.join(', ')}: ${Object.keys(NOTICES).join(', ')}`)
for (const [name, notice] of Object.entries(NOTICES)) {
  if (named.length > 0 && !named.includes(name)) continue
  const { manifest, file, about } = notice
  const metadata = JSON.parse(run('cargo', [...metadataArgs(notice), '--manifest-path', join(root, manifest)])) as Metadata
  const crates = linked(metadata).map(({ name, version, licence, manifest }) => {
    const folder = dirname(manifest)
    const own = toPassOn(readdirSync(folder)).map((one) => join(folder, one))
    const elsewhere = ELSEWHERE[name]
    const texts = (own.length === 0 && elsewhere !== undefined ? [join(root, elsewhere)] : own).map((one) => readFileSync(one, 'utf8'))
    if (texts.length === 0) throw new Error(`${name} ${version} comes without a licence file: find its text and take it in by hand`)
    return { title: `${name} ${version} (${licence})`, texts }
  })
  writeFileSync(join(root, file), written(about, [...crates, file === NOTICES.core.file ? onAppleToo(standard) : standard]))
  console.log(`${file}: ${crates.length} crates and Rust's standard library ${rust}`)
}
