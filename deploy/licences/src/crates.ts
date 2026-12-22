// The licence texts of the crates that are compiled into a program of ours: the layout engine's
// go into every build of the web app, the core's into the Apple app. `pnpm licences:crates`
// writes them to a file each (crates-write.ts), which is in the repository, for a build has no
// cargo and no sources of crates; `pnpm licences` fails when a file no longer names what is linked.

export interface Metadata {
  packages: { id: string; name: string; version: string; license?: string | null; manifest_path: string; targets: { kind: string[] }[] }[]
  resolve: { root: string | null; nodes: { id: string; deps: { pkg: string; dep_kinds: { kind: string | null }[] }[] }[] } | null
}

export interface Crate {
  name: string
  version: string
  licence: string
  manifest: string
}

/** What is in the program: the crates its own code needs when it runs, on any target. Not itself, and nothing that runs only while building (macros, build scripts, tests). */
export function linked(metadata: Metadata): Crate[] {
  const packages = new Map(metadata.packages.map((one) => [one.id, one]))
  const nodes = new Map((metadata.resolve?.nodes ?? []).map((node) => [node.id, node]))
  const root = metadata.resolve?.root
  if (!root) throw new Error('cargo metadata names no crate at the root')
  const seen = new Set([root])
  const found: Crate[] = []
  for (const id of seen) {
    for (const { pkg, dep_kinds } of nodes.get(id)?.deps ?? []) {
      const one = packages.get(pkg)
      if (!one || seen.has(pkg) || !dep_kinds.some((dep) => dep.kind === null) || one.targets.some((target) => target.kind.includes('proc-macro'))) continue
      seen.add(pkg)
      found.push({ name: one.name, version: one.version, licence: one.license ?? 'no licence stated', manifest: one.manifest_path })
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.version.localeCompare(b.version, 'en'))
}

/** The licence files of a crate to pass on, of all its files: where it may be taken under the MIT licence or another, that one, and what else it says. */
export function toPassOn(files: readonly string[]): string[] {
  const licences = files.filter((file) => /^(licen[cs]e|copying|copyright|notice|unlicense)([.-].*)?$/i.test(file)).sort()
  if (!licences.some((file) => /^licen[cs]e-mit/i.test(file))) return licences
  return licences.filter((file) => !/^(licen[cs]e-(apache|zlib)|unlicense|copying)/i.test(file))
}

export interface Notice {
  /** `name version (licence)`: `outdated` reads it again. */
  title: string
  texts: string[]
}

const BETWEEN = `\n\n${'-'.repeat(72)}\n\n`

export function written(about: string, notices: readonly Notice[]): string {
  const sections = notices.map(({ title, texts }) => [title, ...texts].map((text) => text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim()).join('\n\n'))
  return `${[about, ...sections].join(BETWEEN)}\n`
}

/** `name version` of every notice of a file. */
const titled = (text: string) =>
  text
    .split(BETWEEN)
    .slice(1)
    .map((section) => section.split('\n', 1)[0]!.replace(/ \(.*$/, ''))

export const STANDARD_LIBRARY = "Rust's standard library"

/** What a file of notices misses and what it names that is not linked any more, in words. */
export function outdated(text: string, crates: readonly Crate[], rust: string): string[] {
  const has = new Set(titled(text))
  const wanted = new Set([...crates.map((crate) => `${crate.name} ${crate.version}`), `${STANDARD_LIBRARY} ${rust}`])
  return [...[...wanted].filter((one) => !has.has(one)).map((one) => `${one} is missing`), ...[...has].filter((one) => !wanted.has(one)).map((one) => `${one} is linked no more`)]
}

const plain = (html: string) =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')

/**
 * The crates in the standard library that end up in a program of ours, not those of `test`, of its
 * building and of other systems. Four more read a crash's addresses in the Apple app (`ON_APPLE`);
 * Rust's page has none of them, so the core's file takes them from their sources (`onApple`).
 */
const IN_STANDARD_LIBRARY = ['cfg-if', 'dlmalloc', 'gimli', 'hashbrown', 'libc', 'memchr', 'rustc-demangle']

/** The notice of the standard library, from the page Rust ships with it (COPYRIGHT-library.html) and its folder of licence texts. */
export function standardLibrary(page: string, rust: string, licence: (id: string) => string): Notice {
  const [head, ...crates] = page.split('\u{1f4e6} ')
  const inTree = plain(head!.slice(head!.lastIndexOf('In-tree files')))
  const holders = [...new Set([...inTree.matchAll(/Copyright: *(.+)/g)].map((found) => found[1]!.trim()))]
  if (holders.length === 0) throw new Error("Rust's page of copyright notices names no holder: it has another form now")
  const parts = IN_STANDARD_LIBRARY.flatMap((name) => {
    // The page names some in several versions, and not which of them is used where.
    const versions = crates.filter((one) => one.startsWith(`${name}-`) && /^\d/.test(one.slice(name.length + 1)))
    if (versions.length === 0) throw new Error(`Rust's page of copyright notices has no crate ${name}`)
    return versions.map((crate) => {
      const who = plain(crate.slice(0, crate.indexOf('<'))).trim()
      // Each file is a <summary> with its name and a <pre> with its text.
      const files = new Map([...crate.matchAll(/<summary[^>]*>([\s\S]*?)<\/summary>\s*<pre[^>]*>([\s\S]*?)<\/pre>/g)].map((found) => [plain(found[1]!).trim(), plain(found[2]!)]))
      const texts = toPassOn([...files.keys()]).map((file) => files.get(file)!.trim())
      if (texts.length === 0) throw new Error(`Rust's page of copyright notices has no licence text for ${who}`)
      return `${who}, in ${STANDARD_LIBRARY}:\n\n${texts.join('\n\n')}`
    })
  })
  return {
    title: `${STANDARD_LIBRARY} ${rust} (MIT OR Apache-2.0, its tables of Unicode Unicode-3.0)`,
    texts: [holders.map((holder) => `Copyright: ${holder}`).join('\n'), licence('MIT'), licence('Unicode-3.0'), ...parts],
  }
}

/**
 * The crates of the standard library that read a crash's addresses in a program built for Apple's
 * systems, which Rust's page of notices leaves out. The core's file, which the Apple app shows,
 * names them from their own sources, in the versions the library's lock file takes (rust-src).
 */
export const ON_APPLE = ['addr2line', 'adler2', 'miniz_oxide', 'object']

/** The versions of these crates a Cargo.lock takes, every one it names. */
export function lockedIn(lock: string, names: readonly string[]): { name: string; version: string }[] {
  const all = [...lock.matchAll(/^\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/gm)].map((found) => ({ name: found[1]!, version: found[2]! }))
  return names.flatMap((name) => {
    const versions = all.filter((one) => one.name === name)
    if (versions.length === 0) throw new Error(`the standard library's Cargo.lock has no crate ${name}`)
    return versions
  })
}

/** A crate's source as cargo keeps it: its files' names, and a way to read one. */
export interface Source {
  name: string
  version: string
  files: string[]
  read: (file: string) => string
}

/** The parts of the standard library's notice for those crates on Apple's systems, from their sources. */
export function onApple(sources: readonly Source[]): string[] {
  return sources.map(({ name, version, files, read }) => {
    const texts = toPassOn(files).map((file) => read(file).trim())
    if (texts.length === 0) throw new Error(`${name} ${version} comes without a licence file: find its text and take it in by hand`)
    return `${name}-${version}, in ${STANDARD_LIBRARY} on Apple's systems:\n\n${texts.join('\n\n')}`
  })
}

/** What the Apple app's wrapper of the core (apps/apple/core) links: the core's crates, the core left out. */
export function linkedByApple(metadata: Metadata): Crate[] {
  return linked(metadata).filter((crate) => crate.name !== 'drillgram-core')
}
