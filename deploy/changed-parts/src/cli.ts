// `node deploy/changed-parts/src/cli.ts <base>`: what bin/ci-check has to run for what the
// working tree holds and <base> does not, as three lines for the shell (parts.ts, `Plan`): `unit=`
// (1 or nothing), `projects=` and `specs=` (names with spaces between). The files go to stderr, for the reader.
// Files git does not know yet count too: the check's image takes them in. Exits 2 when it cannot
// tell what changed.
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { planFor } from './parts.ts'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
const paths = (text: string) => text.split('\0').filter((path) => path !== '')

const base = process.argv[2]
if (!base) {
  process.stderr.write('changed-parts: give the commit to compare with: cli.ts <base>\n')
  process.exit(2)
}

let files: string[]
try {
  process.chdir(git('rev-parse', '--show-toplevel').trim())
  // Since the change left main: what main got meanwhile is not of this change.
  const since = git('merge-base', base, 'HEAD').trim()
  // A file that was renamed is both: gone from one place, new in another.
  files = [...paths(git('diff', '--name-only', '--no-renames', '-z', since)), ...paths(git('ls-files', '--others', '--exclude-standard', '-z'))]
} catch (error) {
  process.stderr.write(`changed-parts: cannot tell what changed since ${base}: ${(error as { stderr?: string }).stderr?.trim() || String(error)}\n`)
  process.exit(2)
}

files = [...new Set(files)].sort()
process.stderr.write(files.length > 0 ? `Changed since ${base}:\n${files.map((file) => `  ${file}\n`).join('')}` : `Nothing changed since ${base}.\n`)
const { unit, projects, specs } = planFor(files, existsSync)
process.stdout.write(`unit=${unit ? 1 : ''}\nprojects=${projects.join(' ')}\nspecs=${specs.join(' ')}\n`)
