// `node deploy/migrations-check/src/cli.ts <base> [<commit>]`: whether <commit> (default HEAD)
// keeps the rule of the server's migrations (check.ts) against <base>, the commit of main it
// goes onto. Exits 1 and says why when it does not, 2 when it cannot tell. bin/pre-push asks it
// before a push to GitHub, CI for every pull request and push to main (bin/migrations-check).
import { execFileSync } from 'node:child_process'
import { problems, type Change } from './check.ts'

const folder = 'apps/server/internal/store/migrations'
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const [base, commit = 'HEAD'] = process.argv.slice(2)
if (!base) {
  process.stderr.write('migrations-check: give the commit of main to check against: migrations-check <base> [<commit>]\n')
  process.exit(2)
}
for (const name of [base, commit]) {
  try {
    git('cat-file', '-e', `${name}^{commit}`)
  } catch {
    process.stderr.write(`migrations-check: there is no commit ${name} here. Fetch it first (git fetch origin ${name}).\n`)
    process.exit(2)
  }
}

// What the commit changed since it left main: main may have moved on since, with migrations the
// commit does not have yet. Without the history between them (a shallow clone, where the commit
// is main's next one or a merge onto it) that is base itself.
let since = base
try {
  since = git('merge-base', base, commit).trim()
} catch {
  // No common history here: compare with base.
}

const lines = (text: string) => text.split('\n').filter((line) => line !== '')
const released = lines(git('ls-tree', '--name-only', base, '--', `${folder}/`)).map((path) => path.slice(path.lastIndexOf('/') + 1))
const changes: Change[] = lines(git('diff', '--name-status', '--no-renames', since, commit, '--', folder)).map((line) => {
  const [status, path] = line.split('\t')
  return { status: status[0], name: path.slice(path.lastIndexOf('/') + 1) }
})

const found = problems(released, changes)
for (const problem of found) process.stderr.write(`migrations-check: ${problem}\n`)
process.exit(found.length === 0 ? 0 : 1)
