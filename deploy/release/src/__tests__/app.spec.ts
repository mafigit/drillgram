import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Publishing the unsigned iPad and iPhone app (deploy/release/publish-app.sh, from
// .github/workflows/apple.yml): one release, `app`, holds the newest files and `apps.json`, the
// source that Sidelight, SideStore and AltStore read. What it offers must be there, as it says.
// The branch `app-source` holds the same source: Sidelight takes none from github.com itself.

const script = fileURLToPath(new URL('../../publish-app.sh', import.meta.url))
const rooms: string[] = []
afterEach(() => {
  for (const room of rooms.splice(0)) rmSync(room, { recursive: true, force: true })
})

/** GitHub with its releases and the branch `app-source` as folders, asked through a `gh` that writes down each call. */
function github() {
  const room = mkdtempSync(join(tmpdir(), 'drillgram-app-'))
  rooms.push(room)
  mkdirSync(join(room, 'bin'))
  const branch = join(room, 'app-source')
  mkdirSync(branch)
  writeFileSync(join(branch, 'apps.json'), 'the first one, put there by hand')
  writeFileSync(
    join(room, 'bin', 'gh'),
    `#!/usr/bin/env bash
set -euo pipefail
echo "$*" >> "${room}/calls"
if [ "$1" = api ]; then
  shift; put=; content=; sha=; to=; path=
  while [ $# -gt 0 ]; do case "$1" in
    --method) [ "$2" = PUT ] || exit 64; put=1; shift 2 ;;
    --jq) [ "$2" = .sha ] || exit 64; shift 2 ;;
    --silent) shift ;;
    -f) case "$2" in content=*) content=\${2#*=} ;; sha=*) sha=\${2#*=} ;; branch=*) to=\${2#*=} ;; message=?*) ;; *) exit 64 ;; esac; shift 2 ;;
    *) path=$1; shift ;;
  esac; done
  at="${branch}/apps.json"
  if [ -z "$put" ]; then
    [ "$path" = 'repos/someone/theirs/contents/apps.json?ref=app-source' ] || exit 64
    if [ -e "${room}/broken-ask" ]; then echo "HTTP 502" >&2; exit 1; fi
    git hash-object "$at"; exit
  fi
  [ "$path" = repos/someone/theirs/contents/apps.json ] && [ "$to" = app-source ] || exit 64
  if [ -e "${room}/broken-put" ]; then echo "HTTP 502" >&2; exit 1; fi
  [ "$sha" = "$(git hash-object "$at")" ] || { echo "HTTP 409" >&2; exit 1; }
  printf %s "$content" | base64 -d > "$at"
  exit
fi
[ "$1" = release ] || exit 64
what=$2; tag=$3; at="${room}/releases/$tag"; shift 3
if [ -e "${room}/broken-$what" ]; then echo "HTTP 502" >&2; exit 1; fi
case "$what" in
  create) mkdir -p "$at" ;;
  view) [ -d "$at" ] || { echo "release not found" >&2; exit 1; }; ls "$at" ;;
  download)
    while [ $# -gt 0 ]; do case "$1" in --pattern) name=$2; shift 2 ;; --output) to=$2; shift 2 ;; *) exit 64 ;; esac; done
    cp "$at/$name" "$to" ;;
  upload)
    over=; files=()
    for each in "$@"; do [ "$each" = --clobber ] && over=1 || files+=("$each"); done
    for file in "\${files[@]}"; do
      if [ -e "$at/$(basename "$file")" ] && [ -z "$over" ]; then echo "asset under the same name already exists" >&2; exit 1; fi
      cp "$file" "$at/"
    done ;;
  delete-asset) rm "$at/$1" ;;
  *) exit 64 ;;
esac
`,
  )
  chmodSync(join(room, 'bin', 'gh'), 0o755)
  const release = join(room, 'releases', 'app')
  const read = (name: string) => readFileSync(join(release, name))
  return {
    publish(build: number, bytes = `the app, build ${build}`) {
      const dist = join(room, 'dist')
      rmSync(dist, { recursive: true, force: true })
      mkdirSync(dist)
      writeFileSync(join(dist, 'Drillgram.ipa'), bytes)
      const facts = { bundleIdentifier: 'org.example.app', version: `0.1.${build}`, buildVersion: `${build}`, minOSVersion: '18.0' }
      writeFileSync(join(dist, 'app.json'), JSON.stringify(facts))
      const run = spawnSync('bash', [script, dist], {
        encoding: 'utf8',
        env: { PATH: `${join(room, 'bin')}:${process.env.PATH}`, HOME: room, GITHUB_SERVER_URL: 'https://github.com', GITHUB_REPOSITORY: 'someone/theirs', GITHUB_SHA: `${build}`.padStart(40, 'a') },
      })
      return { status: run.status, said: run.stdout + run.stderr }
    },
    breaks: (what: string) => writeFileSync(join(room, `broken-${what}`), ''),
    mends: (what: string) => rmSync(join(room, `broken-${what}`)),
    files: () => (existsSync(release) ? readdirSync(release).sort() : []),
    read,
    /** The source as the branch has it. */
    onBranch: () => readFileSync(join(branch, 'apps.json')),
    app: () => JSON.parse(read('apps.json').toString()).apps[0],
    calls: () => readFileSync(join(room, 'calls'), 'utf8').trim().split('\n'),
  }
}

const address = (name: string) => `https://github.com/someone/theirs/releases/download/app/${name}`

describe('publish-app.sh', () => {
  it('offers the app with the size and the checksum of the file that is there', () => {
    const hub = github()
    expect(hub.publish(7)).toMatchObject({ status: 0 })
    expect(hub.files()).toEqual(['Drillgram-0.1.7.ipa', 'apps.json'])
    const file = hub.read('Drillgram-0.1.7.ipa')
    expect(file.toString()).toBe('the app, build 7')
    expect(hub.app()).toMatchObject({
      bundleIdentifier: 'org.example.app',
      versions: [
        {
          version: '0.1.7',
          buildVersion: '7',
          minOSVersion: '18.0',
          downloadURL: address('Drillgram-0.1.7.ipa'),
          size: file.length,
          sha256: createHash('sha256').update(file).digest('hex'),
        },
      ],
    })
    expect(hub.app().versions[0].localizedDescription).toContain('aaaaaaa')
  })

  it("never takes the place of the newest release, whose address finds the Helm chart", () => {
    const hub = github()
    hub.publish(7)
    hub.publish(8)
    const made = hub.calls().filter((call) => call.startsWith('release create'))
    expect(made).toHaveLength(1)
    expect(made[0]).toContain('--latest=false')
  })

  it('offers the newest first by number and keeps three, their files alone', () => {
    const hub = github()
    for (const build of [8, 9, 10, 11]) expect(hub.publish(build).status).toBe(0)
    expect(hub.app().versions.map((each: { version: string }) => each.version)).toEqual(['0.1.11', '0.1.10', '0.1.9'])
    expect(hub.files()).toEqual(['Drillgram-0.1.10.ipa', 'Drillgram-0.1.11.ipa', 'Drillgram-0.1.9.ipa', 'apps.json'])
  })

  it('leaves a version that is out as it is, when its run is started again', () => {
    const hub = github()
    hub.publish(7)
    const before = hub.read('apps.json')
    expect(hub.publish(7, 'built once more').status).toBe(0)
    expect(hub.read('Drillgram-0.1.7.ipa').toString()).toBe('the app, build 7')
    expect(hub.read('apps.json')).toEqual(before)
  })

  it('finishes what a run before it left half done', () => {
    const hub = github()
    hub.publish(7)
    // The file went up, the source did not: no one is offered it, and the next try offers it.
    writeFileSync(join(rooms[0]!, 'releases', 'app', 'Drillgram-0.1.8.ipa'), 'half of it')
    expect(hub.publish(8).status).toBe(0)
    expect(hub.app().versions[0]).toMatchObject({ version: '0.1.8', size: hub.read('Drillgram-0.1.8.ipa').length })
    expect(hub.read('Drillgram-0.1.8.ipa').toString()).toBe('the app, build 8')
  })

  it.each(['download', 'view'])('changes nothing and fails when GitHub does not answer (%s)', (what) => {
    const hub = github()
    hub.publish(7)
    hub.breaks(what)
    expect(hub.publish(8).status).not.toBe(0)
    hub.mends(what)
    expect(hub.files()).toEqual(['Drillgram-0.1.7.ipa', 'apps.json'])
    expect(hub.app().versions).toHaveLength(1)
  })

  it('puts the same source on the branch, where Sidelight reads it', () => {
    const hub = github()
    for (const build of [8, 9, 10, 11]) {
      expect(hub.publish(build)).toMatchObject({ status: 0 })
      expect(hub.onBranch()).toEqual(hub.read('apps.json'))
    }
  })

  it('leaves the branch alone when it has the source already', () => {
    const hub = github()
    hub.publish(7)
    hub.publish(7)
    expect(hub.calls().filter((call) => call.startsWith('api --method PUT'))).toHaveLength(1)
  })

  it.each(['ask', 'put'])('fails when the branch cannot be written, and mends it when started again (%s)', (what) => {
    const hub = github()
    hub.publish(7)
    const before = hub.onBranch()
    hub.breaks(what)
    expect(hub.publish(8).status).not.toBe(0)
    expect(hub.onBranch()).toEqual(before)
    hub.mends(what)
    expect(hub.publish(8).status).toBe(0)
    expect(hub.onBranch()).toEqual(hub.read('apps.json'))
  })

  it('keeps the files the branch still offers while it cannot be written', () => {
    const hub = github()
    for (const build of [7, 8, 9]) hub.publish(build)
    hub.breaks('put')
    hub.publish(10)
    expect(hub.files()).toContain('Drillgram-0.1.7.ipa')
  })
})
