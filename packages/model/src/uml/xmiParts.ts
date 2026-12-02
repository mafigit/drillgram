import type { DiagramElement, Relationship } from '../diagram/model'
import { CONNECTION_PARTS } from './model'
import type { UmlConnectionMetaclass, UmlElement } from './model'
import { UML_TYPE_METACLASSES } from './xmiWrite'
import type { XmiNode } from './xmiWrite'

// What the XMI mappings of the slices (#37, part A) ask of a box or a line before they take it: a
// mapping writes a box only when UML has a place for all it holds, and leaves any other to the
// mapping of what no slice maps (xmiUnmapped.ts), which keeps it whole. So nothing is lost.

/** Whether `uml` holds nothing but its metaclass and these parts. */
export function hasOnly(uml: object | undefined, parts: readonly string[]): boolean {
  return uml !== undefined && Object.keys(uml).every((key) => key === 'metaclass' || parts.includes(key))
}

/** What any named element of a mapping may hold: who sees it, its stereotypes and their values. */
export const NAMED_PARTS: readonly string[] = ['visibility', 'stereotypes', 'taggedValues']

/** What a classifier may hold besides: abstract, its features, literals (kept aside but on an enumeration). */
export const CLASSIFIER_PARTS: readonly string[] = [...NAMED_PARTS, 'isAbstract', 'attributes', 'operations', 'literals']

/** Whether a line holds no part but those its metaclass has (`CONNECTION_PARTS`). */
export function connectionHasOnly(link: Relationship): boolean {
  const parts = link.uml ? CONNECTION_PARTS[link.uml.metaclass as UmlConnectionMetaclass] : undefined
  return parts !== undefined && hasOnly(link.uml, parts)
}

/** The metaclasses of a box that may own ports, parts and connectors: those written as a class or a kind of it. */
export const STRUCTURED_METACLASSES: readonly string[] = ['Class', 'Component', 'Node', 'ExecutionEnvironment']

/** Whether a box is written as a structured classifier, whatever mapping writes it: a box of no UML is a class. */
export const isStructured = (box: DiagramElement | undefined): boolean =>
  box !== undefined && (box.uml === undefined || STRUCTURED_METACLASSES.includes(box.uml.metaclass))

/** What may be a packaged element (a manifestation's utilized element): a classifier, a package, an object. */
export const PACKAGEABLE_METACLASSES: readonly string[] = [...UML_TYPE_METACLASSES, 'Package', 'Profile', 'InstanceSpecification']

/** The interfaces a box provides and requires (J109), by name, as Drillgram keeps them: UML derives them. */
export function interfacesKept(uml: UmlElement | undefined): XmiNode[] {
  return (['provided', 'required'] as const).flatMap((way) => (uml?.[way] ?? []).map((name) => ({ tag: 'interface', attributes: { way, name } })))
}

/** A text UML keeps as an opaque expression or behaviour: its `body`. */
export const xmiBody = (text: string): XmiNode => ({ tag: 'body', text })
