import { DiagramFormatError, ELEMENT_ID, nearestFillColour, nearestLineColour } from './model'
import type { BoxShape, Diagram, DiagramElement, FillColour, LineColour, LineStyle, Relationship } from './model'
import { counted, leftOutCounted } from './importReport'
import type { TextRead } from './importReport'
import { mermaidFrontMatter } from './mermaidFrontMatter'
import { mermaidFirstStatement, mermaidLabel, withoutDirectives } from './mermaidText'

// A Mermaid flowchart, read as boxes: every node is a box, every subgraph a box with its nodes
// inside it, every arrow a connection. Read only: the app writes Mermaid as C4 diagrams.
// It comes in true to what it says, as a drawing does (J180): a node's shape where we have it,
// written with brackets (`[(db)]`) or by name (`db@{ shape: cyl }`); its fill, as its `style`, its
// classes (`classDef`, `class`, `:::`) or the class `default` give it; an arrow's colour
// (`linkStyle 3 stroke:#f80`), the nearest of ours, dotted (`-.->`) or dashed (`stroke-dasharray`);
// the title of its front matter. What has no place in Drillgram is said, counted, in the import's
// report (`TextRead.left`): a direction other than top to bottom, thick arrows, ends other than one
// arrowhead, arrows to the node they leave, arrows drawn twice, links and subgraphs that only lay
// out (`~~~`, a subgraph without a name), styles of outlines and text, shapes named in `@{ }` that
// Drillgram has no place for, icons and pictures,
// animations and curves of arrows, click actions, the accessible title and description, the
// layout ELK, Mermaid's settings (a directive `%%{init: …}%%`, a front matter's `config`).
//
// It is read as Mermaid reads it: `;` ends a statement as a new line does; a text in quotes and a
// `@{ … }` may go on over several lines, and a chain on the next line that starts with an arrow;
// an id may hold a dash, but an arrow ends it (`a-b-->c`); a node stands in the first subgraph
// that closes and mentions it (Mermaid's `makeUniq`), not where it is first mentioned. A label is
// read without its markup (`mermaidLabel`): a `<br>` is a new line.

/** Whether a text is a Mermaid flowchart: it starts with `flowchart`, `flowchart-elk` or `graph`. */
export function isFlowchart(text: string): boolean {
  return /^(flowchart(-elk)?|graph)(\s|;|$)/.test(mermaidFirstStatement(text))
}

/** An id of a node: letters, digits, `_`, `.` and a dash that starts no arrow (`-->`, `-.->`, `->`). */
const NODE_ID = /^[\p{L}\p{N}_](?:[\p{L}\p{N}_.]|-(?![->.]))*/u

/** The start of a link: what a line that goes on with a chain starts with. */
const LINK_START = /^(?:[<ox]?(?:--|==|-\.|~~~)|&)/

/** Statements that end at the end of their line only: what they say may hold a `;`. */
const LINE_STATEMENT = /^(?:style|classDef|linkStyle|click|accTitle|accDescr)\b/

/**
 * The statements of a flowchart's text, each with the line it starts on: split at a new line and
 * at `;`, but not in quotes, a `@{ … }`, an entity code (`#quot;`) or an `accDescr { … }`; a
 * comment (`%%`) taken out; a line that starts with an arrow joined to the statement before.
 */
