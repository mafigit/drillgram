// Texts of SysML v2 for the differential of the core's SysML text (#119; sysmlText.spec.ts, and the
// session's families of SysML views): what the reference's own tests read, as `pnpm corpus:record`
// wrote it down, seeded broken variants of it, filters made of a text's names, and the workspaces
// with SysML views that the corpus has or that come of these texts imported.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, isPort } from '@drillgram/model'
import type { DiagramElement, Workspace } from '@drillgram/model'
import { lexSysml, parseSysml, readSysmlDiagram, sysmlLayoutText } from '@drillgram/model/sysml-text'
import type { SysmlTextDocument, SysmlTextElement } from '@drillgram/model/sysml-text'
import { KERML_KEYWORDS, SYSML_KEYWORDS } from '../../../model/src/sysml/text/lexer'
import { canonical } from '../canonical'
import { CORPUS, corpusCases } from './corpus'

/** mulberry32: a seeded stream of numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export const pick = <T>(random: () => number, from: readonly T[]): T => from[Math.floor(random() * from.length)]!

export interface Read {
  text: string
  kerml: boolean
}

/** Every text the model's tests read, each once, in one order. */
export function recorded(): Read[] {
  const folder = join(CORPUS, 'sysml')
  const texts = readdirSync(folder)
    .sort()
    .flatMap((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')) as [string, boolean][])
  return [...new Map(texts.map(([text, kerml]) => [`${kerml} ${text}`, { text, kerml }])).values()]
}

export function parsed({ text, kerml }: Read): SysmlTextDocument {
  return parseSysml(text, kerml ? { language: 'kerml' } : {})
}

/** The members of the texts that read, each written once: what a variant is given whole. */
export function piecesOf(reads: readonly Read[]): string[] {
  const pieces = new Set<string>()
  for (const read of reads) {
    try {
      for (const element of parsed(read).all()) if (element.text.length <= 400) pieces.add(element.text)
    } catch {
      // It does not read: no members.
    }
  }
  return [...pieces]
}

/** Tokens a broken variant is given: what the grammar knows, and what it does not. */
const STRANGE = [
  ';', '{', '}', '(', ')', '[', ']', ':', ':>', ':>>', '::>', '::', '=>', '=', ':=', '==', '*', '**', '.', '..', ',', '~', '#', '@', '@@', '<', '>', '->', '.?', '??', '$', '$::A', '^', '|', '&', '%', '!=', '!',
  'x', 'A::B', "'a b'", "'", '"', '"text"', '"a\\', '1', '2.5', '.5', '1e9', '1..2', '/* c */', '/*', '*/', '// note\n', '//* n */', '//*', 'ä', '😀', ' ', '﻿', ' ', '\\', '\r\n', '\r', 'null', 'true', '`',
  '{ in x; x > 0 }', '(1, 2)', 'if a ? b else c', '-> collect { in y; y }', 'new T()', 'as T', '@T', 'istype T', 'all T', 'x[1]', 'a.b.c', '[1..*]', '[0..*] ordered nonunique',
]

/** A list with some of it taken out at a place and others put in, the list itself left as it is. */
function spliced<T>(list: readonly T[], at: number, out: number, ...put: readonly T[]): T[] {
  return [...list.slice(0, at), ...put, ...list.slice(at + out)]
}

/** A text changed in one place, at its tokens; how. Most no longer read; `renamed` and `spliced` mostly do, their names found otherwise. */
export function broken(random: () => number, read: Read, pieces: readonly string[]): Read & { how: string } {
  let tokens: string[]
  try {
    tokens = lexSysml(read.text, read.kerml ? KERML_KEYWORDS : SYSML_KEYWORDS).map((token) => token.text)
  } catch {
    tokens = [...read.text]
  }
  const words = [...(read.kerml ? KERML_KEYWORDS : SYSML_KEYWORDS)]
  // A place where something is, not the white space between.
  const spots = tokens.flatMap((token, index) => (token.trim() === '' ? [] : [index]))
  const spot = () => (spots.length === 0 ? 0 : pick(random, spots))
  const at = spot()
  const joined = (parts: string[]) => ({ kerml: read.kerml, text: parts.join('') })
  if (random() < 0.3) {
    const names = spots.filter((index) => /^(\w+|'.*')$/s.test(tokens[index]!) && !words.includes(tokens[index]!) && !/^\d/.test(tokens[index]!))
    if (names.length > 1) {
      const renamed = [...tokens]
      for (let i = 0; i < 3; i++) renamed[pick(random, names)] = tokens[pick(random, names)]!
      return { ...joined(renamed), how: 'renamed' }
    }
  }
  if (random() < 0.2 && pieces.length > 0) {
    const ends = tokens.flatMap((token, index) => (token === '{' || token === '}' || token === ';' ? [index + 1] : []))
    return { ...joined(spliced(tokens, ends.length === 0 ? 0 : pick(random, ends), 0, ` ${pick(random, pieces)} `)), how: 'spliced' }
  }
  const roll = random()
  if (roll < 0.2) return { ...joined(tokens.slice(0, at)), how: 'cut' }
  if (roll < 0.26) {
    // Within a token, never within a character.
    const inside = [...(tokens[at] ?? '')]
    return { ...joined([...tokens.slice(0, at), inside.slice(0, Math.ceil(inside.length / 2)).join('')]), how: 'cut' }
  }
  if (roll < 0.42) return { ...joined(spliced(tokens, at, 1)), how: 'removed' }
  if (roll < 0.58) {
    const other = spot()
    const swapped = [...tokens]
    ;[swapped[at], swapped[other]] = [tokens[other] ?? '', tokens[at] ?? '']
    return { ...joined(swapped), how: 'swapped' }
  }
  if (roll < 0.82) return { ...joined(spliced(tokens, at, 0, random() < 0.5 ? pick(random, STRANGE) : ` ${pick(random, words)} `)), how: 'inserted' }
  if (roll < 0.94) return { ...joined(spliced(tokens, at, 1, random() < 0.5 ? pick(random, STRANGE) : pick(random, words))), how: 'replaced' }
  const from = spot()
  const [first, last] = [Math.min(at, from), Math.max(at, from)]
  return { ...joined([...tokens.slice(0, last), ...tokens.slice(first, Math.min(last, first + 40)), ...tokens.slice(last)]), how: 'doubled' }
}

/** A filter from the names of a text: tests, casts, features, literals and what joins them. */
export function filterOf(random: () => number, names: readonly string[], features: readonly string[], depth = 0): string {
  const name = () => pick(random, names)
  const feature = () => pick(random, features)
  const again = () => filterOf(random, names, features, depth + 1)
  const roll = random()
  if (depth > 2 || roll < 0.3) {
    return pick(random, [
      () => `@${name()}`, () => `istype ${name()}`, () => `hastype ${name()}`, () => `(as ${name()}).${feature()}`, () => `${name()}::${feature()}`, () => name(),
      () => pick(random, ['true', 'false', 'null', '1', '2.5', '"a"', '"b\\"c"', '()', '(1, 2)', '.5e1']), () => `(as ${name()})`, () => `x istype ${name()}`, () => `${name()}.${feature()}`, () => `f(${name()})`,
    ])()
  }
  if (roll < 0.62) return `${again()} ${pick(random, ['and', 'or', 'xor', 'implies', '&', '|', '==', '!=', '===', '!=='])} ${again()}`
  if (roll < 0.74) return `${again()} ${pick(random, ['<', '<=', '>', '>=', '+', '-', '*', '/', '%', '**', '??'])} ${again()}`
  if (roll < 0.84) return `not (${again()})`
  if (roll < 0.94) return `(${again()})`
  return pick(random, [`-${again()}`, `+(${again()})`, `if ${again()} ? ${again()} else ${again()}`, `${again()} and`, `~${again()}`, `${again()} // note\n`, ''])
}

export const METACLASSES = ['SysML::PartUsage', 'PartUsage', 'SysML::Usage', 'KerML::Feature', 'Element', 'SysML::PartDefinition', 'SysML::ActionUsage', 'SysML::RequirementUsage', 'ViewUsage', 'SysML::Nope', 'A::PartUsage', "'PartUsage'", 'toString']

/** The names a filter for a text may take, and the features of its metadata. */
export function namesOf(document: SysmlTextDocument): { names: string[]; features: string[] } {
  const all = document.all()
  const defs = all.filter((element) => element.metaclass === 'MetadataDefinition')
  const last = (name: string) => (/^\w+$/.test(name) ? name : `'${name.replaceAll("'", "\\'")}'`)
  const named = (elements: readonly SysmlTextElement[]) => elements.flatMap((element) => (element.name === undefined ? [] : [last(element.name)]))
  const annotated = all.flatMap((element) => element.references.filter((reference) => reference.role === 'metadata' || (reference.role === 'typing' && element.metaclass === 'MetadataUsage')).map((reference) => reference.text))
  const features = [...named(defs.flatMap((def) => def.members)), ...all.filter((element) => element.owner?.metaclass === 'MetadataUsage').flatMap((element) => (element.effectiveName === undefined ? [] : [last(element.effectiveName)]))]
  // Metadata first and often: a filter of other names says little.
  const wanted = [...named(defs), ...annotated]
  return { names: [...wanted, ...wanted, ...wanted, ...METACLASSES, ...named(all).slice(0, 5)], features: [...features, ...features, 'name', 'isMandatory'] }
}

/** The workspaces of the corpus with a SysML view, each once. */
export function corpusViews(): Workspace[] {
  const found = new Map<string, Workspace>()
  for (const { line } of corpusCases()) {
    if (!line.includes('"ViewUsage"') && !line.includes('"ViewDefinition"')) continue
    const { workspace } = JSON.parse(line) as { workspace: Workspace }
    if (workspace.views.some((view) => view.sysml !== undefined)) found.set(canonical(workspace), workspace)
  }
  return [...found.values()]
}

/** A workspace with a text imported onto its Overview, as the import makes it but for the places; none where it does not read. */
export function withText(workspace: Workspace, text: string): Workspace | undefined {
  let diagram
  try {
    ;({ diagram } = readSysmlDiagram(text, { context: (workspace.sysmlSources ?? []).map((source) => source.text) }))
  } catch {
    return undefined
  }
  return applyEvent(workspace, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram })
}

/** Workspaces made of the recorded texts that have views, as they are and with names changed, alone and with other texts after them. */
export function importedViews(random: () => number): Workspace[] {
  const texts = recorded().filter((read) => !read.kerml && read.text.length < 6000)
  const found: Workspace[] = []
  for (const read of texts.filter(({ text }) => /\bview\b/.test(text) && /\b(expose|filter)\b/.test(text))) {
    for (const text of [read.text, ...Array.from({ length: 3 }, () => broken(random, read, []).text)]) {
      let workspace = withText(emptyWorkspace(), text)
      if (workspace === undefined) continue
      for (let more = Math.floor(random() * 4); more > 0; more--) workspace = withText(workspace, pick(random, texts).text) ?? workspace
      found.push(workspace)
    }
  }
  return found
}

/** The texts of SysML among the recorded ones: what `import_sysml` may be given. */
export const sysmlTexts = (): string[] => recorded().filter((read) => !read.kerml).map((read) => read.text)

/**
 * A text with a place for each of its boxes, written at its end as the export writes it
 * (`sysmlLayoutText`): on each view a grid as wide as the cards, or so close that they lie on each
 * other, each card larger or smaller than it needs. `left`: how many boxes get no place. The text as
 * it is where it does not read. The import asks no layout engine for a text whose boxes all have places.
 */
export function placedText(random: () => number, text: string, left = 0): string {
  let elements: readonly DiagramElement[]
  let sysmlViews
  try {
    const { diagram } = readSysmlDiagram(text)
    elements = diagram.elements
    sysmlViews = diagram.sysmlViews ?? []
  } catch {
    return text
  }
  const byId = new Map(elements.map((element) => [element.id, element]))
  const names = new Map<string, string>()
  for (const element of elements) {
    const own = element.sysml?.origin?.qualifiedName
    // An action's start and done and a node of no name are named after their owner (`ends` in import.ts).
    const owner = element.inside === undefined ? undefined : names.get(element.inside)
    const last = element.sysml?.metaclass === 'StartNode' ? 'start' : element.sysml?.metaclass === 'DoneNode' ? 'done' : element.name
    const base = own ?? (owner === undefined ? last : `${owner}::${last}`)
    let name = base
    if (own === undefined) for (let n = 2; [...names.values()].includes(name); n++) name = `${base}${n}`
    names.set(element.id, name)
  }
  const without = new Set(Array.from({ length: left }, () => (elements.length === 0 ? '' : pick(random, elements).id)))
  const step = pick(random, [340, 340, 220, 90, 10])
  const rows = (ids: readonly string[]) =>
    ids.flatMap((id, n) => {
      if (without.has(id)) return []
      const at = { x: (n % 4) * step + Math.floor(random() * 30) - 10, y: Math.floor(n / 4) * step * 0.8 + Math.floor(random() * 40) / 4 }
      return [{ element: names.get(id)!, ...at, width: pick(random, [40, 160, 240, 300.5]), height: pick(random, [30, 80, 120, 260]) }]
    })
  const holders = [undefined, ...elements.filter((element) => elements.some((other) => other.inside === element.id)).map((element) => element.id)]
  const views = [
    ...holders.map((holder) => ({ view: holder === undefined ? 'Overview' : names.get(holder)!, boxes: rows(elements.filter((element) => element.inside === holder && (!isPort(element) || random() < 0.5)).map((element) => element.id)) })),
    ...sysmlViews.flatMap((view) => (view.sysml.origin?.qualifiedName === undefined ? [] : [{ view: view.sysml.origin.qualifiedName, boxes: rows(view.exposes.filter((id) => byId.has(id))) }])),
  ]
  return `${text}\n${sysmlLayoutText(views)}\n`
}
