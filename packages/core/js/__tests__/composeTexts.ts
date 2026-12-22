// Docker Compose files for the differential of the core's reader of them (#119; importsCompose.spec.ts):
// those the tests of the model and of the web app read, as `pnpm corpus:record` wrote them down, and
// the journeys paste, the two in this repository, and three kinds of seeded ones: files as
// people write them (composeFiles.ts, which the tool `compare_with_compose` is tested with too),
// files whose services say what YAML can say in every form it has, where the answer shows it, and
// texts of YAML's signs put together anyhow, for what is wrong and on which line.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { composeText } from './composeFiles'
import { CORPUS } from './corpus'
import { pick, seeded, writtenIn } from './mermaidTexts'

export { pick, seeded }

type Random = () => number
const chance = (random: Random, of: number) => random() < of
const some = <T>(random: Random, most: number, make: () => T): T[] => Array.from({ length: Math.floor(random() * (most + 1)) }, make)

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url))

/** Every Compose file the tests and the journeys read, and this repository's own, each once. */
export function recordedCompose(): string[] {
  const read = (folder: string) => readdirSync(join(CORPUS, folder)).sort().map((name) => JSON.parse(readFileSync(join(CORPUS, folder, name), 'utf8')) as unknown)
  return [
    ...new Set([
      ...(read('compose') as string[][]).flat(),
      ...(read('imports') as [string, string][][]).flat().filter(([format]) => format === 'compose').map(([, text]) => text),
      ...writtenIn(/^\s*services\s*:/m),
      ...['compose.yaml', 'apps/web/src/tutorials/c4/compose.yaml'].map((file) => readFileSync(join(ROOT, file), 'utf8')),
    ]),
  ]
}

const WORDS = ['web', 'db', 'api', 'cache', 'x', 'nginx:1.27', 'postgres:16', 'ghcr.io/acme/api:latest', 'redis', 'a b', 'a  b', "it's", 'say "hi"', 'a: b', 'a #b', '#c', 'über', '日本', '😀', '1', '1.0', '007', '0o17', '0x1f', '1e3', '-0', '+5', '.5', '5.', '.inf', '-.INF', '.nan', 'true', 'False', 'yes', 'null', '~', '', '<<', '-', '- a', '? a', '[a', 'a]', '{', '}', ',', '&a', '*a', '!a', '%a', '@a', '`a', '|', '>', '---', '...', 'a\\b', 'tab\there', 'line\nbreak', 'two\n\nbreaks', ' lead', 'trail ', '\u{85}', '\u{a0}x', '\u{feff}', '\u{2028}', 'a:', ':a', '12345678901234567890', '0xffffffffffffffffff', '0o7777777777777777777777777', 'toString', '__proto__', 'constructor', 'services', 'latest:latest'] as const
const NAMES = ['web', 'db', 'api', 'cache', 'ride-api', 'Order API', 'a.b', '1', '2', '10', '1.0', '007', 'über', 'toString', 'constructor', 'length', 'x_y', 'X_Y', 'a b', 'a-b', 'a_b', '😀', 'compose_project'] as const

type Tree = string | number | boolean | null | Tree[] | { map: [Tree, Tree][] } | { raw: string }

/** The one file being written: what may be named, and how odd it is. */
interface Pen {
  random: Random
  odd: (of: number) => boolean
  anchors: string[]
  step: string
}

const quoted = (random: Random, text: string) =>
  JSON.stringify(text).replace(/[^\\]/gu, (c) => {
    if (c === '"' || !chance(random, 0.04)) return c
    const code = c.codePointAt(0)!
    if (code > 0xffff) return `\\U${code.toString(16).padStart(8, '0')}`
    return code > 0xff || chance(random, 0.5) ? `\\u${code.toString(16).padStart(4, '0')}` : `\\x${code.toString(16).padStart(2, '0')}`
  })

