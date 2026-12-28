import { describe, expect, it } from 'vitest'
import { ON_APPLE, linked, linkedByApple, lockedIn, onApple, outdated, standardLibrary, toPassOn, written } from '../crates.ts'
import type { Metadata } from '../crates.ts'

const crate = (name: string, version: string, kind = 'lib') => ({ id: `${name}@${version}`, name, version, license: 'MIT', manifest_path: `/${name}/Cargo.toml`, targets: [{ kind: [kind] }] })
const uses = (pkg: string, ...kinds: (string | null)[]) => ({ pkg, dep_kinds: kinds.map((kind) => ({ kind })) })

const METADATA: Metadata = {
  packages: [crate('ours', '0.1.0'), crate('serde', '1.0.0'), crate('serde_derive', '1.0.0', 'proc-macro'), crate('syn', '3.0.0'), crate('memchr', '2.8.3'), crate('cc', '1.0.0'), crate('proptest', '1.0.0'), crate('both', '1.0.0')],
  resolve: {
    root: 'ours@0.1.0',
    nodes: [
      { id: 'ours@0.1.0', deps: [uses('serde@1.0.0', null), uses('cc@1.0.0', 'build'), uses('proptest@1.0.0', 'dev'), uses('both@1.0.0', 'dev', null)] },
      { id: 'serde@1.0.0', deps: [uses('serde_derive@1.0.0', null), uses('memchr@2.8.3', null)] },
      { id: 'serde_derive@1.0.0', deps: [uses('syn@3.0.0', null)] },
      { id: 'memchr@2.8.3', deps: [uses('serde@1.0.0', null)] },
    ],
  },
}

describe('the crates in a program', () => {
  it('are those its code needs when it runs, through others too: no macro, nothing for building or tests, not itself', () => {
    expect(linked(METADATA).map(({ name, version }) => `${name} ${version}`)).toEqual(['both 1.0.0', 'memchr 2.8.3', 'serde 1.0.0'])
  })

  it('are none of our own, whose licence is the repository\'s, but what those link', () => {
    const module: Metadata = {
      packages: [crate('drillgram-sync', '0.1.0'), crate('drillgram-git', '0.1.0'), crate('russh', '0.67.1')],
      resolve: {
        root: 'drillgram-sync@0.1.0',
        nodes: [
          { id: 'drillgram-sync@0.1.0', deps: [uses('drillgram-git@0.1.0', null)] },
          { id: 'drillgram-git@0.1.0', deps: [uses('russh@0.67.1', null)] },
        ],
      },
    }
    expect(linked(module).map(({ name }) => name)).toEqual(['russh'])
  })
})

describe('the licence files to pass on', () => {
  it('are the MIT licence where it may be chosen, and what else a crate says of its code', () => {
    expect(toPassOn(['Cargo.toml', 'LICENSE-APACHE', 'LICENSE-MIT', 'src'])).toEqual(['LICENSE-MIT'])
    expect(toPassOn(['COPYING', 'LICENSE-MIT', 'UNLICENSE'])).toEqual(['LICENSE-MIT'])
    expect(toPassOn(['LICENSE-APACHE.md', 'LICENSE-MIT.md', 'LICENSE-ZLIB.md'])).toEqual(['LICENSE-MIT.md'])
    expect(toPassOn(['COPYRIGHT', 'LICENSE-APACHE', 'LICENSE-MIT', 'LICENSE-UNICODE'])).toEqual(['COPYRIGHT', 'LICENSE-MIT', 'LICENSE-UNICODE'])
  })

  it('are all there are where no MIT licence is beside them', () => {
    expect(toPassOn(['LICENSE', 'NOTICE', 'README.md', 'licenses.rs'])).toEqual(['LICENSE', 'NOTICE'])
    expect(toPassOn(['LICENSE.txt'])).toEqual(['LICENSE.txt'])
    expect(toPassOn(['LICENSE-APACHE'])).toEqual(['LICENSE-APACHE'])
    expect(toPassOn(['README.md'])).toEqual([])
  })
})

const NOTICES = [
  { title: 'both 1.0.0 (MIT)', texts: ['One'] },
  { title: 'memchr 2.8.3 (Unlicense OR MIT)', texts: ['Copyright 2015 (somebody)\r\nTwo  \r\n', 'Three'] },
  { title: 'serde 1.0.0 (MIT)', texts: ['Four'] },
  { title: "Rust's standard library 1.99.1 (MIT)", texts: ['Five'] },
]

describe('a file of notices', () => {
  const text = written('About.', NOTICES)

  it('gives each crate with its texts, lines ending alike', () => {
    expect(text).toContain(`${'-'.repeat(72)}\n\nmemchr 2.8.3 (Unlicense OR MIT)\n\nCopyright 2015 (somebody)\nTwo\n\nThree\n\n${'-'.repeat(72)}`)
    expect(text.startsWith('About.\n\n')).toBe(true)
    expect(text.endsWith('Five\n')).toBe(true)
  })

  it('is up to date when it names what is linked, and says what it misses or has too much', () => {
    expect(outdated(text, linked(METADATA), '1.99.1')).toEqual([])
    expect(outdated(text, [...linked(METADATA), { name: 'log', version: '0.4.0', licence: 'MIT', manifest: '' }], '1.99.1')).toEqual(['log 0.4.0 is missing'])
    expect(
      outdated(
        text,
        linked(METADATA).filter(({ name }) => name !== 'both'),
        '2.0.0',
      ),
    ).toEqual(["Rust's standard library 2.0.0 is missing", 'both 1.0.0 is linked no more', "Rust's standard library 1.99.1 is linked no more"])
  })
})

