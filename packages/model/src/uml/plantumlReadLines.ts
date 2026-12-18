import { DiagramFormatError } from '../diagram/model'
import { leftOutCounted } from '../diagram/importReport'

// Reading PlantUML (plantuml.com), the first step for every kind of its diagrams: the lines between
// `@startuml` and `@enduml`, each with its number in the file, without comments, with what the
// preprocessor says simply worked in (`!define NAME value`, `!$name = value`), and without the
// lines every kind of diagram has alike that only say how it looks (skinparam, a theme, hide and
// show, the direction, a legend, a header, a footer, a caption, the scale, sprites): those are
// counted in a `Tally`, which says them in words for the report (`TextRead.left`). The title is
// kept. Written from PlantUML's language reference, read as documentation only.

/** A sprite, a picture or an icon in a text: `<$cart>`, `<$cart{scale=2}>`, `<img:x.png>`, `<&star>`, a stereotype `<<$cart>>`. */
export const SPRITE_IN_TEXT = /<\$[\w.]+(?:\{[^}]*\})?>|<<\s*\$[\w.]+\s*>>|<img\b[^>]*>|<&[\w-]+(?:\{[^}]*\})?>/gi

/** A line of a PlantUML diagram as a reader takes it: trimmed, with its number in the file (from 1). */
export interface PumlLine {
  text: string
  line: number
}

/**
 * What a reader leaves out, each counted, said in words in the order the file has them: "2
 * skinparams", "the direction \"left to right\"".
 */
export class Tally {
  private readonly counts = new Map<string, { n: number; many: string; at: number }>()
  private readonly said = new Map<string, { text: string; at: number }>()

  /** One more of a thing left out, at a line: `one` and `many` are its words for one and for more. */
  count(one: string, many: string, at: number, n = 1): void {
    const known = this.counts.get(one)
    if (known) known.n += n
    else this.counts.set(one, { n, many, at })
  }

  /** A thing left out that is said once, as a whole ("the scale"); the first time it is said stands. */
  say(key: string, text: string, at: number): void {
    if (!this.said.has(key)) this.said.set(key, { text, at })
  }

  /** Another tally's things, added to these. */
  add(other: Tally): void {
    for (const [one, { n, many, at }] of other.counts) this.count(one, many, at, n)
    for (const [key, { text, at }] of other.said) this.say(key, text, at)
  }

  /** What was left out, in words, in the order of the lines where each was first found. */
  words(): string[] {
    const all = [
      ...[...this.counts].map(([one, { n, many, at }]) => ({ text: leftOutCounted(n, one, many)!, at })),
      ...[...this.said.values()],
    ]
    return all.sort((a, b) => a.at - b.at).map(({ text }) => text)
  }
}

/** The lines of a diagram, its title and what was left out of what all kinds have alike. */
export interface PumlText {
  lines: PumlLine[]
  title?: string
  left: Tally
  /** The line of `@startuml`, for an error about the whole diagram. */
  start: number
}

/** The kind of diagram a `@start…` line opens, in lower case: `uml`, `mindmap`; none for another line. */
export function startOf(line: string): string | undefined {
  return /^@start([a-z_]*)\b/i.exec(line.trim())?.[1]?.toLowerCase()
}

/** The first line of a text that says something: no blank line, no comment, no Markdown fence; its index. */
export function firstStatement(lines: readonly string[]): number {
  let inBlock = false
  for (let at = 0; at < lines.length; at++) {
    let text = lines[at]!.trim()
    if (inBlock) {
      const end = text.indexOf("'/")
      if (end < 0) continue
      inBlock = false
      text = text.slice(end + 2).trim()
    }
    while (text.startsWith("/'")) {
      const end = text.indexOf("'/", 2)
      if (end < 0) {
        inBlock = true
        text = ''
        break
      }
      text = text.slice(end + 2).trim()
    }
    if (text === '' || text.startsWith("'") || text.startsWith('```')) continue
    return at
  }
  return -1
}