/** Whether a text is itself when it is written without quotes. */
const isPlain = (text: string, flow: boolean) => !/^[\s\-?:,[\]{}#&*!|>'"%@`]|^$|: |:$| #|\s$|[\n\r\t]|^\.\.\.|^\u{feff}/u.test(text) && !(flow && /[,[\]{}]/.test(text))

function scalar(pen: Pen, value: string | number | boolean | null, flow: boolean, indent: string): string {
  const { random } = pen
  if (typeof value !== 'string') return value === null ? pick(random, ['', '~', 'null', 'NULL']) : typeof value === 'boolean' ? pick(random, [`${value}`, `${value}`.toUpperCase()]) : `${value}`
  const roll = random()
  if (roll < 0.45 && isPlain(value, flow)) return value.replace(/ (?=\S)/g, () => (chance(random, 0.06) ? `\n${indent}  ${pick(random, ['', ' ', '\n'])}` : ' '))
  if (roll < 0.65 && !/[\n\r]/.test(value)) return `'${value.replace(/'/g, "''").replace(/ (?=\S)/g, () => (chance(random, 0.06) ? ` \n${indent}   ` : ' '))}'`
  if (roll < 0.8 && !flow && !/^\s|\r/.test(value) && value !== '') return `${pick(random, ['|', '>'])}${pick(random, ['', '-', '+', ...(pen.odd(0.3) ? ['2', '1-', '+3', '-9', '0', 'x', '--'] : [])])}${pick(random, ['', '', ' # why'])}\n${value.split('\n').map((line) => (line === '' ? '' : `${indent}${pen.step}${line}`)).join('\n')}${pick(random, ['', '\n', '\n\n'])}`
  return quoted(random, value).replace(/ (?=\S)/g, () => (chance(random, 0.05) ? pick(random, [`\n${indent}  `, `\\\n${indent}  `, `  \n\n${indent}  `]) : ' '))
}

const prefix = (pen: Pen, own: boolean): string => {
  const { random } = pen
  const tag = pen.odd(0.04) ? `${pick(random, ['!!str', '!!int', '!!float', '!!null', '!!bool', '!!map', '!!seq', '!', '!local', '!<tag:yaml.org,2002:str>', '!<x>', '!e!x', '!!', '!!nope', '!!%74x', '!!set', '!!binary', '!<', '!<!>'])} ` : ''
  if (!own || !chance(random, 0.12)) return tag
  const name = pick(random, ['a', 'b', 'base', 'x-1', ...(pen.odd(0.1) ? ['', 'a:', 'ü'] : [])])
  pen.anchors.push(name)
  return chance(random, 0.5) ? `&${name} ${tag}` : `${tag}&${name} `
}

const alias = (pen: Pen) => `*${pen.anchors.length > 0 && !pen.odd(0.05) ? pick(pen.random, pen.anchors) : pick(pen.random, ['a', 'nope'])}`

/** A value in flow style, on one line or more. */
function flowed(pen: Pen, tree: Tree, indent: string): string {
  const { random } = pen
  const gap = () => (chance(random, 0.08) ? pick(random, [`\n${indent}  `, `# why\n${indent} `, ' # why\n' + indent + '  ', '\t']) : pick(random, ['', ' ']))
  if (tree === null || typeof tree !== 'object') return `${prefix(pen, true)}${scalar(pen, tree, true, indent)}`
  if ('raw' in tree) return tree.raw
  const head = prefix(pen, true)
  if (Array.isArray(tree)) return `${head}[${gap()}${tree.map((one) => (chance(random, 0.08) ? alias(pen) : flowed(pen, one, indent))).join(`${gap()},${gap()}`)}${pick(random, ['', '', ',', gap()])}]`
  return `${head}{${gap()}${tree.map
    .map(([key, value]) => {
      const name = flowed(pen, key, indent)
      if (pen.odd(0.05)) return name
      return `${pen.odd(0.06) ? '? ' : ''}${name}${/["'\]}]$/.test(name) && chance(random, 0.2) ? ':' : pick(random, [': ', ': ', ' : '])}${chance(random, 0.08) ? alias(pen) : flowed(pen, value, indent)}`
    })
    .join(`${gap()},${gap()}`)}${pick(random, ['', '', ',', gap()])}}`
}

/** A value after `key:` or `-`, in block style or in flow style. */
function blocked(pen: Pen, tree: Tree, indent: string): string {
  const { random } = pen
  if (chance(random, 0.05)) return ` ${alias(pen)}${comment(pen)}`
  if (tree === null || typeof tree !== 'object') return ` ${prefix(pen, true)}${scalar(pen, tree, false, indent)}${comment(pen)}`
  if ('raw' in tree) return ` ${tree.raw}`
  const empty = Array.isArray(tree) ? tree.length === 0 : tree.map.length === 0
  if (empty || chance(random, 0.2)) return ` ${flowed(pen, tree, indent)}${comment(pen)}`
  const head = prefix(pen, true).trimEnd()
  return `${head && ` ${head}`}${comment(pen)}\n${lines(pen, tree, `${indent}${Array.isArray(tree) && chance(random, 0.3) ? '' : pen.step}`)}`
}

const comment = (pen: Pen) => (chance(pen.random, 0.06) ? pick(pen.random, [' # why', '  #', ' #a: b', '\t# x', ...(pen.odd(0.2) ? ['#x'] : [])]) : '')

/** The lines of a list or a map in block style. */
function lines(pen: Pen, tree: Tree[] | { map: [Tree, Tree][] }, indent: string): string {
  const { random } = pen
  const between = () => (chance(random, 0.06) ? pick(random, ['\n', `\n${indent}# next`, '\n# next', '\n\n', `\n${indent}   # in`]) : '')
  const made = Array.isArray(tree)
    ? tree.map((one) => `${indent}-${blocked(pen, one, indent)}`)
    : tree.map.map(([key, value]) => {
        const name = key !== null && typeof key === 'object' && 'raw' in key ? key.raw : key === null || typeof key !== 'object' ? `${prefix(pen, false)}${scalar(pen, key, false, indent)}` : flowed(pen, key, indent)
        if (/\n/.test(name) || pen.odd(0.04)) return `${indent}? ${name}\n${indent}:${blocked(pen, value, indent)}`
        return `${indent}${name}${pick(random, [':', ':', ':', ' :'])}${blocked(pen, value, indent)}`
      })
  return made.map((line, at) => (at === 0 ? line : `${between()}\n${line}`)).join('')
}

