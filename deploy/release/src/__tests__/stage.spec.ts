import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Staging the viewer's npm package (deploy/release/stage-viewer.sh, from .github/workflows/viewer.yml):
// when Sigstore's transparency log refuses the provenance (TLOG_CREATE_ENTRY_ERROR, as it did on
// three of four runs on 2026-12-11), nothing has reached npm, so the same version is tried again.

const script = fileURLToPath(new URL('../../stage-viewer.sh', import.meta.url))
const rooms: string[] = []
afterEach(() => {
  for (const room of rooms.splice(0)) rmSync(room, { recursive: true, force: true })
})

/** Stages with an npm that answers each `npm stage publish` as the plan says, in turn. */
function stage(plan: ('staged' | 'tlog' | 'forbidden')[]) {
  const room = mkdtempSync(join(tmpdir(), 'drillgram-stage-'))
  rooms.push(room)
  writeFileSync(join(room, 'plan'), `${plan.join('\n')}\n`)
  writeFileSync(
    join(room, 'npm'),
    `#!/usr/bin/env bash
[ "$1" = --version ] && { echo 11.20.0; exit 0; }
echo "$*" >> "${room}/calls"
answer=$(sed -n "$(wc -l < "${room}/calls")p" "${room}/plan")
case "$answer" in
  staged) echo "+ drillgram-viewer@0.5.1"; exit 0 ;;
  tlog) echo "npm error code TLOG_CREATE_ENTRY_ERROR"; echo "npm error error creating tlog entry - (500) unexpected result from transparency log"; exit 1 ;;
  *) echo "npm error code E403"; exit 1 ;;
esac
`,
  )
  chmodSync(join(room, 'npm'), 0o755)
  const run = spawnSync('bash', [script], { cwd: room, encoding: 'utf8', env: { PATH: `${room}:${process.env.PATH}`, HOME: room, PAUSE: '0' } })
  const calls = existsSync(join(room, 'calls')) ? readFileSync(join(room, 'calls'), 'utf8').trim().split('\n') : []
  return { status: run.status, calls, said: run.stdout + run.stderr }
}

describe('stage-viewer.sh', () => {
  it('stages once when npm takes it', () => {
    expect(stage(['staged'])).toMatchObject({ status: 0, calls: ['stage publish'] })
  })

  it('tries again when the transparency log refuses the provenance, and says so', () => {
    const run = stage(['tlog', 'tlog', 'staged'])
    expect(run.status).toBe(0)
    expect(run.calls).toHaveLength(3)
    expect(run.said).toContain("Sigstore's transparency log refused the provenance (try 1 of 3)")
  })

  it('gives up after three refusals', () => {
    expect(stage(['tlog', 'tlog', 'tlog', 'staged'])).toMatchObject({ status: 1, calls: ['stage publish', 'stage publish', 'stage publish'] })
  })

  it('fails at once on any other error', () => {
    expect(stage(['forbidden', 'staged'])).toMatchObject({ status: 1, calls: ['stage publish'] })
  })
})