/** C4-PlantUML's macros: `Person(`, `System_Ext(`, `Rel_D(`, `LAYOUT_WITH_LEGEND()`. */
const C4_MACRO =
  /^(Person|Person_Ext|System|System_Ext|SystemDb|SystemDb_Ext|SystemQueue|SystemQueue_Ext|Container|Container_Ext|ContainerDb|ContainerDb_Ext|ContainerQueue|ContainerQueue_Ext|Component|Component_Ext|ComponentDb|ComponentDb_Ext|ComponentQueue|ComponentQueue_Ext|Rel|BiRel|Rel_[A-Za-z]+|BiRel_[A-Za-z]+|Lay_[A-Za-z]+|Boundary|System_Boundary|Container_Boundary|Enterprise_Boundary|Deployment_Node|Deployment_Node_[LR]|Node_[LR]|LAYOUT_[A-Z_]+|SHOW_[A-Z_]+|HIDE_[A-Z_]+|AddElementTag|AddRelTag|AddBoundaryTag|UpdateElementStyle|UpdateRelStyle|UpdateBoundaryStyle)\s*\(/

/** Whether an include names C4-PlantUML's library. */
const C4_INCLUDE = /C4[-_/]|C4\.puml|[<\/]C4\b/i

const refuseC4 = (line: number): never => {
  throw new DiagramFormatError('C4-PlantUML is not read yet: import the diagram as Mermaid C4 or as D2 instead', line)
}

/** Lines that only say how a diagram looks, one line each, and what each is called in the report. */
const ONE_LINERS: [RegExp, (match: RegExpExecArray, at: number, left: Tally) => void][] = [
  [/^skinparam\b/i, (_, at, left) => left.count('skinparam', 'skinparams', at)],
  [/^skin\s+\w+$/i, (_, at, left) => left.count('skinparam', 'skinparams', at)],
  [/^(hide|show|remove|restore)\b/i, (_, at, left) => left.count('hide or show command', 'hide and show commands', at)],
  [/^(left\s+to\s+right|top\s+to\s+bottom)\s+direction$/i, (match, at, left) => left.say('direction', `the direction "${match[1]!.toLowerCase().replace(/\s+/g, ' ')}"`, at)],
  [/^scale\b/i, (_, at, left) => left.say('scale', 'the scale', at)],
  [/^(?:(?:left|right|center)\s+)?caption\b/i, (_, at, left) => left.count('caption', 'captions', at)],
  [/^mainframe\b/i, (_, at, left) => left.say('mainframe', 'the main frame', at)],
  [/^(allowmixing|allow_mixing)$/i, (_, at, left) => left.count('setting', 'settings', at)],
  [/^newpage\b/i, (_, at, left) => left.count('page break', 'page breaks', at)],
  [/^autonumber\b/i, (_, at, left) => left.say('autonumber', 'the numbering of the messages', at)],
]

/** Blocks that only say how a diagram looks, with the word that opens them, the line that ends them and their words. */
const BLOCKS: { open: RegExp; end: RegExp; one: string; many: string }[] = [
  { open: /^(?:(?:top|bottom)\s+)?(?:(?:left|right|center)\s+)?legend\b(?!.*\bendlegend\b)/i, end: /^end\s?legend$/i, one: 'legend', many: 'legends' },
  { open: /^(?:(?:left|right|center)\s+)?header$/i, end: /^end\s?header$/i, one: 'header', many: 'headers' },
  { open: /^(?:(?:left|right|center)\s+)?footer$/i, end: /^end\s?footer$/i, one: 'footer', many: 'footers' },
]

/** A value of the preprocessor as written: in quotes or not. */
const unquoted = (value: string) => value.trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1')

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * The lines of a PlantUML text between `@startuml` and `@enduml`, ready for a reader of its kind.
 * Refuses a text that is none, another kind of PlantUML diagram than its UML ones and
 * C4-PlantUML, in words.
 */
export function plantumlLines(text: string): PumlText {
  const raw = text.split(/\r?\n/)
  const first = firstStatement(raw)
  const kind = first < 0 ? undefined : startOf(raw[first]!)
  if (kind === undefined) throw new DiagramFormatError('Not a PlantUML diagram: it starts with @startuml', first < 0 ? 1 : first + 1)
  if (kind !== 'uml') throw new DiagramFormatError(`PlantUML's "${kind}" diagrams are not read: Drillgram reads its UML diagrams, which start with @startuml`, first + 1)

  const left = new Tally()
  const lines: PumlLine[] = []
  const defines = new Map<string, string>()
  const variables = new Map<string, string>()
  /** The conditions of the preprocessor around the line: whether each branch is read. */
  const conditions: { reading: boolean; taken: boolean }[] = []
  let title: string | undefined
  let inComment = false
  /** A block being skipped: what ends it, and what it was, counted at its start. */
  let skipping: { end: RegExp; braces?: number; what: string; line: number } | undefined
  let titleLines: string[] | undefined
  let titleLine = 0

  const substitute = (line: string): string => {
    let said = line
    for (const [name, value] of variables) said = said.replace(new RegExp(`${escapeRegExp(name)}\\b`, 'g'), value)
    for (const [name, value] of defines) said = said.replace(new RegExp(`\\b${escapeRegExp(name)}\\b`, 'g'), value)
    return said
  }

  for (let at = first + 1; at < raw.length; at++) {
    const number = at + 1
    let said = raw[at]!
    // Block comments, which may stand inside a line or run over several.
    let kept = ''
    let rest = said
    while (rest !== '') {
      if (inComment) {
        const end = rest.indexOf("'/")
        if (end < 0) {
          rest = ''
          break
        }
        inComment = false
        rest = rest.slice(end + 2)
        continue
      }
      const open = rest.indexOf("/'")
      if (open < 0) {
        kept += rest
        break
      }
      kept += rest.slice(0, open)
      inComment = true
      rest = rest.slice(open + 2)
    }
    said = kept.trim()
    if (said === '' || said.startsWith("'") || said.startsWith('```')) continue
    if (/^@end[a-z_]*\b/i.test(said)) {
      // PlantUML draws each diagram of a file on its own; the import reads the first.
      const further = raw.slice(at + 1).filter((rest) => startOf(rest) !== undefined).length
      if (further > 0) left.count('further diagram in the file, not read', 'further diagrams in the file, not read', number, further)
      break
    }

    if (skipping) {
      if (skipping.braces !== undefined) {
        skipping.braces += (said.match(/\{/g) ?? []).length - (said.match(/\}/g) ?? []).length
        if (skipping.braces <= 0) skipping = undefined
      } else if (skipping.end.test(said)) skipping = undefined
      continue
    }
    if (titleLines) {
      if (/^end\s?title$/i.test(said)) {
        title = titleLines.join(' ').trim() || title
        titleLines = undefined
      } else titleLines.push(substitute(said))
      continue
    }

    // The preprocessor: conditions first, as they say whether the lines after them are read.
    const directive = /^!\s*([a-z_]+)\b\s*(.*)$/i.exec(said)
    if (directive) {
      const word = directive[1]!.toLowerCase()
      const after = directive[2]!.trim()
      if (word === 'ifdef' || word === 'ifndef' || word === 'if') {
        const outer = conditions.every((c) => c.reading)
        let holds = true
        if (word === 'if') left.count('preprocessor condition', 'preprocessor conditions', number)
        else {
          const known = defines.has(after) || variables.has(after)
          holds = word === 'ifdef' ? known : !known
        }
        conditions.push({ reading: outer && holds, taken: holds })
        continue
      }
      if (word === 'elseif' || word === 'else') {
        const condition = conditions.at(-1)
        if (!condition) throw new DiagramFormatError(`!${word} without its !if`, number)
        const outer = conditions.slice(0, -1).every((c) => c.reading)
        condition.reading = outer && !condition.taken
        condition.taken = true
        continue
      }
      if (word === 'endif') {
        if (!conditions.pop()) throw new DiagramFormatError('!endif without its !if', number)
        continue
      }
    }
    if (!conditions.every((c) => c.reading)) continue
    const assignment = /^!\s*(?:(?:global|local)\s+)?(\$\w+)\s*\??=\s*(.*)$/i.exec(said)
    if (assignment) {
      variables.set(assignment[1]!, unquoted(substitute(assignment[2]!)))
      continue
    }
    if (directive) {
      const word = directive[1]!.toLowerCase()
      const after = directive[2]!.trim()
      if (word.startsWith('include') || word === 'import') {
        if (C4_INCLUDE.test(after)) refuseC4(number)
        left.count('include', 'includes', number)
        continue
      }
      if (word === 'define') {
        const simple = /^([A-Za-z_]\w*)(?:\s+(.*))?$/.exec(after)
        if (simple) defines.set(simple[1]!, simple[2]?.trim() ?? '')
        else left.count('preprocessor macro', 'preprocessor macros', number)
        continue
      }
      if (word === 'definelong') {
        left.count('preprocessor macro', 'preprocessor macros', number)
        skipping = { end: /^!\s*enddefinelong\b/i, what: 'This macro is not closed with !enddefinelong', line: number }
        continue
      }
      if (word === 'undef') {
        defines.delete(after)
        continue
      }
      if (word === 'procedure' || word === 'function' || word === 'unquoted' || word === 'final') {
        left.count('preprocessor procedure', 'preprocessor procedures', number)
        skipping = { end: /^!\s*end\s?(procedure|function)\b/i, what: 'This procedure is not closed with !endprocedure', line: number }
        continue
      }
      if (word === 'theme') {
        left.say('theme', `the theme "${unquoted(after.split(/\s+from\s+/i)[0]!)}"`, number)
        continue
      }
      left.count('preprocessor line', 'preprocessor lines', number)
      continue
    }

    said = substitute(said)
    if (C4_MACRO.test(said)) refuseC4(number)

    const titled = /^title(?:\s*:\s*(.*)|\s+(.*))?$/i.exec(said)
    if (titled) {
      const words = (titled[1] ?? titled[2])?.trim() ?? ''
      if (words === '') {
        titleLines = []
        titleLine = number
      } else title = words.replace(/\\n/g, ' ')
      continue
    }
    const sprite = /^sprite\b/i.exec(said)
    if (sprite) {
      left.count('sprite', 'sprites', number)
      if (said.includes('{') && !said.includes('}')) skipping = { end: /^\}$/, what: 'This sprite is not closed with }', line: number }
      continue
    }
    if (/^skinparam\b.*\{$/i.test(said)) {
      left.count('skinparam', 'skinparams', number)
      skipping = { end: /^\}$/, braces: 1, what: 'This skinparam is not closed with }', line: number }
      continue
    }
    const block = BLOCKS.find(({ open }) => open.test(said))
    if (block) {
      left.count(block.one, block.many, number)
      skipping = { end: block.end, what: `This ${block.one} is not closed with end${block.one}`, line: number }
      continue
    }
    if (/^(?:(?:left|right|center)\s+)?(header|footer)\s+\S/i.test(said)) {
      const which = /(header|footer)/i.exec(said)![1]!.toLowerCase()
      left.count(which, `${which}s`, number)
      continue
    }
    const one = ONE_LINERS.find(([pattern]) => pattern.test(said))
    if (one) {
      one[1](one[0].exec(said)!, number, left)
      continue
    }
    const sprites = said.match(SPRITE_IN_TEXT)?.length ?? 0
    if (sprites > 0) left.count('sprite or icon in a text', 'sprites and icons in texts', number, sprites)
    lines.push({ text: said, line: number })
  }
  if (inComment) throw new DiagramFormatError("A comment is not closed with '/", raw.length)
  if (skipping) throw new DiagramFormatError(skipping.what, skipping.line)
  if (titleLines) throw new DiagramFormatError('This title is not closed with end title', titleLine)
  const open = conditions.length > 0
  if (open) throw new DiagramFormatError('A condition of the preprocessor is not closed with !endif', raw.length)
  return { lines, ...(title !== undefined && title !== '' && { title }), left, start: first + 1 }
}
