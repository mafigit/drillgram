// `node deploy/release/src/cli.ts [<tag prefix>] [-- <path>...]`: prints the version of the next
// release from the commits since the last `<prefix><version>` tag that HEAD has (`helm-v` when no
// prefix is given), counting only the commits that change the paths (git pathspecs, so
// `:(exclude)<path>` leaves one out); prints nothing when they make no release. CI asks it after
// every green commit on main: for the Helm chart and the hosted image (.github/workflows/helm.yml)
// and for the viewer's npm package (.github/workflows/viewer.yml). Needs the tags and the
// history: a clone of depth 1 has neither.
import { execFileSync } from 'node:child_process'
import { nextVersion } from './version.ts'

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

const args = process.argv.slice(2)
const split = args.indexOf('--')
const [prefix = 'helm-v'] = split === -1 ? args : args.slice(0, split)
const paths = split === -1 ? [] : args.slice(split + 1)

let last: string | undefined
try {
  last = git('describe', '--tags', '--abbrev=0', '--match', `${prefix}*`).trim()
} catch {
  // No release yet: every commit counts, from 0.0.0.
}
const range = last ? [`${last}..HEAD`] : ['HEAD']
// Each message ends with a NUL: a body can hold empty lines.
const messages = git('log', '--format=%B%x00', ...range, '--', ...paths)
  .split('\0')
  .map((message) => message.trim())
  .filter((message) => message !== '')
const next = nextVersion(last ? last.slice(prefix.length) : '0.0.0', messages)
if (next) process.stdout.write(`${next}\n`)
