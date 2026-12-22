import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { DiagramFormatError } from '../diagram/model'
import { tableOf } from '../own'

// An XMI file as a tree of elements, for the import (#37): whatever the namespaces of XMI and UML
// are (XMI 2.1's `http://schema.omg.org/spec/XMI/2.1`, 2.5's `http://www.omg.org/spec/XMI/20131001`,
// Eclipse's `http://www.eclipse.org/uml2/5.0.0/UML`), an element says its local name and whether it
// is XMI's, UML's or of a profile, and its `xmi:id`, `xmi:type` and `xmi:idref` by their meaning.

export interface XmiElement {
  /** The namespace of its name, '' for none. */
  ns: string
  local: string
  /** Its attributes by their name as written (`name`, `xmi:id`, `base_Class`). */
  attributes: Record<string, string>
  children: XmiElement[]
  /** Its text, of an element that holds text (`body`). */
  text: string
  parent?: XmiElement
  /** `xmi:id` (or `xmi:uuid` without one), `xmi:type` without its prefix (`Class`), `xmi:idref`. */
  id?: string
  type?: string
  idref?: string
}

/** Whether a namespace is one of XMI's, of any version. */
export const isXmiNamespace = (ns: string) => /omg\.org\/spec\/XMI\//i.test(ns) || /schema\.omg\.org\/spec\/XMI/i.test(ns)
/** Whether a namespace is one of UML's (OMG's or Eclipse's), not of its diagram interchange. */
export const isUmlNamespace = (ns: string) => (/\/UML(\/|$)/.test(ns) || /eclipse\.org\/uml2\/.*\/UML$/.test(ns)) && !/UMLDI|\/DD\//.test(ns)

const ENTITIES: Record<string, string> = tableOf({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })

/** The text of an entity a file declares, by its name; none for one it does not. */
export type XmlEntities = (name: string) => string | undefined

/** A text with XML's references read: the five entities, characters by number, and the file's own entities. */
export function xmlDecode(text: string, entities?: XmlEntities): string {
  // Most values hold no reference: the import reads every attribute (#43).
  if (!text.includes('&')) return text
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z_:][\w.:-]*);/g, (whole, name: string) => {
    if (!name.startsWith('#')) return ENTITIES[name] ?? entities?.(name) ?? whole
    const code = name.startsWith('#x') ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
    // Unicode ends at U+10FFFF: a number past it is no character, and the file no XML.
    if (code > 0x10ffff) throw new DiagramFormatError(`This is no XML: ${whole} refers to no character.`)
    return String.fromCodePoint(code)
  })
}

/** The most characters a file's entities may make, all their uses together: a billion laughs stops here. */
const ENTITY_TEXT_LIMIT = 10_000_000

/** A file's DOCTYPE: where it stands, and the general entities its internal subset declares (the first of a name counts). */
interface Doctype {
  from: number
  to: number
  entities: Map<string, { text: string } | { outside: string }>
}

/** The end of a quoted literal that starts at `at`, after its closing quote. */
const afterQuote = (text: string, at: number) => {
  const end = text.indexOf(text[at]!, at + 1)
  return end < 0 ? text.length : end + 1
}

