import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

// THIRD-PARTY-NOTICES.txt in every build: each package whose code or files went into the build
// (a module of a chunk, or a file an asset was made from), with its version, its licence and its
// licence files as they are, and the crates compiled into the layout engine and into the core. MIT, BSD, Apache and the font's OFL ask for that with every copy;
// a minified bundle keeps none of their comments. The icons have their own notice
// (tech-icons.vite.ts).

/** The package a file of the build comes from; none for the app and the model, which are ours. */
export function packageOf(id: string): { name: string; dir: string } | undefined {
  const path = id.replace(/^\0/, '').replace(/\?.*$/, '')
  const engine = /^(.*\/packages\/layout)\//.exec(path)
  if (engine) return { name: 'tidy-layout', dir: engine[1]! }
  const found = /^(.*\/node_modules\/((?:@[^/]+\/)?[^/]+))\//.exec(path)
  return found ? { name: found[2]!, dir: found[1]! } : undefined
}

/**
 * The packages a stylesheet of ours imports by name (`@import "tailwindcss"`): their CSS is in
 * the build, but not as a module Vite names. Found as the stylesheet finds them, in the nearest
 * node_modules up from it.
 */
export function cssPackages(file: string): string[] {
  const names = [...readFileSync(file, 'utf8').matchAll(/@import\s+["']([^"'./][^"']*)["']/g)].map((found) => /^(@[^/]+\/[^/]+|[^/]+)/.exec(found[1]!)![1]!)
  return names.flatMap((name) => {
    for (let at = dirname(file); ; at = dirname(at)) {
      const dir = join(at, 'node_modules', name)
      if (existsSync(join(dir, 'package.json'))) return [dir]
      if (dirname(at) === at) return []
    }
  })
}

const LICENCE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i

/** A part of the build that is no package: its name for the notices, and its licence text. */
export interface LocalNotice {
  name: string
  title: string
  text: string
}

/** The page's fonts (src/assets/fonts, #118): made by packages/core/bin/fonts from the fontsource packages faces.json names. */
const FONTS = fileURLToPath(new URL('./src/assets/fonts/', import.meta.url))
export const isPageFont = (file: string) => /(^|\/)src\/assets\/fonts\/[^/]+\.woff2$/.test(file.replace(/\?.*$/, ''))
export function fontNotice(): LocalNotice {
  const described = JSON.parse(readFileSync(new URL('../../packages/core/fonts/faces.json', import.meta.url), 'utf8')) as { families: Record<string, { package: string; version: string }> }
  const sources = Object.values(described.families).map((family) => `${family.package} ${family.version}`)
  return {
    name: 'Geist',
    title: `Geist and Geist Mono, static instances made by packages/core/bin/fonts from ${sources.join(' and ')} (OFL-1.1)`,
    text: readFileSync(join(FONTS, 'OFL.txt'), 'utf8').trim(),
  }
}

/** The crates compiled into the layout engine: `pnpm licences:crates` writes their licence texts (deploy/licences/src/crates.ts). */
export const crateNotices = (): LocalNotice => ({
  name: 'tidy-layout, its crates',
  title: 'What is compiled into tidy-layout',
  text: readFileSync(new URL('./engine-crates.txt', import.meta.url), 'utf8').trim(),
})

/** The core in Rust (packages/core), where a build holds it (src/lib/coreFile.ts): its compiled file. */
export const isCoreFile = (file: string) => /(^|\/)packages\/core\/pkg\/[^/]+\.wasm$/.test(file.replace(/\?.*$/, ''))
/** The crates compiled into the core, as `pnpm licences:crates` writes them for its full build; the web app's small one holds a part of them. */
export const coreNotices = (): LocalNotice => ({
  name: "Drillgram's core, its crates",
  title: "What is compiled into Drillgram's core",
  text: readFileSync(new URL('../../packages/core/crates.txt', import.meta.url), 'utf8').trim(),
})

/** The notices of the packages in these folders, and of the parts that are no package, each once, in order of name. */
export function noticesOf(dirs: Iterable<string>, local: readonly LocalNotice[] = []): string {
  const packages = new Map<string, { title: string; files: string[] }>()
  for (const part of local) packages.set(part.name, { title: part.title, files: [part.text] })
  for (const dir of new Set(dirs)) {
    const meta = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { name: string; version: string; license?: string }
    const files = readdirSync(dir)
      .filter((file) => LICENCE_FILE.test(file))
      .sort()
      .map((file) => readFileSync(join(dir, file), 'utf8').trim())
    packages.set(meta.name, { title: `${meta.name} ${meta.version} (${meta.license ?? 'no licence stated'})`, files })
  }
  const sections = [...packages.entries()]
    .sort(([a], [b]) => a.localeCompare(b, 'en'))
    .map(([, { title, files }]) => `${title}\n\n${files.length > 0 ? files.join('\n\n') : 'The package carries no licence file.'}`)
  return `Drillgram is Apache-2.0 (https://github.com/mafigit/drillgram). This build holds code and files
of the packages below, each under its own licence, given here as the package gives it. The icons
under tech-icons/ have their own notice: tech-icons/NOTICE.txt.

${sections.join('\n\n' + '-'.repeat(72) + '\n\n')}
`
}

export function thirdPartyNotices(): Plugin {
  return {
    name: 'drillgram-third-party-notices',
    apply: 'build',
    generateBundle(_, bundle) {
      const dirs = new Set<string>()
      let fonts = false
      let engine = false
      let core = false
      for (const output of Object.values(bundle)) {
        const ids = output.type === 'chunk' ? output.moduleIds : (output.originalFileNames ?? [])
        for (const id of ids) {
          if (isPageFont(id)) fonts = true
          if (isCoreFile(id)) core = true
          const found = packageOf(id)
          if (found?.name === 'tidy-layout') engine = true
          if (found && existsSync(join(found.dir, 'package.json'))) dirs.add(found.dir)
          else if (!found && /\.css$/.test(id.replace(/\?.*$/, '')) && existsSync(id)) for (const dir of cssPackages(id)) dirs.add(dir)
        }
      }
      this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-NOTICES.txt', source: noticesOf(dirs, [...(fonts ? [fontNotice()] : []), ...(engine ? [crateNotices()] : []), ...(core ? [coreNotices()] : [])]) })
    },
  }
}
