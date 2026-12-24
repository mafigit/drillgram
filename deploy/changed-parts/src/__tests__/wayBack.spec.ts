import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// Back to Vue Flow is one word, VITE_DISPLAY_CANVAS=0 (context/operations.md "Back to Vue Flow", #119), for one
// release: in the environment of what is built or checked by hand, and as a variable of the repository on GitHub.
// Here: nothing on the way to a build or to a journey keeps it to itself.
const root = fileURLToPath(new URL('../../../../', import.meta.url))
const text = (file: string) => readFileSync(join(root, file), 'utf8')
const WORD = 'VITE_DISPLAY_CANVAS'

/** What a part of the check hands to its container: a docker that only says what that would have of the word. */
const DOCKER = `docker() {
  if [ "$1" = run ]; then
    while [ $# -gt 0 ]; do
      if [ "$1" = -e ] && [ "$2" = ${WORD} ] && [ -n "\${${WORD}+set}" ]; then echo "in the container: $${WORD}"; fi
      shift
    done
  fi
}
export -f docker
exec bin/ci-check "$1"`

function check(part: string, asked: Record<string, string>) {
  const { [WORD]: _, ...env } = process.env
  const { status, stdout, stderr } = spawnSync('bash', ['-c', DOCKER, 'check', part], { cwd: root, env: { ...env, DRILLGRAM_CI_IMAGE: 'made', ...asked }, encoding: 'utf8' })
  expect(status, stderr).toBe(0)
  return stdout.trim()
}

describe('the way back to Vue Flow', () => {
  it('is heard in the container of the check, whichever part it is', () => {
    for (const part of ['chromium', 'webkit', 'core']) expect(check(part, { [WORD]: '0' }), part).toBe('in the container: 0')
    expect(check('chromium', {})).toBe('')
  })

  it('is one variable of the repository for all that GitHub checks and ships', () => {
    for (const file of ['.github/workflows/ci.yml', '.github/workflows/helm.yml', '.github/workflows/viewer.yml']) expect(text(file), file).toMatch(new RegExp(`^env:\\n(?: .*\\n)*?  ${WORD}: \\$\\{\\{ vars\\.${WORD} \\}\\}$`, 'm'))
    const builds = [...text('.github/workflows/helm.yml').matchAll(/docker buildx build (?:.*\\\n)*.*/g)].map(([build]) => build)
    expect(builds).toHaveLength(2)
    for (const build of builds) expect(build).toContain(`--build-arg ${WORD} `)
    expect(text('Dockerfile')).toMatch(new RegExp(`^ARG ${WORD}$`, 'm'))
  })
})