/** The DOCTYPE of a file, when it has one before its root element. */
function doctypeOf(text: string): Doctype | undefined {
  // After the XML declaration, comments and processing instructions, if any.
  const from = /^\uFEFF?\s*(?:(?:<\?[\s\S]*?\?>|<!--[\s\S]*?-->)\s*)*/.exec(text)![0].length
  if (!text.startsWith('<!DOCTYPE', from)) return undefined
  let at = from + 9
  let subset: string | undefined
  while (at < text.length && text[at] !== '>') {
    const c = text[at]!
    if (c === '"' || c === "'") at = afterQuote(text, at)
    else if (c === '[') {
      // The internal subset: up to its `]`, past its literals, comments and processing instructions.
      const start = ++at
      while (at < text.length && text[at] !== ']') {
        if (text[at] === '"' || text[at] === "'") at = afterQuote(text, at)
        else if (text.startsWith('<!--', at)) at = text.indexOf('-->', at) < 0 ? text.length : text.indexOf('-->', at) + 3
        else if (text.startsWith('<?', at)) at = text.indexOf('?>', at) < 0 ? text.length : text.indexOf('?>', at) + 2
        else at++
      }
      subset = text.slice(start, at)
      at++
    } else at++
  }
  const entities: Doctype['entities'] = new Map()
  const literal = `(?:"([^"]*)"|'([^']*)')`
  const declaration = new RegExp(`<!ENTITY\\s+(%\\s+)?([^\\s%"'>]+)\\s+(?:${literal}|(?:SYSTEM|PUBLIC\\s+(?:"[^"]*"|'[^']*'))\\s+${literal})[^>]*>`, 'g')
  for (const found of (subset ?? '').replace(/<!--[\s\S]*?-->/g, '').matchAll(declaration)) {
    const [, parameter, name, double, single, outsideDouble, outsideSingle] = found
    if (parameter !== undefined || entities.has(name!)) continue
    const text = double ?? single
    entities.set(name!, text !== undefined ? { text } : { outside: outsideDouble ?? outsideSingle ?? '' })
  }
  return { from, to: Math.min(at + 1, text.length), entities }
}

/**
 * The file's own entities, read as XML reads them: the replacement text of one its characters by
 * number read, then its references wherever it is used. One that refers to itself is no XML; one
 * outside the file, one that holds markup, and more text than `ENTITY_TEXT_LIMIT` all together
 * Drillgram does not read.
 */
function entityReader(declared: Doctype['entities']): XmlEntities {
  const read = new Map<string, string>()
  const reading = new Set<string>()
  let made = 0
  const count = (text: string) => {
    made += text.length
    if (made > ENTITY_TEXT_LIMIT) throw new DiagramFormatError(`This is XML Drillgram does not read: its entities make more than ${ENTITY_TEXT_LIMIT.toLocaleString('en')} characters.`)
    return text
  }
  const entity = (name: string): string | undefined => {
    const done = read.get(name)
    if (done !== undefined) return count(done)
    const said = declared.get(name)
    if (said === undefined) return undefined
    if ('outside' in said) throw new DiagramFormatError(`This is XML Drillgram does not read: the entity ${name} is outside the file (${said.outside}), and it is not fetched.`)
    if (reading.has(name)) throw new DiagramFormatError(`This is no XML: the entity ${name} refers to itself.`)
    const replacement = said.text.replace(/&#(x[0-9a-fA-F]+|\d+);/g, (whole) => xmlDecode(whole))
    if (replacement.includes('<')) throw new DiagramFormatError(`This is XML Drillgram does not read: the entity ${name} holds markup.`)
    reading.add(name)
    const text = xmlDecode(replacement, entity)
    reading.delete(name)
    read.set(name, text)
    return count(text)
  }
  return entity
}

/** Whether a text starts as a web page does (a site's page given in place of the file): no XML of a diagram. The comments before it are walked, not matched: a pattern could end each at a later `-->` too, and tried twice as long for every comment more. */
function isWebPage(text: string): boolean {
  let at = /^\uFEFF?\s*(?:<\?xml[^>]*\?>\s*)?/i.exec(text)![0].length
  while (text.startsWith('<!--', at)) {
    const end = text.indexOf('-->', at + 4)
    if (end < 0) return false
    at = end + 3
    while (/\s/.test(text.charAt(at))) at++
  }
  const page = /<(?:!DOCTYPE\s+html\b|html[\s>])/iy
  page.lastIndex = at
  return page.test(text)
}

type Raw = Record<string, unknown>

/** Whether each namespace of one file is XMI's, asked once a namespace: every element's `xmi:id` asks. */
type XmiNamespaces = Map<string, boolean>

function build(raw: Raw, scope: Record<string, string>, xmi: XmiNamespaces, entities: XmlEntities | undefined, parent?: XmiElement): XmiElement | undefined {
  const tag = Object.keys(raw).find((key) => key !== ':@')
  if (tag === undefined || tag.startsWith('#') || tag.startsWith('?')) return undefined
  const attributes: Record<string, string> = {}
  for (const [name, value] of Object.entries((raw[':@'] as Record<string, unknown> | undefined) ?? {})) attributes[name] = xmlDecode(String(value), entities)
  // The namespaces in scope: the parent's, unless this element declares one of its own.
  let names = scope
  for (const [name, value] of Object.entries(attributes)) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue
    if (names === scope) names = tableOf({ ...scope })
    names[name === 'xmlns' ? '' : name.slice(6)] = value
  }
  const [prefix, local] = tag.includes(':') ? (tag.split(':', 2) as [string, string]) : ['', tag]
  const element: XmiElement = { ns: names[prefix] ?? '', local, attributes, children: [], text: '', parent }
  // XMI's own attributes, by the namespace of their prefix.
  for (const [name, value] of Object.entries(attributes)) {
    const at = name.indexOf(':')
    if (at < 0 || name.startsWith('xmlns')) continue
    const ns = names[name.slice(0, at)] ?? ''
    let isXmi = xmi.get(ns)
    if (isXmi === undefined) xmi.set(ns, (isXmi = isXmiNamespace(ns)))
    if (!isXmi) continue
    const what = name.slice(at + 1)
    // An empty id is none.
    if ((what === 'id' || what === 'uuid') && value === '') continue
    if (what === 'id' || (what === 'uuid' && element.id === undefined)) element.id = value
    if (what === 'type') element.type = value.slice(value.indexOf(':') + 1)
    if (what === 'idref') element.idref = value
  }
  for (const child of (raw[tag] as Raw[]) ?? []) {
    if ('#text' in child) element.text += xmlDecode(String(child['#text']), entities)
    else {
      const built = build(child, names, xmi, entities, element)
      if (built) element.children.push(built)
    }
  }
  return element
}