const word = (pen: Pen): Tree => (pen.odd(0.3) ? pick(pen.random, WORDS) : pick(pen.random, ['nginx', 'postgres:16', 'acme/api:1.4', 'x', 12, 1.5, true, null, 'two words', "it's"]))

/** A service: what a reader of Compose looks at, in its forms, and some it leaves. */
function service(pen: Pen, names: readonly string[]): Tree {
  const { random } = pen
  if (pen.odd(0.05)) return pick(random, [null, 'x', 5, [], { map: [] }] as Tree[])
  const list = () => some(random, 3, () => (pen.odd(0.06) ? word(pen) : pick(random, names)))
  const makers: (() => [Tree, Tree])[] = [
    () => ['image', word(pen)],
    () => ['image', word(pen)],
    () => ['build', pick(random, [() => word(pen), () => ({ map: [['context', word(pen)], ['target', 'dev']] }), () => ({ map: [] }), () => [word(pen)]] as (() => Tree)[])()],
    () => ['depends_on', list()],
    () => ['depends_on', { map: list().map((name): [Tree, Tree] => [name, { map: [['condition', 'service_healthy']] }]) }],
    () => ['links', list().map((name) => (chance(random, 0.5) ? `${String(name)}:alias` : name))],
    () => ['labels', { map: [[pick(random, ['org.opencontainers.image.description', 'com.drillgram.description']), word(pen)], ['x', word(pen)]] }],
    () => ['labels', [`com.drillgram.description=${String(pick(random, WORDS))}`, 'x=1', word(pen)]],
    () => ['environment', { map: some(random, 3, (): [Tree, Tree] => [word(pen), word(pen)]) }],
    () => ['command', [word(pen), word(pen)]],
    () => ['profiles', ['dev']],
    () => ['networks', { map: [['front', { map: [['aliases', ['a', 'b']]] }], ['back', null]] }],
    () => [{ raw: '<<' }, chance(random, 0.8) ? { raw: alias(pen) } : pick(random, [{ map: [['image', word(pen)]] }, [{ raw: alias(pen) }, { map: [['build', 'x']] }], null, 'x'] as Tree[])],
  ]
  return { map: some(random, 4, () => pick(random, makers)()) }
}

