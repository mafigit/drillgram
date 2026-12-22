// `pnpm licences:crates`: writes the licence texts of the crates in our programs (crates.ts) from
// the crates' sources, as cargo has them, and from the pages Rust's toolchain comes with. Needs
// cargo; run it when a crate or Rust itself is taken in another version.
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linked, standardLibrary, toPassOn, written } from './crates.ts'
import type { Metadata } from './crates.ts'
import { NOTICES, rustVersion } from './crates-files.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const run = (command: string, args: string[]) => execFileSync(command, args, { cwd: join(root, 'packages/core'), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })

const rust = rustVersion(root)
const library = join(run('rustc', ['--print', 'sysroot']).trim(), 'share/doc/rust')
const standard = standardLibrary(readFileSync(join(library, 'COPYRIGHT-library.html'), 'utf8'), rust, (id) => readFileSync(join(library, 'licenses', `${id}.txt`), 'utf8'))

for (const { manifest, file, about } of Object.values(NOTICES)) {
  const metadata = JSON.parse(run('cargo', ['metadata', '--format-version', '1', '--locked', '--manifest-path', join(root, manifest)])) as Metadata
  const crates = linked(metadata).map(({ name, version, licence, manifest }) => {
    const folder = dirname(manifest)
    const texts = toPassOn(readdirSync(folder)).map((one) => readFileSync(join(folder, one), 'utf8'))
    if (texts.length === 0) throw new Error(`${name} ${version} comes without a licence file: find its text and take it in by hand`)
    return { title: `${name} ${version} (${licence})`, texts }
  })
  writeFileSync(join(root, file), written(about, [...crates, standard]))
  console.log(`${file}: ${crates.length} crates and Rust's standard library ${rust}`)
}