/** Reads XML into its tree; throws `DiagramFormatError` with the line when it is no well-formed XML. */
export function parseXml(given: string): XmiElement {
  if (isWebPage(given)) throw new DiagramFormatError('This is a web page (HTML), not the file: a site may have shown a page in place of it. Download the file itself.')
  // The DOCTYPE is read here, not by the parser: it reads no entity of the file's, and refuses some
  // a file may declare. It goes, its lines kept, so that a mistake is still said at its line.
  const doctype = doctypeOf(given)
  const text = doctype ? given.slice(0, doctype.from) + given.slice(doctype.from, doctype.to).replace(/[^\n]/g, '') + given.slice(doctype.to) : given
  const entities = doctype && doctype.entities.size > 0 ? entityReader(doctype.entities) : undefined
  const checked = XMLValidator.validate(text)
  if (checked !== true) throw new DiagramFormatError(`This is no XML: ${checked.err.msg}`, checked.err.line)
  const parser = new XMLParser({
    preserveOrder: true,
    ignoreAttributes: false,
    attributeNamePrefix: '',
    parseTagValue: false,
    parseAttributeValue: false,
    trimValues: false,
    ignoreDeclaration: true,
    ignorePiTags: true,
    processEntities: false,
    htmlEntities: false,
    // No callback reads where a tag is: without it the parser does not write that path out for each tag and attribute.
    jPath: false,
  })
  const roots = (parser.parse(text) as Raw[]).map((raw) => build(raw, tableOf({}), new Map(), entities)).filter((element): element is XmiElement => element !== undefined)
  if (roots.length !== 1) throw new DiagramFormatError('This is no XML: not one root element')
  return roots[0]!
}

