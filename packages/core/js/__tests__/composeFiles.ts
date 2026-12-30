// Seeded Compose files for `compare_with_compose` (#119, slice 4d): as people write them, with
// anchors and merge keys, lists and maps in either form, labels, comments and block texts, and the
// same with a character gone or put in anywhere, so that the core's reader of a part of YAML
// (src/import/compose_drift.rs) meets what the reference's reader refuses, and never answers where it reads otherwise.
type Random = () => number
const pick = <T>(random: Random, list: readonly T[]): T => list[Math.floor(random() * list.length)]!
const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => make(index))

const NAMES = ['web', 'api', 'db', 'cache', 'ride-api', 'session_cache', 'mail.sender', 'Order API', '"quoted"', "'it''s'", '12', '1.0', 'true', 'w\u{fc}rm', 'constructor'] as const
const IMAGES = ['nginx', 'postgres:16', 'ghcr.io/acme/shop-api:1.4@sha256:0123456789abcdef', 'docker.io/library/postgres:16', 'localhost:5000/team/app', 'redis:latest', '"acme/web:2"', "'acme/web:2'", '16', '1.10', '0x1F', '0o17', '1e3', '.5', '-0', 'true', 'null', '~', '', '""', '" padded "', 'library/redis', 'a@b@sha256:FF', 'a@x+y.z:0f', '@sha256:00', 'acme/api:${TAG:-latest}', '${IMAGE}', 'a#b', 'a #b', '.inf', '-.INF', '.nan', '1_000', '+5', '[a]', '{a: b}', '|', '*base', 'a: b', 'a:', '"a\\"b\\n"', '"\\x41"', '"a" b', 'latest:latest', 'registry:443/latest:latest', '9007199254740993', '\u{a0}nbsp'] as const
const LABELS = ['org.opencontainers.image.description', 'com.drillgram.description', 'traefik.enable', '"com.drillgram.description"'] as const
const WORDS = ['Serves the shop', '"Keeps: sessions"', "'a=b'", '5', '1.50', 'true', '', 'a=b=c', ' ', '# none', '>', 'x: y'] as const