function statements(text: string): { content: string; line: number }[] {
  const found: { content: string; line: number }[] = []
  let current = ''
  let start = 1
  let line = 1
  let quote: string | undefined
  let quoteLine = 1
  let braces = 0
  const close = () => {
    const content = current.trim()
    if (content !== '') found.push({ content, line: start })
    current = ''
  }
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (current.trim() === '' && quote === undefined && braces === 0) {
      start = line
      // A statement of a line: to its end, an `accDescr { … }` to its brace.
      const rest = text.slice(at)
      const whole = LINE_STATEMENT.exec(rest.trimStart())
      if (whole && !/^\s/.test(char)) {
        const block = /^accDescr\s*\{/.test(rest) ? rest.indexOf('}') : -1
        const end = block >= 0 ? block + 1 : rest.indexOf('\n') < 0 ? rest.length : rest.indexOf('\n')
        const said = rest.slice(0, end)
        found.push({ content: (block >= 0 ? said : said.replace(/\s%%.*$/, '')).trim().replace(/;$/, '').trim(), line: start })
        line += (said.match(/\n/g) ?? []).length
        at += end - 1
        continue
      }
    }
    if (quote !== undefined) {
      if (char === '\n') line++
      if (char === quote) quote = undefined
      current += char
      continue
    }
    if (char === '"' || (char === "'" && braces > 0)) {
      quote = char
      quoteLine = line
      current += char
      continue
    }
    if (char === '%' && text[at + 1] === '%') {
      while (at + 1 < text.length && text[at + 1] !== '\n') at++
      continue
    }
    if (char === '@' && text[at + 1] === '{') braces++
    else if (char === '}' && braces > 0) braces--
    if (char === '\n') {
      line++
      if (braces > 0) {
        current += char
        continue
      }
      // A chain goes on on the next line when that line starts with an arrow.
      const next = text.slice(at + 1).split('\n')[0]!.trim()
      if (current.trim() !== '' && LINK_START.test(next) && !LINE_STATEMENT.test(current.trim())) {
        current += ' '
        continue
      }
      close()
      continue
    }
    if (char === ';' && braces === 0 && !/#\w+$/.test(current)) {
      close()
      continue
    }
    current += char
  }
  if (quote !== undefined) throw new DiagramFormatError('A text in quotes is not closed', quoteLine)
  close()
  return found
}

/** A style's properties, by name: `fill:#f9f,stroke:#333` (`;` too). */
function properties(said: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const part of said.split(/[,;](?![^(]*\))/)) {
    const at = part.indexOf(':')
    if (at > 0) found.set(part.slice(0, at).trim().toLowerCase(), part.slice(at + 1).trim())
  }
  return found
}

/**
 * How a node's label is wrapped, the longest opening first, and the shape each closing gives the
 * node: a database is a cylinder here too.
 */
const SHAPES: [open: string, close: [closing: string, shape?: BoxShape][]][] = [
  ['(((', [[')))', 'doubleCircle']]],
  ['([', [['])', 'stadium']]],
  ['[[', [[']]', 'subroutine']]],
  ['[(', [[')]', 'cylinder']]],
  ['((', [['))', 'circle']]],
  ['{{', [['}}', 'hexagon']]],
  ['[/', [['/]', 'parallelogram'], ['\\]', 'trapezoid']]],
  ['[\\', [['\\]', 'leanLeft'], ['/]', 'invTrapezoid']]],
  ['>', [[']', 'odd']]],
  ['[', [[']']]],
  ['(', [[')']]],
  ['{', [['}', 'diamond']]],
]

/**
 * The shapes a node is given by name (`a@{ shape: cyl }`, Mermaid 11.3 and later), under every
 * name Mermaid has for each (mermaid.js.org/syntax/flowchart.html). `plain`: a box without a
 * shape, which is what a rectangle is here, and what a fork or join bar becomes.
 */
