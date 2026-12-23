// A Docker Compose file read for the tool `import_diagram` in the core (src/import/compose.rs and
// src/import/yaml/, #119) against the reference as the tool calls it, on the whole answer
// (importCompare.ts). The YAML in it is read as the npm package `yaml` reads it, so what is
// compared is that package too: what a scalar is, what an alias and `<<` bring in, and what is
// wrong with a text, in its words and on its line.
//
// The files (composeTexts.ts): every one the tests of the model and of the web app read, those the
// journeys paste, seeded ones of three kinds, and broken variants of all of them.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { FORMS, madeCompose, pick, recordedCompose, seeded } from './composeTexts'
import type { Form } from './composeTexts'
import { compared as comparedAs, expectFloors, loadReaders, printed, saidOf, tally, timed, times, whyLeft as left } from './importCompare'
import type { Floors, Tally } from './importCompare'
import { COMPOSE_REFUSALS, COMPOSE_SELDOM } from './composeLines'
import { drawnFor, picker } from './byName'
import { brokenText } from './mermaidTexts'

beforeAll(async () => {
  await loadReaders()
  // The package warns of every list or map that is a key; hundreds of them say nothing here.
  vi.spyOn(process, 'emitWarning').mockImplementation(() => {})
})

/** A refusal without what it names: `The service web is there twice` as `The service … is there twice`. */
const shapeOf = (said: string) =>
  said
    .replace(/^Line \d+: /, '')
    .replace(/^(Not a YAML token: |Unresolved alias \(.*?\): |Invalid escape sequence |Unresolved tag: |Could not resolve tag: |Not a valid tag: |Unsupported YAML version |Block scalar header includes extra characters: )[^]*$/, '$1…')
    .replace(/^(Unexpected \S+ token in YAML \w+: )[^]*$/, '$1…')
    .replace(/^The service [^]* (is there twice|is no map|depends on)( [^]*)?$/, (_, what: string) => `The service … ${what}`)
    .replace(/^The \S+ tag has/, 'The … tag has')
    .replace(/so \S+ is invalid/, 'so … is invalid')

/** What all tests of this file saw together, for the lists at the end. */
const seen = tally()
const compared = (text: string, what: string, into: Tally) => comparedAs('compose', text, what, 'compose', shapeOf, [into, seen])

const SEEDED: Record<Form, Floors> = {
  people: [5900, 9100, 60],
  formed: [2500, 11_600, 3500],
  anyhow: [930, 14_000, 50],
}

/** Why the core may leave a file at all. */
const UNPORTED = [
  'YAML 1.1',
  'YAML too deep in one another',
  'YAML with a tag beyond the core schema',
  'a key of YAML that is a list or a map',
  'a tag that JavaScript cannot decode, refused in its own words',
  'half of a character by its code',
  'services that are null, which JavaScript refuses in its own words',
  'words of an error with half a character',
]

/** Files with some thousand services, each with one it depends on. */
const LARGE: Record<string, (n: number) => string> = {
  'in blocks': (n) => ['name: shop', 'services:', ...times(n, (i) => `  s${i}:\n    image: ghcr.io/acme/service-${i}:1.${i}\n    labels:\n      com.drillgram.description: "Service ${i}"\n    depends_on:\n      - s${(i * 7 + 1) % n}`)].join('\n'),
  'in flow style, with aliases': (n) => `${times(4, (i) => `x${i}: &base${i} {image: "nginx:1", labels: [com.drillgram.description=x]}`).join('\n')}\nservices: {${times(n, (i) => `s${i}: {<<: *base${i % 4}, depends_on: {s${(i * 7 + 1) % n}: {condition: service_started}}}`).join(', ')}}`,
}

