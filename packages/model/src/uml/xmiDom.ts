import { XMLParser, XMLValidator } from 'fast-xml-parser'
import { DiagramFormatError } from '../diagram/model'
import { isWrittenXmi } from './xmiWritten'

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

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

/** A text with XML's references read: the five entities and characters by number. */
export function xmlDecode(text: string): string {
  // Most values hold no reference: the import reads every attribute (#43).
  if (!text.includes('&')) return text
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, name: string) => {
    if (name.startsWith('#x')) return String.fromCodePoint(parseInt(name.slice(2), 16))
    if (name.startsWith('#')) return String.fromCodePoint(parseInt(name.slice(1), 10))
    return ENTITIES[name] ?? whole
  })
}

type Raw = Record<string, unknown>

/** Whether each namespace of one file is XMI's, asked once a namespace: every element's `xmi:id` asks. */
type XmiNamespaces = Map<string, boolean>

function build(raw: Raw, scope: Record<string, string>, xmi: XmiNamespaces, parent?: XmiElement): XmiElement | undefined {
  const tag = Object.keys(raw).find((key) => key !== ':@')
  if (tag === undefined || tag.startsWith('#') || tag.startsWith('?')) return undefined
  const attributes: Record<string, string> = {}
  for (const [name, value] of Object.entries((raw[':@'] as Record<string, unknown> | undefined) ?? {})) attributes[name] = xmlDecode(String(value))
  // The namespaces in scope: the parent's, unless this element declares one of its own.
  let names = scope
  for (const [name, value] of Object.entries(attributes)) {
    if (name !== 'xmlns' && !name.startsWith('xmlns:')) continue
    if (names === scope) names = { ...scope }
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
    if (what === 'id' || (what === 'uuid' && element.id === undefined)) element.id = value
    if (what === 'type') element.type = value.slice(value.indexOf(':') + 1)
    if (what === 'idref') element.idref = value
  }
  for (const child of (raw[tag] as Raw[]) ?? []) {
    if ('#text' in child) element.text += xmlDecode(String(child['#text']))
    else {
      const built = build(child, names, xmi, element)
      if (built) element.children.push(built)
    }
  }
  return element
}

/**
 * Reads XML into its tree; throws `DiagramFormatError` with the line when it is no well-formed XML.
 * The parser takes what is not (an unclosed tag, an attribute twice), so the validator checks every
 * text first, but the one the writer has just given (#44, `isWrittenXmi`).
 */
export function parseXml(text: string): XmiElement {
  const checked = isWrittenXmi(text) || XMLValidator.validate(text)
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
  const roots = (parser.parse(text) as Raw[]).map((raw) => build(raw, {}, new Map())).filter((element): element is XmiElement => element !== undefined)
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

/** The metaclass of an element of the model: its `xmi:type`, or its tag when that is UML's (`uml:Model`). */
export const xmiTypeOf = (element: XmiElement): string | undefined => element.type ?? (isUmlNamespace(element.ns) ? element.local : undefined)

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
