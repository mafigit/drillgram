// The files of the crates' licence texts (crates.ts), and the Rust they are written for.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOW = `Written by \`pnpm licences:crates\`, never by hand. Where a crate may be taken under the MIT licence or
another, the MIT licence is the one given.`

export const NOTICES = {
  engine: {
    manifest: 'packages/layout/Cargo.toml',
    file: 'apps/web/engine-crates.txt',
    about: `The crates compiled into the layout engine (tidy-layout), with their licences.\n${HOW}`,
  },
  core: {
    manifest: 'packages/core/Cargo.toml',
    file: 'packages/core/crates.txt',
    about: `The crates compiled into Drillgram's core, which the Apple app links in, with their licences.\n${HOW} The source of the layout engine (tidy-layout, MPL-2.0) is at https://github.com/mafigit/tidy-layout.`,
  },
}

/** The Rust both are built with (packages/core/rust-toolchain.toml; the images name the same). */
export function rustVersion(root: string): string {
  const found = /^channel = "(.+)"$/m.exec(readFileSync(join(root, 'packages/core/rust-toolchain.toml'), 'utf8'))
  if (!found) throw new Error('packages/core/rust-toolchain.toml names no channel')
  return found[1]!
}