describe("the notice of Rust's standard library", () => {
  const part = (name: string, files: Record<string, string>) =>
    `<h3>\u{1f4e6} ${name}</h3><p>License</p>${Object.entries(files)
      .map(([file, text]) => `<details><summary><code>${file}</code></summary>\n<pre>\n${text}</pre></details>`)
      .join('')}`
  const names = ['cfg-if', 'dlmalloc', 'gimli', 'hashbrown', 'libc', 'memchr', 'rustc-demangle']
  const page = (all: readonly string[]) =>
    `<h2>In-tree files</h2><p><b>Copyright:</b> The Rust Project Developers</p>\n<p><b>Copyright:</b> 1991-2024 Unicode, Inc</p>${[...all, 'libc-extra', 'getopts'].map((name) => part(`${name}-0.1.2`, { 'LICENSE-APACHE': 'Apache', 'LICENSE-MIT': `&#60;${name}&#62; &amp;lt;` })).join('')}`

  it('names its holders, the texts of its licences and the crates in it with theirs', () => {
    const { title, texts } = standardLibrary(page(names), '1.99.1', (id) => `Text of ${id}`)
    expect(title).toMatch(/^Rust's standard library 1\.99\.1 \(/)
    expect(texts.slice(0, 3)).toEqual(['Copyright: The Rust Project Developers\nCopyright: 1991-2024 Unicode, Inc', 'Text of MIT', 'Text of Unicode-3.0'])
    expect(texts).toContain("libc-0.1.2, in Rust's standard library:\n\n<libc> &lt;")
    expect(texts.join('\n')).not.toMatch(/Apache|getopts|libc-extra/)
  })

  it('gives every version of a crate the page has', () => {
    const { texts } = standardLibrary(page(names) + part('libc-0.3.0', { 'LICENSE-MIT': 'Later' }), '1.99.1', () => '')
    expect(texts.filter((text) => text.startsWith('libc-'))).toEqual(["libc-0.1.2, in Rust's standard library:\n\n<libc> &lt;", "libc-0.3.0, in Rust's standard library:\n\nLater"])
  })

  it('stops where the page is another than it reads', () => {
    expect(() => standardLibrary(page(names.slice(1)), '1.99.1', () => '')).toThrow('has no crate cfg-if')
    expect(() => standardLibrary('<p>Nothing</p>', '1.99.1', () => '')).toThrow('names no holder')
  })
})

describe("the standard library's crates on Apple's systems", () => {
  const lock = ['version = 4', ...['addr2line 0.27.1', 'adler2 2.0.1', 'gimli 0.33.0', 'miniz_oxide 0.9.1', 'object 0.39.1', 'object 0.40.0'].map((one) => {
    const [name, version] = one.split(' ')
    return `[[package]]\nname = "${name}"\nversion = "${version}"\nsource = "registry+https://github.com/rust-lang/crates.io-index"`
  })].join('\n\n')

  it('are the four Rust\'s page leaves out, in every version the library\'s lock file takes', () => {
    expect(lockedIn(lock, ON_APPLE).map(({ name, version }) => `${name} ${version}`)).toEqual(['addr2line 0.27.1', 'adler2 2.0.1', 'miniz_oxide 0.9.1', 'object 0.39.1', 'object 0.40.0'])
    expect(() => lockedIn(lock, ['backtrace'])).toThrow('has no crate backtrace')
  })

  it('are named with the licence texts of their sources, the MIT licence where it may be chosen', () => {
    const files: Record<string, string> = { 'LICENSE-APACHE': 'Apache', 'LICENSE-MIT': ' MIT text \n', 'Cargo.toml': '' }
    const parts = onApple([{ name: 'object', version: '0.39.1', files: Object.keys(files), read: (file) => files[file]! }])
    expect(parts).toEqual(["object-0.39.1, in Rust's standard library on Apple's systems:\n\nMIT text"])
    expect(() => onApple([{ name: 'adler2', version: '2.0.1', files: ['README.md'], read: () => '' }])).toThrow('adler2 2.0.1 comes without a licence file')
  })

  it("leave the notice up to date: they are parts of the standard library's", () => {
    const standard = { title: "Rust's standard library 1.99.1 (MIT)", texts: ['Five', ...onApple([{ name: 'adler2', version: '2.0.1', files: ['LICENSE-MIT'], read: () => 'MIT' }])] }
    expect(outdated(written('About.', [...NOTICES.slice(0, 3), standard]), linked(METADATA), '1.99.1')).toEqual([])
  })
})

describe("what the Apple app's wrapper links", () => {
  it("is the core's crates, the core itself left out", () => {
    const wrapper: Metadata = {
      packages: [crate('drillgram-apple-core', '0.1.0'), crate('drillgram-core', '0.1.0'), crate('serde_json', '1.0.0'), crate('memchr', '2.8.3')],
      resolve: {
        root: 'drillgram-apple-core@0.1.0',
        nodes: [
          { id: 'drillgram-apple-core@0.1.0', deps: [uses('drillgram-core@0.1.0', null), uses('serde_json@1.0.0', null)] },
          { id: 'drillgram-core@0.1.0', deps: [uses('serde_json@1.0.0', null), uses('memchr@2.8.3', null)] },
        ],
      },
    }
    expect(linkedByApple(wrapper).map(({ name }) => name)).toEqual(['memchr', 'serde_json'])
  })
})