/** Every element of a tree, the tree's root first, then its children's in order. */
export function* xmiWalk(element: XmiElement): Generator<XmiElement> {
  // A stack, not `yield*` a level: that hands each element up through every level above it.
  const stack = [element]
  while (stack.length > 0) {
    const next = stack.pop()!
    yield next
    for (let at = next.children.length - 1; at >= 0; at--) stack.push(next.children[at]!)
  }
}

/**
 * The metaclass a property of UML 2.5.1's metamodel holds when that is concrete: XMI leaves out
 * `xmi:type` where it is the property's own type, and Eclipse UML2 and Papyrus do so (a
 * `generalization`, a `transition`, a `region`). A `subvertex` (a Vertex, abstract) is a pseudostate
 * when it says its kind, else a state.
 */
const PROPERTY_TYPES: Record<string, string> = {
  generalization: 'Generalization',
  interfaceRealization: 'InterfaceRealization',
  substitution: 'Substitution',
  include: 'Include',
  extend: 'Extend',
  extensionPoint: 'ExtensionPoint',
  transition: 'Transition',
  region: 'Region',
  connectionPoint: 'Pseudostate',
  trigger: 'Trigger',
  ownedConnector: 'Connector',
  end: 'ConnectorEnd',
  deployment: 'Deployment',
  manifestation: 'Manifestation',
  nestedNode: 'Node',
  packageImport: 'PackageImport',
  packageMerge: 'PackageMerge',
  elementImport: 'ElementImport',
  profileApplication: 'ProfileApplication',
  ownedAttribute: 'Property',
  ownedEnd: 'Property',
  ownedOperation: 'Operation',
  ownedParameter: 'Parameter',
  ownedLiteral: 'EnumerationLiteral',
  ownedReception: 'Reception',
  ownedComment: 'Comment',
  ownedRule: 'Constraint',
  ownedUseCase: 'UseCase',
  ownedStereotype: 'Stereotype',
  slot: 'Slot',
  lifeline: 'Lifeline',
  message: 'Message',
  operand: 'InteractionOperand',
  formalGate: 'Gate',
  actualGate: 'Gate',
  cfragmentGate: 'Gate',
  partition: 'ActivityPartition',
  subpartition: 'ActivityPartition',
}

/**
 * The metaclass of an element of the model: its `xmi:type`, or its tag when that is UML's
 * (`uml:Model`), or what its property holds (`PROPERTY_TYPES`) when it is an element of its own,
 * no reference (`xmi:idref`, `href`).
 */
export const xmiTypeOf = (element: XmiElement): string | undefined => {
  if (element.type !== undefined) return element.type
  if (element.ns !== '') return isUmlNamespace(element.ns) ? element.local : undefined
  if (element.parent === undefined || element.idref !== undefined || element.attributes.href !== undefined) return undefined
  if (element.local === 'subvertex') return element.attributes.kind === undefined ? 'State' : 'Pseudostate'
  return Object.hasOwn(PROPERTY_TYPES, element.local) ? PROPERTY_TYPES[element.local] : undefined
}

/** The ids a property refers to: in its attribute, or in children of its name (`xmi:idref`). */
export function xmiRefs(element: XmiElement, property: string): string[] {
  const written = element.attributes[property]?.split(/\s+/).filter(Boolean) ?? []
  const nested = element.children.filter((child) => child.local === property && child.idref !== undefined).map((child) => child.idref!)
  return [...written, ...nested]
}

/** The first id a property refers to. */
export const xmiRef = (element: XmiElement, property: string): string | undefined => xmiRefs(element, property)[0]

/** What a property refers to outside the file (`href`), after its `#`: `String` of UML's primitive types. */
export function xmiHref(element: XmiElement, property: string): string | undefined {
  const href = element.children.find((child) => child.local === property && child.attributes.href !== undefined)?.attributes.href
  return href === undefined ? undefined : href.slice(href.indexOf('#') + 1)
}

/** The children of a property. */
export const xmiChildren = (element: XmiElement, property: string): XmiElement[] => element.children.filter((child) => child.local === property && child.ns === '')