/** A Compose file that says its values in every form YAML has. */
function formed(random: Random, wild: boolean): string {
  const pen: Pen = { random, odd: (of) => wild && chance(random, of), anchors: [], step: pick(random, ['  ', '  ', '    ', ' ']) }
  const names = [...new Set([...some(random, 4, () => pick(random, wild ? NAMES : (['web', 'db', 'api', 'cache', 'ride-api', '1', '2'] as const))), 'web'])]
  const top: [Tree, Tree][] = []
  if (chance(random, 0.3)) top.push(['name', word(pen)])
  if (chance(random, 0.5)) {
    // What the services share.
    const shared = lines(pen, { map: [['image', word(pen)], ['labels', { map: [['com.drillgram.description', word(pen)]] }]] }, pen.step)
    top.push(['x-base', { raw: `&base\n${shared}` }])
    pen.anchors.push('base')
  }
  top.push(['services', { map: names.map((name): [Tree, Tree] => [name, service(pen, names)]) }])
  if (chance(random, 0.2)) top.push(['volumes', { map: [['data', null]] }])
  if (pen.odd(0.04)) top.push(['services', pick(random, [null, 'x', [{ map: [] }], { map: [] }] as Tree[])])
  const body = chance(random, 0.04) ? flowed(pen, { map: top }, '') : lines(pen, { map: top }, '')
  const before = pen.odd(0.15) ? pick(random, ['---\n', '--- # x\n', '%YAML 1.2\n---\n', '%YAML 1.3\n---\n', '%YAML 2\n---\n', '%YAML\n---\n', '%TAG !e! tag:x,2000:\n---\n', '%TAG !e!\n---\n', '%NOPE a\n---\n', '%YAML 1.2\n', '\u{feff}', '# first\n\n', '...\n', '--- ']) : ''
  const after = pick(random, ['', '\n', '\n', '\n\n', '\n# last', ...(pen.odd(0.2) ? ['\n...', '\n...\n# x', '\n---\n', '\n... x', '\n---\na: b', '\n...\n%X\n---', '\n ', '\n\t'] : [])])
  const text = `${before}${body}${after}`
  return chance(random, 0.04) ? text.replace(/\n/g, '\r\n') : text
}

const SIGNS = [' ', ' ', '  ', '\n', '\n', '\n  ', '\n    ', '\r\n', '\r', '\t', '\n\t', ':', ': ', ': ', ' : ', '- ', '-', '? ', '?', ',', ', ', '[', ']', '{', '}', '#', ' # c', '\n# c\n', '&a ', '&b\n', '&', '*a', '*b ', '*', '!', '!!str ', '!!int ', '!t ', '!!', '!<x> ', '|', '>', '|\n', '>-\n', '|2+\n', '"', '"', "'", "'", '"x"', "'y'", '"a\\nb"', '"\\q"', '"\\x4"', '"\\', '%', '%X', '\n%TAG a\n', '@', '`', '---', '\n---\n', '\n--- ', '...', '\n...\n', '<<: ', '<<: *a', 'a', 'b', 'a: b', 'a: ', '- a', 'web:', '1', '~', 'true', '\u{feff}', '\u{2028}', '\u{85}', '😀', '\u{2}', '\u{18}', '\u{1f}', '\0'] as const

/** YAML's signs one after another, alone or where a service or a value of one stands. */
function anyhow(random: Random): string {
  const soup = () => Array.from({ length: 1 + Math.floor(random() * 12) }, () => pick(random, SIGNS)).join('')
  return pick(random, [
    soup,
    () => `services:\n${soup()}`,
    () => `services:\n  web:\n    image: ${soup()}\n  db: {}`,
    () => `services:\n  web:\n    image: ${soup()}`,
    () => `services: {web: {image: ${soup()}}}`,
    () => `services:\n  web:\n    depends_on:${soup()}\n  a: {}\n  b: {}`,
    () => `x: ${soup()}\nservices:\n  web:\n    image: x\n    ${soup()}`,
  ])()
}

export const FORMS = ['people', 'formed', 'anyhow'] as const
export type Form = (typeof FORMS)[number]

/** A seeded file of a kind. */
export function madeCompose(random: Random, form: Form): string {
  if (form === 'people') return composeText(random, chance(random, 0.4))
  if (form === 'formed') return formed(random, chance(random, 0.5))
  // A half of a character of two is no text the tool can be given as JSON alike everywhere.
  return anyhow(random).replace(/\p{Surrogate}/gu, '\u{fffd}')
}
