// What a client's import asks beside the readers and the tools that bring a diagram in (`import_rule`,
// src/import/menu.rs, #105, #119), against what the web's dialog goes by: the formats its menu offers
// (apps/web lib/importFormats.ts), which files of a folder or a pick are read as SysML v2
// (lib/sysmlImport.ts), what a text is read as whichever format was chosen, and why SysML v2 did not
// come in, in words (lib/pastedKind.ts). On every text the tests read as an import, on texts of each
// format made by seed and broken, and on starts of a text put together by seed, where which of them it
// is hangs on a sign; and what a text is read as against what the readers then say they read.
// `IMPORT_COUNTS=1` prints what was compared, from which the floors are set.
import { readFile } from 'node:fs/promises'
import { isDrawioText } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { FORMAT_NAMES } from '../../../../apps/web/src/lib/formatNames'
import { IMPORT_FORMATS } from '../../../../apps/web/src/lib/importFormats'
import { loadD2Reader, notWhatWasChosen, readAs, readDiagramText, sysmlRefused } from '../../../../apps/web/src/lib/pastedKind'
import { answerPlantUml } from '../../../../apps/web/src/lib/reading/plantuml'
import { sysmlFilesPicked } from '../../../../apps/web/src/lib/sysmlImport'
import { loadCore } from '../index'
import type { Core } from '../index'
import { drawnFor } from './byName'
import { madeCompose, recordedCompose } from './composeTexts'
import { madeD2, recordedD2 } from './d2Texts'
import { recordedDrawings } from './drawingTexts'
import { madeDrawio } from './drawioTexts'
import { madeExcalidraw } from './excalidrawTexts'
import { KINDS, brokenText, madeText, recordedTexts } from './mermaidTexts'
import { PUML_KINDS, madePlantUml, recordedPlantUml } from './plantumlTexts'
import { pick, sysmlTexts } from './sysmlTexts'
import { madeXmi, recordedXmi } from './xmiTexts'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  await loadD2Reader()
})

type Format = keyof typeof FORMAT_NAMES
const FORMATS = Object.keys(FORMAT_NAMES) as Format[]

/** What the dialog reads a text as, and the words it refuses it with for what it is, before a reader of that format is asked. */
function byDialog(format: Format, text: string) {
  const as = readAs(format, text)
  let refused = as === 'mermaid' || as === 'd2' ? notWhatWasChosen(as, text) : undefined
  // Chosen, PlantUML's reader has the text, whatever it is; the tool takes a diagram of draw.io's for one.
  if (as === 'plantuml' && isDrawioText(text)) {
    const answer = answerPlantUml(text)
    if ('read' in answer) throw new Error(`draw.io's file reads as PlantUML: ${text.slice(0, 500)}`)
    refused = answer.error
  }
  return { as, name: FORMAT_NAMES[as].name, ...(refused !== undefined && { refused }) }
}

/** How often each format chosen was read as each other one or refused, and how much was compared. */
type Counts = Record<string, number>
const count = (into: Counts, what: string) => (into[what] = (into[what] ?? 0) + 1)

/** Asks both of a text under every format. */
function compared(text: string, what: string, into: Counts) {
  for (const format of FORMATS) {
    const ours = core.imports.readAs(format, text)
    const theirs = byDialog(format, text)
    if (JSON.stringify(ours) !== JSON.stringify(theirs)) expect.fail(`${what}, chosen ${format}: ${JSON.stringify(ours)}, not ${JSON.stringify(theirs)}\n${JSON.stringify(text.slice(0, 2000))}`)
    count(into, 'asked')
    if (theirs.as !== format) count(into, `${format} as ${theirs.as}`)
    if (theirs.refused !== undefined) count(into, `${format} refused`)
  }
  const said = `Line ${text.length}, column 1: "${text.slice(0, 20).replace(/\p{Surrogate}/gu, '')}"`
  expect(core.imports.sysmlRefused(said, text), what).toBe(sysmlRefused(said, text))
}

function expectFloors(what: string, counts: Counts, floors: Counts) {
  if (process.env.IMPORT_COUNTS) console.log(what, JSON.stringify(counts))
  for (const [each, floor] of Object.entries(floors)) expect(counts[each] ?? 0, `${what}: ${each}`).toBeGreaterThanOrEqual(floor)
}

/** Every text the tests of the model, of the web app and the journeys read as an import, each once. */
let recorded: string[] | undefined
const everyText = () =>
  (recorded ??= [
    ...new Set([...recordedTexts().map(([, text]) => text), ...recordedD2(), ...recordedCompose(), ...recordedPlantUml(), ...recordedDrawings('excalidraw'), ...recordedDrawings('drawio'), ...recordedXmi(), ...sysmlTexts()]),
  ].filter((text) => !/\p{Surrogate}/u.test(text)))

