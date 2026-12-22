import { DiagramFormatError, ELEMENT_ID, nearestFillColour, nearestLineColour } from '../diagram/model'
import type { Diagram, DiagramElement, FillColour, LineColour, LineStyle, Relationship } from '../diagram/model'
import type { InteractionFragment } from './interaction'
import { tidyMultiplicity } from './model'
import type { UmlEnd } from './model'
import { SPRITE_IN_TEXT, Tally } from './plantumlReadLines'

// What the readers of PlantUML's kinds of diagram (plantumlRead<Kind>.ts) read alike: the names
// of things and the ids of ours they get, what follows a name in a declaration (an alias, the
// stereotypes, a colour, a block), the colours and line styles, the texts at the ends of a line
// and on it. The board collects the boxes and lines of one diagram as they are read.

/** A name of the file, with the brackets that say what it is: `"Long name"`, `[Web]`, `(Pay)`, `:User:`, `Order`. */
export interface ReadName {
  name: string
  /** How it was written: plain, in quotes, or in the brackets of a component, a use case or an actor. */
  form: 'plain' | 'quoted' | 'component' | 'usecase' | 'actor'
  rest: string
}

const PLAIN_NAME = /^[\p{L}\p{N}_.$\\/][\p{L}\p{N}_.$\\/'-]*?(?=$|[\s"<>{}:#,()[\]=;|*+^]|-[-.>|*o#x(]|\.[-.>|]|-?\[)/u

/** A name at the start of a text, in any of PlantUML's ways of writing one, and what follows it; none when it starts with none. */
export function readName(text: string): ReadName | undefined {
  const at = text.trimStart()
  const pairs: [string, string, ReadName['form']][] = [
    ['"', '"', 'quoted'],
    ['[', ']', 'component'],
    ['(', ')', 'usecase'],
    [':', ':', 'actor'],
  ]
  for (const [open, close, form] of pairs) {
    if (!at.startsWith(open)) continue
    const end = at.indexOf(close, 1)
    if (end < 0) return undefined
    return { name: at.slice(1, end).replace(/\\n/g, ' ').replace(/\s+/g, ' ').trim(), form, rest: at.slice(end + 1) }
  }
  const plain = PLAIN_NAME.exec(at)
  if (!plain || plain[0] === '') return undefined
  let name = plain[0]
  let rest = at.slice(name.length)
  // A generic type written onto its name: `List<T>`, not a stereotype `<<…>>`.
  const generic = /^<(?!<)[^<>]*(?:<[^<>]*>[^<>]*)*>/.exec(rest)
  if (generic) {
    name += generic[0]
    rest = rest.slice(generic[0].length)
  }
  return { name, form: 'plain', rest }
}

/** HTML's tags as PlantUML draws them: `<b>`, `</i>`, `<color:red>`, `<size:14>`, `<font color=red>`. */
const TAG = /<\/?(?:b|i|u|s|w|strike|del|plain|sup|sub|code|wave|font|color|size|back|strong|em|tt)(?:[\s:=#][^<>]*)?>/gi

/** Creole's marks around a text: bold, italic (not a web address's `//`), monospace, underline, wave. */
const CREOLE = [
  /\*\*(?=\S)(.+?)(?<=\S)\*\*/g,
  /(?<![:/])\/\/(?=[^\s/])(.+?)(?<=[^\s:/])\/\//g,
  /""(.+?)""/g,
  /__(?=\S)(.+?)(?<=\S)__/g,
  /~~(?=\S)(.+?)(?<=\S)~~/g,
]

/**
 * A text of the file as it reads, without the markup PlantUML draws it with (Creole's `**bold**`,
 * `//italic//`, `""mono""`, HTML's `<b>`, `<color:red>`) and without sprites and icons, which the
 * reading of the lines counts. A `\n` it writes is a new line where the text may have lines
 * (`lines`), else a space.
 */
export function plainText(text: string, lines = false): string {
  let said = text.replace(SPRITE_IN_TEXT, ' ').replace(TAG, '')
  for (const pair of CREOLE) said = said.replace(pair, '$1')
  said = said.replace(/\\n/g, lines ? '\n' : ' ')
  return lines
    ? said
        .split('\n')
        .map((part) => part.replace(/[ \t]+/g, ' ').trim())
        .join('\n')
        .trim()
    : said.replace(/\s+/g, ' ').trim()
}

/** The texts of a diagram as they read (`plainText`): a text that would be empty without its markup is kept as written. */
export function plainDiagram(diagram: Diagram): Diagram {
  const name = (text: string) => plainText(text) || text
  const lines = (text: string) => plainText(text, true) || text
  const fragment = (one: InteractionFragment): InteractionFragment =>
    'kind' in one
      ? { ...one, text: lines(one.text) }
      : {
          ...one,
          ...(one.text !== undefined && { text: lines(one.text) }),
          operands: one.operands.map((operand) => ({ ...operand, ...(operand.guard !== undefined && { guard: name(operand.guard) }), fragments: operand.fragments.map(fragment) })),
        }
  return {
    ...diagram,
    elements: diagram.elements.map((element) => ({ ...element, name: name(element.name), ...(element.description !== undefined && { description: lines(element.description) }) })),
    relationships: diagram.relationships.map((relationship) => ({
      ...relationship,
      ...(relationship.label !== undefined && { label: name(relationship.label) }),
      ...(relationship.uml?.guard !== undefined && { uml: { ...relationship.uml, guard: name(relationship.uml.guard) } }),
    })),
    ...(diagram.frames && { frames: diagram.frames.map((frame) => ({ ...frame, name: name(frame.name) })) }),
    ...(diagram.interaction && {
      interaction: {
        ...diagram.interaction,
        fragments: diagram.interaction.fragments.map(fragment),
        ...(diagram.interaction.stateChanges && { stateChanges: diagram.interaction.stateChanges.map((change) => ({ ...change, state: name(change.state) })) }),
        ...(diagram.interaction.timeConstraints && { timeConstraints: diagram.interaction.timeConstraints.map((constraint) => ({ ...constraint, text: lines(constraint.text) })) }),
      },
    }),
  }
}

/** What follows a name in a declaration. */
export interface DeclarationTail {
  alias?: ReadName
  stereotypes: string[]
  /** The colour as written, `#LightBlue`, `#back:pink;line:red`. */
  colour?: string
  /** A block opened after it: `{` (braces), `[` (a description over lines); `{}` opens and closes. */
  open?: '{' | '[' | '{}'
  extends: string[]
  implements: string[]
  /** What stands after a colon: a state's description. */
  said?: string
  /** What a block opened and closed on the same line holds: `{ SMALL, MEDIUM }`. */
  inline?: string
  /** A stereotype's spot (`<< (S,#FF7700) Singleton >>`) was there. */
  spots: number
  /** What it could not read, for the reader to refuse. */
  rest: string
}

/** The stereotypes in `<<…>>` at the start of a text, with a spot's letter and colour left out. */
function readStereotype(text: string): { names: string[]; spot: boolean; rest: string } | undefined {
  if (!text.startsWith('<<')) return undefined
  const end = text.indexOf('>>', 2)
  if (end < 0) return undefined
  let inside = text.slice(2, end).trim()
  let spot = false
  const spotted = /^\(\s*[^,)]*\s*(?:,\s*[^)]*)?\)\s*(.*)$/.exec(inside)
  if (spotted) {
    spot = true
    inside = spotted[1]!.trim()
  }
  const names = inside === '' ? [] : inside.split(/\s*,\s*/).filter(Boolean)
  return { names, spot, rest: text.slice(end + 2) }
}

/** What follows a name in a declaration, read as far as it goes: an alias, stereotypes, a colour, `extends`, a block. */
export function readTail(text: string): DeclarationTail {
  const tail: DeclarationTail = { stereotypes: [], extends: [], implements: [], spots: 0, rest: '' }
  let rest = text.trim()
  while (rest !== '') {
    const as = /^as\s+/i.exec(rest)
    if (as && !tail.alias) {
      const alias = readName(rest.slice(as[0].length))
      if (!alias) break
      tail.alias = alias
      rest = alias.rest.trim()
      continue
    }
    const stereotype = readStereotype(rest)
    if (stereotype) {
      // A sprite in a stereotype (`<<$cart>>`) is drawn, not applied: the reading of the lines counts it.
      tail.stereotypes.push(...stereotype.names.filter((name) => !name.startsWith('$')))
      if (stereotype.spot) tail.spots++
      rest = stereotype.rest.trim()
      continue
    }
    if (rest.startsWith('#')) {
      const colour = /^#(?:#\[[^\]]*\])?[^\s{[]*/.exec(rest)![0]
      tail.colour = tail.colour === undefined ? colour : `${tail.colour};${colour}`
      rest = rest.slice(colour.length).trim()
      continue
    }
    const inherits = /^(extends|implements)\s+([^{]*?)(?=\s+(?:extends|implements)\s|\s*\{|$)/i.exec(rest)
    if (inherits) {
      const names = inherits[2]!.split(',').map((name) => name.trim()).filter(Boolean)
      ;(inherits[1]!.toLowerCase() === 'extends' ? tail.extends : tail.implements).push(...names)
      rest = rest.slice(inherits[0].length).trim()
      continue
    }
    if (rest === '{' || rest === '[') {
      tail.open = rest
      rest = ''
      continue
    }
    const closed = /^\{(.*)\}$/.exec(rest)
    if (closed) {
      tail.open = '{}'
      if (closed[1]!.trim() !== '') tail.inline = closed[1]!.trim()
      rest = ''
      continue
    }
    if (rest.startsWith(':')) {
      tail.said = rest.slice(1).trim()
      rest = ''
      continue
    }
    break
  }
  tail.rest = rest
  return tail
}

/** A colour of PlantUML as a value of ours can be read from: `#LightBlue`, `LightBlue`, `#ADD8E6`; a gradient's first colour. */
function colourValue(said: string): string {
  const bare = said.trim().replace(/^#/, '').split(/[-|\\/]/)[0]!.trim()
  return /^([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(bare) && nearestFillColour(bare) === undefined ? `#${bare}` : bare
}

/** The fill a colour of a box gives (`#pink`, `#back:pink;line:red`), and whether it styles the outline or the text too. */
export function fillOf(colour: string | undefined): { fill?: FillColour; styled: boolean } {
  if (colour === undefined) return { styled: false }
  let fill: FillColour | undefined
  let styled = false
  colour.split(';').forEach((part, at) => {
    const said = part.trim()
    if (said === '') return
    if (said.startsWith('##')) {
      styled = true
      return
    }
    const keyed = /^#?(back|line|text|line\.[a-z]+)(?::(.*))?$/i.exec(said)
    if (keyed) {
      if (keyed[1]!.toLowerCase() === 'back') fill = nearestFillColour(colourValue(keyed[2] ?? '')) ?? fill
      else styled = true
      return
    }
    if (at === 0 || fill === undefined) fill = nearestFillColour(colourValue(said)) ?? fill
  })
  return { ...(fill !== undefined && { fill }), styled }
}

/** What a line's style in brackets says (`-[#red,dashed]->`): its colour, dashes, and whether it is hidden or bold. */
export interface LinkStyle {
  colour?: LineColour
  line?: LineStyle
  hidden?: true
  bold?: true
}

export function linkStyleOf(said: string | undefined): LinkStyle {
  const style: LinkStyle = {}
  for (const part of (said ?? '').split(/[,;]/).map((one) => one.trim().toLowerCase())) {
    if (part === '') continue
    if (part.startsWith('#') && !/^#?(line|text)[:.]/.test(part)) style.colour ??= nearestLineColour(colourValue(part))
    else if (/^#?line:/.test(part)) style.colour ??= nearestLineColour(colourValue(part.replace(/^#?line:/, '')))
    else if (part === 'hidden') style.hidden = true
    else if (/^#?(line\.)?dashed$/.test(part)) style.line = 'dashed'
    else if (/^#?(line\.)?dotted$/.test(part)) style.line = 'dotted'
    else if (/^#?(line\.)?bold$/.test(part) || /^thickness\s*=\s*([2-9]|\d{2,})/.test(part)) style.bold = true
  }
  return style
}

const MULTIPLICITY = /^(\*|\d+|[nNmM]|(\d+|\*)\s*\.\.\s*(\d+|\*|[nNmM]))$/

/** The texts at an end of a line, in quotes (`"orders\n1..*"`): its multiplicity and its role. */
export function endOf(said: string | undefined): UmlEnd {
  const end: UmlEnd = {}
  for (const part of (said ?? '').split(/\\n|\n/).map((one) => one.trim()).filter(Boolean)) {
    if (MULTIPLICITY.test(part) && end.multiplicity === undefined) end.multiplicity = tidyMultiplicity(part)!
    else if (end.role === undefined) end.role = part
    else end.role = `${end.role} ${part}`
  }
  return end
}

/** What a line says after its colon, split: a keyword in `<<…>>` first, a technology in brackets last, the label between. */
export function labelOf(said: string | undefined): { keyword?: string; label?: string; technology?: string } {
  let text = (said ?? '').replace(/\\n/g, ' ').trim().replace(/^"(.*)"$/, '$1').trim()
  // The small arrow a label may have at either end says which way to read it, not what it is.
  text = text.replace(/^[<>]\s+/, '').replace(/\s+[<>]$/, '').replace(/^[<>]$/, '').trim()
  const keyword = /^<<\s*([^>]*?)\s*>>\s*(.*)$/.exec(text)
  if (keyword) text = keyword[2]!.trim()
  const bracket = /^(.*?)\s*\[([^\]]*)\]$/.exec(text)
  const technology = bracket?.[2]?.trim()
  if (bracket && technology) text = bracket[1]!.trim()
  return { ...(keyword && keyword[1] && { keyword: keyword[1] }), ...(text !== '' && { label: text }), ...(technology && bracket && { technology }) }
}

/** An element as it is read, with what the reader finds out about it on the way. */
export type ReadElement = DiagramElement & { line: number }

/**
 * The boxes and lines of one diagram as they are read: each box by the names the file gives it,
 * with an id of ours, and what was left out.
 *
 * A box is known by its code: the alias the file gives it, else the name it was declared or first
 * used by. That is what the file refers to it by; the name it shows only says how it is drawn, and
 * two boxes may show the same. A shown name finds a box only where no code is that name and that
 * box alone shows it.
 */
export class Board {
  readonly elements: ReadElement[] = []
  readonly relationships: (Relationship & { at?: number })[] = []
  readonly left = new Tally()
  private readonly byCode = new Map<string, ReadElement>()
  private readonly byShown = new Map<string, ReadElement[]>()
  private readonly byId = new Map<string, ReadElement>()
  private readonly taken = new Set<string>()
  /** The next suffix to try for each base of an id. */
  private readonly suffixes = new Map<string, number>()
  private notes = 0

  /** An id of ours for a name of the file: the name itself where it is one and free, else one made from it. */
  idFor(name: string): string {
    let base = name.replace(/<.*$/, '').replace(/[^A-Za-z0-9_]+/g, '_').replace(/^_+|_+$/g, '')
    if (base === '') base = 'box'
    if (!ELEMENT_ID.test(base)) base = `_${base}`
    // Each base counts on from the suffix it gave last, so many boxes of one name take no longer each.
    let id = base
    let n = this.suffixes.get(base.toLowerCase()) ?? 2
    while (this.taken.has(id.toLowerCase())) id = `${base}_${n++}`
    this.suffixes.set(base.toLowerCase(), n)
    this.taken.add(id.toLowerCase())
    return id
  }

  /** The box a name of the file stands for: the one of that code, else the one box that shows that name; none before it is made. */
  find(name: string): ReadElement | undefined {
    return this.byCode.get(name) ?? this.shownBy(name)
  }

  /** The box of a code only, as a declaration finds what it declares again. */
  code(name: string): ReadElement | undefined {
    return this.byCode.get(name)
  }

  /** The one box that shows a name; none when no box or more than one shows it. */
  shownBy(name: string): ReadElement | undefined {
    const all = this.byShown.get(name)
    return all?.length === 1 ? all[0] : undefined
  }

  /** The box of an id of ours. */
  byIdOf(id: string): ReadElement | undefined {
    return this.byId.get(id)
  }

  /**
   * A new box, known by its codes (the first its id is made of, unless `idFrom` says another) and
   * by the names it shows.
   */
  add(codes: readonly string[], element: Omit<DiagramElement, 'id'>, line: number, options: { shown?: readonly string[]; idFrom?: string } = {}): ReadElement {
    const made = { id: this.idFor(options.idFrom ?? codes[0] ?? element.name), ...element, line } as ReadElement
    this.elements.push(made)
    this.byId.set(made.id, made)
    for (const code of codes) this.alias(code, made)
    for (const name of options.shown ?? []) this.show(name, made)
    return made
  }

  /** One more code the file knows a box by. */
  alias(name: string, element: ReadElement): void {
    if (!this.byCode.has(name)) this.byCode.set(name, element)
  }

  /** One more name a box shows. */
  show(name: string, element: ReadElement): void {
    const all = this.byShown.get(name)
    if (!all) this.byShown.set(name, [element])
    else if (!all.includes(element)) all.push(element)
  }

  /**
   * Puts a box inside another, unless that would put it inside itself or inside a box it holds:
   * then it stays where it stood first, and that is said.
   */
  place(element: ReadElement, inside: string | undefined, line: number): void {
    if (inside === undefined || element.inside === inside) return
    if (this.holds(element, inside)) this.left.count('box inside a box it holds, kept where it stood first', 'boxes inside boxes they hold, kept where they stood first', line)
    else element.inside = inside
  }

  /**
   * Puts a port on a box, unless the box stands in or on that port: then it stays where it is. The
   * port is a part of that box and stands in no other, so it goes where the box goes.
   */
  stick(port: ReadElement, on: ReadElement, line: number): void {
    if (this.holds(port, on.id)) {
      this.left.count('port on a box it holds, kept where it stood first', 'ports on boxes they hold, kept where they stood first', line)
      return
    }
    delete port.inside
    port.attachedTo = on.id
  }

  /** The box a thing stands in: for a port on a box, the one that box stands in. */
  around(element: ReadElement): string | undefined {
    let at = element
    while (at.shape !== 'stickyNote' && at.attachedTo !== undefined) at = this.byId.get(at.attachedTo)!
    return at.inside
  }

  /** Whether the box of an id is this one, or stands in it or on it, however far out. */
  private holds(element: ReadElement, id: string): boolean {
    const passed = new Set<string>()
    const ways = [id]
    for (let at = ways.pop(); at !== undefined; at = ways.pop()) {
      if (at === element.id) return true
      if (passed.has(at)) continue
      passed.add(at)
      const { inside, attachedTo } = this.byId.get(at) ?? {}
      if (inside !== undefined) ways.push(inside)
      if (attachedTo !== undefined) ways.push(attachedTo)
    }
    return false
  }

  /** A sticky note with a text, its name the text's first line; the alias the file gives it, if any. */
  note(text: string, line: number, options: { alias?: string; colour?: string; attachedTo?: string; inside?: string } = {}): ReadElement {
    const said = text.trim()
    const first = said.split('\n').find((part) => part.trim() !== '')?.trim() ?? 'Note'
    const { fill } = fillOf(options.colour)
    let id: string
    if (options.alias !== undefined) id = this.idFor(options.alias)
    else {
      do id = `note${++this.notes}`
      while (this.taken.has(id.toLowerCase()))
      this.taken.add(id.toLowerCase())
    }
    const made: ReadElement = {
      id,
      kind: 'box',
      name: first,
      shape: 'stickyNote',
      ...(said !== '' && { description: said }),
      ...(fill !== undefined && { fill }),
      ...(options.attachedTo !== undefined && { attachedTo: options.attachedTo }),
      ...(options.inside !== undefined && { inside: options.inside }),
      line,
    }
    this.elements.push(made)
    this.byId.set(made.id, made)
    if (options.alias !== undefined) this.byCode.set(options.alias, made)
    return made
  }

  /** The boxes as the diagram has them, without what only the reading needed. */
  boxes(): DiagramElement[] {
    return this.elements.map(({ line: _, ...element }) => element)
  }

  /** The lines as the diagram has them. */
  lines(): Relationship[] {
    return this.relationships.map(({ at: _, ...relationship }) => relationship)
  }
}

/** A refusal of a line a reader of one kind cannot read: the line's text kept, so that a tie of kinds can be said without naming one. */
export class UnreadLine extends DiagramFormatError {
  constructor(
    what: string,
    /** The line as it was read. */
    readonly said: string,
    line: number,
  ) {
    super(`Cannot read this line of ${/^[aeiou]/i.test(what) ? 'an' : 'a'} ${what}: ${said}`, line)
  }
}

/** A refusal of a line a reader cannot read, in words, with the line. */
export function cannotRead(what: string, line: { text: string; line: number }): never {
  throw new UnreadLine(what, line.text, line.line)
}
