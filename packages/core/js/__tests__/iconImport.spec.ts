// What "Import icons…" says of the files chosen and the set they come in as (`session_editor`'s
// `importIcons`, src/session/icon_import.rs, J183, #105, #119), against what the web's dialog says (apps/web
// session/iconImport.ts), the icons going into the workspace: as JSON text, on files, fields and
// workspaces by seed, and by hand that `import_icons` takes what it says.
// `ICON_IMPORT_COUNTS=<file>` writes what was compared.
import { writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { applyEvent, emptyWorkspace } from '@drillgram/model'
import type { Workspace } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { EMPTY_SET, workspaceIconImport } from '../../../../apps/web/src/session/iconImport'
import type { IconSetForm } from '../../../../apps/web/src/session/iconImport'
import { firstDifference } from '../canonical'
import { loadCore } from '../index'
import type { Core, IconImportAsked } from '../index'
import { seeded } from './byName'
import type { Random } from './byName'
import { clientCounting } from './coreMeasure'
import { heldSet } from './outside'
import { iconifyText, libraries, svgText } from './pictures'
import { measured } from './sessionWorld'

let core: Core

beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const AT = '2026-12-29T10:00:00.000Z'
const pick = <T,>(random: Random, all: readonly T[]): T => all[Math.floor(random() * all.length)]!
const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`

const FILES = ['billing.svg', 'Billing.SVG', 'a/billing.svg', 'C:\\icons\\Ledger Book.svg', 'Ünïcode Größe.svg', '\u212aelvin.svg', '日本.svg', '---.svg', '.svg', 'noending', 'a.b.svg', '12.svg', '7.svg', '007.svg', 'x.svg.svg', 'dir/', `${'long'.repeat(30)}.svg`, 'constructor.svg', 'aws.svg', 'readme.txt'] as const
const NAMES = ['', ' ', 'Acme symbols', 'acme', ' Zoo ', 'AWS', 'Größe & Co.', '日本', '12', 'k8s', 'n'.repeat(121), `${'word '.repeat(9)}end`, 'Team/Icons', '\u0130stanbul', '-'] as const
const PREFIXES = ['', 'acme', 'zoo', 'aws', 'Acme', 'a b', '-a', 'p'.repeat(41), 'ours'] as const

function asked(random: Random): Required<IconImportAsked> {
  const roll = random()
  const set = () => ({ name: pick(random, ['demo.json', 'Demo.JSON', 'a/set.json']), text: iconifyText(random) })
  const file = () => ({ name: pick(random, FILES), text: random() < 0.5 ? svg(`M0 0h${Math.floor(random() * 9)}`) : svgText(random) })
  const files = roll < 0.05 ? [] : roll < 0.35 ? [set()] : roll < 0.4 ? [set(), file()] : Array.from({ length: 1 + Math.floor(random() * 6) }, file)
  const held = pick(random, libraries().browser)
  const form: IconSetForm = random() < 0.2
    ? { name: held.name, prefix: held.prefix, prefixTyped: true, licence: held.licence, author: held.author ?? '' }
    : { name: pick(random, NAMES), prefix: pick(random, PREFIXES), prefixTyped: random() < 0.4, licence: pick(random, ['', 'MIT', 'MIT', 'Own work', 'WTFPL', 'l'.repeat(121)]), author: pick(random, ['', ' ', 'Acme Ltd ', 'a'.repeat(121)]) }
  return { files, form, chosen: random() < 0.4 }
}

/** The empty workspace, now and then with sets of the libraries in it. */
function startOf(random: Random): Workspace {
  let ws = emptyWorkspace()
  for (const set of libraries().browser) {
    if (random() < 0.7) continue
    const { icons, ...details } = heldSet(set, Object.keys(set.icons).filter((name) => set.icons[name] !== null))
    ws = applyEvent(ws, { type: 'iconsImported', set: details, icons })
  }
  return ws
}

describe('what "Import icons…" says and allows (J183, #105)', () => {
  it('is the web’s, for files, fields and workspaces by seed', () => {
    const random = seeded(1229)
    const counts = { asked: 0, taken: 0, sets: 0, problems: 0, held: 0, skipped: 0, refused: 0 }
    for (let turn = 0; turn < 4000; turn++) {
      const ws = startOf(random)
      const question = asked(random)
      const handle = core.sessions.open({ base: ws }) as number
      const ours = core.sessions.iconImport(handle, question)
      core.sessions.free(handle)
      const theirs = workspaceIconImport(ws, question.files, question.form as IconSetForm, question.chosen)
      if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${turn}: ${firstDifference(ours, theirs) ?? 'the order of keys'}\n${JSON.stringify(question).slice(0, 2000)}`)
      counts.asked++
      if (theirs.take?.icons) counts.taken++
      if (theirs.take?.iconify) counts.sets++
      if (theirs.problem) counts.problems++
      if (theirs.problem?.startsWith('The workspace holds')) counts.held++
      if (theirs.skipped.length > 0) counts.skipped++
      if (question.files.length > 0 && theirs.ready && !/ready/.test(theirs.ready)) counts.refused++
    }
    if (process.env['ICON_IMPORT_COUNTS']) writeFileSync(process.env['ICON_IMPORT_COUNTS'], JSON.stringify(counts))
    for (const [what, floor] of Object.entries(FLOORS)) expect(counts[what as keyof typeof counts], what).toBeGreaterThanOrEqual(floor)
    expect(core.sessions.kept()).toBe(0)
  })

  it('counts more icons than are named, and says what is more than a call takes', () => {
    const ws = emptyWorkspace()
    const handle = core.sessions.open({ base: ws }) as number
    const form = { ...EMPTY_SET, name: 'Many', licence: 'MIT' }
    const many = Array.from({ length: 1001 }, (_, at) => ({ name: `i${at}.svg`, text: svg('M0 0h1') }))
    const set = (size: number) => [{ name: 'demo.json', text: JSON.stringify({ prefix: 'demo', icons: { a: { body: '<path d="M0 0h1"/>' } } }).padEnd(size) }]
    const large = Array.from({ length: 9 }, (_, at) => ({ name: `i${at}.svg`, text: svg(`M0 0${'h1'.repeat(16_000)}`) }))
    for (const files of [many, many.slice(1), many.slice(0, 13), many.slice(0, 12), set(256 * 1024), set(256 * 1024 + 1), large, large.slice(1)]) {
      const theirs = workspaceIconImport(ws, files, form)
      expect(JSON.stringify(core.sessions.iconImport(handle, { files, form }))).toBe(JSON.stringify(theirs))
    }
    core.sessions.free(handle)
  })

  it('says what import_icons then takes, under the names it says', async () => {
    const iconify = { name: 'demo.json', text: JSON.stringify({ prefix: 'demo', info: { name: 'Demo', license: { spdx: 'MIT' } }, icons: { 'a--b': { body: '<path d="M0 0h1"/>' } } }) }
    const files = [{ name: 'Billing Service.svg', text: `<?xml version="1.0"?>${svg('M0 0h24').replace('<path', '<script>alert(1)</script><path onclick="x()"')}` }, { name: 'x.svg', text: svg('M1 1h1') }]
    for (const [question, names] of [[{ files, form: { ...EMPTY_SET, name: 'Acme symbols', licence: 'Own work' } }, ['acme-symbols:billing-service', 'acme-symbols:x']], [{ files: [iconify], chosen: true }, ['demo:a--b']]] as const) {
      const handle = core.sessions.open({ base: emptyWorkspace() }) as number
      const menu = core.sessions.iconImport(handle, question)
      if (!('take' in menu) || !menu.take) throw new Error(JSON.stringify(menu))
      const said = await core.sessions.toolLater(handle, 'import_icons', menu.take, { at: AT }, clientCounting(measured).measure, {})
      expect(said).toEqual({ answer: { icons: names } })
      const [held] = (core.sessions.shown(handle).workspace as Workspace).iconSets!
      expect(menu.tab).toBe(`custom:${held!.prefix}`)
      if (menu.take.icons) expect(Object.entries(held!.icons)).toEqual(menu.take.icons.map(({ name, svg }) => [name, svg]))
      core.sessions.free(handle)
    }
  })

  it('refuses what is no question', () => {
    const handle = core.sessions.open() as number
    const ask = core.sessions.iconImport as (handle: number, asked?: unknown) => unknown
    expect(ask(handle)).toEqual(JSON.parse(JSON.stringify(workspaceIconImport(emptyWorkspace(), []))))
    for (const wrong of [{ files: 'a' }, { files: [{ name: 'a.svg' }] }, { form: 5 }, { form: { name: 5 } }, { chosen: 'yes' }]) expect(ask(handle, wrong), JSON.stringify(wrong)).toHaveProperty('refused')
    core.sessions.free(handle)
  })
})

// Half of what ran on 2026-12-29: 544 taken as files and 269 as a set, 1,434 with a problem (101 with what the
// workspace holds), 2,984 with something left out, 296 of no kind that is read or with no icon left.
const FLOORS = { asked: 4000, taken: 270, sets: 130, problems: 710, held: 50, skipped: 1490, refused: 140 }