describe('the formats the import offers (J162)', () => {
  it('are the web’s, in its order: name, group, hint, files, example', () => {
    expect(JSON.stringify(core.imports.formats())).toBe(JSON.stringify(IMPORT_FORMATS))
    expect(core.imports.formats()).toHaveLength(FORMATS.length)
  })

  it('are read by the tool that has them: the example of each goes to its own reader', () => {
    for (const { id, example } of core.imports.formats()) expect(core.imports.readAs(id, example), id).toEqual({ as: id, name: FORMAT_NAMES[id as Format].name })
  })
})

describe('the SysML v2 files of a folder or a pick (J150)', () => {
  const same = (names: string[], folder: boolean) => {
    const theirs = sysmlFilesPicked(names, folder)
    expect(core.imports.sysmlFiles(names, folder), JSON.stringify([names, folder])).toEqual(theirs)
    return theirs
  }

  it('are the web’s by hand: hidden ones, endings, the order of characters beyond 16 bits, none, one alone', () => {
    const names = ['g/ports/Ports.sysml', 'g/README.md', 'g/B.SYSML', 'g/.git/x.sysml', 'g/a.sysml', 'g/.sysml', '.g/a.sysml', './a.sysml', '../a.sysml', 'a.sysml/', 'a.sysml\n', 'a.ſysml', 'a.sysml.bak', 'sysml', 'x.sysml/b.txt', 'g/\u{1F600}.sysml', 'g/\uFF5E.sysml', 'g/é.sysml', 'g/a.sysml', '']
    for (const folder of [true, false]) {
      same(names, folder)
      same([], folder)
      for (const name of names) same([name], folder)
    }
    expect(core.imports.sysmlFiles(['g/\uFF5E.sysml', 'g/\u{1F600}.sysml'], true), 'by UTF-16 units').toEqual({ read: [1, 0] })
  })

  it('are the web’s on names made by seed', () => {
    const random = drawnFor('the files of a folder')
    const counts: Counts = {}
    const PARTS = ['a', 'b', 'B', 'ä', 'Z', '10', '9', 'a b', '.git', '.', '..', '', '日本', '\u{1F600}', '\uFF5E', 'garage', '-', '_']
    const ENDINGS = ['.sysml', '.sysml', '.sysml', '.SysML', '.SYSML', '.kerml', '.md', '.sysml.txt', '', 'sysml', '.sysml ']
    for (let n = 0; n < 5_000; n++) {
      const names = Array.from({ length: Math.floor(random() * 7) }, () => `${Array.from({ length: 1 + Math.floor(random() * 3) }, () => pick(random, PARTS)).join('/')}${pick(random, ENDINGS)}`)
      const said = same(names, random() < 0.6)
      count(counts, Object.keys(said)[0]!)
      if ('read' in said && said.read.some((place, at) => at > 0 && place < said.read[at - 1]!)) count(counts, 'in another order')
    }
    expectFloors('files', counts, FILE_FLOORS)
  })
})

