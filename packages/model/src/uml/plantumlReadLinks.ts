import { linkStyleOf } from './plantumlReadParts'
import type { LinkStyle } from './plantumlReadParts'
import type { UmlConnection, UmlConnectionMetaclass } from './model'
import { tableOf } from '../own'

// A line between two things as PlantUML writes it in its class, use case, component, deployment
// and state diagrams (plantuml.com/class-diagram, "Relations between classes"): the two ends, what
// stands at each end of the line (`<|`, `*`, `o`, `>`, `x`, a ball `0` or a socket `(`), the line of
// dashes, of dots, of equals signs (bold) or of tildes (dotted), its direction (`-up->`) and style in
// brackets (`-[#red,dashed]->`) or after its end (`#red;line.dashed`), the texts in quotes at its
// ends, a qualifier in brackets beside an end (`Shop [code] -- Shelf`) and its label after a colon. What the decorations mean is each reader's to
// say; this reads only how the line is written.

/** A line as written, its ends by the names the file gives them. */
export interface ReadLink {
  from: string
  to: string
  /** The texts in quotes at the start and the end of the line. */
  fromEnd?: string
  toEnd?: string
  /** What stands at its start and at its end, as written: `<|`, `*`, `o`, `>`, `|>`, `x`, `0`, `(`; `''` for nothing. */
  head: string
  tail: string
  /** What stands in its middle: a ball and socket (`0)`, `(0`), a ball, a socket; `''` for nothing. */
  middle: string
  /** A line of dots (`..`), not of dashes. */
  dotted: boolean
  style: LinkStyle
  /** How many qualifiers in brackets stand beside its ends: UML's data has no place for them. */
  qualifiers: number
  /** What follows the colon, as written. */
  said?: string
}

const HEAD = String.raw`<\|\||<\||<<|\|o|\|\||\}o|\}\||<|\*|o|#|x|\}|\+|\^|\(0\)|\(0|0\)|0|\(\)|\(|\)`
const TAIL = String.raw`\|\|>|\|>|>>|o\||\|\||o\{|\|\{|>|\*|o|#|x|\{|\+|\^|\(0\)|0\(|\(0|0\)|0|\(\)|\(|\)`
const MIDDLE = String.raw`\(0\)|0\)|\(0|0|\(\)|\(|\)`
const DIRECTION = String.raw`up|down|left|right|le|ri|do|u|d|l|r`
const STYLE = String.raw`\[[^\]]*\]`
const ARROW = String.raw`(${HEAD})?([-.=~]+)(${STYLE})?(?:${DIRECTION})?(${STYLE})?(?:(${MIDDLE})([-.=~]+))?([-.=~]*)(${TAIL})?`
/** A style after the end of a line: `#red`, `#red;line.dashed`, `#line:red;text:blue`. */
const AFTER_STYLE = String.raw`#[\w.#]*(?::[\w#]+)?(?:;[\w.#]+(?::[\w#]+)?)*`

/** The ends a class diagram's lines join: a name in quotes, or a name of its own (`Order`, `net.shop.Cart`, `Order::id`). */
export const CLASS_END = String.raw`"[^"]+"|[\p{L}\p{N}_.$][\p{L}\p{N}_.$]*(?:<[^<>]*>)?(?:::[\p{L}\p{N}_$]+)?`

/** A reader of the lines whose ends are written as `end` says (a source of a regular expression). */
export function linkReader(end: string): (text: string) => ReadLink | undefined {
  const pattern = new RegExp(
    String.raw`^(${end})(?:\s*\[([^\]]*)\])?\s*(?:"([^"]*)"\s*)?${ARROW}\s*(?:"([^"]*)"\s*)?(?:\[([^\]]*)\]\s*)?(${end})(?:\s+(${AFTER_STYLE}))?\s*(?::\s*(.*))?$`,
    'u',
  )
  return (text) => {
    const found = pattern.exec(text.trim())
    if (!found) return undefined
    const [, from, fromQualifier, fromEnd, head, line1, style1, style2, middle, line2, line3, tail, toEnd, toQualifier, to, after, said] = found
    const line = `${line1 ?? ''}${line2 ?? ''}${line3 ?? ''}`
    const style = [style1, style2]
      .filter(Boolean)
      .map((bracket) => bracket!.slice(1, -1))
      .concat(after ? [after] : [])
      .join(',')
    const read = linkStyleOf(style)
    if (line.includes('=')) read.bold = true
    if (line.includes('~')) read.line ??= 'dotted'
    return {
      from: from!,
      to: to!,
      ...(fromEnd !== undefined && { fromEnd }),
      ...(toEnd !== undefined && { toEnd }),
      head: head ?? '',
      tail: tail ?? '',
      middle: middle ?? '',
      dotted: line.includes('.'),
      style: read,
      qualifiers: [fromQualifier, toQualifier].filter((one) => one !== undefined).length,
      ...(said !== undefined && { said }),
    }
  }
}

/** The keyword of a line and the metaclass it says (UML's `CONNECTION_KEYWORD`, and what tools write). */
export const LINE_KEYWORD: Record<string, Partial<UmlConnection> & { metaclass: UmlConnectionMetaclass }> = tableOf({
  include: { metaclass: 'Include' },
  extend: { metaclass: 'Extend' },
  extends: { metaclass: 'Extend' },
  import: { metaclass: 'PackageImport' },
  access: { metaclass: 'PackageImport', visibility: 'private' },
  merge: { metaclass: 'PackageMerge' },
  manifest: { metaclass: 'Manifestation' },
  deploy: { metaclass: 'Deployment' },
  apply: { metaclass: 'ProfileApplication' },
  delegate: { metaclass: 'Connector', kind: 'delegation' },
})

/** What a mark at the end of an entity relation says of how many: `||` one, `}o` none or more. */
export const ENTITY_MARKS: Record<string, string> = tableOf({ '||': '1', '|o': '0..1', 'o|': '0..1', '}|': '1..*', '|{': '1..*', '}o': '0..*', 'o{': '0..*' })

/** A label with an unknown keyword kept in it, as written: `<<use>> later`. */
export function labelWithKeyword(keyword: string | undefined, label: string | undefined): string | undefined {
  const said = [keyword !== undefined ? `<<${keyword}>>` : undefined, label].filter(Boolean).join(' ')
  return said === '' ? undefined : said
}