const NAMED: [shape: BoxShape | 'plain' | 'person', names: string][] = [
  ['plain', 'rect proc process rectangle rounded event fork join'],
  ['hourglass', 'hourglass collate'],
  ['bolt', 'bolt com-link lightning-bolt'],
  ['person', 'person'],
  ['stadium', 'stadium pill terminal'],
  ['subroutine', 'fr-rect framed-rectangle subproc subprocess subroutine'],
  ['cylinder', 'cyl cylinder database db'],
  ['queue', 'h-cyl das horizontal-cylinder'],
  ['disk', 'lin-cyl disk lined-cylinder'],
  ['circle', 'circle circ sm-circ small-circle start'],
  ['filledCircle', 'f-circ filled-circle junction'],
  ['circleCross', 'cross-circ crossed-circle summary'],
  ['doubleCircle', 'dbl-circ double-circle fr-circ framed-circle stop'],
  ['diamond', 'diam decision diamond question'],
  ['hexagon', 'hex hexagon prepare'],
  ['parallelogram', 'lean-r in-out lean-right'],
  ['leanLeft', 'lean-l lean-left out-in'],
  ['trapezoid', 'trap-b priority trapezoid trapezoid-bottom'],
  ['invTrapezoid', 'trap-t inv-trapezoid manual trapezoid-top'],
  ['odd', 'odd'],
  ['card', 'notch-rect card notched-rectangle'],
  ['delay', 'delay half-rounded-rectangle'],
  ['display', 'curv-trap curved-trapezoid display'],
  ['divided', 'div-rect div-proc divided-process divided-rectangle'],
  ['document', 'doc document'],
  ['linedDocument', 'lin-doc lined-document'],
  ['taggedDocument', 'tag-doc tagged-document'],
  ['documents', 'docs documents st-doc stacked-document'],
  ['processes', 'st-rect processes procs stacked-rectangle'],
  ['linedProcess', 'lin-rect lin-proc lined-process lined-rectangle shaded-process'],
  ['taggedProcess', 'tag-rect tag-proc tagged-process tagged-rectangle'],
  ['triangle', 'tri extract triangle'],
  ['flippedTriangle', 'flip-tri flipped-triangle manual-file'],
  ['internalStorage', 'win-pane internal-storage window-pane'],
  ['loopLimit', 'notch-pent loop-limit notched-pentagon'],
  ['manualInput', 'sl-rect manual-input sloped-rectangle'],
  ['paperTape', 'flag paper-tape'],
  ['storedData', 'bow-rect bow-tie-rectangle stored-data'],
  ['text', 'text'],
  ['brace', 'brace brace-l comment'],
  ['braceRight', 'brace-r'],
  ['braces', 'braces'],
  ['bang', 'bang'],
  ['browser', 'browser'],
  ['bucket', 'bucket'],
  ['console', 'console'],
  ['dataStore', 'datastore data-store'],
  ['folder', 'folder directory'],
  ['cloud', 'cloud'],
]
const BY_NAME = new Map(NAMED.flatMap(([shape, names]) => names.split(' ').map((name) => [name, shape] as const)))

/** What a `@{ ... }` after an id says, as its keys and values: `shape: cyl, label: "Orders DB"`, a key a line too. */
function said(block: string): Map<string, string> {
  const found = new Map<string, string>()
  for (const [, key, quoted, single, bare] of block.matchAll(/([\w-]+)\s*:\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|([^,\n]*))/g)) {
    found.set(key!, (quoted ?? single ?? bare ?? '').trim())
  }
  return found
}

/** The `@{ ... }` at the start of `rest`, to its closing brace; a brace inside quotes is text. */
function block(rest: string): { inner: string; length: number } | undefined {
  if (!rest.startsWith('@{')) return undefined
  let quote: string | undefined
  for (let at = 2; at < rest.length; at++) {
    const char = rest[at]!
    if (char === '\\' && quote !== undefined) at++
    else if (quote === undefined && (char === '"' || char === "'")) quote = char
    else if (char === quote) quote = undefined
    else if (char === '}' && quote === undefined) return { inner: rest.slice(2, at), length: at + 1 }
  }
  return undefined
}

/** The keys that make a `@{ ... }` a node's: without one of them it says how an arrow looks. */
const OF_A_NODE = ['shape', 'label', 'icon', 'img']

/** An icon of Font Awesome in a label: `fa:fa-car`, `fab:fa-github`. */
const ICON = /\bfa[bklrs]?:fa-[\w-]+/g

/** A label as plain words: without its quotes, markup and icons, a line break (`<br>`, a new line in quotes) a new line; and how many icons it had. */
function words(label: string): { said: string; icons: number } {
  const unquoted = label.trim().replace(/^"([\s\S]*)"$/, '$1').trim().replace(/^`([\s\S]*)`$/, '$1')
  const icons = unquoted.match(ICON)?.length ?? 0
  const said = mermaidLabel(unquoted.replace(ICON, ''))
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line, at, all) => line !== '' || (at > 0 && at < all.length - 1))
    .join('\n')
    .trim()
  return { said, icons }
}