describe('what a text is read as, whichever format was chosen, and why SysML v2 did not come in (J141, J175, J180, J182, J187)', () => {
  it('is the web’s for every text the tests and the journeys read, under every format', () => {
    const counts: Counts = {}
    for (const [n, text] of everyText().entries()) compared(text, `text ${n}`, counts)
    expectFloors('recorded', counts, RECORDED_FLOORS)
  })

  it('is what the reader then says it read, where the core’s own reader is asked for that', () => {
    const counts: Counts = {}
    for (const [n, text] of everyText().entries()) {
      if (text.length > 20_000) continue
      for (const format of ['mermaid', 'd2', 'compose'] as const) {
        const { as, name, refused } = core.imports.readAs(format, text) as { as: Format; name: string; refused?: string }
        if (as === 'sysml') continue
        const read = core.imports.read(as, text)
        if ('unported' in read) continue
        if (refused !== undefined) {
          expect(read, `text ${n}, ${format}`).toEqual({ refused })
          count(counts, 'refused')
        } else if ('read' in read) {
          expect(read.read.from, `text ${n}, ${format}`).toBe(name)
          count(counts, `${format} as ${as}`)
          // The dialog gives its reader the format chosen, a client of the core the one the text is of.
          if (as === 'mermaid' && format === 'd2') expect(read.read.diagram, `text ${n}`).toEqual(readDiagramText(format, text).read.diagram)
        }
      }
    }
    expectFloors('read', counts, READ_FLOORS)
  })

  it('is the web’s for texts of each format made by seed, whole and broken', () => {
    const counts: Counts = {}
    const texts: string[] = []
    for (let n = 0; n < 250; n++) {
      const random = drawnFor(`made ${n}`)
      const wild = n % 2 === 0
      texts.push(
        madeText(random, KINDS[n % KINDS.length]!, wild),
        madeD2(random, wild ? 'wild' : 'people'),
        madeCompose(random, wild ? 'formed' : 'people'),
        madePlantUml(random, PUML_KINDS[n % PUML_KINDS.length]!, wild),
        madeDrawio(random, wild),
        madeExcalidraw(random, wild),
        madeXmi(random, wild),
        pick(random, sysmlTexts()),
      )
    }
    for (const [n, text] of texts.entries()) {
      const random = drawnFor(`broken ${n}`)
      const whole = text.replace(/\p{Surrogate}/gu, '\uFFFD')
      compared(whole, `made ${n}`, counts)
      // What it is stands in its first lines: broken there.
      const start = whole.slice(0, 300)
      for (let each = 0; each < 3; each++) compared(brokenText(random, start, pick(random, texts).slice(0, 300)), `made ${n}, broken`, counts)
    }
    expectFloors('made', counts, MADE_FLOORS)
  })

  it('is the web’s where it hangs on how a text starts: starts put together by seed', () => {
    const counts: Counts = {}
    for (let n = 0; n < 12_000; n++) compared(startOfText(drawnFor(`start ${n}`)), `start ${n}`, counts)
    expectFloors('starts', counts, START_FLOORS)
  })

  it('says so where a text is none the web could be given alike: half of a character of two', () => {
    expect(core.imports.readAs('mermaid', 'flowchart TD\n  a["\ud83d"]')).toEqual({ unported: 'a text with half of a character' })
  })

  it('blames the file where files were read, in the reader’s words', () => {
    const said = 'g/a.sysml, line 2, column 19: expected a type.'
    expect(core.imports.sysmlRefused(said)).toBe(sysmlRefused(said))
    expect(core.imports.sysmlRefused(said)).toBe(`${said} Nothing was imported: mend the file and import it again.`)
  })
})

/** What may stand before what a text is. */
const BEFORE = [
  ' ', '\n', '\t', '\r\n', '\uFEFF', '\u00A0', '\u0085', '// a note\n', '// package\n', '/* a comment */', '/* open', "' a note\n", "/' a block\n of two '/", "/' open\n", '%% a comment\n', '%%{init: {"theme": "dark"}}%%\n', '%%{\n  init: {}\n}%%\n', '---\ntitle: Shop\n---\n', '---\n\nexcalidraw-plugin: parsed\n---\n', '---\n', '```mermaid\n', '``` mermaid x\n', '```plantuml\n', '```\n',
  '<?xml version="1.0"?>\n', '<?xml?>', '<!-- made by hand -->\n', '<!-- open', '<!DOCTYPE svg PUBLIC "a" "b">\n', '<!doctype mxfile [ <!ENTITY a "b"> ]>\n', 'As told:\n', '"', '#Safety ', '#\'a\' ', 'private ', 'public  ', 'abstract\n', 'standard library ', 'in ', 'inout ref ',
] as const
/** What a text is told by, and what only looks like it. */
const STARTS = [
  'package', 'import', 'alias', 'doc', 'comment', 'dependency', 'part', 'port', 'item', 'attribute', 'enum', 'occurrence', 'action', 'state', 'calc', 'constraint', 'requirement', 'concern', 'case', 'analysis', 'verification', 'use case', 'use\ncase', 'use', 'view', 'viewpoint', 'rendering', 'metadata', 'connection', 'interface', 'allocation', 'flow', 'part def', 'action def', 'Package', 'partition', 'part-of', 'partÄ', 'parts',
  '@startuml', '@STARTUML', '@startmindmap', '@start', '@start1', '@starté', '@enduml', '@ startuml',
  '<mxfile', '<mxfile>', '<mxfiles>', '<mxGraphModel>', '<mxGraphModel/>', '<mxgraphmodel>', '<svg content="&lt;mxfile>">', "<svg width='1'\n content = ' &lt;mxfile/'>", '<svg data-content="&lt;mxfile ">', '<svg>&lt;mxfile', '<svgs content="&lt;mxfile ">', '<xmi:XMI/>',
  '{"type":"excalidraw"', '{ "type" : "excalidraw/clipboard"', '{"elements": [], "type": "excalidraw"', `{"a": "${'x'.repeat(1970)}", "type": "excalidraw"`, `{"a": "${'x'.repeat(1960)}", "type": "excalidraw"`, `{"a": "${'😀'.repeat(985)}", "type":"excalidraw"`, '{"type":"excalidrawlib"', '[{"type":"excalidraw"}]',
  'flowchart', 'flowchart-elk', 'graph', 'graphs', 'classDiagram', 'classDiagram-v2', 'sequenceDiagram', 'stateDiagram', 'stateDiagram-v2', 'stateDiagram-v3', 'C4Context', 'C4Container', 'C4Component', 'C4Dynamic', 'C4Deployment', 'C4Nope', 'erDiagram', 'gantt', 'mindmap', 'architecture-beta', 'pie', 'journey', 'gitGraph', 'timeline', 'quadrantChart', 'sankey-beta', 'xychart-beta', 'block-beta', 'packet-beta', 'kanban', 'zenuml', 'radar-beta', 'treemap-beta', 'requirementDiagram', 'toString', 'constructor', '__proto__',
  'services:', 'name: shop', 'a -> b', 'vars: {', '',
] as const
const AFTER = ['', ' ', ';', '{', ':', ' {', '\n', 'x', ' X {\n}', ' X;', ': "x"', ' : X;', '::A;', ' :: *;', ':> X;', ':>> X {}', ' TD\n  a --> b', '\n  a --> b;', '\n```\n', ' title X', '\r\n', '\u00A0X;', '>', '/>', '\u2028X;'] as const

