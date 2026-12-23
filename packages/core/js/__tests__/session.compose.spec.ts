// The session in the core against the reference (#119, sessionWorld.ts), slice 4d: a Docker Compose
// file against the containers of a box (J100).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { startHistory } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { canonical, firstDifference } from '../canonical'
import { clientCounting } from './coreMeasure'
import { composeText } from './composeFiles'
import { seeded } from './byName'
import { core, measured, AT, bothOf, coreSaid, inBoth, handMade, coreUnported } from './sessionWorld'
import type { Said, Answered } from './sessionWorld'

// Slice 4d: a Docker Compose file against the containers of a box (J100).

/**
 * The fewest seeded files the core answers or refuses as the reference does, the fewest it answers, and
 * a ceiling for what it leaves of the 10,000 written as people write them: measured on 2026-12-22
 * 12,975 of 20,000, 9413 and 427. The rest are files broken or odd on purpose.
 */
const COMPOSE_FILES = 12_850
const COMPOSE_ANSWERED = 9_300
const COMPOSE_LEFT = 440

/** A software system with containers that a file's services may be, and one of another kind. */
const composed = () => {
  const inside = (id: string, name: string, technology?: string, kind = 'container') => ({ id, kind, name, parent: 'shop', ...(technology !== undefined && { technology }) })
  return handMade([
    { id: 'shop', kind: 'softwareSystem', name: 'Shop' }, inside('web', 'Web', 'build: ./web'), inside('api', 'api', 'acme/shop-api:1.3'), inside('order', 'Order API', 'Vue 3'), inside('ride', 'Ride API', 'postgres:16'),
    inside('mail', 'Mail Sender', 'acme/mailer:2'), inside('cache', 'cache'), inside('spa', 'Single-page app', 'Vue 3'), inside('odd', '12', ' Redis '), inside('part', 'db', 'postgres:16', 'component'), { id: 'empty', kind: 'softwareSystem', name: 'Empty' },
  ] as Workspace['model']['objects'])
}
const REAL_FILES = ['compose.yaml', 'apps/web/src/tutorials/c4/compose.yaml'].map((file) => readFileSync(new URL(`../../../../${file}`, import.meta.url), 'utf8'))

describe('the session in the core against sessionEditor, slice 4d: Compose files (#119)', () => {
  it('compares seeded Compose files with a system\'s containers as the reference does, or says that it cannot read them', async () => {
    const random = seeded(1201)
    const client = clientCounting(measured)
    const { reference, handle } = bothOf(startHistory(composed()), client.measure)
    const count = { answered: 0, refused: 0, left: 0, leftOfPlain: 0 }
    const words = new Map<string, number>()
    try {
      for (let file = 0; file < 20_000; file++) {
        const odd = file % 2 === 0
        const args = { box_id: random() < 0.95 ? 'shop' : 'empty', text: composeText(random, !odd) || '#' }
        const ours = coreSaid(core.sessions.tool(handle, 'compare_with_compose', args, { at: AT }))
        if ('unported' in ours) {
          count.left++
          if (!odd) count.leftOfPlain++
          continue
        }
        const theirs = await reference.call('compare_with_compose', args)
        if (canonical(ours) !== canonical(theirs)) expect.fail(`file ${file}: ${firstDifference(ours, theirs)}\n${args.text}`)
        if ('answer' in ours) count.answered++
        else {
          count.refused++
          const said = ours.refused.replace(/^Line \d+: /, '').replace(/The service [^]*? (is|depends)/, 'The service … $1').replace(/on [^]*, which/, 'on …, which')
          words.set(said, (words.get(said) ?? 0) + 1)
        }
      }
    } finally {
      core.sessions.free(handle)
    }
    console.log(`session compose: ${JSON.stringify(count)}; refused: ${JSON.stringify(Object.fromEntries(words))}`)
    expect(count.answered).toBeGreaterThan(COMPOSE_ANSWERED)
    expect(count.answered + count.refused).toBeGreaterThan(COMPOSE_FILES)
    // Of the files written as people write them the core leaves few.
    expect(count.leftOfPlain).toBeLessThan(COMPOSE_LEFT)
    expect([...words.keys()].sort()).toEqual(['"services" is a map of services', 'A Compose file has "services": none was found', 'A Compose file is a map with "services"', 'A service has no name', 'The service … depends on …, which the file does not have', 'The service … is no map', 'The service … is there twice'])
  }, 600_000)
})