interface Node {
  /** The id in the file. */
  file: string
  name: string
  /** Its classes, in the order given (`:::x`, `class a x`): the last that fills it does. */
  classes: string[]
  /** The fill its own `style` gives. */
  fill?: string
  /** The subgraph it stands in, by its id in the file: the first to close that mentions it. */
  inside?: string
  /** A subgraph without a name: it only lays out, and is no box. */
  unseen?: boolean
  shape?: BoxShape
  person?: boolean
}

/** How a link is drawn: its line, and its ends (an arrowhead `>`, a circle `o`, a cross `x`, none ``). */
interface LinkLook {
  drawn: boolean
  dotted: boolean
  thick: boolean
  start: string
  end: string
}

/** How a link of these marks is drawn: `<` `-.-` `>`, `==` `>`, `~~~`. */
function look(start: string, body: string, end: string): LinkLook {
  return { drawn: !body.startsWith('~'), dotted: body.includes('.'), thick: body.startsWith('='), start, end }
}

/** What `linkStyle` says of a line: its colour, and dashes. */
interface LineLook {
  colour?: LineColour
  dashed?: boolean
}

/** Reads a Mermaid flowchart for the import, with what it leaves out; throws `DiagramFormatError` with a 1-based `line`. */
export function readFlowchart(source: string): TextRead {
  const front = mermaidFrontMatter(source)
  const { body, directives } = withoutDirectives(front.body)
  const nodes = new Map<string, Node>()
  const order: string[] = []
  /** Every link of the file in its order, the ones not drawn too: `linkStyle` counts them all. */
  const links: { from: string; to: string; label?: string; look: LinkLook }[] = []
  /** What `linkStyle` gives: a look by the number of the link, and one for all the others. */
  const lineLooks = new Map<number, LineLook>()
  let usual: LineLook = {}
  /** The fills of the classes, by name; `default` fills every node. */
  const classFills = new Map<string, string>()
  /** What is left out, counted as it is met. */
  const left = {
    direction: undefined as string | undefined,
    elk: false,
    shapes: 0,
    subgraphDirections: 0,
    styles: 0,
    icons: 0,
    pictures: 0,
    animations: 0,
    curves: 0,
    clicks: 0,
    accessible: new Set<'title' | 'description'>(),
  }
  /** A style's properties that are not kept: those besides `kept`; counted once a statement. */
  const styled = (said: Map<string, string>, kept: readonly string[]) => {
    if ([...said.keys()].some((key) => !kept.includes(key))) left.styles++
  }
  /** The open subgraphs, the innermost last, each with the nodes mentioned in it (an inner subgraph once it is closed). */
  const open: string[] = []
  const mentioned: Set<string>[] = []
  /** The subgraphs, by their ids in the file: the class `default` fills no subgraph. */
  const subgraphs = new Set<string>()
  let made = 0
  let started = false

  /** A label as plain words, its icons counted. */
  const text = (label: string): string => {
    const { said, icons } = words(label)
    left.icons += icons
    return said
  }

  const mention = (file: string, label?: string) => {
    let node = nodes.get(file)
    if (!node) {
      node = { file, name: file, classes: [] }
      nodes.set(file, node)
      order.push(file)
    }
    const said = label === undefined ? '' : text(label)
    if (said !== '') node.name = said
    return node
  }
  /** Whether a node stands, at any depth, in another. */
  const within = (file: string, around: string) => {
    for (let at = nodes.get(file)?.inside; at !== undefined; at = nodes.get(at)?.inside) if (at === around) return true
    return false
  }
  /** A subgraph closed: the nodes mentioned in it that stand in none yet stand in it. */
  const closeSubgraph = () => {
    const subgraph = open.pop()!
    for (const file of mentioned.pop()!) {
      const node = nodes.get(file)!
      if (node.inside === undefined && file !== subgraph && !within(subgraph, file)) node.inside = subgraph
    }
    mentioned.at(-1)?.add(subgraph)
  }

  /** The class after a node (`a:::warn`), given to it: the rest after it. */
  const classed = (node: Node, rest: string) => {
    const found = /^:::([\p{L}\p{N}_-]+)/u.exec(rest)
    if (!found) return rest
    node.classes.push(found[1]!)
    return rest.slice(found[0].length)
  }

  /** A node at the start of `rest`: its id, its label in whatever shape, its class. */
  const readNode = (rest: string, line: number): { node: Node; rest: string } => {
    const id = NODE_ID.exec(rest)?.[0]
    if (id === undefined) throw new DiagramFormatError(`Expected a node, found: ${rest.slice(0, 20)}`, line)
    let after = rest.slice(id.length)
    // By name: `a@{ shape: cyl, label: "Orders DB" }`.
    const named = block(after)
    if (after.startsWith('@{')) {
      if (!named) throw new DiagramFormatError(`What is said about ${id} is not closed: } is missing`, line)
      const keys = said(named.inner)
      const node = mention(id, keys.get('label'))
      const shape = BY_NAME.get((keys.get('shape') ?? '').toLowerCase())
      if (keys.has('shape') && shape === undefined) left.shapes++
      if (shape === 'person') node.person = true
      else if (shape !== undefined && shape !== 'plain') node.shape = shape
      if (keys.has('icon')) left.icons++
      if (keys.has('img')) left.pictures++
      return { node, rest: classed(node, after.slice(named.length)) }
    }
    let label: string | undefined
    let shape: BoxShape | undefined
    const wrapped = SHAPES.find(([opening]) => after.startsWith(opening))
    if (wrapped) {
      const [opening, closings] = wrapped
      const body = after.slice(opening.length)
      // A label in quotes may hold any bracket: it ends at its closing quote.
      const quoted = /^\s*"((?:[^"\\]|\\.)*)"\s*/.exec(body)
      const from = quoted ? quoted[0].length : 0
      const ends = closings.map(([closing, gives]) => ({ closing, gives, at: body.indexOf(closing, from) })).filter((end) => end.at >= 0)
      const end = ends.sort((a, b) => a.at - b.at)[0]
      if (!end) throw new DiagramFormatError(`The label of ${id} is not closed`, line)
      label = quoted ? quoted[1] : body.slice(0, end.at)
      shape = end.gives
      after = body.slice(end.at + end.closing.length)
    }
    const node = mention(id, label)
    if (shape) node.shape = shape
    return { node, rest: classed(node, after) }
  }

  /** A link at the start of `rest`: how it is drawn, and the text on it. */
  const readLink = (from: string): { look: LinkLook; label?: string; rest: string } | undefined => {
    // An arrow may have an id before it (`a e1@--> b`): it says nothing here.
    const rest = from.replace(/^\s*[\w-]+@(?=[-=.~<ox])/, '')
    const onIt = (label: string | undefined) => {
      const said = label === undefined ? '' : text(label)
      return said === '' ? undefined : said
    }
    // An arrow as Mermaid's lexer takes it, the longest first (`--o` before `--` and a text): `-->`, `---`, `--o`, `==>`, `-.->`, `~~~`, then |text|.
    let found = /^\s*([<ox]?)(-{3,}|-{2}(?=[>ox])|={3,}|={2}(?=[>ox])|-?\.+-|~{3,})([>ox]?)\s*(?:\|([^|]*)\|\s*)?/.exec(rest)
    if (found) return { look: look(found[1]!, found[2]!, found[3]!), label: onIt(found[4]), rest: rest.slice(found[0].length) }
    // --> |text| after an arrow Mermaid would not take alone.
    found = /^\s*([<ox]?)(-{2,}|={2,}|-\.+-?|~{3,})([>ox]?)\s*\|([^|]*)\|\s*/.exec(rest)
    if (found) return { look: look(found[1]!, found[2]!, found[3]!), label: onIt(found[4]), rest: rest.slice(found[0].length) }
    // -- text -->, -. text .->, == text ==>
    found = /^\s*([<ox]?)(--|==|-\.)\s*((?:"[^"]*"|[^-=.|>\s][^|]*?))\s*(-{2,}|={2,}|\.+-)([>ox]?)\s*/.exec(rest)
    if (found && found[3]!.trim() !== '') return { look: look(found[1]!, found[2]!, found[5]!), label: onIt(found[3]), rest: rest.slice(found[0].length) }
    found = /^\s*([<ox]?)(-{2,}|={2,}|-\.+-|~{3,})([>ox]?)\s*/.exec(rest)
    if (found) return { look: look(found[1]!, found[2]!, found[3]!), rest: rest.slice(found[0].length) }
    return undefined
  }

  for (const { content, line } of statements(body)) {
    if (content.startsWith('```')) continue
    if (!started) {
      const header = /^(?:flowchart|graph|flowchart-(elk))(?:\s+(\w+))?$/.exec(content)
      if (!header) throw new DiagramFormatError('A flowchart starts with "flowchart" or "graph"', line)
      // Top to bottom is how the import lays it out (`TB`, `TD`); any other way is said.
      const way = header[2]?.toUpperCase()
      if (way !== undefined && way !== 'TB' && way !== 'TD') left.direction = way
      if (header[1]) left.elk = true
      started = true
      continue
    }
    const direction = /^direction\s+(\w+)$/.exec(content)
    if (direction) {
      const way = direction[1]!.toUpperCase()
      if (way !== 'TB' && way !== 'TD') left.subgraphDirections++
      continue
    }
    const classDef = /^classDef\s+([\w,-]+)\s+(.*)$/.exec(content)
    if (classDef) {
      const said = properties(classDef[2]!)
      for (const name of classDef[1]!.split(',')) if (said.has('fill')) classFills.set(name.trim(), said.get('fill')!)
      styled(said, ['fill'])
      continue
    }
    const classOf = /^class\s+([\p{L}\p{N}_.,\s-]+?)\s+([\p{L}\p{N}_-]+)$/u.exec(content)
    if (classOf) {
      for (const file of classOf[1]!.split(',')) mention(file.trim()).classes.push(classOf[2]!)
      continue
    }
    const style = /^style\s+(\S+)\s+(.*)$/.exec(content)
    if (style) {
      const said = properties(style[2]!)
      if (said.has('fill')) mention(style[1]!).fill = said.get('fill')!
      styled(said, ['fill'])
      continue
    }
    if (/^click\s/.test(content)) {
      left.clicks++
      continue
    }
    const accessible = /^acc(Title|Descr)\s*(\{)?/.exec(content)
    if (accessible) {
      left.accessible.add(accessible[1] === 'Title' ? 'title' : 'description')
      continue
    }
    const lineStyled = /^linkStyle\s+(default|[\d\s,]+?)\s+(.*)$/.exec(content)
    if (lineStyled || /^linkStyle\b/.test(content)) {
      if (!lineStyled) continue
      // Of what it says about the line, its colour and dashes are kept; a fill of none says nothing. Its curve is said.
      const curve = /^interpolate\s+\S+\s*/.exec(lineStyled[2]!)
      if (curve) left.curves++
      const said = properties(lineStyled[2]!.slice(curve?.[0].length ?? 0))
      if (said.get('fill') === 'none') said.delete('fill')
      styled(said, ['stroke', 'stroke-dasharray'])
      const colour = said.has('stroke') ? nearestLineColour(said.get('stroke')!) : undefined
      const dashes = said.get('stroke-dasharray')
      const lineLook: LineLook = { ...(colour !== undefined && { colour }), ...(dashes !== undefined && !/^(0|none)$/.test(dashes) && { dashed: true }) }
      if (lineStyled[1] === 'default') usual = lineLook
      else for (const number of lineStyled[1]!.split(',')) lineLooks.set(Number(number.trim()), lineLook)
      continue
    }
    if (content === 'end') {
      if (open.length === 0) throw new DiagramFormatError('"end" without a subgraph', line)
      closeSubgraph()
      continue
    }
    const subgraph = /^subgraph\s+(.*)$/.exec(content)
    if (subgraph) {
      const rest = subgraph[1]!.trim()
      const withLabel = /^([\p{L}\p{N}_][\p{L}\p{N}_.-]*)\s*\[([\s\S]*)\]$/u.exec(rest)
      const [file, label] = withLabel ? [withLabel[1]!, withLabel[2]!] : /^[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(rest) ? [rest, rest] : [`subgraph_${++made}`, rest]
      const node = mention(file, label)
      subgraphs.add(file)
      // Without a name it is there for the layout only.
      if (words(label).said === '') node.unseen = true
      open.push(file)
      mentioned.push(new Set())
      continue
    }
    // What is said about an arrow by its id (`e1@{ animate: true }`): looks, not a node.
    const about = /^([\p{L}\p{N}_-]+)(@\{[\s\S]*\})$/u.exec(content)
    if (about && !nodes.has(about[1]!)) {
      const keys = said(block(about[2]!)?.inner ?? '')
      if (!OF_A_NODE.some((key) => keys.has(key))) {
        if (keys.has('animate') || keys.has('animation')) left.animations++
        if (keys.has('curve')) left.curves++
        continue
      }
    }
    // Nodes and the links between them: `a --> b --> c`, `a & b --> c`.
    let rest = content
    let before: Node[] = []
    let link: { look: LinkLook; label?: string } | undefined
    for (;;) {
      const group: Node[] = []
      for (;;) {
        const read = readNode(rest, line)
        group.push(read.node)
        mentioned.at(-1)?.add(read.node.file)
        rest = read.rest
        const more = /^\s*&\s*/.exec(rest)
        if (!more) break
        rest = rest.slice(more[0].length)
      }
      if (link) {
        for (const from of before) for (const to of group) links.push({ from: from.file, to: to.file, look: link.look, ...(link.label !== undefined && { label: link.label }) })
      }
      if (rest.trim() === '') break
      const next = readLink(rest)
      if (!next) throw new DiagramFormatError(`Expected an arrow, found: ${rest.trim().slice(0, 20)}`, line)
      before = group
      link = next
      rest = next.rest
    }
  }
  if (!started) throw new DiagramFormatError('A flowchart starts with "flowchart" or "graph"', 1)
  if (open.length > 0) throw new DiagramFormatError('A subgraph is not closed: "end" is missing')

  // Ids of ours: a file's id that is none gets one made from it.
  const ids = new Map<string, string>()
  const taken = new Set<string>()
  for (const file of order) {
    if (nodes.get(file)!.unseen) continue
    let base = file.replace(/[^A-Za-z0-9_]/g, '_')
    if (!ELEMENT_ID.test(base)) base = `n_${base}`
    let id = base
    for (let n = 2; taken.has(id.toLowerCase()); n++) id = `${base}_${n}`
    taken.add(id.toLowerCase())
    ids.set(file, id)
  }
  /** The box a node stands in: the nearest subgraph around it that has a name. */
  const boxAround = (node: Node): string | undefined => {
    for (let at = node.inside; at !== undefined; at = nodes.get(at)?.inside) {
      if (!nodes.get(at)?.unseen) return ids.get(at)
    }
    return undefined
  }
  /** A node's fill: its style's, else its last class's that has one, else the class `default`'s (not a subgraph's). */
  const fillOf = (node: Node): FillColour | undefined => {
    const said = node.fill ?? [...node.classes].reverse().map((name) => classFills.get(name)).find((fill) => fill !== undefined) ?? (subgraphs.has(node.file) ? undefined : classFills.get('default'))
    return said === undefined ? undefined : nearestFillColour(said)
  }
  const elements = order.flatMap((file): DiagramElement[] => {
    const node = nodes.get(file)!
    if (node.unseen) return []
    const inside = boxAround(node)
    if (node.person) return [{ id: ids.get(file)!, kind: 'person', name: node.name, ...(inside !== undefined && { inside }) }]
    const fill = fillOf(node)
    return [{ id: ids.get(file)!, kind: 'box', name: node.name, ...(node.shape && { shape: node.shape }), ...(fill !== undefined && { fill }), ...(inside !== undefined && { inside }) }]
  })
  const relationships: Relationship[] = []
  /** The connections between two boxes with one text, by those three. */
  const alike = new Map<string, Relationship[]>()
  const ends = { hidden: 0, thick: 0, open: 0, both: 0, marked: 0, toItself: 0, again: 0 }
  links.forEach((link, number) => {
    const [from, to] = [ids.get(link.from), ids.get(link.to)]
    if (!link.look.drawn) {
      ends.hidden++
      return
    }
    if (from === undefined || to === undefined) return
    if (from === to) {
      ends.toItself++
      return
    }
    const { thick, dotted, start, end } = link.look
    if (thick) ends.thick++
    if (end === '' && start === '') ends.open++
    else if (start === '<' || (start !== '' && end !== '' && start === end && start !== 'o' && start !== 'x')) ends.both++
    else if (start === 'o' || start === 'x' || end === 'o' || end === 'x') ends.marked++
    const styledLine = lineLooks.get(number) ?? usual
    const colour = styledLine.colour
    const line: LineStyle | undefined = styledLine.dashed ? 'dashed' : dotted ? 'dotted' : undefined
    // The same arrow twice is one connection; in two colours it is two (a call and a message).
    const key = JSON.stringify([from, to, link.label, line])
    const same = alike.get(key) ?? []
    if (same.some((r) => r.colour === colour) || (colour === undefined && same.length > 0)) {
      ends.again++
      return
    }
    const plain = same.find((r) => r.colour === undefined)
    if (plain && colour !== undefined) {
      plain.colour = colour
      ends.again++
      return
    }
    const relationship: Relationship = { from, to, ...(link.label !== undefined && { label: link.label }), ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) }
    alike.set(key, [...same, relationship])
    relationships.push(relationship)
  })
  const unseen = [...nodes.values()].filter((node) => node.unseen).length
  const accessible = left.accessible.size === 2 ? 'the accessible title and description' : left.accessible.has('title') ? 'the accessible title' : left.accessible.has('description') ? 'the accessible description' : undefined
  return {
    diagram: { level: 'context', ...(front.title !== undefined && { title: front.title }), elements, relationships },
    left: [
      left.direction !== undefined ? `the direction "${left.direction}"` : undefined,
      left.elk ? 'the layout ELK' : undefined,
      leftOutCounted(left.subgraphDirections, 'subgraph laid out in another direction', 'subgraphs laid out in other directions'),
      ends.thick > 0 ? `${counted(ends.thick, 'thick arrow', 'thick arrows')}, drawn plain` : undefined,
      ends.open > 0 ? `${counted(ends.open, 'line without an arrowhead', 'lines without an arrowhead')}, drawn with one` : undefined,
      ends.both > 0 ? `${counted(ends.both, 'arrow with a head at both ends', 'arrows with a head at both ends')}, drawn with one` : undefined,
      ends.marked > 0 ? `${counted(ends.marked, 'arrow ending in a circle or a cross', 'arrows ending in a circle or a cross')}, drawn with an arrowhead` : undefined,
      leftOutCounted(ends.toItself, 'arrow from a node to itself', 'arrows from a node to itself'),
      ends.again > 0 ? `${counted(ends.again, 'arrow drawn again', 'arrows drawn again')}, kept once` : undefined,
      leftOutCounted(ends.hidden, 'link that only lays out', 'links that only lay out'),
      leftOutCounted(unseen, 'subgraph without a name, which only lays out', 'subgraphs without a name, which only lay out'),
      leftOutCounted(left.styles, 'style of outlines or text', 'styles of outlines or text'),
      leftOutCounted(left.shapes, 'shape it has no place for', 'shapes it has no place for'),
      leftOutCounted(left.icons, 'icon', 'icons'),
      leftOutCounted(left.pictures, 'picture', 'pictures'),
      leftOutCounted(left.animations, 'animation of an arrow', 'animations of arrows'),
      leftOutCounted(left.curves, 'curve of an arrow', 'curves of arrows'),
      leftOutCounted(left.clicks, 'click action', 'click actions'),
      accessible,
      leftOutCounted(directives, "setting of Mermaid's", "settings of Mermaid's"),
      front.settings ? 'the settings of its front matter' : undefined,
    ].filter((said): said is string => said !== undefined),
  }
}

function parse(text: string): Diagram {
  return readFlowchart(text).diagram
}

/** Reads a Mermaid flowchart. The app does not write one. */
export const flowchartFormat = {
  id: 'flowchart',
  name: 'Mermaid flowchart',
  /** Throws `DiagramFormatError` with a 1-based `line`. */
  parse,
}