function startOfText(random: () => number): string {
  const before = Array.from({ length: Math.floor(random() * 4) }, () => pick(random, BEFORE)).join('')
  return `${before}${pick(random, STARTS)}${pick(random, AFTER)}${random() < 0.3 ? pick(random, AFTER) : ''}`
}

/** Half of what ran on 2026-12-27 (`IMPORT_COUNTS=1`). */
const FILE_FLOORS: Counts = { refused: 1001, field: 138, read: 1360, 'in another order': 360 }
const RECORDED_FLOORS: Counts = { asked: 64148, 'd2 refused': 418, 'd2 as mermaid': 840, 'mermaid as sysml': 2901, 'd2 as sysml': 2901, 'plantuml as sysml': 2901, 'compose as sysml': 2901, 'excalidraw as sysml': 2901, 'drawio as sysml': 2901, 'mermaid as plantuml': 1127, 'd2 as plantuml': 1127, 'compose as plantuml': 1127, 'excalidraw as plantuml': 1127, 'drawio as plantuml': 1127, 'mermaid refused': 8, 'mermaid as excalidraw': 300, 'd2 as excalidraw': 300, 'compose as excalidraw': 300, 'mermaid as drawio': 142, 'd2 as drawio': 142, 'plantuml refused': 142, 'compose as drawio': 142, 'excalidraw as drawio': 142, 'xmi as drawio': 142 }
const READ_FLOORS: Counts = { 'mermaid as mermaid': 951, refused: 426, 'd2 as mermaid': 694, 'd2 as d2': 1631, 'compose as compose': 7, 'mermaid as plantuml': 293, 'd2 as plantuml': 293, 'compose as plantuml': 293, 'mermaid as excalidraw': 277, 'd2 as excalidraw': 277, 'compose as excalidraw': 277, 'mermaid as drawio': 138, 'd2 as drawio': 138, 'compose as drawio': 138 }
const MADE_FLOORS: Counts = { asked: 32000, 'd2 refused': 76, 'mermaid as plantuml': 479, 'd2 as plantuml': 479, 'compose as plantuml': 479, 'excalidraw as plantuml': 479, 'drawio as plantuml': 479, 'mermaid as drawio': 431, 'd2 as drawio': 431, 'plantuml refused': 431, 'compose as drawio': 431, 'excalidraw as drawio': 431, 'xmi as drawio': 431, 'mermaid as excalidraw': 458, 'd2 as excalidraw': 458, 'compose as excalidraw': 458, 'd2 as mermaid': 374, 'mermaid as sysml': 338, 'd2 as sysml': 338, 'plantuml as sysml': 338, 'compose as sysml': 338, 'excalidraw as sysml': 338, 'drawio as sysml': 338 }
const START_FLOORS: Counts = { asked: 48000, 'mermaid as sysml': 363, 'd2 as sysml': 363, 'plantuml as sysml': 363, 'compose as sysml': 363, 'excalidraw as sysml': 363, 'drawio as sysml': 363, 'mermaid refused': 250, 'd2 refused': 314, 'd2 as mermaid': 101, 'mermaid as excalidraw': 232, 'd2 as excalidraw': 232, 'compose as excalidraw': 232, 'mermaid as drawio': 78, 'd2 as drawio': 78, 'plantuml refused': 78, 'compose as drawio': 78, 'excalidraw as drawio': 78, 'xmi as drawio': 78, 'mermaid as plantuml': 90, 'd2 as plantuml': 90, 'compose as plantuml': 90, 'excalidraw as plantuml': 90, 'drawio as plantuml': 90 }