describe('compare_with_compose by hand, with its refusals (#119)', () => {
  const compare = (text: unknown, box_id = 'shop') => ({ name: 'compare_with_compose', args: { box_id, text } })
  const refusedAs = (said: Said | undefined) => (said as { refused: string }).refused
  const file = `name: shop
services:
  web:
    build: ./web
    depends_on: [api]
  api:
    image: ghcr.io/acme/shop-api:1.4@sha256:0123456789abcdef
    labels:
      org.opencontainers.image.description: Serves the shop
    links:
      - "cache:redis"
  db:
    image: docker.io/library/postgres:16
    volumes:
      - data:/var/lib/postgresql/data
  cache:
    image: redis:latest
    labels:
      - com.drillgram.description=Keeps sessions
volumes:
  data: {}
`

  it('lists services missing from the model, containers the file does not have, and differing images', async () => {
    const said = await inBoth(composed(), [], [compare(file), compare(file, 'empty')])
    expect(said[0]).toEqual({ answer: { box_id: 'shop', differences: [
      { kind: 'differing', box: 'api', name: 'api', model: 'acme/shop-api:1.3', file: 'acme/shop-api:1.4' }, { kind: 'missing', service: 'db', technology: 'postgres:16' }, { kind: 'differing', box: 'cache', name: 'cache', file: 'redis' },
      { kind: 'extra', box: 'ride', name: 'Ride API', technology: 'postgres:16' }, { kind: 'extra', box: 'mail', name: 'Mail Sender', technology: 'acme/mailer:2' },
    ] } })
    expect((said[1] as Answered).answer['differences']).toHaveLength(4)
  })

  it('reads the Compose files of this repository, and what an anchor, a merge key and a block text give', async () => {
    const merged = 'x-base: &base\n  image: node:22\n  labels: &labels\n    com.drillgram.description: Shared\nservices:\n  worker:\n    <<: *base\n    command: |\n      run: it\n\n        # and that\n  api:\n    labels: *labels\n    <<: [*base]\n    image: acme/shop-api:1.3\n'
    const said = await inBoth(composed(), [], [...REAL_FILES.map((text) => compare(text)), compare(merged)])
    expect(said.map((one) => 'answer' in one)).toEqual([true, true, true])
    expect((said[2] as Answered).answer['differences']).toContainEqual({ kind: 'missing', service: 'worker', technology: 'node:22', description: 'Shared' })
  })

  it('names the first unknown service in the order JavaScript has the keys of a map, numbers first', async () => {
    const said = await inBoth(composed(), [], [compare('services:\n  web:\n    depends_on:\n      queue: {}\n      12: {}\n      7: {}\n'), compare('services:\n  web:\n    depends_on: [queue, 12, 7]\n')])
    expect(said.map(refusedAs)).toEqual(['Line 2: The service web depends on 7, which the file does not have', 'Line 2: The service web depends on queue, which the file does not have'])
  })

  it('takes this machine\'s registry off an image, as one with a dot or a port, and no folder', async () => {
    const images = ['localhost/acme/a:1', 'localhost:5000/b', 'ghcr.io/c', 'acme/d', 'localhosts/e']
    const said = await inBoth(composed(), [], [compare(`services:\n${images.map((image, at) => `  s${at}:\n    image: ${image}\n`).join('')}`, 'empty')])
    const missing = (said[0] as { answer: { differences: { technology: string }[] } }).answer.differences
    expect(missing.map((one) => one.technology)).toEqual(['acme/a:1', 'b', 'c', 'acme/d', 'localhosts/e'])
  })

  it('refuses what is no Compose file, naming the line, a box that is none and what is no text', async () => {
    const said = await inBoth(composed(), [], [
      compare('# nothing\n'), compare('\n- a\n'), compare('words'), compare('version: "3"\n'), compare('services:\n  - web\n'), compare('services:\n  web: nginx\n'), compare('services:\n  true:\n'),
      compare('services:\n  web:\n  api:\n  web:\n'), compare('services:\n  web:\n    depends_on: [db]\n'), compare(file, 'nobody'), compare(''), compare(5), { name: 'compare_with_compose', args: {} },
    ])
    expect(said.slice(0, 10).map(refusedAs)).toEqual([
      'Line 1: A Compose file is a map with "services"', 'Line 2: A Compose file is a map with "services"', 'Line 1: A Compose file is a map with "services"', 'Line 1: A Compose file has "services": none was found', 'Line 2: "services" is a map of services',
      'Line 2: The service web is no map', 'Line 2: A service has no name', 'Line 4: The service web is there twice', 'Line 2: The service web depends on db, which the file does not have', 'Unknown box: nobody.',
    ])
    expect(said.slice(10).every((one) => 'refused' in one)).toBe(true)
  })

  it('reads the lines people write in Compose files, and names the few it leaves', async () => {
    const lines = [
      'A: "a\\nb"', '- 8080:80', '- "8080:80"', '- ${HOME}/x:/y:ro', '- A=${B:-c}', '- --port=80', '- a=b # said', 'A: ${B:-c}', 'A: ${B:?must be set}', 'A: http://a:80/x?y=1#z', "A: 'it''s'", 'A: a, b', 'A: [a, b]', 'A: {a: b}',
      'A: ["CMD", "curl -f http://x || exit 1"]', 'A: ["CMD-SHELL", "pg_isready -U $${U}"]', 'A: ~', 'A: postgres://u:p@h/d', 'A: --port=80 --x', 'A: 0755', 'A: 2024-01-01', 'A: x  y', 'A: /x/[a-z]*', 'A: Host(`x.y`) && P("a")', 'A: 50%', 'A: <x>',
      'A: |\n        a: b\n        # c', 'A: >-\n        a\n        b', 'A:\n        - a\n        - b: c\n          d: e',
    ]
    const leaves = ['A: !reset null', '- a\n        b', 'A: *', 'A: @x', 'A: %x', 'A: a: b']
    const text = (line: string) => `services:\n  a:\n    image: x:1\n    foo:\n      ${line}\n`
    const left = (line: string) => !coreUnported(composed(), 'compare_with_compose', { box_id: 'shop', text: text(line) }).startsWith('not unported')
    expect(lines.filter(left)).toEqual([])
    const said = await inBoth(composed(), [], lines.map((line) => compare(text(line))))
    expect(said.every((one) => 'answer' in one)).toBe(true)
    expect(leaves.filter(left)).toEqual(leaves)
  })

  it('says what of YAML it does not read, and guesses nothing', () => {
    const left = (text: string) => coreUnported(composed(), 'compare_with_compose', { box_id: 'shop', text })
    for (const text of ['services:\n  web:\n    image: a\n      b\n', 'services: {web: {image: a},\n}\n', 'services:\n  web:\n    image: !x a\n', 'services:\n\tweb:\n', 'services:\n  web:\n    <<: *nobody\n', 'services: [a', 'a: b: c\n', 'services:\n   web:\n  api:\n', '%YAML 1.2\n---\nservices:\n', 'services:\n  web:\n    image: |\n      nginx\n', 'services:\n  web:\n    command: |\n          \n      run\n']) {
      expect(left(text), JSON.stringify(text)).toMatch(/^a Compose file with .+, which the core does not read: line \d+$/)
    }
  })
})