/** What people write: the names, images and words that are whole and plain YAML where they stand. */
const PLAIN = {
  names: NAMES.filter((name) => !/["']|^true/.test(name)),
  images: IMAGES.filter((image) => !/^[[{|*]|^"a|: |:$|\\/.test(image) && !image.startsWith('@')),
  words: WORDS.filter((word) => !/^>|: y/.test(word)),
}
type Pools = { names: readonly string[]; images: readonly string[]; words: readonly string[] }

const nameOf = (raw: string) => (raw.startsWith('"') || raw.startsWith("'") ? raw.slice(1, -1).replace("''", "'") : raw)

/** Lines a service may have, each a list of lines without the indentation of the service. */
function parts(random: Random, step: string, others: readonly string[], { images, words }: Pools, plain: boolean): string[][] {
  const other = () => (random() < 0.96 && others.length > 0 ? pick(random, others) : 'nobody')
  const some = () => times(1 + Math.floor(random() * 3), other)
  const comment = () => (random() < 0.12 ? pick(random, plain ? [' # why', '  #', ' #a: b'] : [' # why', '  #', '#not one', ' #a: b']) : '')
  const dash = () => (random() < 0.3 ? '' : step)
  const listed = (key: string, items: string[]) => {
    const roll = random()
    if (roll < 0.35) return [`${key}: [${items.join(pick(random, [', ', ',', ' , ']))}${pick(random, ['', '', ','])}]${comment()}`]
    const at = dash()
    return [`${key}:${comment()}`, ...items.map((item) => `${at}- ${item}${comment()}`)]
  }
  const label = () => {
    const [key, value] = [pick(random, LABELS), pick(random, words)]
    return random() < 0.5 ? [`labels:`, `${step}${key}: ${value}${comment()}`, ...(random() < 0.5 ? [`${step}other: x`] : [])] : listed('labels', [random() < 0.8 ? `${nameOf(key)}=${nameOf(value)}` : `"${nameOf(key)}=${nameOf(value)}"`, 'other=1'])
  }
  const makers: (() => string[])[] = [
    () => [`image: ${pick(random, images)}${comment()}`],
    () => [`image: ${pick(random, images)}${comment()}`],
    () => pick(random, [['build: ./web'], ['build: .'], ['build:', `${step}context: ./api`, `${step}dockerfile: Dockerfile`], ['build:', `${step}dockerfile: x`], ['build: {context: ./x, target: dev}'], ['build:'], ['build: [a]'], ['build: { "context": "./y" }']]),
    () => listed('depends_on', some()),
    () => ['depends_on:', ...some().flatMap((name) => [`${step}${name}:`, `${step}${step}condition: service_healthy`])],
    () => listed('links', some().map((name) => (random() < 0.5 ? `"${nameOf(name)}:alias"` : `${name}:alias`))),
    label,
    label,
    () => [pick(random, ['<<: *base', '<<: *base', '<<: [*base, *more]', '<<: *nope', '"<<": *base', '<<: {image: x}', '<<: x', '<<:'])],
    () => ['environment:', `${step}- A=1`, `${step}- name: x`, `${step}  value: y`],
    () => ['environment:', `${step}A: "1"`, `${step}B: ${pick(random, ['*base', "''", '-1', '- 1', '%x', '@x', '`x`', '!x y', '&here x', '? x', ':x', ', x', 'a, b', '[x', 'x]', '"x', "x'", '*nope'])}`],
    () => [`command: ${pick(random, ['|', '>', '|-', '>+', '|2', '| # x'])}`, `${step}echo a: b`, pick(random, ['', `${step}  # not a comment`, `${step}- x`]), `${step}echo done`],
    () => ['command: a long', `${step}command`],
    () => [`command: ["sh", "-c", 'a, [b]']`],
    () => ['ports:', `${step}- "8080:80"`, `${step}- 443:443`, `${step}-`],
    () => ['healthcheck: {test: [CMD, "x"], interval: 5s}'],
    () => ['image: x', 'image: y'],
    () => pick(random, [['x'], ['- x'], [`${step}deeper: 1`], ['\ttab: 1'], ['key:value'], ['? a'], ['a : b'], ['"a" : b'], ['"a":b'], ['a: "b"#c'], ['a: b\t# c'], ['', '   ', '# only']]),
  ]
  // Mostly the plain ones: a file with anything odd in it is one case, not all of them.
  return times(1 + Math.floor(random() * 4), () => (random() < (plain ? 0.98 : 0.94) ? pick(random, makers.slice(0, 8)) : pick(random, makers))())
}

/** A Compose file: as people write it (`plain`), or with anything in it, most often cut or with a character gone or put in. */
export function composeText(random: Random, plain: boolean): string {
  const pools: Pools = plain ? PLAIN : { names: NAMES, images: IMAGES, words: WORDS }
  const step = pick(random, ['  ', '  ', '  ', '    ', ' '])
  const names = times(Math.floor(random() * 5) + (random() < 0.95 ? 1 : 0), () => pick(random, pools.names)).filter((name, at, all) => all.indexOf(name) === at || (!plain && random() < 0.05))
  const lines: string[] = []
  if (random() < 0.05) lines.push(pick(random, plain ? ['---'] : ['---', '%YAML 1.2', '--- # x', '--- a', '...', '\u{feff}']))
  if (random() < 0.2) lines.push('# A comment', '')
  if (random() < 0.4) lines.push(pick(random, ['name: shop', 'version: "3"', 'name:', 'x: &x 1']))
  const shared = random() < 0.5
  if (shared) lines.push(random() < 0.8 ? 'x-base: &base' : 'x-base: &base # shared', `${step}image: ${pick(random, pools.images)}`, `${step}labels:`, `${step}${step}com.drillgram.description: Shared`, ...(random() < 0.4 ? ['x-more: &more', `${step}<<: *base`, `${step}build: ./more`] : ['x-more: &more {build: ./more, image: z}']))
  if (plain || random() < 0.97) lines.push(pick(random, ['services:', 'services:', 'services:', 'services:', 'services:', 'services: # all', '"services":', 'services :']))
  for (const name of names) {
    if (random() < 0.05) lines.push('', `${step}# next`)
    const roll = random()
    if (plain && shared && roll < 0.2) lines.push(`${step}${name}:`, `${step}${step}<<: *base`, ...(roll < 0.1 ? [`${step}${step}image: ${pick(random, pools.images)}`] : []))
    else if (!plain && roll < 0.06) lines.push(`${step}${name}:${pick(random, ['', ' nginx', ' []', ' *base', ' {image: nginx}', ' ~', ' {}', ' &own', ' "x"', ' |'])}`)
    else {
      lines.push(`${step}${name}:${random() < 0.05 ? ' &own' : ''}`)
      for (const part of parts(random, step, names, pools, plain)) lines.push(...part.map((line) => `${step}${step}${line}`))
    }
  }
  if (random() < 0.3) lines.push('volumes:', `${step}data: {}`)
  if (!plain && random() < 0.05) lines.push(pick(random, ['services: {}', '...', '---', 'x', '- x', ' y: 1']))
  const text = lines.join(random() < 0.03 ? '\r\n' : '\n') + pick(random, ['\n', '\n', '', '\n\n', '  '])
  if (plain || random() < 0.2) return text
  return times(random() < 0.8 ? 1 : 3, () => 0).reduce((said) => broken(random, said), text)
}

/** A text cut, with a character gone, or with one put in, anywhere. */
function broken(random: Random, text: string): string {
  const at = Math.floor(random() * text.length)
  const put = pick(random, [' ', '\n', ':', '#', '-', '"', "'", '[', ']', '{', '}', ',', '&', '*', '!', '|', '>', '%', '@', '?', '\t', 'a', '\\', '\r', '\u{85}', '\u{2028}', ' #', ': ', '- '])
  return pick(random, [text.slice(0, at), text.slice(0, at) + text.slice(at + 1), text.slice(0, at) + put + text.slice(at)])
}