describe('a Docker Compose file read for an import in the core against the reference (#119)', { timeout: Number(process.env.IMPORT_ROUNDS ?? 0) > 30_000 ? 7_200_000 : 600_000 }, () => {
  it('reads every file of the reference’s tests and of the journeys as the reference does', () => {
    const found = tally()
    for (const [n, text] of [...recordedCompose(), ...COMPOSE_SELDOM].entries()) compared(text, `file ${n}`, found)
    printed('recorded', found)
    expectFloors(found, { compose: [12, 65, 0] })
  })

  it('reads broken variants of them as the reference does, or refuses them in its words', () => {
    const found = tally()
    const texts = [...recordedCompose(), ...COMPOSE_SELDOM]
    const other = picker(texts)
    for (const [n, text] of texts.entries()) {
      const random = drawnFor(`broken ${text}`)
      for (let variant = 0; variant < 60; variant++) {
        let made = brokenText(random, text, other(random))
        while (random() < 0.25) made = brokenText(random, made, other(random))
        compared(made, `file ${n}, variant ${variant}`, found)
      }
    }
    printed('broken', found)
    expectFloors(found, { compose: [300, 4300, 20] })
  })

  it.each(FORMS)('reads seeded files of the kind %s as the reference does, and broken variants of them', (form) => {
    const found = tally()
    const random = seeded(2000 + FORMS.indexOf(form))
    let last = ''
    for (let n = 0; n < Number(process.env.IMPORT_ROUNDS ?? 20_000); n++) {
      const text = madeCompose(random, form)
      compared(text, `${form} ${n}`, found)
      if (n % 2 === 0) compared(brokenText(random, text, last), `${form} ${n}, broken`, found)
      last = text
    }
    printed(form, found)
    expectFloors(found, { compose: SEEDED[form] })
  })

  it('refuses a file in all the words the reference has, and leaves only what is listed', () => {
    // Both ways: words the reference has new are added to the list.
    expect(saidOf(seen.refusals, 'compose').sort()).toEqual([...COMPOSE_REFUSALS].sort())
    // No diagram of a Compose file leaves anything out.
    expect([...seen.left.keys()]).toEqual([])
    expect([...seen.unported.keys()].filter((why) => !UNPORTED.includes(why))).toEqual([])
  })

  it.each(Object.keys(LARGE))('reads a large file, %s, as the reference does', (what) => {
    const text = LARGE[what]!(2000)
    const found = tally()
    compared(text, what, found)
    expect(found.counts.compose!.read).toBe(1)
    timed('compose', text, what)
  })

  it('reads what stands deep in one another as far as it says, and says so beyond', () => {
    const maps = (n: number) => `services: {}\nx: ${'{a: '.repeat(n)}1${'}'.repeat(n)}`
    const lists = (n: number) => `services: {}\nx:\n ${'- '.repeat(n)}1`
    for (const text of [maps(60), lists(60)]) {
      const found = tally()
      compared(text, 'nested', found)
      expect(found.counts.compose!.read, text.slice(0, 40)).toBe(1)
    }
    // At once, whatever the depth: the reference's stack is at its end somewhere below.
    for (const text of [maps(5000), lists(5000), maps(200_000), `services: ${'['.repeat(200_000)}`]) expect(left('compose', text), text.slice(0, 40)).toBe('YAML too deep in one another')
    // A map that brings itself in.
    expect(left('compose', 'x: &a {<<: *a}\nservices: {}')).toBe('YAML too deep in one another')
  })

  it('leaves what JavaScript answers in ways of its own', () => {
    for (const [text, why] of [
      ['services: {}\nx: !!set {a}', 'YAML with a tag beyond the core schema'],
      ['services: {}\nx: !!binary aGk=', 'YAML with a tag beyond the core schema'],
      ['services: {}\n[a]: b', 'a key of YAML that is a list or a map'],
      ['%YAML 1.1\n---\nservices: {}', 'YAML 1.1'],
      ['services: {a: {image: "\\ud83d"}}', 'half of a character by its code'],
      ['services: {a: }\nservices:', 'services that are null, which JavaScript refuses in its own words'],
      ['services: {}\nx: !!%ff a', 'a tag that JavaScript cannot decode, refused in its own words'],
      [`x: &a [${'[], '.repeat(5000)}]\ny: [${'*a, '.repeat(5000)}]\nservices: {}`, 'YAML whose aliases take too long to count'],
      ['services: {a: {image: \ud83d}}', 'a text with half of a character'],
    ] as const)
      expect(left('compose', text), text.slice(0, 60)).toBe(why)
  })
})
