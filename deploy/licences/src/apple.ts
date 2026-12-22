// apps/apple/bin/check: the Apple app shows the licence texts of packages/core/crates.txt, so its
// wrapper of the core (apps/apple/core) must link the crates that file names, in those versions.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { linkedByApple, outdated } from './crates.ts'
import type { Metadata } from './crates.ts'
import { NOTICES, rustVersion } from './crates-files.ts'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const wrapper = join(root, 'apps/apple/core')
const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--format-version', '1', '--locked', '--manifest-path', join(wrapper, 'Cargo.toml')], { cwd: wrapper, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) as Metadata
const problems = outdated(readFileSync(join(root, NOTICES.core.file), 'utf8'), linkedByApple(metadata), rustVersion(root))
if (problems.length > 0) {
  for (const problem of problems) console.error(`apps/apple/core: ${NOTICES.core.file}: ${problem}`)
  console.error('The app shows the licence texts of what it links: `pnpm licences:crates` writes them anew from packages/core, or take the versions packages/core takes in apps/apple/core/Cargo.lock.')
  process.exit(1)
}
console.log(`apps/apple/core links the ${linkedByApple(metadata).length} crates ${NOTICES.core.file} names.`)
